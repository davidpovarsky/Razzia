"""Require exact-revision CI and trusted independent acceptance before publishing.

This admission consumes existing GitHub evidence. It never creates a status,
waives an operator case or treats a source check as image/production acceptance.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import quote, urlparse

from quality_lab import EvidenceError, require

spec = importlib.util.spec_from_file_location("routing", Path(__file__).with_name("ci-e2e-routing.py"))
routing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(routing)

QUALITY_CONTEXT = "Tadazz / Quality Lab acceptance"
CURRENT_PR_ADDITIONAL_CHECKS = {"E2E / native-family-entrance": 15368}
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


def target_pr_identity(value, repository, number, sha):
    require(isinstance(value, dict), "Current PR metadata is missing")
    require(value.get("number") == number and value.get("state") == "open",
            "Current PR identity/state differs")
    require(value.get("url") == f"https://api.github.com/repos/{repository}/pulls/{number}",
            "Current PR repository differs")
    head, base = value.get("head", {}), value.get("base", {})
    require(isinstance(head, dict) and isinstance(base, dict) and isinstance(base.get("repo"), dict),
            "Current PR source/base scope is unknown")
    require(head.get("sha") == sha, "Current PR candidate differs")
    require(base.get("repo", {}).get("full_name") == repository,
            "Current PR base repository differs")
    ref, commit = base.get("ref"), base.get("sha")
    require(isinstance(ref, str) and ref and not any(ord(c) < 32 for c in ref),
            "Current PR base branch is unknown")
    require(isinstance(commit, str) and re.fullmatch(r"[0-9a-f]{40}", commit),
            "Current PR base commit is unknown")
    return ref, commit


def target_metadata_get(endpoint, observations, label):
    """Read one fixed GitHub API route; never alter policy or expose credentials."""
    row = {"endpoint": endpoint, "method": "GET", "hostname": "github.com"}
    observations[label] = row
    try:
        completed = subprocess.run(
            ["gh", "api", "--hostname", "github.com", "--method", "GET", endpoint],
            capture_output=True, timeout=20, check=False,
        )
    except subprocess.TimeoutExpired as error:
        row["error"] = "metadata-timeout"
        raise EvidenceError(f"{label}: GitHub metadata timed out") from error
    row["exitCode"] = completed.returncode
    require(completed.returncode == 0, f"{label}: GitHub metadata unavailable")
    require(len(completed.stdout) <= 1024 * 1024, f"{label}: metadata exceeds bound")
    row["body"] = json.loads(completed.stdout)
    return row["body"]


def collect_target_metadata(repository, number, sha, event, observations):
    require(isinstance(repository, str) and re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository),
            "Exact repository required")
    require(type(number) is int and number > 0, "Exact PR number required")
    require(isinstance(sha, str) and re.fullmatch(r"[0-9a-f]{40}", sha),
            "Full candidate SHA required")
    require(isinstance(event, dict) and isinstance(event.get("repository"), dict) and
            event["repository"].get("full_name") == repository,
            "Pull-request event repository differs")
    require(event.get("number") == number, "Pull-request event number differs")
    triggered = target_pr_identity(event.get("pull_request"), repository, number, sha)
    pull = f"repos/{repository}/pulls/{number}"
    before = target_metadata_get(pull, observations, "prBefore")
    current = target_pr_identity(before, repository, number, sha)
    require(current == triggered, "PR target changed since the triggering event")
    target_metadata_get(f"repos/{repository}/branches/{quote(current[0], safe='')}",
                        observations, "baseBranch")
    target_metadata_get(f"repos/{repository}/rulesets?includes_parents=true&per_page=100",
                        observations, "rulesets")
    target_metadata_get(pull, observations, "prAfter")


def verify_current_pr_target_checks(repository, number, sha, event, policy, observations):
    """Verify current-target check/app coverage, not product or full-policy acceptance.

    This bounded classic-policy path requires a successful empty inherited-ruleset
    list. Nonempty or unread ruleset scope is rejected, not interpreted as absent.
    Strict/up-to-date and other full administrative settings require separate
    owner readback; they are not exposed by the branch-summary endpoint.
    """
    require(isinstance(repository, str) and re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository) and
            type(number) is int and number > 0 and isinstance(sha, str) and
            re.fullmatch(r"[0-9a-f]{40}", sha), "Exact repository/PR/candidate scope required")
    require(isinstance(event, dict) and isinstance(event.get("repository"), dict) and
            event["repository"].get("full_name") == repository and event.get("number") == number,
            "Pull-request event scope differs")
    require(isinstance(policy, dict) and isinstance(observations, dict),
            "Target policy or observation scope is missing")
    triggered = target_pr_identity(event.get("pull_request"), repository, number, sha)
    pull = f"repos/{repository}/pulls/{number}"

    def body(label, endpoint):
        row = observations.get(label)
        require(isinstance(row, dict) and set(row) == {"endpoint", "method", "hostname", "exitCode", "body"} and
                row.get("endpoint") == endpoint and
                row.get("method") == "GET" and row.get("hostname") == "github.com" and
                type(row.get("exitCode")) is int and row["exitCode"] == 0,
                f"{label}: metadata scope or successful response is missing")
        return row["body"]

    before = target_pr_identity(body("prBefore", pull), repository, number, sha)
    after = target_pr_identity(body("prAfter", pull), repository, number, sha)
    require(before == triggered == after, "Current PR target changed during observation")
    ref, commit = before
    branch = body("baseBranch", f"repos/{repository}/branches/{quote(ref, safe='')}")
    require(isinstance(branch, dict) and branch.get("name") == ref and
            isinstance(branch.get("commit"), dict) and branch["commit"].get("sha") == commit,
            "Branch metadata is not the current PR base")
    require(isinstance(branch.get("_links"), dict) and branch["_links"].get("self") in {
        f"https://api.github.com/repos/{repository}/branches/{ref}",
        f"https://api.github.com/repos/{repository}/branches/{quote(ref, safe='')}",
    }, "Branch metadata repository differs")
    rulesets = body("rulesets", f"repos/{repository}/rulesets?includes_parents=true&per_page=100")
    require(isinstance(rulesets, list) and rulesets == [],
            "Applicable ruleset scope is unknown; explicit ruleset support is required")
    protection = branch.get("protection", {})
    require(isinstance(protection, dict), "Current PR protection scope is unknown")
    require(branch.get("protected") is True and protection.get("enabled") is True,
            "Current PR target is unprotected")
    required = protection.get("required_status_checks", {})
    require(isinstance(required, dict), "Current PR required-check scope is unknown")
    require(required.get("enforcement_level") == "everyone",
            "Current PR target checks do not enforce everyone")
    expected_policy = policy.get("required_status_checks")
    require(isinstance(expected_policy, dict), "Expected check policy is missing")
    expected_rows = expected_policy.get("checks")
    require(isinstance(expected_rows, list) and expected_rows, "Expected check policy is missing")
    expected = {}
    for row in expected_rows:
        require(isinstance(row, dict) and isinstance(row.get("context"), str) and row["context"] and
                type(row.get("app_id")) is int and row["app_id"] == 15368,
                "Expected policy must bind exact context/App15368 pairs")
        require(row["context"] not in expected, "Duplicate expected check context")
        expected[row["context"]] = row["app_id"]
    for context, app in CURRENT_PR_ADDITIONAL_CHECKS.items():
        require(context not in expected or expected[context] == app, "Additional check app differs")
        expected[context] = app
    actual_rows = required.get("checks")
    require(isinstance(actual_rows, list), "Current target check/app pairs are missing")
    actual = {}
    for row in actual_rows:
        require(isinstance(row, dict) and isinstance(row.get("context"), str) and row["context"] and
                type(row.get("app_id")) is int, "Malformed current target check/app pair")
        require(row["context"] not in actual, "Ambiguous current target check context")
        actual[row["context"]] = row["app_id"]
    contexts = required.get("contexts")
    require(isinstance(contexts, list) and all(isinstance(name, str) for name in contexts) and
            len(contexts) == len(set(contexts)) and set(contexts) == set(actual),
            "Current target context and app-pair summaries differ")
    require(all(actual.get(context) == app for context, app in expected.items()),
            "Current PR target is missing expected context/App15368 enforcement")
    return {"schemaVersion": 1, "targetChecksVerified": True,
            "scope": "CURRENT_PR_TARGET_REQUIRED_CHECK_PAIRS_ONLY",
            "repository": repository, "pullRequest": number, "commit": sha,
            "baseBranch": ref, "baseCommit": commit,
            "requiredChecks": [{"context": name, "app_id": app} for name, app in sorted(expected.items())],
            "rulesetsObserved": 0, "fullBranchProtectionVerified": False,
            "nativeJourneysQualified": False, "releaseAccepted": False}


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
    parser.add_argument("command", choices=("select-run", "verify", "check-target"))
    parser.add_argument("--sha", required=True)
    parser.add_argument("--runs", type=Path)
    parser.add_argument("--repository")
    parser.add_argument("--pr-number", type=int)
    parser.add_argument("--event-name")
    parser.add_argument("--event", type=Path)
    parser.add_argument("--policy", type=Path)
    parser.add_argument("--jobs", type=Path)
    parser.add_argument("--statuses", type=Path)
    parser.add_argument("--status-details", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    observations = {}
    try:
        if args.command == "check-target":
            require(args.event_name == "pull_request" and args.event and args.policy,
                    "check-target requires the actual pull-request event and policy")
            event = json.loads(args.event.read_text())
            policy = json.loads(args.policy.read_text())
            collect_target_metadata(args.repository, args.pr_number, args.sha, event, observations)
            result = verify_current_pr_target_checks(args.repository, args.pr_number, args.sha,
                                                     event, policy, observations)
        else:
            require(args.runs is not None, "--runs is required")
            runs = json.loads(args.runs.read_text())
            if args.command == "select-run":
                result = {"ciRunId": select_run(args.sha, runs)["id"]}
            else:
                require(all((args.jobs, args.statuses, args.status_details)), "All evidence inputs required")
                result = verify(args.sha, runs, json.loads(args.jobs.read_text()),
                                json.loads(args.statuses.read_text()), json.loads(args.status_details.read_text()))
    except (EvidenceError, AssertionError, ValueError, OSError, KeyError, TypeError) as error:
        result = {"admitted": False, "reason": str(error)}
    if args.command == "check-target":
        result.update(observations=observations, releaseAccepted=False,
                      nativeJourneysQualified=False, fullBranchProtectionVerified=False)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result))
    if args.command == "check-target":
        return 0 if result.get("targetChecksVerified") is True else 1
    return 1 if result.get("admitted") is False else 0


if __name__ == "__main__":
    sys.exit(main())
