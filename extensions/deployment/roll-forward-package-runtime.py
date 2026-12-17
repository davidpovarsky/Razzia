#!/usr/bin/env python3
"""Replace one qualified package runtime; inspect/preflight are read-only.

The existing application, proxy, package store and capability file are never
modified. A stopped previous runtime is retained for rollback. Docker responses
containing environment values are never printed.
"""
import argparse
import copy
import fcntl
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import stat
import sys
import tarfile
import time
from types import SimpleNamespace
from urllib.parse import quote
import urllib.error
import urllib.request
import uuid

sys.dont_write_bytecode = True
SPEC = importlib.util.spec_from_file_location(
    "tadazz_runtime_release_guard", Path(__file__).with_name("deploy-mcp-site.py")
)
guard = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(guard)
need = guard.require
GuardFailure = guard.GateError
NAME = "tadazz-package-runtime"
ORIGIN = "https://www.tadazz.com"
SELF = "extensions/deployment/roll-forward-package-runtime.py"
GUARD = "extensions/deployment/deploy-mcp-site.py"
BOOTSTRAP = "extensions/deployment/package-runtime/bootstrap.mjs"
BROKER = "scripts/qa/package-build-worker.py"
SDK = "extensions/src/presentation/package-runtime/sdk.tsx"
LOCK = Path("/run/lock/tadazz-mcp-deploy.lock")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_owned(path, limit=8_000_000):
    path = Path(path)
    need(path.is_absolute() and path.resolve() == path, "NONCANONICAL_INPUT_PATH")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        need(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid()
             and info.st_nlink == 1 and not info.st_mode & 0o022
             and info.st_size <= limit, "UNSAFE_INPUT_FILE")
        value = stream.read(limit + 1)
        after = os.fstat(stream.fileno())
        need(len(value) <= limit and
             (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns) ==
             (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns),
             "INPUT_CHANGED_DURING_READ")
        return value


def sync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def secret_state():
    path = guard.PACKAGE_RUNTIME_SECRET
    before = path.stat()
    raw = read_owned(path, 65)
    after = path.stat()
    metadata = lambda value: {
        "device": value.st_dev, "inode": value.st_ino, "owner": value.st_uid,
        "group": value.st_gid, "mode": stat.S_IMODE(value.st_mode),
        "bytes": value.st_size, "mtime_ns": value.st_mtime_ns, "ctime_ns": value.st_ctime_ns,
    }
    need(metadata(before) == metadata(after), "CAPABILITY_FILE_RACED")
    need(re.fullmatch(rb"[a-f0-9]{64}\n?", raw), "CAPABILITY_FILE_FORMAT")
    return {"stat": metadata(after), "digest": sha(raw)}


def policy(container):
    return {
        "Config": container["Config"],
        "HostConfig": container["HostConfig"],
        "Mounts": sorted(container.get("Mounts", []), key=lambda item: item["Destination"]),
    }


def policy_digest(container):
    # Match the site deployer's Docker create semantics without changing the
    # recorded rollback policy or the payload sent to Docker.
    view = policy(container)
    view["HostConfig"] = guard.canonical_host_config(view["HostConfig"])
    return guard.canonical_digest(view)


def stable(container):
    state = container["State"]
    return state.get("Running") is True and not state.get("Paused") and not state.get("Restarting")


