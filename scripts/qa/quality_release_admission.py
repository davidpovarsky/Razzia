"""Require exact-revision CI and trusted independent acceptance before publishing.

This admission consumes existing GitHub evidence. It never creates a status,
waives an operator case or treats a source check as image/production acceptance.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlparse

from quality_lab import EvidenceError, require

spec = importlib.util.spec_from_file_location("routing", Path(__file__).with_name("ci-e2e-routing.py"))
routing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(routing)

QUALITY_CONTEXT = "Tadazz / Quality Lab acceptance"
CI_PATH = ".github/workflows/ci.yml"
REQUIRED_JOBS = {
    "Lint & Format", "Tests", "E2E identity ledger (153 reviewed cases)",
    "Operator E2E / 8 required original cases", "Quality Lab infrastructure",
    "Quality Lab golden journey", "Managed client previews",
    *{"E2E / " + name for name in (
        "ordinary", "billing", "p0-media-tzila", "cleanup", "tadazz-show",
        "ui-fidelity", "branch-sync", "next-native", "answers-only-normal",
    )},
}


def select_run(sha, pages):
    require(bool(re.fullmatch(r"[0-9a-f]{40}", sha)), "Full candidate SHA required")
    require(isinstance(pages, list) and pages, "No CI workflow response")
    runs = [run for page in pages for run in page.get("workflow_runs", [])
            if run.get("head_sha") == sha and run.get("path") == CI_PATH]
    require(runs, "No CI run for the exact candidate")
    ids = {run["id"] for run in runs}
    require(len(ids) == len(runs), "Ambiguous duplicate CI runs")
    latest = max(runs, key=lambda run: (run.get("run_number", 0), run.get("run_attempt", 1), run["id"]))
    require(latest.get("status") == "completed" and latest.get("conclusion") == "success",
            "Latest same-candidate CI has not completed successfully")
    require(latest.get("name") == "CI", "Unexpected workflow identity")
    return latest


def verify_quality_status(sha, pages, details):
    require(isinstance(pages, list) and pages and all(page.get("sha") == sha for page in pages),
            "Quality status belongs to another candidate")
    statuses = [row for page in pages for row in page.get("statuses", [])
                if row.get("context") == QUALITY_CONTEXT]
    require(len(statuses) == 1, "No unique current Quality Lab acceptance")
    status = statuses[0]
    require(status.get("state") == "success", "Quality Lab has not accepted the candidate")
    matches = [row for page in details for row in page if row.get("id") == status.get("id")]
    require(len(matches) == 1, "Missing or ambiguous acceptance author")
    detail = matches[0]
    require(all(detail.get(k) == status.get(k) for k in (
        "url", "context", "state", "description", "target_url", "created_at", "updated_at",
    )), "Acceptance author record differs from current status")
    require(isinstance(detail.get("creator"), dict) and all(
        detail["creator"].get(k) == v for k, v in routing.OPERATOR_CREATOR.items()
    ), "Untrusted quality acceptance author")
    digest = re.fullmatch(r"GO same-head; sha256:([0-9a-f]{64})", status.get("description") or "")
    require(digest is not None, "No original acceptance receipt digest")
    url = urlparse(status.get("target_url") or "")
    require(url.scheme == "https" and bool(url.netloc) and not url.username and not url.password,
            "Private accessible HTTPS acceptance evidence required")
    return {"statusId": status["id"], "receiptSha256": digest[1], "evidenceUrl": status["target_url"]}


def verify(sha, runs, jobs, statuses, details):
    run = select_run(sha, runs)
    rows = [job for page in jobs for job in page.get("jobs", [])]
    required = {}
    for row in rows:
        require(row.get("run_id") == run["id"], "Job belongs to another CI run")
        if row.get("name") in REQUIRED_JOBS:
            require(row["name"] not in required, "Duplicate required CI job")
            required[row["name"]] = row
    require(set(required) == REQUIRED_JOBS, "Missing required CI jobs: " +
            ", ".join(sorted(REQUIRED_JOBS - set(required))))
    require(all(row.get("status") == "completed" and row.get("conclusion") == "success"
                for row in required.values()), "A required CI job failed, was skipped or is incomplete")
    # Preserve the existing eight operator cases and their author/digest contract.
    routing.verify_operator_status(sha, statuses, details)
    acceptance = verify_quality_status(sha, statuses, details)
    return {"schemaVersion": 1, "admitted": True, "commit": sha,
            "ciRunId": run["id"], "requiredJobs": sorted(required), "acceptance": acceptance,
            "exactImageAndProductionQualificationStillRequired": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("select-run", "verify"))
    parser.add_argument("--sha", required=True)
    parser.add_argument("--runs", type=Path, required=True)
    parser.add_argument("--jobs", type=Path)
    parser.add_argument("--statuses", type=Path)
    parser.add_argument("--status-details", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        runs = json.loads(args.runs.read_text())
        if args.command == "select-run":
            result = {"ciRunId": select_run(args.sha, runs)["id"]}
        else:
            require(all((args.jobs, args.statuses, args.status_details)), "All evidence inputs required")
            result = verify(args.sha, runs, json.loads(args.jobs.read_text()),
                            json.loads(args.statuses.read_text()), json.loads(args.status_details.read_text()))
    except (EvidenceError, AssertionError, ValueError, OSError, KeyError, TypeError) as error:
        result = {"admitted": False, "reason": str(error)}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result))
    return 1 if result.get("admitted") is False else 0


if __name__ == "__main__":
    sys.exit(main())
