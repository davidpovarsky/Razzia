"""Release transaction safety with temporary files and fake Docker/systemd.

No production paths, network, Docker, systemd or load runs are used. Real Linux
flock inheritance is tested in a short child process holding only a temp file.
"""
import copy
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


TX = load("transaction_under_test", "release-transaction.py")
GUARD = load("transaction_flock_guard", "deploy-mcp-site.py")
ROOM = load("transaction_room_fixtures", "test-release-room-gate.py")


@unittest.skipUnless(sys.platform == "linux" and os.geteuid() == 0, "Linux/root lock ownership contract")
class LockTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tadazz-local-release-flock-")
        self.root = Path(self.temp.name)
        self.path = self.root / "canonical.lock"

    def tearDown(self):
        self.temp.cleanup()

    def blocked(self):
        fd = os.open(self.path, os.O_RDWR)
        try:
            with self.assertRaises(BlockingIOError):
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        finally:
            os.close(fd)

    def test_real_child_inherits_one_open_file_description_and_cannot_release_parent(self):
        parent = GUARD.acquire_deploy_lock(lock_path=self.path)
        try:
            self.blocked()
            code = """
import importlib.util, os, sys
from pathlib import Path
spec=importlib.util.spec_from_file_location("child_guard", sys.argv[1])
guard=importlib.util.module_from_spec(spec); spec.loader.exec_module(guard)
duplicate=guard.acquire_deploy_lock(int(sys.argv[2]),Path(sys.argv[3]))
os.close(duplicate)
os.close(int(sys.argv[2]))
"""
            result = subprocess.run([sys.executable, "-B", "-c", code, str(HERE / "deploy-mcp-site.py"),
                                     str(parent), str(self.path)], pass_fds=(parent,), capture_output=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr.decode())
            self.blocked()
            duplicate = GUARD.acquire_deploy_lock(parent, self.path)
            os.close(duplicate)
            self.blocked()
        finally:
            os.close(parent)
        unlocked = os.open(self.path, os.O_RDWR)
        try:
            fcntl.flock(unlocked, fcntl.LOCK_EX | fcntl.LOCK_NB)
        finally:
            os.close(unlocked)

    def test_reopened_descriptor_is_not_an_inherited_owner(self):
        parent = GUARD.acquire_deploy_lock(lock_path=self.path)
        reopened = os.open(self.path, os.O_RDWR)
        try:
            with self.assertRaisesRegex(GUARD.GateError, "INHERITED_RELEASE_LOCK_NOT_HELD"):
                GUARD.acquire_deploy_lock(reopened, self.path)
            self.blocked()
        finally:
            os.close(reopened)
            os.close(parent)

    def test_unheld_or_shared_fd_is_rejected_without_acquiring_or_upgrading(self):
        fd = os.open(self.path, os.O_CREAT | os.O_RDWR, 0o600)
        try:
            with self.assertRaises(GUARD.GateError):
                GUARD.acquire_deploy_lock(fd, self.path)
            other = os.open(self.path, os.O_RDWR)
            fcntl.flock(other, fcntl.LOCK_EX | fcntl.LOCK_NB)
            os.close(other)
            fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
            with self.assertRaisesRegex(GUARD.GateError, "NOT_EXCLUSIVE"):
                GUARD.acquire_deploy_lock(fd, self.path)
            other = os.open(self.path, os.O_RDWR)
            try:
                fcntl.flock(other, fcntl.LOCK_SH | fcntl.LOCK_NB)
            finally:
                os.close(other)
        finally:
            os.close(fd)

    def test_wrong_inode_mode_hardlink_symlink_and_invalid_descriptors_refused(self):
        parent = GUARD.acquire_deploy_lock(lock_path=self.path)
        try:
            for fd in (0, 1, 2, -1, True, "3"):
                with self.subTest(fd=fd), self.assertRaises(GUARD.GateError):
                    GUARD.acquire_deploy_lock(fd, self.path)
            wrong = self.root / "wrong"
            wrong.write_bytes(b"")
            wrong.chmod(0o600)
            with self.assertRaises(GUARD.GateError):
                GUARD.acquire_deploy_lock(parent, wrong)
            self.path.chmod(0o640)
            with self.assertRaises(GUARD.GateError):
                GUARD.acquire_deploy_lock(parent, self.path)
            self.path.chmod(0o600)
            alias = self.root / "hardlink"
            os.link(self.path, alias)
            with self.assertRaises(GUARD.GateError):
                GUARD.acquire_deploy_lock(parent, self.path)
            alias.unlink()
            alias.symlink_to(self.path)
            with self.assertRaises((GUARD.GateError, OSError)):
                GUARD.acquire_deploy_lock(parent, alias)
            self.blocked()
        finally:
            os.close(parent)

    def test_default_independent_acquisition_still_conflicts(self):
        owner = GUARD.acquire_deploy_lock(lock_path=self.path)
        try:
            with self.assertRaises(BlockingIOError):
                GUARD.acquire_deploy_lock(lock_path=self.path)
        finally:
            os.close(owner)