def validate_runtime(ops, container, revision):
    return guard.validate_package_runtime_container(SimpleNamespace(
        package_runtime_origin=ORIGIN,
        expected_package_runtime_container=container["Id"],
        expected_package_runtime_image=container["Image"],
        expected_package_runtime_revision=revision,
    ), container, docker=ops.api)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Operations:
    def api(self, method, path, body=None):
        return guard.docker_api(method, path, body)

    def container(self, identifier):
        try:
            return self.api("GET", "/containers/" + quote(identifier, safe="") + "/json")
        except GuardFailure as error:
            if str(error) == "DOCKER_HTTP_404":
                return None
            raise

    def image(self, identifier):
        return self.api("GET", "/images/" + identifier + "/json")

    def file_hash(self, identifier, filename):
        raw = guard.docker_bytes(
            "GET", "/containers/" + identifier + "/archive?path=" +
            quote("/app/runtime/" + filename, safe=""), limit=32 * 1024**2,
        )
        with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as archive:
            entries = archive.getmembers()
            need(len(entries) == 1 and entries[0].isfile() and
                 entries[0].name == filename and entries[0].size <= 24 * 1024**2,
                 "IMAGE_ARTIFACT_ARCHIVE_REJECTED")
            return sha(archive.extractfile(entries[0]).read())

    def create(self, name, payload):
        return self.api("POST", "/containers/create?name=" + name, payload)["Id"]

    def stop(self, identifier):
        self.api("POST", "/containers/" + identifier + "/stop?t=10")

    def start(self, identifier):
        self.api("POST", "/containers/" + identifier + "/start")

    def rename(self, identifier, name):
        self.api("POST", "/containers/" + identifier + "/rename?name=" + name)

    def probe(self):
        # No ticket, cookie or authorization value is sent or logged.
        for base in ("http://127.0.0.1:3192", ORIGIN):
            for route, expected in (("/health", 200), ("/render", 403)):
                request = urllib.request.Request(base + route, headers={"Host": "www.tadazz.com"})
                opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
                try:
                    response = opener.open(request, timeout=5)
                except urllib.error.HTTPError as error:
                    response = error
                with response:
                    body = response.read(4097)
                    headers = {key.lower(): value for key, value in response.headers.items()}
                    need(response.status == expected and len(body) <= 4096 and
                         "set-cookie" not in headers and
                         headers.get("referrer-policy") == "no-referrer" and
                         headers.get("x-content-type-options") == "nosniff" and
                         "no-store" in headers.get("cache-control", ""),
                         "RUNTIME_HTTP_BOUNDARY")
                    if expected == 200:
                        need(json.loads(body) == {"status": "ok"}, "RUNTIME_HEALTH_BODY")

    def now(self):
        return time.monotonic()

    def wait(self):
        time.sleep(1)


def observe(ops):
    current = ops.container(NAME)
    app = ops.container("tadazz")
    need(current is not None and app is not None and stable(app), "LIVE_CONTAINER_UNAVAILABLE")
    revision = current["Config"].get("Labels", {}).get("org.opencontainers.image.revision")
    need(isinstance(revision, str) and re.fullmatch(r"[a-f0-9]{40}", revision), "CURRENT_REVISION_INVALID")
    validate_runtime(ops, current, revision)
    need(guard.env_map(app["Config"].get("Env")).get("TADAZZ_PACKAGE_RUNTIME_ORIGIN") == ORIGIN,
         "APPLICATION_RUNTIME_ORIGIN_CHANGED")
    secret = secret_state()
    public = {
        "current_container": current["Id"], "current_image": current["Image"],
        "current_revision": revision, "current_policy_sha256": policy_digest(current),
        "app_container": app["Id"], "app_image": app["Image"], "secret_stat": secret["stat"],
    }
    return {"public": public, "container": current, "secret": secret}


