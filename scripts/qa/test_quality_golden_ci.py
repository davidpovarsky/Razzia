"""Negative controls for the mandatory native browser lane."""
from copy import deepcopy
import json
from pathlib import Path
import tempfile
import unittest

from quality_golden_ci import LANE, TITLE, routing, verify_result


class GoldenAdmission(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        oracle = self.root / "native-wire-and-oracle.json"
        oracle.write_text(json.dumps({"expectedPoints": [500, 1000, 800, 1550],
                                     "errors": [], "wire": [{"direction": "received", "payload": "fixture"}]}))
        trace = self.root / "trace.zip"
        trace.write_bytes(b"test fixture, never browser evidence")
        self.result = {"status": "passed", "retry": 0, "errors": [], "duration": 1,
                       "attachments": [{"name": "native-wire-and-oracle", "path": str(oracle)},
                                       {"name": "trace", "path": str(trace)}]}
        self.test = {"projectName": "chromium", "status": "expected",
                     "expectedStatus": "passed", "results": [self.result]}
        self.report = {
            "errors": [],
            "config": {"projects": [{"name": "chromium", "retries": 0, "repeatEach": 1},
                                    {"name": "webkit", "retries": 0, "repeatEach": 1}]},
            "suites": [{"title": "quality-lab-golden.spec.ts", "specs": [
                {"file": "quality-lab-golden.spec.ts", "title": TITLE, "tests": [self.test]}]}],
            "stats": {"expected": 1, "skipped": 0, "unexpected": 0, "flaky": 0,
                      "startTime": "2026-12-07T00:00:00.000Z"},
        }

    def check(self):
        return verify_result(self.report, self.root)

    def test_exact_runtime_and_attachments_required(self):
        value = self.check()
        self.assertEqual(len(value["artifacts"]), 2)
        self.assertFalse(value["productionAcceptance"])

    def test_skipped_case_cannot_be_green(self):
        self.test["status"] = "skipped"
        self.result["status"] = "skipped"
        with self.assertRaisesRegex(AssertionError, "did not pass"):
            self.check()

    def test_no_cases_cannot_be_green(self):
        self.report["suites"] = []
        with self.assertRaises(AssertionError):
            self.check()

    def test_another_browser_cannot_replace_chromium(self):
        self.test["projectName"] = "webkit"
        with self.assertRaises(AssertionError):
            self.check()

    def test_retry_cannot_mask_a_failed_first_attempt(self):
        self.test["results"].insert(0, {**deepcopy(self.result), "status": "failed"})
        with self.assertRaisesRegex(AssertionError, "unexpected retry"):
            self.check()

    def test_missing_or_empty_artifact_blocks_admission(self):
        trace = self.root / "trace.zip"
        trace.write_bytes(b"")
        with self.assertRaisesRegex(AssertionError, "Empty"):
            self.check()
        trace.unlink()
        with self.assertRaises(FileNotFoundError):
            self.check()

    def test_wrong_score_oracle_blocks_admission(self):
        oracle = self.root / "native-wire-and-oracle.json"
        value = json.loads(oracle.read_text())
        value["expectedPoints"][-1] = 999
        oracle.write_text(json.dumps(value))
        with self.assertRaises(AssertionError):
            self.check()

    def test_discovery_identity_and_total_cannot_change(self):
        value = routing.verify_list(LANE, f"  [chromium] › quality-lab-golden.spec.ts:1:1 › {TITLE}\nTotal: 1 test in 1 file\n")
        self.assertFalse(value["runtimeExecuted"])
        with self.assertRaises(AssertionError):
            routing.verify_list(LANE, "Total: 0 tests in 0 files\n")


if __name__ == "__main__":
    unittest.main()
