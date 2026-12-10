#!/usr/bin/env python3
"""One owned native phone before/candidate gate; retained PP supervisor mechanics."""
import argparse
import ctypes
import datetime
import hashlib
import json
import os
from pathlib import Path
import signal
import shutil
import socket
import subprocess
import sys
import time

PREP = Path(__file__).resolve().parent
EVIDENCE = Path("/mnt/development/projects/tadazz-native-phone-layout-qa-evidence-494bee86-20261210")
BINDING = EVIDENCE / "harness-prep-v1/SOURCE_BINDING_v3.json"
RUN = EVIDENCE / "native-phone-runtime-v1"
UNIT = "tadazz-native-phone-design-494bee86-v1.service"
CGROUP = "/system.slice/" + UNIT
SELF = Path(__file__).resolve()
WRAPPER = PREP / "run-native.py"
RUNTIME_SECONDS = 355
STOP_SECONDS = 5
WORK_SECONDS = 340
MEMORY_MAX = "2G"
OUTPUT_BUDGET_BYTES = 1024 ** 3
MIN_FREE_RAM = 4 * 1024 ** 3
MIN_FREE_DISK = 3 * 1024 ** 3

def utc():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def save(path, value):
    Path(path).write_text(json.dumps(value, indent=2) + "\n")

def command(argv, timeout=10):
    result = subprocess.run(argv, capture_output=True, text=True, timeout=timeout)
    return {"argv": argv, "exitCode": result.returncode, "stdout": result.stdout, "stderr": result.stderr}

def state():
    fields = "LoadState,ActiveState,SubState,MainPID,InvocationID,Result,ExecMainStatus,ControlGroup,MemoryPeak,CPUUsageNSec"
    result = command(["systemctl", "show", UNIT, "--no-pager", "--property=" + fields])
    value = dict(line.split("=", 1) for line in result["stdout"].splitlines() if "=" in line)
    return value

def identity(pid):
    try:
        proc = Path("/proc") / str(pid)
        raw = (proc / "stat").read_text()
        parts = raw[raw.rfind(")") + 2:].split()
        group = (proc / "cgroup").read_text().strip().split(":")[-1]
        return {"pid": int(pid), "state": parts[0], "ppid": int(parts[1]), "startTicks": int(parts[19]), "cgroup": group}
    except (FileNotFoundError, ProcessLookupError, PermissionError):
        return None

def members():
    found = []
    for p in Path("/proc").iterdir():
        if p.name.isdigit():
            item = identity(int(p.name))
            if item and item["cgroup"] == CGROUP:
                found.append(item)
    return found

def reap():
    while True:
        try:
            pid, _ = os.waitpid(-1, os.WNOHANG)
            if pid == 0:
                return
        except ChildProcessError:
            return

def cleanup_owned():
    """Only descendants still bound to this exact unit; never signal other units."""
    signals = []
    for sig, grace in [(None, 0.7), (signal.SIGTERM, 1.0), (signal.SIGKILL, 0.7)]:
        reap()
        current = [p for p in members() if p["pid"] != os.getpid()]
        if not current:
            return {"closed": True, "signals": signals, "remaining": []}
        if sig:
            for item in current:
                fresh = identity(item["pid"])
                if fresh and fresh["startTicks"] == item["startTicks"] and fresh["cgroup"] == CGROUP:
                    try:
                        os.kill(item["pid"], sig)
                        signals.append({"pid": item["pid"], "startTicks": item["startTicks"], "signal": int(sig)})
                    except ProcessLookupError:
                        pass
        until = time.monotonic() + grace
        while time.monotonic() < until:
            reap()
            if not [p for p in members() if p["pid"] != os.getpid()]:
                return {"closed": True, "signals": signals, "remaining": []}
            time.sleep(0.05)
    reap()
    left = [p for p in members() if p["pid"] != os.getpid()]
    return {"closed": not left, "signals": signals, "remaining": left}

def ports_closed():
    records = []
    for phase in ["models", "before", "candidate"]:
        file = RUN / phase / "artifacts/NATIVE_REPORT.json"
        if not file.exists():
            continue
        value = json.loads(file.read_text())
        port = value.get("port")
        if not isinstance(port, int):
            continue
        with socket.socket() as client:
            client.settimeout(0.2)
            result = client.connect_ex(("127.0.0.1", port))
        records.append({"phase": phase, "port": port, "connectEx": result, "closed": result != 0})
    return records

def preflight():
    result = command(["/usr/bin/python3", str(WRAPPER), "preflight", "--binding", str(BINDING)], timeout=15)
    if result["exitCode"]:
        raise RuntimeError(result["stderr"] or result["stdout"])
    return json.loads(result["stdout"])

