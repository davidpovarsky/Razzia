"""Independent admission for four native auth controls and 26 focused unit cases.

This supplements the ordinary 153-case ledger. Browser identity, duration limits,
original traces, response observations, build provenance and cleanup are required.
A synthetic verifier fixture is never evidence of application authentication.
"""

import argparse
import hashlib
import json
import io
import os
import re
import stat
import subprocess
import zipfile
from pathlib import Path

SCHEMA = "tadazz-native-auth-ci-v1"
MODES = {
    "fixture": {
        "accountsEnabled": False,
        "file": "login-bootstrap-fixture.spec.ts",
        "titles": (
            "genuine seeded login survives the original guest-response race",
            "seed initialization stays removed after original logout and document reload",
        ),
    },
    "account": {
        "accountsEnabled": True,
        "file": "native-account-session-race.spec.ts",
        "titles": (
            "original native account login retains its role after a late real guest response",
            "original native account login persists normally without delayed guest delivery",
        ),
    },
}
UNIT_CASES = {
    "packages/web/src/lib/session.test.ts": (
        "session reads the role from a valid stored token",
        "session falls back to the player role once the token expired",
        "session reuses a valid token without calling the server",
        "session renews an expired token once for concurrent callers",
        "session fails when the server refuses to create a session",
        "session response ownership keeps an explicit manager login when an older guest response arrives",
        "session response ownership keeps a newer login when an older session request ends with refused",
        "session response ownership keeps a newer login when an older session request ends with network",
        "session response ownership keeps a newer login when an older session request ends with invalid-json",
        "session response ownership starts and deduplicates a new request after clearing a pending session",
        "session response ownership does not await itself when clearing is followed by the old response",
        "session response ownership does not clear a newer pending request when an older promise finishes",
        "returning account session persists a renewed manager after the original access token expires",
        "returning account session prevents silent cookie restoration following offline sign-out",
        "returning account session does not let a pending renewal undo explicit logout",
    ),
    "packages/web/src/lib/api.test.ts": (
        "unauthorized response ownership preserves a newer login while rejecting an older request's 401",
        "unauthorized response ownership still clears the credential that the server actually rejected",
        "unauthorized response ownership preserves managed-client expiration behavior and the separate owner token",
        "unauthorized response ownership does not clear a session for an unrelated non-401 response",
    ),
    "packages/web/src/lib/managed-client-session.test.ts": (
        "managed client transport isolation uses only a nonsecret mode hint and never reads or replaces the owner credential",
        "managed client transport isolation does not leak an owner refresh that finishes after code entry",
        "managed client transport isolation restores ordinary transport only after an explicit owner-mode exit",
        "managed client transport isolation keeps managed transport isolated when browser storage is unavailable",
        "managed client transport isolation returns revoked /party/manager/room-id to client entry without enabling owner fallback",
        "managed client transport isolation returns revoked /display/room-id to client entry without enabling owner fallback",
        "managed client transport isolation accepts only the exact local native room returned by the launch service",
    ),
}
SOURCE_PATHS = (
    "packages/web/src/lib/session.ts",
    "packages/web/src/lib/api.ts",
    "packages/web/src/lib/request-auth.ts",
    "packages/web/src/lib/managed-client-session.ts",
    "packages/web/src/lib/session.test.ts",
    "packages/web/src/lib/api.test.ts",
    "packages/web/src/lib/managed-client-session.test.ts",
    "packages/web/src/features/manager/components/AccountLogin.tsx",
    "packages/web/src/features/manager/components/ManagerAuthPage.tsx",
    "packages/web/src/features/manager/account-route-guard.ts",
    "packages/web/src/pages/(auth)/manager/index.tsx",
    "packages/web/src/features/manager/queries.ts",
    "packages/web/src/features/game/contexts/socket-context.tsx",
    "packages/web/src/pages/__root.tsx",
    "packages/web/src/features/manager/components/configurations/index.tsx",
    "packages/e2e/utils/manager.ts",
    "packages/e2e/utils/fixtures.ts",
    "packages/e2e/utils/seed-legacy-manager.ts",
    "packages/e2e/utils/constants.ts",
    "packages/e2e/playwright.config.ts",
    "packages/e2e/playwright.login-bootstrap.config.ts",
    "packages/e2e/qa/login-bootstrap-fixture.spec.ts",
    "packages/e2e/qa/native-account-session-race.spec.ts",
    "packages/e2e/qa/real-guest-response-gate.ts",
    "packages/e2e/qa/session-response-observer.ts",
    "extensions/qa/site-fixture-server.ts",
    "scripts/qa/socket_shutdown_observation.mjs",
    "scripts/qa/socket_load_startup.mjs",
    "scripts/qa/quality_original_assets.py",
    "packages/socket/src/app.ts",
    "packages/socket/src/services/game/index.ts",
    "extensions/site.vite.config.ts",
    "packages/web/vite.config.ts",
    "vitest.config.ts",
    "pnpm-lock.yaml",
    "scripts/qa/ci_native_auth.py",
    "scripts/qa/quality_native_auth_ci.py",
    "scripts/qa/test_quality_native_auth_ci.py",
    ".github/workflows/tql-native-auth.yml",
)
OPTIONAL_SOURCE_PATHS = ("packages/e2e/qa/full-show-focus-observer.ts",)
HASH = re.compile(r"[0-9a-f]{64}")
REVISION = re.compile(r"[0-9a-f]{40}")
MAX_TRACE_EXPANDED_BYTES = 128 * 1024 * 1024
MAX_TRACE_MEMBERS = 4096


