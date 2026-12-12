"""Qualify one real-provider autosave case and its exact C21 old-hook control.

This additional hosted-CI lane leaves ordinary153 and Scenario1 unchanged.
Only a committed candidate checkout may run. Both phases use the same spec,
configuration, installed toolchain and original browser command. Raw results
are preserved; an unrelated failure never qualifies the old-hook control.
"""

import argparse
import base64
import binascii
import ctypes
import hashlib
import json
import math
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True
import ci_native_auth as original

REPOSITORY = Path(__file__).resolve().parents[2]
FIXTURE_REL = "extensions/qa/studio-autosave-committed-render"
FIXTURE = REPOSITORY / FIXTURE_REL
HOOK_REL = "packages/web/src/features/quizz/components/studio/use-composite-quizz-save.ts"
HOOK = REPOSITORY / HOOK_REL
SPEC = FIXTURE / "committed-autosave.spec.ts"
FROZEN = FIXTURE / "frozen-c21-hook.json"
EVIDENCE = REPOSITORY / "work/quality-lab/studio-autosave"
CASE = "Autosave uses committed extras across a suspended transition and cancels on unmount"
OLD_SHA256 = "d9e4fe09cfeae11ab3acb938e181181f0a656514186e344480b450ffb8b2ab45"
OLD_BLOB = "8731d11dfc212715bfc8ceded51ffb6f37a10c91"
OLD_BYTES = 14835
PORT = 45720
PHASE_SECONDS = 200
OUTER_SECONDS = 480
INITIAL_FREE_BYTES = 1024 * 1024 * 1024
REMAINING_FREE_BYTES = 256 * 1024 * 1024
MAX_EVIDENCE_BYTES = 64 * 1024 * 1024
SCHEMA = "studio-autosave-original-candidate-and-c21-control-v1"
ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]")
require = original.require

# These are source bookends, not a replacement for the frozen-lockfile setup.
SOURCE_PATHS = (
    ".github/actions/seal-artifact/action.yml",
    ".github/actions/setup/action.yml",
    ".github/workflows/tql-studio-autosave.yml",
    ".prettierignore",
    "AGENTS.md",
    "extensions/package.json",
    "extensions/qa/studio-autosave-committed-render/README.md",
    "extensions/qa/studio-autosave-committed-render/committed-autosave.spec.ts",
    "extensions/qa/studio-autosave-committed-render/fixture.tsx",
    "extensions/qa/studio-autosave-committed-render/frozen-c21-hook.json",
    "extensions/qa/studio-autosave-committed-render/index.html",
    "extensions/qa/studio-autosave-committed-render/playwright.config.ts",
    "extensions/qa/studio-autosave-committed-render/vite.config.ts",
    "extensions/qa/tsconfig.json",
    "extensions/src/core/studio-timeline-schema.ts",
    "extensions/src/editor/client.ts",
    "extensions/tsconfig.json",
    "oxlint.config.ts",
    "package.json",
    "packages/common/src/types/game/index.ts",
    "packages/common/src/validators/quizz.ts",
    "packages/e2e/package.json",
    "packages/e2e/playwright.config.ts",
    "packages/e2e/tests/browser-acceptance.spec.ts",
    "packages/e2e/tsconfig.json",
    "packages/web/package.json",
    "packages/web/src/features/manager/queries.ts",
    "packages/web/src/features/quizz/components/studio/installed-theme-catalog.tsx",
    "packages/web/src/features/quizz/components/studio/studio-editor-context.tsx",
    "packages/web/src/features/quizz/components/studio/studio-snapshot.ts",
    "packages/web/src/features/quizz/components/studio/use-composite-quizz-save.ts",
    "packages/web/src/features/quizz/components/studio/use-studio-draft.ts",
    "packages/web/src/features/quizz/contexts/extensions/use-quizz-extras.ts",
    "packages/web/src/features/quizz/contexts/quizz-editor-context.tsx",
    "packages/web/src/features/quizz/extensions-ui.test.ts",
    "packages/web/src/i18n.ts",
    "packages/web/src/lib/api.ts",
    "packages/web/src/lib/session.ts",
    "packages/web/tsconfig.app.json",
    "packages/web/tsconfig.node.json",
    "packages/web/vite.config.ts",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "scripts/qa/ci_native_auth.py",
    "scripts/qa/ci_studio_autosave.py",
    "scripts/qa/quality_native_auth_ci.py",
    "scripts/qa/seal_artifact.py",
    "scripts/qa/test_ci_studio_autosave.py",
    "tsconfig.json",
    "vitest.config.ts",
)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()


