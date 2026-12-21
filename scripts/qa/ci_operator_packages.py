"""Execute only the two original synthetic package operator lanes in CI.

These seven source cases (13 browser executions) never qualify the separate
private Tzila case or publish the trusted eight-case operator status.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import threading
import uuid
import zipfile
from urllib.parse import urlsplit

from ci_managed_previews import require, verify_container
from quality_managed_preview_ci import routing
from operator_container_resources import ResourceSampler, admit_docker_init, bind_container_init, verify_docker_init

ROOT = Path(__file__).resolve().parents[2]
TOOLCHAIN = "esbuild@0.28.2;react@19.3.0;ffmpeg@5.1.9"
LANES = {
    "package-runtime": (6, ["chromium", "webkit"], 3900),
    "package-sequence": (1, ["chromium"], 600),
}
# The browser fanout lane keeps 40 Chromium or 20 WebKit displays open.
# Size its trusted browser harness independently of the unchanged nested
# package compiler's sandbox limits. Other lanes retain the original budget.
BROWSER_RESOURCES = {
    "package-runtime": {"memoryGiB": 11, "pids": 1536, "shmMiB": 1024, "cpus": 3},
    "package-sequence": {"memoryGiB": 4, "pids": 512, "shmMiB": 512, "cpus": 2},
}


def browser_resource_args(lane_name):
    budget = BROWSER_RESOURCES[lane_name]
    return ["--pids-limit", str(budget["pids"]),
            "--memory", f'{budget["memoryGiB"]}g', "--cpus", str(budget["cpus"]),
            "--shm-size", f'{budget["shmMiB"]}m']


def verify_browser_resources(lane_name, host):
    budget = BROWSER_RESOURCES[lane_name]
    expected = {"Memory": budget["memoryGiB"] * 1024**3,
                "PidsLimit": budget["pids"],
                "ShmSize": budget["shmMiB"] * 1024**2,
                "NanoCpus": budget["cpus"] * 10**9}
    require(all(host.get(key) == value for key, value in expected.items()),
            "Exact bounded browser harness resource profile required")
    return expected


# Exact existing fixture input, compared as data only; never evaluated here.
REJECTIONS = {
    "node": 'import fs from "node:fs"; export default function Stage(){return <p>{fs.readFileSync("/etc/passwd","utf8")}</p>}',
    "dynamic": 'export default function Stage(){const name="https://example.invalid/forbidden-egress"; import(name); return <p/>}',
    "css": 'import "https://example.invalid/external.css"; export default function Stage(){return <p/>}',
}

REJECTION_REASONS = {
    "node": "Dependency not allowed: node:fs",
    "dynamic": "Dynamic dependency not allowed",
    "css": "Dependency not allowed: https://example.invalid/external.css",
}


def utc():
    return datetime.now(timezone.utc).isoformat()


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def operator_lane(name, ledger=None):
    require(name in LANES, "Only the two reviewed synthetic package lanes are admitted")
    ledger = routing.read_ledger() if ledger is None else ledger
    matches = [lane for lane in ledger["operatorLanes"] if lane["name"] == name]
    require(len(matches) == 1, "Missing or duplicate original operator lane")
    lane = matches[0]
    count, projects, _ = LANES[name]
    require(len(lane["cases"]) == count and lane["projects"] == projects
            and not lane["existingGuardedCases"], "Original operator case contract changed")
    require(lane["config"] == f"playwright.{name}.config.ts",
            "Original operator configuration required")
    require(set(lane["files"]) == {case["file"] for case in lane["cases"]},
            "Original operator files required")
    return lane


def checked_file(path, root, limit=None, allow_empty=False):
    root = root.resolve(strict=True)
    path = Path(path)
    require(path.is_relative_to(root), "Evidence path outside the owned directory")
    require(all(not item.is_symlink() for item in [path, *path.parents]
                if item == root or item.is_relative_to(root)), "Symlink evidence forbidden")
    resolved = path.resolve(strict=True)
    require(resolved.is_relative_to(root) and resolved.is_file(), "Missing original evidence file")
    size = resolved.stat().st_size
    require((size > 0 or allow_empty) and (limit is None or size <= limit), "Empty or oversized evidence file")
    return resolved


def file_ref(path, root, limit=None):
    path = checked_file(path, root, limit)
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return {"path": str(path.relative_to(root)), "bytes": path.stat().st_size,
            "sha256": digest.hexdigest()}


def read_json(path, root):
    return json.loads(checked_file(path, root, 8_000_000).read_text(encoding="utf-8"))


def reported_error_kind(error):
    """Fixed message matches only; never raw error text or a root-cause claim."""
    message = error.get("message")
    if not isinstance(message, str) or not 0 < len(message) <= 32_768:
        return "UNCLASSIFIED"
    first = re.sub(r"\x1b\[[0-9;]*m", "", message.split("\n", 1)[0])
    first = first.removeprefix("Error: ").removeprefix("TimeoutError: ")
    sequence = re.match(r"Package presentation failed at ([a-z-]+): ", first)
    if sequence and sequence[1] in (
        "install-isolated-fixture",
        "root-platform-opening",
        "root-lobby-and-player-join",
        "root-start-leaves-ready-lobby",
        "visible-question-two-second-sequence",
        "question-frame-ready",
        "reading-no-vote-controls",
        "voting-controls-visible",
        "visible-phase-samples",
        "answers-not-early",
        "answers-not-late",
        "timer-not-early",
        "timer-not-late",
        "answer-timer-paint-skew",
        "reading-phase-visibility",
        "reading-phase-clock",
        "question-dom-continuity",
        "actual-vote-and-question-identity-through-results",
        "real-sdk-error-native-fallback",
        "new-question-sandbox-retry",
        "complete",
    ):
        return "PACKAGE_SEQUENCE_" + sequence[1].upper().replace("-", "_")
    if re.fullmatch(r"Test timeout of [0-9]{1,9}ms exceeded\.", first):
        return "TEST_TIMEOUT"
    api = re.fullmatch(
        r"(?:page|frame|browser|browserContext|locator)\.[A-Za-z][A-Za-z0-9]*: (.*)",
        first,
    )
    detail = api[1] if api else first
    if detail == "Target page, context or browser has been closed":
        return "TARGET_CLOSED"
    if detail in ("Page crashed", "Page crashed."):
        return "PAGE_CRASHED"
    if api and re.fullmatch(r"Timeout [0-9]{1,9}ms exceeded\.", detail):
        return "API_TIMEOUT"
    if api and first.startswith(("page.goto: ", "page.reload: ", "frame.goto: ")):
        for code in ("ERR_CONNECTION_REFUSED", "ERR_CONNECTION_RESET",
                     "ERR_NAME_NOT_RESOLVED", "ERR_TIMED_OUT", "ERR_ABORTED"):
            prefix = "net::" + code
            if detail == prefix or detail.startswith(prefix + " at "):
                return code
        if re.fullmatch(
                r'Navigation to "[^"\r\n]*" is interrupted by another navigation to "[^"\r\n]*"',
                detail):
            return "NAVIGATION_INTERRUPTED"
    return "UNCLASSIFIED"


def reported_error_context(error, filename):
    """Finite context labels only; never inspect cause, stack, or captured data."""
    detail = {"messageState": "ABSENT", "wrapper": None,
              "locationState": "ABSENT", "location": None}
    if "message" in error:
        message = error["message"]
        if not isinstance(message, str):
            detail["messageState"] = "NON_STRING"
        elif not message:
            detail["messageState"] = "EMPTY"
        elif len(message) > 32_768:
            detail["messageState"] = "OVER_BOUND"
        else:
            detail["messageState"] = "BOUNDED"
            first = re.sub(r"\x1b\[[0-9;]*m", "", message.split("\n", 1)[0])
            first = first.removeprefix("Error: ").removeprefix("AggregateError: ")
            detail["wrapper"] = {
                "Runtime display failure and cleanup errors": "DISPLAY_FAILURE_AGGREGATE",
                "Runtime participant setup and cleanup failed": "PARTICIPANT_SETUP_AGGREGATE",
            }.get(first)
    location = error.get("location")
    if location is None:
        return detail
    if not isinstance(location, dict):
        detail["locationState"] = "NON_OBJECT"
        return detail
    sources = (
        ("CURRENT_CASE", "packages/e2e/tests/" + filename),
        ("PACKAGE_INSTALL_HELPER", "packages/e2e/utils/package-install.ts"),
        ("PACKAGE_LOBBY_HELPER", "packages/e2e/utils/package-lobby.ts"),
    )
    detail["locationState"] = "OUTSIDE_KNOWN_SOURCES"
    for source, relative in sources:
        admitted = (relative, "/cleanup/" + relative, str(ROOT / relative))
        if source == "CURRENT_CASE":
            admitted += (filename,)
        if location.get("file") not in admitted:
            continue
        line, column = location.get("line"), location.get("column")
        if (type(line) is not int or type(column) is not int
                or not 1 <= line <= 1_000_000 or not 1 <= column <= 1_000_000):
            detail["locationState"] = "INVALID_COORDINATES"
            return detail
        detail["locationState"] = source
        detail["location"] = {"source": source, "line": line, "column": column}
        return detail
    return detail


def concurrent_error_context(summary, rows):
    """Optional post-run context for the two original concurrent-display identities."""
    try:
        cases = []
        for case_ordinal, (project, filename, title, test) in enumerate(rows):
            if (project not in ("chromium", "webkit")
                    or filename != "package-runtime-load.spec.ts"
                    or title != "concurrent package displays keep authoritative pause, results and reconnect"
                    or not test["results"]):
                continue
            result = test["results"][0]
            if (result["status"] == "passed" and not result["errors"]
                    and result.get("error") is None):
                continue
            primary = result.get("error")
            primary_source = "RESULT_ERROR" if primary is not None else "NONE"
            if primary is None and result["errors"]:
                primary, primary_source = result["errors"][0], "ERRORS_FIRST"
            cases.append({
                "caseOrdinal": case_ordinal, "project": project,
                "primarySource": primary_source,
                "primary": reported_error_context(primary, filename) if primary is not None else None,
                "errors": [
                    {"ordinal": ordinal, **reported_error_context(error, filename)}
                    for ordinal, error in enumerate(result["errors"])
                ],
            })
        if not cases:
            return summary
        enriched = {**summary, "concurrentErrorContext": {
            "diagnosticOnly": True, "basis": "bounded-fields-not-root-cause", "cases": cases,
        }}
        if len(json.dumps(enriched).encode("utf-8")) <= 16_384:
            return enriched
    except Exception:
        # Optional context must never replace the original bounded projection.
        pass
    return summary


def failure_diagnostic(lane, evidence, *, include_context=False):
    """Public failure metadata only; never a browser or operator acceptance."""
    unavailable = {
        "diagnosticOnly": True, "status": "UNAVAILABLE",
        "reportedIdentities": None, "recordedResults": None,
        "firstRecordedFailure": None,
    }
    reason = "REPORT_UNAVAILABLE"
    report_ref = None
    try:
        path = checked_file(evidence / "playwright-report.json", evidence, 8_000_000)
        with path.open("rb") as stream:
            raw = stream.read(8_000_001)
        require(0 < len(raw) <= 8_000_000, "Diagnostic report size limit")
        report_ref = {"path": "playwright-report.json", "bytes": len(raw),
                      "sha256": hashlib.sha256(raw).hexdigest()}
        reason = "MALFORMED_REPORT"
        report = json.loads(raw)
        require(isinstance(report, dict) and isinstance(report.get("suites"), list)
                and isinstance(report.get("errors"), list), "Diagnostic report shape")
        require(len(report["errors"]) <= 32
                and all(isinstance(error, dict) for error in report["errors"]),
                "Diagnostic global error bound")
        expected = set(routing.expected_identities(lane))
        require(0 < len(expected) <= 12, "Diagnostic original identity bound")
        pending = [(suite, 0) for suite in report["suites"]]
        nodes = 0
        while pending:
            require(nodes + len(pending) <= 64, "Diagnostic suite bound")
            suite, depth = pending.pop()
            nodes += 1
            require(isinstance(suite, dict) and depth <= 8
                    and isinstance(suite.get("title"), str), "Diagnostic suite shape")
            specs, children = suite.get("specs", []), suite.get("suites", [])
            require(isinstance(specs, list) and len(specs) <= 12
                    and isinstance(children, list) and len(children) <= 64,
                    "Diagnostic suite members")
            for spec in specs:
                require(isinstance(spec, dict) and isinstance(spec.get("file"), str)
                        and isinstance(spec.get("title"), str)
                        and isinstance(spec.get("tests"), list)
                        and len(spec["tests"]) <= 12, "Diagnostic case shape")
            pending.extend((child, depth + 1) for child in children)
        rows = routing.report_cases(report)
        reason = "UNRECOGNIZED_REPORT_IDENTITY"
        identities = [row[:3] for row in rows]
        require(len(rows) <= len(expected) and len(set(identities)) == len(rows)
                and set(identities) <= expected, "Diagnostic identity mismatch")
        reason = "MALFORMED_REPORT"
        categories = {"passed": None, "failed": "TEST_FAILURE",
                      "timedOut": "TEST_TIMEOUT", "interrupted": "TEST_INTERRUPTED",
                      "skipped": "SKIPPED_RESULT"}
        records = []
        enriched_records = []
        counts = {status: 0 for status in categories}
        first = None
        for project, filename, title, test in rows:
            require(isinstance(test, dict)
                    and test.get("status") in ("expected", "unexpected", "flaky", "skipped")
                    and isinstance(test.get("results"), list)
                    and len(test["results"]) <= 1, "Diagnostic result shape")
            item = {"project": project, "file": filename, "title": title,
                    "outcome": test["status"], "resultStatus": None,
                    "category": "NO_RECORDED_RESULT", "location": None,
                    "reportedErrorKind": None}
            reported_errors = None
            if test["results"]:
                result = test["results"][0]
                require(isinstance(result, dict) and result.get("status") in categories
                        and type(result.get("retry")) is int and result["retry"] == 0
                        and isinstance(result.get("errors"), list)
                        and len(result["errors"]) <= 32
                        and all(isinstance(error, dict) for error in result["errors"])
                        and (result.get("error") is None
                             or isinstance(result["error"], dict)), "Diagnostic result fields")
                reported_errors = []
                for ordinal, error in enumerate(result["errors"]):
                    detail = {"ordinal": ordinal,
                              "reportedErrorKind": reported_error_kind(error),
                              "location": None}
                    error_location = error.get("location")
                    relative_file = "packages/e2e/tests/" + filename
                    if (isinstance(error_location, dict)
                            and error_location.get("file") in
                            (filename, relative_file, "/cleanup/" + relative_file,
                             str(ROOT / relative_file))
                            and type(error_location.get("line")) is int
                            and type(error_location.get("column")) is int
                            and 1 <= error_location["line"] <= 1_000_000
                            and 1 <= error_location["column"] <= 1_000_000):
                        detail["location"] = {"file": relative_file,
                                              "line": error_location["line"],
                                              "column": error_location["column"]}
                    reported_errors.append(detail)
                status = result["status"]
                counts[status] += 1
                errors = result["errors"] or ([result["error"]] if result.get("error") else [])
                category = categories[status] or ("REPORTED_ERROR" if errors else None)
                primary_error = result.get("error")
                if primary_error is None and errors:
                    primary_error = errors[0]
                item.update(
                    resultStatus=status, category=category,
                    reportedErrorKind=(reported_error_kind(primary_error)
                                       if primary_error is not None else None),
                )
                location = errors[0].get("location") if errors else None
                relative = "packages/e2e/tests/" + filename
                if (isinstance(location, dict)
                        and location.get("file") in
                        (filename, relative, "/cleanup/" + relative, str(ROOT / relative))
                        and type(location.get("line")) is int
                        and type(location.get("column")) is int
                        and 1 <= location["line"] <= 1_000_000
                        and 1 <= location["column"] <= 1_000_000):
                    item["location"] = {"file": relative, "line": location["line"],
                                        "column": location["column"]}
                if first is None and category in (
                        "TEST_FAILURE", "TEST_TIMEOUT", "TEST_INTERRUPTED", "REPORTED_ERROR"):
                    first = dict(item)
            records.append(item)
            enriched_records.append({**item, "reportedErrors": reported_errors})
        summary = {
            "diagnosticOnly": True, "status": "COLLECTED", "report": report_ref,
            "reportedIdentities": len(records), "recordedResults": sum(counts.values()),
            "identitiesComplete": set(identities) == expected,
            "resultStatusCounts": counts, "globalErrorCount": len(report["errors"]),
            "globalErrorCategory": "PLAYWRIGHT_GLOBAL_ERROR" if report["errors"] else None,
            "firstRecordedFailure": first, "selectionOrder": "report-order-not-time-order",
            "reportedErrorKindBasis": "fixed-message-match-not-root-cause",
            "cases": records,
        }
        require(len(json.dumps(summary).encode("utf-8")) <= 16_384,
                "Diagnostic public output bound")
        # This optional field is a complete projection of result.errors only.
        # If enrichment does not fit, absence means unavailable, never no errors.
        enriched = {**summary, "cases": enriched_records}
        if len(json.dumps(enriched).encode("utf-8")) <= 16_384:
            return concurrent_error_context(enriched, rows) if include_context else enriched
        return summary
    except Exception:
        return {**unavailable, "reason": reason, "report": report_ref}


def verify_image(image, image_id, revision):
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", image_id), "Immutable image ID required")
    require(re.fullmatch(r"[0-9a-f]{40}", revision), "Exact candidate revision required")
    require(image["Id"] == image_id
            and image["Config"]["Labels"].get("org.opencontainers.image.revision") == revision,
            "Toolchain image belongs to another candidate")


def verify_report(lane, report, evidence):
    verified = routing.verify_result(lane, report)
    artifacts = []
    paths = set()
    for project, filename, title, test in routing.report_cases(report):
        require(len(test["results"]) == 1, "Retries cannot qualify an operator lane")
        result = test["results"][0]
        require(result["retry"] == 0 and result["errors"] == [], "Unclean original browser result")
        traces = [item for item in result.get("attachments", []) if item["name"] == "trace"]
        require(len(traces) == 1, "Exactly one original trace required for each execution")
        path = PurePosixPath(traces[0]["path"])
        require(path.is_relative_to("/evidence") and ".." not in path.parts,
                "Trace must belong to the owned evidence mount")
        local = evidence / path.relative_to("/evidence")
        ref = file_ref(local, evidence)
        require(ref["path"] not in paths, "A trace cannot qualify two executions")
        paths.add(ref["path"])
        artifacts.append({"project": project, "file": filename, "title": title, **ref})
    return {**verified, "artifacts": artifacts, "productionAcceptance": False,
            "operatorStatusAccepted": False, "stagedTzilaExecuted": False}


def fixture_identity(manifest, lane_name, revision):
    require(manifest.get("format") == "tadazz-package" and manifest.get("formatVersion") == 1,
            "Original synthetic package manifest required")
    package_id = manifest.get("id", "")
    if lane_name == "package-sequence":
        style = f"sequence-{revision[:12]}"
        require(package_id == f"fixture-complete-{style}", "Unexpected sequence build")
        return "sequence", "fixture-" + style, False, None
    if package_id.startswith("game-"):
        project = re.fullmatch(r"Synthetic complete (chromium|webkit)-arcade",
                               manifest.get("displayName", ""))
        require(project is not None and re.fullmatch(r"game-[0-9a-f]{12}-[0-9a-f]{8}", package_id),
                "Unexpected exported-game build fixture")
        require(manifest.get("contents") == [
            {"kind": "game", "id": "exported-game", "path": "games/export.json", "demo": False}
        ], "Only the original one-file game's export is admitted")
        return f"{project[1]}-exported-game", "", True, None
    match = re.fullmatch(
        r"fixture-(complete|theme|declarative)-(chromium|webkit)-"
        r"(managed-client|load-[0-9]+|heavy-[0-9]+|declarative|arcade|cinematic|reject-(?:node|dynamic|css))",
        package_id,
    )
    require(match is not None, "Unexpected package build fixture")
    kind, project, style = match.groups()
    category = re.sub(r"-(?:[0-9]+)$", "", style)
    expected_kind = ("theme" if category.startswith("reject-") or category == "cinematic"
                     else "declarative" if category == "declarative" else "complete")
    require(kind == expected_kind, "Fixture kind does not match the original case")
    rejection = category.removeprefix("reject-") if category.startswith("reject-") else None
    return f"{project}-{category}", f"fixture-{project}-{style}", category == "declarative", rejection


def zip_member(archive, name, limit):
    matches = [item for item in archive.infolist() if item.filename == name]
    require(len(matches) == 1 and 0 < matches[0].file_size <= limit, "Missing or oversized fixture member")
    return archive.read(matches[0])


def expected_builds(lane_name):
    if lane_name == "package-sequence":
        return {"sequence"}
    return {f"{project}-{category}" for project in ("chromium", "webkit")
            for category in ("managed-client", "load", "heavy", "declarative", "arcade",
                             "cinematic", "exported-game", "reject-node", "reject-dynamic", "reject-css")}


def build_diagnostics(evidence):
    path = checked_file(evidence / "builder.log", evidence, 8_000_000, allow_empty=True)
    text = path.read_text(encoding="utf-8")
    headers = list(re.finditer(r"(?m)^Private build diagnostic (\S+) (-?\d+)[ \t]*", text))
    diagnostics = {}
    for index, header in enumerate(headers):
        job = header[1]
        require(job not in diagnostics, "Repeated build failure diagnostic")
        end = headers[index + 1].start() if index + 1 < len(headers) else len(text)
        diagnostics[job] = {"exit": int(header[2]), "text": text[header.end():end]}
    return diagnostics



def verify_export_lineage(evidence, project, arcade, exported):
    """Bind the extra real build to the original test's install/export bytes."""
    report = read_json(evidence / "playwright-report.json", evidence)
    title = ("one-file complete React installation without review, independent layouts, "
             "live core and sandbox boundary")
    matches = [test for engine, filename, case, test in routing.report_cases(report)
               if engine == project and filename == "package-runtime.spec.ts" and case == title]
    require(len(matches) == 1 and len(matches[0]["results"]) == 1,
            "Original one-file execution required for export lineage")
    attachments = [item for item in matches[0]["results"][0].get("attachments", [])
                   if item.get("name") == "trace"]
    require(len(attachments) == 1, "Original one-file trace required for export lineage")
    trace_path = PurePosixPath(attachments[0]["path"])
    require(trace_path.is_relative_to("/evidence") and ".." not in trace_path.parts,
            "Export trace must belong to the owned evidence")
    trace = checked_file(evidence / trace_path.relative_to("/evidence"), evidence)
    source_digest = arcade["source"]["sha256"]
    upload = arcade["job"].name
    imported_upload = exported["job"].name
    with zipfile.ZipFile(trace) as archive:
        snapshots = []
        for member in archive.infolist():
            if not member.filename.endswith(".network"):
                continue
            # Playwright creates an empty network stream for idle contexts.
            # Still require a unique, readable member. Actual install, export
            # and reimport responses below must each be present exactly once.
            if member.file_size == 0:
                require(sum(item.filename == member.filename for item in archive.infolist()) == 1
                        and archive.read(member) == b"", "Ambiguous empty network stream")
                continue
            for line in zip_member(archive, member.filename, 32_000_000).splitlines():
                snapshot = json.loads(line).get("snapshot", {})
                request = snapshot.get("request", {})
                url = urlsplit(request.get("url", ""))
                if (request.get("method") == "POST" and url.scheme == "http"
                        and url.netloc == "127.0.0.1:3190"):
                    snapshots.append((url.path, snapshot.get("response", {})))

        def response(path, status):
            found = [value for url, value in snapshots if url == path]
            require(len(found) == 1 and found[0].get("status") == status,
                    "Missing or ambiguous original install/export response")
            content = found[0].get("content", {})
            member = PurePosixPath(content.get("_file", ""))
            require(member.is_relative_to("resources") and ".." not in member.parts,
                    "Original trace response body required")
            body = zip_member(archive, str(member), 100_000_000)
            require(content.get("size") == len(body), "Trace response size mismatch")
            return body

        installed = json.loads(response(f"/api/packages/uploads/{upload}/install", 201))
        games = installed.get("installedGames", [])
        require(isinstance(games, list) and len(games) == 2 and isinstance(games[0], str),
                "Original complete fixture must install both games")
        game = games[0]
        require(re.fullmatch(r"[0-9a-f-]{36}", game), "Original installed game identity required")
        body = response(f"/api/packages/uploads/{upload}/games/{game}/export", 200)
        digest = hashlib.sha256(body).hexdigest()
        require(digest == exported["source"]["sha256"],
                "Exported build is not the exact original export response")
        imported = json.loads(response(f"/api/packages/uploads/{imported_upload}/install", 201))
        imported_games = imported.get("installedGames", [])
        require(isinstance(imported_games, list) and len(imported_games) == 1
                and isinstance(imported_games[0], str) and imported_games[0] not in games,
                "The original exported game must be imported as a new game")

    original = arcade["manifest"]
    manifest = exported["manifest"]
    require(manifest["id"] == f"game-{source_digest[:12]}-{game[:8]}",
            "Export manifest does not bind the original source and installed game")
    require(all(manifest.get(key) == original.get(key)
                for key in ("format", "formatVersion", "version", "displayName", "author", "requires")),
            "Export changed the original package identity metadata")
    assets = [item for item in original["files"]
              if item.get("kind") not in ("descriptor", "source", "style")]
    files = manifest.get("files", [])
    require(len(files) == len(assets) + 1 and files[:-1] == assets,
            "Export must retain the original asset inventory and rights")
    with zipfile.ZipFile(exported["job"] / "source.tadazz") as archive:
        document = zip_member(archive, "games/export.json", 1_000_000)
        require(files[-1] == {
            "path": "games/export.json", "kind": "descriptor", "bytes": len(document),
            "sha256": hashlib.sha256(document).hexdigest(), "rights": "owner-authorized",
            "provenance": "Authenticated owner export of authored game; original asset rights retained",
            "exportable": True,
        }, "Exported game descriptor must bind its actual bytes")
    return {"project": project, "sourceUpload": upload, "installedGame": game,
            "importedUpload": imported_upload, "importedGame": imported_games[0],
            "exportSha256": digest, "trace": file_ref(trace, evidence)}

