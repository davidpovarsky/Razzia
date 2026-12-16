"""Check the declared E2E routing against real Playwright discovery and results.

This helper never starts a server, opts into private/live tests, or executes
operator cases. Their gate requires a trusted status for the same candidate.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlparse

# Discovery and result checks must not create untracked first-party inputs.
sys.dont_write_bytecode = True

from quality_lab import verify_artifact


ROOT = Path(__file__).resolve().parents[2]
LEDGER = ROOT / "packages/e2e/ci-case-routing.json"
OPERATOR_CONTEXT = "Tadazz / operator E2E"
OPERATOR_CREATOR = {"login": "davidpovarsky", "id": 202663769}
ADDITIONAL_ORDINARY_IDENTITIES = (
    (
        "studio-native-parity.spec.ts",
        "Support deep links select native controls without discarding unsaved input",
    ),
)


def identity(case):
    return case["file"], case["title"]


def validate_reviewed_identities(ledger, actual, root=ROOT):
    baseline_ref = ledger["originalCaseBaseline"]
    verify_artifact(baseline_ref, root)
    baseline = json.loads((root / baseline_ref["path"]).read_text())
    assert baseline["schemaVersion"] == 1
    assert re.fullmatch(r"[0-9a-f]{40}", baseline["sourceCommit"])
    expected = [identity(case) for case in baseline["cases"]]
    assert len(expected) == len(set(expected)) == 153
    migrated = set()
    for migration in ledger.get("identityMigrations", []):
        before = (migration["file"], migration["previousTitle"])
        after = (migration["file"], migration["currentTitle"])
        assert before in expected and before not in migrated
        assert after not in expected and before != after
        assert migration["reason"].strip() and migration["approvedAt"].strip()
        assert re.fullmatch(r"https://app\.asana\.com/0/[0-9]+/[0-9]+", migration["requirementReference"])
        verify_artifact(migration["authorityArtifact"], root)
        expected[expected.index(before)] = after
        migrated.add(before)
    require_exact_identities(actual, expected)


def additional_ordinary_cases(ledger):
    additions = ledger.get("additionalOrdinaryCases", [])
    count = ledger.get("additionalOrdinarySourceCases", 0)
    assert type(count) is int and count >= 0
    assert isinstance(additions, list) and len(additions) == count
    for case in additions:
        assert isinstance(case, dict) and set(case) == {"file", "title"}
        assert isinstance(case["file"], str) and isinstance(case["title"], str)
        assert case["file"] and case["title"]
    identities = [identity(case) for case in additions]
    require_exact_identities(identities, ADDITIONAL_ORDINARY_IDENTITIES)
    originals = [case for lane in [*ledger["lanes"], *ledger["operatorLanes"]]
                 for case in lane["cases"]]
    assert not set(identities) & set(map(identity, originals))
    ordinary = [lane for lane in ledger["lanes"] if lane["name"] == "ordinary"]
    assert len(ordinary) == 1
    assert {case["file"] for case in additions} <= set(ordinary[0]["files"])
    dedicated = [*ledger["normalSpeedAcceptance"]["cases"],
                 *ledger["nativeFamilyAcceptance"]["cases"]]
    assert not set(identities) & set(map(identity, dedicated))
    return additions


def read_ledger():
    ledger = json.loads(LEDGER.read_text(encoding="utf-8"))
    assert ledger["schemaVersion"] == 1
    old = [case for lane in ledger["lanes"] for case in lane["cases"]]
    old += [case for lane in ledger["operatorLanes"] for case in lane["cases"]]
    identities = [(case["file"], case["title"]) for case in old]
    assert len(identities) == len(set(identities)) == 153
    validate_reviewed_identities(ledger, identities)
    assert len({case["file"] for case in old}) == 46
    assert sum(len(lane["cases"]) for lane in ledger["operatorLanes"]) == 8
    normal = ledger["normalSpeedAcceptance"]
    assert len(normal["cases"]) == 7
    assert not set(map(identity, normal["cases"])) & set(identities)
    family = ledger["nativeFamilyAcceptance"]
    assert len(family["cases"]) == 1
    assert not set(map(identity, family["cases"])) & (set(identities) | set(map(identity, normal["cases"])))
    assert family["existingGuardedCases"] == []
    all_lanes = [*ledger["lanes"], *ledger["operatorLanes"], normal, family]
    names = [lane["name"] for lane in all_lanes]
    assert len(names) == len(set(names))
    for lane in all_lanes:
        assert set(lane["files"]) == {case["file"] for case in lane["cases"]}
        assert len(lane["files"]) == len(set(lane["files"]))
        assert all(re.fullmatch(r"[a-z0-9-]+\.(?:spec|acceptance)\.ts", name) for name in lane["files"])
        assert re.fullmatch(r"playwright(?:\.[a-z0-9-]+)?\.config\.ts", lane["config"])
        assert lane["projects"] and len(lane["projects"]) == len(set(lane["projects"]))
        assert all(isinstance(case["title"], str) and case["title"] for case in lane["cases"])
        assert set(map(identity, lane["existingGuardedCases"])) <= set(map(identity, lane["cases"]))
    guarded = [identity(case) for lane in all_lanes for case in lane["existingGuardedCases"]]
    assert len(guarded) == len(set(guarded)) == 7
    additional_ordinary_cases(ledger)
    return ledger


# Keep the qualified School routing file byte-identical. These specs extend
# discovery and ordinary execution only, never the eight operator cases.
LIVE_ROOM_CASES = (
    ("host-live-room-overlays-phone.spec.ts", "live overlays preserve paused question, private phone identity, redial and points"),
    ("host-live-room-overlays.spec.ts", "live host overlays tadazz-classic / en"),
    ("host-live-room-overlays.spec.ts", "live host overlays razzia-original / he"),
)


def ordinary_extensions(ledger):
    return additional_ordinary_cases(ledger) + [
        {"file": file, "title": title} for file, title in LIVE_ROOM_CASES
    ]


def selected_lane(ledger, name):
    if name == "generic-discovery":
        return {
            "name": name,
            "projects": ["chromium"],
            "cases": [case for lane in [*ledger["lanes"], *ledger["operatorLanes"]] for case in lane["cases"]] + ordinary_extensions(ledger),
        }
    matches = [lane for lane in [*ledger["lanes"], ledger["normalSpeedAcceptance"], ledger["nativeFamilyAcceptance"]] if lane["name"] == name]
    assert len(matches) == 1, "Unknown or operator-only lane"
    lane = matches[0]
    if name == "ordinary":
        cases = [*lane["cases"], *ordinary_extensions(ledger)]
        files = list(dict.fromkeys([*lane["files"], *(file for file, _ in LIVE_ROOM_CASES)]))
        return {**lane, "cases": cases, "files": files}
    return lane


def expected_identities(lane):
    return [(project, *identity(case)) for project in lane["projects"] for case in lane["cases"]]


def require_exact_identities(actual, expected):
    assert len(actual) == len(set(actual)), "Duplicate case identity"
    assert Counter(actual) == Counter(expected), {
        "missing": list((Counter(expected) - Counter(actual)).elements()),
        "extra": list((Counter(actual) - Counter(expected)).elements()),
    }


def verify_list(lane, text):
    rows = []
    totals = []
    text = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text)
    for line in text.splitlines():
        match = re.fullmatch(r"\s*\[([^]]+)\] › ([^:]+):(\d+):(\d+) › (.+)", line)
        if match:
            rows.append((match[1], Path(match[2]).name, match[5]))
        total = re.fullmatch(r"Total: (\d+) tests? in (\d+) files?", line)
        if total:
            totals.append((int(total[1]), int(total[2])))
    require_exact_identities(rows, expected_identities(lane))
    assert totals == [(len(rows), len({row[1] for row in rows}))], "Missing or inconsistent actual collection total"
    return {"lane": lane["name"], "discoveryMatched": True, "sourceCases": len(lane["cases"]), "projectExecutions": len(rows), "projects": lane["projects"], "runtimeExecuted": False}


def report_cases(report):
    rows = []

    def visit(suite, ancestors, file_suite=False):
        titles = ancestors if file_suite else [*ancestors, suite["title"]]
        for spec in suite.get("specs", []):
            title = " › ".join([*titles, spec["title"]])
            for test in spec["tests"]:
                rows.append((test["projectName"], Path(spec["file"]).name, title, test))
        for child in suite.get("suites", []):
            visit(child, titles)

    for suite in report["suites"]:
        visit(suite, [], file_suite=True)
    return rows


def verify_result(lane, report):
    assert report["errors"] == [], "Playwright reported a global error"
    assert sorted(project["name"] for project in report["config"]["projects"]) == sorted(lane["projects"])
    rows = report_cases(report)
    require_exact_identities([row[:3] for row in rows], expected_identities(lane))
    guarded = {(project, *identity(case)) for project in lane["projects"] for case in lane["existingGuardedCases"]}
    for project, file, title, test in rows:
        expected_outcome = "skipped" if (project, file, title) in guarded else "expected"
        assert test["status"] == expected_outcome, (file, title, test["status"])
        assert test["results"], "No actual Playwright result"
        if expected_outcome == "expected":
            assert test["expectedStatus"] == "passed"
            assert all(result["status"] == "passed" for result in test["results"])
        else:
            assert all(result["status"] == "skipped" for result in test["results"])
    stats = report["stats"]
    for key in ["unexpected", "flaky", "skipped", "expected"]:
        assert type(stats[key]) is int and stats[key] >= 0
    assert stats["unexpected"] == 0 and stats["flaky"] == 0
    assert stats["skipped"] == len(guarded) and stats["expected"] == len(rows) - len(guarded)
    return {"lane": lane["name"], "runtimePassed": True, "actualExpected": stats["expected"], "existingGuardedSkips": len(guarded), "unexpected": 0, "flaky": 0, "allActualCaseIdentitiesMatched": True, "operatorAcceptanceAdmitted": False}


def verify_operator_status(revision, pages, status_details=None):
    assert re.fullmatch(r"[a-f0-9]{40}", revision)
    assert isinstance(pages, list) and pages, "No GitHub status response"
    assert all(page["sha"] == revision for page in pages), "Status belongs to a different revision"
    statuses = [status for page in pages for status in page["statuses"] if status["context"] == OPERATOR_CONTEXT]
    # The combined-status endpoint returns the latest status for each context.
    assert len(statuses) == 1, (
        "OPERATOR_REQUIRED: no unique current operator status "
        f"(matched={len(statuses)})"
    )
    status = statuses[0]
    assert status["state"] == "success", "OPERATOR_REQUIRED: eight cases are not qualified"
    assert type(status["id"]) is int and status["id"] > 0
    creator = status.get("creator")
    if status_details is not None:
        # Only the status-list endpoint exposes the author of the current status.
        assert isinstance(status_details, list) and all(isinstance(page, list) for page in status_details)
        matches = [row for page in status_details for row in page if row.get("id") == status["id"]]
        assert len(matches) == 1, "Missing or ambiguous operator status details"
        detail = matches[0]
        fields = ("url", "context", "state", "description", "target_url", "created_at", "updated_at")
        assert all(detail[key] == status[key] for key in fields), "Operator status details do not match the current status"
        creator = detail.get("creator")
    assert isinstance(creator, dict) and all(creator.get(key) == value for key, value in OPERATOR_CREATOR.items()), "Untrusted operator status creator"
    digest = re.fullmatch(r"8/8 same-head PASS; sha256:([a-f0-9]{64})", status["description"] or "")
    assert digest, "Missing full operator receipt digest"
    target = urlparse(status["target_url"] or "")
    assert target.scheme == "https" and target.netloc and not target.username and not target.password, "HTTPS operator evidence URL required"
    return {"revision": revision, "context": OPERATOR_CONTEXT, "operatorStatusAccepted": True, "runtimeExecutedByGate": False, "sourceCases": 8, "statusId": status["id"], "creator": OPERATOR_CREATOR, "receiptSha256": digest[1], "evidenceUrl": status["target_url"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    selectors = commands.add_parser("selectors")
    selectors.add_argument("lane")
    discovery = commands.add_parser("verify-list")
    discovery.add_argument("lane")
    discovery.add_argument("list_file", type=Path)
    runtime = commands.add_parser("verify-result")
    runtime.add_argument("lane")
    runtime.add_argument("report_file", type=Path)
    commands.add_parser("operator-contract")
    operator = commands.add_parser("verify-operator-status")
    operator.add_argument("revision")
    operator.add_argument("statuses_file", type=Path)
    operator.add_argument("--status-details", type=Path)
    args = parser.parse_args()
    ledger = read_ledger()
    if args.command == "operator-contract":
        revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
        assert re.fullmatch(r"[a-f0-9]{40}", revision)
        print(json.dumps({"revision": revision, "status": "OPERATOR_REQUIRED", "sourceCases": 8, "runtimeExecuted": False, "passed": False, "requiredStatusContext": OPERATOR_CONTEXT, "trustedStatusCreator": OPERATOR_CREATOR, "lanes": ledger["operatorLanes"]}, indent=2))
        return
    if args.command == "verify-operator-status":
        pages = json.loads(args.statuses_file.read_text(encoding="utf-8"))
        details = json.loads(args.status_details.read_text(encoding="utf-8")) if args.status_details else None
        result = verify_operator_status(args.revision, pages, details)
        print(json.dumps(result, indent=2))
        return
    lane = selected_lane(ledger, args.lane)
    if args.command == "selectors":
        for name in lane["files"]:
            print(r"(^|/)" + re.escape(name) + "$")
        return
    if args.command == "verify-list":
        print(json.dumps(verify_list(lane, args.list_file.read_text(encoding="utf-8")), indent=2))
        return
    assert args.lane != "generic-discovery"
    report = json.loads(args.report_file.read_text(encoding="utf-8"))
    print(json.dumps(verify_result(lane, report), indent=2))


if __name__ == "__main__":
    main()
