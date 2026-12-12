"""Owned, additive School continuation within the existing tadazz-show CI job.

The unchanged original six argv and result step retain their verdict. No server
is reused. Application launches are permitted only through an observed transient
unit; unsupported ownership is an error, never a PGID-only success fallback.
"""

import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import socket
import stat
import subprocess
import sys
import tarfile
import time
import uuid

# Source provenance checks must not create untracked helper bytecode.
sys.dont_write_bytecode = True

import quality_school_native_ci as check

PROPERTIES = (
    "Id", "LoadState", "ActiveState", "SubState", "Transient", "UnitFileState",
    "Type", "RemainAfterExit", "MainPID", "ExecMainPID", "ExecMainCode", "ExecMainStatus",
    "Result", "ControlGroup", "RuntimeMaxUSec", "TimeoutStartUSec", "TimeoutStopUSec",
    "KillMode", "Restart", "WorkingDirectory", "UMask", "ExecStart", "InvocationID", "User", "Group",
)
ENVIRONMENT = (
    "PATH", "HOME", "PNPM_HOME", "CI", "GITHUB_ACTIONS", "GITHUB_WORKSPACE", "GITHUB_RUN_ID",
    "GITHUB_RUN_ATTEMPT", "GITHUB_SHA", "GITHUB_REPOSITORY", "GITHUB_SERVER_URL", "LANG", "LC_ALL",
    "PLAYWRIGHT_BROWSERS_PATH", "PLAYWRIGHT_JSON_OUTPUT_FILE", "TADAZZ_REMOTE_QA", "GAME_SPEED",
    "FORCE_COLOR", "NO_COLOR", "TERM",
)
MAX_CONFIG = 256 * 1024 * 1024


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def private_dir(path, fresh=False):
    if fresh:
        path.mkdir(mode=0o700)
        os.chmod(path, 0o700)
    s = path.lstat()
    check.require(path.is_absolute() and path.resolve() == path and stat.S_ISDIR(s.st_mode) and
                  not stat.S_ISLNK(s.st_mode) and s.st_uid == os.getuid() and s.st_mode & 0o7777 == 0o700,
                  "Private directory ownership mismatch")


def write_new(path, value):
    data = (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode()
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())


def append_new(path, value, limit=64 * 1024 * 1024):
    data = (json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND | os.O_NOFOLLOW, 0o600), "ab") as stream:
        check.require(os.fstat(stream.fileno()).st_size + len(data) <= limit, "Observation output cap")
        stream.write(data)


def read_small(path, limit=65536):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        check.require(stat.S_ISREG(os.fstat(stream.fileno()).st_mode), "Expected regular host file")
        value = stream.read(limit + 1)
    check.require(len(value) <= limit, "Host metadata byte cap")
    return value.decode()


def host_command(argv, timeout=5):
    result = subprocess.run(argv, capture_output=True, text=True, timeout=timeout)
    check.require(len(result.stdout) + len(result.stderr) <= 1024 * 1024, "Host command output cap")
    return {"argv": argv, "exit": result.returncode, "stdout": result.stdout, "stderr": result.stderr}


def system_prefix():
    return [] if os.geteuid() == 0 else ["sudo", "-n"]


def unit_properties(unit):
    check.require(check.UNIT.fullmatch(unit), "Invalid owned unit name")
    return host_command(["systemctl", "show", unit, "--no-pager", *["--property=" + x for x in PROPERTIES]])


