#!/usr/bin/env python3
"""Retain six original preview files and verify their candidate-bound custody.

This does not build, execute, reproduce, admit or deploy a renderer. A successful
capture is evidence about the supplied bundle, not strict staging acceptance.
Dependency labels/toolchain fields remain verbatim. Dependency and intrinsic
resource payloads are not copied or independently reconstructed by this helper.
"""

from __future__ import annotations

import argparse
import base64
import contextlib
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import selectors
import signal
import stat
import subprocess
import tarfile
import time
import uuid
from dataclasses import dataclass
from typing import BinaryIO

MIB = 1024 * 1024
MANIFEST = "extensions/src/core/show-library/application-preview-build.json"
BUILDER = "extensions/qa/build-application-preview.mjs"
LOCKFILE = "pnpm-lock.yaml"
LIBRARY = "extensions/src/core/show-library/application-library.ts"
BUNDLE = "extensions/dist/application-preview/"
RAW_PATHS = {
    "application-preview-build.json": MANIFEST,
    "artifact.json": BUNDLE + "artifact.json",
    "registry.json": BUNDLE + "registry.json",
    "verification.json": BUNDLE + "verification.json",
    "renderer.mjs": BUNDLE + "renderer.mjs",
    "renderer.css": BUNDLE + "renderer.css",
}
RAW_LIMITS = {
    "application-preview-build.json": 2 * MIB,
    "artifact.json": 8 * MIB,
    "registry.json": 8 * MIB,
    "verification.json": 2 * MIB,
    "renderer.mjs": 16 * MIB,
    "renderer.css": 16 * MIB,
}
MAX_TOTAL = 64 * MIB
MAX_SOURCE_BYTES = 128 * MIB
MAX_BLOB = 16 * MIB
SHA256 = re.compile(r"[0-9a-f]{64}\Z")
COMMIT = re.compile(r"[0-9a-f]{40}\Z")
IMAGE = re.compile(r"sha256:[0-9a-f]{64}\Z")
STYLE_EXTENSION = re.compile(r"\.(?:css|[cm]?[jt]sx?|html|svg)\Z")
RENDERERS = {
    "tadazz-classic-stage",
    "razzia-native-stage",
    "tadazz-original-stage",
}
LABEL = "org.tadazz.quality.preview-capture"
REVISION_LABEL = "org.opencontainers.image.revision"
IMAGE_ROOT = "/cleanup"
GIT_ENV = {**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_OPTIONAL_LOCKS": "0"}
GIT_PREFIX = ["git", "-c", "gc.auto=0", "-c", "maintenance.auto=false"]
NOFOLLOW = os.O_NOFOLLOW
DIRECTORY = os.O_DIRECTORY


class CaptureError(RuntimeError):
    pass


def require(condition: bool, code: str) -> None:
    if not condition:
        raise CaptureError(code)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def utc() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).isoformat()


def safe_relative(value: str) -> tuple[str, ...]:
    require(isinstance(value, str) and 0 < len(value) <= 2048, "path-length")
    require("\x00" not in value and "\\" not in value, "path-characters")
    parts = value.split("/")
    require(
        not value.startswith("/")
        and all(part not in ("", ".", "..") for part in parts),
        "path-traversal",
    )
    return tuple(parts)


def identity(value: os.stat_result) -> tuple[int, ...]:
    return (
        value.st_dev,
        value.st_ino,
        value.st_mode,
        value.st_size,
        value.st_mtime_ns,
        value.st_ctime_ns,
    )


def open_directory(path: Path) -> int:
    absolute = Path(os.path.abspath(path))
    descriptor = os.open("/", os.O_RDONLY | DIRECTORY | NOFOLLOW)
    try:
        for part in absolute.parts[1:]:
            child = os.open(
                part, os.O_RDONLY | DIRECTORY | NOFOLLOW, dir_fd=descriptor
            )
            os.close(descriptor)
            descriptor = child
        return descriptor
    except BaseException:
        os.close(descriptor)
        raise


@contextlib.contextmanager
def open_regular(root: Path, relative: str):
    parts = safe_relative(relative)
    parent = open_directory(root)
    file_descriptor = None
    try:
        for part in parts[:-1]:
            child = os.open(
                part, os.O_RDONLY | DIRECTORY | NOFOLLOW, dir_fd=parent
            )
            os.close(parent)
            parent = child
        file_descriptor = os.open(
            parts[-1], os.O_RDONLY | NOFOLLOW | os.O_NONBLOCK, dir_fd=parent
        )
        before = os.fstat(file_descriptor)
        require(stat.S_ISREG(before.st_mode), "source-not-regular")
        with os.fdopen(file_descriptor, "rb") as source:
            file_descriptor = None
            yield source, before
            require(
                identity(os.fstat(source.fileno())) == identity(before),
                "source-changed-during-read",
            )
    finally:
        if file_descriptor is not None:
            os.close(file_descriptor)
        os.close(parent)


def exclusive_file(path: Path):
    parent = open_directory(path.parent)
    try:
        descriptor = os.open(
            path.name,
            os.O_WRONLY | os.O_CREAT | os.O_EXCL | NOFOLLOW,
            0o600,
            dir_fd=parent,
        )
    finally:
        os.close(parent)
    return os.fdopen(descriptor, "wb")