def require(condition, message):
    if not condition:
        raise ValueError(message)


def source_paths(repository):
    return (*SOURCE_PATHS, *(name for name in OPTIONAL_SOURCE_PATHS
                            if (repository / name).exists()
                            or (repository / name).is_symlink()))


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def regular_file(path, root):
    root = root.resolve(strict=True)
    require(path.is_absolute(), "Evidence file must have an absolute path")
    require(".." not in path.parts and path.is_relative_to(root),
            "Evidence path escapes its owned root")
    current = root
    for part in path.relative_to(root).parts:
        current /= part
        require(not current.is_symlink(), "Symlink evidence is not eligible")
    require(stat.S_ISREG(path.stat().st_mode), "Evidence is not a regular file")
    return path


def load_json(path, root):
    return json.loads(regular_file(path, root).read_text(encoding="utf8"))


def file_record(path, root):
    regular_file(path, root)
    return {"path": path.relative_to(root).as_posix(),
            "bytes": path.stat().st_size, "sha256": sha256(path)}



def verify_trace(path):
    """Bounded structural/CRC integrity, not proof of event semantics."""
    with zipfile.ZipFile(path) as archive:
        members = archive.infolist()
        require(0 < len(members) <= MAX_TRACE_MEMBERS, "Trace member bound exceeded")
        require(len({item.filename for item in members}) == len(members),
                "Duplicate trace archive members")
        require(sum(item.file_size for item in members) <= MAX_TRACE_EXPANDED_BYTES,
                "Trace expanded byte bound exceeded")
        trace_bytes = 0
        read_bytes = 0
        for item in members:
            if item.is_dir():
                continue
            with archive.open(item) as stream:
                while block := stream.read(64 * 1024):
                    read_bytes += len(block)
                    require(read_bytes <= MAX_TRACE_EXPANDED_BYTES,
                            "Trace actual expanded byte bound exceeded")
                    if item.filename.endswith(".trace"):
                        trace_bytes += len(block)
        require(trace_bytes > 0, "Trace archive has no nonempty event stream")


def report_cases(suites):
    for suite in suites:
        for case in suite.get("specs", []):
            for execution in case.get("tests", []):
                yield case, execution
        yield from report_cases(suite.get("suites", []))


def verify_config(probe, mode):
    require(mode in MODES, "Unknown native auth mode")
    require(probe == {
        "testDir": "qa",
        "testMatch": MODES[mode]["file"],
        "timeout": 90_000,
        "expectTimeout": 20_000,
        "workers": 1,
        "retries": 0,
        "fullyParallel": False,
        "baseURL": "http://localhost:3000",
        "trace": "on",
        "browserName": "chromium",
        "viewport": {"width": 1440, "height": 900},
        "projects": ["chromium"],
        "globalSetup": "./utils/seed-legacy-manager.ts" if mode == "fixture" else None,
    }, "Original native config contract changed")


