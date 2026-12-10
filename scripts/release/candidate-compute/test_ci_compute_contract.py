"""Tiny local admission-boundary checks; never launch a workflow/build/provider."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("tadazz_compute_contract_under_test", HERE / "ci_contract.py")
contract = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(contract)


class ComputeAdmissionBoundaries(unittest.TestCase):
    def setUp(self):
        self.original = json.loads((HERE / "admission.json").read_text())
        self.tmp = tempfile.TemporaryDirectory(prefix="tadazz-compute-contract-")
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def validate(self, data):
        (self.root / "admission.json").write_text(json.dumps(data))
        with patch.object(contract, "HERE", self.root):
            return contract.admission()

    def admitted_synthetic(self):
        value = copy.deepcopy(self.original)
        value.update(
            state="ACCEPTED_SOURCE_AND_COMPUTE_TOOLKIT",
            toolkitReviewReference="synthetic-unit-test-review-only",
            toolkitReviewReceiptSha256="a" * 64,
            activationReference="synthetic-unit-test-activation-only",
        )
        return value

    def test_checked_in_proposal_cannot_execute(self):
        with self.assertRaisesRegex(RuntimeError, "not armed"):
            self.validate(self.original)

    def test_compute_admission_does_not_create_storage_entitlement(self):
        value = self.admitted_synthetic()
        self.assertEqual(self.validate(value), value)
        value["artifactStorage"] = {"state": "VERIFIED_NO_NEW_CHARGE"}
        with self.assertRaisesRegex(RuntimeError, "schema"):
            self.validate(value)

    def test_each_persistent_operation_is_rejected(self):
        for name in ("actionsArtifacts", "actionsCaches", "customRunnerImages", "cms", "retainedReleaseArtifact"):
            with self.subTest(operation=name):
                value = self.admitted_synthetic()
                value["computeOnly"][name] = True
                with self.assertRaisesRegex(RuntimeError, "outside compute-only"):
                    self.validate(value)

    def test_actual_public_hosted_event_is_required(self):
        toolkit = "b" * 40
        env = {
            "GITHUB_ACTIONS": "true", "GITHUB_EVENT_NAME": "push",
            "GITHUB_REPOSITORY": contract.REPOSITORY,
            "GITHUB_REF": "refs/heads/" + contract.BRANCH,
            "TADAZZ_REPOSITORY_PRIVATE": "false",
            "RUNNER_ENVIRONMENT": "github-hosted", "RUNNER_OS": "Linux", "RUNNER_ARCH": "X64",
            "GITHUB_WORKFLOW_REF": contract.REPOSITORY + "/.github/workflows/tadazz-candidate-compute.yml@refs/heads/" + contract.BRANCH,
            "GITHUB_EVENT_PATH": str(self.root / "synthetic-event.json"), "GITHUB_SHA": toolkit,
        }
        event = {"repository": {"full_name": contract.REPOSITORY, "private": False},
                 "ref": "refs/heads/" + contract.BRANCH, "after": toolkit}
        with patch.dict(os.environ, env, clear=True), patch.object(contract, "read_json", return_value=event), \
             patch.object(contract, "git", return_value=toolkit), \
             patch.object(Path, "read_text", return_value='ID=ubuntu\nVERSION_ID="24.04"\n'):
            self.assertEqual(contract.workflow_context(self.root), toolkit)
            event["repository"]["private"] = True
            with self.assertRaisesRegex(RuntimeError, "actual push|Actual push"):
                contract.workflow_context(self.root)
            event["repository"]["private"] = False
            os.environ["RUNNER_ENVIRONMENT"] = "self-hosted"
            with self.assertRaisesRegex(RuntimeError, "standard GitHub-hosted"):
                contract.workflow_context(self.root)


if __name__ == "__main__":
    unittest.main()
