"""Application transaction controls: real private files/flock and fault injection.

Docker/systemd/HTTP are replaced only in these operator control tests. They do
not establish native product qualification or authorize a production release.
The inherited lock/owned flag and receipt parsers run their real implementations.
"""
import copy
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


APP = load("app_only_test_controller", "release-application-transaction.py")
TX = load("app_only_test_base", "release-transaction.py")
GUARD = load("app_only_test_guard", "deploy-mcp-site.py")
WORKER = load("app_only_test_worker", "roll-forward-package-worker.py")
BASE_TESTS = load("app_only_existing_control_tests", "test_release_transaction.py")


def put(path, value, mode=0o600):
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = value if isinstance(value, bytes) else TX.canonical(value)
    path.write_bytes(raw)
    path.chmod(mode)
    return APP.digest(raw)


@unittest.skipUnless(sys.platform == "linux" and os.geteuid() == 0, "Linux/root ownership contract")
class BundleTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="tadazz-app-plan-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.operators = self.root / "operators"
        files = {}
        for name in APP.OPERATORS:
            files["extensions/deployment/" + name] = put(self.operators / name, b"# exact reviewed input\n")
        self.manifest = {"revision": "a" * 40, "appRevision": "a" * 40, "files": files}
        manifest_path = self.root / "source-manifest.json"
        manifest_pin = put(manifest_path, self.manifest)
        self.release = self.root / "release"
        self.release.mkdir()
        self.plan = {
            "format": "tadazz-application-release-transaction-v1",
            "revision": "a" * 40, "source_manifest": str(manifest_path),
            "source_manifest_sha256": manifest_pin,
            "application": {"image": "sha256:" + "b" * 64, "image_sha256": "sha256:" + "b" * 64,
                "expected_container": "c" * 64, "expected_image": "sha256:" + "d" * 64,
                "expected_build_base_image": "sha256:" + "e" * 64, "expected_gateway": "f" * 64,
                "expected_running_count": 7, "release_dir": str(self.release),
                "stage_manifest_sha256": "1" * 64, "expected_config_sha256": "2" * 64,
                "expected_jwk_x": "public-key", "client_id": "synthetic",
                "redirect_uri": ["https://host.example.invalid/callback"]},
            "runtime": {"container": "3" * 64, "image": "sha256:" + "4" * 64, "revision": "5" * 40},
            "worker": {"current_worker": "/opt/tadazz-package-runtime/releases/" + "6" * 40 + "/package-build-worker.py",
                "current_worker_sha256": "7" * 64, "current_image": "sha256:" + "8" * 64,
                "current_override_sha256": "9" * 64, "unit_sha256": "a" * 64, "timer_sha256": "b" * 64},
            "report_dir": str(self.release / "application-transaction-test")}
        self.path = self.root / "plan.json"

    def save(self):
        return put(self.path, self.plan)

    def read(self):
        return APP.load_bundle(self.path, self.save(), self.operators)

    def test_exact_existing_identities_and_every_operator_byte_are_bound(self):
        plan, bound, raw = self.read()
        self.assertEqual(plan, self.plan)
        self.assertEqual(len(bound), len(APP.OPERATORS) + 2)
        self.assertNotIn("runtime_plan", plan)
        self.assertNotIn("worker_plan", plan)

    def test_mutated_helper_cannot_be_imported_or_run(self):
        pin = self.save()
        marker = self.root / "executed"
        put(self.operators / "deploy-mcp-site.py",
            ("from pathlib import Path\nPath(" + repr(str(marker)) + ").touch()\n").encode())
        with self.assertRaisesRegex(APP.TransactionError, "INPUT_DIGEST_MISMATCH"):
            APP.load_bundle(self.path, pin, self.operators)
        self.assertFalse(marker.exists())

    def test_missing_operator_and_wrong_source_revision_refused(self):
        for mutate, error in (
            (lambda m: m["files"].pop("extensions/deployment/release-transaction.py"), "OPERATOR_SOURCE"),
            (lambda m: m.update(appRevision="f" * 40), "SOURCE_REVISION")):
            with self.subTest(error=error):
                value = copy.deepcopy(self.manifest)
                mutate(value)
                self.plan["source_manifest_sha256"] = put(Path(self.plan["source_manifest"]), value)
                with self.assertRaisesRegex(APP.TransactionError, error):
                    self.read()

    def test_rollout_fields_bypass_fields_and_mutable_tags_are_rejected(self):
        original = copy.deepcopy(self.plan)
        changes = [
            lambda p: p.update(runtime_plan="unused"),
            lambda p: p.update(skip_native_qualification=True),
            lambda p: p["worker"].update(image="sha256:" + "a" * 64),
            lambda p: p["application"].update(image="tadazz:latest"),
            lambda p: p.update(drain_seconds=True),
            lambda p: p.update(report_dir=str(self.root / "outside")),
        ]
        for change in changes:
            with self.subTest(change=changes.index(change)):
                self.plan = copy.deepcopy(original)
                change(self.plan)
                with self.assertRaises(APP.TransactionError):
                    self.read()

    def test_private_mode_symlink_hardlink_and_duplicate_json_are_rejected(self):
        pin = self.save()
        self.path.chmod(0o644)
        with self.assertRaisesRegex(APP.TransactionError, "UNSAFE_INPUT_FILE"):
            APP.load_bundle(self.path, pin, self.operators)
        self.path.chmod(0o600)
        alias = self.root / "alias.json"
        alias.symlink_to(self.path)
        with self.assertRaisesRegex(APP.TransactionError, "UNSAFE_INPUT_PATH"):
            APP.load_bundle(alias, pin, self.operators)
        alias.unlink()
        os.link(self.path, alias)
        with self.assertRaisesRegex(APP.TransactionError, "UNSAFE_INPUT_FILE"):
            APP.load_bundle(self.path, pin, self.operators)
        alias.unlink()
        with self.assertRaisesRegex(APP.TransactionError, "DUPLICATE_JSON_FIELD"):
            APP.parse_json(b'{"format":1,"format":2}')

    def test_existing_report_directory_is_never_overwritten(self):
        Path(self.plan["report_dir"]).mkdir()
        with self.assertRaisesRegex(APP.TransactionError, "REPORT_DIRECTORY_UNSAFE"):
            self.read()


