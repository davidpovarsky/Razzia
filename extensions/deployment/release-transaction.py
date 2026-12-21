#!/usr/bin/env python3
"""Own one verified drain/runtime/application/worker release transaction.

This controller never builds, fabricates qualification, restores live customer
data, kills a worker build, or adopts another owner's admission flag. Its only
CLI operation is an explicitly pinned transaction; all qualification inputs
must already exist. Child operators retain their independent safety gates.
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
import signal
import stat
import subprocess
import sys
import time
from types import SimpleNamespace
import uuid

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
SELF = "extensions/deployment/release-transaction.py"
HELPERS = {
    "app": "deploy-mcp-site.py",
    "runtime": "roll-forward-package-runtime.py",
    "worker": "roll-forward-package-worker.py",
}
LOCK = Path("/run/lock/tadazz-mcp-deploy.lock")
CONFIG = Path("/var/lib/tadazz-release-5312660/config")
DRAIN = "tadazz-release-drain.json"
ORIGIN = "https://www.tadazz.com"
HEX = re.compile(r"[a-f0-9]{64}")
REV = re.compile(r"[a-f0-9]{40}")
IMAGE = re.compile(r"sha256:[a-f0-9]{64}")


class TransactionError(RuntimeError):
    pass


def need(value, code):
    if not value:
        raise TransactionError(code)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def failure(error):
    # Do not expose arbitrary OS/HTTP/subprocess text, paths, keys or responses.
    text = str(error)
    return text if re.fullmatch(r"[A-Z][A-Z0-9_]{0,100}", text) else type(error).__name__


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":")) + "\n").encode()


def check_path(path, directory=False):
    path = Path(path)
    need(path.is_absolute() and path == Path(os.path.normpath(path)), "NONCANONICAL_INPUT_PATH")
    for part in [*reversed(path.parents), path]:
        info = part.lstat()
        final = part == path
        need(not stat.S_ISLNK(info.st_mode) and
             (stat.S_ISDIR(info.st_mode) if directory or not final else stat.S_ISREG(info.st_mode)),
             "UNSAFE_INPUT_PATH")
        if final:
            need(info.st_uid == 0 and not info.st_mode & 0o022, "UNOWNED_INPUT_PATH")
    return path


def read_owned(path, expected=None, limit=8_000_000, private=False):
    path = check_path(path)
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as stream:
        before = os.fstat(stream.fileno())
        need(stat.S_ISREG(before.st_mode) and before.st_uid == 0 and not before.st_mode & 0o022 and
             before.st_nlink == 1 and before.st_size <= limit and
             (not private or stat.S_IMODE(before.st_mode) == 0o600), "UNSAFE_INPUT_FILE")
        raw = stream.read(limit + 1)
        after = os.fstat(stream.fileno())
        fields = ("st_dev", "st_ino", "st_size", "st_mtime_ns", "st_ctime_ns")
        need(len(raw) <= limit and all(getattr(before, key) == getattr(after, key) for key in fields),
             "INPUT_CHANGED_DURING_READ")
        current = path.lstat()
        need((current.st_dev, current.st_ino) == (after.st_dev, after.st_ino), "INPUT_PATH_CHANGED")
    need(expected is None or isinstance(expected, str) and HEX.fullmatch(expected) and digest(raw) == expected,
         "INPUT_DIGEST_MISMATCH")
    return raw


def parse_json(raw):
    def unique(pairs):
        value = {}
        for key, item in pairs:
            need(key not in value, "DUPLICATE_JSON_FIELD")
            value[key] = item
        return value
    value = json.loads(raw, object_pairs_hook=unique)
    need(isinstance(value, dict), "JSON_OBJECT_REQUIRED")
    return value


def sync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def write_new(path, raw):
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as stream:
        stream.write(raw)
        stream.flush()
        os.fsync(stream.fileno())
    sync_dir(path.parent)


class OwnedDrainFlag:
    """Same exclusive, exact-inode/content ownership as the activity operator."""
    def __init__(self, root, transaction):
        self.path = root / DRAIN
        self.raw = canonical({"format": "tadazz-owned-release-drain-v1", "transaction": transaction})
        self.identity = None
        self.removed = False

    @property
    def created(self):
        return self.identity is not None

    def create(self):
        check_path(self.path.parent, directory=True)
        fd = os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        info = os.fstat(fd)
        self.identity = (info.st_dev, info.st_ino)
        with os.fdopen(fd, "wb") as stream:
            stream.write(self.raw)
            stream.flush()
            os.fsync(stream.fileno())
        sync_dir(self.path.parent)
        self.verify()

    def verify(self):
        need(self.created and not self.removed, "DRAIN_NOT_OWNED")
        info = self.path.lstat()
        need(stat.S_ISREG(info.st_mode) and info.st_uid == 0 and info.st_nlink == 1 and
             stat.S_IMODE(info.st_mode) == 0o600 and (info.st_dev, info.st_ino) == self.identity,
             "DRAIN_OWNERSHIP_CHANGED")
        need(read_owned(self.path, private=True, limit=1024) == self.raw, "DRAIN_CONTENT_CHANGED")
        after = self.path.lstat()
        need((after.st_dev, after.st_ino) == self.identity, "DRAIN_OWNERSHIP_CHANGED")

    def remove(self):
        self.verify()
        self.path.unlink()
        # Track the actual unlink before fsync/HTTP: never recreate admission
        # after clients may already have entered, even if later reporting fails.
        self.removed = True
        sync_dir(self.path.parent)


def load_bundle(path, pin, operator_root=HERE):
    raw = read_owned(path, pin, private=True, limit=128_000)
    plan = parse_json(raw)
    required = {"format", "revision", "source_manifest", "source_manifest_sha256",
                "runtime_plan", "runtime_plan_sha256", "worker_plan", "worker_plan_sha256",
                "application", "report_dir"}
    need(required <= set(plan) <= required | {"drain_seconds", "settle_seconds"}, "TRANSACTION_PLAN_FIELDS")
    need(plan["format"] == "tadazz-release-transaction-v1" and
         isinstance(plan["revision"], str) and REV.fullmatch(plan["revision"]), "TRANSACTION_PLAN_VERSION")
    for name, maximum, default in (("drain_seconds", 600, 90), ("settle_seconds", 3600, 600)):
        value = plan.get(name, default)
        need(type(value) is int and 1 <= value <= maximum, "TRANSACTION_WAIT_LIMIT")
    manifest_raw = read_owned(plan["source_manifest"], plan["source_manifest_sha256"])
    manifest = parse_json(manifest_raw)
    need(manifest.get("revision") == manifest.get("appRevision") == plan["revision"] and
         isinstance(manifest.get("files"), dict), "SOURCE_REVISION_MISMATCH")
    operator_pins = {}
    for key, filename in {"controller": Path(SELF).name, **HELPERS}.items():
        source = "extensions/deployment/" + filename
        expected = manifest["files"].get(source)
        need(isinstance(expected, str) and HEX.fullmatch(expected), "OPERATOR_SOURCE_NOT_IN_MANIFEST")
        operator_pins[str(operator_root / filename)] = expected
        read_owned(operator_root / filename, expected)
    runtime = parse_json(read_owned(plan["runtime_plan"], plan["runtime_plan_sha256"], private=True))
    worker = parse_json(read_owned(plan["worker_plan"], plan["worker_plan_sha256"], private=True))
    need(runtime.get("format") == "tadazz-package-runtime-roll-forward-v1", "RUNTIME_PLAN_VERSION")
    for sub in (runtime, worker):
        need(sub.get("revision") == plan["revision"] and
             sub.get("source_manifest_sha256") == plan["source_manifest_sha256"] and
             Path(sub["qualified_root"]) / "source-manifest.json" == Path(plan["source_manifest"]),
             "QUALIFICATION_SOURCE_MISMATCH")
    need(runtime["qualified_root"] == worker["qualified_root"] and
         runtime["qualification_sha256"] == worker["qualification_sha256"] and
         runtime["worker_image"] == worker["image"], "WORKER_RUNTIME_QUALIFICATION_MISMATCH")
    app = plan["application"]
    keys = {"image", "image_sha256", "expected_container", "expected_image", "expected_build_base_image",
            "expected_gateway", "expected_running_count", "release_dir", "stage_manifest_sha256",
            "expected_config_sha256", "expected_jwk_x", "client_id", "redirect_uri"}
    need(isinstance(app, dict) and keys <= set(app) <=
         keys | {"contact_email_to", "managed_client_proxy_config_sha256"}, "APPLICATION_PLAN_FIELDS")
    need(all(isinstance(app[key], str) and IMAGE.fullmatch(app[key]) for key in
             ("image", "image_sha256", "expected_image", "expected_build_base_image")) and
         app["image"] == app["image_sha256"], "APPLICATION_IMAGE_PIN")
    need(all(isinstance(app[key], str) and HEX.fullmatch(app[key]) for key in
             ("expected_container", "expected_gateway", "stage_manifest_sha256", "expected_config_sha256")),
         "APPLICATION_DIGEST_PIN")
    need(type(app["expected_running_count"]) is int and 2 <= app["expected_running_count"] <= 50 and
         isinstance(app["redirect_uri"], list) and 1 <= len(app["redirect_uri"]) <= 20 and
         all(isinstance(uri, str) and len(uri) <= 4096 for uri in app["redirect_uri"]), "APPLICATION_ARGUMENTS")
    need(runtime["app_container"] == app["expected_container"] and
         runtime["app_image"] == app["expected_image"], "APPLICATION_RUNTIME_BINDING")
    roots = [Path(plan["report_dir"]), Path(runtime["report_dir"]), Path(worker["report_dir"])]
    need(len(set(roots)) == 3 and all(not root.exists() and not root.is_symlink() for root in roots),
         "REPORT_DIRECTORY_ALREADY_EXISTS")
    for root in roots:
        check_path(root.parent, directory=True)
        need(root.is_absolute() and root == Path(os.path.normpath(root)) and
             all(root not in other.parents for other in roots if root != other), "REPORT_DIRECTORY_UNSAFE")
    bound = {str(Path(path)): pin, plan["source_manifest"]: plan["source_manifest_sha256"],
             plan["runtime_plan"]: plan["runtime_plan_sha256"], plan["worker_plan"]: plan["worker_plan_sha256"],
             **operator_pins}
    return plan, runtime, worker, bound, raw


def import_operator(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


class Operations:
    def __init__(self, path, pin):
        self.plan, self.runtime_plan, self.worker_plan, self.bound, self.raw_plan = load_bundle(path, pin)
        self.input_pins = {
            "planPath": str(path), "planSha256": pin,
            "sourceManifestSha256": self.plan["source_manifest_sha256"],
            "runtimePlanSha256": self.plan["runtime_plan_sha256"],
            "workerPlanSha256": self.plan["worker_plan_sha256"],
            "applicationImage": self.plan["application"]["image_sha256"],
            "runtimeImage": self.runtime_plan["image"], "workerImage": self.worker_plan["image"],
            "stageManifestSha256": self.plan["application"]["stage_manifest_sha256"],
        }
        # Verify every operator byte before importing any helper.
        self.guard = import_operator("transaction_app_guard", HERE / HELPERS["app"])
        self.runtime = import_operator("transaction_runtime_guard", HERE / HELPERS["runtime"])
        self.worker = import_operator("transaction_worker_guard", HERE / HELPERS["worker"])
        self.runtime_ops = self.runtime.Operations()
        self.worker_ops = self.worker.Operations()
        self.paths = self.worker.Paths()
        self.root = Path(self.plan["report_dir"])
        self.results = {}
        self.receipts = {}
        self.journal_index = 0
        self.initial_app = None
        self.initial_runtime = None
        self.initial_secret = None
        self.timer_state = None
        self.worker_before = None
        self.store = None
        self.image = None
        self.backup_receipt = None

    def acquire(self):
        return self.guard.acquire_deploy_lock()

    def close(self, fd):
        os.close(fd)

    def verify_lock(self, fd):
        duplicate = self.guard.acquire_deploy_lock(fd)
        os.close(duplicate)

    def flag(self, transaction):
        return OwnedDrainFlag(CONFIG, transaction)

    def assert_inputs(self):
        for path, pin in self.bound.items():
            read_owned(path, pin)

    def runtime_ref(self):
        current = self.runtime_ops.container(self.runtime.NAME)
        need(current is not None and self.runtime.stable(current), "RUNTIME_NOT_STABLE")
        old = self.runtime_plan
        if current["Id"] == old["current_container"]:
            need(current["Image"] == old["current_image"] and
                 self.runtime.policy_digest(current) == old["current_policy_sha256"], "OLD_RUNTIME_CHANGED")
            revision = old["current_revision"]
        else:
            report = self.results.get("runtime", {}).get("report", {})
            need(report.get("success") is True and report.get("phase") == "verified" and
                 report.get("imageBytesVerified") is True and report.get("capabilityFileUnchanged") is True and
                 report.get("previousContainerRetained") is True and
                 current["Id"] == report.get("candidateContainer") and current["Image"] == old["image"] and
                 self.runtime.policy_digest(current) == report.get("candidatePolicySha256"),
                 "RUNTIME_RECONCILIATION_REQUIRED")
            revision = self.plan["revision"]
        self.runtime.validate_runtime(self.runtime_ops, current, revision)
        need(self.runtime.secret_state() == self.initial_secret, "CAPABILITY_FILE_CHANGED")
        self.runtime_ops.probe()
        return {"container": current["Id"], "image": current["Image"], "revision": revision}

    def app_args(self, runtime_ref=None, action="preflight"):
        ref = runtime_ref or {"container": self.runtime_plan["current_container"],
                             "image": self.runtime_plan["current_image"],
                             "revision": self.runtime_plan["current_revision"]}
        return SimpleNamespace(**self.plan["application"], revision=self.plan["revision"], action=action,
            package_runtime_origin=ORIGIN, expected_package_runtime_container=ref["container"],
            expected_package_runtime_image=ref["image"], expected_package_runtime_revision=ref["revision"],
            qualification_receipt=None, qualification_sha256=None, qualify_candidate=False,
            **{key: None for key in ("contact_email_to", "managed_client_proxy_config_sha256")
               if key not in self.plan["application"]})

    def prepare(self):
        self.assert_inputs()
        args = self.app_args()
        self.guard.validate_stage(args)
        self.guard.validate_config(args)
        observation, _ = self.runtime.preflight(self.runtime_plan, self.runtime_ops)
        self.initial_runtime = observation["container"]
        self.initial_secret = observation["secret"]
        old, _, _, _, _, timer, store = self.worker.preflight(self.worker_plan, self.paths, self.worker_ops)
        self.worker_before, self.timer_state, self.store = old, timer, store
        original = self.guard.inspect("tadazz")
        need(original["Id"] == args.expected_container and original["Image"] == args.expected_image and
             self.runtime.stable(original), "INITIAL_APPLICATION_CHANGED")
        mounts = original.get("Mounts", [])
        need(len(mounts) == 1 and mounts[0].get("Type") == "bind" and
             mounts[0].get("Source") == str(CONFIG) and mounts[0].get("Destination") == "/app/config" and
             mounts[0].get("RW") is True, "INITIAL_APPLICATION_MOUNT_CHANGED")
        self.initial_app = copy.deepcopy(original)
        initial_status = self.guard.native_activity_status(original)
        need(initial_status["newRoomAdmissionHeld"] is False, "PREEXISTING_ADMISSION_HOLD")
        # Exact running-container count is checked after the current worker has
        # settled; its legitimate transient build container is not a new baseline.
        self.root.mkdir(mode=0o700, exist_ok=False)
        sync_dir(self.root.parent)
        write_new(self.root / "plan.json", self.raw_plan)
        return {"timerState": timer, "nativeStatus": initial_status}

    def current_app(self):
        current = self.guard.inspect("tadazz")
        need(self.runtime.stable(current), "APPLICATION_NOT_STABLE")
        old = self.initial_app
        if current["Id"] == old["Id"]:
            need(current["Image"] == old["Image"] and current["Config"] == old["Config"] and
                 current["HostConfig"] == old["HostConfig"] and current["Mounts"] == old["Mounts"],
                 "PREVIOUS_APPLICATION_POLICY_CHANGED")
        else:
            report = self.results.get("application", {}).get("report", {})
            need(report.get("success") is True and report.get("phase") == "verified" and
                 report.get("previousContainer") == old["Id"] and report.get("previousImage") == old["Image"] and
                 report.get("previousContainerRetainedStopped") is True and
                 current["Id"] == report.get("replacementContainer") and
                 current["Image"] == self.plan["application"]["image_sha256"],
                 "APPLICATION_RECONCILIATION_REQUIRED")
            prefix = "tadazz-pre-mcp-" + self.plan["revision"][:12] + "-"
            rollback = report.get("rollbackContainer", "")
            run_id = rollback.removeprefix(prefix)
            need(rollback.startswith(prefix) and re.fullmatch(r"[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}", run_id),
                 "APPLICATION_TRANSACTION_ID_INVALID")
            args = self.app_args()
            payload = self.guard.replacement_payload(old, {"Id": current["Image"]}, self.plan["revision"],
                run_id, ORIGIN, self.guard.managed_client_proxy_options(args), self.guard.contact_email_to(args))
            self.guard.verify_replacement(old, current, payload)
            need(current["Config"].get("Labels") == payload.get("Labels") and
                 all(current["Config"].get(key) == payload.get(key) for key in
                     ("Cmd", "Entrypoint", "WorkingDir", "User")), "APPLICATION_LAUNCH_POLICY_CHANGED")
            previous = self.guard.inspect(old["Id"])
            need(not previous["State"]["Running"] and previous["Image"] == old["Image"] and
                 previous["Name"] == "/" + rollback, "APPLICATION_ROLLBACK_CONTAINER_CHANGED")
        return current

    def status(self):
        # StartedAt is freshly observed after an authorized same-container
        # backup restart; native_activity_status pins it across the request.
        return self.guard.native_activity_status(self.current_app())

    def require_new_runtime(self):
        ref = self.runtime_ref()
        result = self.results.get("runtime", {}).get("report", {})
        need(ref["container"] == result.get("candidateContainer") and
             ref["image"] == self.runtime_plan["image"] and ref["revision"] == self.plan["revision"],
             "RUNTIME_ACTIVATION_NOT_CURRENT")
        return ref

    def require_new_app(self):
        current = self.current_app()
        report = self.results.get("application", {}).get("report", {})
        need(current["Id"] == report.get("replacementContainer") and
             current["Image"] == self.plan["application"]["image_sha256"] and
             report.get("revision") == self.plan["revision"] and
             report.get("image") == current["Image"], "APPLICATION_ACTIVATION_NOT_CURRENT")
        return current

    def safe_to_resume(self):
        self.runtime_ref()
        current = self.current_app()
        if current["Id"] != self.initial_app["Id"]:
            # Old app + verified new runtime is the documented partial rollback.
            # A new app with the old runtime has not been qualified.
            self.require_new_runtime()
        self.guard.validate_config(self.app_args())
        self.guard.json_probe(self.guard.LOCAL_ORIGIN, "/api/health", expected={"status": "ok"})
        self.guard.json_probe(self.guard.PUBLIC_ORIGIN, "/api/health", expected={"status": "ok"})
        return self.guard.native_activity_status(current)

    def pause_worker(self):
        self.check_worker_configuration(require_old=True)
        self.worker_ops.run(["systemctl", "stop", self.paths.timer.name])
        need(self.worker_ops.state(self.paths.timer.name).get("ActiveState") == "inactive", "TIMER_NOT_PAUSED")
        self.worker.wait_quiet(self.worker_ops, self.paths.unit.name, self.plan.get("settle_seconds", 600))

    def check_worker_configuration(self, require_old=False):
        plan = self.worker_plan
        need(set(self.paths.override.parent.glob("*.conf")) == {self.paths.override}, "OTHER_ACTIVE_OVERRIDE")
        for path, pin in ((self.paths.unit, plan["unit_sha256"]), (self.paths.timer, plan["timer_sha256"])):
            need(digest(self.worker.read_owned(path)) == pin, "BASE_UNIT_OR_TIMER_CHANGED")
        actual = self.worker.read_owned(self.paths.override)
        target = self.paths.releases / plan["revision"] / "package-build-worker.py"
        new_command = "/usr/bin/python3 " + str(target) + " " + self.store + " --image " + plan["image"]
        expected = ("[Service]\nExecStart=\nExecStart=" + new_command + "\n").encode()
        if actual == self.worker_before:
            selected = "previous"
            source, pin = Path(plan["current_worker"]), plan["current_worker_sha256"]
            command = "/usr/bin/python3 " + str(source) + " " + self.store + " --image " + plan["current_image"]
        else:
            report = self.results.get("worker", {}).get("report", {})
            need(not require_old and actual == expected and report.get("success") is True and
                 report.get("workerRunPassed") is True and report.get("overrideSha256") == digest(expected),
                 "WORKER_RECONCILIATION_REQUIRED")
            selected = "qualified"
            source, pin, command = target, plan["worker_sha256"], new_command
        need(digest(self.worker.read_owned(source)) == pin and
             command in self.worker_ops.state(self.paths.unit.name).get("ExecStart", ""),
             "WORKER_COMMAND_CHANGED")
        return selected

    def before_stage(self, stage):
        self.check_worker_configuration(require_old=True)
        need(self.worker_ops.state(self.paths.timer.name).get("ActiveState") == "inactive" and
             self.worker.quiet(self.worker_ops.state(self.paths.unit.name)), "WORKER_NOT_QUIESCENT")
        if stage != "runtime":
            self.require_new_runtime()
        if stage == "worker":
            self.require_new_app()

    def restore_worker(self):
        self.safe_to_resume()
        if self.check_worker_configuration() == "qualified":
            self.require_new_runtime()
            self.require_new_app()
        self.worker.wait_quiet(self.worker_ops, self.paths.unit.name, self.plan.get("settle_seconds", 600))
        self.worker.restore_timer(self.worker_ops, self.paths.timer.name, self.timer_state)
        self.check_worker_configuration()
        return self.timer_state

    def quiescent_baseline(self):
        self.assert_inputs()
        args = self.app_args(self.runtime_ref())
        original, image, _ = self.guard.baseline(args)
        need(original["Config"] == self.initial_app["Config"] and
             original["HostConfig"] == self.initial_app["HostConfig"], "APPLICATION_PREFLIGHT_CHANGED")
        self.image = image
        self.guard.validate_config(args)
        self.worker.preflight(self.worker_plan, self.paths, self.worker_ops)

    def now(self):
        return time.monotonic()

    def wait(self):
        time.sleep(1)

    def journal(self, report):
        self.journal_index += 1
        write_new(self.root / ("phase-%02d.json" % self.journal_index), canonical(report))

    def invoke(self, stage, fd):
        self.assert_inputs()
        if stage in {"runtime", "worker"}:
            argv = [sys.executable, "-B", str(HERE / HELPERS[stage]),
                    "--plan", self.plan[stage + "_plan"], "--release-lock-fd", str(fd)]
            if stage == "runtime":
                argv += ["--action", "deploy"]
        else:
            action = "qualify-backup" if stage == "backup" else "deploy"
            args = self.app_args(self.runtime_ref(), action)
            argv = [sys.executable, "-B", str(HERE / HELPERS["app"]), "--action", action,
                    "--release-lock-fd", str(fd)]
            fields = {**self.plan["application"], "revision": self.plan["revision"],
                      "package_runtime_origin": ORIGIN,
                      "expected_package_runtime_container": args.expected_package_runtime_container,
                      "expected_package_runtime_image": args.expected_package_runtime_image,
                      "expected_package_runtime_revision": args.expected_package_runtime_revision}
            for key, value in fields.items():
                for item in value if key == "redirect_uri" else [value]:
                    argv += ["--" + key.replace("_", "-"), str(item)]
            if stage == "backup":
                argv += ["--qualify-candidate"]
            else:
                need(self.backup_receipt is not None, "RESTORE_QUALIFICATION_REQUIRED")
                argv += ["--qualification-receipt", self.backup_receipt["path"],
                         "--qualification-sha256", self.backup_receipt["sha256"]]
        # No timeout/kill of a mutating helper. Its own bounded safety/rollback
        # guards run to completion, including when the parent receives a signal.
        child = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                 close_fds=True, pass_fds=(fd,), start_new_session=True)
        stdout, stderr = child.communicate()
        need(len(stdout) <= 8_000_000, "CHILD_REPORT_TOO_LARGE")
        try:
            payload = parse_json(stdout)
        except Exception:
            payload = {"success": False, "failureCode": "CHILD_REPORT_UNAVAILABLE"}
        result = {"exitCode": child.returncode, "report": payload,
                  "stderrBytes": len(stderr), "stderrSha256": digest(stderr)}
        self.results[stage] = result
        write_new(self.root / (stage + "-child.json"), canonical(result))
        return result

    def accept(self, stage, result):
        report = result["report"]
        need(result["exitCode"] == 0 and report.get("success") is True, "CHILD_OPERATION_FAILED")
        if stage in {"runtime", "worker"}:
            need(report.get("revision") == self.plan["revision"] and
                 report.get("image") == self.plan_image(stage), "CHILD_IDENTITY_MISMATCH")
            path = Path(self.plan_for(stage)["report_dir"]) / "result.json"
        elif stage == "backup":
            need(report.get("phase") == "qualified" and report.get("releaseEligible") is True,
                 "RESTORE_QUALIFICATION_INCOMPLETE")
            path = Path(report.get("receiptPath", ""))
            need(path.parent.parent == Path(self.plan["application"]["release_dir"]) and
                 re.fullmatch(r"backup-qualification-[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}", path.parent.name) and
                 path.name == "backup-qualification-result.json", "BACKUP_RECEIPT_PATH")
        else:
            need(report.get("phase") == "verified", "APPLICATION_NOT_VERIFIED")
            prefix = "tadazz-pre-mcp-" + self.plan["revision"][:12] + "-"
            rollback = report.get("rollbackContainer", "")
            run_id = rollback.removeprefix(prefix)
            need(rollback.startswith(prefix) and re.fullmatch(r"[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}", run_id),
                 "APPLICATION_TRANSACTION_ID_INVALID")
            path = Path(self.plan["application"]["release_dir"]) / ("deployment-" + run_id) / "deployment-result.json"
        raw = read_owned(path, private=True)
        need(parse_json(raw) == report, "CHILD_RECEIPT_DIFFERS")
        receipt = {"path": str(path), "sha256": digest(raw)}
        self.receipts[stage] = receipt
        if stage == "runtime":
            need(report.get("receiptPersisted") is True, "RUNTIME_RECEIPT_NOT_PERSISTED")
            self.require_new_runtime()
        elif stage == "backup":
            original, image, _ = self.guard.baseline(self.app_args(self.runtime_ref()))
            args = self.app_args(self.runtime_ref())
            args.qualification_receipt, args.qualification_sha256 = str(path), digest(raw)
            self.guard.validate_qualification(args, original, image)
            self.backup_receipt = receipt
        elif stage == "application":
            self.require_new_app()
            self.safe_to_resume()
        else:
            need(report.get("phase") == "verified" and report.get("workerRunPassed") is True and
                 report.get("timerStateRestored") is True and report.get("previousTimerState") == "inactive",
                 "WORKER_NOT_VERIFIED")
            self.check_worker_configuration()
            need(digest(self.worker.read_owned(self.paths.override)) == report.get("overrideSha256"),
                 "WORKER_ACTIVATION_NOT_CURRENT")
        return receipt

    def plan_for(self, stage):
        return self.runtime_plan if stage == "runtime" else self.worker_plan

    def plan_image(self, stage):
        return self.plan_for(stage)["image"]

    def finish(self, report):
        write_new(self.root / "result.json", canonical(report))


def run_transaction(ops, cancelled=lambda: False):
    """State machine; fake operations exercise the same compensation paths."""
    transaction = uuid.uuid4().hex
    flag = ops.flag(transaction)
    report = {"format": "tadazz-release-transaction-result-v1", "transaction": transaction,
              "revision": ops.plan["revision"], "inputPins": ops.input_pins,
              "success": False, "phase": "preflight",
              "dataRestorePerformed": False, "forcedRoomClosure": False,
              "workerJobKilled": False, "steps": {}, "admissionRemoved": False,
              "admissionResumeVerified": False, "timerStateRestored": False}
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
        timer_touched = True  # stop may succeed even if its response is lost
        ops.pause_worker()
        ops.quiescent_baseline()
        for stage in ("runtime", "backup", "application", "worker"):
            report["phase"] = stage
            report["roomGate"] = boundary()
            ops.before_stage(stage)
            ops.journal(report)
            result = ops.invoke(stage, fd)
            # Preserve the actual outcome before validating exit/receipt, so
            # compensation can recognize a healthy replacement despite I/O loss.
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
                    report["restoredTimerState"] = ops.restore_worker()
                    report["timerStateRestored"] = True
                except BaseException as error:
                    report["timerRecoveryFailureCode"] = failure(error)
            else:
                report["timerStateRestored"] = True  # never touched
            # Independent compensation: a timer error must not suppress an
            # otherwise safe owned-admission resume.
            try:
                ops.verify_lock(fd)
                flag.verify()
                ops.safe_to_resume()
                flag.remove()
                report["admissionRemoved"] = flag.removed
                status = ops.status()
                need(status["newRoomAdmissionHeld"] is False, "NATIVE_ADMISSION_STILL_HELD")
                # New legitimate rooms are allowed after removing the flag.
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

    def cancellation(signum, frame):
        pending["cancelled"] = True

    handlers = {}
    try:
        need(sys.platform == "linux" and os.geteuid() == 0, "LINUX_ROOT_REQUIRED")
        os.umask(0o077)
        for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
            handlers[sig] = signal.signal(sig, cancellation)
        ops = Operations(args.plan, args.plan_sha256)
        report = run_transaction(ops, lambda: pending["cancelled"])
    except BaseException as error:
        report = {"success": False, "phase": "preflight", "failureCode": failure(error)}
    finally:
        for sig, handler in handlers.items():
            signal.signal(sig, handler)
    print(json.dumps(report, sort_keys=True))
    return 0 if report.get("success") and report.get("receiptPersisted") else 1


if __name__ == "__main__":
    raise SystemExit(main())