def verify_result(report, evidence, mode):
    require(mode in MODES, "Unknown native auth mode")
    expected = MODES[mode]
    require(report.get("errors", []) == [], "Playwright setup errors")
    stats = report.get("stats", {})
    require(stats.get("expected") == 2 and all(
        stats.get(key) == 0 for key in ("unexpected", "flaky", "skipped")),
        "Native pair did not pass exactly twice without retries or skips")
    config = report.get("config", {})
    require(config.get("workers") == 1 and config.get("fullyParallel") is False,
            "Native worker contract changed")
    require(config.get("shard") is None and config.get("webServer") is None,
            "Unexpected shard or second application server")
    projects = config.get("projects", [])
    require(len(projects) == 1, "Exactly one Chromium project required")
    project = projects[0]
    require(project.get("name") == "chromium" and project.get("retries") == 0
            and project.get("repeatEach") == 1 and project.get("timeout") == 90_000,
            "Browser/project limits changed")
    entries = list(report_cases(report.get("suites", [])))
    require(len(entries) == 2, "Browser case count changed")
    observed = []
    artifacts = []
    trace_paths = set()
    trace_hashes = set()
    for case, execution in entries:
        identity = (case.get("file"), case.get("title"))
        observed.append(identity)
        require(identity[0] == expected["file"] and
                identity[1] in expected["titles"], "Unknown native browser identity")
        require(case.get("ok") is True and execution.get("expectedStatus") == "passed"
                and execution.get("status") == "expected"
                and execution.get("projectName") == "chromium"
                and execution.get("timeout") == 90_000,
                "Native browser outcome or deadline changed")
        require(execution.get("annotations", []) == [], "Annotated control cannot qualify")
        results = execution.get("results", [])
        require(len(results) == 1, "Retries cannot qualify native authentication")
        result = results[0]
        require(result.get("status") == "passed" and result.get("retry") == 0
                and result.get("errors") == [] and not result.get("error"),
                "Original browser attempt failed")
        traces = [a for a in result.get("attachments", []) if a.get("name") == "trace"]
        require(len(traces) == 1 and traces[0].get("contentType") == "application/zip",
                "One original trace required per control")
        trace = regular_file(Path(traces[0]["path"]), evidence)
        require(trace.stat().st_size > 0, "Empty original trace")
        verify_trace(trace)
        record = file_record(trace, evidence)
        require(str(trace) not in trace_paths and record["sha256"] not in trace_hashes,
                "Each browser control needs its distinct original trace")
        trace_paths.add(str(trace))
        trace_hashes.add(record["sha256"])
        artifacts.append({"kind": "trace", **record})
        if identity[1] == expected["titles"][0]:
            observation_path = trace.parent / "sanitized-observations.json"
            value = load_json(observation_path, evidence)
            gate = value.get("gate", {})
            if mode == "fixture":
                scheduling = value.get("scheduling", {})
                require(gate.get("guestRequests") == 0 and
                        gate.get("cleanupComplete") is True and
                        gate.get("routeFailed") is False and
                        scheduling.get("reloadCalls") == 0 and
                        scheduling.get("firstDocumentGuestObserved") is False,
                        "Bootstrap reintroduced the anonymous document race")
            else:
                observation = value.get("observation", {})
                require(observation.get("realLoginSucceeded") is True and
                        observation.get("roleBeforeGuestDelivery") == "manager" and
                        observation.get("lateBodyProcessingObserved") is True and
                        observation.get("originalGuestOverwriteObserved") is False and
                        observation.get("roleAfterGuestDelivery") == "manager" and
                        observation.get("pathAfterReload") == "/manager/config",
                        "Late original guest response did not preserve login")
                require(gate.get("guestRequests") == 1 and gate.get("fulfilled") is True
                        and gate.get("responseStatus") == 200 and gate.get("responseRole") == "player"
                        and gate.get("routeFailed") is False and gate.get("cleanupComplete") is True
                        and gate.get("heldForMs", 0) > 0
                        and HASH.fullmatch(str(gate.get("bodySha256", ""))) is not None
                        and isinstance(gate.get("bodyBytes"), int)
                        and gate["bodyBytes"] > 0,
                        "Real held guest response proof missing")
            artifacts.append({"kind": "observation", **file_record(observation_path, evidence)})
    require(set(observed) == {(expected["file"], title) for title in expected["titles"]},
            "Duplicate or missing native browser identity")
    return {"mode": mode, "cases": 2, "artifacts": artifacts}


def verify_units(report, repository):
    require(report.get("success") is True, "Focused auth unit tests failed")
    require(report.get("numTotalTests") == 26 and report.get("numPassedTests") == 26
            and report.get("numFailedTests") == 0
            and report.get("numPendingTests", 0) == 0
            and report.get("numTodoTests", 0) == 0, "Focused unit inventory changed")
    observed = []
    files = report.get("testResults", [])
    require(len(files) == len(UNIT_CASES), "Focused unit file set changed")
    for entry in files:
        path = Path(entry.get("name", ""))
        require(path.is_absolute() and path.is_relative_to(repository),
                "Unit report refers to another checkout")
        relative = path.relative_to(repository).as_posix()
        require(relative in UNIT_CASES and entry.get("status") == "passed",
                "Unexpected or failed unit source")
        for case in entry.get("assertionResults", []):
            require(case.get("status") == "passed" and
                    case.get("failureMessages", []) == [],
                    "Unit assertion failed or skipped")
            observed.append((relative, case.get("fullName")))
    expected = {(path, title) for path, titles in UNIT_CASES.items() for title in titles}
    require(len(observed) == 26 and set(observed) == expected,
            "Exact stale/current session and 401 unit identities required")
    return {"cases": 26, "stale401Evidence": "unit only; not a real HTTP browser proof"}


