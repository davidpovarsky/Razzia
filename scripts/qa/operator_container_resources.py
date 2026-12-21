"""Read-only host cgroup-v2 diagnostics for the original operator container.

This records observations, never test acceptance or capacity. No subprocess runs
inside the container. All counter files are opened read-only; peak counters are
never reset. Interface: https://docs.kernel.org/admin-guide/cgroup-v2.html
"""
from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime, timezone
import errno
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import threading
import time

INTERVAL_SECONDS = 1
SHUTDOWN_TIMEOUT_SECONDS = 2
READ_LIMIT = 16 * 1024
CENSUS_MEMBER_LIMIT = 512
CENSUS_DIRECTORY_LIMIT = 256
CENSUS_EXECUTABLE_LIMIT = 64
CENSUS_SOFT_BUDGET_NS = 100_000_000
CENSUS_OUTPUT_LIMIT = 16 * 1024 * 1024
CENSUS_SUMMARY_RESERVE = 64 * 1024
CENSUS_NODE_EXECUTABLE = "/usr/local/bin/node"
COUNTERS = {
    "pids.current": "number", "pids.peak": "number", "pids.max": "limit",
    "pids.events": "keys", "memory.current": "number", "memory.peak": "number",
    "memory.max": "limit", "memory.events": "keys", "cpu.stat": "keys",
    "cpu.max": "cpu-limit",
}


def utc():
    return datetime.now(timezone.utc).isoformat()


class EvidenceProblem(RuntimeError):
    def __init__(self, code, status="REJECTED"):
        super().__init__(code)
        self.code = code
        self.status = status


def failure(error):
    if isinstance(error, EvidenceProblem):
        return {"status": error.status, "code": error.code}
    if isinstance(error, FileNotFoundError):
        return {"status": "MISSING", "code": "HOST_FILE_MISSING", "errno": error.errno}
    if isinstance(error, OSError):
        status = "REJECTED" if error.errno in (errno.ELOOP, errno.ENOTDIR) else "ERROR"
        return {"status": status, "code": type(error).__name__, "errno": error.errno}
    return {"status": "ERROR", "code": type(error).__name__}


@contextmanager
def directory(path):
    """Walk from / with no-follow directory FDs, including every root component."""
    path = Path(path)
    if not path.is_absolute() or ".." in path.parts:
        raise EvidenceProblem("ABSOLUTE_NON_TRAVERSING_ROOT_REQUIRED")
    if not all(hasattr(os, name) for name in ("O_NOFOLLOW", "O_DIRECTORY", "O_CLOEXEC")):
        raise EvidenceProblem("NO_FOLLOW_DIRECTORY_FDS_UNSUPPORTED", "UNSUPPORTED")
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
    fd = os.open("/", flags)
    try:
        for part in path.parts[1:]:
            next_fd = os.open(part, flags, dir_fd=fd)
            os.close(fd)
            fd = next_fd
        yield fd
    finally:
        os.close(fd)


def read_file(directory_fd, name):
    if "/" in name or name in ("", ".", ".."):
        raise EvidenceProblem("FIXED_FILENAME_REQUIRED")
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC,
                 dir_fd=directory_fd)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise EvidenceProblem("REGULAR_HOST_FILE_REQUIRED")
        chunks = []
        remaining = READ_LIMIT + 1
        while remaining:
            chunk = os.read(fd, remaining)
            if not chunk:
                break
            chunks.append(chunk)
            remaining -= len(chunk)
        data = b"".join(chunks)
        if len(data) > READ_LIMIT:
            raise EvidenceProblem("HOST_FILE_TOO_LARGE")
        return data.decode("ascii")
    finally:
        os.close(fd)


def membership(text, container_id):
    rows = [line[3:] for line in text.splitlines() if line.startswith("0::")]
    if not rows:
        raise EvidenceProblem("CGROUP_V2_MEMBERSHIP_UNAVAILABLE", "UNSUPPORTED")
    if len(rows) != 1:
        raise EvidenceProblem("AMBIGUOUS_CGROUP_V2_MEMBERSHIP")
    path = rows[0]
    if path.endswith(" (deleted)"):
        raise EvidenceProblem("CGROUP_ALREADY_DELETED", "MISSING")
    if (not path.startswith("/") or "\\" in path
            or any(ord(character) < 32 or ord(character) > 126 for character in path)):
        raise EvidenceProblem("UNSAFE_CGROUP_MEMBERSHIP")
    parts = path[1:].split("/")
    if any(part in ("", ".", "..") for part in parts):
        raise EvidenceProblem("UNSAFE_CGROUP_COMPONENT")
    if parts[-1] not in (container_id, f"docker-{container_id}.scope"):
        raise EvidenceProblem("CGROUP_DOES_NOT_MATCH_EXACT_CONTAINER")
    return tuple(parts)


def number(text):
    if re.fullmatch(r"[0-9]+", text) is None:
        raise EvidenceProblem("INVALID_COUNTER_NUMBER", "ERROR")
    return int(text)


def counter_value(kind, raw):
    text = raw.strip()
    if kind in ("number", "limit"):
        return "max" if kind == "limit" and text == "max" else number(text)
    if kind == "cpu-limit":
        words = text.split()
        if len(words) != 2:
            raise EvidenceProblem("INVALID_CPU_LIMIT", "ERROR")
        quota = "max" if words[0] == "max" else number(words[0])
        period = number(words[1])
        if period == 0:
            raise EvidenceProblem("INVALID_CPU_PERIOD", "ERROR")
        return {"quota": quota, "period": period}
    values = {}
    for line in text.splitlines():
        words = line.split()
        if (len(words) != 2 or re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_.-]*", words[0]) is None
                or words[0] in values):
            raise EvidenceProblem("INVALID_KEYED_COUNTER", "ERROR")
        values[words[0]] = number(words[1])
    if not values:
        raise EvidenceProblem("EMPTY_KEYED_COUNTER", "ERROR")
    return values


def process_number(text):
    if re.fullmatch(r"[0-9]{1,20}", text) is None or int(text) >= 2**64:
        raise EvidenceProblem("INVALID_PROCESS_NUMBER", "ERROR")
    return int(text)


def process_stat(raw, pid):
    # comm can contain spaces and parentheses. Never retain or classify by it.
    end = raw.rfind(") ")
    if not raw.startswith(f"{pid} (") or end < len(str(pid)) + 2:
        raise EvidenceProblem("INVALID_PROCESS_STAT", "ERROR")
    fields = raw[end + 2:].split()
    if len(fields) < 22 or re.fullmatch(r"[A-Za-z]", fields[0]) is None:
        raise EvidenceProblem("INVALID_PROCESS_STAT", "ERROR")
    values = {name: process_number(fields[index]) for name, index in (
        ("parentPid", 1), ("userTicks", 11), ("systemTicks", 12),
        ("threads", 17), ("startTicks", 19),
    )}
    if values["parentPid"] >= 2**31 or values["threads"] == 0:
        raise EvidenceProblem("INVALID_PROCESS_STAT", "ERROR")
    if fields[0] in ("Z", "X", "x"):
        raise EvidenceProblem("PROCESS_EXITING", "MISSING")
    return {"pid": pid, **values}


