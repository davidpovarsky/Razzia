"""Synthetic guards for the added runner; these do not execute a browser or renderer."""
from copy import deepcopy
import hashlib
import json
from types import SimpleNamespace
import unittest

import ci_ready_made_return as check


TITLE = "public catalogue preserves same-visit filters on product and preview return, then clears a new visit"
FILE = "ready-made-games-return.spec.ts"


def report():
    return {
        "errors": [],
        "config": {"workers": 1, "projects": [
            {"name": "edge-chromium", "retries": 0, "repeatEach": 1, "timeout": 150000},
        ]},
        "suites": [{"title": FILE, "specs": [{
            "file": FILE, "title": TITLE,
            "tests": [{"projectName": "edge-chromium", "status": "expected",
                       "expectedStatus": "passed",
                       "results": [{"status": "passed", "retry": 0, "errors": []}]}],
        }]}],
        "stats": {"unexpected": 0, "flaky": 0, "skipped": 0, "expected": 1},
    }


class ReadyMadeAdmissionControls(unittest.TestCase):
    def test_exact_public_identity_is_admitted_without_operator_or_production_acceptance(self):
        result = check.verify_browser(report())
        self.assertTrue(result["runtimePassed"])
        self.assertEqual(result["actualExpected"], 1)
        self.assertFalse(result["operatorStatusAccepted"])
        self.assertFalse(result["productionAcceptance"])
        self.assertFalse(result["operatorAcceptanceAdmitted"])

    def test_wrong_or_duplicate_identity_and_missing_global_result_are_rejected(self):
        variants = []
        wrong = report()
        wrong["suites"][0]["specs"][0]["title"] = "different test"
        variants.append(wrong)
        duplicate = report()
        duplicate["suites"][0]["specs"].append(deepcopy(duplicate["suites"][0]["specs"][0]))
        variants.append(duplicate)
        global_error = report()
        global_error["errors"] = [{"message": "synthetic setup error"}]
        variants.append(global_error)
        missing = report()
        missing["suites"] = []
        variants.append(missing)
        for value in variants:
            with self.subTest(value=value):
                with self.assertRaises((AssertionError, RuntimeError)):
                    check.verify_browser(value)

    def test_skipped_flaky_retried_and_failed_results_cannot_qualify(self):
        for status in ("skipped", "failed", "timedOut", "interrupted"):
            value = report()
            value["suites"][0]["specs"][0]["tests"][0]["results"][0]["status"] = status
            with self.subTest(status=status), self.assertRaises((AssertionError, RuntimeError)):
                check.verify_browser(value)
        for key in ("retry", "count", "errors"):
            value = report()
            results = value["suites"][0]["specs"][0]["tests"][0]["results"]
            if key == "retry":
                results[0]["retry"] = 1
            elif key == "count":
                results.append(deepcopy(results[0]))
            else:
                results[0]["errors"] = [{"message": "synthetic child error"}]
            with self.subTest(key=key), self.assertRaises((AssertionError, RuntimeError)):
                check.verify_browser(value)
        value = report()
        value["stats"]["flaky"] = 1
        with self.assertRaises((AssertionError, RuntimeError)):
            check.verify_browser(value)

    def test_original_worker_timeout_and_no_retry_contract_remain_required(self):
        for key, changed in (("workers", 2), ("retries", 1), ("repeatEach", 2), ("timeout", 150001),
                             ("workers", True), ("retries", False), ("repeatEach", True)):
            value = report()
            if key == "workers":
                value["config"][key] = changed
            else:
                value["config"]["projects"][0][key] = changed
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                check.verify_browser(value)

    def test_actual_discovery_requires_exact_case_and_collection_total(self):
        valid = f"Listing tests:\n  [edge-chromium] › {FILE}:24:1 › {TITLE}\nTotal: 1 test in 1 file\n"
        result = check.routing.verify_list(check.LANE, valid)
        self.assertTrue(result["discoveryMatched"])
        self.assertFalse(result["runtimeExecuted"])
        for invalid in (valid.replace("Total: 1", "Total: 2"),
                        valid.replace(TITLE, "another case"),
                        valid + valid):
            with self.subTest(invalid=invalid), self.assertRaises(AssertionError):
                check.routing.verify_list(check.LANE, invalid)

    def test_refresh_requires_same_bytes_and_strict_second_operation_without_adoption(self):
        generated = {name: ("synthetic-" + name).encode() for name in check.RAW_LIMITS}
        first = {"mode": "generate-manifest", "verifiedManifest": False,
                 "generatedSourceChanged": True, "sourceHash": "unchanged", "productionChanged": False}
        second = {**first, "mode": "verify-manifest", "verifiedManifest": True,
                  "generatedSourceChanged": False}
        generated["verification.json"] = json.dumps(first).encode()
        verified = {**generated, "verification.json": json.dumps(second).encode()}
        result = check.verify_refresh(generated, verified)
        self.assertTrue(result["independentRepeatMatched"])
        self.assertFalse(result["refreshAdopted"])
        self.assertFalse(result["browserExecuted"])
        for name in set(check.RAW_LIMITS) - {"verification.json"}:
            changed = {**verified, name: b"changed"}
            with self.subTest(name=name), self.assertRaises(RuntimeError):
                check.verify_refresh(generated, changed)
        for key, value in (("mode", "generate-manifest"), ("verifiedManifest", False),
                           ("generatedSourceChanged", True), ("sourceHash", "different")):
            changed = {**verified, "verification.json": json.dumps({**second, key: value}).encode()}
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                check.verify_refresh(generated, changed)

    def test_source_inventory_requires_current_exact_blob_and_mode_without_duplicates(self):
        row = {"path": "source.ts", "bytes": 1, "mode": "100644",
               "sha256": "a" * 64, "gitBlob": "b" * 40}
        snapshot = SimpleNamespace(tree={"source.ts": ("100644", "blob", "b" * 40)})
        self.assertEqual(check.verify_source_rows([row], snapshot), ["source.ts"])
        for replacement in ({"gitBlob": "c" * 40}, {"mode": "100755"}, {"path": "untracked.ts"},
                            {"bytes": True}, {"sha256": "not-a-hash"}):
            with self.subTest(replacement=replacement), self.assertRaises(RuntimeError):
                check.verify_source_rows([{**row, **replacement}], snapshot)
        with self.assertRaises(RuntimeError):
            check.verify_source_rows([row, row], snapshot)


    def public_fixture(self):
        return {
            "format": "tadazz-application-preview-build", "available": True,
            "files": [{"name": name, "bytes": 10, "sha256": "a" * 64}
                      for name in ("renderer.mjs", "renderer.css")],
            "pins": [{"portVersion": 3, "identityRuleVersion": 2,
                      "registry": {"id": "tadazz-native-application", "version": "1.0.0"},
                      "registrySha256": "b" * 64, "renderer": {"id": name, "version": "1.0.0"},
                      "rendererBuildSha256": "c" * 64}
                     for name in ("tadazz-classic-stage", "razzia-native-stage", "tadazz-original-stage")],
        }

    def test_public_source_carrier_retains_exact_old_new_bytes_hashes_and_unadopted_status(self):
        before = self.public_fixture()
        after = deepcopy(before)
        after["files"][0]["sha256"] = "d" * 64
        old = (json.dumps(before, indent=2) + "\n").encode()
        new = (json.dumps(after, indent=2) + "\n").encode()
        record, encoded = check.manifest_source_record(old, new, "e" * 40, "sha256:" + "f" * 64, "100644")
        self.assertEqual(json.loads(encoded), record)
        self.assertEqual(record["oldManifestUtf8"].encode(), old)
        self.assertEqual(record["newManifestUtf8"].encode(), new)
        self.assertEqual(record["before"]["sha256"], hashlib.sha256(old).hexdigest())
        self.assertEqual(record["after"]["sha256"], hashlib.sha256(new).hexdigest())
        self.assertEqual(record["after"]["gitBlob"],
                         hashlib.sha1(b"blob " + str(len(new)).encode() + b"\0" + new).hexdigest())
        self.assertTrue(record["completeForwardDiffUtf8"].startswith("--- a/" + check.MANIFEST + "\n"))
        self.assertIn('"' + "d" * 64 + '"', record["completeForwardDiffUtf8"])
        self.assertEqual(record["status"], "GENERATION_ONLY_NOT_ADOPTED")
        self.assertFalse(record["refreshAdopted"])
        self.assertFalse(record["browserExecuted"])
        self.assertFalse(record["productionAcceptance"])

    def test_public_carrier_rejects_nonmanifest_private_fields_paths_and_extra_identities(self):
        changes = []
        value = self.public_fixture()
        value["private"] = "SYNTHETIC_PRIVATE_SCREENSHOT_OR_TOKEN"
        changes.append(value)
        value = self.public_fixture()
        value["files"][0]["name"] = "/private/customer.png"
        changes.append(value)
        value = self.public_fixture()
        value["pins"][0]["renderer"]["id"] = "unreviewed-renderer"
        changes.append(value)
        value = self.public_fixture()
        value["pins"].append(deepcopy(value["pins"][0]))
        changes.append(value)
        value = self.public_fixture()
        value["pins"][0]["registry"]["private"] = "SYNTHETIC_PRIVATE_VALUE"
        changes.append(value)
        for value in changes:
            with self.subTest(value=value), self.assertRaises(RuntimeError):
                check.public_manifest_bytes(json.dumps(value).encode())

    def test_public_carrier_enforces_byte_scalar_duplicate_key_and_identity_bounds(self):
        for raw in (b"x" * 8193, b'{"format":1,"format":2}', b"\xff"):
            with self.subTest(raw=raw[:32]), self.assertRaises((RuntimeError, UnicodeError)):
                check.public_manifest_bytes(raw)
        for key, value in (("bytes", True), ("bytes", 16 * check.MIB + 1), ("sha256", "not-a-hash")):
            fixture = self.public_fixture()
            fixture["files"][0][key] = value
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                check.public_manifest_bytes(json.dumps(fixture).encode())
        raw = json.dumps(self.public_fixture()).encode()
        for candidate, image, mode in (("unknown", "sha256:" + "a" * 64, "100644"),
                                       ("a" * 40, "node:26-bookworm", "100644"),
                                       ("a" * 40, "sha256:" + "b" * 64, "120000")):
            with self.subTest(mode=mode, image=image), self.assertRaises(RuntimeError):
                check.manifest_source_record(raw, raw, candidate, image, mode)



if __name__ == "__main__":
    unittest.main()
