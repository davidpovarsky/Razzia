"""Recorded target drift and explicit synthetic corrections; no live GitHub calls."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import quote

from quality_lab import EvidenceError
from quality_release_admission import (
    CURRENT_PR_ADDITIONAL_CHECKS,
    collect_target_metadata,
    target_metadata_get,
    verify_current_pr_target_checks,
)


class CurrentPrTarget(unittest.TestCase):
    def setUp(self):
        root = Path(__file__).resolve().parents[2]
        self.policy = json.loads((root / "docs/quality-lab/required-checks-policy.json").read_text())
        self.original = json.loads((Path(__file__).with_name("fixtures") /
                                    "current-pr-protection-20261208.json").read_text())["records"]
        self.pr = deepcopy(self.original["pr31"]["response"])
        self.repository = "davidpovarsky/Razzia"
        self.number = self.pr["number"]
        self.sha = self.pr["head"]["sha"]
        self.event = {"repository": {"full_name": self.repository},
                      "number": self.number, "pull_request": deepcopy(self.pr)}
        pull = f"repos/{self.repository}/pulls/{self.number}"
        ref = self.pr["base"]["ref"]
        self.observations = {
            "prBefore": self.row(pull, self.pr),
            "prAfter": self.row(pull, self.pr),
            "baseBranch": self.row(f"repos/{self.repository}/branches/{quote(ref, safe='')}",
                                   self.original["branch_current_base"]["response"]),
            "rulesets": self.row(f"repos/{self.repository}/rulesets?includes_parents=true&per_page=100",
                                 self.original["repo_rulesets"]["response"]),
        }

    @staticmethod
    def row(endpoint, body):
        return {"endpoint": endpoint, "method": "GET", "hostname": "github.com",
                "exitCode": 0, "body": deepcopy(body)}

    def run_guard(self):
        return verify_current_pr_target_checks(self.repository, self.number, self.sha,
                                               self.event, self.policy, self.observations)

    def synthetic_corrected_target(self):
        # Only protection fields change. This is not a captured GitHub correction.
        checks = deepcopy(self.policy["required_status_checks"]["checks"])
        checks.extend({"context": name, "app_id": app}
                      for name, app in CURRENT_PR_ADDITIONAL_CHECKS.items())
        branch = self.observations["baseBranch"]["body"]
        branch["protected"] = True
        branch["protection"] = {"enabled": True, "required_status_checks": {
            "enforcement_level": "everyone", "checks": checks,
            "contexts": [row["context"] for row in checks],
        }}

    def test_recorded_current_pr_base_is_unprotected(self):
        self.assertEqual(self.pr["base"]["ref"], "integration/tadazz-unified-20261208")
        self.assertEqual(self.observations["rulesets"]["body"], [])
        with self.assertRaisesRegex(EvidenceError, "Current PR target is unprotected"):
            self.run_guard()

    def test_recorded_protected_old_branch_cannot_substitute_for_current_base(self):
        old = deepcopy(self.original["branch_original"]["response"])
        self.assertTrue(old["protected"])
        self.assertEqual(len(old["protection"]["required_status_checks"]["checks"]), 28)
        self.observations["baseBranch"]["body"] = old
        with self.assertRaisesRegex(EvidenceError, "Branch metadata is not the current PR base"):
            self.run_guard()

    def test_synthetic_corrected_target_qualifies_only_check_pair_scope(self):
        self.synthetic_corrected_target()
        result = self.run_guard()
        self.assertTrue(result["targetChecksVerified"])
        self.assertEqual(result["baseBranch"], self.pr["base"]["ref"])
        self.assertEqual(result["baseCommit"], self.pr["base"]["sha"])
        self.assertEqual(len(result["requiredChecks"]), 29)
        expected = {(row["context"], row["app_id"])
                    for row in self.policy["required_status_checks"]["checks"]}
        self.assertEqual({(row["context"], row["app_id"]) for row in result["requiredChecks"]},
                         expected | {("E2E / native-family-entrance", 15368)})
        self.assertFalse(result["fullBranchProtectionVerified"])
        self.assertFalse(result["nativeJourneysQualified"])
        self.assertFalse(result["releaseAccepted"])
        required = self.observations["baseBranch"]["body"]["protection"]["required_status_checks"]
        required["checks"].append({"context": "Synthetic owner-added gate", "app_id": 880001})
        required["contexts"].append("Synthetic owner-added gate")
        preserved = deepcopy(self.observations)
        self.assertTrue(self.run_guard()["targetChecksVerified"])
        self.assertEqual(self.observations, preserved)

    def test_synthetic_missing_wrong_app_duplicate_or_disabled_checks_fail(self):
        for fault in ("missing", "wrong_app", "duplicate", "disabled", "non_admins"):
            with self.subTest(fault=fault):
                self.synthetic_corrected_target()
                branch = self.observations["baseBranch"]["body"]
                required = branch["protection"]["required_status_checks"]
                if fault == "missing":
                    removed = required["checks"].pop()
                    required["contexts"].remove(removed["context"])
                elif fault == "wrong_app":
                    required["checks"][0]["app_id"] = -1
                elif fault == "duplicate":
                    required["checks"].append(deepcopy(required["checks"][0]))
                elif fault == "disabled":
                    branch["protected"] = False
                else:
                    required["enforcement_level"] = "non_admins"
                reason = {"missing": "missing expected context/App15368", "wrong_app": "missing expected context/App15368",
                          "duplicate": "Ambiguous current target", "disabled": "target is unprotected",
                          "non_admins": "do not enforce everyone"}[fault]
                with self.assertRaisesRegex(EvidenceError, reason):
                    self.run_guard()

    def test_unknown_error_or_nonempty_ruleset_scope_never_becomes_empty(self):
        self.synthetic_corrected_target()
        original = deepcopy(self.observations["rulesets"])
        for fault in ("missing", "403", "wrong_scope", "nonempty"):
            with self.subTest(fault=fault):
                self.observations["rulesets"] = deepcopy(original)
                row = self.observations["rulesets"]
                if fault == "missing":
                    del row["body"]
                elif fault == "403":
                    row.update(exitCode=1, body={"message": "Resource not accessible by integration"})
                elif fault == "wrong_scope":
                    row["endpoint"] = f"repos/{self.repository}/rulesets?includes_parents=false&per_page=100"
                else:
                    row["body"] = [{"id": 1, "enforcement": "active"}]
                reason = "Applicable ruleset scope is unknown" if fault == "nonempty" else "metadata scope or successful response"
                with self.assertRaisesRegex(EvidenceError, reason):
                    self.run_guard()

    def test_retarget_or_new_candidate_during_observation_is_rejected(self):
        self.synthetic_corrected_target()
        original = deepcopy(self.observations["prAfter"]["body"])
        for fault in ("retarget", "candidate"):
            with self.subTest(fault=fault):
                self.observations["prAfter"]["body"] = deepcopy(original)
                pr = self.observations["prAfter"]["body"]
                if fault == "retarget":
                    pr["base"]["ref"] = "integration/tadazz-next-20261206"
                else:
                    pr["head"]["sha"] = "a" * 40
                reason = "target changed during observation" if fault == "retarget" else "candidate differs"
                with self.assertRaisesRegex(EvidenceError, reason):
                    self.run_guard()

    def test_collector_uses_current_base_fixed_gets_and_preserves_failed_read(self):
        expected = [self.observations[name] for name in ("prBefore", "baseBranch", "rulesets", "prAfter")]
        responses = [SimpleNamespace(returncode=0, stdout=json.dumps(row["body"]).encode(), stderr=b"")
                     for row in expected]
        captured = {}
        with patch("quality_release_admission.subprocess.run", side_effect=responses) as run:
            collect_target_metadata(self.repository, self.number, self.sha, self.event, captured)
        self.assertEqual(len(run.call_args_list), 4)
        for call, row in zip(run.call_args_list, expected):
            self.assertEqual(call.args[0], ["gh", "api", "--hostname", "github.com", "--method", "GET", row["endpoint"]])
            self.assertEqual(call.kwargs, {"capture_output": True, "timeout": 20, "check": False})
        self.assertEqual(captured, self.observations)
        failure = SimpleNamespace(returncode=1, stdout=b"", stderr=b"private diagnostic sentinel")
        with patch("quality_release_admission.subprocess.run", return_value=failure):
            with self.assertRaisesRegex(EvidenceError, "rulesets: GitHub metadata unavailable"):
                target_metadata_get(expected[2]["endpoint"], captured, "rulesets")
        self.assertEqual(captured["rulesets"]["exitCode"], 1)
        self.assertNotIn("body", captured["rulesets"])
        self.assertNotIn("private diagnostic sentinel", json.dumps(captured))
        with patch("quality_release_admission.subprocess.run",
                   side_effect=subprocess.TimeoutExpired(["gh", "api"], 20)):
            with self.assertRaisesRegex(EvidenceError, "rulesets: GitHub metadata timed out"):
                target_metadata_get(expected[2]["endpoint"], captured, "rulesets")
        self.assertEqual(captured["rulesets"]["error"], "metadata-timeout")


if __name__ == "__main__":
    unittest.main()