def regular(path, maximum=4 * 1024 * 1024, *, one_link=True):
    require(path.resolve(strict=True) == path, "Source/output path is aliased")
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        before = os.fstat(descriptor)
        require(stat.S_ISREG(before.st_mode) and (not one_link or before.st_nlink == 1),
                "Expected an ordinary file with the required link custody")
        require(0 <= before.st_size <= maximum, "Bounded file size exceeded")
        chunks = []
        while True:
            chunk = os.read(descriptor, min(65536, maximum + 1 - sum(map(len, chunks))))
            if not chunk:
                break
            chunks.append(chunk)
            require(sum(map(len, chunks)) <= maximum, "Bounded file read exceeded")
        data = b"".join(chunks)
        after = os.fstat(descriptor)
        fields = ("st_dev", "st_ino", "st_size", "st_mtime_ns", "st_ctime_ns")
        require(all(getattr(before, key) == getattr(after, key) for key in fields)
                and len(data) == before.st_size, "File changed while read")
        return data, stat.S_IMODE(before.st_mode)
    finally:
        os.close(descriptor)


def source_snapshot():
    result = {}
    for name in SOURCE_PATHS:
        path = REPOSITORY / name
        data, mode = regular(path)
        result[name] = {"bytes": len(data), "sha256": digest(data),
                        "gitBlob": blob(data), "mode": mode}
    return result


def git_bookend(revision, *, old_hook=False):
    require(original.git("rev-parse", "HEAD").decode().strip() == revision,
            "Checkout revision changed")
    require(original.git("diff", "--cached", "--name-only", "HEAD") == b"",
            "Index changed")
    changed = original.git("diff", "--name-only", "--no-ext-diff", "HEAD").decode().splitlines()
    require(changed == ([HOOK_REL] if old_hook else []),
            "Tracked source differs outside the one declared old-hook control")
    prefix = EVIDENCE.relative_to(REPOSITORY).as_posix() + "/"
    untracked = original.git("ls-files", "--others", "--exclude-standard", "-z")
    names = [name.decode() for name in untracked.split(b"\0") if name]
    require(all(name.startswith(prefix) for name in names),
            "Unexpected untracked source/output outside this lane's evidence")
    return {"head": revision, "trackedChanges": changed,
            "ownedEvidenceUntrackedFiles": len(names), "unexpectedUntrackedFiles": 0}


def verify_snapshot(before, *, old_hook=False):
    current = source_snapshot()
    expected = dict(before)
    if old_hook:
        expected[HOOK_REL] = {**expected[HOOK_REL], "bytes": OLD_BYTES,
                              "sha256": OLD_SHA256, "gitBlob": OLD_BLOB}
    require(current == expected, "Current source bookends differ")
    return current


def frozen_hook():
    record = json.loads(regular(FROZEN, 128 * 1024)[0])
    require(record.get("schema") == "studio-autosave-frozen-c21-hook-v1"
            and record.get("repositoryPath") == HOOK_REL
            and record.get("sourceCommit") == "5e83d4442ca0ab7d2437fd72b19eb59c108cab5e"
            and record.get("bytes") == OLD_BYTES
            and record.get("sha256") == OLD_SHA256
            and record.get("gitBlob") == OLD_BLOB, "Wrong frozen C21 hook provenance")
    try:
        data = base64.b64decode(record["base64"], validate=True)
    except (KeyError, TypeError, ValueError, binascii.Error) as error:
        raise ValueError("Malformed frozen hook encoding") from error
    require(len(data) == OLD_BYTES and digest(data) == OLD_SHA256 and blob(data) == OLD_BLOB,
            "Frozen hook size/hash/blob mismatch")
    return data


def exact_replace(path, expected, replacement, mode):
    require(regular(path)[0] == expected, "Refusing to replace unexpected source")
    descriptor, temporary = tempfile.mkstemp(prefix=".autosave-owned-", dir=path.parent)
    temporary = Path(temporary)
    try:
        with os.fdopen(descriptor, "wb") as stream:
            os.fchmod(stream.fileno(), mode)
            stream.write(replacement)
            stream.flush()
            os.fsync(stream.fileno())
        require(regular(path)[0] == expected, "Source changed before exact replacement")
        os.replace(temporary, path)
        require(regular(path) == (replacement, mode), "Exact replacement readback failed")
    finally:
        # Only our unconsumed exclusive temporary file is eligible for unlink.
        if temporary.exists():
            temporary.unlink()


def enable_subreaper():
    # Playwright's unchanged launcher detaches its webServer/browser process
    # groups. Linux reparenting to this supervisor keeps their ownership visible
    # even after the CLI exits; no other job's processes become our children.
    library = ctypes.CDLL(None, use_errno=True)
    ctypes.set_errno(0)
    set_result = library.prctl(36, 1, 0, 0, 0)
    set_errno = ctypes.get_errno()
    value = ctypes.c_int()
    ctypes.set_errno(0)
    get_result = library.prctl(37, ctypes.byref(value), 0, 0, 0)
    get_errno = ctypes.get_errno()
    return {"linuxChildSubreaper": set_result == 0 and get_result == 0 and value.value == 1,
            "prctlSet": {"option": 36, "result": set_result, "errno": set_errno},
            "prctlGet": {"option": 37, "result": get_result, "errno": get_errno,
                         "value": value.value},
            "protectedSupervisor": process_table()[os.getpid()]}


