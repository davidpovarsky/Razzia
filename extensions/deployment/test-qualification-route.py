"""Pure route/base contracts; no Docker, SSH, browser, native or load execution."""
import ast
import copy
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import sys
import unittest

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
STAGE_PATH = ROOT / "extensions/deployment/stage-mcp-site.py"
QUALIFIER_PATH = ROOT / "docs/extensions/plans/original-themes-20261122/worker-base-inventory-fe25457aa5c7-381ec4f3/final-package-worker-qualify.py"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


STAGE = load("route_stage", STAGE_PATH)
QUALIFIER = load("route_worker_qualifier", QUALIFIER_PATH)
CONTAINER = "tadazz-qa-source-20261208-unit"
EVIDENCE = "/home/ubuntu/" + CONTAINER + "/evidence"
FILES = {"extensions/src/mcp-app/package.json": "a" * 64,
         "extensions/src/mcp-app/pnpm-lock.yaml": "b" * 64}
IDENTITY = {"format": "tadazz-sdk-cache-v1", "environmentKind": "fresh-frozen-lock",
            "qaContainer": CONTAINER, "evidenceRoot": EVIDENCE, "qaImage": "sha256:" + "c" * 64,
            "manifestSha256": "d" * 64, "treeSha256": "e" * 64,
            "cachePath": "/home/ubuntu/tadazz-qa-sdk-unit/cache",
            "inputHashes": FILES, "sdkVersions": {"server": "2.4.0", "client": "2.4.0", "core": "2.4.0"},
            "nodeVersion": "v24.11.1"}


class RouteTests(unittest.TestCase):
    def options(self, container=CONTAINER, root=EVIDENCE):
        return SimpleNamespace(qa_container=container, qa_evidence_root=root)

    def test_both_consumers_use_identical_canonical_route_logic(self):
        functions = []
        for path in (STAGE_PATH, QUALIFIER_PATH):
            tree = ast.parse(path.read_text())
            functions.append(next(node for node in tree.body if isinstance(node, ast.FunctionDef)
                                  and node.name == "qualified_evidence_root"))
        self.assertEqual(ast.dump(functions[0]), ast.dump(functions[1]))

    def test_all_receipts_bind_same_fresh_route_and_source_locks(self):
        for module in (STAGE, QUALIFIER):
            with self.subTest(module=module.__name__):
                root, identity = module.qualified_evidence_root(
                    self.options(), [copy.deepcopy(IDENTITY) for _ in range(7)], FILES)
                self.assertEqual(root, Path(EVIDENCE))
                self.assertEqual(identity, IDENTITY)

    def test_historical_defaults_and_explicit_cache_on_historical_root_remain_distinct(self):
        for module in (STAGE, QUALIFIER):
            options = self.options(None, None)
            root, identity = module.qualified_evidence_root(options, [None] * 7, FILES)
            self.assertEqual(root, module.EVIDENCE_ROOT)
            self.assertIsNone(identity)
            historical = {**IDENTITY, "qaContainer": "tadazz-phase2-20261116",
                          "evidenceRoot": str(module.EVIDENCE_ROOT)}
            self.assertEqual(module.qualified_evidence_root(options, [historical] * 7, FILES),
                             (module.EVIDENCE_ROOT, historical))

    def test_partial_production_unrelated_traversal_or_unproven_routes_fail(self):
        options = [
            self.options(None, EVIDENCE), self.options(CONTAINER, None),
            self.options("tadazz", "/home/ubuntu/tadazz/evidence"),
            self.options(CONTAINER, "/var/lib/tadazz/config"),
            self.options(CONTAINER, EVIDENCE + "/../elsewhere"),
            self.options("tadazz-qa-source-UPPER", "/home/ubuntu/tadazz-qa-source-UPPER/evidence"),
        ]
        for module in (STAGE, QUALIFIER):
            for args in options:
                with self.subTest(module=module.__name__, args=args), self.assertRaises((STAGE.GateError, AssertionError)):
                    module.qualified_evidence_root(args, [IDENTITY] * 7, FILES)
            with self.assertRaises((STAGE.GateError, AssertionError)):
                module.qualified_evidence_root(self.options(), [None] * 7, FILES)
            with self.assertRaises((STAGE.GateError, AssertionError)):
                module.qualified_evidence_root(self.options(None, None), [IDENTITY] * 7, FILES)

    def test_mixed_receipts_or_changed_identity_cannot_reuse_fresh_source(self):
        for module in (STAGE, QUALIFIER):
            for key, value in (("qaImage", "sha256:" + "f" * 64), ("treeSha256", "f" * 64),
                               ("evidenceRoot", EVIDENCE + "-other"), ("manifestSha256", "f" * 64)):
                with self.subTest(module=module.__name__, key=key), self.assertRaises((STAGE.GateError, AssertionError)):
                    module.qualified_evidence_root(self.options(), [IDENTITY, {**IDENTITY, key: value}], FILES)
            with self.assertRaises((STAGE.GateError, AssertionError)):
                module.qualified_evidence_root(self.options(), [IDENTITY, None], FILES)

    def test_source_lock_cache_path_or_toolchain_substitution_fails(self):
        cases = [
            {**IDENTITY, "inputHashes": {**FILES, "extensions/src/mcp-app/pnpm-lock.yaml": "f" * 64}},
            {**IDENTITY, "inputHashes": {"extensions/src/mcp-app/package.json": "a" * 64}},
            {**IDENTITY, "cachePath": "/var/lib/tadazz/config"},
            {**IDENTITY, "qaImage": "latest"},
            {**IDENTITY, "nodeVersion": "latest"},
            {**IDENTITY, "sdkVersions": {"server": "2.3.0", "client": "2.4.0", "core": "2.4.0"}},
        ]
        for module in (STAGE, QUALIFIER):
            for identity in cases:
                with self.subTest(module=module.__name__, identity=identity), self.assertRaises((STAGE.GateError, AssertionError)):
                    module.qualified_evidence_root(self.options(), [identity] * 7, FILES)


