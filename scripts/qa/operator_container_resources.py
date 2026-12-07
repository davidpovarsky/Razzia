"""Read-only host cgroup-v2 diagnostics for the original operator container.

This records observations, never test acceptance or capacity. No subprocess runs
inside the container. All counter files are opened read-only; peak counters are
never reset. Interface: https://docs.kernel.org/admin-guide/cgroup-v2.html
"""
from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime, timezone
import errno
import json
import os
from pathlib import Path
import re
import stat
import threading

INTERVAL_SECONDS = 1
SHUTDOWN_TIMEOUT_SECONDS = 2
READ_LIMIT = 16 * 1024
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


class CgroupReader:
    def __init__(self, container_id, observed, proc_root=Path("/proc"),
                 cgroup_root=Path("/sys/fs/cgroup")):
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
            available = sum(item["status"] == "OK" for item in result["files"].values())
            result["status"] = ("COLLECTED" if available == len(COUNTERS) else
                                "PARTIAL" if available else
                                "MISSING" if all(item["status"] == "MISSING"
                                                 for item in result["files"].values()) else "ERROR")
        except Exception as error:
            result.update(failure(error))
        return result


class ResourceSampler:
    """A host daemon; bounded stop; frozen receipts if a host operation stalls."""
    def __init__(self, evidence, container_id, observed, *, proc_root=Path("/proc"),
                 cgroup_root=Path("/sys/fs/cgroup")):
        self.evidence = Path(evidence)
        self.container_id = container_id
        self.observed = observed
        self.proc_root = proc_root
        self.cgroup_root = cgroup_root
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
        with self.state_lock:
            if self.closed:
                return False
            snapshot["sequence"] = self.sample_count
            self.sample_count += 1
            self.status_counts[snapshot["status"]] = self.status_counts.get(snapshot["status"], 0) + 1
            self.initial = snapshot if self.initial is None else self.initial
            self.last = snapshot
            if any(item["status"] == "OK" for item in snapshot.get("files", {}).values()):
                self.last_valid = snapshot
                self.valid_count += 1
        if not self._write(self.log_fd, json.dumps(snapshot, separators=(",", ":")) + "\n"):
            return False
        with self.state_lock:
            if self.closed:
                return False
            self.written_count += 1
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
                "initialSnapshot": self.initial, "lastSnapshot": self.last,
                "lastValidSnapshot": self.last_valid,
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
                                      self.proc_root, self.cgroup_root)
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