def group_snapshot(unit):
    cgroup = "/system.slice/" + unit
    root = Path("/sys/fs/cgroup") / cgroup.lstrip("/")
    value = {"files": [], "proc": [], "scanErrors": [], "directoryAbsent": not root.exists()}
    try:
        if root.exists():
            pending = [root]
            while pending:
                directory = pending.pop()
                check.require(directory.resolve() == directory and not directory.is_symlink(), "Aliased cgroup")
                check.require(len(value["files"]) < 128, "Cgroup directory bound")
                value["files"].append({"path": "/" + str((directory / "cgroup.procs").relative_to("/sys/fs/cgroup")),
                                       "data": read_small(directory / "cgroup.procs")})
                for path in directory.iterdir():
                    mode = path.lstat().st_mode
                    check.require(not stat.S_ISLNK(mode), "Symlink in cgroup tree")
                    if stat.S_ISDIR(mode):
                        pending.append(path)
        processes = [p for p in Path("/proc").iterdir() if p.name.isdigit()]
        check.require(len(processes) <= 8192, "Host process census bound")
        for directory in processes:
            try:
                membership = read_small(directory / "cgroup")
                if not any(line == "0::" + cgroup or line.startswith("0::" + cgroup + "/") for line in membership.splitlines()):
                    continue
                raw = read_small(directory / "stat")
                parsed = check.proc_stat(raw)
                # Census admission uses raw membership and PID/start-tick identity.
                # Auxiliary cwd/cmdline reads can be denied during service setup;
                # neither is an ownership predicate in verify_unit_records.
                value["proc"].append({"pid": parsed["pid"], "stat": raw, "cgroup": membership})
            except (FileNotFoundError, ProcessLookupError):
                continue
    except Exception as error:
        value["scanErrors"].append({"type": type(error).__name__, "message": str(error)})
    return value


def known_snapshot(known):
    rows = []
    for pid, start in sorted(known):
        try:
            raw = read_small(Path(f"/proc/{pid}/stat"))
        except (FileNotFoundError, ProcessLookupError):
            raw = None
        rows.append({"pid": pid, "startTicks": start, "stat": raw})
    return rows


def observe_unit(unit, known):
    result = {"at": now(), "systemctl": unit_properties(unit), "cgroup": group_snapshot(unit)}
    for row in result["cgroup"]["proc"]:
        item = check.proc_stat(row["stat"])
        known.add((item["pid"], item["startTicks"]))
    check.require(len(known) <= 16384, "Observed process identity bound")
    result["known"] = known_snapshot(known)
    return result


def ports_snapshot(ports=(3010, 3011)):
    """No foreign process is stopped; small sockets are closed immediately."""
    result = {"at": now(), "ports": {}, "errors": []}
    try:
        rows = []
        for name in ("tcp", "tcp6"):
            for line in read_small(Path("/proc/net") / name, 4 * 1024 * 1024).splitlines()[1:]:
                columns = line.split()
                port = int(columns[1].rsplit(":", 1)[1], 16)
                if port in ports:
                    rows.append({"family": name, "port": port, "state": columns[3]})
        for port in ports:
            row = {"socketRows": [x for x in rows if x["port"] == port],
                   "listenRows": [x for x in rows if x["port"] == port and x["state"] == "0A"]}
            for suffix, family, address in (("4", socket.AF_INET, "127.0.0.1"), ("6", socket.AF_INET6, "::1")):
                try:
                    with socket.socket(family, socket.SOCK_STREAM) as client:
                        client.settimeout(0.2)
                        code = client.connect_ex((address, port))
                        row["connect" + suffix] = "REFUSED" if code == 111 else "CONNECTED" if code == 0 else f"ERROR:{code}"
                    for reusable, key in ((False, "plain"), (True, "reuse")):
                        try:
                            with socket.socket(family, socket.SOCK_STREAM) as server:
                                if reusable:
                                    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                                server.bind((address, port))
                                if reusable:
                                    server.listen(1)
                                row[key + suffix] = "BOUND_AND_LISTENED" if reusable else "BOUND"
                        except OSError as error:
                            row[key + suffix] = "EADDRINUSE" if error.errno == 98 else f"ERROR:{error.errno}"
                except OSError as error:
                    check.require(suffix == "6" and error.errno in (97, 99), "Unexpected socket inspection error")
                    for key in ("connect", "plain", "reuse"):
                        row[key + suffix] = "UNSUPPORTED"
            result["ports"][str(port)] = row
    except Exception as error:
        result["errors"].append({"type": type(error).__name__, "message": str(error)})
    return result


