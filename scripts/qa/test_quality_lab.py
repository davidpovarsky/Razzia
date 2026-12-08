"""Negative controls for evidence admission, not product acceptance receipts."""
import copy
from datetime import datetime, timezone, timedelta
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from quality_lab import EvidenceError, evaluate, registry_cases, verified_history
from quality_lab_dashboard import render


class QualityEvidenceAdmission(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="tql-gate-fixture-")
        self.root = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)
        self.now = datetime.now(timezone.utc)
        self.sha = "a" * 40
        raw = self.root / "original.log"
        raw.write_text("Synthetic validator fixture; not a product test receipt.\n")
        self.artifact = {"path": raw.name, "sha256": hashlib.sha256(raw.read_bytes()).hexdigest()}
        self.registry = {
            "schemaVersion": 1, "inventoryComplete": True,
            "scenarios": [{
                "id": f"TQL-{i:02d}-fixture", "lane": f"TQL-{i:02d}",
                "requirement": "Independent validator fixture",
                "severity": "P1", "mandatory": True, "requiredEvidenceType": "integration",
                "expected": "Read back the declared original artifact",
            } for i in range(18)],
        }
        self.run = {
            "schemaVersion": 1,
            "candidate": {"commit": self.sha, "imageDigest": "sha256:" + "b" * 64, "configDigest": "c" * 64},
            "environment": "isolated-validator-test",
            "generatedAt": self.now.isoformat(),
            "results": [{
                "scenarioId": row["id"], "status": "PASS", "evidenceType": "integration",
                "observedAt": self.now.isoformat(), "actual": "Synthetic fixture assertion",
                "artifact": dict(self.artifact),
            } for row in self.registry["scenarios"]],
            "defects": [],
        }

    def result(self):
        return evaluate(self.registry, self.run, self.root, self.sha, self.now)

    def rejected(self, needle):
        report = self.result()
        self.assertEqual(report["verdict"], "NO_GO")
        self.assertTrue(any(needle in item for item in report["blockers"]), report["blockers"])
        return report

    def test_complete_pinned_fixture_admits_and_reports_denominators(self):
        report = self.result()
        self.assertEqual(report["verdict"], "GO")
        self.assertEqual(report["coverage"]["inventory"], 18)
        self.assertEqual(report["coverage"]["executed"], 18)
        self.assertEqual(report["coverage"]["criticalPassed"], 18)

    def test_absent_result_is_not_run_never_a_pass(self):
        self.run["results"].pop()
        report = self.rejected("required evidence is NOT_RUN")
        self.assertEqual(report["coverage"]["inventory"], 18)
        self.assertEqual(report["coverage"]["notRun"], 1)

    def test_failed_result_verified_artifact_is_rendered_without_promotion(self):
        before = self.result()
        raw = self.root / "failed&original.log"
        raw.write_bytes(b"Synthetic original failed command; not a product receipt.\n")
        row = self.run["results"][0]
        row["status"] = "FAIL"
        row["artifact"] = {"path": raw.name, "sha256": hashlib.sha256(raw.read_bytes()).hexdigest()}
        original = copy.deepcopy(self.run)
        report = self.rejected("required evidence is FAIL")
        failed = report["scenarios"][0]
        self.assertEqual(failed["artifact"], {**row["artifact"], "bytes": raw.stat().st_size})
        self.assertEqual((failed["reportedStatus"], failed["status"]), ("FAIL", "FAIL"))
        self.assertEqual(failed["validationErrors"], [])
        self.assertEqual(report["coverage"]["failed"], 1)
        self.assertEqual(report["coverage"]["passed"], 17)
        self.assertEqual(report["coverage"]["executed"], 18)
        self.assertEqual(report["scenarios"][1:], before["scenarios"][1:])
        self.assertEqual(self.run, original)
        failed_html = render(report).split('<tr data-status="FAIL"', 1)[1].split("</tr>", 1)[0]
        self.assertIn("<code>failed&amp;original.log</code>", failed_html)
        self.assertIn(row["artifact"]["sha256"], failed_html)
        self.assertIn("Reported: FAIL", failed_html)
        self.assertNotIn("No verified artifact", failed_html)

    def test_failed_result_without_artifact_remains_explicitly_unverified(self):
        original = copy.deepcopy(self.run["results"][0])
        for mode in ("omitted", "null"):
            with self.subTest(mode=mode):
                row = copy.deepcopy(original)
                row["status"] = "FAIL"
                if mode == "omitted":
                    del row["artifact"]
                else:
                    row["artifact"] = None
                self.run["results"][0] = row
                report = self.rejected("required evidence is FAIL")
                failed = report["scenarios"][0]
                self.assertEqual((failed["reportedStatus"], failed["status"]), ("FAIL", "FAIL"))
                self.assertIsNone(failed["artifact"])
                self.assertEqual(failed["validationErrors"], [])
                self.assertEqual(report["coverage"]["failed"], 1)
                failed_html = render(report).split('<tr data-status="FAIL"', 1)[1].split("</tr>", 1)[0]
                self.assertIn("No verified artifact", failed_html)

    def test_failed_result_malformed_supplied_artifact_is_blocked(self):
        row = self.run["results"][0]
        row["status"] = "FAIL"
        for name, artifact, reason in (
            ("nonobject", "not a receipt", "Original artifact is missing"),
            ("missing_path", {"sha256": self.artifact["sha256"]}, "artifact.path"),
            ("invalid_digest", {"path": "original.log", "sha256": "not-a-digest"}, "Artifact digest"),
            ("absolute", {**self.artifact, "path": str(self.root / "original.log")}, "Artifact path"),
            ("traversal", {**self.artifact, "path": "../original.log"}, "Artifact path"),
        ):
            with self.subTest(fault=name):
                row["artifact"] = artifact
                report = self.rejected(reason)
                failed = report["scenarios"][0]
                self.assertEqual((failed["reportedStatus"], failed["status"]), ("FAIL", "BLOCKED"))
                self.assertIsNone(failed["artifact"])
                self.assertTrue(any(reason in error for error in failed["validationErrors"]))
                self.assertEqual(report["coverage"]["passed"], 17)
                self.assertEqual(report["coverage"]["blocked"], 1)

    def test_failed_result_missing_tampered_empty_or_symlink_file_is_blocked(self):
        row = self.run["results"][0]
        row["status"] = "FAIL"
        for fault, reason in (
            ("missing", "Artifact does not exist"),
            ("tampered", "readback digest mismatch"),
            ("empty", "Original artifact is empty"),
            ("symlink", "symlink"),
        ):
            with self.subTest(fault=fault):
                raw = self.root / f"failed-{fault}.log"
                raw.write_bytes(b"Synthetic failed result original.\n")
                row["artifact"] = {"path": raw.name, "sha256": hashlib.sha256(raw.read_bytes()).hexdigest()}
                if fault == "missing":
                    raw.unlink()
                elif fault == "tampered":
                    raw.write_bytes(b"changed after receipt")
                elif fault == "empty":
                    raw.write_bytes(b"")
                    row["artifact"]["sha256"] = hashlib.sha256(b"").hexdigest()
                else:
                    alias = self.root / "failed-alias.log"
                    alias.symlink_to(raw)
                    row["artifact"]["path"] = alias.name
                report = self.rejected(reason)
                failed = report["scenarios"][0]
                self.assertEqual((failed["reportedStatus"], failed["status"]), ("FAIL", "BLOCKED"))
                self.assertIsNone(failed["artifact"])
                self.assertTrue(any(reason in error for error in failed["validationErrors"]))
                self.assertEqual(report["coverage"]["passed"], 17)
                self.assertEqual(report["coverage"]["blocked"], 1)

    def test_failed_artifact_preserves_old_time_and_candidate_rejection(self):
        row = self.run["results"][0]
        row["status"] = "FAIL"
        row["observedAt"] = (self.now - timedelta(hours=25)).isoformat()
        report = self.rejected("required evidence is FAIL")
        failed = report["scenarios"][0]
        self.assertEqual((failed["reportedStatus"], failed["status"]), ("FAIL", "FAIL"))
        self.assertEqual(failed["observedAt"], row["observedAt"])
        self.assertEqual(failed["artifact"]["sha256"], self.artifact["sha256"])
        self.assertEqual(failed["validationErrors"], [])
        row["candidate"] = {**self.run["candidate"], "commit": "d" * 40}
        blocked = self.rejected("Result candidate differs")["scenarios"][0]
        self.assertEqual((blocked["reportedStatus"], blocked["status"]), ("FAIL", "BLOCKED"))
        self.assertEqual(blocked["observedAt"], row["observedAt"])

    def test_no_original_artifact_is_blocked(self):
        self.run["results"][0]["artifact"] = None
        self.rejected("Original artifact is missing")

    def test_changed_original_artifact_is_blocked(self):
        (self.root / "original.log").write_text("mutated after receipt")
        self.rejected("readback digest mismatch")

    def test_missing_original_file_is_blocked(self):
        (self.root / "original.log").unlink()
        self.rejected("Artifact does not exist")

    def test_empty_original_is_not_an_evidence_receipt(self):
        (self.root / "original.log").write_bytes(b"")
        for row in self.run["results"]:
            row["artifact"]["sha256"] = hashlib.sha256(b"").hexdigest()
        self.rejected("Original artifact is empty")

    def test_unit_cannot_claim_real_pstn_success(self):
        self.registry["scenarios"][0]["requiredEvidenceType"] = "real_pstn"
        self.run["results"][0]["evidenceType"] = "unit"
        self.rejected("Wrong evidence type")

    def test_incomplete_inventory_blocks_release(self):
        self.registry["inventoryComplete"] = False
        self.rejected("inventory is not fully classified")

    def test_image_and_configuration_must_be_verified(self):
        self.run["candidate"]["imageDigest"] = None
        self.rejected("image/config identity is unverified")

    def test_observation_cannot_qualify_a_different_candidate(self):
        self.run["results"][0]["candidate"] = {**self.run["candidate"], "commit": "d" * 40}
        self.rejected("Result candidate differs")

    def test_old_sha_cannot_be_admitted_for_the_expected_revision(self):
        with self.assertRaisesRegex(EvidenceError, "different candidate"):
            evaluate(self.registry, self.run, self.root, "f" * 40, self.now)

    def test_stale_observation_blocks_release(self):
        self.run["results"][0]["observedAt"] = (self.now - timedelta(hours=25)).isoformat()
        self.rejected("Evidence is stale")

    def test_future_observation_blocks_release(self):
        self.run["results"][0]["observedAt"] = (self.now + timedelta(minutes=6)).isoformat()
        self.rejected("timestamp is in the future")

    def test_unknown_and_duplicate_ids_are_rejected(self):
        original = copy.deepcopy(self.run)
        self.run["results"].append(copy.deepcopy(self.run["results"][0]))
        with self.assertRaisesRegex(EvidenceError, "Duplicate result"):
            self.result()
        self.run = original
        self.run["results"][0]["scenarioId"] = "unregistered"
        with self.assertRaisesRegex(EvidenceError, "Unknown result"):
            self.result()

    def test_open_or_awaiting_retest_critical_defect_blocks_release(self):
        for severity in ("P0", "P1"):
            for status in ("OPEN", "FIXED_PENDING_RETEST"):
                with self.subTest(severity=severity, status=status):
                    self.run["defects"] = [{
                        "id": "critical-fixture", "severity": severity,
                        "status": status, "scenarioIds": ["TQL-00-fixture"],
                    }]
                    self.rejected(f"unresolved {severity}")

    def test_mandatory_na_is_rejected_even_with_an_exception(self):
        row = self.run["results"][0]
        row["status"] = "NOT_APPLICABLE"
        row["exception"] = {"approvedBy": "fixture-owner", "approvalReference": "fixture-ref", "reason": "fixture"}
        self.rejected("cannot be waived")

    def test_noncritical_na_requires_explicit_approval_provenance(self):
        self.registry["scenarios"][0].update(severity="P3", mandatory=False)
        self.run["results"][0]["status"] = "NOT_APPLICABLE"
        self.rejected("no explicit approval")
        self.run["results"][0]["exception"] = {
            "approvedBy": "fixture-owner", "approvalReference": "fixture-ref", "reason": "fixture not enabled",
        }
        self.assertEqual(self.result()["verdict"], "GO")

    def test_path_traversal_and_absolute_paths_are_blocked(self):
        for name in ("../original.log", "/etc/passwd", "C:\\secret", "https://example.invalid/"):
            with self.subTest(path=name):
                self.run["results"][0]["artifact"]["path"] = name
                self.rejected("Artifact path")

    def test_symlink_even_within_root_is_blocked(self):
        (self.root / "alias.log").symlink_to(self.root / "original.log")
        self.run["results"][0]["artifact"]["path"] = "alias.log"
        self.rejected("symlink")

    def test_registry_schema_does_not_accept_missing_mandatory_declaration(self):
        del self.registry["scenarios"][0]["mandatory"]
        with self.assertRaisesRegex(EvidenceError, "mandatory must be explicit"):
            registry_cases(self.registry)

    def test_dashboard_escapes_evidence_content_and_keeps_gaps_visible(self):
        self.run["results"][0]["actual"] = "<script>bad()</script>"
        self.run["results"].pop()
        report = self.result()
        page = render(report)
        self.assertNotIn("<script>bad()</script>", page)
        self.assertIn("&lt;script&gt;bad()", page)
        self.assertIn("NOT_RUN", page)
        self.assertIn("NO_GO", page)
        self.assertNotIn('src="http', page)

    def test_cli_report_can_display_no_go_but_gate_exits_nonzero(self):
        self.run["results"].pop()
        registry = self.root / "registry.json"
        run = self.root / "run.json"
        registry.write_text(json.dumps(self.registry)); run.write_text(json.dumps(self.run))
        args = ["--registry", str(registry), "--run", str(run),
                "--evidence-root", str(self.root), "--commit", self.sha]
        script = str(Path(__file__).with_name("quality_lab.py"))
        for mode, expected_exit in (("report", 0), ("gate", 1)):
            result = subprocess.run([sys.executable, script, mode, *args], capture_output=True, text=True)
            self.assertEqual(result.returncode, expected_exit, result.stderr)
            self.assertEqual(json.loads(result.stdout)["verdict"], "NO_GO")


    def history(self):
        return {
            "schemaVersion": 1, "workingSource": self.sha, "qualifiesCurrentCandidate": False,
            "entries": [{
                "id": "previous-component", "title": "Earlier independent receipt",
                "outcome": "PASS at its own source", "source": "d" * 40,
                "observedAt": self.now.isoformat(), "scope": "Synthetic validator control only",
                "artifact": dict(self.artifact), "qualifiesCurrentCandidate": False,
            }],
        }

    def test_verified_history_does_not_change_scenario_coverage_or_verdict(self):
        before = self.result()
        history = verified_history(self.history(), self.root)
        after = self.result()
        self.assertEqual(before, after)
        page = render(after, history)
        self.assertEqual(page.count('<tr data-status='), 18)
        self.assertIn('id="evidence-history"', page)
        self.assertIn('<div class="scroll"><table>', page)
        self.assertEqual(len(history["entries"]), 1)
        self.assertEqual(before["coverage"]["executed"], 18)

    def test_history_checks_actual_hash_and_rejects_missing_original(self):
        history = self.history()
        (self.root / "original.log").write_text("changed original receipt")
        with self.assertRaisesRegex(EvidenceError, "readback digest mismatch"):
            verified_history(history, self.root)
        (self.root / "original.log").unlink()
        with self.assertRaisesRegex(EvidenceError, "does not exist"):
            verified_history(history, self.root)

    def test_history_rejects_duplicate_identity_and_candidate_promotion(self):
        history = self.history()
        history["entries"].append(copy.deepcopy(history["entries"][0]))
        with self.assertRaisesRegex(EvidenceError, "Duplicate history"):
            verified_history(history, self.root)
        for outer in (True, False):
            history = self.history()
            target = history if outer else history["entries"][0]
            target["qualifiesCurrentCandidate"] = True
            with self.assertRaisesRegex(EvidenceError, "cannot qualify"):
                verified_history(history, self.root)

    def test_history_keeps_path_and_timezone_guards(self):
        for path in ("../original.log", "/etc/passwd"):
            history = self.history()
            history["entries"][0]["artifact"]["path"] = path
            with self.assertRaisesRegex(EvidenceError, "Artifact path"):
                verified_history(history, self.root)
        history = self.history()
        history["entries"][0]["observedAt"] = "2026-12-07T08:00:00+02:00"
        with self.assertRaisesRegex(EvidenceError, "UTC timestamp"):
            verified_history(history, self.root)

    def test_history_content_is_escaped_and_cannot_inject_scenario_rows(self):
        history = self.history()
        history["entries"][0]["title"] = '<tr data-status="PASS"><script>bad()</script>'
        page = render(self.result(), verified_history(history, self.root))
        self.assertEqual(page.count('<tr data-status='), 18)
        self.assertNotIn("<script>bad()", page)
        self.assertIn("&lt;script&gt;bad()", page)

    def test_history_retains_explicit_unknown_time_without_inventing_observation(self):
        history = self.history()
        history["entries"][0]["observedAt"] = None
        checked = verified_history(history, self.root)
        self.assertIsNone(checked["entries"][0]["observedAt"])
        page = render(self.result(), checked)
        self.assertIn("observation time is unverified for 1 receipts", page)
        self.assertIn("Unverified", page)
        del history["entries"][0]["observedAt"]
        with self.assertRaisesRegex(EvidenceError, "observation time must be explicit"):
            verified_history(history, self.root)

    def test_history_cli_verifies_receipts_and_fails_closed_on_tamper(self):
        registry, run, history, dashboard = (self.root / name for name in
                                            ("registry.json", "run.json", "history.json", "dashboard.html"))
        registry.write_text(json.dumps(self.registry))
        run.write_text(json.dumps(self.run))
        history.write_text(json.dumps(self.history()))
        args = [sys.executable, str(Path(__file__).with_name("quality_lab.py")), "report",
                "--registry", str(registry), "--run", str(run), "--history", str(history),
                "--evidence-root", str(self.root), "--commit", self.sha, "--dashboard", str(dashboard)]
        result = subprocess.run(args, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["coverage"]["inventory"], 18)
        self.assertEqual(report["evidenceHistory"]["verifiedReceipts"], 1)
        self.assertFalse(report["evidenceHistory"]["qualifiesCurrentCandidate"])
        self.assertIn('id="evidence-history"', dashboard.read_text())
        payload = self.history()
        payload["entries"][0]["artifact"]["sha256"] = "0" * 64
        history.write_text(json.dumps(payload))
        result = subprocess.run(args, capture_output=True, text=True)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(json.loads(result.stdout)["verdict"], "NO_GO")
        self.assertIn("readback digest mismatch", result.stdout)
        self.assertNotIn('id="evidence-history"', dashboard.read_text())


if __name__ == "__main__":
    unittest.main()