def process_table():
    rows = {}
    for path in Path("/proc").iterdir():
        if not path.name.isdigit():
            continue
        try:
            raw = (path / "stat").read_text()
            fields = raw[raw.rfind(")") + 2:].split()
            rows[int(path.name)] = {
                "pid": int(path.name), "parent": int(fields[1]),
                "group": int(fields[2]), "session": int(fields[3]),
                "start": int(fields[19]), "state": fields[0],
                "uid": path.stat().st_uid,
            }
        except (FileNotFoundError, ProcessLookupError):
            continue
    return rows


def owned_children():
    rows = process_table()
    selected = {os.getpid()}
    while True:
        additions = {pid for pid, row in rows.items() if row["parent"] in selected}
        if additions.issubset(selected):
            break
        selected.update(additions)
    selected.remove(os.getpid())
    result = [rows[pid] for pid in sorted(selected)]
    require(all(row["uid"] == os.getuid() for row in result),
            "Owned child changed user identity")
    return result


def remember(known, rows):
    for row in rows:
        known[(row["pid"], row["start"])] = row


def signal_identity(row, requested):
    require(row["pid"] != os.getpid(), "Protected outer PID cannot be signalled")
    current = process_table().get(row["pid"])
    if current is None or current["start"] != row["start"]:
        return False
    require(current["uid"] == os.getuid()
            and any(item["pid"] == row["pid"] and item["start"] == row["start"]
                    for item in owned_children()), "Signal target is not an owned descendant")
    try:
        os.kill(row["pid"], requested)
        return True
    except ProcessLookupError:
        return False


def reap_children(process):
    if process is not None:
        process.poll()
    for row in owned_children():
        if row["state"] == "Z" and (process is None or row["pid"] != process.pid):
            try:
                os.waitpid(row["pid"], os.WNOHANG)
            except ChildProcessError:
                pass


def close_phase(process, known):
    actions = []
    forced = False
    reap_children(process)
    rows = owned_children()
    remember(known, rows)
    for row in rows:
        if row["state"] != "Z" and signal_identity(row, signal.SIGTERM):
            actions.append({"pid": row["pid"], "start": row["start"], "signal": "SIGTERM"})
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        reap_children(process)
        rows = owned_children()
        remember(known, rows)
        if not rows:
            break
        time.sleep(0.05)
    for row in owned_children():
        if row["state"] != "Z" and signal_identity(row, signal.SIGKILL):
            forced = True
            actions.append({"pid": row["pid"], "start": row["start"], "signal": "SIGKILL"})
    if process is not None:
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            forced = True
    probes = []
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        reap_children(process)
        if not owned_children():
            break
        time.sleep(0.05)
    for _ in range(2):
        reap_children(process)
        current = owned_children()
        remember(known, current)
        probes.append({"at": original.now(), "remainingOwned": current,
                       "portClosed": original.port_closed(PORT)})
        time.sleep(0.1)
    return {"ownedIdentities": list(known.values()), "signals": actions, "supervisorTerminationSent": bool(actions), "forced": forced,
            "probes": probes, "physicallyClosed": all(
                not probe["remainingOwned"] and probe["portClosed"] for probe in probes)}


def checked_budget():
    total = original.evidence_bytes(EVIDENCE)
    for path in (FIXTURE / "dist", FIXTURE / ".cache"):
        if path.exists():
            require(path.is_dir() and not path.is_symlink(), "Owned output changed type")
            total += original.evidence_bytes(path)
    require(total <= MAX_EVIDENCE_BYTES, "Original evidence exceeded64MiB; nothing truncated")
    disk = os.statvfs(REPOSITORY)
    require(disk.f_bavail * disk.f_frsize >= REMAINING_FREE_BYTES,
            "Remaining storage fell below256MiB")
    return total


def clean_environment(temporary, report):
    allowed = ("PATH", "HOME", "LANG", "LC_ALL", "PLAYWRIGHT_BROWSERS_PATH")
    environment = {key: os.environ[key] for key in allowed if key in os.environ}
    environment.update({
        "CI": "1", "GIT_NO_LAZY_FETCH": "1", "TSX_DISABLE_CACHE": "1",
        "TMPDIR": str(temporary), "PLAYWRIGHT_JSON_OUTPUT_FILE": str(report),
        "FORCE_COLOR": "0", "NO_COLOR": "1", "PYTHONDONTWRITEBYTECODE": "1",
    })
    return environment



def workspace_links():
    links = {}
    for name in ("packages/common/src", "packages/socket/src",
                 "packages/web/src", "extensions/src"):
        path = REPOSITORY / name
        require(path.resolve(strict=True) == path and not path.is_symlink(),
                "First-party workspace source root is aliased")
    for owner in ("packages/web", "packages/socket", "packages/e2e", "extensions"):
        for dependency, target in (("common", "packages/common"), ("socket", "packages/socket"),
                                   ("web", "packages/web"), ("extensions", "extensions")):
            link = REPOSITORY / owner / "node_modules/@razzia" / dependency
            if link.exists() or link.is_symlink():
                resolved = link.resolve(strict=True)
                require(resolved == REPOSITORY / target,
                        "Workspace dependency resolves outside the current checkout")
                links[str(link.relative_to(REPOSITORY))] = str(resolved.relative_to(REPOSITORY))
    return links


