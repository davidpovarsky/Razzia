"""Upgrade acceptance boundaries using synthetic state only; no production I/O."""
import copy
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("activity_upgrade_tested", Path(__file__).with_name("upgrade-activity.py"))
upgrade = importlib.util.module_from_spec(spec)
spec.loader.exec_module(upgrade)

CONTAINER = "a" * 64
IMAGE = "sha256:" + "b" * 64
LIVE = {"Id": CONTAINER, "Image": IMAGE, "State": {"Running": True, "Pid": 123}}
PREPARED = {key: True for key in ("prepared", "allNonFixtureTablesEqual", "nativeAdmissionHeld",
                                 "noLiveDatabaseConnectionOpened", "orphanWalReplayVerified")}
REPAIRED = {**{key: True for key in ("success", "allNonFixtureTablesPreserved", "fixtureAccountsDisabled",
                 "fixtureSessionsRemoved", "oldNativeProcessStoppedBeforeMutation", "finalOrphanStatePreserved", "finalNonFixtureViewsEqual")},
            "databaseReplacedOrRestored": False}


class UpgradeTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix="activity-upgrade-test-")
        self.root = Path(self.directory.name)
        os.chmod(self.root, 0o700)
        self.flag = upgrade.activity.OwnedDrainFlag(self.root / upgrade.activity.DRAIN_NAME, "owned-test")

    def tearDown(self):
        self.directory.cleanup()

    def environment(self):
        return ["JWT_SECRET=unchanged-existing", "CONFIG_PATH=/app/config",
                "TADAZZ_ACTIVITY_ENABLED=true", "TADAZZ_ACTIVITY_RELEASE_REVISION=" + "c" * 40,
                "TADAZZ_ACTIVITY_HMAC_KEY=" + "h" * 48, "TADAZZ_ACTIVITY_OPERATOR_KEY=" + "o" * 48,
                "TADAZZ_ACTIVITY_RETENTION_DAYS=31", "TADAZZ_ACTIVITY_ADMINS=existing-only",
                "EXISTING_MULTILINE_VALUE=line-one\nline-two"]

    def test_environment_changes_only_existing_revision_with_exact_order_and_secret_preservation(self):
        before = self.environment()
        after = upgrade.upgrade_environment(before, "d" * 40)
        self.assertEqual(len(before), len(after))
        changes = [(old, new) for old, new in zip(before, after) if old != new]
        self.assertEqual(changes, [("TADAZZ_ACTIVITY_RELEASE_REVISION=" + "c" * 40,
                                    "TADAZZ_ACTIVITY_RELEASE_REVISION=" + "d" * 40)])
        self.assertEqual(after[-1], "EXISTING_MULTILINE_VALUE=line-one\nline-two")

    def test_unidentified_or_ambiguous_installed_environment_is_rejected(self):
        variants = [self.environment() + ["JWT_SECRET=duplicate"],
                    [item for item in self.environment() if not item.startswith(upgrade.REVISION_KEY + "=")],
                    [item.replace("TADAZZ_ACTIVITY_ENABLED=true", "TADAZZ_ACTIVITY_ENABLED=false") for item in self.environment()],
                    [item for item in self.environment() if not item.startswith("TADAZZ_ACTIVITY_HMAC_KEY=")]]
        for values in variants:
            with self.subTest(values=len(values)), self.assertRaises(RuntimeError):
                upgrade.upgrade_environment(values, "d" * 40)
        for revision in ("", "bad", "D" * 40):
            with self.subTest(revision=revision), self.assertRaises(RuntimeError):
                upgrade.upgrade_environment(self.environment(), revision)

    def held_gate(self, status, trace):
        lock = self.root / "release.lock"
        def native_status():
            self.flag.verify()
            with lock.open("a") as other:
                with self.assertRaises(BlockingIOError):
                    fcntl.flock(other, fcntl.LOCK_EX | fcntl.LOCK_NB)
            trace.append("authenticated-native-status")
            return status
        return upgrade.NativeHeldBootstrapGate(flag=self.flag, native_status=native_status,
            expected_container=CONTAINER, expected_image=IMAGE, release_dir=self.root,
            room_evidence=lambda _: {"count": 0}, lock_path=str(lock),
            system=SimpleNamespace(inspect=lambda: copy.deepcopy(LIVE)))

    def test_native_hold_and_status_are_inside_global_lock_before_full_tcp_gate(self):
        trace = []
        owner = self.held_gate({"draining": True, "activeRooms": 0}, trace)
        def full_gate(instance):
            self.flag.verify()
            trace.append("full-syn-nginx-tcp-gate")
            instance.receipt["ready"] = True
            return instance
        with patch.object(upgrade.gate_module.BootstrapReleaseGate, "enter", full_gate):
            with owner:
                self.assertEqual(trace, ["authenticated-native-status", "full-syn-nginx-tcp-gate"])
        self.assertTrue(owner.receipt["restored"])
        self.flag.verify()
        self.flag.remove()

    def test_busy_or_unknown_native_status_never_enters_full_gate(self):
        for status in ({"draining": False, "activeRooms": 0}, {"draining": True, "activeRooms": 1},
                       {"draining": True, "activeRooms": False}, {}):
            with self.subTest(status=status):
                trace = []
                # Each transaction needs distinct private final receipt paths.
                with tempfile.TemporaryDirectory(dir=self.root) as folder:
                    old_root, old_flag = self.root, self.flag
                    self.root = Path(folder)
                    self.flag = upgrade.activity.OwnedDrainFlag(self.root / upgrade.activity.DRAIN_NAME, "owned-test")
                    owner = self.held_gate(status, trace)
                    with patch.object(upgrade.gate_module.BootstrapReleaseGate, "enter") as full_gate:
                        with self.assertRaises(RuntimeError):
                            with owner:
                                self.fail("must refuse")
                        full_gate.assert_not_called()
                    self.flag.verify()
                    self.flag.remove()
                    self.root, self.flag = old_root, old_flag

    def test_foreign_flag_is_never_adopted_and_native_status_is_not_called(self):
        self.flag.path.write_text("foreign-transaction")
        trace = []
        owner = self.held_gate({"draining": True, "activeRooms": 0}, trace)
        with patch.object(upgrade.gate_module.BootstrapReleaseGate, "enter") as full_gate:
            with self.assertRaises(FileExistsError):
                with owner:
                    self.fail("must refuse")
            full_gate.assert_not_called()
        self.assertEqual(trace, [])
        self.assertEqual(self.flag.path.read_text(), "foreign-transaction")

    def test_foreign_or_unknown_hold_is_not_reported_as_resumed(self):
        self.assertTrue(upgrade.admission_resumed(self.flag))
        self.flag.path.write_text("foreign-transaction")
        self.assertFalse(upgrade.admission_resumed(self.flag))
        with patch.object(Path, "lstat", side_effect=PermissionError("synthetic")):
            self.assertFalse(upgrade.admission_resumed(self.flag))

    def nginx_fixture(self, *, exit_code=0, running=False):
        instance = upgrade.UpgradeRelease.__new__(upgrade.UpgradeRelease)
        instance.root, instance.nginx_fixture = self.root, "owned-nginx-test"
        instance.value = {"revision": "d" * 40}
        created = "e" * 64
        dump = b"# configuration file /etc/nginx/nginx.conf:\nevents {}\nhttp {}\n"
        calls, commands, owners = [], [], []
        def owner(name, identity):
            self.assertEqual((name, identity), (instance.nginx_fixture, created))
            owners.append(identity)
        def api(method, path, payload):
            calls.append((method, path, copy.deepcopy(payload)))
            if path.startswith("/containers/create?"):
                return {"Id": created}
            self.assertEqual((method, path, payload), ("POST", "/containers/" + created + "/start", None))
        def inspect(identity):
            self.assertEqual(identity, created)
            return {"State": {"Running": running, "ExitCode": exit_code}}
        def command(parts, **_):
            commands.append(parts)
            if parts == ["docker", "logs", created]:
                return dump
            self.assertEqual(parts, ["docker", "rm", "-f", created])
            return b""
        instance.base = SimpleNamespace(require_name_available=lambda name: self.assertEqual(name, instance.nginx_fixture),
                                        require_name_owner=owner, command=command)
        instance.ops = SimpleNamespace(docker_api=api, inspect=inspect)
        return instance, created, dump, calls, commands, owners

    def test_nginx_qualification_uses_only_disposable_owner_correct_runtime_mounts(self):
        instance, created, dump, calls, commands, owners = self.nginx_fixture()
        with patch.object(upgrade, "BASE_NGINX_SHA", hashlib.sha256(dump).hexdigest()):
            evidence = instance.qualify_current_nginx(LIVE)
        payload = calls[0][2]
        self.assertEqual(payload["Image"], LIVE["Image"])
        self.assertEqual(payload["Entrypoint"], ["/usr/sbin/nginx"])
        self.assertEqual(payload["Cmd"], ["-T", "-g", "daemon off;"])
        self.assertNotIn("User", payload)  # Retain the independently inspected image root user.
        self.assertNotIn("Env", payload)
        isolation = payload["HostConfig"]
        self.assertEqual(isolation["NetworkMode"], "none")
        self.assertTrue(isolation["ReadonlyRootfs"])
        self.assertEqual(isolation["CapDrop"], ["ALL"])
        self.assertEqual(isolation["SecurityOpt"], ["no-new-privileges"])
        self.assertFalse(set(isolation) & {"Binds", "Mounts", "PortBindings", "Privileged", "CapAdd"})
        roots = {"/var/lib/nginx", "/var/lib/nginx/logs", "/var/lib/nginx/tmp", "/var/log/nginx", "/run/nginx"}
        children = {"/var/lib/nginx/tmp/" + name for name in ("client_body", "proxy", "fastcgi", "uwsgi", "scgi")}
        self.assertEqual(set(isolation["Tmpfs"]), roots | children)
        for path, options in isolation["Tmpfs"].items():
            parts = options.split(",")
            self.assertTrue({"rw", "nosuid", "nodev"} <= set(parts))
            values = dict(item.split("=", 1) for item in parts if "=" in item)
            self.assertEqual(values, {"size": "1048576", "uid": "0" if path in roots else "100",
                                      "gid": "0" if path in roots else "101", "mode": "0755" if path in roots else "0700"})
        self.assertEqual(evidence["inspectionUser"], "image-default-root")
        self.assertEqual(evidence["runtimeTmpfs"], isolation["Tmpfs"])
        self.assertEqual(evidence["configurationSha256"], hashlib.sha256(dump).hexdigest())
        self.assertEqual(json.loads((self.root / "nginx-base-qualification.json").read_text()), evidence)
        self.assertEqual(commands[-1], ["docker", "rm", "-f", created])
        self.assertEqual(owners, [created, created])

    def test_failed_timed_out_or_changed_nginx_probe_removes_only_owned_fixture_without_qualification(self):
        for failure in ("nonzero", "timeout", "configuration-drift"):
            with self.subTest(failure=failure):
                instance, created, _, _, commands, owners = self.nginx_fixture(
                    exit_code=1 if failure == "nonzero" else 0, running=failure == "timeout")
                with patch.object(upgrade.time, "monotonic", side_effect=[0, 16]):
                    with self.assertRaises(RuntimeError):
                        instance.qualify_current_nginx(LIVE)
                self.assertFalse((self.root / "nginx-base-qualification.json").exists())
                self.assertEqual(commands[-1], ["docker", "rm", "-f", created])
                self.assertEqual(owners, [created, created])

    def recovery_case(self, *, prepare_failure=False, repair_failure=False, snapshot_failure=False, repaired=None):
        trace = []
        self.flag.create()
        original, maintenance = {"original": True}, {"maintenance": True}
        owner = SimpleNamespace(receipt={"ready": True}, gated=maintenance, restore_target=original,
                                zero_rooms=lambda: trace.append("zero-rooms"))
        def prepare(live, *, drain_flag):
            self.assertIs(drain_flag, self.flag)
            self.assertEqual(live, LIVE)
            trace.append("capture-live-orphans")
            if prepare_failure:
                raise RuntimeError("nonfixture divergence")
            return copy.deepcopy(PREPARED)
        def repair(live):
            trace.append("verify-final-orphans-and-revoke-owned")
            if repair_failure:
                raise RuntimeError("final orphan proof failed")
            return copy.deepcopy(REPAIRED if repaired is None else repaired)
        def baseline():
            trace.append("coherent-snapshot-and-backup")
            if snapshot_failure:
                raise RuntimeError("snapshot unavailable")
            return {"baseline": "synthetic"}
        recovery = SimpleNamespace(prepare=prepare, repair_stopped=repair)
        return trace, owner, recovery, baseline, lambda: trace.append("stop-exact-old-container")

    def test_recovery_captures_orphans_before_stop_and_baseline_only_after_final_proof(self):
        trace, owner, recovery, baseline, stop = self.recovery_case()
        result, evidence = upgrade.recover_before_candidate(recovery, LIVE, self.flag, owner, stop, baseline)
        self.assertEqual(trace, ["zero-rooms", "capture-live-orphans", "zero-rooms", "stop-exact-old-container",
                                 "verify-final-orphans-and-revoke-owned", "coherent-snapshot-and-backup"])
        self.assertEqual(result, {"baseline": "synthetic"})
        self.assertTrue(evidence["finalOrphanStatePreserved"])
        self.assertTrue(evidence["finalNonFixtureViewsEqual"])
        self.assertEqual(owner.restore_target, {"original": True})

    def test_pre_stop_divergence_retains_public_hold_without_stopping(self):
        trace, owner, recovery, baseline, stop = self.recovery_case(prepare_failure=True)
        with self.assertRaises(RuntimeError):
            upgrade.recover_before_candidate(recovery, LIVE, self.flag, owner, stop, baseline)
        self.assertNotIn("stop-exact-old-container", trace)
        self.assertNotIn("coherent-snapshot-and-backup", trace)
        self.assertIs(owner.restore_target, owner.gated)
        self.flag.verify()

    def test_post_stop_proof_failure_retains_maintenance_and_owned_flag(self):
        trace, owner, recovery, baseline, stop = self.recovery_case(repair_failure=True)
        with self.assertRaises(RuntimeError):
            upgrade.recover_before_candidate(recovery, LIVE, self.flag, owner, stop, baseline)
        self.assertIn("stop-exact-old-container", trace)
        self.assertNotIn("coherent-snapshot-and-backup", trace)
        self.assertIs(owner.restore_target, owner.gated)
        self.assertTrue(owner.receipt["maintenanceRetainedForAccountRecovery"])
        self.flag.verify()

    def test_missing_final_orphan_attestation_cannot_establish_coherent_baseline(self):
        repaired = {**REPAIRED, "finalNonFixtureViewsEqual": False}
        trace, owner, recovery, baseline, stop = self.recovery_case(repaired=repaired)
        with self.assertRaises(RuntimeError):
            upgrade.recover_before_candidate(recovery, LIVE, self.flag, owner, stop, baseline)
        self.assertNotIn("coherent-snapshot-and-backup", trace)
        self.assertIs(owner.restore_target, owner.gated)

    def test_backup_failure_still_retains_hold_before_any_candidate_start(self):
        trace, owner, recovery, baseline, stop = self.recovery_case(snapshot_failure=True)
        with self.assertRaises(RuntimeError):
            upgrade.recover_before_candidate(recovery, LIVE, self.flag, owner, stop, baseline)
        self.assertEqual(trace[-1], "coherent-snapshot-and-backup")
        self.assertIs(owner.restore_target, owner.gated)
        self.flag.verify()

    def test_recovery_deadline_expires_and_does_not_leave_an_armed_alarm(self):
        with self.assertRaises(TimeoutError):
            with upgrade.bounded_recovery(.01):
                time.sleep(.05)
        self.assertEqual(upgrade.signal.getitimer(upgrade.signal.ITIMER_REAL), (0.0, 0.0))

    def test_exact_candidate_probe_checks_post_start_external_revocation_then_restores_shared_probe(self):
        instance = upgrade.UpgradeRelease.__new__(upgrade.UpgradeRelease)
        original = upgrade.activity.ACTIVITY_PROBE
        seen = []
        def qualify(_, candidate):
            self.assertEqual(candidate, "exact-candidate")
            seen.append(upgrade.activity.ACTIVITY_PROBE)
            raise RuntimeError("synthetic qualification failure")
        with patch.object(upgrade.activity.ActivityRelease, "qualify_activity", qualify):
            with self.assertRaises(RuntimeError):
                instance.qualify_activity("exact-candidate")
        self.assertEqual(upgrade.activity.ACTIVITY_PROBE, original)
        self.assertIn("await verifyUpgradeAccountCoherence();", seen[0])
        self.assertIn("post-start external revocation not observed", seen[0])


if __name__ == "__main__":
    unittest.main()