@unittest.skipUnless(sys.platform == "linux" and os.geteuid() == 0, "Linux/root ownership contract")
class ReceiptPinTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="tadazz-app-receipts-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.pins = {name: put(self.root / "evidence" / (name + "-receipt.json"),
                              {"nativeReceipt": name}) for name in APP.RECEIPTS}

    def ops(self, pins=None):
        obj = APP.Operations.__new__(APP.Operations)
        obj.tx, obj.bound, obj.private_inputs, obj.read_limits = TX, {}, set(), {}
        pin = put(self.root / "stage-manifest.json", {"receiptSha256": self.pins if pins is None else pins})
        obj.plan = {"application": {"release_dir": str(self.root), "stage_manifest_sha256": pin}}
        return obj

    def test_all_seven_stage_receipts_required_and_rechecked_at_boundaries(self):
        obj = self.ops()
        obj.pin_native_receipts()
        obj.assert_inputs()
        self.assertEqual(len(obj.bound), 8)
        put(self.root / "evidence/launch-receipt.json", {"changed": True})
        with self.assertRaisesRegex(TX.TransactionError, "INPUT_DIGEST_MISMATCH"):
            obj.assert_inputs()

    def test_missing_receipt_or_missing_membership_fails_closed(self):
        obj = self.ops({k: v for k, v in self.pins.items() if k != "full_show"})
        with self.assertRaisesRegex(APP.TransactionError, "NATIVE_QUALIFICATION_RECEIPTS_REQUIRED"):
            obj.pin_native_receipts()
        obj = self.ops()
        (self.root / "evidence/browser-receipt.json").unlink()
        with self.assertRaises(FileNotFoundError):
            obj.pin_native_receipts()

    def test_receipt_permission_cannot_be_relaxed_after_preflight(self):
        obj = self.ops()
        obj.pin_native_receipts()
        (self.root / "evidence/host-receipt.json").chmod(0o644)
        with self.assertRaisesRegex(TX.TransactionError, "UNSAFE_INPUT_FILE"):
            obj.assert_inputs()