def read_toolchain():
    environment = {key: os.environ[key] for key in ("PATH", "HOME", "LANG", "LC_ALL")
                   if key in os.environ}
    versions = {}
    for key, command in (("node", ["node", "--version"]), ("pnpm", ["pnpm", "--version"])):
        result = subprocess.run(command, cwd=REPOSITORY, env=environment,
                                capture_output=True, text=True, check=True, timeout=5)
        versions[key] = result.stdout.strip()
    require(re.fullmatch(r"v26\.[0-9]+\.[0-9]+", versions["node"]) is not None,
            "Original hosted Node26 setup required")
    require(re.fullmatch(r"11\.[0-9]+\.[0-9]+", versions["pnpm"]) is not None,
            "Original hosted pnpm11 setup required")
    packages = {}
    for name, relative in (
        ("playwright", "extensions/node_modules/@playwright/test/package.json"),
        ("vite", "packages/web/node_modules/vite/package.json"),
        ("react", "packages/web/node_modules/react/package.json"),
        ("react-dom", "packages/web/node_modules/react-dom/package.json"),
    ):
        path = (REPOSITORY / relative).resolve(strict=True)
        data = regular(path, one_link=False)[0]
        value = json.loads(data)
        packages[name] = {"version": value["version"], "sha256": digest(data),
                          "installedPath": relative, "resolvedPath": str(path)}
    return {**versions, "packages": packages}



def config_contract():
    # Read the actual dedicated config through its existing Node loader. This
    # only imports defineConfig; it does not launch Vite, a browser or a case.
    program = """
const c = (await import(process.argv[1])).default;
console.log(JSON.stringify({
  testDir:c.testDir,testMatch:c.testMatch,outputDir:c.outputDir,
  fullyParallel:c.fullyParallel,forbidOnly:c.forbidOnly,workers:c.workers,
  retries:c.retries,maxFailures:c.maxFailures,timeout:c.timeout,
  expect:c.expect,reporter:c.reporter,use:c.use,webServer:c.webServer,
  projects:c.projects ?? null,globalSetup:c.globalSetup ?? null
}));
"""
    environment = {key: os.environ[key] for key in ("PATH", "HOME", "LANG", "LC_ALL")
                   if key in os.environ}
    result = subprocess.run(
        ["node", "--experimental-strip-types", "--input-type=module", "-e",
         program, (FIXTURE / "playwright.config.ts").as_uri()],
        cwd=REPOSITORY, env=environment, capture_output=True, check=True, timeout=10,
    )
    require(len(result.stdout) <= 16384 and len(result.stderr) <= 16384,
            "Original config metadata exceeded its finite bound")
    actual = json.loads(result.stdout)
    expected = {
        "testDir": str(FIXTURE) + "/", "testMatch": "committed-autosave.spec.ts",
        "outputDir": str(FIXTURE / "test-results"), "fullyParallel": False,
        "forbidOnly": True, "workers": 1, "retries": 0, "maxFailures": 1,
        "timeout": 30000, "expect": {"timeout": 5000}, "reporter": "list",
        "use": {"baseURL": "http://127.0.0.1:45720", "browserName": "chromium",
                "headless": True, "serviceWorkers": "block", "trace": "retain-on-failure"},
        "webServer": {
            "cwd": str(REPOSITORY / "packages/web"),
            "command": "node --experimental-strip-types node_modules/vite/bin/vite.js build --config "
                       "../../extensions/qa/studio-autosave-committed-render/vite.config.ts"
                       " && node node_modules/vite/bin/vite.js preview --config "
                       "../../extensions/qa/studio-autosave-committed-render/vite.config.ts",
            "url": "http://127.0.0.1:45720", "reuseExistingServer": False,
            "env": {"NODE_OPTIONS": "--experimental-strip-types"}, "timeout": 120000,
        },
        "projects": None, "globalSetup": None,
    }
    # URL-derived directory strings may retain a trailing slash; no other
    # configuration value is normalized or substituted.
    for record in (actual, expected):
        record["testDir"] = str(Path(record["testDir"]))
        record["webServer"]["cwd"] = str(Path(record["webServer"]["cwd"]))
    require(actual == expected, "Original dedicated config/deadline/command changed")
    return {"actual": actual, "probeStderr": result.stderr.decode(), "bytes": len(result.stdout)}


def spec_contract():
    source = regular(SPEC)[0].decode()
    registration = r"(?<![\w$.])test\s*\("
    require(len(re.findall(registration, source)) == 1
            and re.search(registration + r"\s*" + re.escape(json.dumps(CASE)), source),
            "Dedicated original case identity changed")
    require(re.search(r"\btest\.(?:only|skip|fixme|fail)\b", source) is None,
            "Dedicated case cannot be skipped or expected-failed")
    matches = list(re.finditer(r'expect\s*\(\s*first\.note\s*\)\s*\.toBe\s*\(\s*"A"\s*\)', source))
    require(len(matches) == 1, "Unique original A-note assertion is missing")
    location = matches[0].start()
    return {"title": CASE, "file": str(SPEC), "repositoryPath": str(SPEC.relative_to(REPOSITORY)),
            "assertionLine": source.count("\n", 0, location) + 1,
            "assertion": 'expect(first.note).toBe("A")', "specSha256": digest(source.encode())}