def verify_build(build, candidate, source_hashes, dist):
    require(build.get("schema") == SCHEMA and build.get("candidate") == candidate,
            "Build belongs to another source candidate")
    require(build.get("status") == "PASS" and build.get("exit") == 0
            and build.get("siteEnabled") is False, "Original native build did not pass")
    require(build.get("sourceHashes") == source_hashes, "Build source bindings changed")
    require(build.get("command") == [
        "node", "--experimental-strip-types",
        "packages/web/node_modules/vite/bin/vite.js", "build",
        "--config", "extensions/site.vite.config.ts", "--configLoader", "runner",
        "--outDir", str(dist),
    ], "Original native build command changed")
    require(re.match(r"^v26\.", str(build.get("node", ""))) is not None,
            "Dedicated CI Node26 runtime required")
    files = build.get("files", [])
    require(files and len({x.get("path") for x in files}) == len(files),
            "Native build file inventory missing or duplicated")
    require(any(x.get("path") == "index.html" for x in files), "Native index missing")
    actual_names = set()
    for path in dist.rglob("*"):
        require(not path.is_symlink(), "Native build contains a symlink")
        if path.is_file():
            actual_names.add(path.relative_to(dist).as_posix())
    require(actual_names == {x["path"] for x in files}, "Native build inventory changed")
    for item in files:
        path = regular_file(dist / item["path"], dist)
        require(item == file_record(path, dist), "Native build bytes changed")
    return {"files": len(files), "bytes": sum(x["bytes"] for x in files)}



def candidate_bytes(repository, candidate, expected_hashes):
    """Independently bind current tracked bytes to the actual committed candidate."""
    environment = {**os.environ, "GIT_NO_LAZY_FETCH": "1"}
    prefix = ["git", "-c", "gc.auto=0", "-c", "maintenance.auto=false"]

    def read(*arguments, input_bytes=None):
        return subprocess.run(
            [*prefix, *arguments], cwd=repository, env=environment,
            input=input_bytes, capture_output=True, check=True, timeout=15,
        ).stdout

    require(read("rev-parse", "HEAD").decode().strip() == candidate,
            "Actual Git HEAD differs from the tested candidate")
    # Also cover committed imports outside the explicit evidence vector.
    read("diff", "--exit-code", "--no-ext-diff", "HEAD")
    paths = source_paths(repository)
    tracked = read("ls-files", "--error-unmatch", "-z", "--", *paths)
    names = tracked.decode().rstrip("\0").split("\0")
    require(len(names) == len(paths) and set(names) == set(paths),
            "Required native auth sources are not all tracked")
    request = "".join(candidate + ":" + name + "\n" for name in paths).encode()
    output = io.BytesIO(read("cat-file", "--batch", input_bytes=request))
    for name in paths:
        header = output.readline(256).decode().strip().split()
        require(len(header) == 3 and header[1] == "blob" and header[2].isdigit(),
                "Committed source blob unavailable")
        size = int(header[2])
        require(0 <= size <= 50 * 1024 * 1024, "Committed source blob outside bound")
        data = output.read(size)
        require(len(data) == size and output.read(1) == b"\n",
                "Incomplete committed source bytes")
        committed = hashlib.sha256(data).hexdigest()
        require(committed == expected_hashes[name] and
                sha256(regular_file(repository / name, repository)) == committed,
                "Claimed or current source bytes differ from the committed candidate")
    require(output.read() == b"", "Unexpected committed source output")
    require(read("rev-parse", "HEAD").decode().strip() == candidate,
            "Git HEAD changed during independent qualification")
    return {"candidate": candidate, "trackedFiles": len(paths),
            "qualification": "actual HEAD, committed blobs and current tracked bytes"}


