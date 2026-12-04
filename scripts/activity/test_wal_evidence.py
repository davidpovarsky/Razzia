"""Synthetic binary fixtures plus real SQLite captures; no production access."""
import base64
import importlib.util
import json
from pathlib import Path
import sqlite3
import struct
import subprocess
import sys
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("wal_evidence", Path(__file__).with_name("wal-evidence.py"))
evidence = importlib.util.module_from_spec(spec)
spec.loader.exec_module(evidence)


def sums(data, order, initial=(0, 0)):
    words = [int.from_bytes(data[i:i + 4], order) for i in range(0, len(data), 4)]
    result = list(initial)
    for i in range(0, len(words), 2):
        result[0] = (result[0] + words[i] + result[1]) % (2 ** 32)
        result[1] = (result[1] + words[i + 1] + result[0]) % (2 ** 32)
    return tuple(result)


def reindex(shm, order="little"):
    first = bytearray(shm[:48])
    first[40:48] = b"".join(value.to_bytes(4, order) for value in sums(first[:40], order))
    return bytes(first + first + shm[96:])


def fixture(*, page_size=512, wal_order="little", shm_order="little", commits=(3, 3), committed=2):
    salts = bytes.fromhex("00112233aabbccdd")
    wal = bytearray(struct.pack(">IIII", 0x377F0683 if wal_order == "big" else 0x377F0682,
                                3007000, page_size, 0) + salts)
    rolling = sums(wal, wal_order)
    wal += struct.pack(">II", *rolling)
    at_commit = None
    for index, commit in enumerate(commits, 1):
        frame = struct.pack(">II", index, commit) + salts
        page = bytes([index]) * page_size
        rolling = sums(frame[:8] + page, wal_order, rolling)
        wal += frame + struct.pack(">II", *rolling) + page
        if index == committed:
            at_commit = rolling
    prefix = "<" if shm_order == "little" else ">"
    header = bytearray(struct.pack(prefix + "III", 3007000, 0, 7))
    header += bytes([1, int(wal_order == "big")])
    header += struct.pack(prefix + "HII", 1 if page_size == 65536 else page_size, committed, 3)
    header += struct.pack(prefix + "II", *at_commit) + salts
    header += struct.pack(prefix + "II", *sums(header, shm_order))
    return bytes(wal), bytes(header + header + bytes(32768 - 96))