def report_file(value, root):
    require(isinstance(value, str) and "\0" not in value, "Invalid report source location")
    path = Path(value)
    path = path if path.is_absolute() else root / path
    return path.resolve()


def original_old_control_max_failure_notice(report):
    """Recognize only the pinned reporter notice; this is not qualification."""
    config = report.get("config")
    errors = report.get("errors")
    if type(config) is not dict or config.get("version") != "1.64.0" \
            or type(config.get("maxFailures")) is not int or config["maxFailures"] != 1:
        return False
    if type(errors) is not list or len(errors) != 1 \
            or type(errors[0]) is not dict or len(errors[0]) != 1:
        return False
    message = errors[0].get("message")
    notice = "Testing stopped early after 1 maximum allowed failures."
    return type(message) is str and message in (
        notice, "\x1b[31m" + notice + "\x1b[39m",
    )


def verify_report(directory, exit_code, contract, old_hook):
    report = json.loads(regular(directory / "report.json")[0])
    # Recognizing the notice never replaces the original old-control checks below.
    require(isinstance(report, dict) and (
        report.get("errors") == []
        or old_hook and original_old_control_max_failure_notice(report)
    ), "Global/setup errors do not qualify")
    config = report["config"]
    root = Path(config["rootDir"]).resolve()
    require(root == FIXTURE and config["workers"] == 1 and config["forbidOnly"] is True,
            "Wrong original single-worker configuration")
    projects = config["projects"]
    require(len(projects) == 1 and projects[0]["retries"] == 0
            and projects[0]["repeatEach"] == 1 and projects[0]["timeout"] == 30000
            and Path(projects[0]["testDir"]).resolve() == FIXTURE,
            "Original case/retry/deadline configuration changed")
    specs = []
    pending = list(report["suites"])
    while pending:
        suite = pending.pop()
        specs.extend(suite.get("specs", []))
        pending.extend(suite.get("suites", []))
    require(len(specs) == 1, "Exactly one original spec is required")
    spec = specs[0]
    require(spec["title"] == CASE and report_file(spec["file"], root) == SPEC,
            "Unexpected case identity/source")
    require(len(spec["tests"]) == 1, "Exactly one original case is required")
    test = spec["tests"][0]
    require(test["expectedStatus"] == "passed" and test["timeout"] == 30000
            and test.get("annotations", []) == [] and len(test["results"]) == 1,
            "Original expected status/case cardinality changed")
    result = test["results"][0]
    require(result["retry"] == 0 and result.get("annotations", []) == [],
            "Retries/expected-failure annotations cannot qualify")
    require(isinstance(result["duration"], (int, float))
            and math.isfinite(result["duration"]) and 0 <= result["duration"] <= 30000,
            "Invalid or timed-out original case duration")
    expected_stats = {"expected": 0 if old_hook else 1,
                      "unexpected": 1 if old_hook else 0, "skipped": 0, "flaky": 0}
    require(all(report["stats"][key] == value for key, value in expected_stats.items()),
            "Original report totals do not match the required one-case outcome")
    if not old_hook:
        require(exit_code == 0 and spec["ok"] is True and test["status"] == "expected"
                and result["status"] == "passed" and not result.get("error")
                and result.get("errors") == [], "Candidate did not pass the original case")
    else:
        require(exit_code == 1 and spec["ok"] is False and test["status"] == "unexpected"
                and result["status"] == "failed" and len(result.get("errors", [])) == 1,
                "Old control must be one genuine assertion failure with exit1")
        error = result.get("error")
        require(isinstance(error, dict) and isinstance(error.get("message"), str)
                and not error.get("cause") and not error.get("value"),
                "Original raw assertion error is unavailable")
        message = ANSI.sub("", error["message"])
        lines = [line.strip() for line in message.splitlines() if line.strip()]
        require('Expected: "A"' in lines and 'Received: "B"' in lines
                and any(re.fullmatch(r"(?:Error: )?expect\(received\)\.toBe\(expected\)"
                                     r"(?: // Object\.is equality)?", line) for line in lines)
                and "Timeout" not in message and "Timed out" not in message,
                "Old hook failed for a reason other than Expected A / Received B")
        locations = [item for item in (error.get("location"), result.get("errorLocation"))
                     if item is not None]
        require(locations and all(
            isinstance(item, dict) and report_file(item.get("file"), root) == SPEC
            and item.get("line") == contract["assertionLine"] for item in locations),
            "Old control did not fail at the original first.note assertion")
        formatted = result["errors"][0]
        require(isinstance(formatted, dict) and isinstance(formatted.get("message"), str),
                "Original formatted error evidence is malformed")
        if formatted.get("location") is not None:
            location = formatted["location"]
            require(report_file(location.get("file"), root) == SPEC
                    and location.get("line") == contract["assertionLine"],
                    "Formatted error location conflicts with the raw assertion")
    return {"qualified": True, "originalCase": CASE, "caseCount": 1,
            "kind": "EXACT_C21_A_EXPECTED_B_RECEIVED" if old_hook else "CANDIDATE_PASS",
            "originalCommandExit": exit_code, "reportSha256": digest(regular(directory / "report.json")[0]),
            "totals": expected_stats, "assertionLine": contract["assertionLine"] if old_hook else None}


