"""Actual missing/corrupt original bytes must fail the build preflight."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from quality_original_assets import CANONICAL_ASSETS, REPO_ROOT

SCRIPT = REPO_ROOT / "scripts/qa/quality_original_assets.py"


class OriginalAssetPreflight(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.asset = CANONICAL_ASSETS[0]
        cls.original = subprocess.run(
            ["git", "show", "HEAD:" + cls.asset["path"]], cwd=REPO_ROOT,
            check=True, capture_output=True,
        ).stdout
        if len(cls.original) != cls.asset["bytes"]:
            raise AssertionError("The tracked reference length changed")
        if hashlib.sha256(cls.original).hexdigest() != cls.asset["sha256"]:
            raise AssertionError("The tracked canonical reference changed")

    def run_fixture(self, data):
        with tempfile.TemporaryDirectory(prefix="tadazz-original-asset-") as directory:
            root = Path(directory)
            if data is not None:
                path = root / self.asset["path"]
                path.parent.mkdir(parents=True)
                path.write_bytes(data)
            process = subprocess.run(
                [sys.executable, str(SCRIPT), "--repo", str(root)],
                check=False, capture_output=True, text=True,
            )
            return process.returncode, json.loads(process.stdout)

    def assert_scope(self, report):
        self.assertEqual(report["registeredAssets"], 1)
        self.assertFalse(report["platformAssetInventoryComplete"])
        self.assertFalse(report["visualParityAccepted"])
        self.assertFalse(report["productionAcceptance"])

    def test_original_canonical_bytes_pass_without_claiming_visual_acceptance(self):
        code, report = self.run_fixture(self.original)
        self.assertEqual(code, 0)
        self.assertEqual(report["status"], "PASS")
        self.assertEqual(report["assets"][0]["reason"], "canonical_bytes_match")
        self.assert_scope(report)

    def test_missing_original_fails(self):
        code, report = self.run_fixture(None)
        self.assertEqual(code, 1)
        self.assertEqual(report["status"], "FAIL")
        self.assertEqual(report["assets"][0]["reason"], "missing_file")
        self.assert_scope(report)

    def test_same_length_corruption_fails_hash_verification(self):
        corrupted = bytearray(self.original)
        corrupted[len(corrupted) // 2] ^= 1
        code, report = self.run_fixture(bytes(corrupted))
        self.assertEqual(code, 1)
        self.assertEqual(report["status"], "FAIL")
        self.assertEqual(report["assets"][0]["observed"]["bytes"], self.asset["bytes"])
        self.assertEqual(report["assets"][0]["reason"], "sha256_mismatch")
        self.assert_scope(report)

    def test_truncated_original_fails(self):
        code, report = self.run_fixture(self.original[:-1])
        self.assertEqual(code, 1)
        self.assertEqual(report["status"], "FAIL")
        self.assertEqual(report["assets"][0]["reason"], "unexpected_byte_length")
        self.assert_scope(report)


if __name__ == "__main__":
    unittest.main()