@unittest.skipUnless(sys.platform == "linux" and os.geteuid() == 0, "Linux/root ownership contract")
class DualLockTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="tadazz-app-dual-lock-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.ops = APP.Operations.__new__(APP.Operations)
        self.ops.guard = GUARD
        self.ops.canonical_lock_path = self.root / "canonical.lock"
        self.ops.legacy_lock_path = self.root / "legacy.lock"
        self.ops.legacy_lock_fd = None
        self.alias = mock.patch.object(APP, "LEGACY_ALIAS", self.ops.legacy_lock_path)
        self.alias.start()
        self.addCleanup(self.alias.stop)

    def assert_locked(self, path):
        fd = os.open(path, os.O_RDWR)
        try:
            with self.assertRaises(BlockingIOError):
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        finally:
            os.close(fd)

    def test_both_real_locks_held_and_only_canonical_inherited_by_child(self):
        parent = self.ops.acquire()
        legacy = self.ops.legacy_lock_fd
        try:
            self.ops.verify_lock(parent)
            for path in (self.ops.canonical_lock_path, self.ops.legacy_lock_path):
                self.assert_locked(path)
            code = """
import importlib.util,os,sys
from pathlib import Path
spec=importlib.util.spec_from_file_location("guard",sys.argv[1])
guard=importlib.util.module_from_spec(spec);spec.loader.exec_module(guard)
fd=guard.acquire_deploy_lock(int(sys.argv[2]),Path(sys.argv[3]))
os.close(fd)
try:
 os.fstat(int(sys.argv[4]))
except OSError:
 pass
else:
 raise AssertionError("Legacy lock leaked to application helper")
"""
            child = subprocess.run([sys.executable, "-B", "-c", code, str(HERE / "deploy-mcp-site.py"),
                str(parent), str(self.ops.canonical_lock_path), str(legacy)],
                pass_fds=(parent,), capture_output=True, timeout=10)
            self.assertEqual(child.returncode, 0, child.stderr.decode())
            for path in (self.ops.canonical_lock_path, self.ops.legacy_lock_path):
                self.assert_locked(path)
        finally:
            self.ops.close(parent)
        for path in (self.ops.canonical_lock_path, self.ops.legacy_lock_path):
            self.assertTrue(path.exists())
            fd = GUARD.acquire_deploy_lock(lock_path=path)
            os.close(fd)

    def test_busy_legacy_refuses_transaction_and_releases_only_own_canonical(self):
        legacy = GUARD.acquire_deploy_lock(lock_path=self.ops.legacy_lock_path)
        try:
            with self.assertRaises(BlockingIOError):
                self.ops.acquire()
            canonical = GUARD.acquire_deploy_lock(lock_path=self.ops.canonical_lock_path)
            os.close(canonical)
            self.assert_locked(self.ops.legacy_lock_path)
        finally:
            os.close(legacy)

    def test_busy_canonical_does_not_take_legacy_lock(self):
        canonical = GUARD.acquire_deploy_lock(lock_path=self.ops.canonical_lock_path)
        try:
            with self.assertRaises(BlockingIOError):
                self.ops.acquire()
            legacy = GUARD.acquire_deploy_lock(lock_path=self.ops.legacy_lock_path)
            os.close(legacy)
            self.assert_locked(self.ops.canonical_lock_path)
        finally:
            os.close(canonical)

    def test_replaced_legacy_inode_refuses_boundary_and_never_unlinks_either_file(self):
        canonical = self.ops.acquire()
        original = self.root / "legacy-retained.lock"
        self.ops.legacy_lock_path.rename(original)
        put(self.ops.legacy_lock_path, b"foreign\n")
        try:
            with self.assertRaisesRegex(GUARD.GateError, "DEPLOY_LOCK_UNSAFE"):
                self.ops.verify_lock(canonical)
        finally:
            self.ops.close(canonical)
        self.assertEqual(self.ops.legacy_lock_path.read_bytes(), b"foreign\n")
        self.assertTrue(original.exists())


