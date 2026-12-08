#!/usr/bin/env python3
"""Activate one qualified application while preserving the current runtime/worker.

This controller owns admission and the common deployment flock. It invokes only
the reviewed backup-qualification and application deployment CLI operations.
There is no build, receipt conversion, database restore, runtime/worker rollout,
paid provider call, forced room closure, or worker-job termination operation.
"""
import argparse
import copy
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shlex
import signal
import stat
import sys
from types import MethodType, SimpleNamespace
import uuid

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
SELF = "release-application-transaction.py"
OPERATORS = (SELF, "release-transaction.py", "deploy-mcp-site.py",
             "roll-forward-package-worker.py", "roll-forward-package-runtime.py")
HEX = re.compile(r"[a-f0-9]{64}")
REV = re.compile(r"[a-f0-9]{40}")
IMAGE = re.compile(r"sha256:[a-f0-9]{64}")
RECEIPTS = {"host", "launch", "web", "browser", "full_show", "proxy", "originals"}
CANONICAL_LOCK = Path("/run/lock/tadazz-mcp-deploy.lock")
LEGACY_LOCK = Path("/run/lock/tadazz-release.lock")
LEGACY_ALIAS = Path("/var/lock/tadazz-release.lock")


class TransactionError(RuntimeError):
    pass


def need(condition, code):
    if not condition:
        raise TransactionError(code)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def failure(error):
    text = str(error)
    return text if re.fullmatch(r"[A-Z][A-Z0-9_]{0,100}", text) else type(error).__name__


def parse_json(raw):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            need(key not in result, "DUPLICATE_JSON_FIELD")
            result[key] = value
        return result
    value = json.loads(raw, object_pairs_hook=unique)
    need(isinstance(value, dict), "JSON_OBJECT_REQUIRED")
    return value


def bootstrap_read(path, pin=None, private=False, limit=8_000_000):
    """Verify trusted helper bytes before importing any deployment code."""
    path = Path(path)
    need(path.is_absolute() and path == Path(os.path.normpath(path)), "NONCANONICAL_INPUT_PATH")
    for part in [*reversed(path.parents), path]:
        info = part.lstat()
        need(not stat.S_ISLNK(info.st_mode) and
             (stat.S_ISREG(info.st_mode) if part == path else stat.S_ISDIR(info.st_mode)),
             "UNSAFE_INPUT_PATH")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as stream:
        before = os.fstat(stream.fileno())
        need(before.st_uid == 0 and before.st_nlink == 1 and
             not before.st_mode & 0o022 and before.st_size <= limit and
             (not private or stat.S_IMODE(before.st_mode) == 0o600), "UNSAFE_INPUT_FILE")
        raw = stream.read(limit + 1)
        after = os.fstat(stream.fileno())
    fields = ("st_dev", "st_ino", "st_size", "st_mtime_ns", "st_ctime_ns")
    need(len(raw) <= limit and all(getattr(before, k) == getattr(after, k) for k in fields),
         "INPUT_CHANGED_DURING_READ")
    current = path.lstat()
    need((current.st_dev, current.st_ino) == (after.st_dev, after.st_ino), "INPUT_PATH_CHANGED")
    need(pin is None or isinstance(pin, str) and HEX.fullmatch(pin) and digest(raw) == pin,
         "INPUT_DIGEST_MISMATCH")
    return raw