def input_proof(plan, ops):
    for name in ("revision", "current_revision"):
        need(isinstance(plan[name], str) and re.fullmatch(r"[a-f0-9]{40}", plan[name]), "INVALID_REVISION")
    for name in ("image", "current_image", "worker_image", "app_image"):
        need(isinstance(plan[name], str) and re.fullmatch(r"sha256:[a-f0-9]{64}", plan[name]), "INVALID_IMAGE_PIN")
    for name in ("current_container", "app_container", "current_policy_sha256", "qualification_sha256",
                 "source_manifest_sha256", "runtime_manifest_sha256", "runtime_sha256", "bootstrap_sha256"):
        need(isinstance(plan[name], str) and re.fullmatch(r"[a-f0-9]{64}", plan[name]), "INVALID_DIGEST_PIN")
    need(plan.get("format") == "tadazz-package-runtime-roll-forward-v1" and
         plan["image"] != plan["current_image"] and
         1 <= plan.get("health_seconds", 45) <= 120, "INVALID_PLAN")
    root, artifacts = Path(plan["qualified_root"]), Path(plan["artifact_dir"])
    manifest_bytes = read_owned(root / "source-manifest.json")
    proof_bytes = read_owned(root / "matching-worker-proof.json")
    runtime_manifest_bytes = read_owned(artifacts / "runtime-source-manifest.json")
    need(sha(manifest_bytes) == plan["source_manifest_sha256"] and
         sha(proof_bytes) == plan["qualification_sha256"] and
         sha(runtime_manifest_bytes) == plan["runtime_manifest_sha256"], "QUALIFICATION_INPUT_CHANGED")
    manifest, proof, runtime_manifest = map(json.loads, (manifest_bytes, proof_bytes, runtime_manifest_bytes))
    files = manifest["files"]
    need(manifest["revision"] == manifest["appRevision"] == plan["revision"], "SOURCE_REVISION_MISMATCH")
    need(files[SELF] == sha(read_owned(Path(__file__).resolve())) and
         files[GUARD] == sha(read_owned(Path(guard.__file__).resolve())), "OPERATOR_SOURCE_MISMATCH")
    need(sha(read_owned(root / "source" / BROKER)) == files[BROKER] == proof["workerSha256"],
         "QUALIFIED_WORKER_CHANGED")
    need(proof["ok"] is True and proof["revision"] == plan["revision"] and
         proof["image"] == plan["worker_image"] and
         proof["sourceManifestSha256"] == plan["source_manifest_sha256"] and
         proof["runtimeManifestSha256"] == plan["runtime_manifest_sha256"] and
         proof["runtimeSha256"] == plan["runtime_sha256"] and
         proof["workerExit"] == 0 and proof["mediaValidated"] is True and
         proof["productionChanged"] is False and proof["customerStorageAccessed"] is False and
         proof["activationPerformed"] is False and
         all(proof.get(key) is True for key in (
             "imageSourceHashesVerified", "sourceHashesVerifiedBeforeAfter", "containersStopped", "noOom")),
         "QUALIFICATION_INCOMPLETE")
    accepted = proof["nativeAccept"]
    need(accepted["phaseBeforeInstall"] == "preview-ready" and accepted["phaseAfterInstall"] == "installed"
         and accepted["nativeGames"] >= 1 and bool(accepted["preservedCooldownSeconds"]) and
         accepted["preservedCooldownSeconds"] == accepted["reexportPreservedCooldownSeconds"] and
         proof["belowMinimum"] == {"nativePreflightRejected": True, "workerRejected": True, "bundleProduced": False},
         "NATIVE_WORKER_ACCEPTANCE_MISSING")
    need(runtime_manifest["sourceRevision"] == runtime_manifest["workerSourceRevision"] == plan["revision"]
         and runtime_manifest["compiler"] == "esbuild@0.28.2" and
         runtime_manifest["runtimeSha256"] == plan["runtime_sha256"] and
         bool(runtime_manifest["sourceInputs"]) and
         all(files.get(name) == digest for name, digest in runtime_manifest["sourceInputs"].items()),
         "COMPILED_RUNTIME_SOURCE_MISMATCH")
    need(sha(read_owned(artifacts / "runtime.mjs", 24 * 1024**2)) == plan["runtime_sha256"] and
         sha(read_owned(artifacts / "bootstrap.mjs")) == files[BOOTSTRAP] == plan["bootstrap_sha256"],
         "RUNTIME_ARTIFACT_CHANGED")
    image = ops.image(plan["image"])
    need(image["Id"] == plan["image"], "CANDIDATE_IMAGE_CHANGED")
    labels = {
        "org.opencontainers.image.revision": plan["revision"],
        guard.PACKAGE_RUNTIME_LABELS[0]: plan["runtime_manifest_sha256"],
        guard.PACKAGE_RUNTIME_LABELS[1]: plan["runtime_sha256"],
        guard.PACKAGE_RUNTIME_LABELS[2]: plan["bootstrap_sha256"],
    }
    need(all(image["Config"].get("Labels", {}).get(key) == value for key, value in labels.items()),
         "CANDIDATE_IMAGE_SOURCE_MISMATCH")
    config = image["Config"]
    need(config.get("Entrypoint") == guard.PACKAGE_RUNTIME_ENTRYPOINT and
         config.get("Cmd") in (None, []) and config.get("User") == "0:0" and
         config.get("WorkingDir") == "/app/runtime" and
         set(guard.env_map(config.get("Env"))) <= {"PATH", "NODE_VERSION", "YARN_VERSION", "NODE_ENV"} and
         not config.get("Volumes") and not config.get("Healthcheck") and not config.get("OnBuild"),
         "CANDIDATE_IMAGE_POLICY_CHANGED")
    worker = ops.image(plan["worker_image"])
    need(worker["Id"] == plan["worker_image"] and
         all(worker["Config"].get("Labels", {}).get(key) == value for key, value in {
             "org.opencontainers.image.revision": plan["revision"],
             "com.tadazz.package-worker.source-manifest-sha256": plan["source_manifest_sha256"],
             "com.tadazz.package-worker.sdk-sha256": files[SDK],
         }.items()), "QUALIFIED_WORKER_IMAGE_CHANGED")
    return labels