class Harness:
    """Fault injection around the real lock, owned flag and state machine."""
    def __init__(self, root, fail=None, rooms=0, timer="active"):
        self.root, self.fail = root, fail
        self.plan = {"revision": "a" * 40, "drain_seconds": 2, "settle_seconds": 2}
        self.input_pins = {}
        self.events, self.clock = [], 0
        self.rooms, self.original_timer, self.timer = rooms, timer, timer
        self.lock_path = root / "lock"
        self.flag_path = root / TX.DRAIN
        self.known_app = True
        self.created_flag = None

    def acquire(self):
        self.events.append("lock")
        return GUARD.acquire_deploy_lock(lock_path=self.lock_path)

    def verify_lock(self, fd):
        os.close(GUARD.acquire_deploy_lock(fd, self.lock_path))

    def close(self, fd):
        self.events.append("unlock")
        os.close(fd)

    def flag(self, transaction):
        self.created_flag = TX.OwnedDrainFlag(self.root, transaction)
        return self.created_flag

    def prepare(self):
        self.events.append("prepare")
        if self.fail == "preflight":
            raise APP.TransactionError("PREFLIGHT_FAILED")
        return {}

    def assert_inputs(self):
        pass

    def journal(self, report):
        pass

    def finish(self, report):
        put(self.root / "result.json", report)

    def now(self):
        return self.clock

    def wait(self):
        self.clock += 1

    def status(self):
        if self.fail == "resume-probe" and self.created_flag.removed:
            raise APP.TransactionError("RESUME_PROBE_FAILED")
        return {"newRoomAdmissionHeld": self.flag_path.exists(),
                "count": self.rooms if self.flag_path.exists() else 1}

    def pause_worker(self):
        self.events.append("pause-timer")
        self.timer = "inactive"
        if self.fail == "settle":
            raise APP.TransactionError("BUILD_DID_NOT_SETTLE")

    def quiescent_baseline(self):
        self.events.append("baseline")

    def before_stage(self, stage):
        self.events.append("before-" + stage)
        if self.fail == "pins":
            raise APP.TransactionError("INPUT_DIGEST_MISMATCH")

    def invoke(self, stage, fd):
        self.verify_lock(fd)
        self.created_flag.verify()
        assert self.timer == "inactive"
        assert self.rooms == 0
        assert stage in {"backup", "application"}
        self.events.append(stage)
        if self.fail == "unknown-app" and stage == "application":
            self.known_app = False
        return {"exitCode": 1 if self.fail == stage else 0, "report": {"success": self.fail != stage}}

    def accept(self, stage, result):
        if result["exitCode"]:
            raise APP.TransactionError("CHILD_OPERATION_FAILED")
        if self.fail == "missing-backup-receipt" and stage == "backup":
            raise APP.TransactionError("CHILD_RECEIPT_DIFFERS")
        return {"sha256": "a" * 64}

    def safe_to_resume(self):
        self.events.append("safe-resume")
        if not self.known_app:
            raise APP.TransactionError("APPLICATION_RECONCILIATION_REQUIRED")

    def restore_worker(self):
        self.events.append("restore-timer")
        self.safe_to_resume()
        if self.fail == "timer-restore":
            raise APP.TransactionError("TIMER_STATE_NOT_RESTORED")
        self.timer = self.original_timer
        return self.original_timer