def verify_builds(store, evidence, lane_name, revision):
    builds = []
    records = {}
    identities = set()
    rejected_jobs = set()
    diagnostics = build_diagnostics(evidence)
    requests = sorted(store.glob("*/jobs/*/request.json"))
    results = sorted(store.glob("*/jobs/*/result.json"))
    require({path.parent for path in requests} == {path.parent for path in results},
            "Every original request must have exactly its own final build receipt")
    for request_path in requests:
        job = request_path.parent
        request = read_json(request_path, evidence)
        result_path = job / "result.json"
        result = read_json(result_path, evidence)
        source = checked_file(job / "source.tadazz", evidence, 100_000_000)
        source_ref = file_ref(source, evidence)
        require(request.get("uploadId") == job.name, "Build request does not match its job")
        require(request.get("sourceDigest") == source_ref["sha256"]
                and result.get("sourceDigest") == source_ref["sha256"],
                "Build receipt does not bind the actual source archive")
        with zipfile.ZipFile(source) as archive:
            require(len(archive.infolist()) <= 4096, "Unexpected fixture archive inventory")
            manifest = json.loads(zip_member(archive, "manifest.json", 1_000_000))
            identity, theme, declarative, rejection = fixture_identity(manifest, lane_name, revision)
            require(identity not in identities, "Duplicate fixture build receipt")
            identities.add(identity)
            records[identity] = {"job": job, "manifest": manifest, "source": source_ref}
            expected_themes = [] if declarative else [{"id": theme, "entry": "theme/src/entry.tsx"}]
            require(request.get("themes") == expected_themes, "Build request theme identity changed")
            item = {"identity": identity, "source": source_ref,
                    "request": file_ref(request_path, evidence),
                    "receipt": file_ref(result_path, evidence)}
            if rejection:
                entry = zip_member(archive, "theme/src/entry.tsx", 64_000)
                inventory = [item for item in manifest["files"] if item["path"] == "theme/src/entry.tsx"]
                require(entry == REJECTIONS[rejection].encode("utf-8")
                        and len(inventory) == 1
                        and inventory[0]["bytes"] == len(entry)
                        and inventory[0]["sha256"] == hashlib.sha256(entry).hexdigest(),
                        "Expected rejection must use the exact original compiler fixture")
                require(result == {"sourceDigest": source_ref["sha256"], "error": "BUILD_REJECTED"}
                        and not (job / "bundle.json").exists(),
                        "Expected compiler rejection was missing, timed out, or emitted a bundle")
                diagnostic = diagnostics.get(job.name, {})
                require(diagnostic.get("exit") == 1
                        and "TADAZZ_BUILD_REJECTED" in diagnostic.get("text", "")
                        and REJECTION_REASONS[rejection] in diagnostic.get("text", ""),
                        "Rejection must identify the intended compiler policy, not a media or infrastructure error")
                rejected_jobs.add(job.name)
                item.update({"outcome": "expected-rejection",
                             "policyReason": REJECTION_REASONS[rejection],
                             "diagnosticSha256": hashlib.sha256(diagnostic["text"].encode()).hexdigest()})
            else:
                bundle_path = job / "bundle.json"
                bundle = file_ref(bundle_path, evidence, 8_000_000)
                require(not result.get("error") and result.get("mediaValidated") is True
                        and result.get("toolchain") == TOOLCHAIN
                        and result.get("outputDigest") == bundle["sha256"],
                        "Actual pinned media-validated build required")
                output = read_json(bundle_path, evidence)
                require(isinstance(output, dict) and set(output) == {item["id"] for item in expected_themes},
                        "Built renderer does not match the requested themes")
                item.update({"outcome": "success", "bundle": bundle})
            builds.append(item)
    require(set(diagnostics) == rejected_jobs, "Unexpected or missing job failure diagnostics")
    require(identities == expected_builds(lane_name), "Missing or extra original fixture builds")
    exports = ([verify_export_lineage(evidence, project, records[f"{project}-arcade"],
                                     records[f"{project}-exported-game"])
                for project in ("chromium", "webkit")] if lane_name == "package-runtime" else [])
    return {"builds": builds, "successful": sum(item["outcome"] == "success" for item in builds),
            "expectedRejections": sum(item["outcome"] == "expected-rejection" for item in builds),
            "exportLineage": exports}


