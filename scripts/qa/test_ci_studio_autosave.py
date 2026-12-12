"""Source-contract controls using the complete real autosave browser spec."""

import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import ci_studio_autosave as autosave


class StudioAutosaveSpecContractTests(unittest.TestCase):
    def setUp(self):
        self.real_spec = autosave.SPEC.read_bytes()
        self.relative_spec = autosave.SPEC.relative_to(autosave.REPOSITORY)
        self.temporary = tempfile.TemporaryDirectory(prefix="tadazz-autosave-contract-")
        self.addCleanup(self.temporary.cleanup)
        self.repository = Path(self.temporary.name).resolve()
        self.spec = self.repository / self.relative_spec
        self.spec.parent.mkdir(parents=True)
        self.spec.write_bytes(self.real_spec)

    def contract(self):
        with (
            patch.object(autosave, "REPOSITORY", self.repository),
            patch.object(autosave, "SPEC", self.spec),
        ):
            return autosave.spec_contract()

    def test_real_committed_spec_does_not_count_regexp_test_as_registration(self):
        self.assertRegex(self.real_spec.decode(), r"\.test\s*\(")
        result = self.contract()

        self.assertEqual(result["title"], autosave.CASE)
        self.assertEqual(result["file"], str(self.spec))
        self.assertEqual(result["repositoryPath"], str(self.relative_spec))
        self.assertEqual(result["assertion"], 'expect(first.note).toBe("A")')
        self.assertEqual(
            result["specSha256"], hashlib.sha256(self.real_spec).hexdigest()
        )

    def test_second_actual_registration_is_rejected(self):
        self.spec.write_bytes(
            self.real_spec
            + b'\ntest("Unexpected additional autosave registration", async () => {});\n'
        )

        with self.assertRaisesRegex(
            ValueError, "^Dedicated original case identity changed$"
        ):
            self.contract()


class StudioAutosavePublicOutcomeTests(unittest.TestCase):
    def summary(self):
        return {
            "schema": autosave.SCHEMA,
            "revision": "a" * 40,
            "state": "COMPLETED",
            "exit": 1,
            "combinedPass": False,
            "candidateQualified": True,
            "oldHookQualified": False,
            "sourceRestored": True,
            "phases": {},
        }

    def test_natural_candidate_and_failed_old_control_have_fixed_outcomes(self):
        summary = self.summary()
        summary["phases"] = {
            "candidate": {"state": "COMPLETED", "exit": 0, "qualified": True},
            "old-hook": {
                "state": "UNQUALIFIED", "exit": 1, "qualified": False,
                "reportErrorType": "ValueError",
                "reportError": "Old control did not fail at the original first.note assertion",
            },
        }

        self.assertEqual(autosave.public_outcome(summary)["phases"], {
            "candidate": {
                "state": "COMPLETED", "exit": 0, "qualified": True,
                "reportErrorCode": "NOT_RECORDED",
            },
            "old-hook": {
                "state": "UNQUALIFIED", "exit": 1, "qualified": False,
                "reportErrorCode": "OLD_ASSERTION_LOCATION_MISMATCH",
            },
        })

    def test_private_or_near_matching_error_text_is_never_projected(self):
        known = "Old hook failed for a reason other than Expected A / Received B"
        for private in (
            "private-customer-payload",
            known + " private-customer-payload",
            "private-customer-payload " + known,
            "private-customer-payload" * 100,
            {"message": known},
        ):
            with self.subTest(kind=type(private).__name__):
                summary = self.summary()
                summary["phases"]["old-hook"] = {
                    "state": "UNQUALIFIED", "exit": 1, "qualified": False,
                    "reportError": private,
                }
                result = autosave.public_outcome(summary)

                self.assertEqual(result["phases"]["old-hook"]["reportErrorCode"], "UNKNOWN")
                self.assertNotIn("private-customer-payload", json.dumps(result))
                self.assertNotIn("reportError", result["phases"]["old-hook"])

    def test_original_eight_fields_and_input_are_preserved(self):
        summary = self.summary()
        summary["phases"]["candidate"] = {
            "state": "COMPLETED", "exit": 0, "qualified": True,
        }
        before = json.dumps(summary, sort_keys=True)
        original = {key: summary[key] for key in (
            "schema", "revision", "state", "exit", "combinedPass",
            "candidateQualified", "oldHookQualified", "sourceRestored",
        )}
        result = autosave.public_outcome(summary)

        self.assertEqual({key: result[key] for key in original}, original)
        self.assertEqual(set(result), set(original) | {"phases"})
        self.assertEqual(json.dumps(summary, sort_keys=True), before)

    def test_unknown_phase_and_private_keys_are_omitted(self):
        summary = self.summary()
        summary["private"] = "private-customer-payload"
        summary["phases"] = {
            "candidate": {
                "state": "ERROR", "exit": 2, "qualified": False,
                "stack": "private-customer-payload",
                "path": "private-customer-payload",
                "command": ["private-customer-payload"],
                "request": {"answer": "private-customer-payload"},
                "key": "private-customer-payload",
                "message": "private-customer-payload",
            },
            "private-customer-payload": {"state": "COMPLETED", "qualified": True},
            "old-hook": ["private-customer-payload"],
        }
        result = autosave.public_outcome(summary)

        self.assertEqual(result["phases"], {
            "candidate": {
                "state": "ERROR", "exit": 2, "qualified": False,
                "reportErrorCode": "NOT_RECORDED",
            },
        })
        self.assertNotIn("private-customer-payload", json.dumps(result))

    def test_phase_metadata_has_exact_types_and_finite_bounds(self):
        for invalid_exit in (True, 1.0, -65, 256, "private-customer-payload"):
            with self.subTest(exit_type=type(invalid_exit).__name__):
                summary = self.summary()
                summary["phases"]["candidate"] = {
                    "state": "private-customer-payload",
                    "exit": invalid_exit, "qualified": 1, "reportError": None,
                }
                self.assertEqual(autosave.public_outcome(summary)["phases"], {
                    "candidate": {
                        "state": "UNKNOWN", "exit": None, "qualified": None,
                        "reportErrorCode": "UNKNOWN",
                    },
                })
        for valid_exit in (-64, 0, 1, 255):
            summary = self.summary()
            summary["phases"]["candidate"] = {
                "state": "COMPLETED", "exit": valid_exit, "qualified": False,
            }
            self.assertEqual(
                autosave.public_outcome(summary)["phases"]["candidate"]["exit"],
                valid_exit,
            )
        for phases in (None, [], "private-customer-payload"):
            summary = self.summary()
            summary["phases"] = phases
            self.assertEqual(autosave.public_outcome(summary)["phases"], {})


