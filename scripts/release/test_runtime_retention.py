import copy
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from runtime_retention import RetentionError, pinned_json, retained_registry, validate_transition, verify_runtime_tree


def sha(data):
    return hashlib.sha256(data).hexdigest()


def entry(name, data):
    return {"name": name, "sha256": sha(data), "bytes": len(data)}


class RuntimeRetentionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "runtime"
        self.prior = [entry("renderer.mjs", b"older js"), entry("renderer.css", b"old css")]
        self.previous = [entry("renderer.mjs", b"previous js"), self.prior[1]]
        self.current = [entry("renderer.mjs", b"new js"), entry("renderer.css", b"new css")]
        self.contents = {sha(value): value for value in (b"older js", b"old css", b"previous js", b"new js", b"new css")}
        registry = {"version": 1, "files": self.prior}
        raw = json.dumps(registry, indent=2) + "\n"
        identity = json.dumps("a" * 64) + "|" + json.dumps("sha256:" + "b" * 64) + "|" + "c" * 40 + "|" + json.dumps("2026-12-10T00:00:00Z")
        self.baseline = {
            "identityBefore": identity, "identityAfter": identity,
            "inventorySha256": "d" * 64, "retainedRegistry": registry,
            "retainedRegistryBytes": raw, "retainedRegistrySha256": sha(raw.encode()),
            "currentRuntime": self.previous,
        }
        self.manifest = {
            "revision": "e" * 40, "baseRevision": "c" * 40,
            "baseContainer": "a" * 64, "baseImage": "sha256:" + "b" * 64,
            "baseWebInventorySha256": "d" * 64,
            "retainOldAssets": True, "removePaths": [],
            "nativeRendererByteParityWithBase": False, "nativeCssByteParityWithBase": False,
            "criticalHashes": {"rendererMjs": self.current[0]["sha256"], "rendererCss": self.current[1]["sha256"]},
            "changed": [{"path": "tadazz-application-runtime/" + item["name"], "sha256": item["sha256"], "bytes": item["bytes"]} for item in self.current],
            "retainedRuntime": {
                "version": 1, "priorRegistryPresent": True,
                "priorRegistrySha256": self.baseline["retainedRegistrySha256"],
                "priorFiles": self.prior, "previousCurrentFiles": self.previous,
                "currentRendererUnchanged": False, "currentCssUnchanged": False,
                "files": self.prior + [self.previous[0]],
            },
        }
        self.materialize()

    def put(self, relative, data):
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        for directory in [self.root, *path.parents]:
            if directory == self.root or self.root in directory.parents:
                directory.chmod(0o755)
        path.write_bytes(data)
        path.chmod(0o644)

    def materialize(self):
        expected = self.manifest["retainedRuntime"]
        raw = (json.dumps({"version": 1, "files": expected["files"]}, indent=2) + "\n").encode()
        expected["registrySha256"] = sha(raw)
        self.put("retained/manifest.json", raw)
        for item in self.current:
            self.put(item["name"], self.contents[item["sha256"]])
        for item in expected["files"]:
            self.put("retained/" + item["sha256"] + "/" + item["name"], self.contents[item["sha256"]])

    def test_changed_renderer_and_css_preserve_old_contract(self):
        result = verify_runtime_tree(self.manifest, self.baseline, self.root)
        self.assertEqual((result["currentFiles"], result["retainedFiles"]), (2, 3))
        self.assertEqual(len(result["publicRuntimeExpectations"]), 5)
        self.assertFalse(result["releaseReady"])
        self.assertFalse(result["productionWrites"])

    def test_unchanged_current_files_do_not_require_new_registry_entries(self):
        self.current = self.previous
        self.manifest["changed"] = []
        self.manifest["criticalHashes"] = {"rendererMjs": self.previous[0]["sha256"], "rendererCss": self.previous[1]["sha256"]}
        self.manifest["nativeRendererByteParityWithBase"] = True
        self.manifest["nativeCssByteParityWithBase"] = True
        self.manifest["retainedRuntime"].update({"currentRendererUnchanged": True, "currentCssUnchanged": True, "files": self.prior})
        self.materialize()
        self.assertTrue(verify_runtime_tree(self.manifest, self.baseline, self.root)["artifactVerified"])

    def test_lost_previous_renderer_is_rejected(self):
        self.manifest["retainedRuntime"]["files"] = self.prior
        with self.assertRaisesRegex(RetentionError, "preserve exactly"):
            validate_transition(self.manifest, self.baseline)

    def test_rebinding_previous_current_is_rejected(self):
        self.manifest["retainedRuntime"]["previousCurrentFiles"] = copy.deepcopy(self.previous)
        self.manifest["retainedRuntime"]["previousCurrentFiles"][0]["sha256"] = "f" * 64
        with self.assertRaisesRegex(RetentionError, "binding differs"):
            validate_transition(self.manifest, self.baseline)

    def test_changed_physical_bytes_are_rejected(self):
        self.put("renderer.mjs", b"wrong bytes")
        with self.assertRaises(RetentionError):
            verify_runtime_tree(self.manifest, self.baseline, self.root)

    def test_runtime_mode_contract_is_preserved(self):
        (self.root / "renderer.mjs").chmod(0o600)
        with self.assertRaisesRegex(RetentionError, "mode/type"):
            verify_runtime_tree(self.manifest, self.baseline, self.root)

    def test_false_unchanged_claim_is_rejected(self):
        self.manifest["nativeRendererByteParityWithBase"] = True
        with self.assertRaisesRegex(RetentionError, "parity"):
            validate_transition(self.manifest, self.baseline)

    def test_missing_changed_renderer_is_rejected(self):
        self.manifest["changed"] = self.manifest["changed"][1:]
        with self.assertRaisesRegex(RetentionError, "missing from overlay"):
            validate_transition(self.manifest, self.baseline)

    def test_changed_production_identity_is_rejected(self):
        self.baseline["identityAfter"] += "changed"
        with self.assertRaisesRegex(RetentionError, "during observation"):
            validate_transition(self.manifest, self.baseline)

    def test_input_digest_is_required(self):
        path = Path(self.temp.name) / "manifest.json"
        data = json.dumps(self.manifest).encode()
        path.write_bytes(data)
        self.assertEqual(pinned_json(path, sha(data))["revision"], self.manifest["revision"])
        with self.assertRaisesRegex(RetentionError, "Pinned input changed"):
            pinned_json(path, "f" * 64)

    def test_registry_root_matches_backend_literal_and_strict_schema(self):
        for invalid in ({"version": True, "files": self.prior}, {"version": 1, "files": self.prior, "extra": True}):
            with self.subTest(registry=invalid), self.assertRaises(RetentionError):
                retained_registry(invalid, "Test")

    def test_registry_entry_limit_matches_backend(self):
        values = [{"name": "renderer.mjs", "sha256": sha(str(i).encode()), "bytes": 1} for i in range(65)]
        self.assertEqual(len(retained_registry({"version": 1, "files": values[:64]}, "Test")), 64)
        with self.assertRaisesRegex(RetentionError, "entry limit"):
            retained_registry({"version": 1, "files": values}, "Test")
        self.assertEqual(retained_registry({"version": 1, "files": []}, "Test"), {})

    def test_retained_size_limit_matches_backend_without_capping_current_files(self):
        value = {"name": "renderer.mjs", "sha256": "f" * 64, "bytes": 10_000_000}
        self.assertEqual(len(retained_registry({"version": 1, "files": [value]}, "Test")), 1)
        value["bytes"] += 1
        with self.assertRaisesRegex(RetentionError, "size limit"):
            retained_registry({"version": 1, "files": [value]}, "Test")
        self.manifest["changed"][0]["bytes"] = 10_000_001
        self.assertEqual(validate_transition(self.manifest, self.baseline)[0]["bytes"], 10_000_001)

    def test_physical_registry_boolean_version_is_rejected(self):
        raw = json.dumps({"version": True, "files": self.manifest["retainedRuntime"]["files"]}).encode()
        self.manifest["retainedRuntime"]["registrySha256"] = sha(raw)
        self.put("retained/manifest.json", raw)
        with self.assertRaisesRegex(RetentionError, "registry version"):
            verify_runtime_tree(self.manifest, self.baseline, self.root)


if __name__ == "__main__":
    unittest.main()
