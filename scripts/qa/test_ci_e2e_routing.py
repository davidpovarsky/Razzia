"""Regression for exact GitHub status identity without trusting the combined endpoint."""
import importlib.util
import copy
import json
import pathlib
import unittest

spec = importlib.util.spec_from_file_location(
    "ci_e2e_routing", pathlib.Path(__file__).with_name("ci-e2e-routing.py")
)
routing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(routing)


class OperatorStatusAdmission(unittest.TestCase):
    def setUp(self):
        self.sha = "a" * 40
        self.status = {
            "id": 17,
            "url": "https://api.github.com/repos/example/project/statuses/17",
            "context": routing.OPERATOR_CONTEXT,
            "state": "success",
            "description": "8/8 same-head PASS; sha256:" + "b" * 64,
            "target_url": "https://example.invalid/receipt",
            "created_at": "2026-12-06T00:00:00Z",
            "updated_at": "2026-12-06T00:00:00Z",
        }
        self.pages = [{"sha": self.sha, "statuses": [self.status]}]
        self.detail = {**self.status, "creator": dict(routing.OPERATOR_CREATOR)}

    def test_combined_status_without_creator_uses_exact_detail(self):
        result = routing.verify_operator_status(self.sha, self.pages, [[self.detail]])
        self.assertTrue(result["operatorStatusAccepted"])
        self.assertEqual(result["statusId"], 17)
        self.assertFalse(result["runtimeExecutedByGate"])

    def test_wrong_creator_is_denied(self):
        self.detail["creator"] = {"login": "untrusted", "id": 999}
        with self.assertRaises(AssertionError):
            routing.verify_operator_status(self.sha, self.pages, [[self.detail]])

    def test_wrong_id_or_duplicate_is_denied(self):
        for details in ([[{**self.detail, "id": 18}]], [[self.detail], [self.detail]]):
            with self.subTest(details=details), self.assertRaises(AssertionError):
                routing.verify_operator_status(self.sha, self.pages, details)

    def test_changed_status_body_is_denied(self):
        for key, value in (("state", "failure"), ("description", "forged"),
                           ("target_url", "https://example.invalid/different")):
            with self.subTest(key=key), self.assertRaises(AssertionError):
                routing.verify_operator_status(self.sha, self.pages, [[{**self.detail, key: value}]])

    def test_old_sha_cannot_be_reused(self):
        with self.assertRaises(AssertionError):
            routing.verify_operator_status("c" * 40, self.pages, [[self.detail]])

    def test_legacy_response_with_trusted_creator(self):
        self.status["creator"] = dict(routing.OPERATOR_CREATOR)
        self.assertTrue(routing.verify_operator_status(self.sha, self.pages)["operatorStatusAccepted"])


class ReviewedCaseIdentity(unittest.TestCase):
    def setUp(self):
        self.ledger = json.loads(routing.LEDGER.read_text())
        self.identities = [routing.identity(case) for lane in self.ledger["lanes"] + self.ledger["operatorLanes"] for case in lane["cases"]]

    def test_original_count_and_explicit_authorized_migration_pass(self):
        routing.validate_reviewed_identities(self.ledger, self.identities)
        self.assertEqual(len(self.identities), 153)

    def test_family_addition_is_required_in_dedicated_lane_only(self):
        ledger = routing.read_ledger()
        lane = routing.selected_lane(ledger, "native-family-entrance")
        expected = [("chromium", "native-family-entrance.spec.ts", "native Family default runs sequential entrances in a real three-role room")]
        self.assertEqual(routing.expected_identities(lane), expected)
        self.assertNotIn(expected[0], routing.expected_identities(routing.selected_lane(ledger, "generic-discovery")))
        with self.assertRaises(AssertionError):
            routing.require_exact_identities([], expected)

    def test_unreviewed_rename_is_rejected(self):
        actual = list(self.identities)
        actual[0] = (actual[0][0], actual[0][1] + " silently weakened")
        with self.assertRaises(AssertionError):
            routing.validate_reviewed_identities(self.ledger, actual)

    def test_removed_case_is_rejected(self):
        with self.assertRaises(AssertionError):
            routing.validate_reviewed_identities(self.ledger, self.identities[:-1])

    def test_migration_without_original_requirement_is_rejected(self):
        self.ledger["identityMigrations"][0]["requirementReference"] = ""
        with self.assertRaises(AssertionError):
            routing.validate_reviewed_identities(self.ledger, self.identities)

    def test_duplicate_migration_is_rejected(self):
        self.ledger["identityMigrations"].append(copy.deepcopy(self.ledger["identityMigrations"][0]))
        with self.assertRaises(AssertionError):
            routing.validate_reviewed_identities(self.ledger, self.identities)

    def test_old_movement_title_cannot_be_reported_as_new_contract(self):
        migration = self.ledger["identityMigrations"][0]
        actual = [(file, migration["previousTitle"] if file == migration["file"] and title == migration["currentTitle"] else title) for file, title in self.identities]
        with self.assertRaises(AssertionError):
            routing.validate_reviewed_identities(self.ledger, actual)


if __name__ == "__main__":
    unittest.main()
