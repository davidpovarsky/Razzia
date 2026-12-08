"""Regression controls for live evidence deletion during Playwright trace packing."""
import errno
import os
from pathlib import Path
import stat
import tempfile
import unittest
from unittest import mock

from scripts.qa.live_evidence import LiveEvidenceUnstable, observe_live_tree_size


class LiveEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tql-live-evidence-")
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name).resolve()
        self.root = self.base / "evidence"
        self.root.mkdir(mode=0o700)
        (self.root / "trace.zip").write_bytes(b"1234567")
        (self.root / "page.jpeg").write_bytes(b"12345678901")

    def strict_scan(self, root, remove_first=False):
        """The same list/stat boundary that the original native scanner uses."""
        fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            names = sorted(os.listdir(fd))
            if remove_first:
                os.unlink("page.jpeg", dir_fd=fd)
            total = 0
            for name in names:
                value = os.stat(name, dir_fd=fd, follow_symlinks=False)
                if not stat.S_ISREG(value.st_mode):
                    raise RuntimeError("Strict scanner refuses links and special files")
                total += value.st_size
            return total
        finally:
            os.close(fd)

    def test_stable_complete_sample_counts_actual_files(self):
        result = observe_live_tree_size(self.root, self.strict_scan)
        self.assertEqual(result["bytes"], 18)
        self.assertEqual(result["attempts"], 1)
        self.assertEqual(result["disappearedDescendants"], [])
        self.assertTrue(result["complete"])

    def test_actual_child_removal_is_rescanned_without_zero_substitution(self):
        calls = []
        def scan(root):
            calls.append(True)
            return self.strict_scan(root, remove_first=len(calls) == 1)
        result = observe_live_tree_size(self.root, scan)
        self.assertEqual(result["bytes"], 7)
        self.assertEqual(result["attempts"], 2)
        self.assertEqual(result["disappearedDescendants"], [
            {"attempt": 1, "child": "page.jpeg", "errno": errno.ENOENT}
        ])
        self.assertEqual(len(calls), 2)

    def test_original_strict_list_stat_race_remains_a_real_counterexample(self):
        with self.assertRaises(FileNotFoundError) as caught:
            self.strict_scan(self.root, remove_first=True)
        self.assertEqual(caught.exception.filename, "page.jpeg")
        self.assertEqual(caught.exception.errno, errno.ENOENT)

    def test_repeated_child_churn_exhausts_exactly_three_attempts(self):
        calls = []
        def scan(_root):
            calls.append(True)
            raise FileNotFoundError(errno.ENOENT, "temporary child removed", "page.jpeg")
        with self.assertRaisesRegex(LiveEvidenceUnstable, "three complete-scan"):
            observe_live_tree_size(self.root, scan)
        self.assertEqual(len(calls), 3)

    def test_lost_root_is_not_treated_as_a_disappearing_child(self):
        calls = []
        def scan(root):
            calls.append(True)
            root.rename(self.base / "old-evidence")
            raise FileNotFoundError(errno.ENOENT, "temporary child removed", "page.jpeg")
        with self.assertRaises(FileNotFoundError):
            observe_live_tree_size(self.root, scan)
        self.assertEqual(len(calls), 1)

    def test_replaced_root_cannot_qualify_even_after_child_removal(self):
        calls = []
        def scan(root):
            calls.append(True)
            root.rename(self.base / "old-evidence")
            root.mkdir(mode=0o700)
            raise FileNotFoundError(errno.ENOENT, "temporary child removed", "page.jpeg")
        with self.assertRaisesRegex(LiveEvidenceUnstable, "root changed"):
            observe_live_tree_size(self.root, scan)
        self.assertEqual(len(calls), 1)

    def test_root_alias_is_rejected_before_any_scan(self):
        alias = self.base / "alias"
        alias.symlink_to(self.root, target_is_directory=True)
        scan = mock.Mock(return_value=18)
        with self.assertRaises(LiveEvidenceUnstable):
            observe_live_tree_size(alias, scan)
        scan.assert_not_called()

    def test_child_alias_is_not_followed_or_retried(self):
        (self.root / "outside").symlink_to(self.base / "not-present")
        calls = []
        def scan(root):
            calls.append(True)
            return self.strict_scan(root)
        with self.assertRaisesRegex(RuntimeError, "refuses links"):
            observe_live_tree_size(self.root, scan)
        self.assertEqual(len(calls), 1)

    def test_permission_error_is_propagated_without_retry(self):
        scan = mock.Mock(side_effect=PermissionError(errno.EACCES, "denied", "page.jpeg"))
        with self.assertRaises(PermissionError):
            observe_live_tree_size(self.root, scan)
        self.assertEqual(scan.call_count, 1)

    def test_ambiguous_or_external_missing_names_are_not_retried(self):
        for name in ["", ".", "..", "../page.jpeg", str(self.root), "x" * 256]:
            with self.subTest(name=name):
                scan = mock.Mock(side_effect=FileNotFoundError(errno.ENOENT, "missing", name))
                with self.assertRaises(FileNotFoundError):
                    observe_live_tree_size(self.root, scan)
                self.assertEqual(scan.call_count, 1)

    def test_invalid_size_cannot_be_admitted(self):
        for value in [None, True, -1, 1.0, "18"]:
            with self.subTest(value=value):
                with self.assertRaisesRegex(LiveEvidenceUnstable, "invalid size"):
                    observe_live_tree_size(self.root, lambda _root: value)

    def test_slow_complete_scan_is_not_admitted(self):
        clock = [0.0]
        def scan(root):
            result = self.strict_scan(root)
            clock[0] = 2.001
            return result
        with mock.patch("scripts.qa.live_evidence.time.monotonic", side_effect=lambda: clock[0]):
            with self.assertRaisesRegex(LiveEvidenceUnstable, "time bound"):
                observe_live_tree_size(self.root, scan)


if __name__ == "__main__":
    unittest.main()