def archive_fixed_outputs(directory):
    archived = []
    for name, destination in (("dist", "build"), (".cache", "vite-cache")):
        path = FIXTURE / name
        if not path.exists():
            continue
        require(path.is_dir() and path.resolve() == path and not path.is_symlink(),
                "Generated output changed type/ownership path")
        original.evidence_bytes(path)
        target = directory / destination
        require(not target.exists(), "Refusing to overwrite a previous phase output")
        path.rename(target)
        archived.append({"original": str(path), "archived": str(target),
                         "bytes": original.evidence_bytes(target)})
    return archived


def run_phase(name, contract, old_hook):
    directory = EVIDENCE / name
    directory.mkdir(mode=0o700)
    temporary = directory / "temporary"
    temporary.mkdir(mode=0o700)
    for path in (FIXTURE / "dist", FIXTURE / ".cache", FIXTURE / "test-results"):
        require(not path.exists() and not path.is_symlink(),
                "Refusing to reuse/remove an earlier build/cache/test output")
    require(not owned_children() and original.port_closed(PORT),
            "Previous owned processes or loopback port remain")
    command = [
        "pnpm", "--dir", "extensions", "exec", "playwright", "test",
        "--config", "qa/studio-autosave-committed-render/playwright.config.ts",
        "--forbid-only", "--workers=1", "--retries=0", "--reporter=json",
        "--output=" + str(directory / "test-results"),
    ]
    receipt = {"schema": SCHEMA, "phase": name, "startedAt": original.now(),
               "command": command, "cwd": str(REPOSITORY), "state": "STARTING",
               "outerPhaseSeconds": PHASE_SECONDS, "qualified": False}
    original.save(directory / "phase.json", receipt)
    process = None
    known = {}
    try:
        with (directory / "command.log").open("xb") as output:
            process = subprocess.Popen(
                command, cwd=REPOSITORY,
                env=clean_environment(temporary, directory / "report.json"),
                stdout=output, stderr=subprocess.STDOUT, start_new_session=True,
            )
            receipt["pid"] = process.pid
            deadline = time.monotonic() + PHASE_SECONDS
            while process.poll() is None:
                remember(known, owned_children())
                require(time.monotonic() < deadline, "Original phase exceeded finite outer bound")
                checked_budget()
                time.sleep(0.2)
            receipt["exit"] = process.returncode
            receipt["state"] = "COMPLETED"
    except Exception as error:
        receipt.update(state="ERROR", errorType=type(error).__name__, error=str(error))
        if isinstance(error, InterruptedError):
            raise
    finally:
        try:
            receipt["closure"] = close_phase(process, known)
        except Exception as error:
            receipt["closure"] = {"physicallyClosed": False, "errorType": type(error).__name__}
        if receipt["closure"]["physicallyClosed"]:
            try:
                receipt["archived"] = archive_fixed_outputs(directory)
            except Exception as error:
                receipt.update(state="ERROR", archiveErrorType=type(error).__name__)
        receipt["finishedAt"] = original.now()
        original.save(directory / "phase.json", receipt, replace=True)
    if receipt["state"] == "COMPLETED" and receipt["closure"]["physicallyClosed"] \
            and not receipt["closure"].get("forced") \
            and not receipt["closure"].get("supervisorTerminationSent"):
        try:
            receipt["reportQualification"] = verify_report(directory, receipt["exit"], contract, old_hook)
            receipt["qualified"] = True
        except Exception as error:
            receipt.update(state="UNQUALIFIED", reportErrorType=type(error).__name__, reportError=str(error))
    original.save(directory / "phase.json", receipt, replace=True)
    return receipt


