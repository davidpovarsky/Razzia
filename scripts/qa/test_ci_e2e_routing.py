"""Regression for exact GitHub status identity without trusting the combined endpoint."""
import importlib.util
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


if __name__ == "__main__":
    unittest.main()
