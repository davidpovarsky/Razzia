import importlib.util
from pathlib import Path
import sqlite3
import tempfile
import unittest


def module(filename, name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


renew = module("renew-production-fixtures.py", "test_renew_owned")
fixture = module("production-fixture.py", "test_renew_fixture")


class RenewOwnedFixtureTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tadazz-renew-owned-test-")
        self.db = sqlite3.connect(Path(self.temp.name) / "accounts.sqlite")
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            PRAGMA foreign_keys=ON;
            CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,
              hash TEXT NOT NULL,verified_at INTEGER,created_at INTEGER NOT NULL,disabled INTEGER NOT NULL);
            CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT REFERENCES accounts(id),expires_at INTEGER NOT NULL);
        """)
        self.records = []
        for index, account_id in enumerate((fixture.QA_ADMIN, fixture.QA_MANAGER, "unchanged-customer")):
            self.db.execute("INSERT INTO accounts VALUES(?,?,?,?,?,?,?)",
                (account_id, f"qa-{index}@example.invalid", f"salt-{index}", f"hash-{index}", 10, 10, 1 if index < 2 else 0))
            if index < 2:
                row = self.db.execute("SELECT * FROM accounts WHERE id=?", (account_id,)).fetchone()
                self.records.append({"accountId": account_id, "accountDigest": fixture.row_digest(row),
                                     "sessionId": f"fresh-owned-{index}", "expiresAt": 2000})
        self.db.execute("INSERT INTO sessions VALUES('retained','unchanged-customer',1000000)")
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.temp.cleanup()

    def run_renew(self):
        return renew.renew_existing_fixtures(fixture, self.db, self.records)

    def test_renews_only_proven_disabled_identities_and_keeps_customer(self):
        before = fixture.unrelated_digest(self.db, self.records)
        result = self.run_renew()
        self.assertEqual(result, before)
        self.assertEqual(fixture.unrelated_digest(self.db, self.records), before)
        self.assertEqual(self.db.execute("SELECT count(*) FROM sessions").fetchone()[0], 3)
        self.assertEqual(self.db.execute("SELECT count(*) FROM accounts WHERE disabled=1").fetchone()[0], 0)

    def test_enabled_fixture_cannot_be_adopted(self):
        self.db.execute("UPDATE accounts SET disabled=0 WHERE id=?", (fixture.QA_ADMIN,))
        self.db.commit()
        with self.assertRaisesRegex(RuntimeError, "not disabled"):
            self.run_renew()

    def test_changed_password_or_owner_cannot_be_adopted(self):
        self.db.execute("UPDATE accounts SET hash='different' WHERE id=?", (fixture.QA_ADMIN,))
        self.db.commit()
        with self.assertRaisesRegex(RuntimeError, "ownership changed"):
            self.run_renew()

    def test_existing_old_session_blocks_renewal(self):
        self.db.execute("INSERT INTO sessions VALUES('old-owned',?,1000000)", (fixture.QA_MANAGER,))
        self.db.commit()
        with self.assertRaisesRegex(RuntimeError, "Existing fixture"):
            self.run_renew()

    def test_colliding_customer_session_blocks_renewal(self):
        self.records[0]["sessionId"] = "retained"
        with self.assertRaisesRegex(RuntimeError, "colliding session"):
            self.run_renew()

    def test_repeated_renewal_cannot_create_more_sessions(self):
        self.run_renew()
        with self.assertRaisesRegex(RuntimeError, "not disabled"):
            self.run_renew()
        self.assertEqual(self.db.execute("SELECT count(*) FROM sessions").fetchone()[0], 3)

    def test_partial_insert_failure_rolls_back_both_accounts(self):
        before = fixture.unrelated_digest(self.db, self.records)
        self.db.execute("CREATE TRIGGER fail_second BEFORE INSERT ON sessions WHEN NEW.id='fresh-owned-1' BEGIN SELECT RAISE(ABORT,'injected'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.run_renew()
        self.assertEqual(self.db.execute("SELECT count(*) FROM accounts WHERE disabled=1").fetchone()[0], 2)
        self.assertEqual(self.db.execute("SELECT count(*) FROM sessions").fetchone()[0], 1)
        self.assertEqual(fixture.unrelated_digest(self.db, self.records), before)

    def test_another_account_id_is_rejected(self):
        self.records[1]["accountId"] = "unchanged-customer"
        with self.assertRaisesRegex(RuntimeError, "original two QA"):
            self.run_renew()


if __name__ == "__main__":
    unittest.main()