def payload(path):
    """Same-UID service envelope. Its publication exit is not the child verdict."""
    path = path.absolute()
    request = check.load_json(path, path.parent)
    private_dir(path.parent)
    check.require(request["uid"] == os.getuid() and request["gid"] == os.getgid(), "Service changed user")
    receipt = {"argv": request["argv"], "cwd": request["cwd"], "outerSeconds": request["seconds"],
               "startedAt": now(), "envelopePid": os.getpid(),
               "envelopeStat": read_small(Path(f"/proc/{os.getpid()}/stat")),
               "envelopeCgroup": read_small(Path(f"/proc/{os.getpid()}/cgroup")),
               "timedOut": False, "exit": None, "error": None}
    try:
        env = dict(request["env"])
        for name in request.get("unset", []):
            env.pop(name, None)
        with os.fdopen(os.open(path.parent / "stdout", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as stdout, \
                os.fdopen(os.open(path.parent / "stderr", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as stderr:
            process = subprocess.Popen(request["argv"], cwd=request["cwd"], env=env, stdin=subprocess.DEVNULL,
                                       stdout=stdout, stderr=stderr, start_new_session=True)
            raw = read_small(Path(f"/proc/{process.pid}/stat"))
            identity = check.proc_stat(raw)
            receipt.update(pid=process.pid, startTicks=identity["startTicks"])
            write_new(path.parent / "command.launch.json", {"pid": process.pid, "stat": raw, "envelopePid": os.getpid(),
                      "argv": request["argv"], "cwd": request["cwd"], "newSession": True, "at": now(),
                      "cgroup": read_small(Path(f"/proc/{process.pid}/cgroup"))})
            try:
                receipt["exit"] = process.wait(timeout=request["seconds"])
            except subprocess.TimeoutExpired:
                receipt["timedOut"] = True
                receipt["error"] = "Command outer deadline reached; owned unit finalizer must clean remaining members"
    except Exception as error:
        receipt["error"] = type(error).__name__ + ": " + str(error)
    finally:
        receipt["finishedAt"] = now()
        for name in ("stdout", "stderr"):
            if (path.parent / name).is_file():
                receipt[name] = check.file_record(path.parent / name, Path(request["evidenceRoot"]))
        write_new(path.parent / "command.json", receipt)


class UnitOwner:
    def __init__(self, evidence, repository, nonce, env):
        self.evidence = evidence
        self.repository = repository
        self.nonce = nonce
        self.env = env
        self.python = str(Path(sys.executable).resolve())
        self.producer = str(Path(__file__).resolve())

    def run(self, name, argv, seconds, env=None, unset=(), residual_probe=False):
        check.require(re.fullmatch(r"[a-z0-9-]+", name), "Invalid phase name")
        directory = self.evidence / name
        private_dir(directory, fresh=True)
        unit = f"tadazz-school-ci-{self.nonce}-{name}.service"
        before = unit_properties(unit)
        check.require(check.properties(before["stdout"]).get("LoadState") == "not-found", "Unit collision")
        cgroup = group_snapshot(unit)
        check.require(cgroup["directoryAbsent"] and not check.raw_members(cgroup, "/system.slice/" + unit), "Cgroup collision")
        effective = {**self.env, **(env or {})}
        request = {"argv": list(argv), "cwd": str(self.repository), "seconds": seconds,
                   "uid": os.getuid(), "gid": os.getgid(), "env": effective, "unset": list(unset),
                   "evidenceRoot": str(self.evidence)}
        request_path = directory / "request.json"
        write_new(request_path, request)
        payload_argv = [self.python, self.producer, "_payload", str(request_path)]
        check.require(all(not re.search(r"[\s;{}]", value) for value in payload_argv), "Unsupported service path spelling")
        runtime = 5400 if name == "original" else seconds + 60
        intent = {"unit": unit, "cgroup": "/system.slice/" + unit, "before": before,
                  "payloadArgv": payload_argv, "cwd": str(self.repository), "uid": os.getuid(), "gid": os.getgid(),
                  "runtimeSeconds": runtime, "commandSeconds": seconds, "producerSha256": check.sha256(Path(self.producer)),
                  "requestSha256": check.sha256(request_path), "createdAt": now()}
        write_new(directory / "unit.intent.json", intent)
        args = system_prefix() + ["systemd-run", "--system", "--no-ask-password", "--no-block", "--remain-after-exit",
                "--unit=" + unit, "--property=Type=exec", "--property=User=" + str(os.getuid()),
                "--property=Group=" + str(os.getgid()), "--property=WorkingDirectory=" + str(self.repository),
                "--property=RuntimeMaxSec=" + str(runtime) + "s", "--property=TimeoutStartSec=10s",
                "--property=TimeoutStopSec=30s", "--property=KillMode=control-group", "--property=Restart=no",
                "--property=UMask=0077", "--property=StandardInput=null", "--property=StandardOutput=null",
                "--property=StandardError=null", *payload_argv]
        launch = host_command(args)
        write_new(directory / "unit.launch.json", launch)
        check.require(launch["exit"] == 0, "Transient service launch failed; do not retry")
        known = set()
        end = time.monotonic() + runtime + 5
        observation_errors = []
        try:
            while True:
                sample = observe_unit(unit, known)
                p = check.properties(sample["systemctl"]["stdout"])
                if p.get("InvocationID") and int(p.get("ExecMainPID", "0")) > 0:
                    append_new(directory / "unit.observations.jsonl", sample)
                if (directory / "command.json").exists() and p.get("MainPID") == "0":
                    break
                check.require(time.monotonic() < end, "Unit service backstop or observation deadline")
                check.require(p.get("Result") not in ("timeout", "signal", "core-dump", "resources", "exit-code"), "Service did not complete normally")
                time.sleep(0.2 if not known else 0.5)
            command = check.load_json(directory / "command.json", self.evidence)
            known.add((command["pid"], command["startTicks"]))
            envelope = check.proc_stat(command["envelopeStat"])
            known.add((envelope["pid"], envelope["startTicks"]))
            append_new(directory / "unit.observations.jsonl", observe_unit(unit, known))
            samples = check.read_lines(directory / "unit.observations.jsonl", self.evidence)
            if residual_probe:
                check.require(check.raw_members(samples[-1]["cgroup"], intent["cgroup"]), "Detached-child counterexample not observed")
                try:
                    check.verify_unit_records(intent, samples, command, [])
                except ValueError as error:
                    check.require(str(error) == "Owned descendants remain", "Counterexample failed for unrelated reason")
                    write_new(directory / "expected-rejection.json", {"error": str(error), "at": now()})
                else:
                    raise ValueError("Detached-child false acceptance")
                self.stop(directory, forced=True)
            else:
                check.verify_unit_records(intent, samples, command, [])
            return command
        except Exception as error:
            observation_errors.append({"type": type(error).__name__, "message": str(error), "at": now()})
            write_new(directory / "phase-error.json", {"errors": observation_errors})
            self.stop(directory, forced=True)
            raise

    def stop(self, directory, forced=False):
        intent = check.load_json(directory / "unit.intent.json", self.evidence)
        unit = intent["unit"]
        check.require(directory.resolve() == directory and directory.parent == self.evidence and
                      unit == f"tadazz-school-ci-{self.nonce}-{directory.name}.service" and
                      intent["cwd"] == str(self.repository) and intent["uid"] == os.getuid() and intent["gid"] == os.getgid(),
                      "Refusing foreign unit ownership")
        p = check.properties(unit_properties(unit)["stdout"])
        if p.get("LoadState") == "not-found":
            value = self.absent(unit)
            check.require(not check.raw_members(value["cgroup"], intent["cgroup"]), "Process remains after unit disappeared")
            self.known_absent(directory)
            return value
        prefix = "{ path=" + intent["payloadArgv"][0] + " ; argv[]=" + " ".join(intent["payloadArgv"]) + " ; ignore_errors=no ; "
        check.require(p.get("ExecStart", "").startswith(prefix) and p.get("Id") == unit and p.get("Transient") == "yes",
                      "Refusing to stop an unbound unit")
        samples_path = directory / "unit.observations.jsonl"
        if samples_path.exists():
            previous = check.properties(check.read_lines(samples_path, self.evidence)[-1]["systemctl"]["stdout"])
            check.require(p.get("InvocationID") == previous.get("InvocationID"), "Refusing changed unit invocation")
        membership = group_snapshot(unit)
        members = check.raw_members(membership, intent["cgroup"])
        if members and not forced:
            raise ValueError("Owned descendants remain at finalization")
        if forced or members:
            append_new(directory / "interventions.jsonl", {"kind": "outer-unit-stop", "at": now(), "before": p, "members": sorted(members)})
        stopped = host_command(system_prefix() + ["systemctl", "stop", unit], timeout=35)
        append_new(directory / "unit.cleanup.jsonl", stopped)
        host_command(system_prefix() + ["systemctl", "reset-failed", unit])
        end = time.monotonic() + 5
        while True:
            value = self.absent(unit)
            if check.properties(value["systemctl"]["stdout"]).get("LoadState") == "not-found" and not check.raw_members(value["cgroup"], intent["cgroup"]):
                self.known_absent(directory)
                append_new(directory / "unit.cleanup.jsonl", value)
                return value
            check.require(time.monotonic() < end, "Owned unit did not unload")
            time.sleep(0.1)

    @staticmethod
    def absent(unit):
        return {"unit": unit, "systemctl": unit_properties(unit), "cgroup": group_snapshot(unit), "at": now()}

    def known_absent(self, directory):
        path = directory / "unit.observations.jsonl"
        if not path.exists():
            return
        known = {(row["pid"], row["startTicks"]) for sample in check.read_lines(path, self.evidence) for row in sample["known"]}
        for row in known_snapshot(known):
            if row["stat"] is not None:
                check.require(check.proc_stat(row["stat"])["startTicks"] != row["startTicks"], "Known process/zombie still present")


def inventory(path):
    check.require(path.resolve() == path and path.is_dir() and not path.is_symlink(), "Config path alias")
    rows, total = [], 0
    for item in sorted(path.rglob("*")):
        mode = item.lstat().st_mode
        check.require(not stat.S_ISLNK(mode), "Config symlink refused")
        if stat.S_ISDIR(mode):
            continue
        check.require(stat.S_ISREG(mode), "Config special file refused")
        total += item.stat().st_size
        check.require(total <= MAX_CONFIG and len(rows) < 10000, "Config archive bound")
        rows.append(check.file_record(item, path))
    return rows


def archive_config(path, destination, evidence, remove=False):
    owner = path.lstat()
    check.require(owner.st_uid == os.getuid(), "Foreign config owner")
    before = inventory(path)
    with os.fdopen(os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as stream:
        with tarfile.open(fileobj=stream, mode="w:gz") as archive:
            for row in before:
                archive.add(path / row["path"], arcname=row["path"], recursive=False)
    check.require(before == inventory(path) and (path.stat().st_dev, path.stat().st_ino) == (owner.st_dev, owner.st_ino),
                  "Config changed during preservation")
    record = {"removedPath": str(path), "inventory": before,
              "archive": {"path": str(destination), "record": check.file_record(destination, evidence)}}
    if remove:
        shutil.rmtree(path)
    return record


def own_workspace_aliases(repository):
    return check.workspace_aliases(repository)


def toolchain(repository):
    result = {"python": {"path": str(Path(sys.executable).resolve()), "sha256": check.sha256(Path(sys.executable).resolve()),
                         "version": sys.version, "optimize": sys.flags.optimize}, "commands": {}}
    check.require(sys.flags.optimize == 0, "Python optimized mode would weaken original assertion verifier")
    for name in ("node", "pnpm"):
        binary = shutil.which(name)
        check.require(binary is not None, "Required installed tool absent")
        path = Path(binary).resolve(strict=True)
        raw = host_command([str(path), "--version"])
        check.require(raw["exit"] == 0, "Tool version query failed")
        result["commands"][name] = {"path": str(path), "sha256": check.sha256(path), "version": raw["stdout"].strip()}
    check.require(re.fullmatch(r"v26\.\d+\.\d+", result["commands"]["node"]["version"]), "Original CI Node26 required")
    packages = {"playwright": repository / "packages/e2e/node_modules/@playwright/test/package.json",
                "tsx": repository / "packages/socket/node_modules/tsx/package.json",
                "vite": repository / "packages/web/node_modules/vite/package.json"}
    result["packages"] = {}
    for name, manifest in packages.items():
        path = manifest.resolve(strict=True)
        result["packages"][name] = {"path": str(path), "sha256": check.sha256(path),
                                     "version": json.loads(path.read_bytes())["version"]}
    result["aliases"] = own_workspace_aliases(repository)
    return result


def original_argv(repository):
    ledger_path = repository / check.ROUTING
    check.require(check.sha256(ledger_path) == check.ROUTING_SHA, "Original routing ledger changed")
    ledger = check.load_json(ledger_path, repository)
    return check.original_argv(ledger)


def owner(output, repository, candidate):
    private_dir(output)
    value = check.load_json(output / "owner.json", output)
    check.require(value["candidate"] == candidate and value["repository"] == str(repository) and value["uid"] == os.getuid() and
                  re.fullmatch(r"[0-9a-f]{32}", value["nonce"]), "Wrong continuation owner")
    env = check.load_json(output / "environment.json", output)
    return value, UnitOwner(output, repository, value["nonce"], env)


def prepare(repository, candidate, output):
    output.parent.mkdir(parents=True, exist_ok=True)
    private_dir(output, fresh=True)
    value = {"schema": check.SCHEMA, "nonce": uuid.uuid4().hex, "uid": os.getuid(), "gid": os.getgid(),
             "repository": str(repository), "candidate": candidate, "startedAt": now()}
    write_new(output / "owner.json", value)
    check.require(os.environ.get("CI") == "true" and os.environ.get("GITHUB_ACTIONS") == "true", "Hosted CI environment required")
    check.require(os.environ.get("TADAZZ_REMOTE_QA") == "1" and os.environ.get("GAME_SPEED", "1") == "1", "Original native environment changed")
    check.require(not (repository / "packages/e2e/.config").exists() and not (repository / "packages/e2e/.config").is_symlink(), "Unowned original config")
    check.require(not (repository / "packages/web/dist").exists() and not (repository / "packages/web/dist").is_symlink(), "Pre-existing native build")
    for name in ("TADAZZ_ORDINARY_AUTH_FIXTURE", "TADAZZ_P0_AUTH_FIXTURE"):
        check.require(os.environ.get(name) != "1", "Incompatible authentication fixture")
    environment = {key: os.environ[key] for key in ENVIRONMENT if key in os.environ}
    environment["PYTHONDONTWRITEBYTECODE"] = "1"
    write_new(output / "environment.json", environment)
    sources = check.committed_sources(repository, candidate)
    check.qualified_school_sources(sources)
    tools = toolchain(repository)
    check.verify_toolchain(repository, tools)
    units = UnitOwner(output, repository, value["nonce"], environment)
    # A real setsid child establishes host cgroup support; no application or port.
    positive = units.run("ownership-positive", [units.python, "-c", check.OWNERSHIP_POSITIVE], 10)
    check.require(positive["exit"] == 0, "Ownership positive control failed")
    units.stop(output / "ownership-positive")
    units.run("ownership-negative", [units.python, "-c", check.OWNERSHIP_NEGATIVE], 10, residual_probe=True)
    ports = ports_snapshot()
    write_new(output / "initial-ports.json", ports)
    check.verify_ports(ports)
    write_new(output / "prepared.json", {**value, "sources": sources, "toolchain": tools,
              "originalArgv": original_argv(repository), "distInitiallyAbsent": True,
              "verifierArgv": [str(Path(sys.executable).resolve()), "-m", "unittest", "discover", "-s", "scripts/qa",
                               "-p", "test_quality_school_native_ci.py", "-v"]})


def capture_build(repository, candidate, output, dist, outcome):
    owner(output, repository, candidate)
    before = check.load_json(output / "prepared.json", output)
    sources = check.committed_sources(repository, candidate)
    check.require(outcome == "success" and sources == before["sources"], "Original build step failed or source changed")
    check.require(toolchain(repository) == before["toolchain"], "Build toolchain changed")
    write_new(output / "build.json", {"candidate": candidate, "buildStepOutcome": outcome, "at": now(),
              "sourceBefore": before["sources"], "sourceAfter": sources, "inventory": check.build_inventory(dist),
              "commandEvidence": "unchanged committed workflow recipe plus actual Actions build-step outcome",
              "argv": list(check.BUILD_ARGV),
              "siteEnabled": "false", "cwd": str(repository)})


def unchanged(repository, candidate, output, dist):
    before = check.load_json(output / "prepared.json", output)
    build = check.load_json(output / "build.json", output)
    check.require(check.committed_sources(repository, candidate) == before["sources"], "Source bytes changed")
    check.require(toolchain(repository) == before["toolchain"], "Toolchain changed")
    check.require(check.build_inventory(dist) == build["inventory"], "Build output changed")
    return before


def run_original(repository, candidate, output, dist, argv):
    _, units = owner(output, repository, candidate)
    before = unchanged(repository, candidate, output, dist)
    check.require(list(argv) == before["originalArgv"], "Original six argv changed")
    selectors = (repository / "work/ci-e2e/tadazz-show/selectors.txt").read_text().splitlines()
    check.require(selectors == argv[3:-1], "Original selector file changed")
    config = repository / "packages/e2e/.config"
    preserved = archive_config(config, output / "original-discovery-config.tar.gz", output)
    write_new(output / "original-discovery-config.json", preserved)
    result = units.run("original", argv, 5400)
    # The original config/server policy owns its normal teardown, including its
    # Playwright defaults. This wrapper does not reinterpret application exit.
    unchanged(repository, candidate, output, dist)
    config_stat = config.lstat()
    check.require(config.resolve() == config and stat.S_ISDIR(config_stat.st_mode) and config_stat.st_uid == os.getuid(),
                  "Original runtime config ownership missing")
    write_new(output / "original-config-owner.json", {"path": str(config), "uid": config_stat.st_uid,
              "device": config_stat.st_dev, "inode": config_stat.st_ino, "recordedAfterActualOriginalCommand": True})
    write_new(output / "original-report.json", check.file_record(repository / check.ORIGINAL_REPORT, repository))
    ports = ports_snapshot()
    write_new(output / "boundary-ports.json", ports)
    check.verify_ports(ports)
    return result["exit"]


def continue_school(repository, candidate, output, dist):
    _, units = owner(output, repository, candidate)
    prepared = unchanged(repository, candidate, output, dist)
    original = check.verify_command(output / "original", output, prepared["originalArgv"], repository, 5400, (0, 1))
    check.original_eligibility(check.load_json(repository / check.ORIGINAL_REPORT, repository),
                               check.load_json(repository / check.ROUTING, repository), original["exit"])
    boundary = observe_unit(check.load_json(output / "original/unit.intent.json", output)["unit"], set())
    check.require(not check.raw_members(boundary["cgroup"], "/system.slice/" + check.load_json(output / "original/unit.intent.json", output)["unit"]),
                  "Original children reappeared")
    check.verify_ports(ports_snapshot())
    check.verify_ports(check.load_json(output / "boundary-ports.json", output))
    for name, argv, seconds in (("verifier-controls", prepared["verifierArgv"], 60), ("pure-controls", check.PURE_ARGV, 20)):
        result = units.run(name, argv, seconds)
        check.require(result["exit"] == 0, "Required source controls failed")
    check.verify_tap((output / "pure-controls/stdout").read_text())
    for name in ("discovery", "run"):
        private_dir(output / name, fresh=True)
    unset = ("PLAYWRIGHT_JSON_OUTPUT_FILE", "TEST_WORKER_INDEX", "TADAZZ_SCHOOL_NATIVE_NONCE")
    for phase, root, argv, seconds in (
        ("discovery-command", output / "discovery", ["pnpm", "test:e2e", "--config=playwright.school-native.config.ts", "--list"], 90),
        ("school-command", output / "run", ["pnpm", "test:e2e", "--config=playwright.school-native.config.ts"], 1200),
    ):
        result = units.run(phase, argv, seconds, env={"TADAZZ_SCHOOL_NATIVE_RUN_ROOT": str(root),
                                                     "TADAZZ_SCHOOL_NATIVE_DIST": str(dist)}, unset=unset)
        check.require_command_exit(result["exit"] == 0, phase, result["exit"])
        unchanged(repository, candidate, output, dist)
    check.require(check.file_record(repository / check.ORIGINAL_REPORT, repository) == check.load_json(output / "original-report.json", output),
                  "School changed original six-case report")


def finalize(repository, candidate, output, dist):
    _, units = owner(output, repository, candidate)
    result = {"candidate": candidate, "at": now(), "units": [], "configs": [], "errors": []}
    try:
        for path in sorted(output.glob("*/unit.intent.json")):
            directory = path.parent
            try:
                result["units"].append(units.stop(directory))
            except Exception as error:
                result["errors"].append({"phase": directory.name, "error": str(error)})
                try:
                    result["units"].append(units.stop(directory, forced=True))
                except Exception as cleanup_error:
                    result["errors"].append({"phase": directory.name, "cleanupError": str(cleanup_error)})
        result["ports"] = ports_snapshot()
        check.verify_ports(result["ports"])
        check.require(not result["errors"], "Incomplete unit cleanup prevents config removal")
        for path, name in ((repository / "packages/e2e/.config", "original-runtime"),
                           (output / "discovery/config", "school-discovery"), (output / "run/config", "school-runtime")):
            if path.exists():
                if name == "original-runtime":
                    recorded = check.load_json(output / "original-config-owner.json", output)
                    current = path.lstat()
                    check.require(recorded["path"] == str(path) and recorded["uid"] == current.st_uid == os.getuid() and
                                  recorded["device"] == current.st_dev and recorded["inode"] == current.st_ino,
                                  "Unowned original config cannot be removed")
                else:
                    run_owner = check.load_json(path.parent / "school-native-owner.json", output)
                    private_dir(path.parent)
                    private_dir(path)
                    check.require(run_owner["root"] == str(path.parent) and run_owner["kind"] == "school-native-game-socket-v1" and
                                  re.fullmatch(r"[0-9a-f-]{36}", run_owner["nonce"]), "Unowned School config cannot be removed")
                result["configs"].append(archive_config(path, output / (name + "-config.tar.gz"), output, remove=True))
        result["buildInventory"] = check.build_inventory(dist)
        result["sources"] = check.committed_sources(repository, candidate)
    except Exception as error:
        result["errors"].append({"error": str(error), "type": type(error).__name__})
    finally:
        write_new(output / "final.json", result)
    check.require(result["errors"] == [], "Finalization incomplete; original evidence retained")


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "_payload":
        payload(Path(sys.argv[2]))
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("prepare", "capture-build", "run-original", "continue", "finalize"))
    parser.add_argument("--repo-root", type=Path, required=True)
    parser.add_argument("--candidate", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--dist", type=Path, default=Path("packages/web/dist"))
    parser.add_argument("--build-step-outcome")
    args, rest = parser.parse_known_args()
    repository = args.repo_root.resolve(strict=True)
    output, dist = args.output.absolute(), args.dist.absolute()
    check.require(output == repository / check.OUTPUT and dist == repository / "packages/web/dist", "CI path contract changed")
    check.require(check.REVISION.fullmatch(args.candidate), "Invalid candidate")
    os.umask(0o077)
    code = 0
    try:
        if args.command == "prepare":
            prepare(repository, args.candidate, output)
        elif args.command == "capture-build":
            capture_build(repository, args.candidate, output, dist, args.build_step_outcome)
        elif args.command == "run-original":
            check.require(rest and rest[0] == "--", "Original argv separator missing")
            code = run_original(repository, args.candidate, output, dist, rest[1:])
        elif args.command == "continue":
            continue_school(repository, args.candidate, output, dist)
        else:
            finalize(repository, args.candidate, output, dist)
    except Exception as error:
        code = 1
        record = {"phase": args.command, "status": "BLOCKED" if args.command == "continue" else "INCOMPLETE",
                  "at": now(), "errorType": type(error).__name__, "error": str(error), "candidate": args.candidate}
        record.update(check.command_failure_outcome(error))
        if output.is_dir() and not output.is_symlink() and (output / "owner.json").is_file():
            path = output / (args.command + "-error-" + uuid.uuid4().hex + ".json")
            write_new(path, record)
        print(json.dumps(record))
    raise SystemExit(code)


if __name__ == "__main__":
    main()