def process_status(raw, pid):
    selected = {}
    for line in raw.splitlines():
        key, separator, text = line.partition(":")
        if key not in ("Pid", "Tgid", "PPid", "Threads", "VmRSS"):
            continue
        if not separator or key in selected:
            raise EvidenceProblem("DUPLICATE_PROCESS_FIELD", "ERROR")
        words = text.split()
        if len(words) != (2 if key == "VmRSS" else 1) or (key == "VmRSS" and words[1] != "kB"):
            raise EvidenceProblem("INVALID_PROCESS_FIELD", "ERROR")
        selected[key] = process_number(words[0])
    if (not all(key in selected for key in ("Pid", "Tgid", "PPid", "Threads"))
            or selected["Pid"] != pid or selected["Tgid"] != pid
            or selected["PPid"] >= 2**31 or selected["Threads"] == 0):
        raise EvidenceProblem("PROCESS_STATUS_IDENTITY_MISMATCH", "ERROR")
    return selected


def process_members(raw):
    values = [process_number(line) for line in raw.splitlines()]
    if len(values) > CENSUS_MEMBER_LIMIT:
        raise EvidenceProblem("PROCESS_MEMBER_LIMIT", "INCOMPLETE")
    if any(not 0 < value < 2**31 for value in values):
        raise EvidenceProblem("INVALID_MEMBER_PID", "ERROR")
    if len(values) != len(set(values)):
        raise EvidenceProblem("DUPLICATE_MEMBER_PID", "INCOMPLETE")
    return sorted(values)


def census_totals(rows):
    """Recomputable sums of admitted observations, never an atomic charge total."""
    groups = {}
    for row in rows:
        group = groups.setdefault(row["category"], {
            "processes": 0, "threads": 0, "userTicks": 0, "systemTicks": 0,
            "rssApproxBytes": 0, "rssUnknownProcesses": 0,
        })
        group["processes"] += 1
        group["threads"] += row["threads"]
        group["userTicks"] += row["userTicks"]
        group["systemTicks"] += row["systemTicks"]
        if row["rssApproxBytes"] is None:
            group["rssUnknownProcesses"] += 1
        else:
            group["rssApproxBytes"] += row["rssApproxBytes"]
    return groups



# The init binary is a measured host dependency, not part of the image digest.
# These fixed FHS candidates provide bounded pre-admission, not proof of the
# installed daemon's PATH resolution. Actual /proc executable identity must match
# before observation. There is no fallback to the ordinary runner's PATH.
INIT_FHS_LOCATIONS = (
    "/usr/local/libexec/docker/docker-init",
    "/usr/libexec/docker/docker-init",
    "/usr/local/lib/docker/docker-init",
    "/usr/lib/docker/docker-init",
    "/usr/local/libexec/docker-init",
    "/usr/libexec/docker-init",
)
INIT_BINARY_LIMIT = 4 * 1024 * 1024
INIT_QUERY_TIMEOUT_SECONDS = 10


def _init_identity(info):
    return {
        "device": info.st_dev, "inode": info.st_ino, "bytes": info.st_size,
        "uid": info.st_uid, "gid": info.st_gid, "mode": stat.S_IMODE(info.st_mode),
        "nlink": info.st_nlink, "mtimeNs": info.st_mtime_ns, "ctimeNs": info.st_ctime_ns,
    }


def _init_root_directory(info):
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
        raise EvidenceProblem("INIT_ROOT_OWNED_NONWRITABLE_DIRECTORY_REQUIRED")


def _init_root_binary(info):
    if (not stat.S_ISREG(info.st_mode) or info.st_uid != 0
            or info.st_mode & (0o022 | 0o6000) or not info.st_mode & 0o111
            or info.st_nlink != 1 or not 0 < info.st_size <= INIT_BINARY_LIMIT):
        raise EvidenceProblem("INIT_ROOT_OWNED_NONWRITABLE_EXECUTABLE_REQUIRED")


def _init_absolute_path(value):
    return (type(value) is str and 1 < len(value) <= 1024 and value.startswith("/")
            and len(value.split("/")) <= 33
            and all(part not in ("", ".", "..") for part in value.split("/")[1:])
            and all(32 <= ord(char) <= 126 and char != "\\" for char in value))


def _init_candidate(path):
    """No-follow read of the exact daemon-configured path or one fixed FHS candidate."""
    if not _init_absolute_path(path):
        raise EvidenceProblem("INIT_HOST_LOCATION_UNADMITTED")
    parts = Path(path).parts
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
    fd = None
    binary_fd = None
    ancestors = []
    try:
        fd = os.open("/", flags)
        info = os.fstat(fd)
        _init_root_directory(info)
        ancestors.append({"path": "/", "identity": _init_identity(info)})
        current = Path("/")
        for part in parts[1:-1]:
            current /= part
            try:
                next_fd = os.open(part, flags, dir_fd=fd)
            except FileNotFoundError:
                return {"path": path, "status": "ABSENT", "firstAbsent": str(current),
                        "ancestors": ancestors}
            os.close(fd)
            fd = next_fd
            info = os.fstat(fd)
            _init_root_directory(info)
            ancestors.append({"path": str(current), "identity": _init_identity(info)})
        try:
            binary_fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW |
                                os.O_NONBLOCK | os.O_CLOEXEC, dir_fd=fd)
        except FileNotFoundError:
            return {"path": path, "status": "ABSENT", "firstAbsent": path,
                    "ancestors": ancestors}
        before = os.fstat(binary_fd)
        _init_root_binary(before)
        identity = _init_identity(before)
        digest = hashlib.sha256()
        total = 0
        while total <= INIT_BINARY_LIMIT:
            chunk = os.read(binary_fd, min(65536, INIT_BINARY_LIMIT + 1 - total))
            if not chunk:
                break
            total += len(chunk)
            digest.update(chunk)
        if total != before.st_size or total > INIT_BINARY_LIMIT:
            raise EvidenceProblem("INIT_BINARY_SIZE_CHANGED")
        if (_init_identity(os.fstat(binary_fd)) != identity
                or _init_identity(os.stat(parts[-1], dir_fd=fd, follow_symlinks=False)) != identity):
            raise EvidenceProblem("INIT_BINARY_CHANGED_DURING_HASH")
        return {"path": path, "status": "PRESENT", "ancestors": ancestors,
                "file": {"path": path, "sha256": digest.hexdigest(),
                         "bytes": total, "identity": identity}}
    except OSError:
        # Do not expose an exception containing a host path or use another route.
        raise EvidenceProblem("INIT_HOST_METADATA_UNAVAILABLE") from None
    finally:
        if binary_fd is not None:
            os.close(binary_fd)
        if fd is not None:
            os.close(fd)


def _init_declared_binary():
    # The format bounds stdout at the producer; stderr is not copied publicly.
    try:
        result = subprocess.run(
            ["docker", "info", "--format", '{{printf "%.1025s" .InitBinary}}'],
            capture_output=False, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            timeout=INIT_QUERY_TIMEOUT_SECONDS, check=False,
        )
    except (OSError, subprocess.SubprocessError):
        raise EvidenceProblem("INIT_DAEMON_METADATA_UNAVAILABLE") from None
    if result.returncode != 0 or type(result.stdout) is not bytes or len(result.stdout) > 4102:
        raise EvidenceProblem("INIT_DAEMON_METADATA_UNAVAILABLE")
    raw = result.stdout[:-1] if result.stdout.endswith(b"\n") else result.stdout
    try:
        value = raw.decode("ascii")
    except UnicodeDecodeError:
        raise EvidenceProblem("INIT_DAEMON_SELECTION_UNADMITTED") from None
    if not 0 < len(value) <= 1024:
        raise EvidenceProblem("INIT_DAEMON_SELECTION_UNADMITTED")
    if value != "docker-init" and not _init_absolute_path(value):
        raise EvidenceProblem("INIT_DAEMON_SELECTION_UNADMITTED")
    return value


