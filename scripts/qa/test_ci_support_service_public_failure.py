"""Controls for the public classifier and bounded private failure custody.

Selected functions, the original symlink guard and public expression are compiled
from the real source. Private export uses an owned temporary fixture; hosted
admission, application controllers and Node tests are never imported or invoked.
"""

import ast
import copy
import datetime
import hashlib
import json
import os
import pathlib
import re
import stat
import tempfile
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest import mock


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


class PrivatePythonNamespaceContextTests(unittest.TestCase):
    """Exercise the actual guard and private export using only owned test fixtures."""

    @classmethod
    def setUpClass(cls):
        source = Path(__file__).with_name("ci_support_service.py")
        tree = ast.parse(source.read_text(encoding="utf-8"), filename=str(source))
        names = {
            "require", "digest_bytes", "json_bytes", "file_identity", "ordinary",
            "exclusive", "directory", "now", "export_private_evidence",
            "public_python_namespace_failure_code", "private_python_symlink_rejection",
        }
        functions = {
            node.name: node for node in tree.body if isinstance(node, ast.FunctionDef)
        }
        selected = [copy.deepcopy(functions[name]) for name in sorted(names)]
        guards = [
            node for node in ast.walk(functions["python_membership"])
            if isinstance(node, ast.If) and ast.unparse(node.test) == "path.is_symlink()"
        ]
        if len(guards) != 1:
            raise AssertionError("Exactly one original symlink guard is required")
        selected.append(ast.FunctionDef(
            name="observed_symlink_guard",
            args=ast.arguments(
                posonlyargs=[],
                args=[ast.arg(arg=name) for name in ("path", "binding", "root_text", "failure_context")],
                kwonlyargs=[], kw_defaults=[], defaults=[],
            ),
            body=[copy.deepcopy(guards[0])], decorator_list=[],
        ))
        cls.actual_code = compile(
            ast.fix_missing_locations(ast.Module(body=selected, type_ignores=[])), str(source), "exec",
        )
        cls.constants = {
            node.targets[0].id: ast.literal_eval(node.value)
            for node in tree.body
            if isinstance(node, ast.Assign) and len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name)
            and node.targets[0].id in ("PYTHON_ROOTS", "OUTPUT_LIMIT")
        }
        public = [
            node for node in ast.walk(functions["hosted_main"])
            if isinstance(node, ast.Dict)
            and {key.value for key in node.keys if isinstance(key, ast.Constant)} >= ORIGINAL_PUBLIC_KEYS
        ]
        if len(public) != 1:
            raise AssertionError("Exactly one original public projection is required")
        cls.public_expression = compile(ast.Expression(copy.deepcopy(public[0])), str(source), "eval")

    def setUp(self):
        self.scope = {
            "__builtins__": __builtins__, "os": os, "stat": stat, "pathlib": pathlib,
            "json": json, "re": re, "datetime": datetime, "hashlib": hashlib, "BASE": None,
            **self.constants,
        }
        exec(self.actual_code, self.scope)
        self.root = "/usr/lib/python3.12"
        self.binding = {
            "path": self.root + "/private-token-link", "exists": True,
            "canonical": "/outside/private-token-target", "symlink": "../../../outside/private-token-target",
            "identity": {
                "device": 1, "inode": 2, "uid": 0, "gid": 0, "mode": 0o777,
                "nlink": 1, "bytes": 41, "mtimeNs": "1797090000000000000",
                "ctimeNs": "1797090000000000001",
            },
        }

    def rejected(self, context):
        target = Path(self.binding["canonical"])
        path = SimpleNamespace(is_symlink=lambda: True, resolve=lambda: target)
        original_require = self.scope["require"]
        originals = []

        def tracked_require(value, message):
            try:
                return original_require(value, message)
            except RuntimeError as error:
                originals.append(error)
                raise

        self.scope["require"] = tracked_require
        try:
            with self.assertRaises(RuntimeError) as raised:
                self.scope["observed_symlink_guard"](path, self.binding, self.root, context)
        finally:
            self.scope["require"] = original_require
        self.assertEqual(len(originals), 1)
        self.assertIs(raised.exception, originals[0])
        self.assertIs(type(raised.exception), RuntimeError)
        self.assertEqual(raised.exception.args, ("Python symlink leaves the admitted roots",))
        return raised.exception

    def test_failed_guard_preserves_private_binding_in_export_before_base_exists(self):
        context = {}
        with mock.patch.object(os, "lstat", return_value=SimpleNamespace(st_mode=stat.S_IFREG | 0o644)) as metadata:
            error = self.rejected(context)
        metadata.assert_called_once_with(self.binding["canonical"])
        self.assertEqual(context["lexicalPath"], self.binding["path"])
        self.assertEqual(context["linkText"], self.binding["symlink"])
        self.assertEqual(context["canonicalAtBinding"], self.binding["canonical"])
        self.assertEqual(context["canonicalAtGuard"], self.binding["canonical"])
        self.assertEqual(context["lexicalIdentity"], self.binding["identity"])
        self.assertEqual(context["lexicalType"], "SYMLINK")
        self.assertEqual(context["targetType"], "REGULAR")
        self.assertEqual(context["targetObservation"], "POST_REJECTION_LSTAT")
        self.assertEqual(set(context), {
            "schema", "guardCode", "root", "lexicalPath", "linkText", "canonicalAtBinding",
            "canonicalAtGuard", "lexicalType", "lexicalIdentity", "targetType", "targetObservation",
            "targetMetadataOnly", "admitted",
        })
        self.assertIs(context["targetMetadataOnly"], True)
        self.assertIs(context["admitted"], False)
        self.assertLessEqual(len(self.scope["json_bytes"](context)), 32768)
        failure = {"type": type(error).__name__, "message": str(error)}
        args = SimpleNamespace(
            revision="a" * 40, run_id="123", run_attempt="1",
            export_uid=os.getuid(), export_gid=os.getgid(),
        )
        with tempfile.TemporaryDirectory(prefix="tql-private-python-context-") as folder:
            destination = self.scope["export_private_evidence"](Path(folder).resolve(), args, failure, context)
            receipt_path = destination / "EXPORT.json"
            receipt = json.loads(receipt_path.read_bytes())
            self.assertEqual([path.name for path in destination.iterdir()], ["EXPORT.json"])
            self.assertEqual(stat.S_IMODE(receipt_path.stat().st_mode), 0o600)
            self.assertEqual(receipt_path.stat().st_uid, args.export_uid)
            self.assertEqual(receipt_path.stat().st_gid, args.export_gid)
            self.assertEqual(receipt["files"], [])
            self.assertEqual(receipt["failure"], failure)
            self.assertEqual(receipt["pythonNamespaceFailureContext"], context)
            self.assertIs(receipt["plaintextPublic"], False)
            self.assertIs(receipt["sourceAccepted"], False)
        public = eval(self.public_expression, {"__builtins__": {"bool": bool}}, {
            "args": args, "closure": None, "exit_code": 1, "failure": failure,
            "public_phase": "host_toolchain", "HOST_TOOLCHAIN_SUBSTAGE": "python_namespace_admission",
            "private_evidence_exported": True, "python_namespace_failure_code": "PYTHON_SYMLINK_OUTSIDE_ROOTS",
            "python_namespace_failure_context": context,
        })
        self.assertEqual(set(public), ORIGINAL_PUBLIC_KEYS | {"pythonNamespaceFailureCode"})
        self.assertNotIn("private-token", json.dumps(public))
        self.assertIs(public["qualified"], False)
        self.assertIsNone(public["observedCases"])

    def test_capture_failure_never_replaces_the_original_guard_error(self):
        for error in (MemoryError(), KeyboardInterrupt()):
            with self.subTest(error_type=type(error).__name__):
                context = {}
                with mock.patch.object(os, "lstat", side_effect=error):
                    self.rejected(context)
                self.assertEqual(context, {})

    def test_unknown_exceptions_and_nonstring_data_are_not_observed_or_rendered(self):
        class PrivateValue:
            def __str__(self):
                raise AssertionError("Private values must not be rendered")

            def __repr__(self):
                raise AssertionError("Private values must not be rendered")

        class PrivateRuntimeError(RuntimeError):
            def __getattribute__(self, name):
                if name == "args":
                    raise AssertionError("Subclass args must not be read")
                return super().__getattribute__(name)

        classify = self.scope["private_python_symlink_rejection"]
        message = "Python symlink leaves the admitted roots"
        with mock.patch.object(os, "lstat", side_effect=AssertionError("Invalid input must not be observed")):
            for error in (ValueError(message), RuntimeError("unknown"), RuntimeError(PrivateValue()),
                          PrivateRuntimeError(message), PrivateValue()):
                self.assertIsNone(classify(error, self.root, self.binding, self.binding["canonical"]))
            for key in ("path", "symlink", "canonical"):
                binding = copy.deepcopy(self.binding)
                binding[key] = PrivateValue()
                self.assertIsNone(classify(RuntimeError(message), self.root, binding, self.binding["canonical"]))
            self.assertIsNone(classify(RuntimeError(message), PrivateValue(), self.binding, self.binding["canonical"]))
            self.assertIsNone(classify(RuntimeError(message), self.root, self.binding, PrivateValue()))

    def test_path_identity_and_serialized_bounds_reject_invalid_private_context(self):
        invalid = []
        for key, value in (
            ("path", self.root + "/" + "x" * 4096), ("path", "/outside/lexical"),
            ("path", self.root + "/../elsewhere"), ("symlink", "\0private"),
            ("symlink", "\udcff"), ("symlink", "\U0001f600" * 4096),
            ("canonical", "relative-target"),
        ):
            binding = copy.deepcopy(self.binding)
            binding[key] = value
            invalid.append(binding)
        for key, value in (("uid", False), ("uid", 1), ("mode", 0o10000),
                           ("inode", 1 << 64), ("bytes", -1), ("mtimeNs", 123), ("ctimeNs", "1" * 25)):
            binding = copy.deepcopy(self.binding)
            binding["identity"][key] = value
            invalid.append(binding)
        oversized = copy.deepcopy(self.binding)
        oversized["path"] = self.root + "/" + "\x01" * 4000
        oversized["canonical"] = "/" + "\x01" * 4000
        oversized["symlink"] = "\x01" * 4000
        invalid.append(oversized)
        with mock.patch.object(os, "lstat", side_effect=AssertionError("Invalid input must not be observed")):
            for index, binding in enumerate(invalid):
                with self.subTest(index=index):
                    self.assertIsNone(self.scope["private_python_symlink_rejection"](
                        RuntimeError("Python symlink leaves the admitted roots"), self.root, binding,
                        binding["canonical"],
                    ))

    def test_target_metadata_kinds_never_admit_or_replace_the_rejection(self):
        rows = (
            (stat.S_IFREG, "REGULAR"), (stat.S_IFDIR, "DIRECTORY"),
            (stat.S_IFLNK, "SYMLINK"), (stat.S_IFIFO, "OTHER"),
            (FileNotFoundError(), "MISSING"), (PermissionError(), "UNAVAILABLE"),
        )
        for mode, expected in rows:
            with self.subTest(expected=expected):
                context = {}
                result = SimpleNamespace(st_mode=mode) if type(mode) is int else None
                error = mode if isinstance(mode, OSError) else None
                with mock.patch.object(os, "lstat", return_value=result, side_effect=error) as metadata:
                    self.rejected(context)
                metadata.assert_called_once_with(self.binding["canonical"])
                self.assertEqual(context["targetType"], expected)
                self.assertIs(context["admitted"], False)
                self.assertEqual(context["guardCode"], "PYTHON_SYMLINK_OUTSIDE_ROOTS")

    def test_admitted_symlink_uses_the_unchanged_guard_without_private_collection(self):
        class AdmittedTarget(type(Path())):
            def is_dir(self):
                return False

        target = AdmittedTarget(self.root + "/ordinary.py")
        path = SimpleNamespace(is_symlink=lambda: True, resolve=lambda: target)
        context = {}
        with mock.patch.object(os, "lstat", side_effect=AssertionError("No rejection to diagnose")):
            self.assertIsNone(self.scope["observed_symlink_guard"](path, self.binding, self.root, context))
        self.assertEqual(context, {})


