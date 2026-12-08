"""Known false-green inputs must fail publishing admission."""
from copy import deepcopy
from pathlib import Path
import re
import unittest

from quality_lab import EvidenceError
from quality_release_admission import CI_PATH, QUALITY_CONTEXT, REQUIRED_JOBS, routing, verify


class ReleaseAdmission(unittest.TestCase):
    def setUp(self):
        self.sha = "a" * 40
        self.runs = [{"workflow_runs": [{
            "id": 42, "name": "CI", "path": CI_PATH, "head_sha": self.sha,
            "run_number": 3, "run_attempt": 1, "status": "completed", "conclusion": "success",
        }]}]
        self.jobs = [{"jobs": [
            {"id": i, "run_id": 42, "name": name, "status": "completed", "conclusion": "success"}
            for i, name in enumerate(sorted(REQUIRED_JOBS), 1)
        ]}]
        common = {"url": "https://api.github.com/fixture/status", "state": "success",
                  "target_url": "https://github.com/fixture/evidence",
                  "created_at": "2026-12-07T00:00:00Z", "updated_at": "2026-12-07T00:00:00Z"}
        operator = {**common, "id": 17, "context": routing.OPERATOR_CONTEXT,
                    "description": "8/8 same-head PASS; sha256:" + "b" * 64}
        quality = {**common, "id": 18, "context": QUALITY_CONTEXT,
                   "description": "GO same-head; sha256:" + "c" * 64}
        self.statuses = [{"sha": self.sha, "statuses": [operator, quality]}]
        self.details = [[{**row, "creator": dict(routing.OPERATOR_CREATOR)}
                         for row in (operator, quality)]]

    def run_gate(self):
        return verify(self.sha, self.runs, self.jobs, self.statuses, self.details)

    def test_required_job_names_are_emitted_by_committed_ci_workflow(self):
        workflow = (Path(__file__).resolve().parents[2] / CI_PATH).read_text()
        actual = set(re.findall(r"^    name: ([^$\n]+)$", workflow, re.MULTILINE))
        ledger = routing.read_ledger()
        actual.update("E2E / " + lane["name"]
                      for lane in [*ledger["lanes"], ledger["normalSpeedAcceptance"]])
        self.assertEqual(REQUIRED_JOBS - actual, set(),
                         "Release admission names a job absent from the real CI workflow")

    def use_current_workflow_ledger_name(self):
        rows = [row for row in self.jobs[0]["jobs"]
                if row["name"].startswith("E2E identity ledger (")]
        self.assertEqual(len(rows), 1)
        rows[0]["name"] = "E2E identity ledger (153 reviewed cases)"

    def test_current_workflow_ledger_name_qualifies_original_metadata_fixture(self):
        self.use_current_workflow_ledger_name()
        value = self.run_gate()
        self.assertTrue(value["admitted"])
        self.assertIn("E2E identity ledger (153 reviewed cases)", value["requiredJobs"])
        self.assertNotIn("E2E identity ledger (153 original cases)", value["requiredJobs"])

    def test_stale_missing_or_duplicate_ledger_metadata_is_rejected(self):
        self.use_current_workflow_ledger_name()
        original = deepcopy(self.jobs)
        for mutation in ("stale", "missing", "duplicate"):
            with self.subTest(mutation=mutation):
                self.jobs = deepcopy(original)
                rows = self.jobs[0]["jobs"]
                ledger = next(row for row in rows
                              if row["name"] == "E2E identity ledger (153 reviewed cases)")
                if mutation == "stale":
                    ledger["name"] = "E2E identity ledger (153 original cases)"
                elif mutation == "missing":
                    rows.remove(ledger)
                else:
                    duplicate = deepcopy(ledger)
                    duplicate["id"] = 999
                    rows.append(duplicate)
                reason = ("Duplicate required CI job" if mutation == "duplicate"
                          else r"Missing required CI jobs: E2E identity ledger \(153 reviewed cases\)")
                with self.assertRaisesRegex(EvidenceError, reason):
                    self.run_gate()

    def test_complete_same_revision_source_admission_keeps_image_gate_explicit(self):
        value = self.run_gate()
        self.assertTrue(value["admitted"])
        self.assertTrue(value["exactImageAndProductionQualificationStillRequired"])

    def test_newer_failed_run_cannot_reuse_an_older_green_run(self):
        row = deepcopy(self.runs[0]["workflow_runs"][0])
        row.update(id=43, run_number=4, conclusion="failure")
        self.runs[0]["workflow_runs"].append(row)
        with self.assertRaisesRegex(EvidenceError, "Latest same-candidate CI"):
            self.run_gate()

    def test_missing_or_skipped_job_blocks_publishing(self):
        original = deepcopy(self.jobs)
        self.jobs[0]["jobs"].pop()
        with self.assertRaisesRegex(EvidenceError, "Missing required"):
            self.run_gate()
        self.jobs = original
        self.jobs[0]["jobs"][0]["conclusion"] = "skipped"
        with self.assertRaisesRegex(EvidenceError, "failed, was skipped"):
            self.run_gate()

    def test_native_golden_browser_job_is_mandatory(self):
        self.jobs[0]["jobs"] = [row for row in self.jobs[0]["jobs"]
                                if row["name"] != "Quality Lab golden journey"]
        with self.assertRaisesRegex(EvidenceError, "Missing required CI jobs: Quality Lab golden journey"):
            self.run_gate()

    def test_additional_managed_previews_are_mandatory(self):
        self.jobs[0]["jobs"] = [row for row in self.jobs[0]["jobs"]
                                if row["name"] != "Managed client previews"]
        with self.assertRaisesRegex(EvidenceError, "Missing required CI jobs: Managed client previews"):
            self.run_gate()

    def test_foreign_job_cannot_qualify_this_candidate(self):
        self.jobs[0]["jobs"][0]["run_id"] = 99
        with self.assertRaisesRegex(EvidenceError, "another CI run"):
            self.run_gate()

    def test_missing_quality_acceptance_blocks_publishing(self):
        self.statuses[0]["statuses"].pop()
        with self.assertRaisesRegex(EvidenceError, "No unique current"):
            self.run_gate()

    def test_untrusted_quality_author_is_denied(self):
        self.details[0][1]["creator"] = {"login": "untrusted", "id": 5}
        with self.assertRaisesRegex(EvidenceError, "Untrusted quality"):
            self.run_gate()

    def test_original_operator_evidence_cannot_be_removed(self):
        self.statuses[0]["statuses"].pop(0)
        with self.assertRaisesRegex(AssertionError, "OPERATOR_REQUIRED"):
            self.run_gate()

    def test_quality_status_without_original_digest_is_denied(self):
        self.statuses[0]["statuses"][1]["description"] = "looks green"
        self.details[0][1]["description"] = "looks green"
        with self.assertRaisesRegex(EvidenceError, "receipt digest"):
            self.run_gate()

    def test_status_for_old_revision_is_denied(self):
        self.statuses[0]["sha"] = "d" * 40
        with self.assertRaisesRegex(AssertionError, "different revision"):
            self.run_gate()

    def test_workflow_with_same_name_at_other_path_is_denied(self):
        self.runs[0]["workflow_runs"][0]["path"] = ".github/workflows/unrelated.yml"
        with self.assertRaisesRegex(EvidenceError, "No CI run"):
            self.run_gate()


if __name__ == "__main__":
    unittest.main()
