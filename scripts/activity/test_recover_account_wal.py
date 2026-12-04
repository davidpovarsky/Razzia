import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import Mock


def module(filename, name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


recovery = module("recover-account-wal.py", "test_account_wal_recovery")
fixture = module("production-fixture.py", "test_account_wal_fixture")
wal_validator = module("wal-evidence.py", "test_account_wal_validator")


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
        for name, data in values.items():
            path = self.root / ("captured-" + name)
            recovery.create_private(path, data)
            value.pinned_fds[name] = os.open(path, os.O_RDONLY)
            path.unlink()
        return value, values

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