class WalEvidenceTests(unittest.TestCase):
    def test_real_sqlite_committed_capture_and_reset_tail(self):
        with tempfile.TemporaryDirectory(prefix="wal-evidence-unit-") as root:
            path = Path(root) / "source.sqlite"
            db = sqlite3.connect(path)
            try:
                db.execute("PRAGMA journal_mode=WAL")
                db.execute("PRAGMA wal_autocheckpoint=0")
                db.execute("CREATE TABLE records(id INTEGER PRIMARY KEY,value BLOB)")
                db.executemany("INSERT INTO records VALUES(?,?)", [(n, bytes([n]) * 4096) for n in range(1, 16)])
                db.commit()

                def capture():
                    # Read raw files in a separate process so this test cannot
                    # release the live SQLite connection's POSIX locks itself.
                    script = "import base64,json,sys;from pathlib import Path;p=sys.argv[1];print(json.dumps([base64.b64encode(Path(p+s).read_bytes()).decode() for s in ('-wal','-shm')]))"
                    raw = subprocess.check_output([sys.executable, "-c", script, str(path)], text=True, timeout=5)
                    return tuple(base64.b64decode(value) for value in json.loads(raw))

                original = capture()
                normal = evidence.validate_wal_evidence(*original)
                self.assertEqual(normal["tailKind"], "none")
                self.assertEqual(normal["committedFrames"], normal["physicalFrames"])
                self.assertTrue(normal["dualShmHeadersVerified"])
                self.assertEqual(db.execute("PRAGMA wal_checkpoint(RESTART)").fetchone()[0], 0)
                db.execute("UPDATE records SET value=? WHERE id=1", (b"q" * 4096,))
                db.commit()
                reset = evidence.validate_wal_evidence(*capture())
                self.assertEqual(reset["tailKind"], "reset")
                self.assertGreater(reset["resetTailFrames"], 0)
                self.assertLess(reset["committedWalBytes"], reset["walBytes"])
            finally:
                db.close()

    def test_both_native_and_wal_checksum_byte_orders(self):
        for wal_order in ("little", "big"):
            for shm_order in ("little", "big"):
                with self.subTest(wal=wal_order, shm=shm_order):
                    result = evidence.validate_wal_evidence(*fixture(wal_order=wal_order, shm_order=shm_order))
                    self.assertEqual(result["walChecksumByteOrder"], wal_order)
                    self.assertEqual(result["shmByteOrder"], shm_order)
                    self.assertEqual(result["committedFrames"], 2)

    def test_65536_page_size_index_encoding(self):
        self.assertEqual(evidence.validate_wal_evidence(*fixture(page_size=65536))["pageSize"], 65536)

    def test_wal_header_mutation_is_rejected(self):
        wal, shm = fixture()
        for offset in (0, 4, 8, 16, 24):
            with self.subTest(offset=offset):
                changed = bytearray(wal)
                changed[offset] ^= 1
                with self.assertRaises(ValueError):
                    evidence.validate_wal_evidence(bytes(changed), shm)

    def test_committed_page_corruption_is_rejected(self):
        wal, shm = fixture()
        changed = bytearray(wal)
        changed[32 + 24 + 17] ^= 1
        with self.assertRaisesRegex(ValueError, "frame checksum"):
            evidence.validate_wal_evidence(bytes(changed), shm)

    def test_zero_page_number_is_rejected(self):
        wal, shm = fixture()
        changed = bytearray(wal)
        changed[32:36] = bytes(4)
        with self.assertRaisesRegex(ValueError, "page number"):
            evidence.validate_wal_evidence(bytes(changed), shm)

    def test_generation_change_inside_committed_prefix_is_rejected(self):
        wal, shm = fixture()
        changed = bytearray(wal)
        changed[40] ^= 1
        with self.assertRaisesRegex(ValueError, "generation ended"):
            evidence.validate_wal_evidence(bytes(changed), shm)

    def test_dual_header_difference_is_rejected(self):
        wal, shm = fixture()
        changed = bytearray(shm)
        changed[48 + 8] ^= 1
        with self.assertRaisesRegex(ValueError, "header copies"):
            evidence.validate_wal_evidence(wal, bytes(changed))

    def test_index_checksum_is_not_inferred_from_matching_copies(self):
        wal, shm = fixture()
        changed = bytearray(shm)
        changed[40] ^= 1
        changed[48:96] = changed[:48]
        with self.assertRaisesRegex(ValueError, "SHM header checksum"):
            evidence.validate_wal_evidence(wal, bytes(changed))

    def test_salts_cannot_select_another_wal_generation(self):
        wal, shm = fixture()
        changed = bytearray(shm)
        changed[32] ^= 1
        with self.assertRaisesRegex(ValueError, "generation salts"):
            evidence.validate_wal_evidence(wal, reindex(changed))

    def test_index_extent_requires_an_existing_commit(self):
        wal, shm = fixture()
        for frames in (0, 3):
            changed = bytearray(shm)
            changed[16:20] = frames.to_bytes(4, "little")
            with self.assertRaisesRegex(ValueError, "committed extent"):
                evidence.validate_wal_evidence(wal, reindex(changed))
        wal, shm = fixture(commits=(3, 0))
        with self.assertRaisesRegex(ValueError, "matching WAL commit"):
            evidence.validate_wal_evidence(wal, shm)

    def test_database_page_count_and_final_checksum_must_match(self):
        wal, shm = fixture()
        for offset, message in ((20, "matching WAL commit"), (24, "final frame checksum")):
            changed = bytearray(shm)
            changed[offset] ^= 1
            with self.subTest(offset=offset), self.assertRaisesRegex(ValueError, message):
                evidence.validate_wal_evidence(wal, reindex(changed))

    def test_later_commit_missing_from_shm_is_rejected(self):
        wal, shm = fixture(commits=(3, 3, 3))
        with self.assertRaisesRegex(ValueError, "later WAL commit"):
            evidence.validate_wal_evidence(wal, shm)

    def test_uncommitted_tail_is_validated_but_excluded_from_replay(self):
        wal, shm = fixture(commits=(3, 3, 0))
        result = evidence.validate_wal_evidence(wal, shm)
        self.assertEqual(result["tailKind"], "uncommitted")
        self.assertEqual(result["uncommittedTailFrames"], 1)
        self.assertEqual(result["committedWalBytes"], 32 + 2 * (512 + 24))
        self.assertEqual(evidence.validate_wal_evidence(wal[:result["committedWalBytes"]], shm)["tailKind"], "none")

    def test_partial_frame_and_truncated_index_are_rejected(self):
        wal, shm = fixture()
        for candidate_wal, candidate_shm in ((wal[:-1], shm), (wal + b"x", shm), (wal, shm[:96])):
            with self.assertRaises(ValueError):
                evidence.validate_wal_evidence(candidate_wal, candidate_shm)

    def test_index_metadata_and_checkpoint_boundaries_fail_closed(self):
        wal, shm = fixture()
        for offset in (4, 12, 13, 14):
            changed = bytearray(shm)
            changed[offset] ^= 1
            with self.subTest(offset=offset), self.assertRaises(ValueError):
                evidence.validate_wal_evidence(wal, reindex(changed))
        for offset in (96, 128):
            changed = bytearray(shm)
            changed[offset:offset + 4] = (3).to_bytes(4, "little")
            with self.subTest(offset=offset), self.assertRaisesRegex(ValueError, "checkpoint extent"):
                evidence.validate_wal_evidence(wal, bytes(changed))

    def test_evidence_is_metadata_only_and_input_is_immutable(self):
        wal, shm = fixture()
        result = evidence.validate_wal_evidence(wal, shm)
        self.assertTrue(all(isinstance(value, (str, int, bool)) for value in result.values()))
        self.assertTrue(result["committedExtentVerified"])
        with self.assertRaisesRegex(ValueError, "immutable bytes"):
            evidence.validate_wal_evidence(bytearray(wal), shm)


if __name__ == "__main__":
    unittest.main()
