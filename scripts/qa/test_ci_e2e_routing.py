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

    def test_no_matching_status_reports_zero_without_status_bodies(self):
        unrelated = {
            **self.status,
            "context": "Unrelated check",
            "target_url": "https://example.invalid/DO_NOT_REPORT_PRIVATE_URL",
            "description": "DO_NOT_REPORT_PRIVATE_DESCRIPTION",
        }
        pages = [{"sha": self.sha, "statuses": [unrelated]}]
        with self.assertRaises(AssertionError) as caught:
            routing.verify_operator_status(self.sha, pages, [[unrelated]])
        self.assertEqual(
            str(caught.exception),
            "OPERATOR_REQUIRED: no unique current operator status (matched=0)",
        )

    def test_multiple_matching_statuses_across_pages_report_only_cardinality(self):
        duplicate = {
            **self.status,
            "description": "DO_NOT_REPORT_PRIVATE_DESCRIPTION",
        }
        pages = [self.pages[0], {"sha": self.sha, "statuses": [duplicate]}]
        with self.assertRaises(AssertionError) as caught:
            routing.verify_operator_status(self.sha, pages, [[self.detail]])
        self.assertEqual(
            str(caught.exception),
            "OPERATOR_REQUIRED: no unique current operator status (matched=2)",
        )

    def test_one_matching_status_among_unrelated_statuses_still_admits(self):
        expected = routing.verify_operator_status(self.sha, self.pages, [[self.detail]])
        unrelated = {**self.status, "id": 18, "context": "Unrelated check"}
        pages = [{"sha": self.sha, "statuses": [unrelated, self.status]}]
        actual = routing.verify_operator_status(self.sha, pages, [[self.detail]])
        self.assertEqual(actual, expected)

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


    def test_exact_addition_is_required_in_the_existing_ordinary_lane(self):
        addition = {
            "file": "studio-native-parity.spec.ts",
            "title": "Support deep links select native controls without discarding unsaved input",
        }
        self.assertEqual(routing.additional_ordinary_cases(self.ledger), [addition])
        self.assertEqual(len(self.identities), 153)
        routing.validate_reviewed_identities(self.ledger, self.identities)
        ordinary = routing.selected_lane(self.ledger, "ordinary")
        generic = routing.selected_lane(self.ledger, "generic-discovery")
        self.assertEqual(len(ordinary["cases"]), 108)
        self.assertEqual(len(generic["cases"]), 157)
        self.assertIn(addition, ordinary["cases"])
        self.assertNotIn(addition, ordinary["existingGuardedCases"])
        for lane in self.ledger["lanes"]:
            if lane["name"] != "ordinary":
                self.assertNotIn(addition, routing.selected_lane(self.ledger, lane["name"])["cases"])

    def test_live_room_specs_extend_ordinary_and_discovery_without_mutating_ledger(self):
        before = copy.deepcopy(self.ledger)
        ordinary = routing.selected_lane(self.ledger, "ordinary")
        generic = routing.selected_lane(self.ledger, "generic-discovery")
        self.assertEqual(len(routing.LIVE_ROOM_CASES), 3)
        for file, title in routing.LIVE_ROOM_CASES:
            case = {"file": file, "title": title}
            self.assertEqual(ordinary["files"].count(file), 1)
            self.assertEqual(ordinary["cases"].count(case), 1)
            self.assertEqual(generic["cases"].count(case), 1)
            self.assertNotIn(case, ordinary["existingGuardedCases"])
        self.assertEqual(self.ledger, before)

    def test_missing_extra_duplicate_or_replaced_addition_is_rejected(self):
        addition = copy.deepcopy(self.ledger["additionalOrdinaryCases"][0])
        mutations = [
            {"additionalOrdinaryCases": [], "additionalOrdinarySourceCases": 0},
            {"additionalOrdinaryCases": [addition, addition], "additionalOrdinarySourceCases": 2},
            {"additionalOrdinaryCases": [addition], "additionalOrdinarySourceCases": 2},
            {"additionalOrdinaryCases": [{**addition, "title": addition["title"] + " unreviewed"}]},
            {"additionalOrdinaryCases": [{**addition, "file": "other.spec.ts"}]},
            {"additionalOrdinaryCases": [copy.deepcopy(self.ledger["lanes"][0]["cases"][0])]},
        ]
        for mutation in mutations:
            ledger = copy.deepcopy(self.ledger)
            ledger.update(mutation)
            with self.subTest(mutation=mutation), self.assertRaises(AssertionError):
                routing.additional_ordinary_cases(ledger)

    def test_actual_list_verifier_requires_the_added_identity_exactly_once(self):
        lane = routing.selected_lane(self.ledger, "generic-discovery")
        expected = routing.expected_identities(lane)
        addition = ("chromium", *routing.ADDITIONAL_ORDINARY_IDENTITIES[0])

        def listing(rows):
            lines = [f"  [{project}] › {file}:1:1 › {title}" for project, file, title in rows]
            lines.append(f"Total: {len(rows)} tests in {len({row[1] for row in rows})} files")
            return "\n".join(lines)

        self.assertEqual(routing.verify_list(lane, listing(expected))["sourceCases"], 157)
        missing = [row for row in expected if row != addition]
        changed = [row if row != addition else (*row[:2], row[2] + " unreviewed") for row in expected]
        for actual in (missing, expected + [addition], changed):
            with self.subTest(actual=actual), self.assertRaises(AssertionError):
                routing.verify_list(lane, listing(actual))



if __name__ == "__main__":
    unittest.main()