@unittest.skipUnless(os.geteuid() == 0, "Root-owned synthetic admission files")
class FlagTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tadazz-owned-drain-synthetic-")
        self.root = Path(self.temp.name)
        self.flag = TX.OwnedDrainFlag(self.root, "unit-fixture")

    def tearDown(self):
        self.temp.cleanup()

    def test_owned_create_verify_remove_and_private_mode(self):
        self.flag.create()
        self.assertEqual(stat.S_IMODE(self.flag.path.stat().st_mode), 0o600)
        self.flag.verify()
        self.flag.remove()
        self.assertTrue(self.flag.removed)
        self.assertFalse(self.flag.path.exists())

    def test_existing_flag_cannot_be_adopted_or_deleted(self):
        self.flag.path.write_text("foreign")
        self.flag.path.chmod(0o600)
        with self.assertRaises(FileExistsError):
            self.flag.create()
        self.assertFalse(self.flag.created)
        with self.assertRaises(TX.TransactionError):
            self.flag.remove()
        self.assertEqual(self.flag.path.read_text(), "foreign")

    def test_changed_inode_or_content_is_not_removed(self):
        for change in ("inode", "content", "mode", "hardlink"):
            with self.subTest(change=change):
                folder = self.root / change
                folder.mkdir()
                flag = TX.OwnedDrainFlag(folder, "unit-fixture")
                flag.create()
                if change == "inode":
                    replacement = folder / "foreign"
                    replacement.write_bytes(flag.raw)
                    replacement.chmod(0o600)
                    replacement.replace(flag.path)
                elif change == "content":
                    flag.path.write_text("foreign")
                elif change == "mode":
                    flag.path.chmod(0o644)
                else:
                    os.link(flag.path, folder / "alias")
                with self.assertRaises(TX.TransactionError):
                    flag.remove()
                self.assertTrue(flag.path.exists())
                self.assertFalse(flag.removed)

    def test_post_unlink_fsync_failure_records_actual_removal(self):
        self.flag.create()
        with mock.patch.object(TX, "sync_dir", side_effect=OSError("synthetic fsync error")):
            with self.assertRaises(OSError):
                self.flag.remove()
        self.assertTrue(self.flag.removed)
        self.assertFalse(self.flag.path.exists())


class NativeReaderTests(unittest.TestCase):
    def test_post_resume_rooms_are_valid_observation_but_not_stop_permission(self):
        original = ROOM.original()
        for reader, valid in ((ROOM.OP.native_activity_status, True),
                              (ROOM.OP.game_count_evidence, False)):
            http = SimpleNamespace(open=mock.Mock(return_value=ROOM.Response(draining=False, activeRooms=3)))
            with mock.patch.object(ROOM.OP, "inspect", return_value=copy.deepcopy(original)), \
                 mock.patch.object(ROOM.OP, "HTTP", http):
                if valid:
                    proof = reader(original)
                    self.assertEqual(proof["count"], 3)
                    self.assertFalse(proof["newRoomAdmissionHeld"])
                    self.assertEqual(proof["reportedRevision"], "unknown")
                    self.assertNotIn(ROOM.KEY, json.dumps(proof))
                else:
                    with self.assertRaisesRegex(ROOM.OP.GateError, "ACTIVE_ROOMS_PRESENT"):
                        reader(original)

    def test_zero_without_owned_drain_still_cannot_stop(self):
        old = ROOM.original()
        http = SimpleNamespace(open=mock.Mock(return_value=ROOM.Response(draining=False)))
        with mock.patch.object(ROOM.OP, "inspect", return_value=old), mock.patch.object(ROOM.OP, "HTTP", http):
            with self.assertRaisesRegex(ROOM.OP.GateError, "ROOM_ADMISSION_NOT_HELD"):
                ROOM.OP.game_count_evidence(old, require_draining=True)