def private_directory(path: Path) -> None:
    parent = open_directory(path.parent)
    try:
        os.mkdir(path.name, mode=0o700, dir_fd=parent)
    finally:
        os.close(parent)


def write_json_exclusive(path: Path, value: object) -> None:
    with exclusive_file(path) as target:
        target.write((json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode())


def copy_stream(source: BinaryIO, target: BinaryIO, limit: int) -> dict:
    digest = hashlib.sha256()
    size = 0
    while True:
        chunk = source.read(65536)
        if not chunk:
            break
        size += len(chunk)
        require(size <= limit, "file-size-limit")
        target.write(chunk)
        digest.update(chunk)
    return {"bytes": size, "sha256": digest.hexdigest()}


def copy_local(root: Path, relative: str, target: Path, limit: int) -> dict:
    with open_regular(root, relative) as (source, before):
        require(0 < before.st_size <= limit, "file-size-limit")
        with exclusive_file(target) as output:
            result = copy_stream(source, output, limit)
        require(result["bytes"] == before.st_size, "source-size-changed")
        result["sourceIdentity"] = list(identity(before))
        return result


def read_regular(root: Path, relative: str, limit: int) -> bytes:
    with open_regular(root, relative) as (source, before):
        require(0 < before.st_size <= limit, "file-size-limit")
        data = source.read(limit + 1)
        require(len(data) == before.st_size, "source-size-changed")
        return data


@dataclass
class CommandResult:
    code: int
    output: bytes
    error: bytes


class Executor:
    """Bound command output/lifetime and close its owned session, not just leader."""

    def __init__(self):
        self.command_receipts = []

    @staticmethod
    def group_members(group: int) -> list[dict]:
        members = []
        entries = list(Path("/proc").iterdir())
        require(len(entries) <= 100000, "process-inventory-limit")
        for entry in entries:
            if not entry.name.isdecimal():
                continue
            try:
                with (entry / "stat").open("rb") as source:
                    raw = source.read(8193)
                require(len(raw) <= 8192, "process-stat-limit")
                fields = raw[raw.rfind(b")") + 2:].split()
                require(len(fields) > 19, "process-stat-shape")
                if int(fields[2]) == group:
                    require(int(fields[3]) == group, "owned-process-session-mismatch")
                    members.append({"pid": int(entry.name), "state": fields[0].decode("ascii")})
            except (FileNotFoundError, ProcessLookupError):
                continue
        return sorted(members, key=lambda item: item["pid"])

    @classmethod
    def cleanup_process(cls, process) -> dict:
        leader_exit_before = process.poll()
        before = cls.group_members(process.pid)
        active_before = [row["pid"] for row in before if row["state"] not in ("Z", "X")]
        signal_sent = False
        if active_before or leader_exit_before is None:
            try:
                os.killpg(process.pid, signal.SIGKILL)
                signal_sent = True
            except ProcessLookupError:
                pass
        process.wait(timeout=5)
        deadline = time.monotonic() + 2
        after = cls.group_members(process.pid)
        while any(row["state"] not in ("Z", "X") for row in after) and time.monotonic() < deadline:
            time.sleep(0.01)
            after = cls.group_members(process.pid)
        active_after = [row["pid"] for row in after if row["state"] not in ("Z", "X")]
        return {
            "ownedSessionAndGroup": process.pid,
            "leaderExitBeforeCleanup": leader_exit_before,
            "parentReaped": process.poll() is not None,
            "parentReturnCode": process.returncode,
            "activeMembersBefore": active_before,
            "killGroupSent": signal_sent,
            "activeMembersAfter": active_after,
            "residualProcessIds": [row["pid"] for row in after],
            "exitedZombieIds": [row["pid"] for row in after if row["state"] == "Z"],
            "complete": process.poll() is not None and not active_after,
            "completeScope": "parent reaped and no active owned group members; exited zombies are reported separately",
            "noResidualProcessIdsObserved": not after,
        }

    def command(
        self,
        arguments: list[str],
        *,
        limit: int = MIB,
        timeout: float = 30,
        cwd: Path | None = None,
        env: dict | None = None,
        target: Path | None = None,
    ) -> CommandResult:
        if not hasattr(self, "command_receipts"):
            self.command_receipts = []
        record = {
            "program": Path(arguments[0]).name, "startedAt": utc(),
            "timeoutSeconds": timeout, "status": "ERROR",
        }
        self.command_receipts.append(record)
        output = bytearray()
        errors = bytearray()
        total = 0
        output_digest = hashlib.sha256()
        retained_output_bytes = 0
        process = None
        primary_error = None
        output_file = None
        try:
            output_file = exclusive_file(target) if target is not None else None
            process = subprocess.Popen(
                arguments,
                cwd=cwd,
                env=env,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                start_new_session=True,
            )
            record["pid"] = process.pid
            deadline = time.monotonic() + timeout
            with selectors.DefaultSelector() as selector:
                for stream, kind in ((process.stdout, "out"), (process.stderr, "err")):
                    os.set_blocking(stream.fileno(), False)
                    selector.register(stream, selectors.EVENT_READ, kind)
                while selector.get_map():
                    remaining = deadline - time.monotonic()
                    require(remaining > 0, "command-timeout")
                    events = selector.select(min(remaining, 0.2))
                    for key, _ in events:
                        block = os.read(key.fd, 65536)
                        if not block:
                            selector.unregister(key.fileobj)
                            continue
                        if key.data == "err":
                            errors.extend(block)
                            require(len(errors) <= 65536, "command-stderr-limit")
                        else:
                            total += len(block)
                            require(total <= limit, "command-output-limit")
                            output_digest.update(block)
                            retained_output_bytes += len(block)
                            if output_file is None:
                                output.extend(block)
                            else:
                                output_file.write(block)
                code = process.wait(timeout=max(0.01, deadline - time.monotonic()))
            record["exitCode"] = code
            record["status"] = "RETURNED"
            return CommandResult(code, bytes(output), bytes(errors))
        except BaseException as error:
            primary_error = error
            record["error"] = {"type": type(error).__name__, "code": str(error)[:300]}
            raise
        finally:
            cleanup_problem = None
            if process is not None:
                try:
                    cleanup = self.cleanup_process(process)
                    record["cleanup"] = cleanup
                    if not cleanup["complete"]:
                        cleanup_problem = "command-cleanup-incomplete"
                    elif (
                        primary_error is None
                        and cleanup["leaderExitBeforeCleanup"] is not None
                        and cleanup["activeMembersBefore"]
                    ):
                        cleanup_problem = "command-descendant-outlived-parent"
                except Exception as error:
                    record["cleanup"] = {
                        "complete": False, "type": type(error).__name__,
                        "code": str(error)[:300],
                    }
                    cleanup_problem = "command-cleanup-incomplete"
                finally:
                    if process.stdout is not None:
                        process.stdout.close()
                    if process.stderr is not None:
                        process.stderr.close()
            else:
                record["cleanup"] = {"required": False, "complete": True}
            if output_file is not None:
                output_file.close()
            record["stdoutBytesReceived"] = total
            record["stdoutBytesRetained"] = retained_output_bytes
            record["retainedStdoutSha256"] = output_digest.hexdigest()
            record["stderrBytesReceived"] = len(errors)
            record["stderrSha256"] = sha(bytes(errors))
            if primary_error is not None or record.get("exitCode", 0) != 0:
                record["retainedStderrBase64"] = base64.b64encode(bytes(errors[:65536])).decode("ascii")
                record["stderrRetainedCompletely"] = len(errors) <= 65536
            record["finishedAt"] = utc()
            if cleanup_problem is not None:
                record["status"] = "ERROR"
                record["cleanupProblem"] = cleanup_problem
                raise CaptureError(cleanup_problem) from primary_error


def checked(result: CommandResult, code: str) -> bytes:
    require(result.code == 0, code)
    return result.output


class GitSnapshot:
    """Hash actual committed blobs, with lazy fetching and maintenance disabled."""

    def __init__(self, repository: Path, candidate: str, executor: Executor):
        require(COMMIT.fullmatch(candidate) is not None, "candidate-format")
        self.repository = repository
        self.candidate = candidate
        self.executor = executor
        self.process = None
        self.buffer = bytearray()
        self.total = 0
        self.cache: dict[str, dict] = {}
        require(self.head() == candidate, "candidate-head-mismatch")
        raw = self.git(["ls-tree", "-r", "-z", "--full-tree", candidate], 16 * MIB)
        self.tree = {}
        for record in raw.split(b"\0"):
            if not record:
                continue
            metadata, filename = record.split(b"\t", 1)
            mode, kind, object_id = metadata.decode("ascii").split()
            name = filename.decode("utf-8")
            safe_relative(name)
            require(name not in self.tree, "duplicate-git-path")
            self.tree[name] = (mode, kind, object_id)
        require(len(self.tree) <= 100000, "git-tree-size-limit")

    def git(self, arguments: list[str], limit: int = MIB) -> bytes:
        return checked(
            self.executor.command(
                GIT_PREFIX + arguments,
                cwd=self.repository,
                env=GIT_ENV,
                limit=limit,
            ),
            "git-command-failed",
        )

    def head(self) -> str:
        return self.git(["rev-parse", "--verify", "HEAD"]).decode("ascii").strip()

    def _start_batch(self) -> None:
        if self.process is None:
            self.process = subprocess.Popen(
                GIT_PREFIX + ["cat-file", "--batch"],
                cwd=self.repository,
                env=GIT_ENV,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
            os.set_blocking(self.process.stdout.fileno(), False)

    def _read(self, length: int, deadline: float) -> bytes:
        while len(self.buffer) < length:
            remaining = deadline - time.monotonic()
            require(remaining > 0, "git-blob-timeout")
            with selectors.DefaultSelector() as selector:
                selector.register(self.process.stdout, selectors.EVENT_READ)
                require(bool(selector.select(remaining)), "git-blob-timeout")
            block = os.read(self.process.stdout.fileno(), 65536)
            require(bool(block), "git-blob-truncated")
            self.buffer.extend(block)
        data = bytes(self.buffer[:length])
        del self.buffer[:length]
        return data

    def blob(self, relative: str, retain: bool = False) -> dict:
        safe_relative(relative)
        if relative in self.cache and (not retain or "data" in self.cache[relative]):
            return self.cache[relative]
        require(relative in self.tree, "first-party-input-not-committed")
        mode, kind, object_id = self.tree[relative]
        require(mode in ("100644", "100755") and kind == "blob", "git-input-not-regular")
        self._start_batch()
        self.process.stdin.write((object_id + "\n").encode("ascii"))
        self.process.stdin.flush()
        deadline = time.monotonic() + 30
        header = bytearray()
        while not header.endswith(b"\n"):
            require(len(header) < 256, "git-blob-header-limit")
            header.extend(self._read(1, deadline))
        words = header.decode("ascii").strip().split()
        require(
            len(words) == 3 and words[0] == object_id and words[1] == "blob",
            "git-blob-unavailable",
        )
        size = int(words[2])
        require(0 <= size <= MAX_BLOB, "git-blob-size-limit")
        self.total += size
        require(self.total <= MAX_SOURCE_BYTES, "git-source-total-limit")
        digest = hashlib.sha256()
        content = bytearray()
        remaining = size
        while remaining:
            block = self._read(min(remaining, 65536), deadline)
            digest.update(block)
            if retain:
                content.extend(block)
            remaining -= len(block)
        require(self._read(1, deadline) == b"\n", "git-blob-separator")
        result = {"bytes": size, "sha256": digest.hexdigest(), "gitBlob": object_id}
        if retain:
            result["data"] = bytes(content)
        self.cache[relative] = result
        return result

    def working_hash(self, relative: str) -> dict:
        with open_regular(self.repository, relative) as (source, before):
            require(before.st_size <= MAX_BLOB, "working-source-size-limit")
            digest = hashlib.sha256()
            length = 0
            while True:
                block = source.read(65536)
                if not block:
                    break
                length += len(block)
                require(length <= MAX_BLOB, "working-source-size-limit")
                digest.update(block)
            require(length == before.st_size, "working-source-size-changed")
            return {"bytes": length, "sha256": digest.hexdigest()}

    def confirm(self, relative: str, expected: str) -> dict:
        committed = self.blob(relative)
        require(committed["sha256"] == expected, "candidate-source-hash-mismatch")
        require(self.working_hash(relative)["sha256"] == expected, "working-source-hash-mismatch")
        return {"path": relative, **committed}

    @staticmethod
    def style_input(path: str) -> bool:
        if not path.startswith(("extensions/src/", "packages/web/src/")):
            return False
        parts = path.split("/")
        return (
            STYLE_EXTENSION.search(path) is not None
            and all(not part.startswith(".") and part not in ("node_modules", "dist") for part in parts[:-1])
        )

    def verify_source(self, artifact: dict, registry: dict) -> dict:
        first_party = {}
        dependency_count = 0
        for entry in artifact["source"]:
            path = entry["path"]
            if "node_modules" in path.split("/") and path not in self.tree:
                dependency_count += 1
            else:
                safe_relative(path)
                require(path != MANIFEST, "manifest-source-cycle")
                first_party[path] = entry["sha256"]
        expected_style = {
            name for name, record in self.tree.items()
            if self.style_input(name) and record[0] in ("100644", "100755")
        }
        require(expected_style <= first_party.keys(), "candidate-style-input-omitted")
        untracked = self.git(
            ["ls-files", "--others", "-z", "--", "extensions/src", "packages/web/src"],
            8 * MIB,
        )
        require(
            not any(
                self.style_input(name.decode("utf-8"))
                for name in untracked.split(b"\0") if name
            ),
            "uncommitted-style-input",
        )
        rows = [self.confirm(name, expected) for name, expected in first_party.items()]
        builder = self.confirm(BUILDER, artifact["toolchain"]["buildScriptSha256"])
        lock = self.confirm(LOCKFILE, artifact["toolchain"]["lockfileSha256"])
        library = self.confirm(LIBRARY, registry["librarySourceSha256"])
        return {
            "firstPartyInputsVerified": len(rows),
            "firstPartyInputs": rows,
            "candidateStyleInventory": len(expected_style),
            "dependencyInputLabelsPreserved": dependency_count,
            "dependencyPayloadsIndependentlyVerified": False,
            "intrinsicResourcePayloadsIndependentlyVerified": False,
            "builder": builder,
            "lockfile": lock,
            "library": library,
        }

    def finish(self, source_paths: list[str]) -> str:
        head = self.head()
        require(head == self.candidate, "candidate-head-changed")
        changed = self.git(
            ["diff", "--name-only", "-z", "--no-ext-diff", "--no-textconv",
             self.candidate, "--", BUILDER, LOCKFILE, LIBRARY, *source_paths],
            8 * MIB,
        )
        require(changed == b"", "working-source-changed-after-verification")
        return head

    def close(self) -> None:
        self.batch_cleanup = {"required": False, "complete": True}
        if self.process is not None:
            process = self.process
            self.process = None
            try:
                process.stdin.close()
                process.wait(timeout=5)
                require(process.returncode == 0, "git-batch-exit")
            finally:
                try:
                    self.batch_cleanup = self.executor.cleanup_process(process)
                    require(self.batch_cleanup["complete"], "git-batch-cleanup-incomplete")
                finally:
                    process.stdout.close()


def strict_json(data: bytes) -> object:
    def pairs(values):
        result = {}
        for key, value in values:
            require(key not in result, "duplicate-json-key")
            result[key] = value
        return result

    def invalid_constant(_value):
        raise CaptureError("non-finite-json")

    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=pairs, parse_constant=invalid_constant)
    except (UnicodeError, ValueError, RecursionError) as error:
        raise CaptureError("invalid-json") from error


def compact_builder_json(data: bytes) -> bytes:
    """Remove only JSON whitespace outside strings; preserve order/number bytes.

    The builder emits both pretty and compact JSON.stringify of the same value.
    This is its compact-byte contract, not RFC canonicalization or normalization.
    """
    strict_json(data)
    output = bytearray()
    inside = False
    escaped = False
    for value in data:
        if inside:
            output.append(value)
            if escaped:
                escaped = False
            elif value == 92:
                escaped = True
            elif value == 34:
                inside = False
        elif value == 34:
            inside = True
            output.append(value)
        elif value not in (9, 10, 13, 32):
            output.append(value)
    return bytes(output)


def exact_keys(value: object, names: set[str], code: str) -> dict:
    require(isinstance(value, dict) and set(value) == names, code)
    return value


def digest_value(value: object) -> bool:
    return isinstance(value, str) and SHA256.fullmatch(value) is not None


def verify_bundle(raw: dict[str, bytes], snapshot: GitSnapshot, committed_pin: bytes) -> dict:
    require(set(raw) == set(RAW_PATHS), "six-files-required")
    manifest = exact_keys(
        strict_json(raw["application-preview-build.json"]),
        {"format", "available", "files", "pins"}, "manifest-shape",
    )
    artifact = exact_keys(
        strict_json(raw["artifact.json"]),
        {"format", "files", "source", "resources", "toolchain"}, "artifact-shape",
    )
    registry = exact_keys(
        strict_json(raw["registry.json"]),
        {"id", "version", "librarySourceSha256", "sourceThemes"}, "registry-shape",
    )
    verification = exact_keys(
        strict_json(raw["verification.json"]),
        {"format", "mode", "verifiedManifest", "manifestSha256", "artifactSha256",
         "registrySha256", "files", "inputFiles", "generatedSourceChanged",
         "liveAuthorityInputs", "productionChanged"}, "verification-shape",
    )
    require(manifest["format"] == "tadazz-application-preview-build" and manifest["available"] is True, "manifest-format")
    require(artifact["format"] == "tadazz-first-party-application-renderer", "artifact-format")
    require(verification["format"] == "tadazz-application-preview-verification", "verification-format")
    require(registry["id"] == "tadazz-native-application" and registry["version"] == "1.0.0", "registry-identity")
    require(digest_value(registry["librarySourceSha256"]), "registry-library-hash")
    files = [
        {"name": name, "bytes": len(raw[name]), "sha256": sha(raw[name])}
        for name in ("renderer.mjs", "renderer.css")
    ]
    for obj in (manifest, artifact, verification):
        require(obj["files"] == files, "renderer-file-mismatch")
    for field, name in (
        ("manifestSha256", "application-preview-build.json"),
        ("artifactSha256", "artifact.json"),
        ("registrySha256", "registry.json"),
    ):
        require(verification[field] == sha(raw[name]), "verification-raw-hash-mismatch")
    mode = verification["mode"]
    require(mode in ("verify-manifest", "generate-manifest"), "verification-mode")
    require(type(verification["verifiedManifest"]) is bool and type(verification["generatedSourceChanged"]) is bool, "verification-flag-type")
    require(verification["verifiedManifest"] is (mode == "verify-manifest"), "verification-mode-flags")
    require(verification["productionChanged"] is False and verification["liveAuthorityInputs"] == [], "verification-authority")
    matches_committed = raw["application-preview-build.json"] == committed_pin
    if mode == "verify-manifest":
        require(verification["generatedSourceChanged"] is False and matches_committed, "strict-manifest-baseline")
        original = strict_json(committed_pin)
        require(isinstance(original, dict) and original.get("available") is True, "committed-pin-unavailable")
    toolchain = exact_keys(
        artifact["toolchain"], {"node", "lockfileSha256", "buildScriptSha256"},
        "toolchain-shape",
    )
    require(isinstance(toolchain["node"], str) and re.fullmatch(r"v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", toolchain["node"]) is not None, "toolchain-node")
    require(digest_value(toolchain["lockfileSha256"]) and digest_value(toolchain["buildScriptSha256"]), "toolchain-hashes")
    source = artifact["source"]
    require(isinstance(source, list) and 0 < len(source) <= 20000, "input-inventory-size")
    require(type(verification["inputFiles"]) is int and verification["inputFiles"] == len(source), "input-inventory-count")
    paths = set()
    for entry in source:
        exact_keys(entry, {"path", "sha256"}, "source-entry-shape")
        path = entry["path"]
        require(isinstance(path, str) and 0 < len(path) <= 2048 and "\x00" not in path and "\\" not in path, "source-label")
        require(path not in paths and digest_value(entry["sha256"]), "source-entry-duplicate-or-hash")
        paths.add(path)
    require(isinstance(artifact["resources"], list) and len(artifact["resources"]) <= 10000, "resource-inventory")
    resource_urls = set()
    for resource in artifact["resources"]:
        exact_keys(resource, {"url", "bytes", "sha256", "rights", "provenance"}, "resource-entry-shape")
        url = resource["url"]
        require(isinstance(url, str) and url.startswith(("/tadazz-show/", "/sounds/")), "resource-url")
        safe_relative(url[1:])
        require(url not in resource_urls, "resource-duplicate")
        require(type(resource["bytes"]) is int and resource["bytes"] > 0 and digest_value(resource["sha256"]), "resource-hash")
        resource_urls.add(url)
    themes = registry["sourceThemes"]
    require(isinstance(themes, list) and 0 < len(themes) <= 256, "registry-themes")
    seen_themes = set()
    renderers = []
    for theme in themes:
        require(isinstance(theme, dict), "registry-theme-shape")
        theme_id = (theme.get("id"), theme.get("version"))
        require(all(isinstance(value, str) and value for value in theme_id) and theme_id not in seen_themes, "registry-theme-identity")
        seen_themes.add(theme_id)
        renderer = theme.get("rendererId")
        require(renderer in RENDERERS, "registry-renderer")
        if renderer not in renderers:
            renderers.append(renderer)
    require(set(renderers) == RENDERERS, "three-renderers-required")
    pins = [
        {
            "portVersion": 3, "identityRuleVersion": 2,
            "registry": {"id": registry["id"], "version": registry["version"]},
            "registrySha256": sha(compact_builder_json(raw["registry.json"])),
            "renderer": {"id": renderer, "version": "1.0.0"},
            "rendererBuildSha256": sha(compact_builder_json(raw["artifact.json"])),
        }
        for renderer in renderers
    ]
    require(manifest["pins"] == pins, "three-canonical-pins-mismatch")
    sources = snapshot.verify_source(artifact, registry)
    return {
        "mode": mode,
        "qualification": "generation-evidence-only" if mode == "generate-manifest" else "verified-manifest-evidence-only",
        "strictStagingAdmission": False,
        "independentReproductionExecuted": False,
        "productAcceptance": False,
        "matchesCommittedManifest": matches_committed,
        "builderGeneratedSourceChanged": verification["generatedSourceChanged"],
        "toolchainVerbatim": toolchain,
        "files": files,
        "pinCount": len(pins),
        "inputFiles": len(source),
        "source": sources,
    }


class DockerCollector:
    """Copy from one owned, never-started immutable-image container only."""

    def __init__(self, image: str, candidate: str, executor: Executor):
        require(IMAGE.fullmatch(image) is not None, "immutable-image-required")
        self.image = image
        self.candidate = candidate
        self.executor = executor
        self.nonce = uuid.uuid4().hex
        self.name = "tql-preview-capture-" + self.nonce
        self.container_id = None
        self.create_attempted = False
        self.copy_count = 0
        self.receipt = {
            "requestedImageId": image, "name": self.name, "nonce": self.nonce,
            "containerStarted": False, "copyCommands": 0, "failedTransfers": [],
            "parentImageSymlinksIndependentlyInspected": False,
        }

    def docker(self, arguments: list[str], **options) -> CommandResult:
        return self.executor.command(["docker"] + arguments, **options)

    def inspect_container(self, identity_value: str) -> dict:
        # Project only safe ownership fields, never image environment/secrets.
        template = (
            '{"Id":{{json .Id}},"Name":{{json .Name}},"Image":{{json .Image}},'
            '"State":{{json .State}},"ReadonlyRootfs":{{json .HostConfig.ReadonlyRootfs}},'
            '"NetworkMode":{{json .HostConfig.NetworkMode}},"Mounts":{{json .Mounts}},'
            '"Capture":{{json (index .Config.Labels "' + LABEL + '")}},'
            '"Candidate":{{json (index .Config.Labels "' + LABEL + '.candidate")}}}'
        )
        value = strict_json(checked(
            self.docker(["container", "inspect", "--format", template, identity_value]),
            "container-inspect-failed",
        ))
        require(isinstance(value, dict), "container-inspect-shape")
        return value

    def check_owned_created(self, value: dict) -> None:
        require(isinstance(value.get("Id"), str) and SHA256.fullmatch(value["Id"]) is not None, "container-id-format")
        if self.container_id is not None:
            require(value["Id"] == self.container_id, "container-id-mismatch")
        require(value.get("Name") == "/" + self.name and value.get("Image") == self.image, "container-identity")
        require(value.get("Capture") == self.nonce and value.get("Candidate") == self.candidate, "container-ownership")
        state = value.get("State")
        require(isinstance(state, dict) and state.get("Status") == "created" and state.get("Running") is False and state.get("Pid") == 0, "container-not-never-started")
        require(value.get("ReadonlyRootfs") is True and value.get("NetworkMode") == "none" and value.get("Mounts") == [], "container-isolation")

    def prepare(self) -> None:
        template = (
            '{"Id":{{json .Id}},"Revision":{{json (index .Config.Labels "'
            + REVISION_LABEL + '")}},"Volumes":{{json (index .Config "Volumes")}},'
            '"Os":{{json .Os}},"Architecture":{{json .Architecture}}}'
        )
        image = strict_json(checked(
            self.docker(["image", "inspect", "--format", template, self.image]),
            "image-inspect-failed",
        ))
        require(isinstance(image, dict) and image.get("Id") == self.image and image.get("Revision") == self.candidate, "image-candidate-mismatch")
        require(image.get("Volumes") in (None, {}), "image-declared-volumes")
        self.receipt["image"] = image
        self.create_attempted = True
        result = self.docker([
            "create", "--name", self.name, "--network", "none", "--read-only",
            "--label", LABEL + "=" + self.nonce,
            "--label", LABEL + ".candidate=" + self.candidate,
            "--entrypoint", "/bin/false", self.image,
        ])
        response = checked(result, "container-create-failed").decode("ascii").strip()
        require(SHA256.fullmatch(response) is not None, "container-create-id")
        self.container_id = response
        self.receipt["containerId"] = response
        self.check_owned_created(self.inspect_container(response))

    def copy(self, relative: str, target: Path, limit: int) -> dict:
        require(relative in RAW_PATHS.values(), "image-copy-path")
        require(self.container_id is not None, "container-not-created")
        self.check_owned_created(self.inspect_container(self.container_id))
        spool = target.parent / (".docker-cp-" + uuid.uuid4().hex + ".tar")
        self.copy_count += 1
        self.receipt["copyCommands"] = self.copy_count
        transfer_complete = False
        try:
            result = self.docker(
                ["cp", self.container_id + ":" + IMAGE_ROOT + "/" + relative, "-"],
                limit=limit + MIB, timeout=30, target=spool,
            )
            checked(result, "docker-copy-failed")
            with open_regular(spool.parent, spool.name) as (stream, _):
                with tarfile.open(fileobj=stream, mode="r|") as archive:
                    member = archive.next()
                    require(member is not None, "docker-copy-empty")
                    require(
                        member.name in (target.name, "./" + target.name)
                        and member.isfile() and not member.issym()
                        and not member.islnk() and not member.sparse
                        and set(member.pax_headers) <= {"mtime", "atime", "ctime"}
                        and all(
                            isinstance(value, str) and len(value) <= 64
                            and re.fullmatch(r"-?\d+(?:\.\d+)?", value) is not None
                            for value in member.pax_headers.values()
                        ),
                        "docker-copy-member",
                    )
                    require(0 < member.size <= limit, "file-size-limit")
                    payload = archive.extractfile(member)
                    require(payload is not None, "docker-copy-no-payload")
                    with payload, exclusive_file(target) as output:
                        captured = copy_stream(payload, output, limit)
                    require(captured["bytes"] == member.size, "docker-copy-truncated")
                    require(archive.next() is None, "docker-copy-extra-member")
            transfer_complete = True
            return captured
        finally:
            if spool.exists():
                if transfer_complete:
                    spool.unlink()
                else:
                    failed_directory = target.parent.parent / "failed-transport"
                    if not failed_directory.exists():
                        private_directory(failed_directory)
                    retained = failed_directory / ("copy-" + str(self.copy_count) + ".tar")
                    require(not retained.exists() and not retained.is_symlink(), "failed-transport-already-exists")
                    spool.rename(retained)
                    retained.chmod(0o600)
                    with open_regular(retained.parent, retained.name) as (source, before):
                        require(before.st_size <= limit + MIB, "failed-transport-size-limit")
                        digest = hashlib.sha256()
                        length = 0
                        while True:
                            block = source.read(65536)
                            if not block:
                                break
                            length += len(block)
                            digest.update(block)
                        require(length == before.st_size, "failed-transport-size-changed")
                    self.receipt["failedTransfers"].append({
                        "name": "failed-transport/" + retained.name,
                        "bytes": length, "sha256": digest.hexdigest(),
                        "sourcePath": relative, "transferComplete": False,
                        "scope": "bounded bytes retained from failed Docker cp; not an admitted payload",
                    })

    def cleanup(self) -> dict:
        if not self.create_attempted:
            return {"required": False, "complete": True, "removed": False}
        identity_value = self.container_id or self.name
        value = self.inspect_container(identity_value)
        self.check_owned_created(value)
        self.container_id = value["Id"]
        removed = checked(
            self.docker(["container", "rm", self.container_id]), "container-remove-failed"
        ).decode("ascii").strip()
        require(removed == self.container_id, "container-remove-receipt")
        found = checked(
            self.docker(["container", "ls", "-aq", "--no-trunc", "--filter", "id=" + self.container_id]),
            "container-absence-query-failed",
        )
        require(found.strip() == b"", "container-remains")
        return {"required": True, "complete": True, "removed": True, "containerId": self.container_id}


def capture(repository: Path, candidate: str, destination: Path, image: str | None = None, executor: Executor | None = None) -> dict:
    executor = executor or Executor()
    snapshot = None
    collector = None
    receipt = {
        "format": "tadazz-application-preview-custody-v1",
        "candidateCommit": candidate,
        "captureKind": "immutable-image" if image is not None else "local-tree",
        "startedAt": utc(),
        "status": "ERROR",
        "files": [],
        "errors": [],
        "cleanup": {"required": False, "complete": True},
        "scope": {
            "rawFileCountRequired": 6,
            "buildExecuted": False,
            "rendererExecuted": False,
            "strictStagingAdmission": False,
            "crossEnvironmentReproduction": False,
            "privateEncryptedCustodyRequired": True,
        },
    }
    private_directory(destination)
    try:
        import sys

        helper_bytes = read_regular(Path(__file__).absolute().parent, Path(__file__).name, MIB)
        receipt["captureTool"] = {
            "name": Path(__file__).name,
            "version": 1,
            "sha256": sha(helper_bytes),
            "bytes": len(helper_bytes),
            "pythonVersion": sys.version.split()[0],
            "pythonOptimization": sys.flags.optimize,
        }
        private_directory(destination / "raw")
        snapshot = GitSnapshot(repository, candidate, executor)
        receipt["headBefore"] = snapshot.head()
        original = snapshot.blob(MANIFEST, retain=True)
        receipt["committedManifest"] = {
            "path": MANIFEST,
            "sha256": original["sha256"],
            "bytes": original["bytes"],
            "gitBlob": original["gitBlob"],
            "originalBytesBase64": base64.b64encode(original["data"]).decode("ascii"),
        }
        if image is not None:
            collector = DockerCollector(image, candidate, executor)
            collector.prepare()
        total = 0
        for name, relative in RAW_PATHS.items():
            target = destination / "raw" / name
            if collector is None:
                result = copy_local(repository, relative, target, RAW_LIMITS[name])
            else:
                result = collector.copy(relative, target, RAW_LIMITS[name])
            total += result["bytes"]
            require(total <= MAX_TOTAL, "capture-total-limit")
            receipt["files"].append({"name": name, "sourcePath": relative, **result})
        raw = {
            name: read_regular(destination / "raw", name, RAW_LIMITS[name])
            for name in RAW_PATHS
        }
        receipt["validation"] = verify_bundle(raw, snapshot, original["data"])
        if collector is not None:
            require(collector.copy_count == 6, "six-copy-commands-required")
        if collector is None:
            for item in receipt["files"]:
                with open_regular(repository, item["sourcePath"]) as (_, current):
                    require(list(identity(current)) == item["sourceIdentity"], "raw-source-changed-after-capture")
        source_paths = [
            row["path"] for row in receipt["validation"]["source"]["firstPartyInputs"]
        ]
        receipt["headAfter"] = snapshot.finish(source_paths)
        receipt["sourceHeadUnchanged"] = True
        receipt["status"] = "COMPLETE"
    except Exception as error:
        receipt["errors"].append({"stage": "capture-or-validation", "type": type(error).__name__, "code": str(error)[:300]})
    finally:
        if collector is not None:
            receipt["imageCapture"] = collector.receipt
            try:
                receipt["cleanup"] = collector.cleanup()
            except Exception as error:
                receipt["cleanup"] = {"required": collector.create_attempted, "complete": False, "removed": False}
                receipt["errors"].append({"stage": "image-cleanup", "type": type(error).__name__, "code": str(error)[:300]})
        if snapshot is not None:
            try:
                snapshot.close()
            except Exception as error:
                receipt["errors"].append({"stage": "git-cleanup", "type": type(error).__name__, "code": str(error)[:300]})
        receipt["commandExecutions"] = getattr(executor, "command_receipts", [])
        receipt["gitBatchCleanup"] = getattr(snapshot, "batch_cleanup", {"required": False, "complete": True})
        if receipt["errors"] or not receipt["cleanup"]["complete"]:
            receipt["status"] = "ERROR"
        receipt["finishedAt"] = utc()
        receipt["capturedBytes"] = sum(item["bytes"] for item in receipt["files"])
        # Closed partial payloads remain private; enumerate them without assuming
        # they are admitted original files. Never overwrite a prior receipt.
        try:
            with contextlib.closing(os.scandir(destination / "raw")) as entries:
                receipt["retainedRawNames"] = sorted(entry.name for entry in entries)
        except Exception as error:
            receipt["retainedRawNames"] = None
            receipt["status"] = "ERROR"
            receipt["errors"].append({"stage": "partial-file-inventory", "type": type(error).__name__, "code": str(error)[:300]})
        write_json_exclusive(destination / "receipt.json", receipt)
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo-root", type=Path, required=True)
    parser.add_argument("--candidate", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--image")
    args = parser.parse_args()
    receipt = capture(args.repo_root, args.candidate, args.output, args.image)
    print(json.dumps({
        "status": receipt["status"],
        "fileCount": len(receipt["files"]),
        "candidateCommit": receipt["candidateCommit"],
        "strictStagingAdmission": False,
        "receiptSha256": sha(read_regular(args.output, "receipt.json", 16 * MIB)),
    }))
    return 0 if receipt["status"] == "COMPLETE" else 1


if __name__ == "__main__":
    raise SystemExit(main())