def _init_discover(configured):
    if configured == "docker-init":
        candidates = INIT_FHS_LOCATIONS
    elif _init_absolute_path(configured):
        candidates = (configured,)
    else:
        raise EvidenceProblem("INIT_DAEMON_SELECTION_UNADMITTED")
    bindings = []
    present = []
    for path in candidates:
        binding = _init_candidate(path)
        bindings.append(binding)
        if binding["status"] == "PRESENT":
            present.append(binding["file"])
    if not present:
        raise EvidenceProblem("INIT_DAEMON_PATH_UNRESOLVED_NO_FALLBACK")
    if len(present) != 1:
        raise EvidenceProblem("INIT_FHS_CANDIDATES_AMBIGUOUS")
    selected = present[0]
    return {"schema": "measured-docker-init-host-v1", "configured": configured,
            "selectionBasis": ("UNIQUE_FHS_PREADMISSION" if configured == "docker-init"
                               else "EXPLICIT_CANONICAL_DAEMON_PATH"),
            "selected": selected, "bindings": bindings}


def verify_docker_init(admission):
    if type(admission) is not dict or admission.get("schema") != "measured-docker-init-host-v1":
        raise EvidenceProblem("INIT_HOST_ADMISSION_REQUIRED")
    configured = _init_declared_binary()
    if configured != admission.get("configured") or _init_discover(configured) != admission:
        raise EvidenceProblem("INIT_HOST_BINDING_CHANGED")
    return {"unchanged": True, "bindings": len(admission["bindings"])}


def admit_docker_init():
    configured = _init_declared_binary()
    admission = _init_discover(configured)
    verify_docker_init(admission)
    return admission


def _init_process_pin(pid, container_id, proc_root, expected_parts=None, *, observer=None):
    """Read only fixed proc identity files; never argv, environment or executable bytes."""
    if type(pid) is not int or not 0 < pid < 2**31:
        raise EvidenceProblem("INIT_PROCESS_PID_INVALID")
    read = observer._read if observer is not None else read_file
    def metadata_step():
        if observer is not None:
            observer._step()
            observer.overhead["executableMetadataAttempts"] += 1
    if observer is not None:
        observer._step()
    with directory(Path(proc_root) / str(pid)) as fd:
        first = process_stat(read(fd, "stat"), pid)
        parts = membership(read(fd, "cgroup"), container_id)
        metadata_step()
        path = os.readlink("exe", dir_fd=fd)
        if (not path.startswith("/") or len(path) > 4096 or path.endswith(" (deleted)")
                or any(part in ("", ".", "..") for part in path.split("/")[1:])
                or any(ord(char) < 32 or ord(char) > 126 for char in path)):
            raise EvidenceProblem("INIT_PROCESS_EXECUTABLE_UNAVAILABLE")
        metadata_step()
        executable = os.stat("exe", dir_fd=fd, follow_symlinks=True)
        if not stat.S_ISREG(executable.st_mode):
            raise EvidenceProblem("INIT_PROCESS_EXECUTABLE_NOT_REGULAR")
        identity = _init_identity(executable)
        metadata_step()
        same_path = os.readlink("exe", dir_fd=fd)
        metadata_step()
        same_identity = _init_identity(os.stat("exe", dir_fd=fd, follow_symlinks=True))
        if same_path != path or same_identity != identity:
            raise EvidenceProblem("INIT_PROCESS_EXECUTABLE_CHANGED")
        if membership(read(fd, "cgroup"), container_id) != parts:
            raise EvidenceProblem("INIT_PROCESS_CGROUP_CHANGED")
        last = process_stat(read(fd, "stat"), pid)
        if (first["startTicks"], first["parentPid"]) != (last["startTicks"], last["parentPid"]):
            raise EvidenceProblem("INIT_PROCESS_IDENTITY_CHANGED")
    if expected_parts is not None and tuple(parts) != tuple(expected_parts):
        raise EvidenceProblem("INIT_PROCESS_OUTSIDE_EXACT_CGROUP")
    return {"pid": pid, "startTicks": last["startTicks"], "parentPid": last["parentPid"],
            "cgroupParts": list(parts), "executablePath": path, "executableIdentity": identity}


def _init_children(proc_root, pid):
    with directory(Path(proc_root) / str(pid) / "task" / str(pid)) as fd:
        return process_members("\n".join(read_file(fd, "children").split()))


def _bind_container_init(container_id, observed, admission, *, proc_root=Path("/proc"),
                        cgroup_root=Path("/sys/fs/cgroup")):
    """Bind the actual reaper and the one direct Node child; no role by name alone."""
    verify_docker_init(admission)
    host = observed.get("HostConfig", {})
    config = observed.get("Config", {})
    if (type(host) is not dict or host.get("Init") is not True
            or host.get("PidMode") not in ("", "private")
            or type(config) is not dict or config.get("Entrypoint") != ["node"]):
        raise EvidenceProblem("EXPLICIT_PRIVATE_DOCKER_INIT_REQUIRED")
    reader = CgroupReader(container_id, observed, proc_root, cgroup_root)
    if not reader.census.image_bound:
        raise EvidenceProblem("INIT_IMMUTABLE_NODE_IMAGE_REQUIRED")
    initial = _init_process_pin(reader.pid, container_id, proc_root)
    if initial["executableIdentity"] != admission["selected"]["identity"]:
        raise EvidenceProblem("INIT_RUNNING_EXECUTABLE_NOT_ADMITTED_FILE")
    parts = tuple(initial["cgroupParts"])
    census = reader.census
    census.started = time.monotonic_ns()
    census.overhead = {"fixedFileReadAttempts": 0, "decodedBytesLowerBound": 0,
                       "executableMetadataAttempts": 0, "directoryEntriesInspected": 0}
    with directory(Path(cgroup_root).joinpath(*parts)) as group_fd:
        info = os.fstat(group_fd)
        group_identity = {"device": info.st_dev, "inode": info.st_ino}
        census._topology(group_fd)
        members = process_members(read_file(group_fd, "cgroup.procs"))
        children = _init_children(proc_root, reader.pid)
        if reader.pid not in members or not set(children) <= set(members):
            raise EvidenceProblem("INIT_CHILD_MEMBERSHIP_UNRESOLVED")
        nodes = []
        for pid in children:
            census._step()
            child = _init_process_pin(pid, container_id, proc_root, parts)
            if child["parentPid"] != reader.pid or child["startTicks"] < initial["startTicks"]:
                raise EvidenceProblem("INIT_CHILD_PARENT_IDENTITY_UNRESOLVED")
            if child["executablePath"] == CENSUS_NODE_EXECUTABLE:
                nodes.append(child)
        if len(nodes) != 1:
            raise EvidenceProblem("INIT_UNIQUE_DIRECT_NODE_CHILD_REQUIRED")
        node = nodes[0]
        if (_init_children(proc_root, reader.pid) != children
                or _init_process_pin(reader.pid, container_id, proc_root, parts) != initial
                or _init_process_pin(node["pid"], container_id, proc_root, parts) != node):
            raise EvidenceProblem("INIT_ANCHOR_CHANGED_DURING_BINDING")
        after = process_members(read_file(group_fd, "cgroup.procs"))
        if reader.pid not in after or node["pid"] not in after:
            raise EvidenceProblem("INIT_ANCHOR_DEPARTED_DURING_BINDING")
        census._topology(group_fd)
        end = os.fstat(group_fd)
        if (end.st_dev, end.st_ino) != (info.st_dev, info.st_ino):
            raise EvidenceProblem("INIT_CGROUP_IDENTITY_CHANGED")
    verify_docker_init(admission)
    return {"schema": "exact-container-init-and-node-v1", "containerId": container_id,
            "image": observed["Image"], "init": initial, "node": node,
            "cgroup": {"parts": list(parts), "identity": group_identity},
            "hostAdmission": deepcopy(admission)}


