"""Read a fixed public Git tree; do not import or execute repository code."""

import hashlib
import json
import os
from pathlib import Path
import re
import resource
import selectors
import signal
import stat
import subprocess
import sys
import time


BASE = "7c54e5a46b4906a2cd5fb4090b4010c78cc10dab"
BASE_TREE = "7c2acb12693fbdb34252f35a6a26db23ba772250"
BRANCH = "refs/heads/recovery/tadazz-legacy-factory-index-20261213-45bfb9f5"
CONTROLS = (
    ".github/workflows/legacy-factory-reference-index.yml",
    "scripts/qa/legacy_factory_reference_index.py",
)
TERMS = ("@qa/legacy-factory", "legacy-factory-2fa")
MIB = 1024 * 1024
BOUNDS = {
    "readerWallSeconds": 90,
    "externalWallSeconds": 120,
    "externalKillGraceSeconds": 5,
    "gitWallSeconds": 45,
    "gitCpuSeconds": 45,
    "readerCpuSeconds": 60,
    "addressSpaceBytes": 1024 * MIB,
    "fileDescriptors": 64,
    "perFileBytes": 16 * MIB,
    "treeStdoutBytes": 8 * MIB,
    "grepStdoutBytes": 2 * MIB,
    "commandStderrBytes": 64 * 1024,
    "treeEntries": 30000,
    "matchingFiles": 256,
    "matchingFileBytes": MIB,
    "matchingBodiesBytes": 16 * MIB,
    "artifactFiles": 1024,
    "artifactBytes": 64 * MIB,
}
GIT_ENV = {
    "PATH": "/usr/bin:/bin",
    "LANG": "C",
    "LC_ALL": "C",
    "TZ": "UTC",
    "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_CONFIG_GLOBAL": "/dev/null",
    "GIT_ATTR_NOSYSTEM": "1",
    "GIT_NO_REPLACE_OBJECTS": "1",
    "GIT_NO_LAZY_FETCH": "1",
    "GIT_TERMINAL_PROMPT": "0",
    "GIT_OPTIONAL_LOCKS": "0",
}
GIT = [
    "/usr/bin/git", "--no-pager",
    "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null",
    "-c", "core.attributesFile=/dev/null", "-c", "submodule.recurse=false",
    "-c", "grep.fallbackToNoIndex=false", "-c", "grep.threads=1",
    "-c", "gc.auto=0", "-c", "maintenance.auto=false",
    "-c", "core.packedGitWindowSize=32m", "-c", "core.packedGitLimit=128m",
]


def require(condition, code):
    if not condition:
        raise RuntimeError(code)


def digest(body, kind=None):
    value = {"bytes": len(body), "sha256": hashlib.sha256(body).hexdigest()}
    if kind:
        prefix = kind.encode("ascii") + b" " + str(len(body)).encode("ascii") + b"\0"
        value["gitObject"] = hashlib.sha1(prefix + body).hexdigest()
    return value


def closed_group(pid):
    try:
        os.killpg(pid, 0)
    except ProcessLookupError:
        return True
    return False


def child_limits():
    resource.setrlimit(resource.RLIMIT_CPU, (45, 45))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