def verify_web_stop(receipt, repository, dist):
    web = receipt["cleanup"]["web"]
    code = web.get("exit")
    require(type(code) is int and code in (0, -15, 143),
            "Original web server did not stop normally")
    if code == 0:
        return
    # Vite's closeServerAndExit may encode SIGTERM as 128 + 15. A numeric
    # 143 alone does not prove that this runner requested the termination.
    require(web.get("leaderRunningBeforeStop") is True
            and web.get("groupActiveBeforeStop") is True
            and web.get("requestedSignal") == "SIGTERM"
            and web.get("signalSent") is True,
            "Web signal exit lacks a successful owned SIGTERM request")
    pid = web.get("pid")
    require(type(pid) is int and pid > 0, "Invalid owned web process identity")
    require(receipt.get("launches", {}).get("web") == {
        "pid": pid, "processGroup": pid, "cwd": str(repository / "packages/web"),
        "startNewSession": True,
    }, "Web signal exit is not bound to the original owned process group")
    require(receipt.get("commands", {}).get("web") == [
        "node", "node_modules/vite/bin/vite.js", "preview",
        "--port", "3000", "--strictPort", "--host", "127.0.0.1",
        "--configLoader", "runner", "--outDir", str(dist),
    ], "Web signal exit is not from the original native preview command")


def verify_all(evidence, repository, candidate, dist):
    evidence = evidence.resolve(strict=True)
    repository = repository.resolve(strict=True)
    dist = dist.resolve(strict=True)
    require(REVISION.fullmatch(candidate) is not None, "Invalid candidate")
    run = load_json(evidence / "run.json", evidence)
    require(run.get("schema") == SCHEMA and run.get("candidate") == candidate,
            "Wrong native auth run")
    require(run.get("state") == "COMPLETED" and run.get("sourceUnchanged") is True
            and run.get("headUnchanged") is True and run.get("original153Changed") is False,
            "Incomplete or changed native auth run")
    hashes = run.get("sourceHashes", {})
    require(set(hashes) == set(source_paths(repository)), "Required original source bindings missing")
    for name, expected in hashes.items():
        require(HASH.fullmatch(str(expected)) is not None and
                sha256(regular_file(repository / name, repository)) == expected,
                "Current original source differs from the tested source")
    committed_source = candidate_bytes(repository, candidate, hashes)
    require(run.get("verifierControlsExit") == 0 and run.get("unitExit") == 0,
            "Verifier or focused unit command failed")
    build = load_json(evidence / "build.json", evidence)
    build_result = verify_build(build, candidate, hashes, dist)
    unit_result = verify_units(load_json(evidence / "unit-results.json", evidence), repository)
    modes = []
    for mode, contract in MODES.items():
        directory = evidence / mode
        receipt = load_json(directory / "receipt.json", evidence)
        require(receipt.get("schema") == SCHEMA and receipt.get("candidate") == candidate
                and receipt.get("mode") == mode and receipt.get("browserExit") == 0
                and receipt.get("state") == "COMPLETED",
                "Original native mode did not complete")
        require(receipt.get("authMode") == {
            "accountsEnabled": contract["accountsEnabled"], "socialProviders": [],
        }, "Original authentication mode mismatch")
        require(receipt.get("sourceUnchanged") is True and
                receipt.get("portsClosed") == {"3000": True, "3001": True}
                and receipt.get("configArchived") is True,
                "Original source/port/config cleanup failed")
        cleanup = receipt.get("cleanup", {})
        require(set(cleanup) == {"browser", "web", "api"}, "Missing owned process cleanup")
        for value in cleanup.values():
            require(value.get("started") is True and value.get("groupAbsent") is True
                    and value.get("forced") is False, "Forced or incomplete process cleanup")
        require(cleanup["browser"].get("exit") == receipt["browserExit"] == 0,
                "Browser cleanup exit contradicts its original attempt")
        require(cleanup["api"].get("exit") == 0,
                "Original API server did not stop normally")
        verify_web_stop(receipt, repository, dist)
        verify_config(load_json(directory / "config.json", evidence), mode)
        modes.append(verify_result(load_json(directory / "results.json", evidence),
                                   directory, mode))
    trace_hashes = [item["sha256"] for mode in modes for item in mode["artifacts"]
                    if item["kind"] == "trace"]
    require(len(trace_hashes) == 4 and len(set(trace_hashes)) == 4,
            "Four distinct original traces required across both modes")
    return {"schema": SCHEMA, "candidate": candidate, "status": "PASS",
            "browserCases": 4, "unitCases": 26, "modeResults": modes,
            "unitResult": unit_result, "build": build_result,
            "committedSource": committed_source,
            "productionAcceptance": False, "brandedAccountAcceptance": False,
            "original153Changed": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", required=True, type=Path)
    parser.add_argument("--repository", required=True, type=Path)
    parser.add_argument("--candidate", required=True)
    parser.add_argument("--dist", required=True, type=Path)
    args = parser.parse_args()
    value = verify_all(args.evidence, args.repository, args.candidate, args.dist)
    print(json.dumps(value, indent=2))


if __name__ == "__main__":
    main()
