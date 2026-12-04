import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch


def module(filename, name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


recovery = module("recover-account-wal.py", "test_account_wal_recovery")
fixture = module("production-fixture.py", "test_account_wal_fixture")
wal_validator = module("wal-evidence.py", "test_account_wal_validator")


def leave_empty_named_pair(path):
    """A separate read-only SQLite client reproduces the observed generation."""
    subprocess.run([sys.executable, "-B", "-c", """
import pathlib, sqlite3, sys
path = pathlib.Path(sys.argv[1])
db = sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)
assert db.execute('SELECT count(*) FROM sqlite_master').fetchone()[0] > 0
db.close()
""", str(path)], check=True, capture_output=True, timeout=10)


class AccountWalRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tadazz-owned-wal-test-")
        self.root = Path(self.temp.name)
        self.path = self.root / "accounts.sqlite"
        self.db = sqlite3.connect(self.path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
        PRAGMA foreign_keys=ON;
        CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,
            hash TEXT NOT NULL,verified_at INTEGER,created_at INTEGER NOT NULL,disabled INTEGER NOT NULL);
        CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES accounts(id),expires_at INTEGER NOT NULL);
        CREATE TABLE unrelated(id TEXT PRIMARY KEY,value BLOB);
        INSERT INTO unrelated VALUES('retained',x'010203');
        """)
        self.records = []
        for index, account_id in enumerate((*recovery.QA_IDS, "unrelated-customer")):
            self.db.execute("INSERT INTO accounts VALUES(?,?,?,?,?,?,?)",
                (account_id, f"fixture-{index}@example.invalid", f"salt-{index}", f"hash-{index}", 10, 10, 0))
            sid = f"owned-session-{index}"
            self.db.execute("INSERT INTO sessions VALUES(?,?,?)", (sid, account_id, 2000000))
            if index < 2:
                row = self.db.execute("SELECT * FROM accounts WHERE id=?", (account_id,)).fetchone()
                self.records.append({"accountId": account_id, "accountDigest": recovery.row_digest(row),
                                     "sessionId": sid, "expiresAt": 2000})
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.temp.cleanup()

    def snapshot(self):
        return recovery.snapshot_connection(self.db, self.records)

    def test_only_owned_revocation_is_ignored_by_complete_comparison(self):
        before = self.snapshot()
        fixture.revoke_fixtures(self.db, self.records)
        self.assertEqual(before, self.snapshot())
        self.assertEqual(self.db.execute("SELECT count(*) FROM accounts WHERE disabled=1").fetchone()[0], 2)
        self.assertEqual(self.db.execute("SELECT count(*) FROM sessions").fetchone()[0], 1)

    def test_unrelated_customer_row_change_is_detected(self):
        before = self.snapshot()
        self.db.execute("UPDATE accounts SET email='changed@example.invalid' WHERE id='unrelated-customer'")
        self.db.commit()
        self.assertNotEqual(before, self.snapshot())

    def test_every_other_table_is_compared(self):
        before = self.snapshot()
        self.db.execute("UPDATE unrelated SET value=x'0405'")
        self.db.commit()
        self.assertNotEqual(before, self.snapshot())

    def test_schema_and_user_version_are_compared(self):
        before = self.snapshot()
        self.db.execute("PRAGMA user_version=2")
        self.assertNotEqual(before, self.snapshot())
        self.db.execute("PRAGMA user_version=0")
        self.db.execute("ALTER TABLE unrelated ADD COLUMN added TEXT")
        self.assertNotEqual(before, self.snapshot())

    def test_fixture_password_or_identity_drift_fails_closed(self):
        self.db.execute("UPDATE accounts SET hash='changed' WHERE id=?", (recovery.QA_IDS[0],))
        with self.assertRaisesRegex(RuntimeError, "ownership differs"):
            self.snapshot()

    def test_unknown_session_on_qa_account_is_not_ignored(self):
        self.db.execute("INSERT INTO sessions VALUES('not-owned',?,2000000)", (recovery.QA_IDS[0],))
        with self.assertRaisesRegex(RuntimeError, "unowned fixture session"):
            self.snapshot()

    def test_owned_session_cannot_belong_to_another_customer(self):
        self.db.execute("UPDATE sessions SET user_id='unrelated-customer' WHERE id=?", (self.records[0]["sessionId"],))
        with self.assertRaisesRegex(RuntimeError, "belongs to another"):
            self.snapshot()

    def test_broken_foreign_key_is_rejected(self):
        self.db.execute("PRAGMA foreign_keys=OFF")
        self.db.execute("INSERT INTO sessions VALUES('orphan','missing',2000000)")
        self.db.commit()
        with self.assertRaisesRegex(RuntimeError, "foreign keys"):
            self.snapshot()

    def prepared(self):
        value = recovery.OwnedAccountWalRecovery.__new__(recovery.OwnedAccountWalRecovery)
        value.expected = self.snapshot()
        value.root = self.root
        value.fixture_root = self.root
        value.fixture = fixture
        value.records = self.records
        value.pinned_fds = {}
        value.preserve_after_stop = Mock(return_value={"finalOrphanStatePreserved": True, "finalNonFixtureViewsEqual": True})
        value.container = "test-container"
        value.inspect = Mock(return_value={"State": {"Running": False}})
        value.drain_flag = Mock()
        value.pid = 99999999
        value.start_ticks = "not-live"
        value.db_path = self.path
        info = self.path.stat()
        value.db_identity = (info.st_dev, info.st_ino)
        raw = b'{"fixtureOwnership":"unchanged"}'
        recovery.create_private(self.root / fixture.STATE, raw)
        value.state_sha = recovery.sha(raw)
        return value

    def test_successful_stopped_repair_preserves_all_customer_rows(self):
        value = self.prepared()
        result = value.repair_stopped()
        value.inspect.assert_called_once_with(False)
        value.drain_flag.verify.assert_called_once()
        value.preserve_after_stop.assert_called_once()
        self.assertTrue(result["allNonFixtureTablesPreserved"])
        self.assertFalse(result["databaseReplacedOrRestored"])
        self.assertEqual(self.snapshot(), value.expected)
        self.assertEqual(self.db.execute("SELECT disabled FROM accounts WHERE id=?", (recovery.QA_IDS[0],)).fetchone()[0], 1)
        self.assertEqual(json.loads((self.root / "account-wal-repair.json").read_text()), result)

    def test_running_container_is_rejected_before_any_mutation(self):
        value = self.prepared()
        value.inspect.side_effect = RuntimeError("Pinned recovery container state differs")
        with self.assertRaisesRegex(RuntimeError, "state differs"):
            value.repair_stopped()
        self.assertEqual(self.db.execute("SELECT count(*) FROM accounts WHERE disabled=1").fetchone()[0], 0)

    def test_final_orphan_divergence_rejects_before_any_mutation(self):
        value = self.prepared()
        value.preserve_after_stop.side_effect = RuntimeError("Final non-fixture source divergence")
        with self.assertRaisesRegex(RuntimeError, "Final non-fixture"):
            value.repair_stopped()
        self.assertEqual(self.db.execute("SELECT count(*) FROM accounts WHERE disabled=1").fetchone()[0], 0)

    def test_pinned_deleted_files_remain_readable_until_explicit_close(self):
        value = recovery.OwnedAccountWalRecovery.__new__(recovery.OwnedAccountWalRecovery)
        value.pinned_fds = {}
        expected = {}
        try:
            for name in ("main.sqlite", "orphan.wal", "orphan.shm"):
                path = self.root / ("pin-" + name)
                expected[name] = ("synthetic-" + name).encode()
                path.write_bytes(expected[name])
                value.pinned_fds[name] = os.open(path, os.O_RDONLY)
                path.unlink()
            self.assertEqual(value.read_pinned(), expected)
        finally:
            value.close()
        self.assertEqual(value.pinned_fds, {})

    def post_stop_subject(self, *, change_customer=False, checkpoint=False):
        value = recovery.OwnedAccountWalRecovery.__new__(recovery.OwnedAccountWalRecovery)
        value.root, value.records, value.validator = self.root, self.records, wal_validator
        value.expected = self.snapshot()
        self.db.execute("PRAGMA journal_mode=WAL")
        if change_customer:
            self.db.execute("UPDATE unrelated SET value=x'ffeedd'")
        else:
            self.db.execute("UPDATE accounts SET disabled=1 WHERE id=?", (recovery.QA_IDS[0],))
        self.db.commit()
        if checkpoint:
            self.db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        values = {"main.sqlite": self.path.read_bytes(),
                  "orphan.wal": Path(str(self.path) + "-wal").read_bytes(),
                  "orphan.shm": Path(str(self.path) + "-shm").read_bytes()}
        value.pinned_fds = {}
        value.db_path = self.root / "stopped-source.sqlite"
        for name, data in values.items():
            path = value.db_path if name == "main.sqlite" else self.root / ("captured-" + name)
            recovery.create_private(path, data)
            value.pinned_fds[name] = os.open(path, os.O_RDONLY)
            if name != "main.sqlite":
                path.unlink()
        value.pin_named_generation()
        return value, values

    def attach_empty_pair(self, value):
        leave_empty_named_pair(value.db_path)
        with patch.object(recovery, "no_external_named_access"):
            evidence = value.pin_named_generation()
        self.assertEqual(evidence["mode"], "empty_readonly")
        return {name: path.read_bytes() for name, path in value.named_paths.items()}

    def test_real_post_stop_wal_reconstruction_preserves_customer_view(self):
        value, raw = self.post_stop_subject()
        try:
            self.assertTrue(value.preserve_after_stop()["finalNonFixtureViewsEqual"])
            receipt = json.loads((self.root / "account-wal-after-stop.private.json").read_text())
            self.assertTrue(receipt["walEvidence"]["committedExtentVerified"])
            self.assertEqual(receipt["logical"]["native"]["nonFixture"], value.expected)
            self.assertEqual(value.read_pinned(), raw)
        finally:
            value.close()

    def test_real_post_stop_checkpointed_empty_wal_is_verified_from_main(self):
        value, raw = self.post_stop_subject(checkpoint=True)
        try:
            self.assertEqual(raw["orphan.wal"], b"")
            self.assertTrue(value.preserve_after_stop()["finalNonFixtureViewsEqual"])
            receipt = json.loads((self.root / "account-wal-after-stop.private.json").read_text())
            self.assertIsNone(receipt["walEvidence"])
            self.assertEqual(value.read_pinned(), raw)
        finally:
            value.close()

    def test_real_post_stop_later_customer_commit_is_preserved_and_rejected(self):
        value, raw = self.post_stop_subject(change_customer=True)
        try:
            with self.assertRaisesRegex(RuntimeError, "Final non-fixture source divergence"):
                value.preserve_after_stop()
            receipt = json.loads((self.root / "account-wal-after-stop.private.json").read_text())
            self.assertNotEqual(receipt["logical"]["native"]["nonFixture"], value.expected)
            self.assertEqual(value.read_pinned(), raw)
            self.assertEqual((self.root / "account-wal-after-stop-private/orphan.wal").read_bytes(), raw["orphan.wal"])
        finally:
            value.close()

    def test_real_readonly_client_produces_the_exact_observed_empty_generation(self):
        path = self.root / "readonly.sqlite"
        db = sqlite3.connect(path)
        db.executescript("PRAGMA journal_mode=WAL; CREATE TABLE retained(id INTEGER); INSERT INTO retained VALUES(1);")
        db.close()
        before = path.read_bytes()
        self.assertFalse(Path(str(path) + "-wal").exists())
        leave_empty_named_pair(path)
        wal = Path(str(path) + "-wal").read_bytes()
        shm = Path(str(path) + "-shm").read_bytes()
        self.assertEqual(path.read_bytes(), before)
        evidence = recovery.empty_named_evidence(wal, shm)
        self.assertEqual(evidence["committedFrames"], 0)
        self.assertTrue(evidence["dualShmHeadersVerified"])
        if sys.byteorder == "little":
            self.assertEqual(evidence["shmSha256"], "fd4c9fda9cd3f9ae7c962b0ddf37232294d55580e1aa165aa06129b8549389eb")
        for label, bad_wal, bad_shm in (
            ("nonempty WAL", b"late-write", shm),
            ("short SHM", wal, shm[:-1]),
            ("different duplicate header", wal, shm[:48] + bytes([shm[48] ^ 1]) + shm[49:]),
            ("committed frame", wal, shm[:16] + b"\x01" + shm[17:]),
            ("read mark", wal, shm[:104] + b"\x00" + shm[105:]),
            ("hash table tail", wal, shm[:-1] + b"\x01"),
        ):
            with self.subTest(label=label), self.assertRaises(RuntimeError):
                recovery.empty_named_evidence(bad_wal, bad_shm)

    def test_pinned_empty_pair_can_remain_named_after_stop(self):
        value, raw = self.post_stop_subject()
        try:
            named = self.attach_empty_pair(value)
            with patch.object(recovery, "no_external_named_access") as access:
                result = value.preserve_after_stop()
            self.assertTrue(result["finalNonFixtureViewsEqual"])
            self.assertTrue(result["namedGenerationPreserved"])
            self.assertEqual(result["namedGenerationMode"], "empty_readonly")
            self.assertGreaterEqual(access.call_count, 1)
            for name, data in named.items():
                self.assertEqual((self.root / "account-wal-after-stop-private" / name).read_bytes(), data)
                self.assertEqual(value.named_paths[name].read_bytes(), data)
            self.assertEqual(value.read_pinned(), raw)
        finally:
            value.close()

    def test_pinned_empty_pair_can_disappear_only_after_verified_stop(self):
        value, raw = self.post_stop_subject()
        try:
            named = self.attach_empty_pair(value)
            for path in value.named_paths.values():
                path.unlink()
            with self.assertRaisesRegex(RuntimeError, "link ownership changed|disappeared before"):
                value.verify_named_generation()
            with patch.object(recovery, "no_external_named_access"):
                result = value.preserve_after_stop()
            self.assertTrue(result["namedGenerationPreserved"])
            for name, data in named.items():
                self.assertEqual((self.root / "account-wal-after-stop-private" / name).read_bytes(), data)
                self.assertFalse(value.named_paths[name].exists())
            self.assertEqual(value.read_pinned(), raw)
        finally:
            value.close()

    def test_late_named_write_is_captured_before_post_stop_rejection(self):
        value, raw = self.post_stop_subject()
        try:
            self.attach_empty_pair(value)
            value.named_paths["named.wal"].write_bytes(b"late-unknown-commit")
            value.named_paths["named.wal"].unlink()
            with self.assertRaisesRegex(RuntimeError, "Pinned named source generation changed"):
                value.preserve_after_stop()
            saved = self.root / "account-wal-after-stop-private"
            self.assertEqual((saved / "named.wal").read_bytes(), b"late-unknown-commit")
            self.assertEqual((saved / "orphan.wal").read_bytes(), raw["orphan.wal"])
            self.assertFalse((self.root / "account-wal-repair.json").exists())
            self.assertEqual(self.db.execute("SELECT count(*) FROM accounts WHERE disabled=1").fetchone()[0], 1)
        finally:
            value.close()

    def test_named_change_between_post_stop_reads_preserves_both_observations(self):
        value, raw = self.post_stop_subject()
        try:
            first = self.attach_empty_pair(value)
            second = {**first, "named.wal": b"late-write-between-reads"}
            value.read_named = Mock(side_effect=[first, second])
            with self.assertRaisesRegex(RuntimeError, "Pinned named generation changes after native stop"):
                value.preserve_after_stop()
            saved = self.root / "account-wal-after-stop-private"
            self.assertEqual((saved / "named.wal").read_bytes(), b"")
            self.assertEqual((saved / "changed-second-read/named.wal").read_bytes(), second["named.wal"])
            self.assertEqual((saved / "changed-second-read/orphan.wal").read_bytes(), raw["orphan.wal"])
            self.assertFalse((self.root / "account-wal-repair.json").exists())
        finally:
            value.close()

    def test_replaced_named_inode_is_rejected_even_with_identical_bytes(self):
        value, _ = self.post_stop_subject()
        try:
            self.attach_empty_pair(value)
            path = value.named_paths["named.wal"]
            path.unlink()
            path.write_bytes(b"")
            with self.assertRaisesRegex(RuntimeError, "path identity or bytes changed"):
                value.verify_named_generation(after_stop=True)
        finally:
            value.close()

    def test_empty_again_after_write_still_rejects_metadata_drift(self):
        value, _ = self.post_stop_subject()
        try:
            self.attach_empty_pair(value)
            path = value.named_paths["named.wal"]
            before = path.stat()
            path.write_bytes(b"unknown")
            path.write_bytes(b"")
            os.utime(path, ns=(before.st_atime_ns, before.st_mtime_ns + 1000000))
            with self.assertRaisesRegex(RuntimeError, "Pinned named source generation changed"):
                value.verify_named_generation(after_stop=True)
        finally:
            value.close()

    def test_incomplete_symlink_hardlink_and_journal_are_rejected(self):
        value, _ = self.post_stop_subject()
        try:
            wal_path, shm_path = value.named_paths.values()
            wal_path.write_bytes(b"")
            with self.assertRaisesRegex(RuntimeError, "incomplete"):
                value.pin_named_generation()
            wal_path.unlink()
            leave_empty_named_pair(value.db_path)
            real = self.root / "renamed-wal"
            wal_path.rename(real)
            wal_path.symlink_to(real)
            with self.assertRaisesRegex(RuntimeError, "regular bounded"):
                value.pin_named_generation()
            wal_path.unlink()
            real.rename(wal_path)
            os.link(wal_path, real)
            with self.assertRaisesRegex(RuntimeError, "regular bounded"):
                value.pin_named_generation()
            real.unlink()
            Path(str(value.db_path) + "-journal").write_bytes(b"")
            with self.assertRaisesRegex(RuntimeError, "rollback journal"):
                value.pin_named_generation()
        finally:
            value.close()

    def test_absent_generation_cannot_appear_later(self):
        value, _ = self.post_stop_subject()
        try:
            leave_empty_named_pair(value.db_path)
            with self.assertRaisesRegex(RuntimeError, "new named source generation appeared"):
                value.verify_named_generation(after_stop=True)
        finally:
            value.close()

    def test_named_external_descriptor_and_lock_are_rejected(self):
        source = self.root / "fake-named-wal"
        source.write_bytes(b"")
        info = source.stat()
        proc = self.root / "proc"
        fds = proc / str(os.getpid() + 1000000) / "fd"
        fds.mkdir(parents=True)
        (proc / "locks").write_text("")
        identity = [(info.st_dev, info.st_ino)]
        recovery.no_external_named_access(identity, proc_root=proc)
        (fds / "8").symlink_to(source)
        with self.assertRaisesRegex(RuntimeError, "external process holds"):
            recovery.no_external_named_access(identity, proc_root=proc)
        (fds / "8").unlink()
        (proc / "locks").write_text(f"42: POSIX ADVISORY READ 123 {os.major(info.st_dev):02x}:{os.minor(info.st_dev):02x}:{info.st_ino} 0 EOF\n")
        with self.assertRaisesRegex(RuntimeError, "source lock protects"):
            recovery.no_external_named_access(identity, proc_root=proc)
        (proc / "locks").write_text("unrecognized lock metadata\n")
        with self.assertRaisesRegex(RuntimeError, "lock ownership is unavailable"):
            recovery.no_external_named_access(identity, proc_root=proc)

    def test_live_old_native_process_is_rejected(self):
        value = self.prepared()
        value.pid = os.getpid()
        raw = Path(f"/proc/{value.pid}/stat").read_text()
        value.start_ticks = raw[raw.rfind(")") + 2:].split()[19]
        with self.assertRaisesRegex(RuntimeError, "still alive"):
            value.repair_stopped()
        self.assertEqual(self.db.execute("SELECT count(*) FROM accounts WHERE disabled=1").fetchone()[0], 0)

    def test_customer_divergence_at_stop_rejects_before_mutation(self):
        value = self.prepared()
        self.db.execute("UPDATE unrelated SET value=x'0908'")
        self.db.commit()
        with self.assertRaisesRegex(RuntimeError, "Non-fixture rows changed at stop"):
            value.repair_stopped()
        self.assertEqual(self.db.execute("SELECT count(*) FROM accounts WHERE disabled=1").fetchone()[0], 0)

    def test_ownership_state_drift_rejects_before_mutation(self):
        value = self.prepared()
        (self.root / fixture.STATE).write_bytes(b'{"fixtureOwnership":"changed"}')
        with self.assertRaisesRegex(RuntimeError, "ownership state changed"):
            value.repair_stopped()
        self.assertEqual(self.db.execute("SELECT count(*) FROM accounts WHERE disabled=1").fetchone()[0], 0)


if __name__ == "__main__":
    unittest.main()