def bind_container_init(container_id, observed, admission, *, proc_root=Path("/proc"),
                        cgroup_root=Path("/sys/fs/cgroup")):
    try:
        return _bind_container_init(container_id, observed, admission,
                                    proc_root=proc_root, cgroup_root=cgroup_root)
    except OSError:
        raise EvidenceProblem("INIT_PROCESS_METADATA_UNAVAILABLE") from None


class ProcessCensus:
    """One observer thread, exact cgroup members, numeric data and explicit gaps."""

    def __init__(self, container_id, observed, proc_root, *, cancelled=None, allowed=None,
                 init_contract=None):
        self.container_id = container_id
        self.pid = observed["State"]["Pid"]
        self.proc_root = proc_root
        self.cancelled = cancelled or (lambda: False)
        self.allowed = allowed or (lambda: True)
        self.previous = {}
        self.init_identity = None
        self.executables = {}
        self.node_executable = None
        self.init_contract = deepcopy(init_contract)
        self.init_binding_problem = None
        try:
            ticks = os.sysconf("SC_CLK_TCK")
            self.clock_ticks_per_second = ticks if type(ticks) is int and ticks > 0 else None
        except (AttributeError, OSError, ValueError):
            self.clock_ticks_per_second = None
        # Executable categories only refer to the already-verified read-only image.
        # stat/status comm/Name text is discarded and never used for classification.
        # argv, environment, payload and executable contents are never read.
        mounts = observed.get("Mounts", [])
        host = observed.get("HostConfig", {})
        config = observed.get("Config", {})
        self.image_bound = (
            isinstance(observed.get("Image"), str)
            and re.fullmatch(r"sha256:[0-9a-f]{64}", observed["Image"]) is not None
            and isinstance(host, dict) and host.get("ReadonlyRootfs") is True
            and isinstance(config, dict) and config.get("Entrypoint") == ["node"]
            and isinstance(mounts, list) and bool(mounts)
            and all(isinstance(item, dict) and item.get("Destination") in ("/evidence", "/tmp")
                    for item in mounts)
        )

        if self.init_contract is not None:
            bound = self.init_contract
            if (type(bound) is not dict or bound.get("schema") != "exact-container-init-and-node-v1"
                    or bound.get("containerId") != container_id or bound.get("image") != observed.get("Image")
                    or not self.image_bound or bound["init"]["pid"] != self.pid
                    or bound["node"]["pid"] == self.pid or bound["node"]["parentPid"] != self.pid
                    or bound["node"]["executablePath"] != CENSUS_NODE_EXECUTABLE
                    or bound["init"]["executableIdentity"] != bound["hostAdmission"]["selected"]["identity"]
                    or bound["init"]["cgroupParts"] != bound["node"]["cgroupParts"]
                    or bound["init"]["cgroupParts"] != bound["cgroup"]["parts"]):
                raise EvidenceProblem("INIT_CENSUS_CONTRACT_MISMATCH")
            membership("0::/" + "/".join(bound["cgroup"]["parts"]), container_id)
            self.init_identity = (self.pid, bound["init"]["startTicks"])

    def _step(self):
        if self.cancelled():
            raise EvidenceProblem("PROCESS_CENSUS_CANCELLED", "INCOMPLETE")
        if time.monotonic_ns() - self.started > CENSUS_SOFT_BUDGET_NS:
            raise EvidenceProblem("PROCESS_CENSUS_SOFT_BUDGET", "INCOMPLETE")

    def _read(self, fd, name):
        self._step()
        self.overhead["fixedFileReadAttempts"] += 1
        text = read_file(fd, name)
        self.overhead["decodedBytesLowerBound"] += len(text)
        return text

    def _executable(self, fd):
        self._step()
        self.overhead["executableMetadataAttempts"] += 1
        path = os.readlink("exe", dir_fd=fd)
        if (not path.startswith("/") or len(path) > 4096
                or any(part in ("", ".", "..") for part in path.split("/")[1:])
                or any(ord(char) < 32 or ord(char) > 126 for char in path)
                or path.endswith(" (deleted)")):
            raise EvidenceProblem("EXECUTABLE_PATH_UNAVAILABLE", "INCOMPLETE")
        # This is metadata for the fixed kernel /proc/PID/exe link, never a file
        # open using its returned text. Unknown paths are not included in evidence.
        self._step()
        self.overhead["executableMetadataAttempts"] += 1
        info = os.stat("exe", dir_fd=fd, follow_symlinks=True)
        if not stat.S_ISREG(info.st_mode):
            raise EvidenceProblem("EXECUTABLE_NOT_REGULAR", "INCOMPLETE")
        return path, (info.st_dev, info.st_ino, info.st_size)

    def _process(self, pid, parts):
        self._step()
        with directory(self.proc_root / str(pid)) as fd:
            first = process_stat(self._read(fd, "stat"), pid)
            if membership(self._read(fd, "cgroup"), self.container_id) != parts:
                raise EvidenceProblem("PROCESS_MEMBERSHIP_CHANGED", "INCOMPLETE")
            status = process_status(self._read(fd, "status"), pid)
            executable = None
            executable_problem = None
            try:
                executable = self._executable(fd)
            except Exception as error:
                executable_problem = failure(error)
            if membership(self._read(fd, "cgroup"), self.container_id) != parts:
                raise EvidenceProblem("PROCESS_MEMBERSHIP_CHANGED", "INCOMPLETE")
            second = process_stat(self._read(fd, "stat"), pid)
            if (first["startTicks"] != second["startTicks"]
                    or first["parentPid"] != second["parentPid"]
                    or first["threads"] != second["threads"]
                    or status["PPid"] != second["parentPid"]
                    or status["Threads"] != second["threads"]):
                raise EvidenceProblem("PROCESS_IDENTITY_OR_THREAD_COUNT_CHANGED", "INCOMPLETE")
            if any(second[key] < first[key] for key in ("userTicks", "systemTicks")):
                raise EvidenceProblem("PROCESS_CPU_COUNTER_REGRESSED", "INCOMPLETE")
            if executable is not None:
                try:
                    if self._executable(fd) != executable:
                        raise EvidenceProblem("EXECUTABLE_CHANGED_DURING_READ", "INCOMPLETE")
                except Exception as error:
                    executable = None
                    executable_problem = failure(error)
        previous = self.previous.get(pid)
        delta = None
        if previous is not None and previous["startTicks"] == second["startTicks"]:
            if any(second[key] < previous[key] for key in ("userTicks", "systemTicks")):
                raise EvidenceProblem("PROCESS_CPU_COUNTER_REGRESSED", "INCOMPLETE")
            delta = {key: second[key] - previous[key] for key in ("userTicks", "systemTicks")}
        return {
            **second, "rssApproxBytes": status["VmRSS"] * 1024 if "VmRSS" in status else None,
            "cpuDeltaFromPreviousObservation": delta,
            "observedAtMonotonicNs": time.monotonic_ns(),
            "previousObservationAt": previous["at"] if delta is not None else None,
            "previousObservationMonotonicNs": previous["observedAtMonotonicNs"] if delta is not None else None,
            "pidReusedSincePreviousObservation": previous is not None and previous["startTicks"] != second["startTicks"],
            "category": "unclassified", "executableProblem": executable_problem,
            "_executable": executable,
        }

    def _topology(self, fd):
        if self._read(fd, "cgroup.type").strip() != "domain":
            raise EvidenceProblem("PROCESS_CGROUP_TOPOLOGY_UNSUPPORTED", "UNSUPPORTED")
        self._step()
        with os.scandir(fd) as entries:
            for index, entry in enumerate(entries):
                self._step()
                self.overhead["directoryEntriesInspected"] += 1
                if index >= CENSUS_DIRECTORY_LIMIT:
                    raise EvidenceProblem("PROCESS_TOPOLOGY_SCAN_LIMIT", "INCOMPLETE")
                if entry.is_dir(follow_symlinks=False) or entry.is_symlink():
                    raise EvidenceProblem("PROCESS_CGROUP_DESCENDANTS_UNSUPPORTED", "UNSUPPORTED")

    def _categories(self, rows):
        if self.init_contract is not None:
            return self._init_categories(rows)
        by_pid = {row["pid"]: row for row in rows}
        initial = by_pid.get(self.pid)
        if initial is not None:
            current = (self.pid, initial["startTicks"])
            if self.init_identity is None:
                self.init_identity = current
            if self.init_identity != current:
                initial["ancestry"] = "CONTAINER_INIT_IDENTITY_CHANGED"
            elif initial["_executable"] is None:
                initial["ancestry"] = "CONTAINER_INIT_EXECUTABLE_UNAVAILABLE"
            elif initial["_executable"][0] != CENSUS_NODE_EXECUTABLE:
                initial["ancestry"] = "CONTAINER_INIT_EXECUTABLE_UNQUALIFIED"
            elif initial["_executable"] is not None and self.image_bound:
                identity = initial["_executable"][1]
                if self.node_executable is None:
                    self.node_executable = identity
                elif self.node_executable != identity:
                    initial["ancestry"] = "CONTAINER_INIT_EXECUTABLE_CHANGED"
        init_valid = initial is not None and "ancestry" not in initial
        for row in rows:
            chain = set()
            cursor = row
            while cursor["pid"] != self.pid:
                if cursor["pid"] in chain or cursor["pidReusedSincePreviousObservation"]:
                    break
                chain.add(cursor["pid"])
                parent = by_pid.get(cursor["parentPid"])
                if parent is None or parent["startTicks"] > cursor["startTicks"]:
                    break
                cursor = parent
            bound = cursor["pid"] == self.pid and init_valid
            row.setdefault("ancestry", "BOUND_TO_CONTAINER_INIT" if bound else "UNRESOLVED_PARENT_IDENTITY")
            executable = row.pop("_executable")
            if not bound or not self.image_bound or executable is None:
                continue
            path, identity = executable
            row["executableIdentity"] = dict(zip(("device", "inode", "bytes"), identity))
            if identity == self.node_executable:
                row["category"] = "node-server-and-harness"
                continue
            match = re.fullmatch(r"/opt/playwright/(chromium(?:_headless_shell)?|webkit)-[0-9]+/(?:[A-Za-z0-9_.+-]+/)*[A-Za-z0-9_.+-]+", path)
            if match is None:
                continue
            previous = self.executables.get(path)
            if previous is not None and previous != identity:
                row["executableProblem"] = {"status": "INCOMPLETE", "code": "READONLY_EXECUTABLE_IDENTITY_CHANGED"}
                continue
            if previous is None and len(self.executables) >= CENSUS_EXECUTABLE_LIMIT:
                row["executableProblem"] = {"status": "INCOMPLETE", "code": "EXECUTABLE_CATALOG_LIMIT"}
                continue
            self.executables[path] = identity
            row["executablePath"] = path
            row["category"] = "playwright-" + ("webkit" if match[1] == "webkit" else "chromium")

    def _init_categories(self, rows):
        """Use the admitted reaper and Node identities without widening browser roles."""
        contract = self.init_contract
        by_pid = {row["pid"]: row for row in rows}
        initial = by_pid.get(self.pid)
        node = by_pid.get(contract["node"]["pid"])
        valid = False
        try:
            self._step()
            if not self.image_bound or initial is None or node is None:
                raise EvidenceProblem("INIT_AND_NODE_ANCHORS_UNAVAILABLE", "INCOMPLETE")
            for expected, row in ((contract["init"], initial), (contract["node"], node)):
                self._step()
                if (_init_process_pin(expected["pid"], self.container_id, self.proc_root,
                                      contract["cgroup"]["parts"], observer=self) != expected
                        or (row["startTicks"], row["parentPid"]) !=
                           (expected["startTicks"], expected["parentPid"])
                        or row["pidReusedSincePreviousObservation"]):
                    raise EvidenceProblem("INIT_OR_NODE_ANCHOR_CHANGED", "INCOMPLETE")
                identity = expected["executableIdentity"]
                exact = (expected["executablePath"],
                         (identity["device"], identity["inode"], identity["bytes"]))
                if row["_executable"] != exact:
                    raise EvidenceProblem("INIT_OR_NODE_EXECUTABLE_CHANGED", "INCOMPLETE")
            valid = True
        except Exception as error:
            self.init_binding_problem = failure(error)
        if not valid:
            for row in rows:
                row["ancestry"] = "INIT_AND_NODE_BINDING_UNAVAILABLE"
                row.pop("_executable", None)
            return
        self.init_binding_problem = None
        node_identity = contract["node"]["executableIdentity"]
        node_executable = (node_identity["device"], node_identity["inode"], node_identity["bytes"])
        for row in rows:
            chain = set()
            cursor = row
            while cursor["pid"] != self.pid:
                if cursor["pid"] in chain or cursor["pidReusedSincePreviousObservation"]:
                    break
                chain.add(cursor["pid"])
                parent = by_pid.get(cursor["parentPid"])
                if parent is None or parent["startTicks"] > cursor["startTicks"]:
                    break
                cursor = parent
            bound = cursor["pid"] == self.pid
            row.setdefault("ancestry", "BOUND_TO_CONTAINER_INIT" if bound else "UNRESOLVED_PARENT_IDENTITY")
            executable = row.pop("_executable")
            if not bound or executable is None:
                continue
            path, identity = executable
            row["executableIdentity"] = dict(zip(("device", "inode", "bytes"), identity))
            if row["pid"] == self.pid:
                row["category"] = "container-init"
                continue
            if identity == node_executable:
                row["category"] = "node-server-and-harness"
                continue
            match = re.fullmatch(r"/opt/playwright/(chromium(?:_headless_shell)?|webkit)-[0-9]+/(?:[A-Za-z0-9_.+-]+/)*[A-Za-z0-9_.+-]+", path)
            if match is None:
                continue
            previous = self.executables.get(path)
            if previous is not None and previous != identity:
                row["executableProblem"] = {"status": "INCOMPLETE", "code": "READONLY_EXECUTABLE_IDENTITY_CHANGED"}
                continue
            if previous is None and len(self.executables) >= CENSUS_EXECUTABLE_LIMIT:
                row["executableProblem"] = {"status": "INCOMPLETE", "code": "EXECUTABLE_CATALOG_LIMIT"}
                continue
            self.executables[path] = identity
            row["executablePath"] = path
            row["category"] = "playwright-" + ("webkit" if match[1] == "webkit" else "chromium")

    def snapshot(self, fd, parts):
        self.started = time.monotonic_ns()
        cpu_started = time.thread_time_ns()
        self.overhead = {"fixedFileReadAttempts": 0, "decodedBytesLowerBound": 0,
                         "executableMetadataAttempts": 0, "directoryEntriesInspected": 0}
        result = {"schemaVersion": 1, "at": utc(), "status": "INCOMPLETE", "atomic": False,
                  "rows": [], "problems": [], "observedPartitionComplete": False,
                  "processObservationsComplete": False, "taskCountsReconciled": False,
                  "imageExecutableBinding": self.image_bound,
                  "inspectedInitPid": self.pid,
                  "expectedInitExecutablePath": CENSUS_NODE_EXECUTABLE,
                  "clockTicksPerSecond": self.clock_ticks_per_second}
        try:
            if not self.allowed():
                raise EvidenceProblem("PROCESS_CENSUS_OUTPUT_LIMIT", "INCOMPLETE")
            self._topology(fd)
            before = process_members(self._read(fd, "cgroup.procs"))
            result["membersBefore"] = before
            result["tasksBefore"] = process_number(self._read(fd, "pids.current").strip())
            for pid in sorted(before, key=lambda value: (value != self.pid, value)):
                self._step()
                try:
                    result["rows"].append(self._process(pid, parts))
                except Exception as error:
                    result["problems"].append({"pid": pid, **failure(error)})
            after = process_members(self._read(fd, "cgroup.procs"))
            result["membersAfter"] = after
            result["tasksAfter"] = process_number(self._read(fd, "pids.current").strip())
            self._topology(fd)
            if before != after:
                result["problems"].append({"status": "INCOMPLETE", "code": "PROCESS_MEMBERS_CHANGED"})
            present = set(after)
            result["rows"] = [row for row in result["rows"] if row["pid"] in present]
            result["processObservationsComplete"] = before == after and len(result["rows"]) == len(before) and not result["problems"]
        except Exception as error:
            result["problems"].append(failure(error))
        self._categories(result["rows"])
        result["boundInitStartTicks"] = self.init_identity[1] if self.init_identity else None
        result["initExecutableQualified"] = any(row["pid"] == self.pid and
            row["category"] == "node-server-and-harness" for row in result["rows"])
        if self.init_contract is not None:
            result["expectedInitExecutablePath"] = self.init_contract["init"]["executablePath"]
            result["initExecutableQualified"] = any(row["pid"] == self.pid and
                row["category"] == "container-init" for row in result["rows"])
            result["bindingMode"] = "EXACT_ADMITTED_INIT_AND_NODE"
            result["boundNodePid"] = self.init_contract["node"]["pid"]
            result["boundNodeStartTicks"] = self.init_contract["node"]["startTicks"]
            result["nodeExecutableQualified"] = any(
                row["pid"] == result["boundNodePid"] and row["category"] == "node-server-and-harness"
                for row in result["rows"])
            result["initBindingProblem"] = self.init_binding_problem
            result["processObservationsComplete"] = (
                result["processObservationsComplete"]
                and result["initExecutableQualified"]
                and result["nodeExecutableQualified"]
                and self.init_binding_problem is None
            )
        result["groups"] = census_totals(result["rows"])
        result["observedThreads"] = sum(group["threads"] for group in result["groups"].values())
        result["taskCountsReconciled"] = (result["processObservationsComplete"]
            and result["observedThreads"] == result.get("tasksBefore") == result.get("tasksAfter"))
        result["observedPartitionComplete"] = (result["taskCountsReconciled"]
            and not result["groups"].get("unclassified", {}).get("processes", 0))
        result["rssObservationsComplete"] = (result["processObservationsComplete"]
            and all(row["rssApproxBytes"] is not None for row in result["rows"]))
        if result["observedPartitionComplete"] and result["rssObservationsComplete"] and self.clock_ticks_per_second:
            result["status"] = "COLLECTED"
        elif result["rows"]:
            result["status"] = "PARTIAL"
        self.previous = {row["pid"]: {**row, "at": result["at"]} for row in result["rows"]}
        result["overhead"] = {**self.overhead, "wallNs": time.monotonic_ns() - self.started,
                              "readerThreadCpuNs": time.thread_time_ns() - cpu_started,
                              "softBudgetNs": CENSUS_SOFT_BUDGET_NS,
                              "includesSerializationOrWrites": False}
        result["limits"] = {
            "rss": "Approximate per-process RSS; shared pages may be counted repeatedly. Not cgroup charges.",
            "cpu": "Process ticks use host SC_CLK_TCK when available; deltas span non-atomic observations, not a CPU-utilization claim.",
            "roles": "Executable categories only. Node includes servers and test harness; unknowns are not assigned by comm or ancestry alone.",
            "completeness": "Checked observations are not atomic; one-second sampling misses short-lived tasks and allocation errno.",
            "readTiming": "Soft checks only between operations; procfs reads and metadata operations have no hard wall-time bound.",
        }
        return result