class SyntheticOperations:
    def __init__(self, root, *, fail_stage=None, bad_receipt=None, unknown=False,
                 timer_failure=False, rooms=0, timer="active", resume_failure=False):
        self.root = root
        self.plan = {"revision": "a" * 40, "drain_seconds": 3}
        self.input_pins = {"syntheticFixture": True}
        self.fail_stage, self.bad_receipt, self.unknown = fail_stage, bad_receipt, unknown
        self.timer_failure, self.rooms, self.resume_failure = timer_failure, rooms, resume_failure
        self.original_timer = self.timer = timer
        self.clock = 0
        self.events, self.calls, self.results = [], [], {}
        self.cancel = False
        self.fd = None
        self.active_runtime, self.active_app, self.active_worker = "previous", "previous", "previous"

    def acquire(self):
        self.fd = GUARD.acquire_deploy_lock(lock_path=self.root / "lock")
        self.events.append("lock")
        return self.fd

    def verify_lock(self, fd):
        duplicate = GUARD.acquire_deploy_lock(fd, self.root / "lock")
        os.close(duplicate)
        other = os.open(self.root / "lock", os.O_RDWR)
        try:
            try:
                fcntl.flock(other, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                pass
            else:
                raise AssertionError("transaction lost its exclusive lock")
        finally:
            os.close(other)

    def close(self, fd):
        self.verify_lock(fd)
        os.close(fd)
        self.events.append("unlock")

    def flag(self, transaction):
        self.gate = TX.OwnedDrainFlag(self.root, transaction)
        return self.gate

    def prepare(self):
        self.events.append("prepare")
        return {"timerState": self.timer}

    def assert_inputs(self):
        self.verify_lock(self.fd)

    def journal(self, report):
        self.events.append("journal:" + report["phase"])

    def now(self):
        return self.clock

    def wait(self):
        self.clock += 1

    def status(self):
        if self.gate.removed and self.resume_failure:
            raise TX.TransactionError("SYNTHETIC_RESUME_UNAVAILABLE")
        return {"newRoomAdmissionHeld": self.gate.path.exists(), "count": self.rooms if self.gate.path.exists() else 2}

    def pause_worker(self):
        self.verify_lock(self.fd)
        self.timer = "inactive"
        self.events += ["pause-exact-timer", "wait-existing-job"]
        self.clock += 1

    def quiescent_baseline(self):
        self.events.append("quiescent-baseline")

    def before_stage(self, stage):
        TX.need(self.timer == "inactive", "WORKER_NOT_QUIESCENT")

    def invoke(self, stage, fd):
        self.verify_lock(fd)
        assert self.timer == "inactive" and self.gate.path.exists()
        self.calls.append(stage)
        if stage == "runtime":
            self.active_runtime = "qualified"
        elif stage == "application":
            self.active_app = "qualified"
        elif stage == "worker":
            self.active_worker = "qualified"
        good = stage != self.fail_stage
        if not good:
            # Each canonical helper owns its actual rollback.
            if stage == "runtime":
                self.active_runtime = "previous"
            elif stage == "application":
                self.active_app = "previous"
            elif stage == "worker":
                self.active_worker = "previous"
        result = {"exitCode": 0 if good else 1,
                  "report": {"success": good, "phase": "verified" if good else "rollback",
                             "rolledBack": not good}}
        self.results[stage] = result
        return result

    def accept(self, stage, result):
        TX.need(result["exitCode"] == 0 and result["report"]["success"], "CHILD_OPERATION_FAILED")
        TX.need(stage != self.bad_receipt, "SYNTHETIC_RECEIPT_MISSING")
        return {"path": "/synthetic/" + stage, "sha256": "c" * 64}

    def safe_to_resume(self):
        self.verify_lock(self.fd)
        TX.need(not self.unknown, "APPLICATION_RECONCILIATION_REQUIRED")
        self.events.append("verified-healthy-pair")
        return self.status()

    def restore_worker(self):
        self.safe_to_resume()
        TX.need(not self.timer_failure, "SYNTHETIC_TIMER_RESTORE_FAILED")
        self.timer = self.original_timer
        self.events.append("restore-original-timer")
        return self.timer

    def finish(self, report):
        self.verify_lock(self.fd)
        self.saved = copy.deepcopy(report)
        self.events.append("receipt")


@unittest.skipUnless(sys.platform == "linux" and os.geteuid() == 0, "Temporary root lock/flag contract")
class TransactionTests(unittest.TestCase):
    def exercise(self, **options):
        directory = tempfile.TemporaryDirectory(prefix="tadazz-release-controller-synthetic-")
        self.addCleanup(directory.cleanup)
        ops = SyntheticOperations(Path(directory.name), **options)
        return ops, TX.run_transaction(ops)

    def test_success_order_holds_lock_through_resume_and_allows_new_room(self):
        ops, report = self.exercise()
        self.assertEqual(ops.calls, ["runtime", "backup", "application", "worker"])
        self.assertTrue(report["success"])
        self.assertEqual(report["resumeProof"]["count"], 2)
        self.assertTrue(report["admissionRemoved"])
        self.assertEqual(ops.timer, "active")
        self.assertEqual(ops.events[-2:], ["receipt", "unlock"])
        self.assertEqual(ops.saved, report)
        self.assertFalse(report["dataRestorePerformed"])
        self.assertFalse(report["forcedRoomClosure"])
        self.assertFalse(report["workerJobKilled"])
        self.assertLess(ops.events.index("wait-existing-job"), ops.events.index("journal:runtime"))

    def test_original_inactive_timer_remains_inactive(self):
        ops, report = self.exercise(timer="inactive")
        self.assertTrue(report["success"])
        self.assertEqual(ops.timer, "inactive")
        self.assertEqual(report["restoredTimerState"], "inactive")

    def test_each_failed_helper_stops_later_helpers_and_resumes_recognized_state(self):
        stages = ["runtime", "backup", "application", "worker"]
        for index, stage in enumerate(stages):
            with self.subTest(stage=stage):
                ops, report = self.exercise(fail_stage=stage)
                self.assertFalse(report["success"])
                self.assertEqual(ops.calls, stages[:index + 1])
                self.assertTrue(report["admissionResumeVerified"])
                self.assertTrue(report["timerStateRestored"])
                self.assertFalse(report["reconciliationRequired"])
                self.assertEqual(ops.active_app, "qualified" if stage == "worker" else "previous")
                if stage in ("backup", "application", "worker"):
                    self.assertEqual(ops.active_runtime, "qualified")
                self.assertFalse(report["dataRestorePerformed"])

    def test_missing_receipt_does_not_blindly_repeat_or_revert_verified_activation(self):
        ops, report = self.exercise(bad_receipt="runtime")
        self.assertEqual(ops.calls, ["runtime"])
        self.assertEqual(ops.active_runtime, "qualified")
        self.assertFalse(report["success"])
        self.assertTrue(report["admissionResumeVerified"])

    def test_active_rooms_time_out_without_any_helper_or_forced_close(self):
        ops, report = self.exercise(rooms=1)
        self.assertEqual(ops.calls, [])
        self.assertEqual(report["failureCode"], "ACTIVE_ROOMS_DID_NOT_DRAIN")
        self.assertNotIn("pause-exact-timer", ops.events)
        self.assertEqual(ops.timer, "active")
        self.assertTrue(report["admissionResumeVerified"])

    def test_timer_compensation_failure_does_not_suppress_safe_admission_resume(self):
        ops, report = self.exercise(fail_stage="backup", timer_failure=True)
        self.assertTrue(report["admissionResumeVerified"])
        self.assertFalse(report["timerStateRestored"])
        self.assertTrue(report["reconciliationRequired"])
        self.assertEqual(ops.timer, "inactive")

    def test_unknown_application_keeps_gate_and_timer_closed(self):
        ops, report = self.exercise(fail_stage="application", unknown=True)
        self.assertFalse(report["admissionRemoved"])
        self.assertTrue(report["admissionHeld"])
        self.assertTrue(ops.gate.path.exists())
        self.assertEqual(ops.timer, "inactive")
        self.assertTrue(report["reconciliationRequired"])

    def test_resume_probe_failure_never_recreates_removed_flag(self):
        ops, report = self.exercise(resume_failure=True)
        self.assertFalse(report["success"])
        self.assertTrue(report["admissionRemoved"])
        self.assertFalse(report["admissionHeld"])
        self.assertFalse(ops.gate.path.exists())
        self.assertFalse(report["admissionResumeVerified"])

    def test_foreign_flag_is_not_adopted(self):
        directory = tempfile.TemporaryDirectory(prefix="tadazz-release-foreign-synthetic-")
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        (root / TX.DRAIN).write_text("foreign")
        ops = SyntheticOperations(root)
        report = TX.run_transaction(ops)
        self.assertFalse(report["success"])
        self.assertEqual(ops.calls, [])
        self.assertEqual((root / TX.DRAIN).read_text(), "foreign")
        self.assertFalse(report["admissionRemoved"])
        self.assertTrue(report["admissionHeld"])
        self.assertFalse(report["ownedAdmissionHeld"])
        self.assertTrue(report["reconciliationRequired"])

    def test_signal_cancellation_waits_for_helper_boundary_then_compensates(self):
        directory = tempfile.TemporaryDirectory(prefix="tadazz-release-cancel-synthetic-")
        self.addCleanup(directory.cleanup)
        ops = SyntheticOperations(Path(directory.name))
        invoke = ops.invoke

        def during_helper(stage, fd):
            result = invoke(stage, fd)
            ops.cancel = True  # stand-in for non-throwing signal handler
            ops.events.append("helper-completed-after-cancel")
            return result

        ops.invoke = during_helper
        report = TX.run_transaction(ops, lambda: ops.cancel)
        self.assertEqual(ops.calls, ["runtime"])
        self.assertEqual(report["failureCode"], "OPERATOR_CANCELLED_AT_SAFE_BOUNDARY")
        self.assertTrue(report["admissionResumeVerified"])
        self.assertIn("helper-completed-after-cancel", ops.events)


@unittest.skipUnless(os.geteuid() == 0, "Private root-owned input fixtures")
class BundleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tadazz-release-plan-synthetic-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.operator = self.root / "operators"
        self.operator.mkdir()
        self.qualified = self.root / "qualified"
        self.qualified.mkdir()
        files = {}
        for name in [Path(TX.SELF).name, *TX.HELPERS.values()]:
            raw = ("# synthetic source " + name + "\n").encode()
            TX.write_new(self.operator / name, raw)
            files["extensions/deployment/" + name] = TX.digest(raw)
        self.manifest = {"revision": "a" * 40, "appRevision": "a" * 40, "files": files}
        self.runtime = {"format": "tadazz-package-runtime-roll-forward-v1", "revision": "a" * 40,
                        "qualified_root": str(self.qualified), "qualification_sha256": "c" * 64,
                        "worker_image": "sha256:" + "d" * 64, "report_dir": str(self.root / "runtime-result"),
                        "app_container": "e" * 64, "app_image": "sha256:" + "f" * 64}
        self.worker = {"revision": "a" * 40, "qualified_root": str(self.qualified),
                       "qualification_sha256": "c" * 64, "image": "sha256:" + "d" * 64,
                       "report_dir": str(self.root / "worker-result")}
        self.plan = {
            "format": "tadazz-release-transaction-v1", "revision": "a" * 40,
            "source_manifest": str(self.qualified / "source-manifest.json"),
            "runtime_plan": str(self.root / "runtime-plan.json"), "worker_plan": str(self.root / "worker-plan.json"),
            "report_dir": str(self.root / "transaction-result"),
            "application": {"image": "sha256:" + "1" * 64, "image_sha256": "sha256:" + "1" * 64,
                "expected_container": "e" * 64, "expected_image": "sha256:" + "f" * 64,
                "expected_build_base_image": "sha256:" + "2" * 64, "expected_gateway": "3" * 64,
                "expected_running_count": 7, "release_dir": "/synthetic/stage",
                "stage_manifest_sha256": "4" * 64, "expected_config_sha256": "5" * 64,
                "expected_jwk_x": "6" * 43, "client_id": "synthetic", "redirect_uri": ["https://example.invalid/cb"]},
        }
        self.path = self.root / "plan.json"
        self.save()

    def put(self, path, value):
        path.write_bytes(TX.canonical(value))
        path.chmod(0o600)
        return TX.digest(path.read_bytes())

    def save(self):
        pin = self.put(Path(self.plan["source_manifest"]), self.manifest)
        self.plan["source_manifest_sha256"] = pin
        self.runtime["source_manifest_sha256"] = self.worker["source_manifest_sha256"] = pin
        self.plan["runtime_plan_sha256"] = self.put(Path(self.plan["runtime_plan"]), self.runtime)
        self.plan["worker_plan_sha256"] = self.put(Path(self.plan["worker_plan"]), self.worker)
        self.pin = self.put(self.path, self.plan)

    def load(self):
        return TX.load_bundle(self.path, self.pin, self.operator)

    def test_all_operator_bytes_and_source_plans_bind(self):
        bundle = self.load()
        self.assertEqual(bundle[0], self.plan)
        self.assertEqual(len(bundle[3]), 8)

    def test_changed_pin_operator_and_missing_manifest_operator_rejected(self):
        with self.assertRaisesRegex(TX.TransactionError, "DIGEST"):
            TX.load_bundle(self.path, "0" * 64, self.operator)
        helper = self.operator / TX.HELPERS["worker"]
        original = helper.read_bytes()
        helper.write_bytes(b"# changed")
        with self.assertRaisesRegex(TX.TransactionError, "DIGEST"):
            self.load()
        helper.write_bytes(original)
        del self.manifest["files"][TX.SELF]
        self.save()
        with self.assertRaisesRegex(TX.TransactionError, "OPERATOR_SOURCE_NOT_IN_MANIFEST"):
            self.load()

    def test_source_revision_worker_image_and_old_app_binding_mismatch_rejected(self):
        cases = [("revision", lambda: self.worker.update(revision="b" * 40)),
                 ("worker-image", lambda: self.worker.update(image="sha256:" + "b" * 64)),
                 ("live-app", lambda: self.runtime.update(app_container="b" * 64))]
        old_worker, old_runtime = copy.deepcopy(self.worker), copy.deepcopy(self.runtime)
        for label, mutate in cases:
            with self.subTest(case=label):
                self.worker, self.runtime = copy.deepcopy(old_worker), copy.deepcopy(old_runtime)
                mutate()
                self.save()
                with self.assertRaises(TX.TransactionError):
                    self.load()

    def test_implicit_tag_extra_override_and_nonprivate_plan_rejected(self):
        self.plan["application"]["image"] = "latest"
        self.save()
        with self.assertRaisesRegex(TX.TransactionError, "IMAGE_PIN"):
            self.load()
        self.plan["application"]["image"] = self.plan["application"]["image_sha256"]
        self.plan["skip_lock"] = True
        self.save()
        with self.assertRaisesRegex(TX.TransactionError, "PLAN_FIELDS"):
            self.load()
        del self.plan["skip_lock"]
        self.save()
        self.path.chmod(0o644)
        with self.assertRaisesRegex(TX.TransactionError, "UNSAFE_INPUT_FILE"):
            self.load()

    def test_duplicate_json_field_rejected(self):
        with self.assertRaisesRegex(TX.TransactionError, "DUPLICATE_JSON_FIELD"):
            TX.parse_json(b'{"revision":"a","revision":"b"}')


class OperationsTests(unittest.TestCase):
    def stub(self):
        ops = TX.Operations.__new__(TX.Operations)
        ops.plan = {"revision": "a" * 40, "runtime_plan": "/synthetic/runtime-plan.json",
                    "worker_plan": "/synthetic/worker-plan.json",
                    "application": {"image_sha256": "sha256:" + "2" * 64, "release_dir": "/synthetic/stage"}}
        ops.results = {}
        ops.receipts = {}
        ops.assert_inputs = mock.Mock()
        ops.root = Path("/synthetic/report")
        return ops

    def test_child_invocation_explicitly_passes_held_fd_and_has_no_kill_deadline(self):
        ops = self.stub()
        child = mock.Mock(returncode=0)
        child.communicate.return_value = (b'{"success":true}', b"synthetic diagnostic")
        with mock.patch.object(TX.subprocess, "Popen", return_value=child) as popen, \
             mock.patch.object(TX, "write_new") as write:
            ops.invoke("runtime", 83)
        argv = popen.call_args.args[0]
        self.assertEqual(argv[-2:], ["--action", "deploy"])
        self.assertIn("--release-lock-fd", argv)
        self.assertEqual(argv[argv.index("--release-lock-fd") + 1], "83")
        self.assertEqual(popen.call_args.kwargs["pass_fds"], (83,))
        self.assertTrue(popen.call_args.kwargs["start_new_session"])
        self.assertTrue(popen.call_args.kwargs["close_fds"])
        child.communicate.assert_called_once_with()
        self.assertNotIn("synthetic diagnostic", write.call_args.args[1].decode())

    def test_receipt_must_match_actual_stdout_exactly(self):
        ops = self.stub()
        ops.runtime_plan = {"report_dir": "/synthetic/runtime", "image": "sha256:" + "3" * 64}
        actual = {"success": True, "revision": "a" * 40, "image": "sha256:" + "3" * 64, "receiptPersisted": True}
        ops.runtime_ref = mock.Mock()
        with mock.patch.object(TX, "read_owned", return_value=TX.canonical({**actual, "success": False})):
            with self.assertRaisesRegex(TX.TransactionError, "CHILD_RECEIPT_DIFFERS"):
                ops.accept("runtime", {"exitCode": 0, "report": actual})
        ops.runtime_ref.assert_not_called()

    def test_missing_or_nonzero_child_receipt_cannot_authorize_next_phase(self):
        ops = self.stub()
        with self.assertRaisesRegex(TX.TransactionError, "CHILD_OPERATION_FAILED"):
            ops.accept("runtime", {"exitCode": 1, "report": {"success": True, "receiptPersisted": False}})

    def test_unrecognized_candidate_cannot_be_resumed(self):
        ops = self.stub()
        ops.initial_app = {"Id": "1" * 64, "Image": "sha256:" + "0" * 64, "Config": {},
                           "HostConfig": {}, "Mounts": []}
        new = {"Id": "2" * 64, "Image": "sha256:" + "2" * 64, "State": {"Running": True}}
        ops.runtime = SimpleNamespace(stable=lambda value: value["State"]["Running"])
        ops.guard = SimpleNamespace(inspect=lambda name: copy.deepcopy(new))
        with self.assertRaisesRegex(TX.TransactionError, "APPLICATION_RECONCILIATION_REQUIRED"):
            ops.current_app()

    def test_runtime_receipt_io_loss_still_recognizes_verified_actual_state_for_compensation(self):
        ops = self.stub()
        candidate = {"Id": "2" * 64, "Image": "sha256:" + "3" * 64, "State": {"Running": True}}
        ops.runtime_plan = {"current_container": "1" * 64, "image": candidate["Image"]}
        ops.initial_secret = {"synthetic": "not-a-key"}
        ops.runtime = SimpleNamespace(NAME="tadazz-package-runtime", stable=lambda value: True,
            policy_digest=lambda value: "4" * 64, validate_runtime=mock.Mock(),
            secret_state=lambda: {"synthetic": "not-a-key"})
        ops.runtime_ops = SimpleNamespace(container=lambda name: copy.deepcopy(candidate), probe=mock.Mock())
        good = {"success": True, "phase": "verified", "imageBytesVerified": True,
                "capabilityFileUnchanged": True, "previousContainerRetained": True,
                "candidateContainer": candidate["Id"], "candidatePolicySha256": "4" * 64,
                "receiptPersisted": False}
        ops.results["runtime"] = {"exitCode": 1, "report": good}
        self.assertEqual(ops.runtime_ref()["container"], candidate["Id"])
        ops.results["runtime"]["report"]["success"] = False
        with self.assertRaisesRegex(TX.TransactionError, "RUNTIME_RECONCILIATION_REQUIRED"):
            ops.runtime_ref()




    def test_known_old_state_is_safe_for_recovery_but_cannot_authorize_next_activation(self):
        ops = self.stub()
        ops.runtime_plan = {"image": "sha256:" + "3" * 64}
        ops.results["runtime"] = {"report": {"candidateContainer": "2" * 64}}
        ops.runtime_ref = mock.Mock(return_value={
            "container": "1" * 64, "image": "sha256:" + "0" * 64, "revision": "b" * 40})
        with self.assertRaisesRegex(TX.TransactionError, "RUNTIME_ACTIVATION_NOT_CURRENT"):
            ops.require_new_runtime()
        ops.results["application"] = {"report": {
            "replacementContainer": "4" * 64, "image": ops.plan["application"]["image_sha256"],
            "revision": ops.plan["revision"]}}
        ops.current_app = mock.Mock(return_value={"Id": "5" * 64, "Image": "sha256:" + "0" * 64})
        with self.assertRaisesRegex(TX.TransactionError, "APPLICATION_ACTIVATION_NOT_CURRENT"):
            ops.require_new_app()

    def test_new_app_with_old_runtime_is_not_an_approved_recovery_pair(self):
        ops = self.stub()
        ops.initial_app = {"Id": "1" * 64}
        ops.runtime_plan = {"image": "sha256:" + "3" * 64}
        ops.results["runtime"] = {"report": {"candidateContainer": "2" * 64}}
        ops.runtime_ref = mock.Mock(return_value={
            "container": "8" * 64, "image": "sha256:" + "0" * 64, "revision": "b" * 40})
        ops.current_app = mock.Mock(return_value={"Id": "4" * 64})
        ops.guard = SimpleNamespace(validate_config=mock.Mock(), json_probe=mock.Mock())
        with self.assertRaisesRegex(TX.TransactionError, "RUNTIME_ACTIVATION_NOT_CURRENT"):
            ops.safe_to_resume()
        ops.guard.json_probe.assert_not_called()

    def test_next_phase_rejects_reactivated_timer_or_inflight_job(self):
        ops = self.stub()
        ops.check_worker_configuration = mock.Mock()
        ops.paths = SimpleNamespace(timer=Path("timer"), unit=Path("service"))
        ops.worker = SimpleNamespace(quiet=lambda value: value["ActiveState"] == "inactive")
        for state in ({"timer": "active", "service": "inactive"},
                      {"timer": "inactive", "service": "active"}):
            ops.worker_ops = SimpleNamespace(state=lambda name: {"ActiveState": state[name]})
            with self.subTest(state=state), self.assertRaisesRegex(TX.TransactionError, "WORKER_NOT_QUIESCENT"):
                ops.before_stage("runtime")

    def test_new_worker_needs_new_application_before_timer_resumes(self):
        ops = self.stub()
        ops.safe_to_resume = mock.Mock()
        ops.check_worker_configuration = mock.Mock(return_value="qualified")
        ops.require_new_runtime = mock.Mock()
        ops.require_new_app = mock.Mock(side_effect=TX.TransactionError("APPLICATION_ACTIVATION_NOT_CURRENT"))
        ops.worker = SimpleNamespace(restore_timer=mock.Mock(), wait_quiet=mock.Mock())
        with self.assertRaisesRegex(TX.TransactionError, "APPLICATION_ACTIVATION_NOT_CURRENT"):
            ops.restore_worker()
        ops.worker.restore_timer.assert_not_called()
        ops.worker.wait_quiet.assert_not_called()


@unittest.skipUnless(sys.platform == "linux" and os.geteuid() == 0, "Root-owned real inherited-lock integration")
class ExistingHelperInheritanceTests(unittest.TestCase):
    def assert_parent_held(self, path):
        other = os.open(path, os.O_RDWR)
        try:
            with self.assertRaises(BlockingIOError):
                fcntl.flock(other, fcntl.LOCK_EX | fcntl.LOCK_NB)
        finally:
            os.close(other)

    def test_runtime_keeps_parent_lock_through_existing_stateful_success(self):
        fixtures = load("transaction_runtime_existing_fixtures", "test_roll_forward_package_runtime.py")
        owner = fixtures.RuntimeRollForwardTest("test_success_preserves_all_runtime_policy_and_retains_previous_container")
        owner.setUp()
        self.addCleanup(owner.doCleanups)
        parent = fixtures.RUNTIME.guard.acquire_deploy_lock(lock_path=owner.lock)
        try:
            result = fixtures.RUNTIME.deploy(owner.plan, owner.ops, owner.lock, inherited_lock_fd=parent)
            self.assertTrue(result["success"])
            owner.assert_boundaries()
            self.assert_parent_held(owner.lock)
        finally:
            os.close(parent)

    def test_worker_keeps_parent_lock_through_existing_stateful_success(self):
        fixtures = load("transaction_worker_existing_fixtures", "test_roll_forward_package_worker.py")
        owner = fixtures.WorkerRollForwardTest("test_success_waits_for_real_work_and_preserves_active_timer")
        owner.setUp()
        self.addCleanup(owner.doCleanups)
        ops = fixtures.FakeOperations(owner.paths, owner.plan)
        parent = fixtures.WORKER.guard.acquire_deploy_lock(lock_path=owner.paths.lock)
        try:
            result = fixtures.WORKER.roll_forward(owner.plan, owner.paths, ops, inherited_lock_fd=parent)
            self.assertTrue(result["success"])
            self.assertTrue(result["workerRunPassed"])
            self.assert_parent_held(owner.paths.lock)
        finally:
            os.close(parent)


class TimerCommandTests(unittest.TestCase):
    def test_outer_pause_stops_only_exact_timer_and_settles_service_without_kill(self):
        ops = TX.Operations.__new__(TX.Operations)
        ops.plan = {"settle_seconds": 77}
        ops.paths = SimpleNamespace(timer=Path("/synthetic/tadazz-package-builder.timer"),
                                    unit=Path("/synthetic/tadazz-package-builder.service"))
        ops.check_worker_configuration = mock.Mock()
        ops.worker_ops = SimpleNamespace(run=mock.Mock(),
                                        state=mock.Mock(return_value={"ActiveState": "inactive"}))
        ops.worker = SimpleNamespace(wait_quiet=mock.Mock())
        ops.pause_worker()
        ops.worker_ops.run.assert_called_once_with(["systemctl", "stop", "tadazz-package-builder.timer"])
        ops.worker.wait_quiet.assert_called_once_with(ops.worker_ops, "tadazz-package-builder.service", 77)
        ops.check_worker_configuration.assert_called_once_with(require_old=True)

if __name__ == "__main__":
    unittest.main()
