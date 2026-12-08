"""Verify the dedicated native journey without changing the frozen E2E ledger."""
import argparse
from datetime import datetime
import hashlib
import importlib.util
import json
from pathlib import Path

spec = importlib.util.spec_from_file_location("routing", Path(__file__).with_name("ci-e2e-routing.py"))
routing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(routing)

TITLE = "TQL-07 independent all-type score oracle, host/display agreement and reload recovery"
LANE = {
    "name": "quality-lab-golden",
    "projects": ["chromium"],
    "cases": [{"file": "quality-lab-golden.spec.ts", "title": TITLE}],
    "existingGuardedCases": [],
}


def verify_result(report, evidence_root):
    assert report["errors"] == [], "Playwright reported a global error"
    rows = routing.report_cases(report)
    routing.require_exact_identities([row[:3] for row in rows], routing.expected_identities(LANE))
    # Playwright retains unselected project configurations in JSON reports.
    # Admission uses the actual case identity, never a configured browser count.
    projects = [p for p in report["config"]["projects"] if p["name"] == "chromium"]
    assert len(projects) == 1 and projects[0]["retries"] == 0 and projects[0]["repeatEach"] == 1
    test = rows[0][3]
    assert test["status"] == "expected" and test["expectedStatus"] == "passed", "Journey did not pass"
    assert len(test["results"]) == 1, "Missing result or unexpected retry"
    result = test["results"][0]
    assert result["status"] == "passed" and result["retry"] == 0, "Journey skipped, failed or retried"
    assert result.get("errors") == [] and result["duration"] > 0, "No clean runtime execution"
    assert {key: report["stats"][key] for key in ("expected", "skipped", "unexpected", "flaky")} == {
        "expected": 1, "skipped": 0, "unexpected": 0, "flaky": 0,
    }, "Unexpected result totals"
    datetime.fromisoformat(report["stats"]["startTime"].replace("Z", "+00:00"))
    root = evidence_root.resolve(strict=True)
    verified = []
    for name in ("native-wire-and-oracle", "trace"):
        attachments = [a for a in result["attachments"] if a["name"] == name]
        assert len(attachments) == 1, "Missing or ambiguous original attachment: " + name
        path = Path(attachments[0]["path"]).resolve(strict=True)
        assert path.is_relative_to(root) and path.is_file(), "Attachment escapes the evidence root"
        data = path.read_bytes()
        assert data, "Empty attachment: " + name
        if name == "native-wire-and-oracle":
            oracle = json.loads(data)
            assert oracle["expectedPoints"] == [500, 1000, 800, 1550]
            assert oracle["errors"] == [] and oracle["wire"], "Missing native wire or clean oracle"
        verified.append({"name": name, "path": str(path.relative_to(root)),
                         "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)})
    return {"schemaVersion": 1, "lane": LANE["name"], "runtimePassed": True,
            "actualExpected": 1, "skipped": 0, "flaky": 0, "browser": "chromium",
            "artifacts": verified, "productionAcceptance": False,
            "original153LedgerChanged": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("verify-list", "verify-result"))
    parser.add_argument("input", type=Path)
    parser.add_argument("--evidence-root", type=Path)
    args = parser.parse_args()
    if args.command == "verify-list":
        value = routing.verify_list(LANE, args.input.read_text())
    else:
        assert args.evidence_root, "Explicit evidence root required"
        value = verify_result(json.loads(args.input.read_text()), args.evidence_root)
    print(json.dumps(value, indent=2))


if __name__ == "__main__":
    main()