class CgroupReader:
    def __init__(self, container_id, observed, proc_root=Path("/proc"),
                 cgroup_root=Path("/sys/fs/cgroup"), *, cancelled=None, census_allowed=None,
                 init_contract=None):
        if not isinstance(container_id, str) or re.fullmatch(r"[0-9a-f]{64}", container_id) is None:
            raise EvidenceProblem("FULL_CONTAINER_ID_REQUIRED")
        if observed.get("Id") != container_id:
            raise EvidenceProblem("DOCKER_INSPECT_ID_MISMATCH")
        state = observed.get("State", {})
        pid = state.get("Pid") if isinstance(state, dict) else None
        if type(pid) is not int or not 0 < pid < 2**31:
            raise EvidenceProblem("RUNNING_CONTAINER_PID_UNAVAILABLE", "MISSING")
        self.container_id = container_id
        self.pid = pid
        self.proc_root = Path(proc_root)
        self.cgroup_root = Path(cgroup_root)
        self.parts = None
        self.identity = None
        self.census = ProcessCensus(container_id, observed, self.proc_root,
                                    cancelled=cancelled, allowed=census_allowed,
                                    init_contract=init_contract)
        if init_contract is not None:
            self.parts = tuple(init_contract["cgroup"]["parts"])
            identity = init_contract["cgroup"]["identity"]
            self.identity = (identity["device"], identity["inode"])

    def snapshot(self):
        result = {"at": utc(), "status": "ERROR", "files": {}}
        try:
            if self.parts is None:
                with directory(self.proc_root / str(self.pid)) as proc_fd:
                    self.parts = membership(read_file(proc_fd, "cgroup"), self.container_id)
            result["cgroupPath"] = "/" + "/".join(self.parts)
            with directory(self.cgroup_root.joinpath(*self.parts)) as group_fd:
                info = os.fstat(group_fd)
                identity = (info.st_dev, info.st_ino)
                if self.identity is not None and identity != self.identity:
                    raise EvidenceProblem("CGROUP_DIRECTORY_IDENTITY_CHANGED")
                self.identity = identity
                result["cgroupIdentity"] = {"device": info.st_dev, "inode": info.st_ino}
                for name, kind in COUNTERS.items():
                    raw = None
                    try:
                        raw = read_file(group_fd, name)
                        value = {"status": "OK", "raw": raw, "value": counter_value(kind, raw)}
                    except Exception as error:
                        value = failure(error)
                        if raw is not None:
                            value["raw"] = raw
                    result["files"][name] = value
                # Census failure never replaces the original fixed counter observations.
                try:
                    result["processCensus"] = self.census.snapshot(group_fd, self.parts)
                except Exception as error:
                    result["processCensus"] = {"schemaVersion": 1, "status": "ERROR",
                                               "problem": failure(error), "observedPartitionComplete": False}
            available = sum(item["status"] == "OK" for item in result["files"].values())
            result["status"] = ("COLLECTED" if available == len(COUNTERS) else
                                "PARTIAL" if available else
                                "MISSING" if all(item["status"] == "MISSING"
                                                 for item in result["files"].values()) else "ERROR")
        except Exception as error:
            result.update(failure(error))
        return result


