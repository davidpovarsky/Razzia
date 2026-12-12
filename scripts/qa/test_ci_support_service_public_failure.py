"""Pure controls for the public Python-namespace classifier and output boundary.

Only the exact new function and public dictionary expression are compiled from
the real helper source. The hosted adapter, host probes and Node tests are never
imported or invoked by these controls.
"""

import ast
import copy
import json
from pathlib import Path
from types import SimpleNamespace
import unittest


GUARDS = (
    ("Python root is not an ordinary directory", "PYTHON_ROOT_NOT_ORDINARY"),
    ("Python directory owner/mode", "PYTHON_DIRECTORY_OWNER_OR_MODE"),
    ("Python symlink leaves the admitted roots", "PYTHON_SYMLINK_OUTSIDE_ROOTS"),
    ("Python directory alias requires review", "PYTHON_DIRECTORY_ALIAS"),
    ("Fresh Python metadata collection bound exceeded", "PYTHON_NAMESPACE_BOUND"),
    ("Unreviewed Python startup code", "PYTHON_STARTUP_CODE_UNREVIEWED"),
    ("Unreviewed Python startup helper", "PYTHON_STARTUP_HELPER_UNREVIEWED"),
    ("Additional Python resolution root requires review", "PYTHON_ADDITIONAL_RESOLUTION_ROOT"),
    ("Nonordinary host dependency path", "HOST_DEPENDENCY_NONORDINARY"),
    ("Untrusted host path", "HOST_PATH_UNTRUSTED"),
    ("Non-regular input", "INPUT_NONREGULAR"),
    ("Unadmitted ancestor alias", "INPUT_ANCESTOR_ALIAS"),
    ("Writable shared input", "INPUT_SHARED_WRITABLE"),
    ("Input owner mismatch", "INPUT_OWNER_MISMATCH"),
    ("Input changed while hashing", "INPUT_CHANGED_DURING_HASH"),
)
ORIGINAL_PUBLIC_KEYS = {
    "schema", "source", "runId", "runAttempt", "declaredCases",
    "observedCases", "all89Passed", "physicallyClosed", "qualified", "phase",
    "hostToolchainSubstage", "sourceAccepted", "privateEvidenceExported",
}


class PublicPythonNamespaceFailureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = Path(__file__).with_name("ci_support_service.py")
        tree = ast.parse(source.read_text(encoding="utf-8"), filename=str(source))
        selected = [
            node for node in tree.body
            if isinstance(node, ast.FunctionDef)
            and node.name == "public_python_namespace_failure_code"
        ]
        if len(selected) != 1 or selected[0].decorator_list:
            raise AssertionError("Exactly one plain classifier is required")
        namespace = {
            "__builtins__": {
                "type": type, "RuntimeError": RuntimeError, "tuple": tuple,
                "str": str, "len": len,
            },
        }
        exact_function = ast.Module(
            body=[copy.deepcopy(selected[0])], type_ignores=[],
        )
        exec(compile(exact_function, str(source), "exec"), namespace)
        cls.classify = staticmethod(namespace["public_python_namespace_failure_code"])
        main = next(
            node for node in tree.body
            if isinstance(node, ast.FunctionDef) and node.name == "hosted_main"
        )
        outputs = [
            node for node in ast.walk(main)
            if isinstance(node, ast.Dict)
            and {
                key.value for key in node.keys if isinstance(key, ast.Constant)
            } >= ORIGINAL_PUBLIC_KEYS
        ]
        if len(outputs) != 1:
            raise AssertionError("Exactly one original public outcome is required")
        cls.public_expression = compile(
            ast.Expression(body=copy.deepcopy(outputs[0])), str(source), "eval",
        )

    def test_all_fifteen_current_static_guards_have_fixed_codes(self):
        self.assertEqual(len(GUARDS), 15)
        self.assertEqual(len({message for message, _ in GUARDS}), 15)
        for message, code in GUARDS:
            with self.subTest(code=code):
                actual = self.classify(RuntimeError(message))
                self.assertEqual(actual, code)
                self.assertRegex(actual, r"^[A-Z_]+$")
                self.assertLessEqual(len(actual), 64)

    def test_unknown_and_path_like_messages_are_not_rendered_or_prefix_matched(self):
        messages = (
            "",
            "unknown",
            "/home/runner/work/private-customer/token.json",
            "Python directory owner/mode: /home/runner/private",
            "Unreviewed Python startup code\nprivate-key-material",
            "Input mode mismatch",
        )
        for message in messages:
            with self.subTest(length=len(message)):
                self.assertEqual(self.classify(RuntimeError(message)), "UNCLASSIFIED")

    def test_runtimeerror_subclass_does_not_read_args_or_call_custom_str(self):
        class PrivateRuntimeError(RuntimeError):
            def __getattribute__(self, name):
                if name == "args":
                    raise AssertionError("Subclass args must not be read")
                return super().__getattribute__(name)

            def __str__(self):
                raise AssertionError("Subclass text must not be rendered")

        error = PrivateRuntimeError(GUARDS[0][0])
        self.assertEqual(self.classify(error), "UNCLASSIFIED")

    def test_os_errors_and_other_exception_types_remain_unclassified(self):
        errors = (
            FileNotFoundError(2, "private message", "/private/fixture"),
            PermissionError(13, "private message", "/private/fixture"),
            OSError("private-os-error"),
            ValueError(GUARDS[0][0]),
            KeyboardInterrupt("private interruption"),
        )
        for index, error in enumerate(errors):
            with self.subTest(index=index):
                self.assertEqual(self.classify(error), "UNCLASSIFIED")

    def test_odd_runtimeerror_args_never_render_hash_or_compare_argument_objects(self):
        class PrivateArgument:
            def __str__(self):
                raise AssertionError("Argument text must not be rendered")

            def __repr__(self):
                raise AssertionError("Argument repr must not be rendered")

            def __hash__(self):
                raise AssertionError("Argument must not be hashed")

            def __eq__(self, _other):
                raise AssertionError("Argument must not be compared")

        class PrivateString(str):
            def __hash__(self):
                raise AssertionError("String subclass must not be hashed")

            def __eq__(self, _other):
                raise AssertionError("String subclass must not be compared")

        errors = (
            RuntimeError(),
            RuntimeError(GUARDS[0][0], "private extra"),
            RuntimeError(PrivateArgument()),
            RuntimeError(PrivateString(GUARDS[0][0])),
            RuntimeError(("private",)),
            RuntimeError({"private": "value"}),
        )
        for index, error in enumerate(errors):
            with self.subTest(index=index):
                self.assertEqual(self.classify(error), "UNCLASSIFIED")

    def test_non_exception_objects_are_unclassified_without_attribute_reads(self):
        class PrivateObject:
            def __getattribute__(self, _name):
                raise AssertionError("Unknown object attributes must not be read")

            def __str__(self):
                raise AssertionError("Unknown object text must not be rendered")

        for index, value in enumerate((None, 7, "private", {}, PrivateObject())):
            with self.subTest(index=index):
                self.assertEqual(self.classify(value), "UNCLASSIFIED")

    def test_public_field_is_namespace_only_and_preserves_all_existing_values(self):
        args = SimpleNamespace(revision="a" * 40, run_id="123", run_attempt="1")
        failed = {
            "observedNodeCases": 7, "allStagesPassed": False, "physicallyClosed": True,
        }
        passed = {
            "observedNodeCases": 89, "allStagesPassed": True, "physicallyClosed": True,
        }
        rows = (
            ("host_toolchain", "python_namespace_admission", None, 1, {"private": True}, True),
            ("host_toolchain", "system_file_admission", None, 1, {"private": True}, False),
            ("source_binding", "python_namespace_admission", None, 1, {"private": True}, False),
            ("unknown", "unknown", failed, 1, {"private": True}, False),
            ("completion", "complete", passed, 0, None, False),
        )
        for phase, substage, closure, exit_code, failure, included in rows:
            with self.subTest(phase=phase, substage=substage):
                context = {
                    "args": args, "closure": closure, "exit_code": exit_code,
                    "failure": failure, "public_phase": phase,
                    "HOST_TOOLCHAIN_SUBSTAGE": substage,
                    "private_evidence_exported": True,
                    "python_namespace_failure_code": "PYTHON_ROOT_NOT_ORDINARY",
                }
                actual = eval(
                    self.public_expression, {"__builtins__": {"bool": bool}}, context,
                )
                expected = {
                    "schema": "hosted-service89-public-v1",
                    "source": "a" * 40, "runId": "123", "runAttempt": "1",
                    "declaredCases": 89,
                    "observedCases": closure["observedNodeCases"] if closure else None,
                    "all89Passed": bool(closure and closure["allStagesPassed"]),
                    "physicallyClosed": bool(closure and closure["physicallyClosed"]),
                    "qualified": exit_code == 0 and failure is None,
                    "phase": phase,
                    "hostToolchainSubstage": substage if phase == "host_toolchain" else None,
                    "sourceAccepted": False, "privateEvidenceExported": True,
                }
                self.assertEqual(set(expected), ORIGINAL_PUBLIC_KEYS)
                if included:
                    expected["pythonNamespaceFailureCode"] = "PYTHON_ROOT_NOT_ORDINARY"
                self.assertEqual(actual, expected)
                serialized = json.dumps(actual, sort_keys=True)
                self.assertNotIn('"private"', serialized)
                self.assertNotIn("private-key", serialized)


if __name__ == "__main__":
    unittest.main()