class StudioAutosaveOldControlGlobalNoticeTests(unittest.TestCase):
    """Synthetic parser controls, never evidence of a real browser outcome."""

    def setUp(self):
        self.contract = autosave.spec_contract()
        self.temporary = tempfile.TemporaryDirectory(prefix="tadazz-autosave-report-")
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name).resolve()
        self.report_path = self.directory / "report.json"
        self.notice = "Testing stopped early after 1 maximum allowed failures."

    def report(self, *, old_hook=True):
        location = {
            "file": self.contract["file"],
            "line": self.contract["assertionLine"],
        }
        assertion = {
            "message": 'Error: expect(received).toBe(expected) // Object.is equality\n'
                       'Expected: "A"\nReceived: "B"',
            "location": location,
        }
        result = {
            "retry": 0,
            "duration": 1,
            "annotations": [],
            "status": "failed" if old_hook else "passed",
            "error": assertion if old_hook else None,
            "errors": [assertion] if old_hook else [],
        }
        test = {
            "expectedStatus": "passed",
            "timeout": 30000,
            "annotations": [],
            "status": "unexpected" if old_hook else "expected",
            "results": [result],
        }
        return {
            "config": {
                "rootDir": str(autosave.FIXTURE),
                "workers": 1,
                "forbidOnly": True,
                "version": "1.64.0",
                "maxFailures": 1,
                "projects": [{
                    "retries": 0, "repeatEach": 1, "timeout": 30000,
                    "testDir": str(autosave.FIXTURE),
                }],
            },
            "errors": [],
            "suites": [{"specs": [{
                "title": autosave.CASE,
                "file": self.contract["file"],
                "ok": not old_hook,
                "tests": [test],
            }]}],
            "stats": {
                "expected": 0 if old_hook else 1,
                "unexpected": 1 if old_hook else 0,
                "skipped": 0, "flaky": 0,
            },
        }

    def verify(self, report, *, old_hook=True, exit_code=None):
        raw = json.dumps(report).encode()
        self.report_path.write_bytes(raw)
        result = autosave.verify_report(
            self.directory, (1 if old_hook else 0) if exit_code is None else exit_code,
            self.contract, old_hook,
        )
        self.assertEqual(self.report_path.read_bytes(), raw)
        self.assertEqual(result["reportSha256"], hashlib.sha256(raw).hexdigest())
        return result

    def test_exact_producer_notice_retains_every_old_control_requirement(self):
        for message in (self.notice, "\x1b[31m" + self.notice + "\x1b[39m"):
            with self.subTest(message=repr(message)):
                report = self.report()
                report["errors"] = [{"message": message}]
                before = json.dumps(report, sort_keys=True)
                result = self.verify(report)

                self.assertTrue(result["qualified"])
                self.assertEqual(result["kind"], "EXACT_C21_A_EXPECTED_B_RECEIVED")
                self.assertEqual(result["originalCommandExit"], 1)
                self.assertEqual(result["caseCount"], 1)
                self.assertEqual(result["assertionLine"], self.contract["assertionLine"])
                self.assertEqual(json.dumps(report, sort_keys=True), before)

    def test_candidate_remains_strict_and_empty_old_reports_remain_supported(self):
        self.assertEqual(self.verify(self.report())["kind"], "EXACT_C21_A_EXPECTED_B_RECEIVED")
        candidate = self.report(old_hook=False)
        self.assertEqual(
            self.verify(candidate, old_hook=False)["kind"], "CANDIDATE_PASS"
        )
        for message in (self.notice, "\x1b[31m" + self.notice + "\x1b[39m"):
            candidate = self.report(old_hook=False)
            candidate["errors"] = [{"message": message}]
            with self.assertRaisesRegex(ValueError, "^Global/setup errors do not qualify$"):
                self.verify(candidate, old_hook=False)

    def test_unknown_augmented_duplicate_or_malformed_errors_are_rejected(self):
        for errors in (
            None, {}, "private-error",
            [{"message": "private-error"}],
            [{"message": self.notice + " private-error"}],
            [{"message": "private-error " + self.notice}],
            [{"message": "\x1b[1m" + self.notice + "\x1b[0m"}],
            [{"message": self.notice + "\n"}],
            [{"message": self.notice}, {"message": self.notice}],
            [{"message": self.notice}, {"message": "private-error"}],
            [{"message": self.notice, "stack": "private-error"}],
            [{"message": self.notice, "cause": None}],
            [{"message": self.notice, "location": None}],
            [{"message": self.notice, "value": None}],
            [{"message": [self.notice]}], [{"message": None}], [{}], [self.notice],
        ):
            with self.subTest(errors=errors):
                report = self.report()
                report["errors"] = errors
                with self.assertRaisesRegex(ValueError, "^Global/setup errors do not qualify$"):
                    self.verify(report)

    def test_notice_is_bound_to_original_integer_limit_and_reporter_version(self):
        for field, value in (
            ("maxFailures", True), ("maxFailures", 1.0), ("maxFailures", "1"),
            ("maxFailures", 0), ("maxFailures", 2), ("maxFailures", None),
            ("version", None), ("version", "1.64.1"), ("version", ["1.64.0"]),
        ):
            with self.subTest(field=field, value=value):
                report = self.report()
                report["errors"] = [{"message": self.notice}]
                report["config"][field] = value
                with self.assertRaisesRegex(ValueError, "^Global/setup errors do not qualify$"):
                    self.verify(report)

    def test_notice_does_not_replace_original_assertion_or_location(self):
        changes = (
            ("wrong-value", lambda error: error.update(message=error["message"].replace('"B"', '"C"'))),
            ("wrong-matcher", lambda error: error.update(message=error["message"].replace(".toBe(", ".toEqual("))),
            ("timeout", lambda error: error.update(message=error["message"] + "\nTimeout")),
            ("wrong-line", lambda error: error["location"].update(line=self.contract["assertionLine"] + 1)),
            ("wrong-file", lambda error: error["location"].update(file="other.spec.ts")),
            ("cause", lambda error: error.update(cause={"message": "private-error"})),
            ("missing-message", lambda error: error.pop("message")),
        )
        for name, change in changes:
            with self.subTest(change=name):
                report = self.report()
                report["errors"] = [{"message": self.notice}]
                error = report["suites"][0]["specs"][0]["tests"][0]["results"][0]["error"]
                change(error)
                with self.assertRaises(ValueError):
                    self.verify(report)

    def test_notice_does_not_replace_original_case_exit_retry_or_totals(self):
        changes = (
            ("case-title", lambda report, spec, test, result: spec.update(title="other case"), 1),
            ("case-count", lambda report, spec, test, result: spec["tests"].append(test.copy()), 1),
            ("expected-status", lambda report, spec, test, result: test.update(expectedStatus="failed"), 1),
            ("result-count", lambda report, spec, test, result: test["results"].append(result.copy()), 1),
            ("retry", lambda report, spec, test, result: result.update(retry=1), 1),
            ("annotation", lambda report, spec, test, result: result.update(annotations=[{"type": "fail"}]), 1),
            ("timeout-status", lambda report, spec, test, result: result.update(status="timedOut"), 1),
            ("duration", lambda report, spec, test, result: result.update(duration=30001), 1),
            ("unexpected-count", lambda report, spec, test, result: report["stats"].update(unexpected=2), 1),
            ("skipped-count", lambda report, spec, test, result: report["stats"].update(skipped=1), 1),
            ("extra-assertion", lambda report, spec, test, result: result["errors"].append(result["errors"][0].copy()), 1),
            ("exit-zero", lambda report, spec, test, result: None, 0),
        )
        for name, change, exit_code in changes:
            with self.subTest(change=name):
                report = self.report()
                report["errors"] = [{"message": self.notice}]
                spec = report["suites"][0]["specs"][0]
                test = spec["tests"][0]
                result = test["results"][0]
                change(report, spec, test, result)
                with self.assertRaises(ValueError):
                    self.verify(report, exit_code=exit_code)


if __name__ == "__main__":
    unittest.main()
