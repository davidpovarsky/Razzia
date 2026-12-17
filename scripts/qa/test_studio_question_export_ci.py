"""Synthetic admission controls; no application, renderer, browser or Docker run."""
from copy import deepcopy
import json
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import ci_studio_question_export as check
import ci_ready_made_return as ready


FILE = "studio-question-export.spec.ts"
TITLE = "real question-library download, append, save and reopen preserve original game"
SCENARIOS = (("chromium", "desktop"), ("chromium", "mobile"), ("webkit", "ipad"))
REVISION = "a" * 40
NONCE = "b" * 32
MANIFEST = "c" * 64


def report():
    suites = []
    for project, scenario in SCENARIOS:
        suites.append({
            "title": scenario,
            "specs": [{
                "file": FILE, "title": TITLE,
                "tests": [{"projectName": project, "status": "expected",
                           "expectedStatus": "passed",
                           "results": [{"status": "passed", "retry": 0, "errors": []}]}],
            }],
        })
    return {
        "errors": [],
        "config": {"workers": 1, "projects": [
            {"name": name, "retries": 0, "repeatEach": 1, "timeout": 150000}
            for name in ("chromium", "webkit")
        ]},
        "suites": [{"title": FILE, "suites": suites}],
        "stats": {"unexpected": 0, "flaky": 0, "skipped": 0, "expected": 3},
    }


def worker_result():
    return {
        "schema": "studio-question-export-worker-v1", "operation": "browser",
        "candidate": REVISION, "nonce": NONCE,
        "status": "BROWSER_COMPLETED_PENDING_HOST_VERIFICATION",
        "oldManifestSha256": MANIFEST, "newManifestSha256": MANIFEST,
        "sourceRows": 20, "sourceAfterRows": 20,
        "commands": [{"name": name, "argv": ["synthetic-owned-tool", name],
                      "cwd": "extensions" if name in ("discovery", "browser") else "",
                      "exit": 0, "signal": None, "errorCode": None}
                     for name in ("renderer-verify", "discovery", "discovery-verify", "browser")],
        "verified": {}, "otherProcesses": [], "workerPid": 2, "productionAcceptance": False,
    }