def preflight(plan, ops):
    labels = input_proof(plan, ops)
    observation = observe(ops)
    need(all(plan.get(key) == value for key, value in observation["public"].items()), "CURRENT_STATE_CHANGED")
    image_env = guard.env_map(ops.image(plan["image"])["Config"].get("Env"))
    old_image_env = guard.env_map(ops.image(plan["current_image"])["Config"].get("Env"))
    need(image_env == old_image_env, "RUNTIME_BASE_ENV_CHANGED")
    ops.probe()
    return observation, labels


def unchanged_shared(plan, secret, ops):
    app = ops.container("tadazz")
    need(app is not None and app["Id"] == plan["app_container"] and
         app["Image"] == plan["app_image"] and stable(app), "APPLICATION_IDENTITY_CHANGED")
    need(secret_state() == secret, "CAPABILITY_FILE_CHANGED")


def require_old(plan, ops):
    old = ops.container(plan["current_container"])
    need(old is not None and old["Image"] == plan["current_image"] and
         policy_digest(old) == plan["current_policy_sha256"], "PREVIOUS_CONTAINER_POLICY_CHANGED")
    return old


def await_health(identifier, revision, expected_policy, seconds, ops):
    deadline = ops.now() + seconds
    while True:
        current = ops.container(NAME)
        need(current is not None and current["Id"] == identifier and
             policy_digest(current) == expected_policy, "RUNTIME_IDENTITY_OR_POLICY_CHANGED")
        validate_runtime(ops, current, revision)
        try:
            ops.probe()
            return current
        except (GuardFailure, OSError, ValueError):
            need(ops.now() < deadline, "RUNTIME_HEALTH_FAILED")
            ops.wait()


def failure_code(error):
    value = str(error)
    return value if isinstance(error, GuardFailure) and re.fullmatch(r"[A-Z0-9_.:-]{1,160}", value) else type(error).__name__


def perform_and_confirm(action, confirm):
    # Docker may complete an operation even when its response is lost. One fresh
    # inspection must prove completion; never retry a mutation on uncertainty.
    try:
        action()
    except Exception:
        return confirm()
    return confirm()


def rollback(plan, secret, run_id, candidate_name, rollback_name, failed_name, candidate_id, ops):
    # Reconcile actual identities even if Docker performed an operation but its
    # response was lost. Never overwrite an unrelated name or changed policy.
    candidate = ops.container(candidate_name)
    named = ops.container(NAME)
    if named is not None and named["Config"].get("Labels", {}).get("com.tadazz.runtime.deployment") == run_id:
        candidate = named
    if candidate is not None:
        need(candidate["Config"].get("Labels", {}).get("com.tadazz.runtime.deployment") == run_id and
             candidate["Image"] == plan["image"] and
             (candidate_id is None or candidate["Id"] == candidate_id), "UNKNOWN_CANDIDATE")
        owned_id = candidate["Id"]
        observed_policy = policy_digest(candidate)

        def confirm_candidate(name, stopped):
            found = ops.container(owned_id)
            need(found is not None and found["Id"] == owned_id and found["Image"] == plan["image"] and
                 found["Config"].get("Labels", {}).get("com.tadazz.runtime.deployment") == run_id and
                 policy_digest(found) == observed_policy and found["Name"] == name,
                 "CANDIDATE_RECOVERY_IDENTITY_CHANGED")
            if stopped:
                need(found["State"].get("Running") is False and not found["State"].get("Restarting"),
                     "CANDIDATE_RECOVERY_NOT_STOPPED")
            return found

        if candidate["State"].get("Running"):
            old_name = candidate["Name"]
            candidate = perform_and_confirm(
                lambda: ops.stop(owned_id), lambda: confirm_candidate(old_name, True))
        if candidate["Name"] == "/" + NAME:
            need(ops.container(failed_name) is None, "FAILED_NAME_OCCUPIED")
            perform_and_confirm(
                lambda: ops.rename(owned_id, failed_name),
                lambda: confirm_candidate("/" + failed_name, True))
    unchanged_shared(plan, secret, ops)
    old = require_old(plan, ops)
    need(old["Name"] in {"/" + NAME, "/" + rollback_name}, "PREVIOUS_CONTAINER_NAME_CHANGED")
    named = ops.container(NAME)
    need(named is None or named["Id"] == old["Id"], "ROLLBACK_NAME_OCCUPIED")

    def confirm_previous(running=False):
        restored = require_old(plan, ops)
        active_name = ops.container(NAME)
        need(restored["Name"] == "/" + NAME and active_name is not None and
             active_name["Id"] == restored["Id"], "PREVIOUS_RECOVERY_NAME_CHANGED")
        if running:
            need(stable(restored), "PREVIOUS_RECOVERY_NOT_RUNNING")
        unchanged_shared(plan, secret, ops)
        return restored

    if old["Name"] != "/" + NAME:
        old = perform_and_confirm(lambda: ops.rename(old["Id"], NAME), confirm_previous)
    else:
        old = confirm_previous()
    if not old["State"].get("Running"):
        perform_and_confirm(lambda: ops.start(old["Id"]), lambda: confirm_previous(True))
    await_health(old["Id"], plan["current_revision"], plan["current_policy_sha256"],
                 plan.get("health_seconds", 45), ops)
    unchanged_shared(plan, secret, ops)


