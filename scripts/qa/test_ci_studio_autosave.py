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


if __name__ == "__main__":
    unittest.main()