class Census:
    def __init__(self, workspace, output):
        self.workspace = workspace
        self.output = output
        self.deadline = time.monotonic() + BOUNDS["readerWallSeconds"]
        self.commands = []
        self.total = 0

    def put(self, name, body):
        require("/" not in name and name not in ("", ".", ".."), "BAD_MEMBER_NAME")
        require(len(body) <= BOUNDS["perFileBytes"], "MEMBER_LIMIT")
        require(self.total + len(body) <= BOUNDS["artifactBytes"], "ARTIFACT_LIMIT")
        fd = os.open(self.output / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "wb") as stream:
            stream.write(body)
        self.total += len(body)

    def json(self, name, value):
        self.put(name, (json.dumps(value, ensure_ascii=True, indent=2) + "\n").encode("ascii"))

    def run(self, arguments, cap=32768, allowed=(0,), output_name=None):
        require(time.monotonic() < self.deadline, "READER_WALL_LIMIT")
        number = len(self.commands) + 1
        record = {
            "number": number, "argv": GIT + arguments,
            "stdout": output_name or f"COMMAND-{number:03d}.stdout",
            "stderr": f"COMMAND-{number:03d}.stderr", "allowedExitCodes": list(allowed),
            "stdoutLimit": cap, "stderrLimit": BOUNDS["commandStderrBytes"],
            "returnCode": None, "stopReason": None, "naturalCompletion": False,
            "ownedProcessGroupAbsent": False,
        }
        self.commands.append(record)
        buffers = {"stdout": bytearray(), "stderr": bytearray()}
        limits = {"stdout": cap, "stderr": BOUNDS["commandStderrBytes"]}
        observed = {"stdout": 0, "stderr": 0}
        start = time.monotonic()
        end = min(self.deadline, start + BOUNDS["gitWallSeconds"])
        process = None
        selector = selectors.DefaultSelector()
        try:
            process = subprocess.Popen(
                record["argv"], cwd=self.workspace, env=GIT_ENV,
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                start_new_session=True, preexec_fn=child_limits,
            )
            record["pid"] = process.pid
            for name in buffers:
                selector.register(getattr(process, name), selectors.EVENT_READ, name)
            while selector.get_map():
                if time.monotonic() >= end:
                    record["stopReason"] = "WALL_LIMIT"
                    break
                for key, _ in selector.select(min(0.1, max(0, end - time.monotonic()))):
                    data = os.read(key.fileobj.fileno(), 65536)
                    if not data:
                        selector.unregister(key.fileobj)
                        continue
                    name = key.data
                    observed[name] += len(data)
                    remaining = limits[name] - len(buffers[name])
                    buffers[name].extend(data[:remaining])
                    if len(data) > remaining:
                        record["stopReason"] = name.upper() + "_LIMIT"
                        break
                if record["stopReason"]:
                    break
            if record["stopReason"]:
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            try:
                record["returnCode"] = process.wait(timeout=max(0.01, min(5, end - time.monotonic())))
            except subprocess.TimeoutExpired:
                record["stopReason"] = record["stopReason"] or "WAIT_LIMIT"
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                record["returnCode"] = process.wait(timeout=5)
            record["ownedProcessGroupAbsent"] = closed_group(process.pid)
            record["naturalCompletion"] = (
                record["stopReason"] is None and record["returnCode"] >= 0
                and record["ownedProcessGroupAbsent"]
            )
        finally:
            if process is not None:
                if process.poll() is None or not closed_group(process.pid):
                    try:
                        os.killpg(process.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    process.wait(timeout=5)
                record["ownedProcessGroupAbsent"] = closed_group(process.pid)
                for name in buffers:
                    getattr(process, name).close()
            selector.close()
            record["elapsedSeconds"] = round(time.monotonic() - start, 6)
            record["observedBytesAtLeast"] = observed
            for name, body in buffers.items():
                self.put(record[name], bytes(body))
                record[name + "Pin"] = digest(body)
        require(record["naturalCompletion"], "COMMAND_NOT_NATURALLY_CLOSED")
        require(record["returnCode"] in allowed, "GIT_COMMAND_FAILED")
        return bytes(buffers["stdout"]), record

    def inventory(self):
        members = []
        total = 0
        for entry in sorted(os.scandir(self.output), key=lambda item: item.name):
            if entry.name in ("INDEX.json", "INDEX.sha256"):
                continue
            fd = os.open(entry.path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, "rb") as stream:
                metadata = os.fstat(stream.fileno())
                require(stat.S_ISREG(metadata.st_mode) and metadata.st_nlink == 1, "NONREGULAR_MEMBER")
                require(metadata.st_uid == os.getuid() and stat.S_IMODE(metadata.st_mode) == 0o600, "MEMBER_OWNER_MODE")
                require(metadata.st_size <= BOUNDS["perFileBytes"], "MEMBER_SIZE")
                body = stream.read(BOUNDS["perFileBytes"] + 1)
                require(len(body) == metadata.st_size, "MEMBER_READ_CHANGED")
            members.append({"name": entry.name, **digest(body), "mode": "0600"})
            total += len(body)
            require(len(members) <= BOUNDS["artifactFiles"] and total <= BOUNDS["artifactBytes"], "INVENTORY_LIMIT")
        return members


def commit_header(body, expected):
    require(digest(body, "commit")["gitObject"] == expected, "COMMIT_OBJECT_MISMATCH")
    header = body.split(b"\n\n", 1)[0].splitlines()
    trees = [line[5:].decode("ascii") for line in header if line.startswith(b"tree ")]
    parents = [line[7:].decode("ascii") for line in header if line.startswith(b"parent ")]
    require(len(trees) == 1, "COMMIT_TREE_COUNT")
    return trees[0], parents


def tree_rows(body):
    require(body.endswith(b"\0"), "TREE_NOT_NUL_TERMINATED")
    entries = {}
    for line in body[:-1].split(b"\0"):
        fields, raw_path = line.split(b"\t", 1)
        mode, kind, oid, size = fields.split()
        path = raw_path.decode("utf-8")
        require(path and len(raw_path) <= 4096 and path not in entries, "TREE_PATH_LIMIT_OR_DUPLICATE")
        require(re.fullmatch(b"[0-9a-f]{40}", oid), "TREE_OBJECT_ID")
        entries[path] = {"path": path, "mode": mode.decode(), "type": kind.decode(),
                         "gitBlob": oid.decode(), "bytes": None if size == b"-" else int(size)}
        require(len(entries) <= BOUNDS["treeEntries"], "TREE_ENTRY_LIMIT")
    return entries


def record_pack_metadata(census):
    record = {
        "schema": "application-scope-git-pack-metadata-v1",
        "beforeCommandNumber": len(census.commands) + 1,
        "readerPid": os.getpid(),
        "readerEffectiveLimits": {
            "RLIMIT_AS": list(resource.getrlimit(resource.RLIMIT_AS)),
            "RLIMIT_DATA": list(resource.getrlimit(resource.RLIMIT_DATA)),
        },
        "gitLimitEvidence": "Git inherits these reader limits through Popen; child_limits changes only CPU/CORE. Git child AS/DATA are not separately measured.",
        "commandLineMappingSettings": {"core.packedGitWindowSize": "32m", "core.packedGitLimit": "128m"},
        "packDirectory": ".git/objects/pack", "directoryEntryLimit": 256,
        "directoryEntriesObserved": 0, "otherEntryCount": 0,
        "files": [], "contentsRead": False, "metadataComplete": False, "errorCode": None,
    }
    descriptors = []
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    try:
        descriptors.append(os.open(census.workspace / ".git", flags))
        descriptors.append(os.open("objects", flags, dir_fd=descriptors[-1]))
        descriptors.append(os.open("pack", flags, dir_fd=descriptors[-1]))
        with os.scandir(descriptors[-1]) as entries:
            for entry in entries:
                record["directoryEntriesObserved"] += 1
                require(record["directoryEntriesObserved"] <= 256, "PACK_METADATA_ENTRY_LIMIT")
                if not entry.name.endswith((".pack", ".idx")):
                    record["otherEntryCount"] += 1
                    continue
                require(re.fullmatch(r"pack-[0-9a-f]{40}\.(pack|idx)", entry.name), "PACK_METADATA_NAME")
                item = entry.stat(follow_symlinks=False)
                require(stat.S_ISREG(item.st_mode), "PACK_METADATA_REGULAR_FILE_REQUIRED")
                record["files"].append({
                    "name": entry.name, "bytes": item.st_size,
                    "device": item.st_dev, "inode": item.st_ino,
                    "mode": format(stat.S_IMODE(item.st_mode), "04o"),
                    "nlink": item.st_nlink,
                    "mtimeNs": str(item.st_mtime_ns), "ctimeNs": str(item.st_ctime_ns),
                })
        record["files"].sort(key=lambda item: item["name"])
        record["metadataComplete"] = True
    except Exception as error:
        record["errorCode"] = str(error) if isinstance(error, RuntimeError) else type(error).__name__
    finally:
        for descriptor in reversed(descriptors):
            try:
                os.close(descriptor)
            except OSError:
                record["metadataComplete"] = False
                record["errorCode"] = "PACK_METADATA_DESCRIPTOR_CLOSE_FAILED"
    census.json("PACK-METADATA.json", record)
    require(record["metadataComplete"], "PACK_METADATA_INCOMPLETE")


def collect(census, head):
    version, _ = census.run(["--version"])
    actual_head, _ = census.run(["rev-parse", "--verify", "HEAD"])
    require(actual_head == (head + "\n").encode("ascii"), "CHECKOUT_HEAD_MISMATCH")
    record_pack_metadata(census)
    base_body, _ = census.run(["cat-file", "commit", BASE])
    require(commit_header(base_body, BASE)[0] == BASE_TREE, "BASE_TREE_MISMATCH")
    head_body, _ = census.run(["cat-file", "commit", head])
    head_tree, parents = commit_header(head_body, head)
    require(parents == [BASE], "SOLE_PARENT_MISMATCH")
    delta, _ = census.run(["diff-tree", "--no-commit-id", "--no-renames", "--raw", "--no-abbrev", "-r", "-z", BASE, head])
    fields = delta.split(b"\0")
    require(fields[-1] == b"" and len(fields) == 5, "TWO_ADDITIONS_REQUIRED")
    additions = {}
    for header, raw_path in zip(fields[0:-1:2], fields[1:-1:2]):
        old_mode, new_mode, old_oid, new_oid, status = header.split()
        require((old_mode, new_mode, old_oid, status) == (b":000000", b"100644", b"0" * 40, b"A"), "REGULAR_ADDITIONS_REQUIRED")
        path = raw_path.decode("utf-8")
        require(path not in additions and re.fullmatch(b"[0-9a-f]{40}", new_oid), "CONTROL_DELTA_FORMAT")
        additions[path] = new_oid.decode("ascii")
    require(sorted(additions) == list(CONTROLS), "CONTROL_ONLY_DELTA_REQUIRED")
    control_pins = []
    for path in CONTROLS:
        body, _ = census.run(["cat-file", "blob", head + ":" + path], cap=MIB)
        fd = os.open(census.workspace / path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as stream:
            st = os.fstat(stream.fileno())
            require(stat.S_ISREG(st.st_mode) and st.st_size <= MIB, "CONTROL_FILE_TYPE_SIZE")
            require(stream.read(MIB + 1) == body, "CHECKOUT_CONTROL_BODY_MISMATCH")
        pin = digest(body, "blob")
        require(pin["gitObject"] == additions[path], "CONTROL_OBJECT_MISMATCH")
        control_pins.append({"path": path, **pin})
    require(control_pins[1]["sha256"] == os.environ["REVIEWED_READER_SHA256"], "READER_PIN_MISMATCH")
    tree, _ = census.run(["ls-tree", "-r", "-l", "-z", "--full-tree", BASE], cap=BOUNDS["treeStdoutBytes"])
    entries = tree_rows(tree)
    require(not set(CONTROLS).intersection(entries), "NEW_CONTROL_PRESENT_IN_BASE")
    grep_args = ["grep", "--no-textconv", "--no-color", "--full-name", "-l", "-z", "-I", "-F"]
    for term in TERMS:
        grep_args.extend(["-e", term])
    grep_args.extend([BASE, "--", "."])
    grep, grep_record = census.run(grep_args, cap=BOUNDS["grepStdoutBytes"], allowed=(0, 1))
    require((grep_record["returnCode"] == 1) == (grep == b""), "GREP_EXIT_RESULT_MISMATCH")
    content_matches = set()
    if grep:
        require(grep.endswith(b"\0"), "GREP_NOT_NUL_TERMINATED")
        for raw in grep[:-1].split(b"\0"):
            require(raw.startswith((BASE + ":").encode()), "GREP_REF_PREFIX")
            path = raw[len(BASE) + 1:].decode("utf-8")
            require(path in entries and path not in content_matches, "GREP_PATH_NOT_IN_BASE_OR_DUPLICATE")
            content_matches.add(path)
    path_matches = {path for path in entries if any(term in path for term in TERMS)}
    selected = sorted(content_matches | path_matches)
    require(len(selected) <= BOUNDS["matchingFiles"], "MATCH_COUNT_LIMIT")
    require("extensions/qa/tsconfig.json" in content_matches, "KNOWN_ALIAS_BINDING_NOT_FOUND")
    require("extensions/qa/fixture-type-context/legacy-factory-2fa.ts" in path_matches,
            "KNOWN_PROJECTION_PATH_NOT_FOUND")
    matches = []
    for number, path in enumerate(selected, 1):
        row = entries[path]
        suffix = Path(path).suffix.lower()
        if suffix in (".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"):
            classification = "source_extension"
        elif suffix in (".json", ".yaml", ".yml", ".toml", ".ini"):
            classification = "structured_text_extension"
        elif suffix in (".md", ".txt", ".rst"):
            classification = "document_extension"
        else:
            classification = "other_extension"
        regular_blob = row["type"] == "blob" and row["mode"] in ("100644", "100755")
        matches.append({
            "position": number, **row,
            "contentMatch": path in content_matches, "pathMatch": path in path_matches,
            "pathTerms": [term for term in TERMS if term in path],
            "extensionClassification": classification,
            "frozen6aeaPath": path.startswith("extensions/qa/fixture-type-context/frozen-6aea/"),
            "regularBlob": regular_blob,
            "withinOriginalSingleBodyLimit": regular_blob and row["bytes"] <= BOUNDS["matchingFileBytes"],
            "bodyRead": False,
        })
    census.json("MATCHING-ROWS.json", {
        "schema": "legacy-factory-reference-index-v1", "base": BASE, "baseTree": BASE_TREE,
        "terms": TERMS, "matches": matches,
        "contentMatchCount": len(content_matches), "pathMatchCount": len(path_matches),
        "unionCount": len(matches), "allMatchingRowsRetained": True,
        "matchedBodiesRead": 0, "allTreeMetadataRetainedIn": "COMMAND-008.stdout",
        "rawLiteralMatchPathsRetainedIn": "COMMAND-009.stdout",
        "classificationMeaning": "Mechanical extension/path labels only, not owner, runtime, immutability or read-admission decisions.",
        "futureReadBoundary": "No matched body is read by this route. A separate explicit finite selection must retain the original per-body and aggregate limits.",
    })
    final_head, _ = census.run(["rev-parse", "--verify", "HEAD"])
    require(final_head == actual_head, "CHECKOUT_HEAD_CHANGED")
    return {
        "headTree": head_tree, "gitVersion": version.decode("ascii").strip(), "controls": control_pins,
        "treeEntryCount": len(entries), "submodulePaths": [p for p, r in entries.items() if r["type"] == "commit"],
        "symlinkPathCount": sum(row["mode"] == "120000" for row in entries.values()),
        "gitGrepExitCode": grep_record["returnCode"], "contentMatchCount": len(content_matches),
        "pathMatchCount": len(path_matches), "matchingRowCount": len(matches),
        "matchingBodyCount": 0, "matchingBodyBytes": 0,
        "matchedBodyCollectionAttempted": False,
    }


def main():
    require(len(sys.argv) == 1, "NO_ARGUMENTS_ALLOWED")
    require(os.environ.get("GITHUB_REPOSITORY") == "davidpovarsky/Razzia", "REPOSITORY_MISMATCH")
    require(os.environ.get("GITHUB_EVENT_NAME") == "push" and os.environ.get("GITHUB_REF") == BRANCH, "EVENT_OR_BRANCH_MISMATCH")
    require(os.environ.get("GITHUB_RUN_ATTEMPT") == "1", "FIRST_ATTEMPT_REQUIRED")
    run_id = os.environ["GITHUB_RUN_ID"]
    head = os.environ["GITHUB_SHA"]
    require(re.fullmatch(r"[0-9]{1,20}", run_id) and re.fullmatch(r"[0-9a-f]{40}", head), "RUN_OR_HEAD_FORMAT")
    require(re.fullmatch(r"[0-9a-f]{64}", os.environ["REVIEWED_READER_SHA256"]), "REVIEW_PIN_FORMAT")
    workspace = Path(os.environ["GITHUB_WORKSPACE"]).resolve(strict=True)
    temporary = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    require(workspace.is_dir() and temporary.is_dir(), "WORKSPACE_OR_TEMP_MISSING")
    os.umask(0o077)
    output = temporary / ("tadazz-legacy-factory-index-" + run_id + "-1")
    output.mkdir(mode=0o700)
    require(stat.S_IMODE(output.stat().st_mode) == 0o700 and output.stat().st_uid == os.getuid(), "OUTPUT_OWNER_MODE")
    for limit, value in ((resource.RLIMIT_AS, BOUNDS["addressSpaceBytes"]),
                         (resource.RLIMIT_CPU, BOUNDS["readerCpuSeconds"]),
                         (resource.RLIMIT_NOFILE, BOUNDS["fileDescriptors"]),
                         (resource.RLIMIT_FSIZE, BOUNDS["perFileBytes"]), (resource.RLIMIT_CORE, 0)):
        resource.setrlimit(limit, (value, value))
    census = Census(workspace, output)
    result = {
        "schema": "legacy-factory-reference-index-result-v1", "base": BASE, "baseTree": BASE_TREE,
        "head": head, "runId": run_id, "runAttempt": 1, "terms": TERMS, "bounds": BOUNDS,
        "gitEnvironment": GIT_ENV, "pythonVersion": sys.version, "referenceIndexComplete": False,
        "declarationTransitionAccepted": False, "runtimeAliasConsumerDomainClosed": False,
        "applicationOrTestExecuted": False, "errorCode": None,
        "limitations": [
            "Literal content search uses git grep -I; Git-classified binary content is excluded.",
            "Submodules are inventoried but not traversed; symlink targets are not followed.",
            "Path matches are added independently of content matches; all union rows are retained, but no matched bodies are read.",
            "Computed names, dynamic property access, external consumers and generated/untracked code are not proved absent.",
            "Alias loaders and physical projection consumers require separately authorized full-source review; this metadata index does not close that domain.",
            "The two new controls are absent from BASE and are not part of the searched source tree.",
        ],
    }
    try:
        result.update(collect(census, head))
        result["referenceIndexComplete"] = True
    except Exception as error:
        result["errorCode"] = str(error) if isinstance(error, RuntimeError) else type(error).__name__
    census.json("COMMANDS.json", census.commands)
    result["allOwnedCommandGroupsClosed"] = all(row["ownedProcessGroupAbsent"] for row in census.commands)
    result["referenceIndexComplete"] = result["referenceIndexComplete"] and result["allOwnedCommandGroupsClosed"]
    census.json("RESULT.json", result)
    members = census.inventory()
    census.json("INDEX.json", {"schema": "legacy-factory-reference-artifact-index-v1", "base": BASE,
                               "head": head, "members": members})
    index = (output / "INDEX.json").read_bytes()
    census.put("INDEX.sha256", (hashlib.sha256(index).hexdigest() + "  INDEX.json\n").encode("ascii"))
    require(census.inventory() == members, "FINAL_MEMBER_PIN_MISMATCH")
    require(len(list(output.iterdir())) == len(members) + 2, "FINAL_MEMBER_SET_MISMATCH")
    print(json.dumps({"referenceIndexComplete": result["referenceIndexComplete"], "errorCode": result["errorCode"],
                      "matchingRowCount": result.get("matchingRowCount"), "matchingBodyCount": 0,
                      "artifactMembers": len(members) + 2}))
    return 0 if result["referenceIndexComplete"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