class StudioQuestionExportAdmissionControls(unittest.TestCase):
    def test_exact_original_three_case_matrix_is_admitted_without_production_acceptance(self):
        value = check.verify_browser(report())
        self.assertTrue(value["runtimePassed"])
        self.assertEqual(value["actualExpected"], 3)
        self.assertTrue(value["allActualCaseIdentitiesMatched"])
        self.assertFalse(value["operatorStatusAccepted"])
        self.assertFalse(value["operatorAcceptanceAdmitted"])
        self.assertFalse(value["productionAcceptance"])

    def test_actual_collection_rejects_cross_product_duplicates_missing_case_and_wrong_total(self):
        rows = [f"  [{project}] › {FILE}:100:1 › {scenario} › {TITLE}"
                for project, scenario in SCENARIOS]
        valid = "Listing tests:\n" + "\n".join(rows) + "\nTotal: 3 tests in 1 file\n"
        value = check.verify_collection(valid)
        self.assertTrue(value["discoveryMatched"])
        self.assertEqual(value["projectExecutions"], 3)
        self.assertFalse(value["runtimeExecuted"])
        cross = [f"  [{project}] › {FILE}:100:1 › {scenario} › {TITLE}"
                 for project in ("chromium", "webkit") for scenario in ("desktop", "mobile", "ipad")]
        invalid = [
            valid.replace("Total: 3", "Total: 2"),
            valid.replace(rows[1] + "\n", ""),
            valid.replace(rows[1], rows[0]),
            valid.replace("[webkit]", "[chromium]"),
            "Listing tests:\n" + "\n".join(cross) + "\nTotal: 6 tests in 1 file\n",
            valid + "Total: 3 tests in 1 file\n",
        ]
        for value in invalid:
            with self.subTest(value=value), self.assertRaises((AssertionError, RuntimeError)):
                check.verify_collection(value)

    def test_result_roster_rejects_missing_duplicate_wrong_engine_and_global_failure(self):
        variants = []
        value = report()
        value["suites"][0]["suites"].pop()
        variants.append(value)
        value = report()
        value["suites"][0]["suites"].append(deepcopy(value["suites"][0]["suites"][0]))
        variants.append(value)
        value = report()
        value["suites"][0]["suites"][2]["specs"][0]["tests"][0]["projectName"] = "chromium"
        variants.append(value)
        value = report()
        value["suites"][0]["suites"][0]["specs"][0]["title"] = "different case"
        variants.append(value)
        value = report()
        value["errors"] = [{"message": "SYNTHETIC_SETUP_FAILURE"}]
        variants.append(value)
        for value in variants:
            with self.subTest(value=value), self.assertRaises((AssertionError, RuntimeError)):
                check.verify_browser(value)

    def test_skips_retries_failed_results_and_flaky_totals_cannot_qualify(self):
        for status in ("skipped", "failed", "timedOut", "interrupted"):
            value = report()
            value["suites"][0]["suites"][0]["specs"][0]["tests"][0]["results"][0]["status"] = status
            with self.subTest(status=status), self.assertRaises(RuntimeError):
                check.verify_browser(value)
        for changed in ("retry", "duplicate", "errors", "expectedStatus", "flaky", "skipped"):
            value = report()
            test = value["suites"][0]["suites"][0]["specs"][0]["tests"][0]
            if changed == "retry":
                test["results"][0]["retry"] = 1
            elif changed == "duplicate":
                test["results"].append(deepcopy(test["results"][0]))
            elif changed == "errors":
                test["results"][0]["errors"] = [{"message": "SYNTHETIC_CHILD_FAILURE"}]
            elif changed == "expectedStatus":
                test["expectedStatus"] = "failed"
            else:
                value["stats"][changed] = 1
            with self.subTest(changed=changed), self.assertRaises(RuntimeError):
                check.verify_browser(value)

    def test_original_worker_timeout_repeat_and_no_retry_values_remain_required(self):
        for key, changed in (("workers", 2), ("retries", 1), ("repeatEach", 2),
                             ("timeout", 150001), ("workers", True),
                             ("retries", False), ("repeatEach", True)):
            value = report()
            if key == "workers":
                value["config"][key] = changed
            else:
                value["config"]["projects"][0][key] = changed
            with self.subTest(key=key, changed=changed), self.assertRaises(RuntimeError):
                check.verify_browser(value)

    def test_worker_receipt_requires_current_attempt_manifest_and_four_natural_commands(self):
        result = check.verify_worker_result(worker_result(), REVISION, NONCE, MANIFEST)
        self.assertTrue(result["workerIdentityMatched"])
        self.assertTrue(result["allFourCommandsNatural"])
        self.assertFalse(result["productionAcceptance"])
        variants = []
        for key, changed in (("candidate", "d" * 40), ("nonce", "e" * 32),
                             ("newManifestSha256", "f" * 64), ("otherProcesses", [3]),
                             ("productionAcceptance", True), ("sourceAfterRows", 19),
                             ("workerPid", True), ("status", "PASS"), ("operation", "refresh")):
            variants.append({**worker_result(), key: changed})
        value = worker_result()
        del value["schema"]
        variants.append(value)
        value = worker_result()
        value["commands"][3] = deepcopy(value["commands"][2])
        variants.append(value)
        for index, wrong in enumerate(("extensions", "", "extensions", "")):
            value = worker_result()
            value["commands"][index]["cwd"] = wrong
            variants.append(value)
        for key, changed in (("exit", 1), ("exit", False), ("signal", "SIGKILL"),
                             ("errorCode", "ETIMEDOUT"), ("cwd", "foreign")):
            value = worker_result()
            value["commands"][3][key] = changed
            variants.append(value)
        for value in variants:
            with self.subTest(value=value), self.assertRaises(RuntimeError):
                check.verify_worker_result(value, REVISION, NONCE, MANIFEST)

    def test_copied_source_inventory_requires_exact_current_blob_mode_and_unique_paths(self):
        row = {"path": "owned-source.ts", "bytes": 1, "mode": "100644",
               "sha256": "a" * 64, "gitBlob": "b" * 40}
        snapshot = SimpleNamespace(tree={"owned-source.ts": ("100644", "blob", "b" * 40)})
        self.assertEqual(check.verify_source_rows([row], snapshot), ["owned-source.ts"])
        for replacement in ({"gitBlob": "c" * 40}, {"mode": "100755"},
                            {"path": "untracked.ts"}, {"bytes": True}, {"sha256": "not-a-hash"}):
            with self.subTest(replacement=replacement), self.assertRaises(RuntimeError):
                check.verify_source_rows([{**row, **replacement}], snapshot)
        with self.assertRaises(RuntimeError):
            check.verify_source_rows([row, row], snapshot)

    def test_original_container_boundary_rejects_foreign_user_mount_and_network(self):
        with tempfile.TemporaryDirectory() as temporary:
            evidence = Path(temporary).resolve()
            value = {
                "HostConfig": {
                    "NetworkMode": "none", "ReadonlyRootfs": True, "PortBindings": {},
                    "Privileged": False, "CapDrop": ["ALL"], "SecurityOpt": ["no-new-privileges"],
                    "Tmpfs": {"/tmp": "rw,nosuid,size=512m"},
                },
                "Config": {"User": "1001:1002"},
                "Mounts": [{"Type": "bind", "Source": str(evidence),
                            "Destination": "/evidence", "RW": True}],
            }
            with patch.object(check.os, "getuid", return_value=1001), \
                    patch.object(check.os, "getgid", return_value=1002):
                self.assertIsNone(check.verify_container(value, evidence))
                changes = []
                changed = deepcopy(value)
                changed["Config"]["User"] = "0:0"
                changes.append(changed)
                changed = deepcopy(value)
                changed["Mounts"][0]["Source"] = str(evidence.parent / "foreign-evidence")
                changes.append(changed)
                changed = deepcopy(value)
                changed["Mounts"].append({"Type": "bind", "Source": "/var/run/docker.sock",
                                          "Destination": "/var/run/docker.sock", "RW": True})
                changes.append(changed)
                changed = deepcopy(value)
                changed["HostConfig"]["NetworkMode"] = "bridge"
                changes.append(changed)
                changed = deepcopy(value)
                changed["HostConfig"]["Privileged"] = True
                changes.append(changed)
                for changed in changes:
                    with self.subTest(changed=changed), self.assertRaises(RuntimeError):
                        check.verify_container(changed, evidence)

    def test_actual_admission_publication_is_exclusive_and_never_overwrites_existing_target(self):
        with tempfile.TemporaryDirectory() as temporary:
            evidence = Path(temporary).resolve() / "owned"
            check.private_directory(evidence)
            target = evidence / "admission.json"
            first = {"candidate": REVISION, "nonce": NONCE}
            check.publish_admission(target, first)
            before = target.read_bytes()
            self.assertEqual(json.loads(before), first)
            self.assertEqual(target.stat().st_mode & 0o777, 0o600)
            self.assertFalse((evidence / "admission-publish.json").exists())
            with self.assertRaises(FileExistsError):
                check.publish_admission(target, {"candidate": "d" * 40})
            self.assertEqual(target.read_bytes(), before)
        with tempfile.TemporaryDirectory() as temporary:
            evidence = Path(temporary).resolve()
            preserved = evidence / "preserved.json"
            preserved.write_text('{"preserved": true}\n', encoding="utf-8")
            target = evidence / "admission.json"
            target.symlink_to(preserved.name)
            with self.assertRaises(FileExistsError):
                check.publish_admission(target, {"candidate": REVISION})
            self.assertEqual(json.loads(preserved.read_text()), {"preserved": True})
            self.assertTrue(target.is_symlink())

    def test_actual_receipt_reader_rejects_symlink_escape_and_empty_evidence(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary).resolve()
            owned = base / "owned"
            check.private_directory(owned)
            good = owned / "result.json"
            check.write_json_exclusive(good, {"candidate": REVISION})
            self.assertEqual(check.read_json(good, owned), {"candidate": REVISION})
            linked = owned / "linked.json"
            linked.symlink_to(good.name)
            foreign = base / "foreign.json"
            foreign.write_text('{"candidate": "foreign"}\n', encoding="utf-8")
            empty = owned / "empty.json"
            empty.touch(mode=0o600)
            for path in (linked, foreign, empty):
                with self.subTest(path=path), self.assertRaises(RuntimeError):
                    check.read_json(path, owned)

    def test_captured_container_exit_parser_rejects_untyped_noncanonical_and_unbounded_values(self):
        class BytesWithHook(bytes):
            def strip(self):
                raise AssertionError("Subclass hook must not run")

        class Opaque:
            def __getattribute__(self, name):
                raise AssertionError("Opaque attribute hook must not run")

            def __str__(self):
                raise AssertionError("Opaque string hook must not run")

            def __int__(self):
                raise AssertionError("Opaque integer hook must not run")

        valid = ((b"1\n", 1), (b"137\n", 137), (b"255\r\n", 255), (b" \t2\n", 2))
        invalid = (
            None, True, 137, 137.0, "137", BytesWithHook(b"137"), Opaque(),
            b"", b"0", b"00", b"01", b"-1", b"+1", b"256", b"999",
            b"1 2", b"137\nPRIVATE_SENTINEL", b" " * 17,
        )
        for module in (check, ready):
            for raw, expected in valid:
                with self.subTest(module=module.__name__, expected=expected):
                    self.assertEqual(module._worker_exit_code(raw), expected)
            for index, raw in enumerate(invalid):
                with self.subTest(module=module.__name__, invalid=index):
                    self.assertIsNone(module._worker_exit_code(raw))

    def test_public_wait_failure_exposes_only_fixed_stage_and_finite_exit_without_private_data(self):
        class IntWithHook(int):
            def __le__(self, other):
                raise AssertionError("Integer subclass comparison must not run")

        class Opaque:
            def __eq__(self, other):
                raise AssertionError("Opaque equality hook must not run")

            def __str__(self):
                raise AssertionError("Opaque string hook must not run")

        outcome = {"operation": "browser", "status": "FAIL", "browserExecuted": None,
                   "productionAcceptance": False}
        receipt = {"errorType": "RuntimeError", "error": "Actual worker or original command failed",
                   "workerExitCode": 137, "privateWorkerText": "PRIVATE_SENTINEL",
                   "privatePath": "/private/PRIVATE_SENTINEL", "privateStack": "PRIVATE_SENTINEL"}
        legacy = {**outcome, "failureDiagnostics": [
            {"stage": "OWNED_OPERATION", "code": "WORKER_ZERO_EXIT_REQUIRED"}]}
        for module in (check, ready):
            with self.subTest(module=module.__name__):
                actual = module.public_browser_failure_diagnostics(outcome, receipt)
                self.assertEqual(actual, {**outcome, "failureDiagnostics": [
                    {"stage": "WORKER_COMPLETION", "code": "WORKER_ZERO_EXIT_REQUIRED",
                     "exitCode": 137}]})
                self.assertIsNot(actual, outcome)
                self.assertEqual(outcome, {"operation": "browser", "status": "FAIL",
                                           "browserExecuted": None, "productionAcceptance": False})
                self.assertNotIn("PRIVATE_SENTINEL", json.dumps(actual))
                self.assertEqual(module.public_browser_failure_diagnostics(
                    outcome, {key: value for key, value in receipt.items() if key != "workerExitCode"}), legacy)
                for value in (None, True, False, 0, -1, 256, "137", 137.0, IntWithHook(137), Opaque()):
                    self.assertEqual(module.public_browser_failure_diagnostics(
                        outcome, {**receipt, "workerExitCode": value}), legacy)
                unrelated = module.public_browser_failure_diagnostics(
                    outcome, {**receipt, "error": "PRIVATE_SENTINEL"})
                self.assertEqual(unrelated, {**outcome, "failureDiagnostics": [
                    {"stage": "OWNED_OPERATION", "code": "UNCLASSIFIED"}]})
                self.assertNotIn("PRIVATE_SENTINEL", json.dumps(unrelated))
                for changed in ({"status": "PASS"}, {"operation": "refresh"}):
                    other = {**outcome, **changed}
                    self.assertIs(module.public_browser_failure_diagnostics(other, receipt), other)


if __name__ == "__main__":
    unittest.main()