def launch():
    source = preflight()
    previous = state()
    if previous.get("LoadState") != "not-found" or previous.get("MainPID", "0") != "0":
        raise RuntimeError("Unique owned unit already exists; no automatic replay")
    mem = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
    available = int(mem["MemAvailable"].strip().split()[0]) * 1024
    free_disk = shutil.disk_usage(EVIDENCE).free
    if available < MIN_FREE_RAM or free_disk < MIN_FREE_DISK:
        raise RuntimeError("Fresh shared resource floors are not met; no launch")
    RUN.mkdir(mode=0o700, exist_ok=False)
    argv = [
        "systemd-run", "--no-block", "--remain-after-exit", "--unit=" + UNIT,
        "--property=Type=exec",
        "--property=RuntimeMaxSec=" + str(RUNTIME_SECONDS) + "s",
        "--property=TimeoutStopSec=" + str(STOP_SECONDS) + "s",
        "--property=KillMode=control-group",
        "--property=MemoryMax=" + MEMORY_MAX,
        "--property=MemorySwapMax=0",
        "--property=CPUQuota=100%",
        "--property=TasksMax=512",
        "--property=UMask=0077",
        "--property=StandardOutput=append:" + str(RUN / "supervisor.stdout.log"),
        "--property=StandardError=append:" + str(RUN / "supervisor.stderr.log"),
        "/usr/bin/python3", str(SELF), "controller",
    ]
    intent = {
        "at": utc(), "unit": UNIT, "source": source,
        "scriptSha256": hashlib.sha256(SELF.read_bytes()).hexdigest(),
        "runtimeMaxSeconds": RUNTIME_SECONDS, "stopMaxSeconds": STOP_SECONDS,
        "workDeadlineSeconds": WORK_SECONDS, "memoryCap": MEMORY_MAX,
        "memoryEstimateMeasured": False, "oneAttemptOnly": True, "command": argv,
        "admission": {"availableRam": available, "freeDisk": free_disk, "minimumRam": MIN_FREE_RAM, "minimumDisk": MIN_FREE_DISK},
        "outputBudgetBytes": OUTPUT_BUDGET_BYTES,
    }
    save(RUN / "LAUNCH_INTENT.json", intent)
    result = command(argv)
    receipt = {"enqueue": result, "state": state(), "at": utc()}
    save(RUN / "LAUNCH_RECEIPT.json", receipt)
    if result["exitCode"]:
        raise RuntimeError("Enqueue failed; inspect the existing intent, never replay automatically")
    print(json.dumps({"unit": UNIT, "runRoot": str(RUN), "state": receipt["state"]}))

def controller():
    own = identity(os.getpid())
    if not own or own["cgroup"] != CGROUP:
        raise RuntimeError("Controller is not running in its exact owned unit")
    if ctypes.CDLL(None, use_errno=True).prctl(36, 1, 0, 0, 0) != 0:
        raise RuntimeError("Cannot become subreaper for owned browser cleanup")
    start = time.monotonic()
    deadline = start + WORK_SECONDS
    report = {"startedAt": utc(), "unit": UNIT, "controller": own, "unitAtStart": state(), "phases": [], "seen": {}, "memorySamples": [], "visualAcceptance": False}
    save(RUN / "CONTROLLER_STARTED.json", report)
    final_code = 0
    last_disk_sample = 0.0
    output_bytes = 0
    for phase in ["models", "before", "candidate"]:
        phase_start = time.monotonic()
        argv = ["/usr/bin/python3", str(WRAPPER), "run", phase, "--binding", str(BINDING), "--run-root", str(RUN / phase)]
        with (RUN / (phase + ".stdout.log")).open("w") as out, (RUN / (phase + ".stderr.log")).open("w") as err:
            process = subprocess.Popen(argv, stdout=out, stderr=err, start_new_session=True)
            timed_out = False
            while process.poll() is None:
                now = time.monotonic()
                for item in members():
                    report["seen"][str(item["pid"]) + ":" + str(item["startTicks"])] = item
                cg = Path("/sys/fs/cgroup") / CGROUP.lstrip("/")
                memory = {}
                for key in ["memory.current", "memory.peak", "pids.current"]:
                    try:
                        memory[key] = int((cg / key).read_text().strip())
                    except (FileNotFoundError, ValueError):
                        pass
                report["memorySamples"].append({"elapsedSeconds": round(now - start, 3), **memory})
                if now - last_disk_sample >= 5:
                    output_bytes = sum(p.stat().st_size for p in RUN.rglob("*") if p.is_file() and not p.is_symlink())
                    last_disk_sample = now
                if now >= deadline or output_bytes > OUTPUT_BUDGET_BYTES:
                    timed_out = True
                    cleanup = cleanup_owned()
                    break
                time.sleep(0.5)
            if not timed_out:
                exit_code = process.wait()
                cleanup = cleanup_owned()
            else:
                exit_code = process.poll()
        artifact = RUN / phase / "artifacts/NATIVE_REPORT.json"
        native = json.loads(artifact.read_text()) if artifact.exists() else None
        entry = {
            "phase": phase, "seconds": round(time.monotonic() - phase_start, 3),
            "exitCode": exit_code, "timedOut": timed_out, "outputBytes": output_bytes, "outputLimitExceeded": output_bytes > OUTPUT_BUDGET_BYTES, "cleanup": cleanup,
            "ports": ports_closed(),
            "nativeStatus": native.get("status") if native else None,
            "pngCount": len(list((RUN / phase / "artifacts").glob("*.png"))) if native else 0,
        }
        report["phases"].append(entry)
        save(RUN / (phase + "-TERMINAL.json"), entry)
        if timed_out or exit_code != 0 or not cleanup["closed"] or cleanup["signals"] or any(not p["closed"] for p in entry["ports"]):
            final_code = 1
            break
    report["finishedAt"] = utc()
    report["elapsedSeconds"] = round(time.monotonic() - start, 3)
    report["ports"] = ports_closed()
    report["ownedAtFinish"] = members()
    report["status"] = "NATIVE_RUNS_CLOSED_AWAITING_VISUAL_REVIEW" if final_code == 0 else "RUN_FAILED_OR_CLEANUP_REQUIRED"
    report["exitCode"] = final_code
    report["unitAtFinish"] = state()
    save(RUN / "CONTROLLER_RESULT.json", report)
    print(json.dumps({"status": report["status"], "elapsedSeconds": report["elapsedSeconds"], "phases": report["phases"]}))
    raise SystemExit(final_code)