def counter_snapshot(snapshot):
    return None if snapshot is None else {key: value for key, value in snapshot.items() if key != "processCensus"}


def public_counter_snapshot(snapshot):
    """Project only fixed, parsed counters; missing or invalid observations stay unknown."""
    fields = (
        ("memory.current", None), ("memory.peak", None), ("memory.max", None),
        ("memory.events", "low"), ("memory.events", "high"), ("memory.events", "max"),
        ("memory.events", "oom"), ("memory.events", "oom_kill"),
        ("memory.events", "oom_group_kill"),
        ("pids.current", None), ("pids.peak", None), ("pids.max", None),
        ("pids.events", "max"),
    )
    files = None
    if (type(snapshot) is dict and type(snapshot.get("status")) is str
            and snapshot["status"] in ("COLLECTED", "PARTIAL")):
        files = snapshot.get("files")
    if type(files) is not dict:
        files = {}
    projected = {}
    for name, key in fields:
        field = name if key is None else name + "." + key
        projected[field] = {"status": "UNKNOWN", "value": None}
        entry = files.get(name)
        if (type(entry) is not dict or type(entry.get("status")) is not str
                or entry["status"] != "OK"):
            continue
        value = entry.get("value")
        if key is not None:
            value = value.get(key) if type(value) is dict else None
        if type(value) is int and 0 <= value <= 9007199254740991:
            projected[field] = {"status": "OBSERVED", "value": value}
        elif (key is None and name in ("memory.max", "pids.max")
                and type(value) is str and value == "max"):
            projected[field] = {"status": "UNLIMITED", "value": None}
    return projected