@unittest.skipUnless(sys.platform == "linux" and os.geteuid() == 0, "Linux/root ownership contract")
class TransactionTests(unittest.TestCase):
    def run_case(self, **kwargs):
        tmp = tempfile.TemporaryDirectory(prefix="tadazz-app-transaction-")
        self.addCleanup(tmp.cleanup)
        ops = Harness(Path(tmp.name), **kwargs)
        result = APP.run_transaction(ops)
        # All outcome paths release this test's real flock.
        fd = os.open(ops.lock_path, os.O_RDWR)
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        os.close(fd)
        return ops, result

    def test_only_backup_then_application_under_one_real_lock_and_own_flag(self):
        ops, result = self.run_case()
        self.assertTrue(result["success"])
        self.assertTrue(result["receiptPersisted"])
        self.assertEqual(list(result["steps"]), ["backup", "application"])
        self.assertLess(ops.events.index("backup"), ops.events.index("application"))
        self.assertFalse(ops.flag_path.exists())
        self.assertEqual(result["resumeProof"]["count"], 1)
        self.assertEqual(ops.events[-1], "unlock")
        for key in ("dataRestorePerformed", "workerJobKilled", "forcedRoomClosure", "runtimeReplaced", "workerReplaced"):
            self.assertIs(result[key], False)

    def test_initial_inactive_timer_is_preserved(self):
        ops, result = self.run_case(timer="inactive")
        self.assertTrue(result["success"])
        self.assertEqual(ops.timer, "inactive")

    def test_preflight_failure_creates_no_admission_or_timer_change(self):
        ops, result = self.run_case(fail="preflight")
        self.assertFalse(result["success"])
        self.assertFalse(ops.flag_path.exists())
        self.assertNotIn("pause-timer", ops.events)
        self.assertNotIn("restore-timer", ops.events)

    def test_active_rooms_wait_and_resume_without_stop_or_helper(self):
        ops, result = self.run_case(rooms=2)
        self.assertEqual(result["failureCode"], "ACTIVE_ROOMS_DID_NOT_DRAIN")
        self.assertNotIn("pause-timer", ops.events)
        self.assertFalse(result["steps"])
        self.assertTrue(result["admissionResumeVerified"])
        self.assertEqual(ops.rooms, 2)

    def test_every_pre_activation_failure_compensates_only_owned_states(self):
        for problem in ("settle", "pins", "backup", "missing-backup-receipt"):
            with self.subTest(problem=problem):
                ops, result = self.run_case(fail=problem)
                self.assertFalse(result["success"])
                self.assertNotIn("application", ops.events)
                self.assertEqual(ops.timer, "active")
                self.assertFalse(ops.flag_path.exists())

    def test_failed_application_preserves_old_healthy_rollback_and_resumes(self):
        ops, result = self.run_case(fail="application")
        self.assertFalse(result["success"])
        self.assertEqual(result["failedPhase"], "application")
        self.assertTrue(result["admissionResumeVerified"])
        self.assertEqual(ops.timer, "active")

    def test_unknown_application_keeps_admission_and_timer_paused(self):
        ops, result = self.run_case(fail="unknown-app")
        self.assertFalse(result["success"])
        self.assertTrue(result["reconciliationRequired"])
        self.assertTrue(ops.flag_path.exists())
        self.assertEqual(ops.timer, "inactive")

    def test_timer_failure_does_not_suppress_safe_admission_resume(self):
        ops, result = self.run_case(fail="timer-restore")
        self.assertFalse(result["success"])
        self.assertTrue(result["admissionResumeVerified"])
        self.assertFalse(ops.flag_path.exists())

    def test_failure_after_unlink_never_recreates_admission(self):
        ops, result = self.run_case(fail="resume-probe")
        self.assertFalse(result["success"])
        self.assertTrue(result["admissionRemoved"])
        self.assertFalse(result["admissionHeld"])
        self.assertFalse(ops.flag_path.exists())

    def test_existing_foreign_flag_is_never_adopted_or_removed(self):
        with tempfile.TemporaryDirectory(prefix="tadazz-app-foreign-") as name:
            ops = Harness(Path(name))
            put(ops.flag_path, b"foreign-owner\n")
            result = APP.run_transaction(ops)
            self.assertFalse(result["success"])
            self.assertTrue(result["foreignAdmissionFlag"])
            self.assertEqual(ops.flag_path.read_bytes(), b"foreign-owner\n")
            self.assertNotIn("pause-timer", ops.events)

    def test_cancellation_observed_after_helper_then_compensates(self):
        with tempfile.TemporaryDirectory(prefix="tadazz-app-cancel-") as name:
            ops = Harness(Path(name))
            result = APP.run_transaction(ops, lambda: "backup" in ops.events)
            self.assertFalse(result["success"])
            self.assertEqual(result["failureCode"], "OPERATOR_CANCELLED_AT_SAFE_BOUNDARY")
            self.assertNotIn("application", ops.events)
            self.assertTrue(result["admissionResumeVerified"])


