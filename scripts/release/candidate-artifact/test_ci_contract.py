#!/usr/bin/env python3
"""Small synthetic filesystem checks only; never build, browse, seal or upload."""
import copy
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import stat
import tempfile
import unittest
from unittest import mock

import ci_contract as contract

SEALER = Path(os.environ.get(
    "TADAZZ_ORIGINAL_SEALER",
    str(contract.TOOLKIT / "scripts/qa/seal_artifact.py"),
))
if hashlib.sha256(SEALER.read_bytes()).hexdigest() != contract.SEALER_SHA256:
    raise RuntimeError("Synthetic check requires the unchanged original sealer source")
spec = importlib.util.spec_from_file_location("original_sealer_selection_only", SEALER)
original_sealer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original_sealer)


class RuntimeCustodyTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tadazz-custody-synthetic-")
        self.root = Path(self.temporary.name).resolve()
        self.out = self.root / "output"
        self.out.mkdir()
        self.temp = self.root / "temp"
        self.temp.mkdir()
        self.source = "a" * 40
        self.paths = [
            "overlay/web/index.html", "overlay/web/assets/app.js",
            "overlay/web/tadazz-application-runtime/renderer.mjs",
            "overlay/web/tadazz-application-runtime/renderer.css",
            "overlay/mcp/full-show.html", "overlay/mcp/full-show-artifact.json",
            "overlay/mcp/full-show-entry-inputs.json",
            "overlay/socket/index.cjs", "overlay/socket/artifact.json",
            "native-metadata/application-preview-build.json",
            "native-metadata/artifact.json", "native-metadata/registry.json",
            "native-metadata/verification.json",
        ]
        for path in self.paths:
            self.write(path, b"synthetic output\n")
        self.native = [
            {"name":name, "bytes":self.file("overlay/web/tadazz-application-runtime/" + name).stat().st_size,
             "sha256":self.sha("overlay/web/tadazz-application-runtime/" + name)}
            for name in ("renderer.mjs", "renderer.css")
        ]
        self.json("native-metadata/application-preview-build.json", {"files":self.native})
        self.json("native-metadata/artifact.json", {"files":self.native})
        self.json("native-metadata/registry.json", {"id":"synthetic-registry"})
        self.json("native-metadata/verification.json", {
            "files":self.native, "verifiedManifest":True, "generatedSourceChanged":False,
            "liveAuthorityInputs":[], "productionChanged":False,
            "manifestSha256":self.sha("native-metadata/application-preview-build.json"),
            "artifactSha256":self.sha("native-metadata/artifact.json"),
            "registrySha256":self.sha("native-metadata/registry.json"),
        })
        self.json("overlay/mcp/full-show-artifact.json", {
            "resourceUri":"ui://tadazz/full-show/v3.html",
            "sha256":self.sha("overlay/mcp/full-show.html"),
            "bytes":self.file("overlay/mcp/full-show.html").stat().st_size,
        })
        self.json("overlay/mcp/full-show-entry-inputs.json", {"files":[], "synthetic":True})
        self.json("overlay/socket/artifact.json", {
            "sha256":self.sha("overlay/socket/index.cjs"),
            "bytes":self.file("overlay/socket/index.cjs").stat().st_size,
            "fullShowManifestSha256":self.sha("overlay/mcp/full-show-artifact.json"),
        })
        # The expected file set is explicit, not discovered by the function under test.
        self.inventory = {}
        for directory in contract.RUNTIME_DIRECTORIES:
            self.inventory[directory] = [
                {"path":str(Path(path).relative_to(directory)),
                 "bytes":self.file(path).stat().st_size,
                 "mode":stat.S_IMODE(self.file(path).stat().st_mode),
                 "sha256":self.sha(path)}
                for path in sorted(self.paths) if path.startswith(directory + "/")
            ]
        web = self.inventory["overlay/web"]
        self.json("web-inventory.json", [
            {key:row[key] for key in ("path", "bytes", "sha256")} for row in web
        ])
        self.json("runtime-inventory.json", {
            "schemaVersion":1, "sourceHead":self.source, "directories":self.inventory,
        })
        artifact = {
            "webRoot":str(self.out / "overlay/web"), "webFiles":len(web),
            "webBytes":sum(row["bytes"] for row in web),
            "webInventorySha256":self.sha("web-inventory.json"),
            "nativeFiles":self.native,
            "runtimeInventorySha256":self.sha("runtime-inventory.json"),
        }
        for key, path in {
            "webIndexSha256":"overlay/web/index.html",
            "nativeManifestSha256":"native-metadata/application-preview-build.json",
            "nativeArtifactSha256":"native-metadata/artifact.json",
            "mcpHtmlSha256":"overlay/mcp/full-show.html",
            "mcpManifestSha256":"overlay/mcp/full-show-artifact.json",
            "hostIndexSha256":"overlay/socket/index.cjs",
            "hostArtifactSha256":"overlay/socket/artifact.json",
        }.items():
            artifact[key] = self.sha(path)
        self.receipt = {"sourceHead":self.source, "status":"PASS_BUILD_ONLY", "artifact":artifact}
        self.closure = {"sourceHead":self.source, "status":"PASS_BUILD_ONLY"}
        self.repin_receipt()

    def tearDown(self):
        self.temporary.cleanup()

    def file(self, path):
        return self.out / path

    def write(self, path, data):
        file = self.file(path)
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
        file.chmod(0o640)

    def json(self, path, data):
        self.write(path, (json.dumps(data, sort_keys=True, indent=2) + "\n").encode())

    def sha(self, path):
        return hashlib.sha256(self.file(path).read_bytes()).hexdigest()

    def repin_receipt(self):
        self.json("receipt.json", self.receipt)
        self.closure["runnerReceiptSha256"] = self.sha("receipt.json")
        self.json("slot-release.json", self.closure)

    def verify(self):
        return contract.verify_producer_binding(self.out, self.receipt, self.closure)

    def select(self):
        return original_sealer.select_files(
            "\n".join(str(self.out / name) for name in contract.RUNTIME_DIRECTORIES),
            self.root, self.temp,
        )

    def test_valid_complete_producer_and_original_selection(self):
        observed = self.verify()
        self.assertEqual(observed, self.inventory)
        selected = self.select()
        self.assertEqual(set(selected), {self.file(path) for path in self.paths})
        contract.require_complete_runtime_selection(self.out, selected, observed)

    def test_original_web_path_order_is_preserved(self):
        path = "overlay/web/assets-extra.js"
        self.paths.append(path)
        self.write(path, b"synthetic adjacent prefix asset\n")
        web = self.inventory["overlay/web"]
        web.append({"path":"assets-extra.js", "bytes":self.file(path).stat().st_size,
                    "mode":stat.S_IMODE(self.file(path).stat().st_mode),
                    "sha256":self.sha(path)})
        web.sort(key=lambda row: row["path"])
        # Original producer sorts Path components; this expected order is explicit.
        producer_paths = [
            "assets/app.js", "assets-extra.js", "index.html",
            "tadazz-application-runtime/renderer.css",
            "tadazz-application-runtime/renderer.mjs",
        ]
        self.assertNotEqual([row["path"] for row in web], producer_paths)
        by_path = {row["path"]:row for row in web}
        self.json("web-inventory.json", [
            {key:by_path[path][key] for key in ("path", "bytes", "sha256")}
            for path in producer_paths
        ])
        self.json("runtime-inventory.json", {
            "schemaVersion":1, "sourceHead":self.source, "directories":self.inventory,
        })
        artifact = self.receipt["artifact"]
        artifact.update({
            "webFiles":len(web), "webBytes":sum(row["bytes"] for row in web),
            "webInventorySha256":self.sha("web-inventory.json"),
            "runtimeInventorySha256":self.sha("runtime-inventory.json"),
        })
        original_digest = self.sha("web-inventory.json")
        self.repin_receipt()
        observed = self.verify()
        self.assertEqual(observed, self.inventory)
        self.assertEqual(self.sha("web-inventory.json"), original_digest)
        contract.require_complete_runtime_selection(self.out, self.select(), observed)

    def test_upload_input_byte_boundary(self):
        output = self.root / "upload"
        output.mkdir()
        encrypted = output / "evidence.cms"
        encrypted.write_bytes(b"synthetic")
        receipt = output / "receipt.json"
        receipt.write_bytes(b"{}")
        maximum = 2 * 1024 ** 3
        real_lstat = Path.lstat
        for total in (maximum - 1, maximum, maximum + 1):
            with self.subTest(total=total):
                def measured_lstat(path):
                    info = real_lstat(path)
                    if path == encrypted:
                        values = list(info)
                        values[6] = total - receipt.stat().st_size
                        return os.stat_result(values)
                    return info
                # Real tiny files and custody checks; only logical size is mocked.
                with mock.patch.object(Path, "lstat", measured_lstat):
                    if total <= maximum:
                        self.assertEqual(contract.upload_input_size(output, maximum), total)
                    else:
                        with self.assertRaisesRegex(RuntimeError, "upload input byte ceiling"):
                            contract.upload_input_size(output, maximum)

    def test_original_hidden_omission_is_rejected(self):
        path = "overlay/web/.hidden-asset"
        self.write(path, b"synthetic hidden bytes")
        selected = self.select()
        self.assertNotIn(self.file(path), selected)  # Actual unchanged sealer behavior.
        expected = copy.deepcopy(self.inventory)
        expected["overlay/web"].append({"path":".hidden-asset"})
        with self.assertRaisesRegex(RuntimeError, "selection omits"):
            contract.require_complete_runtime_selection(self.out, selected, expected)
        with self.assertRaisesRegex(RuntimeError, "hidden descendant"):
            self.verify()

    def test_hidden_directory_is_rejected(self):
        self.write("overlay/mcp/.hidden/asset", b"synthetic")
        with self.assertRaisesRegex(RuntimeError, "hidden descendant"):
            self.verify()

    def test_empty_hidden_directory_is_rejected(self):
        self.file("overlay/socket/.empty").mkdir()
        with self.assertRaisesRegex(RuntimeError, "hidden descendant"):
            self.verify()

    def test_omitted_visible_selection_is_rejected(self):
        selected = self.select()
        selected.remove(self.file("overlay/mcp/full-show-entry-inputs.json"))
        with self.assertRaisesRegex(RuntimeError, "selection omits"):
            contract.require_complete_runtime_selection(self.out, selected, self.inventory)

    def test_added_or_removed_runtime_file_is_rejected(self):
        added = self.file("overlay/web/assets/late.js")
        added.write_bytes(b"late")
        with self.assertRaisesRegex(RuntimeError, "file set changed"):
            self.verify()
        added.unlink()
        self.file("overlay/web/assets/app.js").unlink()
        with self.assertRaisesRegex(RuntimeError, "file set changed"):
            self.verify()

    def test_changed_outputs_in_each_runtime_are_rejected(self):
        for path in (
            "overlay/web/assets/app.js", "overlay/mcp/full-show-entry-inputs.json",
            "overlay/socket/index.cjs", "native-metadata/registry.json",
            "native-metadata/verification.json",
        ):
            with self.subTest(path=path):
                file = self.file(path)
                before = file.read_bytes()
                file.write_bytes(b"x" * len(before))
                with self.assertRaisesRegex(RuntimeError, "bytes, modes or file set changed"):
                    self.verify()
                file.write_bytes(before)

    def test_changed_mode_is_rejected(self):
        self.file("overlay/socket/index.cjs").chmod(0o600)
        with self.assertRaisesRegex(RuntimeError, "bytes, modes or file set changed"):
            self.verify()

    def test_symlink_is_rejected(self):
        target = self.file("overlay/web/assets/app.js")
        target.unlink()
        target.symlink_to(self.file("overlay/web/index.html"))
        with self.assertRaisesRegex(RuntimeError, "symlink or non-regular"):
            self.verify()

    def test_stale_closure_receipt_hash_is_rejected(self):
        self.closure["runnerReceiptSha256"] = "0" * 64
        with self.assertRaisesRegex(RuntimeError, "receipt does not match"):
            self.verify()

    def test_receipt_mutation_after_closure_is_rejected(self):
        self.receipt["added"] = "synthetic late receipt mutation"
        self.json("receipt.json", self.receipt)
        with self.assertRaisesRegex(RuntimeError, "receipt does not match"):
            self.verify()

    def test_changed_producer_inventory_is_rejected(self):
        self.file("runtime-inventory.json").write_text("{}\n")
        with self.assertRaisesRegex(RuntimeError, "inventory digest"):
            self.verify()

    def test_consistent_but_incomplete_producer_inventory_is_rejected(self):
        produced = {"schemaVersion":1, "sourceHead":self.source,
                    "directories":copy.deepcopy(self.inventory)}
        produced["directories"]["overlay/mcp"].pop()
        self.json("runtime-inventory.json", produced)
        self.receipt["artifact"]["runtimeInventorySha256"] = self.sha("runtime-inventory.json")
        self.repin_receipt()
        with self.assertRaisesRegex(RuntimeError, "file set changed"):
            self.verify()

    def test_old_receipt_without_producer_inventory_is_rejected(self):
        del self.receipt["artifact"]["runtimeInventorySha256"]
        self.repin_receipt()
        with self.assertRaisesRegex(RuntimeError, "inventory digest"):
            self.verify()

    def test_recorded_scalar_hashes_are_enforced(self):
        for key in (
            "webInventorySha256", "webIndexSha256", "nativeManifestSha256",
            "nativeArtifactSha256", "mcpHtmlSha256", "mcpManifestSha256",
            "hostIndexSha256", "hostArtifactSha256",
        ):
            with self.subTest(key=key):
                before = self.receipt["artifact"][key]
                self.receipt["artifact"][key] = "0" * 64
                self.repin_receipt()
                with self.assertRaises(RuntimeError):
                    self.verify()
                self.receipt["artifact"][key] = before
                self.repin_receipt()

    def test_changed_web_inventory_is_rejected(self):
        self.json("web-inventory.json", [])
        with self.assertRaisesRegex(RuntimeError, "web inventory"):
            self.verify()

    def test_recorded_web_totals_are_enforced(self):
        for key in ("webFiles", "webBytes"):
            with self.subTest(key=key):
                before = self.receipt["artifact"][key]
                self.receipt["artifact"][key] += 1
                self.repin_receipt()
                with self.assertRaisesRegex(RuntimeError, "path/count/byte"):
                    self.verify()
                self.receipt["artifact"][key] = before
                self.repin_receipt()


if __name__ == "__main__":
    unittest.main()