def load_bundle(path, pin, operator_root=HERE):
    raw = bootstrap_read(path, pin, private=True, limit=128_000)
    plan = parse_json(raw)
    required = {"format", "revision", "source_manifest", "source_manifest_sha256",
                "application", "runtime", "worker", "report_dir"}
    need(required <= set(plan) <= required | {"drain_seconds", "settle_seconds"},
         "TRANSACTION_PLAN_FIELDS")
    need(plan["format"] == "tadazz-application-release-transaction-v1" and
         isinstance(plan["revision"], str) and REV.fullmatch(plan["revision"]),
         "TRANSACTION_PLAN_VERSION")
    for key, maximum, default in (("drain_seconds", 600, 90), ("settle_seconds", 3600, 600)):
        value = plan.get(key, default)
        need(type(value) is int and 1 <= value <= maximum, "TRANSACTION_WAIT_LIMIT")
    manifest = parse_json(bootstrap_read(plan["source_manifest"], plan["source_manifest_sha256"]))
    need(manifest.get("revision") == manifest.get("appRevision") == plan["revision"] and
         isinstance(manifest.get("files"), dict), "SOURCE_REVISION_MISMATCH")
    bound = {str(Path(path)): pin, plan["source_manifest"]: plan["source_manifest_sha256"]}
    for filename in OPERATORS:
        expected = manifest["files"].get("extensions/deployment/" + filename)
        need(isinstance(expected, str) and HEX.fullmatch(expected), "OPERATOR_SOURCE_NOT_IN_MANIFEST")
        target = operator_root / filename
        bootstrap_read(target, expected)
        bound[str(target)] = expected
    app = plan["application"]
    keys = {"image", "image_sha256", "expected_container", "expected_image", "expected_build_base_image",
            "expected_gateway", "expected_running_count", "release_dir", "stage_manifest_sha256",
            "expected_config_sha256", "expected_jwk_x", "client_id", "redirect_uri"}
    need(isinstance(app, dict) and keys <= set(app) <=
         keys | {"contact_email_to", "managed_client_proxy_config_sha256"}, "APPLICATION_PLAN_FIELDS")
    need(all(isinstance(app[k], str) and IMAGE.fullmatch(app[k]) for k in
             ("image", "image_sha256", "expected_image", "expected_build_base_image")) and
         app["image"] == app["image_sha256"], "APPLICATION_IMAGE_PIN")
    need(all(isinstance(app[k], str) and HEX.fullmatch(app[k]) for k in
             ("expected_container", "expected_gateway", "stage_manifest_sha256", "expected_config_sha256")),
         "APPLICATION_DIGEST_PIN")
    need(type(app["expected_running_count"]) is int and 2 <= app["expected_running_count"] <= 50 and
         isinstance(app["redirect_uri"], list) and 1 <= len(app["redirect_uri"]) <= 20 and
         all(isinstance(uri, str) and len(uri) <= 4096 for uri in app["redirect_uri"]), "APPLICATION_ARGUMENTS")
    runtime = plan["runtime"]
    need(isinstance(runtime, dict) and set(runtime) == {"container", "image", "revision"} and
         isinstance(runtime["container"], str) and HEX.fullmatch(runtime["container"]) and
         isinstance(runtime["image"], str) and IMAGE.fullmatch(runtime["image"]) and
         isinstance(runtime["revision"], str) and REV.fullmatch(runtime["revision"]), "RUNTIME_IDENTITY_PIN")
    worker = plan["worker"]
    need(isinstance(worker, dict) and set(worker) ==
         {"current_worker", "current_worker_sha256", "current_image", "current_override_sha256",
          "unit_sha256", "timer_sha256"}, "WORKER_OBSERVATION_FIELDS")
    need(all(isinstance(worker[k], str) and HEX.fullmatch(worker[k]) for k in
             ("current_worker_sha256", "current_override_sha256", "unit_sha256", "timer_sha256")) and
         isinstance(worker["current_image"], str) and IMAGE.fullmatch(worker["current_image"]) and
         isinstance(worker["current_worker"], str) and Path(worker["current_worker"]).is_absolute(),
         "WORKER_OBSERVATION_PIN")
    root = Path(plan["report_dir"])
    need(root.is_absolute() and root == Path(os.path.normpath(root)) and
         root.parent == Path(app["release_dir"]) and
         re.fullmatch(r"application-transaction-[a-zA-Z0-9-]+", root.name) and
         not root.exists() and not root.is_symlink(), "REPORT_DIRECTORY_UNSAFE")
    return plan, bound, raw