class AdapterTests(unittest.TestCase):
    def stub(self):
        obj = APP.Operations.__new__(APP.Operations)
        obj.tx, obj.guard, obj.worker = TX, GUARD, WORKER
        obj.runtime = SimpleNamespace(secret_state=mock.Mock(return_value={"digest": "unchanged"}))
        obj.initial_secret = None
        obj.plan = {"revision": "a" * 40, "application": {}, "runtime": {
            "container": "b" * 64, "image": "sha256:" + "c" * 64, "revision": "d" * 40}}
        return obj

    def test_runtime_ref_never_accepts_restart_or_policy_drift(self):
        obj = self.stub()
        current = {"Id": "b" * 64, "Image": "sha256:" + "c" * 64, "Config": {}, "HostConfig": {},
                   "Mounts": [], "State": {"StartedAt": "before"}}
        obj.initial_runtime = obj.runtime_identity(current)
        with mock.patch.object(GUARD, "inspect", return_value=current), \
             mock.patch.object(GUARD, "validate_package_runtime_container"), \
             mock.patch.object(GUARD, "package_runtime_probes"):
            self.assertEqual(obj.runtime_ref(), obj.plan["runtime"])
            current["State"]["StartedAt"] = "after"
            with self.assertRaisesRegex(APP.TransactionError, "PRESERVED_RUNTIME_CHANGED"):
                obj.runtime_ref()

    def test_runtime_capability_change_blocks_a_preserved_runtime(self):
        obj = self.stub()
        current = {"Id": "b" * 64, "Image": "sha256:" + "c" * 64, "Config": {}, "HostConfig": {},
                   "Mounts": [], "State": {"StartedAt": "before"}}
        obj.initial_runtime = obj.runtime_identity(current)
        obj.initial_secret = {"digest": "original"}
        with mock.patch.object(GUARD, "inspect", return_value=current), \
             mock.patch.object(GUARD, "validate_package_runtime_container"), \
             mock.patch.object(GUARD, "package_runtime_probes"):
            with self.assertRaisesRegex(APP.TransactionError, "PRESERVED_RUNTIME_CAPABILITY_CHANGED"):
                obj.runtime_ref()

    def test_outer_pause_stops_only_timer_and_uses_original_natural_settle(self):
        obj = self.stub()
        obj.paths = WORKER.Paths()
        obj.timer_state = "active"
        obj.timer_stop_attempted = False
        obj.check_worker_configuration = mock.Mock()
        obj.worker_ops = mock.Mock()
        obj.worker_ops.state.side_effect = [{"ActiveState": "active"}, {"ActiveState": "inactive", "InvocationID": "own"}]
        with mock.patch.object(WORKER, "wait_quiet") as wait:
            obj.pause_worker()
        obj.worker_ops.run.assert_called_once_with(["systemctl", "stop", "tadazz-package-builder.timer"])
        wait.assert_called_once_with(obj.worker_ops, "tadazz-package-builder.service", 600)
        self.assertTrue(obj.timer_stop_attempted)

    def test_timer_ownership_change_cannot_be_overwritten(self):
        obj = self.stub()
        obj.paths, obj.timer_state = WORKER.Paths(), "active"
        obj.timer_stop_attempted, obj.timer_paused_identity = True, "own"
        obj.safe_to_resume = mock.Mock()
        obj.worker_ops = mock.Mock()
        obj.worker_ops.state.return_value = {"ActiveState": "inactive", "InvocationID": "foreign"}
        with self.assertRaisesRegex(APP.TransactionError, "TIMER_OWNERSHIP_CHANGED"):
            obj.restore_worker()
        obj.worker_ops.run.assert_not_called()

    def test_no_pause_attempt_means_no_restoration_command(self):
        obj = self.stub()
        obj.paths, obj.timer_state = WORKER.Paths(), "active"
        obj.timer_stop_attempted = False
        obj.safe_to_resume = mock.Mock()
        obj.worker_ops = mock.Mock()
        obj.worker_ops.state.return_value = {"ActiveState": "active"}
        self.assertEqual(obj.restore_worker(), "active")
        obj.worker_ops.run.assert_not_called()

    def test_child_uses_existing_qualification_and_deploy_with_same_lock_fd(self):
        obj = self.stub()
        obj.root = Path("/synthetic-only")
        obj.results = {}
        obj.backup_receipt = {"path": "/synthetic/qualified.json", "sha256": "e" * 64}
        obj.assert_inputs, obj.runtime_ref = mock.Mock(), mock.Mock(return_value=obj.plan["runtime"])
        obj.plan["application"] = {"image": "sha256:" + "f" * 64, "redirect_uri": ["https://synthetic.invalid"]}
        child = mock.Mock(returncode=0)
        child.communicate.return_value = (b'{"success":true}', b"")
        with mock.patch.object(TX.subprocess, "Popen", return_value=child) as popen, \
             mock.patch.object(TX, "write_new"):
            obj.invoke("backup", 17)
            first = popen.call_args
            obj.invoke("application", 17)
            second = popen.call_args
        self.assertIn("qualify-backup", first.args[0])
        self.assertIn("--qualify-candidate", first.args[0])
        self.assertIn("deploy", second.args[0])
        self.assertIn("--qualification-receipt", second.args[0])
        for call in (first, second):
            self.assertEqual(call.kwargs["pass_fds"], (17,))
            self.assertNotIn("timeout", call.kwargs)
            self.assertEqual(Path(call.args[0][2]).name, "deploy-mcp-site.py")

    def test_runtime_or_worker_cannot_be_admitted_as_transaction_phase(self):
        obj = self.stub()
        for stage in ("runtime", "worker"):
            with self.assertRaisesRegex(APP.TransactionError, "APPLICATION_ONLY_STAGE_REQUIRED"):
                obj.before_stage(stage)


# Exercise inherited primitives actually used by this adapter: real Linux child
# flock inheritance, exact inode/content ownership, and authenticated room parser.
InheritedLockTests = BASE_TESTS.LockTests
InheritedOwnedFlagTests = BASE_TESTS.FlagTests
InheritedNativeReaderTests = BASE_TESTS.NativeReaderTests


if __name__ == "__main__":
    unittest.main(verbosity=2)