class WorkerBaseTests(unittest.TestCase):
    def build(self):
        return {"runnerImage": IDENTITY["qaImage"], "sdkCacheHashesVerifiedBeforeAfter": True}

    def test_worker_base_is_the_explicit_qualified_compiler_image(self):
        args = SimpleNamespace(base_image=IDENTITY["qaImage"])
        self.assertEqual(QUALIFIER.qualified_worker_base(args, IDENTITY, self.build()), IDENTITY["qaImage"])

    def test_missing_mutable_application_or_different_worker_base_is_rejected(self):
        for image in (None, "latest", "sha256:" + "f" * 64):
            with self.subTest(image=image), self.assertRaises(AssertionError):
                QUALIFIER.qualified_worker_base(SimpleNamespace(base_image=image), IDENTITY, self.build())
        for build in ({"runnerImage": "sha256:" + "f" * 64, "sdkCacheHashesVerifiedBeforeAfter": True},
                      {"runnerImage": IDENTITY["qaImage"], "sdkCacheHashesVerifiedBeforeAfter": False}):
            with self.subTest(build=build), self.assertRaises(AssertionError):
                QUALIFIER.qualified_worker_base(SimpleNamespace(base_image=IDENTITY["qaImage"]), IDENTITY, build)

    def test_legacy_worker_base_remains_the_original_exact_pin(self):
        self.assertEqual(QUALIFIER.qualified_worker_base(SimpleNamespace(base_image=None), None, {}),
                         QUALIFIER.BASE_IMAGE)
        with self.assertRaises(AssertionError):
            QUALIFIER.qualified_worker_base(SimpleNamespace(base_image=IDENTITY["qaImage"]), None, {})

    def test_actual_image_platform_and_identity_are_verified(self):
        good = {"Id": IDENTITY["qaImage"], "Os": "linux", "Architecture": "arm64"}
        QUALIFIER.verify_worker_base_platform(good, IDENTITY["qaImage"])
        for key, value in (("Id", "sha256:" + "f" * 64), ("Os", "windows"), ("Architecture", "amd64")):
            with self.subTest(key=key), self.assertRaises(AssertionError):
                QUALIFIER.verify_worker_base_platform({**good, key: value}, IDENTITY["qaImage"])

    def test_running_node_version_and_abi_are_preserved_as_actual_evidence(self):
        good = {"platform": "linux", "architecture": "arm64", "nodeVersion": IDENTITY["nodeVersion"], "nodeAbi": "137"}
        self.assertEqual(QUALIFIER.verify_compiler_toolchain(good, IDENTITY), good)
        for key, value in (("platform", "windows"), ("architecture", "x64"),
                           ("nodeVersion", "v22.0.0"), ("nodeAbi", ""), ("nodeVersion", "unknown")):
            with self.subTest(key=key), self.assertRaises(AssertionError):
                QUALIFIER.verify_compiler_toolchain({**good, key: value}, IDENTITY)


if __name__ == "__main__":
    unittest.main()
