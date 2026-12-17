"""Stateful runtime cutover tests. No Docker, network or production files."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

SPEC = importlib.util.spec_from_file_location("runtime_roll_forward", Path(__file__).with_name("roll-forward-package-runtime.py"))
RUNTIME = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = RUNTIME
SPEC.loader.exec_module(RUNTIME)


class DockerState(RUNTIME.Operations):
    def __init__(self, owner):
        self.owner = owner
        self.items = {owner.old["Id"]: copy.deepcopy(owner.old), owner.app["Id"]: copy.deepcopy(owner.app)}
        self.images = copy.deepcopy(owner.images)
        self.mutations = []
        self.clock = 0
        self.failure = None
        self.failed_once = False
        self.candidate_id = "3" * 64

    def container(self, value):
        found = self.items.get(value)
        if found is None:
            found = next((item for item in self.items.values() if item["Name"] == "/" + value), None)
        return copy.deepcopy(found) if found is not None else None

    def api(self, method, path, body=None):
        if method == "GET" and path.startswith("/images/") and path.endswith("/json"):
            return self.image(path.removeprefix("/images/").removesuffix("/json"))
        raise AssertionError("Unexpected Docker API call")

    def image(self, identifier):
        return copy.deepcopy(self.images[identifier])

    def create(self, name, payload):
        self.mutations.append(("create", self.candidate_id))
        self.items[self.candidate_id] = {
            "Id": self.candidate_id, "Image": payload["Image"], "Name": "/" + name,
            "Config": {key: copy.deepcopy(value) for key, value in payload.items() if key != "HostConfig"},
            "HostConfig": copy.deepcopy(payload["HostConfig"]), "Mounts": copy.deepcopy(self.owner.old["Mounts"]),
            "State": {"Running": False, "Paused": False, "Restarting": False},
        }
        if self.failure == "create-response-lost":
            raise OSError("synthetic response lost after container creation")
        return self.candidate_id

    def file_hash(self, identifier, filename):
        if self.failure == "wrong-image-bytes" and filename == "runtime.mjs":
            return "0" * 64
        if filename == "bootstrap.mjs":
            if self.failure == "old-policy-race":
                self.items[self.owner.old["Id"]]["HostConfig"]["Memory"] += 1
            if self.failure == "secret-race":
                self.owner.secret.write_bytes(b"9" * 64)
        return RUNTIME.sha((self.owner.artifacts / filename).read_bytes())

    def stop(self, identifier):
        self.mutations.append(("stop", identifier))
        if self.failure == "rollback-stop-fails" and identifier == self.candidate_id:
            raise OSError("synthetic compensating stop did not happen")
        self.items[identifier]["State"]["Running"] = False
        if self.failure == "rollback-stop-response-lost" and identifier == self.candidate_id:
            raise OSError("synthetic response lost after compensating stop")
        if self.failure == "stop-response-lost" and identifier == self.owner.old["Id"] and not self.failed_once:
            self.failed_once = True
            raise OSError("synthetic response lost after stop")

    def start(self, identifier):
        self.mutations.append(("start", identifier))
        if self.failure == "start-fails" and identifier == self.candidate_id:
            raise OSError("synthetic candidate start failure")
        self.items[identifier]["State"]["Running"] = True
        if self.failure == "rollback-start-response-lost" and identifier == self.owner.old["Id"]:
            raise OSError("synthetic response lost after compensating start")
        if self.failure == "candidate-policy-race" and identifier == self.candidate_id:
            self.items[identifier]["HostConfig"]["Memory"] += 1

    def rename(self, identifier, name):
        if self.container(name) is not None:
            raise AssertionError("The operator attempted to overwrite an occupied name")
        self.mutations.append(("rename", identifier))
        self.items[identifier]["Name"] = "/" + name
        if (self.failure == "rollback-candidate-rename-response-lost" and identifier == self.candidate_id
                and name.startswith("tadazz-runtime-failed-")):
            raise OSError("synthetic response lost after compensating candidate rename")
        if (self.failure == "rollback-previous-rename-response-lost" and identifier == self.owner.old["Id"]
                and name == RUNTIME.NAME):
            raise OSError("synthetic response lost after compensating previous rename")
        if identifier == self.owner.old["Id"] and name.startswith("tadazz-runtime-rollback-"):
            if self.failure == "rename-response-lost" and not self.failed_once:
                self.failed_once = True
                raise OSError("synthetic response lost after rename")
            if self.failure == "foreign-name-race":
                other = copy.deepcopy(self.owner.old)
                other.update(Id="6" * 64, Name="/" + RUNTIME.NAME)
                other["State"]["Running"] = True
                self.items[other["Id"]] = other

    def probe(self):
        active = self.container(RUNTIME.NAME)
        if active is None or not active["State"]["Running"]:
            raise RUNTIME.GuardFailure("SYNTHETIC_UNAVAILABLE")
        if (self.failure == "health-fails" or (self.failure or "").startswith("rollback-")) and active["Id"] == self.candidate_id:
            raise RUNTIME.GuardFailure("SYNTHETIC_HEALTH_FAILURE")

    def now(self):
        return self.clock

    def wait(self):
        self.clock += 1


class RuntimeRollForwardTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.config_root = self.root / "config"
        self.store = self.config_root / "extensions/packages"
        self.store.mkdir(parents=True)
        self.customer_sentinel = self.store / "customer-storage-sentinel"
        self.customer_sentinel.write_bytes(b"do not change private data")
        self.secret = self.root / "runtime-capability"
        self.secret.write_bytes(b"8" * 64)
        self.secret.chmod(0o600)
        self.original_secret = self.secret.read_bytes()
        self.lock = self.root / "deploy.lock"
        plain = RUNTIME.guard.plain_path
        # CI runs without root. Keep actual symlink/type checks; only root UID is
        # represented by the test process's owned temporary filesystem.
        patches = [
            mock.patch.object(RUNTIME.guard, "CONFIG_ROOT", self.config_root),
            mock.patch.object(RUNTIME.guard, "PACKAGE_RUNTIME_SECRET", self.secret),
            mock.patch.object(RUNTIME.guard, "plain_path",
                              side_effect=lambda path, directory=True, root_owned=False:
                                  plain(path, directory=directory, root_owned=False)),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

        old_revision, revision = "d" * 40, "e" * 40
        old_image, image, worker_image = ["sha256:" + value * 64 for value in ("a", "b", "c")]
        base_env = ["PATH=/usr/local/bin:/usr/bin:/bin", "NODE_VERSION=24.0.0"]
        old_labels = {
            "org.opencontainers.image.revision": old_revision,
            **{key: str(index + 1) * 64 for index, key in enumerate(RUNTIME.guard.PACKAGE_RUNTIME_LABELS)},
        }
        image_config = {
            "User": "0:0", "WorkingDir": "/app/runtime", "Entrypoint": RUNTIME.guard.PACKAGE_RUNTIME_ENTRYPOINT,
            "Cmd": [], "Env": base_env, "Labels": old_labels, "Volumes": None,
            "ExposedPorts": {"3192/tcp": {}},
        }
        runtime_config = {
            **copy.deepcopy(image_config), "Image": old_image, "Hostname": "previous-runtime",
            "Env": base_env + [
                "TADAZZ_PACKAGE_STORE=/runtime-store", "TADAZZ_PACKAGE_PARENT_ORIGIN=https://tadazz.com",
                "TADAZZ_PACKAGE_RUNTIME_ORIGIN=https://www.tadazz.com", "TADAZZ_PACKAGE_RUNTIME_PORT=3192",
            ],
        }
        mounts = [
            {"Type": "bind", "Source": str(self.store), "Destination": "/runtime-store",
             "Mode": "ro", "RW": False, "Propagation": "rprivate"},
            {"Type": "bind", "Source": str(self.secret), "Destination": "/run/secrets/runtime-capability",
             "Mode": "ro", "RW": False, "Propagation": "rprivate"},
        ]
        host = {
            "ReadonlyRootfs": True, "Privileged": False, "CapDrop": ["ALL"], "CapAdd": None,
            "SecurityOpt": ["no-new-privileges"], "AutoRemove": False, "Tmpfs": None,
            "Devices": [], "DeviceRequests": None, "VolumesFrom": None, "PidMode": "", "UTSMode": "",
            "IpcMode": "private", "NetworkMode": "bridge",
            "PortBindings": {"3192/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3192"}]},
            "ExtraHosts": None, "Links": None, "Memory": 256 * 1024**2, "MemorySwap": 256 * 1024**2,
            "NanoCpus": 500000000, "PidsLimit": 64,
            "RestartPolicy": {"Name": "unless-stopped", "MaximumRetryCount": 0},
            "LogConfig": {"Type": "json-file", "Config": {"max-size": "10m", "max-file": "3"}},
            "Mounts": [{"Type": "bind", "Source": item["Source"], "Target": item["Destination"], "ReadOnly": True}
                       for item in mounts],
        }
        self.old = {
            "Id": "1" * 64, "Image": old_image, "Name": "/" + RUNTIME.NAME,
            "Config": runtime_config, "HostConfig": host, "Mounts": mounts,
            "State": {"Running": True, "Paused": False, "Restarting": False},
        }
        self.app = {
            "Id": "2" * 64, "Image": "sha256:" + "9" * 64, "Name": "/tadazz",
            "Config": {"Env": ["TADAZZ_PACKAGE_RUNTIME_ORIGIN=" + RUNTIME.ORIGIN,
                               "JWT_SECRET=synthetic-private-value-never-log"]},
            "State": {"Running": True, "Paused": False, "Restarting": False},
        }
        qualified = self.root / "qualified"
        broker = qualified / "source" / RUNTIME.BROKER
        broker.parent.mkdir(parents=True)
        broker.write_bytes(b"# synthetic qualified worker\n")
        self.artifacts = self.root / "artifacts"
        self.artifacts.mkdir()
        runtime_bytes, bootstrap = b"export const qualifiedRuntime = true\n", b"await import('./runtime.mjs')\n"
        (self.artifacts / "runtime.mjs").write_bytes(runtime_bytes)
        (self.artifacts / "bootstrap.mjs").write_bytes(bootstrap)
        files = {
            RUNTIME.SELF: RUNTIME.sha(Path(RUNTIME.__file__).read_bytes()),
            RUNTIME.GUARD: RUNTIME.sha(Path(RUNTIME.guard.__file__).read_bytes()),
            RUNTIME.BROKER: RUNTIME.sha(broker.read_bytes()), RUNTIME.BOOTSTRAP: RUNTIME.sha(bootstrap),
            RUNTIME.SDK: "f" * 64, "extensions/qa/package-runtime-server.ts": "a" * 64,
        }
        manifest = {"revision": revision, "appRevision": revision, "files": files}
        manifest_bytes = json.dumps(manifest).encode()
        (qualified / "source-manifest.json").write_bytes(manifest_bytes)
        runtime_manifest = {
            "sourceRevision": revision, "workerSourceRevision": revision, "compiler": "esbuild@0.28.2",
            "sourceInputs": {"extensions/qa/package-runtime-server.ts": "a" * 64},
            "runtimeSha256": RUNTIME.sha(runtime_bytes),
        }
        runtime_manifest_bytes = json.dumps(runtime_manifest).encode()
        (self.artifacts / "runtime-source-manifest.json").write_bytes(runtime_manifest_bytes)
        proof = {
            "ok": True, "revision": revision, "image": worker_image,
            "sourceManifestSha256": RUNTIME.sha(manifest_bytes), "workerSha256": files[RUNTIME.BROKER],
            "runtimeManifestSha256": RUNTIME.sha(runtime_manifest_bytes), "runtimeSha256": RUNTIME.sha(runtime_bytes),
            "workerExit": 0, "mediaValidated": True, "productionChanged": False,
            "customerStorageAccessed": False, "activationPerformed": False,
            "imageSourceHashesVerified": True, "sourceHashesVerifiedBeforeAfter": True,
            "containersStopped": True, "noOom": True,
            "nativeAccept": {"phaseBeforeInstall": "preview-ready", "phaseAfterInstall": "installed",
                             "nativeGames": 1, "preservedCooldownSeconds": [2], "reexportPreservedCooldownSeconds": [2]},
            "belowMinimum": {"nativePreflightRejected": True, "workerRejected": True, "bundleProduced": False},
        }
        proof_bytes = json.dumps(proof).encode()
        (qualified / "matching-worker-proof.json").write_bytes(proof_bytes)
        new_labels = {
            "org.opencontainers.image.revision": revision,
            RUNTIME.guard.PACKAGE_RUNTIME_LABELS[0]: RUNTIME.sha(runtime_manifest_bytes),
            RUNTIME.guard.PACKAGE_RUNTIME_LABELS[1]: RUNTIME.sha(runtime_bytes),
            RUNTIME.guard.PACKAGE_RUNTIME_LABELS[2]: RUNTIME.sha(bootstrap),
        }
        self.images = {
            old_image: {"Id": old_image, "Config": copy.deepcopy(image_config)},
            image: {"Id": image, "Config": {**copy.deepcopy(image_config), "Labels": new_labels}},
            worker_image: {"Id": worker_image, "Config": {"Labels": {
                "org.opencontainers.image.revision": revision,
                "com.tadazz.package-worker.source-manifest-sha256": RUNTIME.sha(manifest_bytes),
                "com.tadazz.package-worker.sdk-sha256": files[RUNTIME.SDK],
            }}},
        }
        for file in self.root.rglob("*"):
            if file.is_file():
                file.chmod(0o600)
        self.plan = {
            "format": "tadazz-package-runtime-roll-forward-v1",
            "revision": revision, "image": image, "worker_image": worker_image,
            "current_container": self.old["Id"], "current_image": old_image, "current_revision": old_revision,
            "current_policy_sha256": RUNTIME.policy_digest(self.old),
            "app_container": self.app["Id"], "app_image": self.app["Image"],
            "secret_stat": RUNTIME.secret_state()["stat"],
            "qualified_root": str(qualified), "artifact_dir": str(self.artifacts),
            "source_manifest_sha256": RUNTIME.sha(manifest_bytes),
            "qualification_sha256": RUNTIME.sha(proof_bytes),
            "runtime_manifest_sha256": RUNTIME.sha(runtime_manifest_bytes),
            "runtime_sha256": RUNTIME.sha(runtime_bytes), "bootstrap_sha256": RUNTIME.sha(bootstrap),
            "report_dir": str(self.root / "report"), "health_seconds": 2,
        }
        self.ops = DockerState(self)

    def assert_boundaries(self):
        self.assertEqual(self.ops.container("tadazz"), self.app)
        self.assertEqual(self.customer_sentinel.read_bytes(), b"do not change private data")
        self.assertNotIn(("stop", self.app["Id"]), self.ops.mutations)
        self.assertNotIn(("start", self.app["Id"]), self.ops.mutations)

    def run_deploy(self, failure=None):
        self.ops.failure = failure
        result = RUNTIME.deploy(self.plan, self.ops, self.lock)
        self.assert_boundaries()
        raw = (self.root / "report/result.json").read_text()
        self.assertNotIn("synthetic-private-value", raw)
        self.assertNotIn(self.original_secret.decode(), raw)
        return result

    def test_inspect_and_preflight_make_no_docker_or_filesystem_changes(self):
        before = set(self.root.rglob("*"))
        observation = RUNTIME.observe(self.ops)
        self.assertEqual(observation["public"]["current_container"], self.old["Id"])
        RUNTIME.preflight(self.plan, self.ops)
        self.assertEqual(self.ops.mutations, [])
        self.assertEqual(set(self.root.rglob("*")), before)
        self.assertFalse(self.lock.exists())
        self.assert_boundaries()

    def test_policy_digest_matches_docker_create_oom_default_only(self):
        original = copy.deepcopy(self.old)
        original["HostConfig"]["OomKillDisable"] = None
        created = copy.deepcopy(original)
        created["HostConfig"]["OomKillDisable"] = False
        digest = RUNTIME.policy_digest(original)
        self.assertEqual(digest, RUNTIME.policy_digest(created))
        self.assertIsNone(original["HostConfig"]["OomKillDisable"])
        created["HostConfig"]["OomKillDisable"] = True
        self.assertNotEqual(digest, RUNTIME.policy_digest(created))
        del created["HostConfig"]["OomKillDisable"]
        self.assertNotEqual(digest, RUNTIME.policy_digest(created))
        created["HostConfig"]["OomKillDisable"] = 0
        with self.assertRaises(RUNTIME.GuardFailure):
            RUNTIME.policy_digest(created)

    def test_success_preserves_all_runtime_policy_and_retains_previous_container(self):
        result = self.run_deploy()
        self.assertTrue(result["success"])
        active = self.ops.container(RUNTIME.NAME)
        self.assertEqual(active["Image"], self.plan["image"])
        self.assertEqual(active["Config"]["Env"], self.old["Config"]["Env"])
        self.assertEqual(active["HostConfig"], self.old["HostConfig"])
        self.assertEqual(active["Mounts"], self.old["Mounts"])
        prior = self.ops.container(self.old["Id"])
        self.assertFalse(prior["State"]["Running"])
        self.assertEqual(prior["Name"], "/" + result["rollbackName"])
        self.assertEqual(self.secret.read_bytes(), self.original_secret)
        self.assertTrue(result["imageBytesVerified"])

    def test_wrong_image_bytes_never_stop_the_live_runtime(self):
        result = self.run_deploy("wrong-image-bytes")
        self.assertFalse(result["success"])
        self.assertEqual(result["failureCode"], "IMAGE_ARTIFACT_BYTES_CHANGED")
        self.assertNotIn(("stop", self.old["Id"]), self.ops.mutations)
        self.assertTrue(self.ops.container(RUNTIME.NAME)["State"]["Running"])

    def test_start_and_health_failures_restore_exact_original(self):
        for failure in ("start-fails", "health-fails"):
            with self.subTest(failure=failure):
                self.ops = DockerState(self)
                self.ops.failure = failure
                self.plan["report_dir"] = str(self.root / failure)
                result = RUNTIME.deploy(self.plan, self.ops, self.lock)
                self.assertFalse(result["success"])
                self.assertTrue(result["rolledBack"])
                old = self.ops.container(RUNTIME.NAME)
                self.assertEqual(old["Id"], self.old["Id"])
                self.assertTrue(old["State"]["Running"])
                self.assertEqual(RUNTIME.policy(old), RUNTIME.policy(self.old))
                self.assertFalse(self.ops.container(self.ops.candidate_id)["State"]["Running"])
                self.assertEqual(self.secret.read_bytes(), self.original_secret)
                self.assert_boundaries()

    def test_lost_docker_responses_are_reconciled_without_losing_original(self):
        for failure in ("create-response-lost", "stop-response-lost", "rename-response-lost"):
            with self.subTest(failure=failure):
                self.ops = DockerState(self)
                self.ops.failure = failure
                self.plan["report_dir"] = str(self.root / failure)
                result = RUNTIME.deploy(self.plan, self.ops, self.lock)
                self.assertFalse(result["success"])
                self.assertTrue(result["rolledBack"])
                current = self.ops.container(RUNTIME.NAME)
                self.assertEqual(current["Id"], self.old["Id"])
                self.assertTrue(current["State"]["Running"])
                self.assertEqual(RUNTIME.policy(current), RUNTIME.policy(self.old))
                self.assert_boundaries()

    def test_lost_compensation_responses_are_confirmed_before_restoring_original(self):
        for failure in (
            "rollback-stop-response-lost", "rollback-candidate-rename-response-lost",
            "rollback-previous-rename-response-lost", "rollback-start-response-lost",
        ):
            with self.subTest(failure=failure):
                self.ops = DockerState(self)
                self.ops.failure = failure
                self.plan["report_dir"] = str(self.root / failure)
                result = RUNTIME.deploy(self.plan, self.ops, self.lock)
                self.assertFalse(result["success"])
                self.assertTrue(result["rolledBack"])
                self.assertNotIn("reconciliationRequired", result)
                current = self.ops.container(RUNTIME.NAME)
                self.assertEqual(current["Id"], self.old["Id"])
                self.assertTrue(current["State"]["Running"])
                self.assertEqual(RUNTIME.policy(current), RUNTIME.policy(self.old))
                self.assertFalse(self.ops.container(self.ops.candidate_id)["State"]["Running"])
                self.assertEqual(self.secret.read_bytes(), self.original_secret)
                self.assert_boundaries()

    def test_uncompleted_compensation_requires_reconciliation(self):
        result = self.run_deploy("rollback-stop-fails")
        self.assertFalse(result["success"])
        self.assertTrue(result["reconciliationRequired"])
        self.assertEqual(result["rollbackFailureCode"], "CANDIDATE_RECOVERY_NOT_STOPPED")
        self.assertNotIn("rolledBack", result)
        self.assertEqual(self.ops.container(RUNTIME.NAME)["Id"], self.ops.candidate_id)
        self.assertFalse(self.ops.container(self.old["Id"])["State"]["Running"])
        self.assertNotIn(("start", self.old["Id"]), self.ops.mutations)

    def test_receipt_io_failure_keeps_real_activation_or_reconciliation_result(self):
        write = RUNTIME.guard.write_private_json

        def fail_result(path, value):
            if path.name == "result.json":
                raise OSError("synthetic private details must not be returned")
            return write(path, value)

        for failure in (None, "foreign-name-race"):
            with self.subTest(failure=failure):
                self.ops = DockerState(self)
                self.ops.failure = failure
                self.plan["report_dir"] = str(self.root / ("receipt-" + (failure or "success")))
                with mock.patch.object(RUNTIME.guard, "write_private_json", side_effect=fail_result):
                    result = RUNTIME.deploy(self.plan, self.ops, self.lock)
                self.assertEqual(result["action"], "deploy")
                self.assertNotEqual(result["phase"], "preflight")
                self.assertFalse(result["receiptPersisted"])
                self.assertEqual(result["receiptFailureCode"], "OSError")
                self.assertEqual(result["previousContainer"], self.old["Id"])
                self.assertEqual(result["candidateContainer"], self.ops.candidate_id)
                if failure is None:
                    self.assertTrue(result["success"])
                    self.assertEqual(result["phase"], "verified")
                    self.assertEqual(self.ops.container(RUNTIME.NAME)["Id"], self.ops.candidate_id)
                    self.assertTrue(self.ops.container(RUNTIME.NAME)["State"]["Running"])
                    self.assertNotIn(("stop", self.ops.candidate_id), self.ops.mutations)
                else:
                    self.assertFalse(result["success"])
                    self.assertTrue(result["reconciliationRequired"])
                    self.assertEqual(result["rollbackFailureCode"], "ROLLBACK_NAME_OCCUPIED")
                    self.assertEqual(self.ops.container(RUNTIME.NAME)["Id"], "6" * 64)
                self.assertNotIn("synthetic private", json.dumps(result))
                self.assert_boundaries()

    def test_live_policy_race_is_preserved_and_never_stopped(self):
        result = self.run_deploy("old-policy-race")
        self.assertFalse(result["success"])
        self.assertTrue(result["reconciliationRequired"])
        self.assertNotIn(("stop", self.old["Id"]), self.ops.mutations)
        old = self.ops.container(self.old["Id"])
        self.assertTrue(old["State"]["Running"])
        self.assertEqual(old["HostConfig"]["Memory"], self.old["HostConfig"]["Memory"] + 1)

    def test_capability_rotation_race_is_not_overwritten(self):
        result = self.run_deploy("secret-race")
        self.assertFalse(result["success"])
        self.assertTrue(result["reconciliationRequired"])
        self.assertEqual(self.secret.read_bytes(), b"9" * 64)
        self.assertNotIn(("stop", self.old["Id"]), self.ops.mutations)

    def test_changed_candidate_policy_rolls_back_instead_of_claiming_success(self):
        result = self.run_deploy("candidate-policy-race")
        self.assertFalse(result["success"])
        self.assertTrue(result["rolledBack"])
        self.assertEqual(self.ops.container(RUNTIME.NAME)["Id"], self.old["Id"])
        self.assertTrue(self.ops.container(RUNTIME.NAME)["State"]["Running"])

    def test_foreign_replacement_name_is_never_overwritten_or_stopped(self):
        result = self.run_deploy("foreign-name-race")
        self.assertFalse(result["success"])
        self.assertTrue(result["reconciliationRequired"])
        self.assertEqual(result["rollbackFailureCode"], "ROLLBACK_NAME_OCCUPIED")
        self.assertEqual(self.ops.container(RUNTIME.NAME)["Id"], "6" * 64)
        self.assertNotIn(("stop", "6" * 64), self.ops.mutations)
        self.assertNotIn(("rename", "6" * 64), self.ops.mutations)

    def test_changed_source_or_image_pin_rejects_without_creating_candidate(self):
        self.ops.images[self.plan["image"]]["Config"]["Labels"]["org.opencontainers.image.revision"] = "0" * 40
        with self.assertRaisesRegex(RUNTIME.GuardFailure, "CANDIDATE_IMAGE_SOURCE_MISMATCH"):
            RUNTIME.preflight(self.plan, self.ops)
        self.assertEqual(self.ops.mutations, [])
        self.ops.images = copy.deepcopy(self.images)
        (self.artifacts / "runtime.mjs").write_bytes(b"unqualified replacement")
        with self.assertRaisesRegex(RUNTIME.GuardFailure, "RUNTIME_ARTIFACT_CHANGED"):
            RUNTIME.preflight(self.plan, self.ops)
        self.assertEqual(self.ops.mutations, [])


if __name__ == "__main__":
    unittest.main()