class PublicPythonSymlinkProjectionTests(unittest.TestCase):
    """The actual public serializer exposes only fixed classes from private custody."""

    @classmethod
    def setUpClass(cls):
        source = Path(__file__).with_name("ci_support_service.py")
        tree = ast.parse(source.read_text(encoding="utf-8"), filename=str(source))
        functions = {
            node.name: node for node in tree.body if isinstance(node, ast.FunctionDef)
        }
        names = (
            "json_bytes", "public_python_namespace_failure_code",
            "private_python_symlink_rejection", "public_python_namespace_projection",
        )
        selected = [copy.deepcopy(functions[name]) for name in names]
        if any(node.decorator_list for node in selected):
            raise AssertionError("Plain source functions are required")
        cls.actual_code = compile(
            ast.Module(body=selected, type_ignores=[]), str(source), "exec",
        )
        cls.roots = next(
            ast.literal_eval(node.value) for node in tree.body
            if isinstance(node, ast.Assign) and len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name) and node.targets[0].id == "PYTHON_ROOTS"
        )
        main = functions["hosted_main"]
        public = [
            node for node in ast.walk(main)
            if isinstance(node, ast.Dict)
            and {key.value for key in node.keys if isinstance(key, ast.Constant)} >= ORIGINAL_PUBLIC_KEYS
        ]
        serializations = [
            node for node in ast.walk(main)
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
            and isinstance(node.func.value, ast.Name) and node.func.value.id == "json"
            and node.func.attr == "dumps"
        ]
        if len(public) != 1 or len(serializations) != 1:
            raise AssertionError("Exactly one original public dictionary and serializer are required")
        cls.public_serialization = compile(
            ast.Expression(copy.deepcopy(serializations[0])), str(source), "eval",
        )
        legacy = copy.deepcopy(serializations[0])
        legacy.args = [copy.deepcopy(public[0])]
        cls.legacy_serialization = compile(ast.Expression(legacy), str(source), "eval")

    def setUp(self):
        self.scope = {
            "__builtins__": __builtins__, "json": json, "os": os, "stat": stat,
            "pathlib": pathlib, "re": re, "PYTHON_ROOTS": self.roots,
        }
        exec(self.actual_code, self.scope)
        self.values = {
            "args": SimpleNamespace(revision="a" * 40, run_id="123", run_attempt="1"),
            "closure": None, "exit_code": 1, "failure": {"private": "private-token-error"},
            "public_phase": "host_toolchain",
            "HOST_TOOLCHAIN_SUBSTAGE": "python_namespace_admission",
            "private_evidence_exported": True,
            "python_namespace_failure_code": "PYTHON_SYMLINK_OUTSIDE_ROOTS",
        }

    def private_record(self, root, mode):
        binding = {
            "path": root + "/private-token-link", "exists": True,
            "canonical": "/outside/private-token-target",
            "symlink": "../../../outside/private-token-target",
            "identity": {
                "device": 1, "inode": 2, "uid": 0, "gid": 0, "mode": 0o777,
                "nlink": 1, "bytes": 41, "mtimeNs": "1797090000000000000",
                "ctimeNs": "1797090000000000001",
            },
        }
        result = SimpleNamespace(st_mode=mode) if type(mode) is int else None
        error = mode if isinstance(mode, OSError) else None
        with mock.patch.object(os, "lstat", return_value=result, side_effect=error):
            record = self.scope["private_python_symlink_rejection"](
                RuntimeError("Python symlink leaves the admitted roots"),
                root, binding, binding["canonical"],
            )
        self.assertIsNotNone(record)
        return record

    def serialized(self, context, **updates):
        values = {**self.values, "python_namespace_failure_context": context, **updates}
        return eval(self.public_serialization, self.scope, values)

    def test_actual_serializer_emits_only_finite_root_and_target_classes(self):
        kinds = (
            (stat.S_IFREG, "REGULAR"), (stat.S_IFDIR, "DIRECTORY"),
            (stat.S_IFLNK, "SYMLINK"), (stat.S_IFIFO, "OTHER"),
            (FileNotFoundError(), "MISSING"), (PermissionError(), "UNAVAILABLE"),
        )
        labels = ("SYSTEM_STDLIB", "SYSTEM_DIST_PACKAGES", "LOCAL_DIST_PACKAGES")
        self.assertEqual(len(self.roots), len(labels))
        for root, root_class in zip(self.roots, labels):
            for mode, target_type in kinds:
                with self.subTest(root_class=root_class, target_type=target_type):
                    context = self.private_record(root, mode)
                    with mock.patch.object(os, "lstat", side_effect=AssertionError("No new host observation")):
                        serialized = self.serialized(context)
                    actual = json.loads(serialized)
                    details = actual.pop("pythonSymlinkRejection")
                    self.assertEqual(details, {"rootClass": root_class, "targetType": target_type})
                    self.assertLessEqual(len(json.dumps(details)), 128)
                    expected = eval(self.legacy_serialization, self.scope, self.values)
                    self.assertEqual(json.dumps(actual), expected)
                    self.assertNotIn("private-token", serialized)
                    self.assertNotIn(root, serialized)
                    self.assertNotIn("lexicalIdentity", serialized)
                    self.assertIs(actual["qualified"], False)
                    self.assertIsNone(actual["observedCases"])
                    self.assertIs(context["admitted"], False)

    def test_invalid_or_hostile_context_is_unavailable_without_user_hooks(self):
        class PrivateValue:
            def __str__(self):
                raise AssertionError("Private text must not be rendered")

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

        class PrivateKey:
            def __hash__(self):
                return hash("schema")

            def __eq__(self, _other):
                raise AssertionError("Dictionary keys must be checked before lookup")

        valid = self.private_record(self.roots[0], stat.S_IFREG)
        invalid = [None, {}, [], PrivateValue(), PrivateDict(valid), {PrivateKey(): "hidden"}]
        for key in ("schema", "guardCode", "lexicalType", "targetObservation", "root", "targetType"):
            for value in (PrivateValue(), PrivateString(str(valid[key])), "unknown-private-token"):
                changed = copy.deepcopy(valid)
                changed[key] = value
                invalid.append(changed)
        for key, value in (
            ("targetMetadataOnly", 1), ("admitted", 0),
            ("root", "/" + "x" * 4096), ("targetType", "x" * 4096),
        ):
            changed = copy.deepcopy(valid)
            changed[key] = value
            invalid.append(changed)
        with mock.patch.object(os, "lstat", side_effect=AssertionError("No public host observation")):
            for index, context in enumerate(invalid):
                with self.subTest(index=index):
                    actual = json.loads(self.serialized(context))
                    self.assertIsNone(actual.pop("pythonSymlinkRejection"))
                    self.assertEqual(json.dumps(actual), eval(self.legacy_serialization, self.scope, self.values))
            unused = copy.deepcopy(valid)
            for key in ("lexicalPath", "linkText", "canonicalAtBinding", "canonicalAtGuard", "lexicalIdentity"):
                unused[key] = PrivateValue()
            actual = json.loads(self.serialized(unused))
        self.assertEqual(actual["pythonSymlinkRejection"], {
            "rootClass": "SYSTEM_STDLIB", "targetType": "REGULAR",
        })
        self.assertNotIn("private-token", json.dumps(actual))

    def test_other_original_outcomes_keep_the_exact_serialized_bytes(self):
        class PrivateDict(dict):
            def get(self, *_args):
                raise AssertionError("Unrelated outcome must not inspect private context")

            def __iter__(self):
                raise AssertionError("Unrelated outcome must not iterate private context")

        failed = {"observedNodeCases": 7, "allStagesPassed": False, "physicallyClosed": True}
        passed = {"observedNodeCases": 89, "allStagesPassed": True, "physicallyClosed": True}
        rows = (
            {"python_namespace_failure_code": "UNCLASSIFIED"},
            {"python_namespace_failure_code": "PYTHON_ROOT_NOT_ORDINARY"},
            {"HOST_TOOLCHAIN_SUBSTAGE": "system_file_admission"},
            {"public_phase": "source_binding"},
            {"public_phase": "unknown", "closure": failed},
            {"public_phase": "completion", "HOST_TOOLCHAIN_SUBSTAGE": "complete",
             "closure": passed, "exit_code": 0, "failure": None},
        )
        for index, updates in enumerate(rows):
            with self.subTest(index=index):
                values = {**self.values, **updates}
                expected = eval(self.legacy_serialization, self.scope, values)
                actual = self.serialized(PrivateDict(), **updates)
                self.assertEqual(actual.encode("utf-8"), expected.encode("utf-8"))
                self.assertNotIn("pythonSymlinkRejection", json.loads(actual))


if __name__ == "__main__":
    unittest.main()