def capture():
    intent = json.loads((RUN / "LAUNCH_INTENT.json").read_text())
    if intent["scriptSha256"] != hashlib.sha256(SELF.read_bytes()).hexdigest():
        raise RuntimeError("Launcher changed after launch")
    before = state()
    started_file = RUN / "CONTROLLER_STARTED.json"
    started = json.loads(started_file.read_text()) if started_file.exists() else None
    expected = started["unitAtStart"].get("InvocationID") if started else json.loads((RUN / "LAUNCH_RECEIPT.json").read_text())["state"].get("InvocationID")
    if not expected or before.get("InvocationID") != expected:
        raise RuntimeError("Exact unit invocation is not bound; do not stop an unknown invocation")
    if before.get("MainPID", "0") != "0":
        print(json.dumps({"status": "STILL_RUNNING", "unit": UNIT, "state": before}))
        return
    record = {"at": utc(), "unit": UNIT, "invocationId": expected, "stateBefore": before, "membersBefore": members(), "portsBefore": ports_closed()}
    result_file = RUN / "CONTROLLER_RESULT.json"
    results = json.loads(result_file.read_text()) if result_file.exists() else {}
    escaped = []
    for item in results.get("seen", {}).values():
        now = identity(item["pid"])
        if now and now["startTicks"] == item["startTicks"] and now["cgroup"] != CGROUP:
            escaped.append(now)
    record["escapedKnownProcesses"] = escaped
    record["stopOwnedUnit"] = command(["systemctl", "stop", UNIT], timeout=8)
    record["stateAfter"] = state()
    record["membersAfter"] = members()
    record["portsAfter"] = ports_closed()
    record["physicallyClosed"] = (
        not record["membersAfter"] and not escaped and
        record["stateAfter"].get("MainPID", "0") == "0" and
        all(item["closed"] for item in record["portsAfter"])
    )
    record["status"] = "OWNED_PROCESSES_AND_OBSERVED_PORTS_CLOSED" if record["physicallyClosed"] else "CLOSURE_FAILED"
    path = RUN / "PHYSICAL_CLOSURE.json"
    if path.exists():
        raise RuntimeError("Closure receipt already exists; preserve the first observation")
    save(path, record)
    print(json.dumps(record))
    if not record["physicallyClosed"]:
        raise SystemExit(1)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["plan", "launch", "controller", "capture"], default="plan", nargs="?")
    args = parser.parse_args()
    if args.action == "plan":
        print(json.dumps({"status": "PREPARED_NOT_STARTED", "unit": UNIT, "runRoot": str(RUN), "limits": {"runtimeMaxSec": RUNTIME_SECONDS, "stopMaxSec": STOP_SECONDS, "workDeadlineSec": WORK_SECONDS, "memoryMax": MEMORY_MAX, "cpuQuota": "100%"}, "source": preflight(), "unitCurrentState": state()}, indent=2))
    else:
        globals()[args.action]()