# Codes describe existing verifier failures; they never affect qualification.
PUBLIC_REPORT_ERROR_CODES = {
    "Global/setup errors do not qualify": "REPORT_GLOBAL_ERRORS",
    "Wrong original single-worker configuration": "REPORT_SINGLE_WORKER_CONFIG",
    "Original case/retry/deadline configuration changed": "REPORT_CASE_CONFIG",
    "Exactly one original spec is required": "REPORT_SPEC_COUNT",
    "Unexpected case identity/source": "REPORT_CASE_IDENTITY",
    "Exactly one original case is required": "REPORT_CASE_COUNT",
    "Original expected status/case cardinality changed": "REPORT_EXPECTED_STATUS",
    "Retries/expected-failure annotations cannot qualify": "REPORT_RETRY_OR_ANNOTATION",
    "Invalid or timed-out original case duration": "REPORT_DURATION",
    "Original report totals do not match the required one-case outcome": "REPORT_TOTALS",
    "Candidate did not pass the original case": "CANDIDATE_NOT_PASSED",
    "Old control must be one genuine assertion failure with exit1": "OLD_CONTROL_NOT_ASSERTION_FAILURE",
    "Original raw assertion error is unavailable": "OLD_RAW_ASSERTION_MISSING",
    "Old hook failed for a reason other than Expected A / Received B": "OLD_ASSERTION_VALUES_MISMATCH",
    "Old control did not fail at the original first.note assertion": "OLD_ASSERTION_LOCATION_MISMATCH",
    "Original formatted error evidence is malformed": "OLD_FORMATTED_ERROR_MALFORMED",
    "Formatted error location conflicts with the raw assertion": "OLD_FORMATTED_LOCATION_MISMATCH",
    "Invalid report source location": "REPORT_SOURCE_LOCATION_INVALID",
}