def import_operator(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


class Operations:
    # These exact reviewed implementations remain unchanged and source-pinned.
    # Their app branches consume the app_args/runtime_ref overrides below.
    REUSED = {"flag", "current_app",
              "status", "require_new_app", "now", "wait", "journal", "invoke", "accept", "finish"}

    def __init__(self, path, pin):
        self.plan, self.bound, self.raw_plan = load_bundle(path, pin)
        self.private_inputs = {str(Path(path))}
        self.read_limits = {}
        self.tx = import_operator("application_transaction_primitives", HERE / "release-transaction.py")
        self.guard = import_operator("application_transaction_guard", HERE / "deploy-mcp-site.py")
        self.worker = import_operator("application_transaction_worker", HERE / "roll-forward-package-worker.py")
        self.runtime = import_operator("application_transaction_runtime", HERE / "roll-forward-package-runtime.py")
        self.worker_ops, self.paths = self.worker.Operations(), self.worker.Paths()
        self.root = Path(self.plan["report_dir"])
        self.results, self.receipts = {}, {}
        self.journal_index = 0
        self.initial_app = self.initial_runtime = self.initial_others = self.initial_secret = None
        self.worker_before = self.timer_state = self.timer_paused_identity = self.store = None
        self.timer_stop_attempted = False
        self.canonical_lock_path, self.legacy_lock_path = CANONICAL_LOCK, LEGACY_LOCK
        self.legacy_lock_fd = None
        self.image = self.backup_receipt = None
        self.input_pins = {"planPath": str(path), "planSha256": pin,
            "sourceManifestSha256": self.plan["source_manifest_sha256"],
            "applicationImage": self.plan["application"]["image_sha256"],
            "stageManifestSha256": self.plan["application"]["stage_manifest_sha256"],
            "preservedRuntime": self.plan["runtime"], "preservedWorker": self.plan["worker"]}

    def __getattr__(self, name):
        if name in self.REUSED:
            return MethodType(getattr(self.tx.Operations, name), self)
        raise AttributeError(name)

    def acquire(self):
        # All owners use this fixed order. Keep the legacy open-file description
        # in this parent only; reviewed helpers inherit only the canonical FD.
        need(LEGACY_ALIAS.resolve() == self.legacy_lock_path, "LEGACY_LOCK_ALIAS_CHANGED")
        fd = self.guard.acquire_deploy_lock(lock_path=self.canonical_lock_path)
        try:
            self.legacy_lock_fd = self.guard.acquire_deploy_lock(lock_path=self.legacy_lock_path)
            return fd
        except BaseException:
            os.close(fd)
            raise

    def verify_lock(self, fd):
        need(LEGACY_ALIAS.resolve() == self.legacy_lock_path, "LEGACY_LOCK_ALIAS_CHANGED")
        need(self.legacy_lock_fd is not None, "LEGACY_RELEASE_LOCK_NOT_HELD")
        for value, path in ((fd, self.canonical_lock_path), (self.legacy_lock_fd, self.legacy_lock_path)):
            os.close(self.guard.acquire_deploy_lock(value, path))

    def close(self, fd):
        errors = []
        for value in (self.legacy_lock_fd, fd):
            if value is not None:
                try:
                    os.close(value)
                except BaseException as error:
                    errors.append(error)
        self.legacy_lock_fd = None
        if errors:
            raise errors[0]

    def assert_inputs(self):
        for path, pin in self.bound.items():
            self.tx.read_owned(path, pin, private=path in self.private_inputs,
                               limit=self.read_limits.get(path, 8_000_000))

    def app_args(self, runtime_ref=None, action="preflight"):
        ref = runtime_ref or self.plan["runtime"]
        return SimpleNamespace(**self.plan["application"], revision=self.plan["revision"], action=action,
            package_runtime_origin=self.tx.ORIGIN, expected_package_runtime_container=ref["container"],
            expected_package_runtime_image=ref["image"], expected_package_runtime_revision=ref["revision"],
            qualification_receipt=None, qualification_sha256=None, qualify_candidate=False,
            **{key: None for key in ("contact_email_to", "managed_client_proxy_config_sha256")
               if key not in self.plan["application"]})

    @staticmethod
    def runtime_identity(container):
        return {key: container.get(key) for key in ("Id", "Image", "Config", "HostConfig", "Mounts")} | {
            "StartedAt": container["State"]["StartedAt"]}

    def runtime_ref(self):
        args = self.app_args()
        current = self.guard.inspect(self.plan["runtime"]["container"])
        self.guard.validate_package_runtime_container(args, current)
        secret = self.runtime.secret_state()
        if self.initial_secret is not None:
            need(secret == self.initial_secret, "PRESERVED_RUNTIME_CAPABILITY_CHANGED")
        if self.initial_runtime is not None:
            need(self.runtime_identity(current) == self.initial_runtime, "PRESERVED_RUNTIME_CHANGED")
        self.guard.package_runtime_probes(args)
        return self.plan["runtime"]

    def check_worker_configuration(self, require_old=True):
        plan, paths = self.plan["worker"], self.paths
        self.tx.check_path(paths.override.parent, directory=True)
        need(set(paths.override.parent.glob("*.conf")) == {paths.override}, "OTHER_ACTIVE_OVERRIDE")
        for path, pin in ((paths.unit, plan["unit_sha256"]), (paths.timer, plan["timer_sha256"]),
                          (paths.override, plan["current_override_sha256"])):
            self.tx.read_owned(path, pin)
        old = self.tx.read_owned(paths.override, plan["current_override_sha256"])
        lines = old.decode().splitlines()
        need(len(lines) == 3 and lines[:2] == ["[Service]", "ExecStart="] and
             lines[2].startswith("ExecStart="), "UNEXPECTED_OVERRIDE_FORMAT")
        command = shlex.split(lines[2].removeprefix("ExecStart="))
        need(len(command) == 5 and command[0] == "/usr/bin/python3" and command[3] == "--image",
             "UNEXPECTED_CURRENT_COMMAND")
        source = Path(command[1])
        need(source == Path(plan["current_worker"]) and source.parent.parent == paths.releases and
             source.name == "package-build-worker.py" and REV.fullmatch(source.parent.name) and
             command[4] == plan["current_image"], "CURRENT_WORKER_IDENTITY_CHANGED")
        need(re.fullmatch(r"/[A-Za-z0-9_./-]+", command[2]) and ".." not in Path(command[2]).parts,
             "UNEXPECTED_STORE_PATH")
        self.tx.read_owned(source, plan["current_worker_sha256"])
        need(" ".join(command) in self.worker_ops.state(paths.unit.name).get("ExecStart", ""),
             "EFFECTIVE_CURRENT_COMMAND_CHANGED")
        image = self.guard.docker_api("GET", "/images/" + plan["current_image"] + "/json")
        need(image.get("Id") == plan["current_image"], "WORKER_IMAGE_CHANGED")
        if self.worker_before is not None:
            need(old == self.worker_before and command[2] == self.store, "PRESERVED_WORKER_CHANGED")
        return old, command[2]

    def pin_native_receipts(self):
        app = self.plan["application"]
        root = Path(app["release_dir"])
        manifest_path = root / "stage-manifest.json"
        manifest = parse_json(self.tx.read_owned(manifest_path, app["stage_manifest_sha256"]))
        pins = manifest.get("receiptSha256")
        need(isinstance(pins, dict) and set(pins) == RECEIPTS, "NATIVE_QUALIFICATION_RECEIPTS_REQUIRED")
        self.bound[str(manifest_path)] = app["stage_manifest_sha256"]
        for name, pin in pins.items():
            path = root / "evidence" / (name + "-receipt.json")
            self.tx.read_owned(path, pin, private=True, limit=32 * 1024**2)
            self.bound[str(path)] = pin
            self.private_inputs.add(str(path))
            self.read_limits[str(path)] = 32 * 1024**2

    def prepare(self):
        self.assert_inputs()
        self.tx.check_path(self.root.parent, directory=True)
        args = self.app_args()
        self.guard.validate_stage(args)
        self.pin_native_receipts()
        self.guard.validate_config(args)
        self.runtime_ref()
        current_runtime = self.guard.inspect(self.plan["runtime"]["container"])
        self.initial_runtime = copy.deepcopy(self.runtime_identity(current_runtime))
        self.initial_secret = self.runtime.secret_state()
        self.worker_before, self.store = self.check_worker_configuration()
        self.timer_state = self.worker_ops.state(self.paths.timer.name).get("ActiveState")
        need(self.timer_state in {"active", "inactive"}, "UNSTABLE_TIMER_STATE")
        original = self.guard.inspect("tadazz")
        need(original["Id"] == args.expected_container and original["Image"] == args.expected_image and
             self.runtime.stable(original), "INITIAL_APPLICATION_CHANGED")
        mounts = original.get("Mounts", [])
        need(len(mounts) == 1 and mounts[0].get("Type") == "bind" and
             mounts[0].get("Source") == str(self.tx.CONFIG) and mounts[0].get("Destination") == "/app/config" and
             mounts[0].get("RW") is True, "INITIAL_APPLICATION_MOUNT_CHANGED")
        desired = self.guard.desired_package_container(original, self.tx.ORIGIN,
            self.guard.managed_client_proxy_options(args), self.guard.contact_email_to(args))
        need(self.guard.env_map(desired["Config"]["Env"]) == self.guard.env_map(original["Config"]["Env"]),
             "APPLICATION_ONLY_ENVIRONMENT_CHANGE")
        self.initial_app = copy.deepcopy(original)
        status = self.guard.native_activity_status(original)
        need(status["newRoomAdmissionHeld"] is False, "PREEXISTING_ADMISSION_HOLD")
        self.root.mkdir(mode=0o700, exist_ok=False)
        self.tx.sync_dir(self.root.parent)
        self.tx.write_new(self.root / "plan.json", self.raw_plan)
        return {"timerState": self.timer_state, "nativeStatus": status,
                "runtimePreserved": self.plan["runtime"], "nativeReceiptCount": len(RECEIPTS)}

    def pause_worker(self):
        self.check_worker_configuration()
        need(self.worker_ops.state(self.paths.timer.name).get("ActiveState") == self.timer_state,
             "TIMER_STATE_CHANGED_BEFORE_PAUSE")
        self.timer_stop_attempted = True
        self.worker_ops.run(["systemctl", "stop", self.paths.timer.name])
        paused = self.worker_ops.state(self.paths.timer.name)
        need(paused.get("ActiveState") == "inactive", "TIMER_NOT_PAUSED")
        self.timer_paused_identity = paused.get("InvocationID")
        self.worker.wait_quiet(self.worker_ops, self.paths.unit.name, self.plan.get("settle_seconds", 600))

    def quiescent_baseline(self):
        self.assert_inputs()
        args = self.app_args(self.runtime_ref())
        original, self.image, self.initial_others = self.guard.baseline(args)
        need(original["Config"] == self.initial_app["Config"] and
             original["HostConfig"] == self.initial_app["HostConfig"], "APPLICATION_PREFLIGHT_CHANGED")
        self.guard.validate_config(args)
        self.check_worker_configuration()

    def before_stage(self, stage):
        need(stage in {"backup", "application"}, "APPLICATION_ONLY_STAGE_REQUIRED")
        self.assert_inputs()
        self.check_worker_configuration()
        need(self.worker_ops.state(self.paths.timer.name).get("ActiveState") == "inactive" and
             self.worker.quiet(self.worker_ops.state(self.paths.unit.name)), "WORKER_NOT_QUIESCENT")
        args = self.app_args(self.runtime_ref())
        original, _, others = self.guard.baseline(args)
        need(others == self.initial_others and original["Config"] == self.initial_app["Config"] and
             original["HostConfig"] == self.initial_app["HostConfig"], "TRANSACTION_BASELINE_CHANGED")

    def safe_to_resume(self):
        self.runtime_ref()
        current = self.current_app()
        self.guard.validate_config(self.app_args())
        self.check_worker_configuration()
        self.guard.json_probe(self.guard.LOCAL_ORIGIN, "/api/health", expected={"status": "ok"})
        self.guard.json_probe(self.guard.PUBLIC_ORIGIN, "/api/health", expected={"status": "ok"})
        return self.guard.native_activity_status(current)

    def restore_worker(self):
        self.safe_to_resume()
        state = self.worker_ops.state(self.paths.timer.name)
        if not self.timer_stop_attempted:
            need(state.get("ActiveState") == self.timer_state, "TIMER_STATE_CHANGED_WITHOUT_OWN_PAUSE")
            return self.timer_state
        # A lost stop response can still be compensated after observing the exact
        # unchanged timer configuration in a stable inactive state under our lock.
        need(state.get("ActiveState") == "inactive" and
             (self.timer_paused_identity is None or
              state.get("InvocationID") == self.timer_paused_identity), "TIMER_OWNERSHIP_CHANGED")
        self.worker.wait_quiet(self.worker_ops, self.paths.unit.name, self.plan.get("settle_seconds", 600))
        self.worker.restore_timer(self.worker_ops, self.paths.timer.name, self.timer_state)
        self.check_worker_configuration()
        return self.timer_state


def run_transaction(ops, cancelled=lambda: False):
    transaction = uuid.uuid4().hex
    flag = ops.flag(transaction)
    report = {"format": "tadazz-application-release-transaction-result-v1", "transaction": transaction,
              "revision": ops.plan["revision"], "inputPins": ops.input_pins, "success": False,
              "phase": "preflight", "dataRestorePerformed": False, "forcedRoomClosure": False,
              "workerJobKilled": False, "runtimeReplaced": False, "workerReplaced": False,
              "steps": {}, "admissionRemoved": False, "admissionResumeVerified": False,
              "timerStateRestored": False}
    fd, prepared, timer_touched = None, False, False

    def boundary():
        need(not cancelled(), "OPERATOR_CANCELLED_AT_SAFE_BOUNDARY")
        flag.verify()
        ops.verify_lock(fd)
        ops.assert_inputs()
        status = ops.status()
        need(status["newRoomAdmissionHeld"] is True and status["count"] == 0, "ZERO_ROOM_DRAIN_REQUIRED")
        return status

    try:
        fd = ops.acquire()
        report["preflight"] = ops.prepare()
        prepared = True
        ops.journal(report)
        need(not cancelled(), "OPERATOR_CANCELLED_AT_SAFE_BOUNDARY")
        report["phase"] = "drain"
        ops.verify_lock(fd)
        flag.create()
        deadline = ops.now() + ops.plan.get("drain_seconds", 90)
        while True:
            need(not cancelled(), "OPERATOR_CANCELLED_AT_SAFE_BOUNDARY")
            flag.verify()
            status = ops.status()
            need(status["newRoomAdmissionHeld"] is True, "NATIVE_DRAIN_NOT_OBSERVED")
            if status["count"] == 0:
                report["drainProof"] = status
                break
            need(ops.now() < deadline, "ACTIVE_ROOMS_DID_NOT_DRAIN")
            ops.wait()
        report["phase"] = "quiesce-worker"
        ops.journal(report)
        ops.verify_lock(fd)
        timer_touched = True
        ops.pause_worker()
        ops.quiescent_baseline()
        for stage in ("backup", "application"):
            report["phase"] = stage
            report["roomGate"] = boundary()
            ops.before_stage(stage)
            ops.journal(report)
            result = ops.invoke(stage, fd)
            report["steps"][stage] = result
            flag.verify()
            report["steps"][stage]["receipt"] = ops.accept(stage, result)
        report["activationVerified"] = True
    except BaseException as error:
        report["failureCode"] = failure(error)
        if isinstance(error, FileExistsError) and report["phase"] == "drain":
            report["foreignAdmissionFlag"] = True
        if report["failureCode"] == "PREEXISTING_ADMISSION_HOLD":
            report["foreignAdmissionFlag"] = True
    finally:
        report["failedPhase"] = report["phase"] if "failureCode" in report else None
        report["phase"] = "compensate"
        if flag.created and not flag.removed:
            if timer_touched:
                try:
                    ops.verify_lock(fd)
                    flag.verify()
                    report["restoredTimerState"] = ops.restore_worker()
                    report["timerStateRestored"] = True
                except BaseException as error:
                    report["timerRecoveryFailureCode"] = failure(error)
            else:
                report["timerStateRestored"] = True
            try:
                ops.verify_lock(fd)
                flag.verify()
                ops.safe_to_resume()
                flag.remove()
                report["admissionRemoved"] = flag.removed
                status = ops.status()
                need(status["newRoomAdmissionHeld"] is False, "NATIVE_ADMISSION_STILL_HELD")
                report["resumeProof"] = status
                report["admissionResumeVerified"] = True
            except BaseException as error:
                report["admissionRemoved"] = flag.removed
                report["admissionRecoveryFailureCode"] = failure(error)
        report["ownedAdmissionHeld"] = flag.created and not flag.removed
        report["admissionHeld"] = (False if flag.removed else True if
            report["ownedAdmissionHeld"] or report.get("foreignAdmissionFlag") else None)
        report["reconciliationRequired"] = bool(report["admissionHeld"] or
            report.get("timerRecoveryFailureCode") or report.get("admissionRecoveryFailureCode"))
        report["success"] = bool(report.get("activationVerified") and report["timerStateRestored"] and
                                report["admissionResumeVerified"] and not report.get("failureCode"))
        report["phase"] = "verified" if report["success"] else "reconciliation" if report["reconciliationRequired"] else "stopped"
        report["finishedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
        if prepared:
            try:
                report["receiptPersisted"] = True
                ops.finish(report)
            except BaseException as error:
                report["receiptPersisted"] = False
                report["receiptFailureCode"] = failure(error)
        if fd is not None:
            try:
                ops.close(fd)
            except BaseException as error:
                report.update(success=False, phase="reconciliation", reconciliationRequired=True,
                              lockReleaseFailureCode=failure(error), receiptPersisted=False)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", type=Path, required=True)
    parser.add_argument("--plan-sha256", required=True)
    args = parser.parse_args()
    pending = {"cancelled": False}
    handlers = {}

    def cancellation(signum, frame):
        pending["cancelled"] = True

    try:
        need(sys.platform == "linux" and os.geteuid() == 0, "LINUX_ROOT_REQUIRED")
        os.umask(0o077)
        for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
            handlers[sig] = signal.signal(sig, cancellation)
        report = run_transaction(Operations(args.plan, args.plan_sha256), lambda: pending["cancelled"])
    except BaseException as error:
        report = {"success": False, "phase": "preflight", "failureCode": failure(error)}
    finally:
        for sig, handler in handlers.items():
            signal.signal(sig, handler)
    print(json.dumps(report, sort_keys=True))
    return 0 if report.get("success") and report.get("receiptPersisted") else 1


if __name__ == "__main__":
    raise SystemExit(main())