class ResourceSampler:
    """A host daemon; bounded stop; frozen receipts if a host operation stalls."""
    def __init__(self, evidence, container_id, observed, *, proc_root=Path("/proc"),
                 cgroup_root=Path("/sys/fs/cgroup"), init_contract=None):
        self.evidence = Path(evidence)
        self.container_id = container_id
        self.observed = observed
        self.proc_root = proc_root
        self.cgroup_root = cgroup_root
        self.init_contract = deepcopy(init_contract)
        self.stop_event = threading.Event()
        self.state_lock = threading.Lock()  # In-memory state only: never held during I/O.
        self.thread = None
        self.reader = None
        self.log_fd = None
        self.summary_fd = None
        self.started_at = utc()
        self.initial = None
        self.last = None
        self.last_valid = None
        self.sample_count = 0
        self.written_count = 0
        self.valid_count = 0
        self.status_counts = {}
        self.errors = []
        self.summary_finalized = False
        self.operation = None
        self.closed = False
        self.final_metadata = None
        self.census_bytes = 0
        self.census_exhausted = False
        self.census_disabled_at = None
        self.census_admitted = 0
        self.census_omitted = 0
        self.census_status_counts = {}
        self.census_last_status = None
        self.census_encode_ns = 0
        self.snapshot_write_ns = 0

    def _census_allowed(self):
        with self.state_lock:
            return not self.closed and not self.census_exhausted

    def _closed(self):
        with self.state_lock:
            return self.closed

    def _operation(self, value):
        with self.state_lock:
            if self.closed:
                return False
            self.operation = value
            return True

    def _error(self, error):
        with self.state_lock:
            if not self.closed and len(self.errors) < 8:
                self.errors.append(failure(error))
        self.stop_event.set()

    def _open_outputs(self):
        if not self._operation("evidence-open"):
            return False
        with directory(self.evidence) as evidence_fd:
            if self._closed():
                return False
            os.mkdir("container-resources", mode=0o700, dir_fd=evidence_fd)
        with directory(self.evidence / "container-resources") as output_fd:
            if self._closed():
                return False
            os.fchmod(output_fd, 0o700)
            for attribute, name in (("log_fd", "samples.jsonl"), ("summary_fd", "summary.json")):
                if self._closed():
                    return False
                fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC,
                             0o600, dir_fd=output_fd)
                with self.state_lock:
                    if not self.closed:
                        setattr(self, attribute, fd)
                        fd = None
                if fd is not None:
                    os.close(fd)
                    return False
        return self._operation(None)

    def _write(self, fd, text, *, replace=False):
        # An admitted file operation can enter its syscall after the final closed check.
        # It cannot be cancelled by a Python thread; timeout evidence remains incomplete.
        # No new operation is admitted after freeze, and published counters stay frozen.
        if fd is None or not self._operation("evidence-write"):
            return False
        if replace:
            if self._closed():
                return False
            os.lseek(fd, 0, os.SEEK_SET)
            if self._closed():
                return False
            os.ftruncate(fd, 0)
        data = memoryview(text.encode("utf-8"))
        while data:
            if self._closed():
                return False
            written = os.write(fd, data)
            if written <= 0:
                raise OSError(errno.EIO, "No progress writing diagnostic evidence")
            data = data[written:]
        return self._operation(None)

    def _record(self, snapshot):
        # Encoding is bounded by the census member/field limits, but stays outside
        # the state lock so finish never waits for it after its original join.
        census = snapshot.get("processCensus")
        size = 0
        encode_ns = 0
        if census is not None:
            encode_started = time.monotonic_ns()
            size = len(json.dumps(census, separators=(",", ":")).encode("utf-8")) + len(',"processCensus":')
            encode_ns = time.monotonic_ns() - encode_started
        with self.state_lock:
            if self.closed:
                return False
            snapshot["sequence"] = self.sample_count
            if census is not None:
                self.census_encode_ns += encode_ns
                if (self.census_exhausted or self.census_bytes + size
                        > CENSUS_OUTPUT_LIMIT - CENSUS_SUMMARY_RESERVE):
                    self.census_exhausted = True
                    if self.census_disabled_at is None:
                        self.census_disabled_at = self.sample_count
                    self.census_omitted += 1
                    del snapshot["processCensus"]
                else:
                    self.census_bytes += size
                    self.census_admitted += 1
                    self.census_last_status = census["status"]
                    self.census_status_counts[census["status"]] = self.census_status_counts.get(census["status"], 0) + 1
            else:
                self.census_omitted += 1
            self.sample_count += 1
            self.status_counts[snapshot["status"]] = self.status_counts.get(snapshot["status"], 0) + 1
            self.initial = snapshot if self.initial is None else self.initial
            self.last = snapshot
            if any(item["status"] == "OK" for item in snapshot.get("files", {}).values()):
                self.last_valid = snapshot
                self.valid_count += 1
        write_started = time.monotonic_ns()
        if not self._write(self.log_fd, json.dumps(snapshot, separators=(",", ":")) + "\n"):
            return False
        with self.state_lock:
            if self.closed:
                return False
            self.written_count += 1
            self.snapshot_write_ns += time.monotonic_ns() - write_started
        return True

    def _metadata(self):
        status = ("ERROR" if self.errors else
                  "NOT_STARTED" if self.last is None else
                  "COLLECTED" if self.status_counts.get("COLLECTED") == self.sample_count else
                  "PARTIAL" if self.valid_count else self.last["status"])
        return {
            "diagnosticOnly": True, "status": status, "sampleIntervalSeconds": INTERVAL_SECONDS,
            "sampleCount": self.sample_count, "writtenSampleCount": self.written_count,
            "readableSnapshotCount": self.valid_count,
            "lastSampleStatus": self.last["status"] if self.last else None,
            "samplePath": "container-resources/samples.jsonl" if self.log_fd is not None else None,
            "summaryPath": "container-resources/summary.json" if self.summary_fd is not None else None,
            "summaryFinalized": self.summary_finalized,
            "collectionErrors": [dict(item) for item in self.errors],
            "cgroupCounterEvidence": {
                "diagnosticOnly": True, "scope": "CONTAINER_CGROUP_ONLY",
                "sampling": "EXISTING_INITIAL_LAST_LAST_VALID",
                "observationsAreNotAtomic": True, "causeInference": False,
                "numericValueMaximum": 9007199254740991,
                "initialSnapshot": public_counter_snapshot(self.initial),
                "lastSnapshot": public_counter_snapshot(self.last),
                "lastValidSnapshot": public_counter_snapshot(self.last_valid),
                "lastValidMeans": "AT_LEAST_ONE_COUNTER_READ_NOT_COMPLETE",
            },
            "processCensusEvidence": {
                "diagnosticOnly": True, "additionalByteLimit": CENSUS_OUTPUT_LIMIT,
                "summaryByteReserve": CENSUS_SUMMARY_RESERVE,
                "admittedSampleBytes": self.census_bytes,
                "admittedSamples": self.census_admitted, "omittedSamples": self.census_omitted,
                "statusCounts": dict(self.census_status_counts),
                "lastAdmittedStatus": self.census_last_status,
                "outputLimitReached": self.census_exhausted,
                "disabledAtSequence": self.census_disabled_at,
                "admissionEncodingWallNs": self.census_encode_ns,
                "completedCombinedSnapshotWriteWallNs": self.snapshot_write_ns,
                "completedCombinedSnapshotWrites": self.written_count,
                "writeTimingScope": "Whole counter-plus-census encoding/write; excludes summary writes. An admitted unfinished write has unknown duration.",
                "dataLocation": "processCensus field in admitted samples.jsonl rows; omitted data is not zero.",
            },
        }

    def metadata(self):
        with self.state_lock:
            return deepcopy(self.final_metadata if self.final_metadata is not None else self._metadata())

    def _write_summary(self, *, completed):
        with self.state_lock:
            if self.closed:
                return False
            value = {
                "schemaVersion": 1, **self._metadata(), "startedAt": self.started_at,
                "completedAt": utc() if completed else None,
                "collectionLifecycle": "FINAL_SUMMARY" if completed else "INCOMPLETE_UNTIL_FINALIZED",
                "summaryFinalized": completed,
                "source": "host cgroup v2; fixed read-only files",
                "counterUnits": {"pids": "kernel tasks/TIDs, including threads and descendants",
                                 "memory": "bytes", "cpuTime": "microseconds"},
                "containerId": self.container_id if isinstance(self.container_id, str)
                    and re.fullmatch(r"[0-9a-f]{64}", self.container_id) else None,
                "inspectedPid": self.reader.pid if self.reader is not None else None,
                "snapshotStatusCounts": dict(self.status_counts),
                # Original counter summaries remain intact; census rows appear once
                # in samples.jsonl, not duplicated three times in the final summary.
                "initialSnapshot": counter_snapshot(self.initial), "lastSnapshot": counter_snapshot(self.last),
                "lastValidSnapshot": counter_snapshot(self.last_valid),
                "validSnapshotDefinition": "At least one fixed file read and parsed; per-file gaps remain explicit.",
                "limits": [
                    "Not a capacity or acceptance gate; original browser outcome remains authoritative.",
                    "One-second observations can miss transients; kernel peaks/events are retained when available.",
                    "Only this container cgroup is observed; the host build worker and discovery are outside scope.",
                    "No inference of zero or saturation, and no replacement for missing host files.",
                    "The runner receipt records bounded join and any unfinished/in-flight operation.",
                    "A pre-freeze admitted file operation may start or complete after timeout; its files remain incomplete.",
                ],
            }
        written = self._write(self.summary_fd, json.dumps(value, indent=2) + "\n", replace=True)
        if written and completed:
            with self.state_lock:
                if not self.closed:
                    self.summary_finalized = True
        return written

    def _run(self):
        try:
            if not self._open_outputs() or not self._write_summary(completed=False):
                return
            try:
                reader = CgroupReader(self.container_id, self.observed,
                                      self.proc_root, self.cgroup_root,
                                      cancelled=self.stop_event.is_set, census_allowed=self._census_allowed,
                                      init_contract=self.init_contract)
            except Exception as error:
                self._record({"at": utc(), "files": {}, **failure(error)})
                self._error(error)
                return
            with self.state_lock:
                if self.closed:
                    return
                self.reader = reader
            while self._operation("host-read"):
                snapshot = reader.snapshot()
                if not self._operation(None) or not self._record(snapshot):
                    return
                if self.stop_event.wait(INTERVAL_SECONDS):
                    break
        except Exception as error:
            self._error(error)
        finally:
            try:
                self._write_summary(completed=True)
            except Exception as error:
                self._error(error)
            # Unbuffered descriptors: closing them does not flush a later sample.
            for fd in (self.log_fd, self.summary_fd):
                if fd is not None:
                    try:
                        os.close(fd)
                    except Exception as error:
                        self._error(error)

    def start(self):
        try:
            self.thread = threading.Thread(target=self._run, name="operator-cgroup-observer", daemon=True)
            self.thread.start()
        except Exception as error:
            self._error(error)
        return self

    def finish(self):
        with self.state_lock:
            if self.final_metadata is not None:
                return deepcopy(self.final_metadata)
        self.stop_event.set()
        started = self.thread is not None and self.thread.ident is not None
        if started:
            self.thread.join(timeout=SHUTDOWN_TIMEOUT_SECONDS)
        alive = started and self.thread.is_alive()
        with self.state_lock:
            # This lock protects memory only, so a blocked host read/write cannot hold it.
            # A late reader result is discarded by _record and cannot update frozen state.
            self.closed = True
            if alive:
                self.errors.append({"status": "ERROR", "code": "OBSERVER_SHUTDOWN_TIMEOUT"})
            self.final_metadata = {
                **self._metadata(), "shutdownTimeoutSeconds": SHUTDOWN_TIMEOUT_SECONDS,
                "observerStarted": started, "observerJoined": not alive if started else None,
                "observerAliveAtReturn": alive, "shutdownIncomplete": alive,
                "admittedOperationAtReturn": self.operation if alive else None,
                "admittedFileOperationMayComplete": alive and self.operation in ("evidence-open", "evidence-write"),
            }
            return deepcopy(self.final_metadata)
