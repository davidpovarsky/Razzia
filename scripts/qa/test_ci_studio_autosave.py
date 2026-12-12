"""Source-contract controls using the complete real autosave browser spec."""

import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import ci_studio_autosave as autosave


class StudioAutosaveSpecContractTests(unittest.TestCase):
    def setUp(self):
        self.real_spec = autosave.SPEC.read_bytes()
        self.relative_spec = autosave.SPEC.relative_to(autosave.REPOSITORY)
        self.temporary = tempfile.TemporaryDirectory(prefix="tadazz-autosave-contract-")
        self.addCleanup(self.temporary.cleanup)
        self.repository = Path(self.temporary.name).resolve()
        self.spec = self.repository / self.relative_spec
        self.spec.parent.mkdir(parents=True)
        self.spec.write_bytes(self.real_spec)

    def contract(self):
        with (
            patch.object(autosave, "REPOSITORY", self.repository),
            patch.object(autosave, "SPEC", self.spec),
        ):
            return autosave.spec_contract()

    def test_real_committed_spec_does_not_count_regexp_test_as_registration(self):
        self.assertRegex(self.real_spec.decode(), r"\.test\s*\(")
        result = self.contract()

        self.assertEqual(result["title"], autosave.CASE)
        self.assertEqual(result["file"], str(self.spec))
        self.assertEqual(result["repositoryPath"], str(self.relative_spec))
        self.assertEqual(result["assertion"], 'expect(first.note).toBe("A")')
        self.assertEqual(
            result["specSha256"], hashlib.sha256(self.real_spec).hexdigest()
        )

    def test_second_actual_registration_is_rejected(self):
        self.spec.write_bytes(
            self.real_spec
            + b'\ntest("Unexpected additional autosave registration", async () => {});\n'
        )

        with self.assertRaisesRegex(
            ValueError, "^Dedicated original case identity changed$"
        ):
            self.contract()


if __name__ == "__main__":
    unittest.main()