def public_outcome(summary):
    """Project fixed phase metadata from the already-retained private summary."""
    public = {key: summary[key] for key in
              ("schema", "revision", "state", "exit", "combinedPass",
               "candidateQualified", "oldHookQualified", "sourceRestored")}
    public_phases = {}
    phases = summary.get("phases")
    if type(phases) is dict:
        for name in ("candidate", "old-hook"):
            phase = phases.get(name)
            if type(phase) is not dict:
                continue
            state = phase.get("state")
            exit_code = phase.get("exit")
            qualified = phase.get("qualified")
            report_error = phase.get("reportError")
            if "reportError" not in phase:
                error_code = "NOT_RECORDED"
            elif type(report_error) is str and len(report_error) <= 128:
                error_code = PUBLIC_REPORT_ERROR_CODES.get(report_error, "UNKNOWN")
            else:
                error_code = "UNKNOWN"
            public_phases[name] = {
                "state": state if type(state) is str and state in
                ("STARTING", "COMPLETED", "ERROR", "UNQUALIFIED") else "UNKNOWN",
                # Linux Popen returns an exit byte or a negative signal number.
                "exit": exit_code if type(exit_code) is int and -64 <= exit_code <= 255 else None,
                "qualified": qualified if type(qualified) is bool else None,
                "reportErrorCode": error_code,
            }
    public["phases"] = public_phases
    return public


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revision")
    parser.add_argument("--check-sealable", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    if args.check_sealable:
        require(EVIDENCE.is_dir() and EVIDENCE.resolve() == EVIDENCE,
                "Owned original evidence is unavailable")
        run = json.loads(regular(EVIDENCE / "run.json")[0])
        require(run.get("finishedAt") and run.get("finalClosure", {}).get("physicallyClosed") is True,
                "No terminal physical-closure receipt; evidence cannot be sealed as complete")
        current = process_table()
        for phase in ("candidate", "old-hook"):
            path = EVIDENCE / phase / "phase.json"
            if path.exists():
                receipt = json.loads(regular(path)[0])
                closure = receipt.get("closure", {})
                require(closure.get("physicallyClosed") is True, "Phase closure is incomplete")
                for row in closure.get("ownedIdentities", []):
                    actual = current.get(row["pid"])
                    require(actual is None or actual["start"] != row["start"],
                            "An original owned process identity still exists")
        require(original.port_closed(PORT), "Original loopback port is not closed")
        size = original.evidence_bytes(EVIDENCE)
        require(size <= MAX_EVIDENCE_BYTES, "Evidence exceeds64MiB; no partial upload")
        print(json.dumps({"sealable": True, "originalBytes": size}))
        return 0
    require(sys.platform == "linux" and Path("/proc").is_dir(), "Linux ownership observation required")
    require(args.revision and re.fullmatch(r"[0-9a-f]{40}", args.revision),
            "Exact committed candidate revision required")
    require(not EVIDENCE.exists() and not EVIDENCE.is_symlink(), "Fresh evidence path required")
    EVIDENCE.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(EVIDENCE.parent.resolve() == EVIDENCE.parent, "Evidence parent is aliased")
    EVIDENCE.mkdir(mode=0o700)
    summary = {"schema": SCHEMA, "revision": args.revision, "startedAt": original.now(),
               "state": "STARTING", "combinedPass": False, "candidateQualified": False,
               "oldHookQualified": False, "sourceRestored": False, "phases": {},
               "ordinary153Changed": False, "scenario1Changed": False,
               "productionAcceptance": False, "browserCasesPlanned": 2}
    original.save(EVIDENCE / "run.json", summary)
    candidate = old = before = None
    candidate_mode = None
    switched = False
    exit_code = 1

    def interrupted(signum, _frame):
        raise InterruptedError("Owned autosave CI interrupted by signal" + str(signum))

    for kind in (signal.SIGTERM, signal.SIGINT, signal.SIGALRM):
        signal.signal(kind, interrupted)
    signal.alarm(OUTER_SECONDS)
    try:
        free = os.statvfs(REPOSITORY)
        require(free.f_bavail * free.f_frsize >= INITIAL_FREE_BYTES,
                "Initial original storage floor is below1GiB")
        summary["ownership"] = enable_subreaper()
        require(summary["ownership"]["linuxChildSubreaper"],
                "Owned child subreaper set/readback failed")
        require(not owned_children() and original.port_closed(PORT), "Owned runtime is not initially absent")
        summary["initialGit"] = git_bookend(args.revision)
        original.git("ls-files", "--error-unmatch", "--", *SOURCE_PATHS)
        before = source_snapshot()
        candidate, candidate_mode = regular(HOOK)
        old = frozen_hook()
        require(candidate != old, "The candidate is the frozen old hook")
        contract = spec_contract()
        summary["sourceBefore"] = before
        summary["caseContract"] = contract
        summary["workspaceLinksBefore"] = workspace_links()
        summary["toolchainBefore"] = read_toolchain()
        summary["configuration"] = config_contract()
        (EVIDENCE / "candidate-hook.original.ts").write_bytes(candidate)
        (EVIDENCE / "frozen-c21-hook.original.ts").write_bytes(old)
        summary["phases"]["candidate"] = run_phase("candidate", contract, False)
        candidate_result = summary["phases"]["candidate"]
        summary["candidateQualified"] = candidate_result["qualified"]
        candidate_closure = candidate_result["closure"]
        candidate_probes = candidate_closure.get("probes", [])
        require(candidate_result["qualified"] is True
                and candidate_result["state"] == "COMPLETED"
                and candidate_result.get("exit") == 0
                and candidate_closure.get("physicallyClosed") is True
                and candidate_closure.get("forced") is False
                and candidate_closure.get("supervisorTerminationSent") is False
                and len(candidate_probes) == 2
                and all(probe.get("remainingOwned") == [] and probe.get("portClosed") is True
                        for probe in candidate_probes),
                "Candidate must pass naturally with two complete closure probes before old-hook control")
        verify_snapshot(before)
        git_bookend(args.revision)
        checked_budget()
        # Only the fully qualified, naturally closed candidate may admit the
        # distinct exact old-hook phase. A candidate failure never mutates HOOK.
        switched = True
        exact_replace(HOOK, candidate, old, candidate_mode)
        verify_snapshot(before, old_hook=True)
        git_bookend(args.revision, old_hook=True)
        summary["phases"]["old-hook"] = run_phase("old-hook", contract, True)
        summary["oldHookQualified"] = summary["phases"]["old-hook"]["qualified"]
        require(summary["phases"]["old-hook"]["closure"]["physicallyClosed"],
                "Old-hook physical closure failed")
        verify_snapshot(before, old_hook=True)
        git_bookend(args.revision, old_hook=True)
        summary["state"] = "COMPLETED"
    except Exception as error:
        summary.update(state="ERROR", errorType=type(error).__name__, error=str(error))
    finally:
        signal.alarm(0)
        # Cleanup itself is finite; a second cancellation must not interrupt
        # the exact-source restore after both original phases have closed.
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        try:
            final_closure = close_phase(None, {})
            summary["finalClosure"] = final_closure
            require(final_closure["physicallyClosed"], "Final owned process/port closure failed")
            if switched:
                require(old is not None and candidate is not None,
                        "Missing exact restore bytes")
                current = regular(HOOK)
                if current == (old, candidate_mode):
                    exact_replace(HOOK, old, candidate, candidate_mode)
                else:
                    require(current == (candidate, candidate_mode),
                            "Unexpected hook bytes: restore refused without overwrite")
            summary["sourceRestored"] = candidate is not None and regular(HOOK) == (candidate, candidate_mode)
            if before is not None:
                summary["sourceAfter"] = verify_snapshot(before)
            summary["finalGit"] = git_bookend(args.revision)
            if "toolchainBefore" in summary:
                summary["workspaceLinksAfter"] = workspace_links()
                require(summary["workspaceLinksBefore"] == summary["workspaceLinksAfter"],
                        "Workspace dependency links changed")
                summary["toolchainAfter"] = read_toolchain()
                require(summary["toolchainBefore"] == summary["toolchainAfter"],
                        "Installed toolchain changed between original phases")
            checked_budget()
            summary["combinedPass"] = (
                summary["state"] == "COMPLETED" and summary["candidateQualified"]
                and summary["oldHookQualified"] and summary["sourceRestored"]
                and not final_closure["forced"] and not final_closure["supervisorTerminationSent"])
            exit_code = 0 if summary["combinedPass"] else 1
        except Exception as error:
            summary.update(state="ERROR", finalErrorType=type(error).__name__, finalError=str(error),
                           combinedPass=False)
            exit_code = 1
        summary["finishedAt"] = original.now()
        summary["exit"] = exit_code
        original.save(EVIDENCE / "run.json", summary, replace=True)
        try:
            checked_budget()
        except Exception as error:
            summary.update(state="ERROR", budgetErrorType=type(error).__name__,
                           combinedPass=False, exit=1)
            original.save(EVIDENCE / "run.json", summary, replace=True)
            exit_code = 1
        print(json.dumps(public_outcome(summary)))
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