def deploy(plan, ops=None, lock_path=LOCK, inherited_lock_fd=None):
    ops = ops or Operations()
    fd = guard.acquire_deploy_lock(inherited_lock_fd, lock_path)
    try:
        observation, labels = preflight(plan, ops)
        original, secret = observation["container"], observation["secret"]
        root = Path(plan["report_dir"])
        need(root.is_absolute() and root.parent.resolve() == root.parent, "UNSAFE_REPORT_PATH")
        guard.plain_path(root.parent, root_owned=True)
        root.mkdir(mode=0o700, exist_ok=False)
        sync_dir(root.parent)
        guard.write_private_json(root / "plan.json", plan)
        guard.write_private_json(root / "runtime.before.json", {
            "Id": original["Id"], "Name": original["Name"], **policy(original),
        })
        sync_dir(root)
        run_id = uuid.uuid4().hex
        candidate_name = "tadazz-runtime-candidate-" + run_id
        rollback_name = "tadazz-runtime-rollback-" + run_id
        failed_name = "tadazz-runtime-failed-" + run_id
        report = {
            "action": "deploy", "success": False, "phase": "stage",
            "revision": plan["revision"], "image": plan["image"],
            "previousContainer": original["Id"], "previousImage": original["Image"],
            "candidateName": candidate_name, "rollbackName": rollback_name,
            "applicationChanged": False, "proxyChanged": False, "customerStorageChanged": False,
        }
        payload = copy.deepcopy(original["Config"])
        payload.update(Image=plan["image"], HostConfig=copy.deepcopy(original["HostConfig"]))
        payload["Labels"] = {**payload.get("Labels", {}), **labels, "com.tadazz.runtime.deployment": run_id}
        candidate_id = None
        try:
            need(ops.container(candidate_name) is None and ops.container(rollback_name) is None and
                 ops.container(failed_name) is None, "OWNED_NAME_COLLISION")
            candidate_id = ops.create(candidate_name, payload)
            need(isinstance(candidate_id, str) and re.fullmatch(r"[a-f0-9]{64}", candidate_id),
                 "CANDIDATE_ID_INVALID")
            report["candidateContainer"] = candidate_id
            candidate = ops.container(candidate_id)
            expected = copy.deepcopy(original)
            expected["Config"] = {key: value for key, value in payload.items() if key != "HostConfig"}
            candidate_policy = policy_digest(expected)
            need(candidate is not None and not candidate["State"].get("Running") and
                 candidate["Image"] == plan["image"] and candidate["Name"] == "/" + candidate_name and
                 policy_digest(candidate) == candidate_policy, "STAGED_CONTAINER_POLICY_CHANGED")
            for filename, pin in (
                ("runtime.mjs", plan["runtime_sha256"]),
                ("runtime-source-manifest.json", plan["runtime_manifest_sha256"]),
                ("bootstrap.mjs", plan["bootstrap_sha256"]),
            ):
                need(ops.file_hash(candidate_id, filename) == pin, "IMAGE_ARTIFACT_BYTES_CHANGED")
            report["imageBytesVerified"] = True
            # A final read-only admission immediately precedes the first live mutation.
            fresh, _ = preflight(plan, ops)
            need(fresh["secret"] == secret, "CAPABILITY_FILE_CHANGED")
            report["phase"] = "replace"
            ops.stop(original["Id"])
            old = require_old(plan, ops)
            need(not old["State"].get("Running"), "PREVIOUS_RUNTIME_NOT_STOPPED")
            unchanged_shared(plan, secret, ops)
            named = ops.container(NAME)
            need(named is not None and named["Id"] == original["Id"], "LIVE_NAME_CHANGED")
            ops.rename(original["Id"], rollback_name)
            need(ops.container(NAME) is None, "LIVE_NAME_OCCUPIED")
            need(require_old(plan, ops)["Name"] == "/" + rollback_name, "PREVIOUS_CONTAINER_NAME_CHANGED")
            unchanged_shared(plan, secret, ops)
            ops.rename(candidate_id, NAME)
            ops.start(candidate_id)
            report["phase"] = "verify"
            await_health(candidate_id, plan["revision"], candidate_policy,
                         plan.get("health_seconds", 45), ops)
            unchanged_shared(plan, secret, ops)
            old = require_old(plan, ops)
            need(old["Name"] == "/" + rollback_name and not old["State"].get("Running"),
                 "PREVIOUS_RUNTIME_NOT_RETAINED")
            input_proof(plan, ops)
            final = ops.container(NAME)
            need(final is not None and final["Id"] == candidate_id and stable(final) and
                 policy_digest(final) == candidate_policy, "FINAL_RUNTIME_POLICY_CHANGED")
            require_old(plan, ops)
            unchanged_shared(plan, secret, ops)
            report.update(success=True, phase="verified", capabilityFileUnchanged=True,
                          previousContainerRetained=True, candidatePolicySha256=candidate_policy)
        except Exception as error:
            report["failureCode"] = failure_code(error)
            try:
                rollback(plan, secret, run_id, candidate_name, rollback_name, failed_name, candidate_id, ops)
                report.update(rolledBack=True, capabilityFileUnchanged=True)
            except Exception as rollback_error:
                report.update(reconciliationRequired=True, rollbackFailureCode=failure_code(rollback_error))
        report["receiptPersisted"] = True
        try:
            guard.write_private_json(root / "result.json", report)
            sync_dir(root)
        except Exception as receipt_error:
            # Keep the actual activation/rollback result in stdout even when its
            # receipt cannot be persisted. Do not undo a healthy runtime for I/O.
            report.update(receiptPersisted=False, receiptFailureCode=failure_code(receipt_error))
        return report
    finally:
        os.close(fd)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--action", choices=("inspect", "preflight", "deploy"), default="preflight")
    parser.add_argument("--plan", type=Path)
    parser.add_argument("--release-lock-fd", type=int, help="Inherited verified canonical flock FD from the release transaction owner")
    args = parser.parse_args()
    try:
        need(os.geteuid() == 0, "ROOT_REQUIRED")
        os.umask(0o077)
        ops = Operations()
        if args.action == "inspect":
            need(args.plan is None, "INSPECT_DOES_NOT_TAKE_PLAN")
            report = {"action": "inspect", "productionChanged": False, **observe(ops)["public"]}
        else:
            need(args.plan is not None, "PLAN_REQUIRED")
            plan = json.loads(read_owned(args.plan))
            if args.action == "preflight":
                preflight(plan, ops)
                report = {
                    "action": "preflight", "success": True, "productionChanged": False,
                    "revision": plan["revision"], "image": plan["image"],
                    "imageBytesVerified": False,
                    "nextGate": "stopped-candidate-artifact-verification-before-live-replacement",
                }
            else:
                report = deploy(plan, ops, inherited_lock_fd=args.release_lock_fd)
    except Exception as error:
        report = {"success": False, "phase": "preflight", "failureCode": failure_code(error)}
    print(json.dumps(report, sort_keys=True))
    return 0 if (report.get("success", report.get("action") == "inspect") and
                 report.get("receiptPersisted", True)) else 1


if __name__ == "__main__":
    raise SystemExit(main())