def verify_sequence(proof, revision, source_run):
    require(proof.get("revision") == revision and proof.get("sourceRun") == source_run,
            "Sequence proof belongs to another candidate or run")
    require(proof.get("passed") is True and proof.get("currentStep") == "complete"
            and "failure" not in proof and "failureState" not in proof, "Sequence proof is incomplete")
    require(all(proof.get(section, {}).get("passed") is True for section in
                ("sequence", "continuity", "fallbackLatch", "newQuestionRetry")),
            "Every original presentation proof section must pass")
    return {"revision": revision, "sourceRun": source_run, "allFourSectionsPassed": True}


def source_refs(lane):
    paths = [
        "scripts/qa/ci_operator_packages.py", "scripts/qa/ci_managed_previews.py",
        "scripts/qa/operator_container_resources.py",
        "scripts/qa/quality_managed_preview_ci.py", "scripts/qa/ci-e2e-routing.py",
        "scripts/qa/managed-preview-ci.Dockerfile", "scripts/qa/package-build-worker.py",
        "scripts/qa/start-package-server.ts", "scripts/qa/package-fixture-accounts.ts",
        "packages/e2e/ci-case-routing.json",
        "extensions/qa/package-builder.ts", "extensions/qa/package-runtime-server.ts",
        "extensions/qa/package-runtime-tls-server.ts", "extensions/src/testkit/package-fixtures.ts",
        "extensions/src/testkit/package-theme-source.ts",
        "extensions/src/testkit/package-heavy-workload.ts",
        "packages/e2e/utils/package-install.ts", "packages/e2e/utils/package-auth.ts",
        "packages/e2e/utils/package-lobby.ts",
        "packages/e2e/" + lane["config"],
        *["packages/e2e/tests/" + name for name in lane["files"]],
    ]
    return [file_ref(ROOT / name, ROOT) for name in paths]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", required=True)
    parser.add_argument("--lane", required=True, choices=tuple(LANES))
    args = parser.parse_args()
    require(os.environ.get("GITHUB_ACTIONS") == "true"
            and os.environ.get("TQL_PACKAGE_CI_ISOLATED") == "1", "Disposable GitHub CI only")
    require(os.getuid() != 0, "Use the ordinary CI runner user")
    lane = operator_lane(args.lane)
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    subprocess.run(["git", "diff", "--quiet", "HEAD"], cwd=ROOT, check=True)
    image = json.loads(subprocess.check_output(["docker", "image", "inspect", args.image], text=True))[0]
    verify_image(image, args.image, revision)
    evidence = ROOT / "work/quality-lab/operator-packages" / args.lane
    require(not evidence.exists(), "Original evidence directory already exists")
    evidence.mkdir(parents=True)
    evidence = evidence.resolve(strict=True)
    suffix = uuid.uuid4().hex[:8]
    source_run = f"tadazz-codex-{revision[:12]}-{suffix}"
    config_name = (f"package-staging-presentation-{revision[:12]}-{suffix}"
                   if args.lane == "package-sequence" else "package-staging-operator-runtime")
    config = evidence / config_name
    store = config / "extensions/packages"
    store.mkdir(parents=True)
    name = "tql-operator-packages-" + uuid.uuid4().hex
    worker = ROOT / "scripts/qa/package-build-worker.py"
    sources = source_refs(lane)
    receipt = {
        "schemaVersion": 1, "startedAt": utc(), "lane": args.lane, "candidate": revision,
        "toolchainImage": args.image, "sourceRun": source_run, "sourceArtifacts": sources,
        "runtimeNetwork": "none", "expectedCases": len(lane["cases"]),
        "expectedBrowserExecutions": len(lane["cases"]) * len(lane["projects"]),
        "productionAcceptance": False, "operatorStatusAccepted": False,
        "stagedTzilaExecuted": False, "status": "FAIL",
    }
    (evidence / "revision.txt").write_text(revision + "\n")
    write_json(evidence / "toolchain.json", {"id": image["Id"], "revision": revision})
    base = [
        "docker", "run", "--init", "--name", name, "--network", "none", "--read-only",
        "--user", f"{os.getuid()}:{os.getgid()}", "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges", *browser_resource_args(args.lane),
        "--tmpfs", "/tmp:rw,nosuid,size=512m",
        "--mount", f"type=bind,src={evidence},dst=/evidence",
        "--env", "TADAZZ_REMOTE_QA=1",
        "--env", f"TADAZZ_PACKAGE_QA_CONFIG_PATH=/evidence/{config_name}",
        "--env", "PLAYWRIGHT_JSON_OUTPUT_FILE=/evidence/playwright-report.json",
        "--env", "PLAYWRIGHT_BROWSERS_PATH=/opt/playwright",
    ]
    if args.lane == "package-sequence":
        base += ["--env", f"TADAZZ_PACKAGE_PRESENTATION_SHA={revision}",
                 "--env", f"TADAZZ_PACKAGE_PRESENTATION_SOURCE_RUN={source_run}",
                 "--env", "TADAZZ_PACKAGE_QA_EVIDENCE=/evidence/browser"]
    base += ["--workdir", "/cleanup/packages/e2e", "--entrypoint", "node"]
    test = ["node_modules/@playwright/test/cli.js", "test", "--config=" + lane["config"],
            *["(^|/)" + re.escape(filename) + "$" for filename in lane["files"]],
            "--workers=1", "--retries=0"]
    stopped = threading.Event()
    errors = []
    calls = []

    def broker():
        with (evidence / "builder.log").open("w") as log:
            while not stopped.is_set():
                try:
                    result = subprocess.run([sys.executable, str(worker), str(store), "--image", args.image],
                                            cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, timeout=130)
                    calls.append({"at": utc(), "exit": result.returncode})
                    require(result.returncode == 0, "Original isolated build worker failed")
                except Exception as error:
                    errors.append(str(error))
                    stopped.set()
                    return
                stopped.wait(1)

    thread = threading.Thread(target=broker)
    resource_sampler = None
    init_admission = None
    init_contract = None
    receipt["resourceEvidence"] = {"diagnosticOnly": True, "status": "NOT_STARTED"}
    try:
        init_admission = admit_docker_init()
        require(len((json.dumps(init_admission, indent=2) + "\n").encode()) <= 65536,
                "Init host metadata bound")
        write_json(evidence / "container-init-host.json", init_admission)
        receipt["initHostEvidence"] = file_ref(evidence / "container-init-host.json", evidence)
        listing = subprocess.run([*base, "--rm", args.image, *test, "--list"],
                                 cwd=ROOT, capture_output=True, text=True, timeout=60)
        (evidence / "discovery.txt").write_text(listing.stdout)
        (evidence / "discovery-stderr.log").write_text(listing.stderr)
        require(listing.returncode == 0, "Original operator discovery failed")
        write_json(evidence / "discovery-verification.json", routing.verify_list(lane, listing.stdout))
        verify_docker_init(init_admission)
        launched = subprocess.run([*base, "--detach", args.image, *test, "--output=/evidence/artifacts",
                        "--trace=on", "--reporter=list,json"], cwd=ROOT, check=True,
                       capture_output=True, text=True, timeout=60)
        observed = json.loads(subprocess.check_output(["docker", "inspect", name], text=True))[0]
        verify_container(observed, evidence)
        verified_budget = verify_browser_resources(args.lane, observed["HostConfig"])
        require(observed["Image"] == args.image, "Runtime does not use the verified immutable image")
        write_json(evidence / "runtime-boundary.json", {
            "network": observed["HostConfig"]["NetworkMode"],
            "readonly": observed["HostConfig"]["ReadonlyRootfs"], "user": observed["Config"]["User"],
            "ports": observed["HostConfig"].get("PortBindings"),
            "mountDestinations": [mount["Destination"] for mount in observed["Mounts"]],
            "memoryBytes": observed["HostConfig"]["Memory"], "nanoCpus": observed["HostConfig"]["NanoCpus"],
            "pidsLimit": verified_budget["PidsLimit"], "shmBytes": verified_budget["ShmSize"],
        })
        init_contract = bind_container_init(launched.stdout.strip(), observed, init_admission)
        require(len((json.dumps(init_contract, indent=2) + "\n").encode()) <= 65536,
                "Init process binding metadata bound")
        write_json(evidence / "container-init-binding.json", init_contract)
        receipt["initBindingEvidence"] = file_ref(evidence / "container-init-binding.json", evidence)
        try:
            resource_sampler = ResourceSampler(evidence, launched.stdout.strip(), observed,
                                               init_contract=init_contract).start()
        except Exception as error:
            receipt["resourceEvidence"] = {
                "diagnosticOnly": True, "status": "ERROR", "errorType": type(error).__name__,
            }
        thread.start()
        completed = subprocess.run(["docker", "wait", name], capture_output=True, text=True,
                                   timeout=LANES[args.lane][2])
        require(completed.returncode == 0, "Cannot observe browser completion")
        receipt["browserExit"] = int(completed.stdout.strip())
        require(receipt["browserExit"] == 0, "Actual original operator browser journey failed")
        stopped.set()
        thread.join(timeout=135)
        require(not thread.is_alive() and not errors, "Build broker did not finish cleanly")
        write_json(evidence / "result-verification.json",
                   verify_report(lane, read_json(evidence / "playwright-report.json", evidence), evidence))
        receipt["buildVerification"] = verify_builds(store, evidence, args.lane, revision)
        if args.lane == "package-sequence":
            proof_path = evidence / "browser/package-presentation-proof.json"
            receipt["sequenceVerification"] = {
                **verify_sequence(read_json(proof_path, evidence), revision, source_run),
                "artifact": file_ref(proof_path, evidence),
            }
        require(subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip() == revision
                and source_refs(lane) == sources, "Candidate source changed during execution")
        subprocess.run(["git", "diff", "--quiet", "HEAD"], cwd=ROOT, check=True)
        receipt["status"] = "PASS"
    except Exception as error:
        receipt["error"] = str(error)
    finally:
        stopped.set()
        if thread.ident is not None:
            thread.join(timeout=135)
        if thread.is_alive() or errors:
            receipt["status"] = "FAIL"
            receipt.setdefault("error", "Build broker did not finish cleanly")
        if resource_sampler is not None:
            try:
                receipt["resourceEvidence"] = resource_sampler.finish()
            except Exception as error:
                receipt["resourceEvidence"] = {
                    "diagnosticOnly": True, "status": "ERROR", "errorType": type(error).__name__,
                }
        try:
            log = subprocess.run(["docker", "logs", name], capture_output=True, text=True, timeout=30)
            (evidence / "browser.log").write_text(log.stdout + log.stderr)
        except Exception as error:
            receipt["status"] = "FAIL"
            receipt["logCollectionError"] = str(error)
        try:
            removed = subprocess.run(["docker", "rm", "--force", name], capture_output=True, text=True, timeout=30)
            receipt["cleanupExit"] = removed.returncode
            if removed.returncode != 0 and "browserExit" in receipt:
                receipt["status"] = "FAIL"
                receipt.setdefault("error", "Owned runtime container cleanup failed")
        except Exception as error:
            receipt["status"] = "FAIL"
            receipt["cleanupError"] = str(error)
        if init_admission is not None:
            try:
                receipt["initHostBookend"] = verify_docker_init(init_admission)
            except Exception:
                receipt["status"] = "FAIL"
                receipt["initHostBookend"] = {"unchanged": False}
                receipt.setdefault("error", "Admitted container init dependency changed or became unavailable")
        receipt["completedAt"] = utc()
        receipt["brokerCalls"] = calls
        receipt["brokerErrors"] = errors
        if receipt["status"] == "FAIL":
            receipt["failureDiagnostic"] = failure_diagnostic(lane, evidence, include_context=True)
        write_json(evidence / "receipt.json", receipt)
    print(json.dumps({key: value for key, value in receipt.items()
                      if key not in ("sourceArtifacts", "brokerCalls", "buildVerification")}))
    return 0 if receipt["status"] == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
