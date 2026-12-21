"""Synthetic guards for the added runner; these do not execute a browser or renderer."""
import ast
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



class ReadyMadeFailureDiagnosticControls(unittest.TestCase):
    """Use the actual public serializer; synthetic custody never qualifies a browser."""

    @classmethod
    def setUpClass(cls):
        source = check.Path(check.__file__)
        tree = ast.parse(source.read_text(encoding="utf-8"), filename=str(source))
        main = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "main")
        serializers = [
            node for node in ast.walk(main)
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
            and isinstance(node.func.value, ast.Name) and node.func.value.id == "json"
            and node.func.attr == "dumps"
        ]
        public = [node for node in ast.walk(main) if isinstance(node, ast.DictComp)]
        if len(serializers) != 1 or len(public) != 1:
            raise AssertionError("Exactly one actual public serializer and legacy projection are required")
        cls.actual_serializer = compile(ast.Expression(deepcopy(serializers[0])), str(source), "eval")
        legacy = deepcopy(serializers[0])
        legacy.args = [deepcopy(public[0])]
        cls.legacy_serializer = compile(ast.Expression(legacy), str(source), "eval")

    def setUp(self):
        self.scope = {
            "__builtins__": __builtins__, "json": json,
            "public_browser_failure_diagnostics": check.public_browser_failure_diagnostics,
        }
        self.outcome = {
            "schema": "ready-made-return-ci-v1", "candidate": "a" * 40,
            "operation": "browser", "status": "FAIL", "browserExecuted": None,
            "refreshAdopted": False, "productionAcceptance": False,
        }

    def serialize(self, receipt, legacy=False):
        code = self.legacy_serializer if legacy else self.actual_serializer
        return eval(code, {**self.scope, "receipt": receipt})

    def test_actual_serializer_preserves_failure_and_projects_bounded_primary_and_cleanup_labels(self):
        fields = (
            ("sourceAdmissionErrorType", "OUTER_OPERATION"),
            ("errorType", "OWNED_OPERATION"),
            ("resourceObserverErrorType", "RESOURCE_OBSERVER_CLOSURE"),
            ("logCaptureErrorType", "CONTAINER_LOG_CUSTODY"),
            ("closureErrorType", "CONTAINER_CLOSURE"),
            ("initBookendErrorType", "INIT_BOOKEND"),
            ("sourceObserverClosureErrorType", "SOURCE_OBSERVER_CLOSURE"),
        )
        known = (
            ("Fresh 4GiB plus reserve memory admission", "HOST_MEMORY_ADMISSION_REJECTED"),
            ("Fresh owned-workspace disk envelope", "HOST_DISK_ADMISSION_REJECTED"),
            ("Competing Tadazz container exists", "COMPETING_CONTAINER_REJECTED"),
            ("Actual worker or original command failed", "WORKER_ZERO_EXIT_REQUIRED"),
            ("Worker outcome identity or descendant closure failed", "WORKER_CUSTODY_REJECTED"),
        )
        for message, code in known:
            with self.subTest(code=code):
                receipt = {
                    **self.outcome, **{key: "RuntimeError" for key, _ in fields}, "error": message,
                    "sourceAdmissionError": "PRIVATE_READY_MADE_OUTER_TOKEN",
                    "closureError": "/private/PRIVATE_READY_MADE_CLOSURE_TOKEN",
                    "commands": [{"argv": ["PRIVATE_READY_MADE_ARGV_TOKEN"]}],
                    "resourceEvidence": {"private": "PRIVATE_READY_MADE_RESOURCE_TOKEN"},
                }
                encoded = self.serialize(receipt)
                actual = json.loads(encoded)
                diagnostics = actual.pop("failureDiagnostics")
                self.assertEqual(diagnostics, [
                    {"stage": stage, "code": code if key == "errorType" else "UNCLASSIFIED"}
                    for key, stage in fields
                ])
                self.assertEqual(len(diagnostics), 7)
                self.assertTrue(all(set(row) == {"stage", "code"} for row in diagnostics))
                self.assertLessEqual(len(json.dumps(diagnostics).encode("ascii")), 1024)
                self.assertEqual(json.dumps(actual), self.serialize(receipt, legacy=True))
                self.assertEqual(actual["status"], "FAIL")
                self.assertIsNone(actual["browserExecuted"])
                self.assertFalse(actual["refreshAdopted"])
                self.assertFalse(actual["productionAcceptance"])
                self.assertNotIn("PRIVATE_READY_MADE_", encoded)
                self.assertNotIn(message, encoded)
        for error_type in ("AssertionError", "CaptureError", "PRIVATE_READY_MADE_TYPE"):
            receipt = {**self.outcome, "errorType": error_type, "error": known[3][0]}
            self.assertEqual(json.loads(self.serialize(receipt))["failureDiagnostics"], [
                {"stage": "OWNED_OPERATION", "code": "UNCLASSIFIED"},
            ])

    def test_hostile_or_malformed_custody_never_invokes_hooks_or_exposes_private_fields(self):
        class PrivateValue:
            def __str__(self):
                raise AssertionError("Private values must not be rendered")

            def __repr__(self):
                raise AssertionError("Private repr must not be rendered")

            def __hash__(self):
                raise AssertionError("Private values must not be hashed")

            def __eq__(self, _other):
                raise AssertionError("Private values must not be compared")

        class PrivateString(str):
            def __len__(self):
                raise AssertionError("String subclass length must not be read")

            def __hash__(self):
                raise AssertionError("String subclass must not be hashed")

            def __eq__(self, _other):
                raise AssertionError("String subclass must not be compared")

        class PrivateDict(dict):
            def get(self, *_args):
                raise AssertionError("Dictionary subclass must not be read")

            def __iter__(self):
                raise AssertionError("Dictionary subclass must not be iterated")

            def __len__(self):
                raise AssertionError("Dictionary subclass length must not be read")

        class PrivateKey:
            def __hash__(self):
                return hash("errorType")

            def __eq__(self, _other):
                raise AssertionError("Private keys must be checked before lookup")

        invalid = [
            None, [], PrivateValue(), PrivateDict(), {PrivateKey(): "RuntimeError"},
            {str(index): None for index in range(65)},
        ]
        for value in (None, False, 1, "", "x" * 129, PrivateValue(), PrivateString("RuntimeError")):
            invalid.append({"errorType": value})
            invalid.append({"errorType": "RuntimeError", "closureErrorType": value})
        for index, receipt in enumerate(invalid):
            with self.subTest(index=index):
                actual = check.public_browser_failure_diagnostics(self.outcome, receipt)
                self.assertIsNone(actual["failureDiagnostics"])
                self.assertEqual({key: value for key, value in actual.items() if key != "failureDiagnostics"},
                                 self.outcome)
        for message in (PrivateValue(), PrivateString("Actual worker or original command failed"),
                        "x" * 257, "PRIVATE_READY_MADE_UNKNOWN_MESSAGE"):
            receipt = {**self.outcome, "errorType": "RuntimeError", "error": message}
            for key in ("sourceAdmissionError", "closureError", "commands", "resourceEvidence",
                        "sourceObserverClosure", "image", "private"):
                receipt[key] = PrivateValue()
            encoded = self.serialize(receipt)
            actual = json.loads(encoded)
            self.assertEqual(actual["failureDiagnostics"], [
                {"stage": "OWNED_OPERATION", "code": "UNCLASSIFIED"},
            ])
            self.assertNotIn("PRIVATE_READY_MADE_", encoded)
            self.assertTrue(all(set(row) == {"stage", "code"} for row in actual["failureDiagnostics"]))

    def test_legacy_serialization_is_exact_outside_browser_failure_and_missing_custody_is_null(self):
        class PrivateDict(dict):
            def get(self, *_args):
                raise AssertionError("Out-of-scope custody must not be read")

            def __iter__(self):
                raise AssertionError("Out-of-scope custody must not be iterated")

        rows = (
            {"operation": "refresh", "status": "FAIL", "browserExecuted": False},
            {"operation": "refresh", "status": "REFRESH_COMPLETE_NOT_ADOPTED", "browserExecuted": False},
            {"status": "PASS", "browserExecuted": True},
            {"operation": "verify-discovery"},
            {"operation": None},
            {"status": False},
        )
        for index, updates in enumerate(rows):
            with self.subTest(index=index):
                outcome = {**self.outcome, **updates}
                self.assertIs(check.public_browser_failure_diagnostics(outcome, PrivateDict()), outcome)
                receipt = {**outcome, "errorType": object(), "error": object()}
                encoded = self.serialize(receipt)
                self.assertEqual(encoded.encode("utf-8"), self.serialize(receipt, legacy=True).encode("utf-8"))
                self.assertNotIn("failureDiagnostics", json.loads(encoded))
        for receipt in (self.outcome, {**self.outcome, "commands": [{"private": "PRIVATE_READY_MADE_TOKEN"}]}):
            actual = json.loads(self.serialize(receipt))
            self.assertIsNone(actual.pop("failureDiagnostics"))
            self.assertEqual(json.dumps(actual), self.serialize(receipt, legacy=True))
            self.assertEqual(actual["status"], "FAIL")
            self.assertIsNone(actual["browserExecuted"])


if __name__ == "__main__":
    unittest.main()
