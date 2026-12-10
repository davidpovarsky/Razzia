"""Tiny local admission-boundary checks; never launch a workflow/build/provider."""
import copy
import importlib.util
import hashlib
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


class ComputeReporterBoundaries(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="tadazz-compute-reporter-")
        self.root = Path(self.tmp.name)
        self.results = []
        for name in contract.STAGES:
            raw = ("original " + name + "\n").encode()
            (self.root / (name + ".log")).write_bytes(raw)
            self.results.append({"name":name, "logSha256":hashlib.sha256(raw).hexdigest()})

    def tearDown(self):
        self.tmp.cleanup()

    def test_success_requires_every_original_stage_log(self):
        self.assertEqual(set(contract.verify_stage_logs(self.root, self.results)),
                         {name + ".log" for name in contract.STAGES})
        (self.root / (contract.STAGES[2] + ".log")).unlink()
        with self.assertRaisesRegex(RuntimeError, "missing or irregular"):
            contract.verify_stage_logs(self.root, self.results)

    def test_tampered_bytes_cannot_keep_the_producer_log_identity(self):
        path = self.root / (contract.STAGES[0] + ".log")
        original = path.read_bytes()
        path.write_bytes(bytes([original[0] ^ 1]) + original[1:])
        self.assertEqual(path.stat().st_size, len(original))
        with self.assertRaisesRegex(RuntimeError, "differs from producer bytes"):
            contract.verify_stage_logs(self.root, self.results)

    def test_encoded_boundary_counts_json_framing_and_final_status(self):
        text = "é\x00\n"
        records = [{"computeEvidenceFile":"synthetic.log", "utf8":text}]
        report = {"status":"SYNTHETIC_TEST_ONLY", "releaseReady":False}
        token = "c" * 64
        packet = contract.encode_report_stdout(records, report, token=token)
        expected = (("::stop-commands::" + token + "\n")
                    + json.dumps(records[0], ensure_ascii=True) + "\n"
                    + "::" + token + "::\n"
                    + json.dumps(report, ensure_ascii=True) + "\n").encode("utf-8")
        self.assertEqual(packet, expected)
        self.assertGreater(len(packet), len(text.encode("utf-8")))
        self.assertEqual(contract.encode_report_stdout(records, report, budget=len(packet), token=token), packet)
        with self.assertRaisesRegex(RuntimeError, "Encoded reporter stdout byte ceiling"):
            contract.encode_report_stdout(records, report, budget=len(packet) - 1, token=token)


if __name__ == "__main__":
    unittest.main()
