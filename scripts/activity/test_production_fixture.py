"""Synthetic-only checks; this suite never contacts Docker or production HTTP."""
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import uuid

spec = importlib.util.spec_from_file_location("production_fixture", Path(__file__).with_name("production-fixture.py"))
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


def policy():
    return {
        "TADAZZ_ACTIVITY_ENABLED": "true", "TADAZZ_ACTIVITY_ENVIRONMENT": "production",
        "TADAZZ_ACTIVITY_ADMINS": fixture.OWNER + "," + fixture.QA_ADMIN,
        "TADAZZ_ACTIVITY_GLOBAL_ADMINS": fixture.OWNER, "TADAZZ_ACTIVITY_STAFF_ACCOUNTS": fixture.OWNER,
        "TADAZZ_ACTIVITY_TEST_ACCOUNTS": fixture.QA_ADMIN + "," + fixture.QA_MANAGER,
        "TADAZZ_ACCOUNTS_ENABLED": "true", "JWT_SECRET": "synthetic-fixture-secret-no-production-connection",
    }


class FixtureTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="production-fixture-unit-")
        self.root = Path(self.temp.name)
        self.db_path = self.root / "accounts.sqlite"
        with sqlite3.connect(self.db_path) as db:
            db.executescript("""CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,hash TEXT NOT NULL,verified_at INTEGER,created_at INTEGER NOT NULL,disabled INTEGER NOT NULL DEFAULT 0);
            CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES accounts(id),expires_at INTEGER NOT NULL);
            INSERT INTO accounts VALUES('customer','customer@example.invalid','original-salt','original-hash',1,1,0);
            INSERT INTO sessions VALUES('customer-session','customer',9999999999999);""")
        self.subject = fixture.ProductionFixture.__new__(fixture.ProductionFixture)
        self.subject.root = self.root
        self.subject.db_path = self.db_path
        self.subject.env = policy()
        self.subject.container = "a" * 64
        self.subject.image = "sha256:" + "b" * 64
        self.subject.receipt_sha = "c" * 64

    def tearDown(self):
        self.temp.cleanup()

    def row(self, account):
        with fixture.database(self.db_path) as db:
            value = db.execute("SELECT * FROM accounts WHERE id=?", (account,)).fetchone()
            return dict(value) if value else None

    def test_create_has_no_customer_delta_private_tokens_and_short_native_session(self):
        original = self.row("customer")
        result = self.subject.create(with_manager=True)
        self.assertEqual(result["sessions"], 2)
        self.assertEqual(self.row("customer"), original)
        self.assertNotIn("token", json.dumps(result).lower())
        manifest = json.loads(fixture.private_read(self.root / fixture.MANIFEST))
        self.assertEqual(manifest["accountId"], fixture.QA_ADMIN)
        self.assertEqual(manifest["foreignTenantId"], fixture.OWNER)
        self.assertEqual(manifest["ordinaryAccountId"], fixture.QA_MANAGER)
        self.assertEqual(manifest["expectedEnvironment"], "production")
        for name in [fixture.STATE, fixture.MANIFEST, *fixture.TOKEN_NAMES.values()]:
            self.assertEqual((self.root / name).stat().st_mode & 0o777, 0o600)
        raw = fixture.private_read(Path(manifest["tokenFile"])).strip().decode()
        payload = json.loads(fixture.base64.urlsafe_b64decode(raw.split(".")[1] + "=="))
        self.assertEqual(payload["role"], "manager")
        self.assertEqual(payload["sub"], fixture.QA_ADMIN)
        self.assertGreater(payload["exp"], time.time() + 600)
        self.assertLessEqual(payload["exp"], time.time() + 3600)
        expected = fixture.native_jwt(payload["sub"], payload["sid"], payload["iat"], payload["exp"], policy()["JWT_SECRET"])
        self.assertEqual(raw, expected)

    def test_second_create_never_adopts_or_reissues_credentials(self):
        self.subject.create()
        before = fixture.private_read(self.root / fixture.STATE)
        with self.assertRaises(RuntimeError): self.subject.create()
        self.assertEqual(fixture.private_read(self.root / fixture.STATE), before)

    def test_account_collision_rolls_back_and_does_not_disable_foreign_row(self):
        with sqlite3.connect(self.db_path) as db:
            db.execute("INSERT INTO accounts VALUES(?,?,?,?,?,?,0)", (fixture.QA_ADMIN, "preexisting@example.invalid", "foreign", "foreign", 1, 1))
        with self.assertRaises(RuntimeError): self.subject.create()
        with self.assertRaises(RuntimeError): self.subject.cleanup()
        self.assertEqual(self.row(fixture.QA_ADMIN)["disabled"], 0)
        with sqlite3.connect(self.db_path) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM sessions").fetchone()[0], 1)

    def test_cleanup_only_revokes_owned_sessions_disables_owned_rows_and_requires_http401(self):
        original = self.row("customer")
        self.subject.create(with_manager=True)
        with patch.object(fixture, "http_status", return_value=401) as request:
            result = self.subject.cleanup()
        self.assertEqual(request.call_count, 4)
        self.assertTrue(result["actualHttp401Verified"])
        self.assertEqual(self.row("customer"), original)
        self.assertEqual(self.row(fixture.QA_ADMIN)["disabled"], 1)
        self.assertEqual(self.row(fixture.QA_MANAGER)["disabled"], 1)
        with sqlite3.connect(self.db_path) as db:
            self.assertEqual(db.execute("SELECT id FROM sessions").fetchall(), [("customer-session",)])
        self.assertFalse((self.root / fixture.MANIFEST).exists())
        for name in fixture.TOKEN_NAMES.values(): self.assertFalse((self.root / name).exists())

    def test_cleanup_http_failure_still_revokes_and_retains_retry_evidence(self):
        self.subject.create()
        with patch.object(fixture, "http_status", return_value=200), self.assertRaises(RuntimeError): self.subject.cleanup()
        self.assertEqual(self.row(fixture.QA_ADMIN)["disabled"], 1)
        state = json.loads(fixture.private_read(self.root / fixture.STATE))
        self.assertEqual(state["state"], "revoked_unverified")
        self.assertTrue((self.root / fixture.TOKEN_NAMES[fixture.QA_ADMIN]).exists())
        with patch.object(fixture, "http_status", return_value=401):
            self.assertEqual(self.subject.cleanup()["state"], "cleaned")

    def test_uncertain_postcommit_state_remains_recoverable(self):
        with patch.object(fixture, "replace_state", side_effect=RuntimeError("synthetic lost completion")), self.assertRaises(RuntimeError):
            self.subject.create()
        self.assertIsNotNone(self.row(fixture.QA_ADMIN))
        self.assertEqual(json.loads(fixture.private_read(self.root / fixture.STATE))["state"], "prepared")
        with patch.object(fixture, "http_status", return_value=401):
            self.subject.cleanup()
        self.assertEqual(self.row(fixture.QA_ADMIN)["disabled"], 1)

    def test_cleanup_rejects_foreign_session_replacement_without_mutation(self):
        self.subject.create()
        state = json.loads(fixture.private_read(self.root / fixture.STATE))
        with sqlite3.connect(self.db_path) as db:
            db.execute("UPDATE sessions SET user_id='customer' WHERE id=?", (state["records"][0]["sessionId"],))
        with self.assertRaises(RuntimeError): self.subject.cleanup()
        self.assertEqual(self.row(fixture.QA_ADMIN)["disabled"], 0)

    def test_cleanup_can_repeat_with_identical_revoked_claims_without_new_session(self):
        self.subject.create()
        with patch.object(fixture, "http_status", return_value=401):
            self.subject.cleanup()
            result = self.subject.cleanup()
        self.assertEqual(result["state"], "cleaned")
        with sqlite3.connect(self.db_path) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM sessions").fetchone()[0], 1)

    def test_private_files_reject_symlinks_and_world_readability(self):
        path = self.root / "private"
        fixture.private_create(path, b"synthetic")
        link = self.root / "linked"
        link.symlink_to(path)
        with self.assertRaises(OSError): fixture.private_read(link)
        path.chmod(0o644)
        with self.assertRaises(RuntimeError): fixture.private_read(path)

    def test_policy_rejects_global_qa_foreign_scope_or_unlabelled_fixtures(self):
        fixture.verify_policy(policy(), [fixture.QA_ADMIN, fixture.QA_MANAGER])
        for change in [
            {"TADAZZ_ACTIVITY_GLOBAL_ADMINS": fixture.OWNER + "," + fixture.QA_ADMIN},
            {"TADAZZ_ACTIVITY_ADMIN_TENANTS": json.dumps({fixture.QA_ADMIN: [fixture.OWNER]})},
            {"TADAZZ_ACTIVITY_TEST_ACCOUNTS": fixture.QA_ADMIN},
            {"TADAZZ_ACTIVITY_STAFF_ACCOUNTS": fixture.OWNER + "," + fixture.QA_MANAGER},
            {"TADAZZ_ACCOUNTS_ENABLED": "false"},
        ]:
            with self.subTest(change=change), self.assertRaises(RuntimeError): fixture.verify_policy({**policy(), **change}, [fixture.QA_ADMIN, fixture.QA_MANAGER])

    def test_lifetime_and_existing_schema_fail_closed(self):
        for ttl in [1, 899, 3601]:
            with self.assertRaises(RuntimeError): self.subject.create(ttl_seconds=ttl)
        with sqlite3.connect(self.db_path) as db:
            db.execute("CREATE TRIGGER unexpected AFTER INSERT ON accounts BEGIN UPDATE accounts SET disabled=1; END")
        with self.assertRaises(RuntimeError): fixture.database(self.db_path)

    def test_entry_requires_successful_preservation_receipt_and_exact_running_candidate(self):
        # Shared TMPDIR parents can pass their setgid bit to new directories.
        # Establish the exact private-release precondition, including special bits.
        self.root.chmod(0o700)
        canonical_root = self.root.resolve(strict=True)
        container, image = "a" * 64, "sha256:" + "b" * 64
        config = self.root / "config"
        config.mkdir(mode=0o700)
        receipt = {"success": True, "container": container, "image": image,
                   "sourceRowsUnchanged": True, "customerFilesUnchanged": True,
                   "admissionResumed": True, "gateCleanupVerified": True}
        path = self.root / "deployment-result.json"
        fixture.private_create(path, receipt)
        live = {"Id": container, "Image": image, "Name": "/tadazz", "State": {"Running": True},
                "Mounts": [{"Type": "bind", "Destination": "/app/config", "RW": True, "Source": str(config)}],
                "Config": {"Env": [key + "=" + value for key, value in policy().items()]}}
        # Emulate deployment-host root ownership for this isolated fixture only.
        # File mode/symlink validation is exercised independently above.
        original_stat = Path.stat
        def owned_stat(value, *args, **kwargs):
            result = original_stat(value, *args, **kwargs)
            if value in {self.root, canonical_root}:
                fields = list(result)
                fields[4] = 0
                return os.stat_result(fields)
            return result
        with patch.object(fixture.os, "geteuid", return_value=0), patch.object(Path, "stat", owned_stat), patch.object(fixture, "private_read", side_effect=lambda p: p.read_bytes()):
            with patch.object(fixture.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=json.dumps([live]))):
                fixture.ProductionFixture(self.root, container, image)
                self.root.chmod(0o2700)
                with self.assertRaisesRegex(RuntimeError, "root-owned and private"):
                    fixture.ProductionFixture(self.root, container, image)
                self.root.chmod(0o700)
                (config / "tadazz-release-drain.json").write_text("{}")
                with self.assertRaises(RuntimeError): fixture.ProductionFixture(self.root, container, image)
                (config / "tadazz-release-drain.json").unlink()
                path.write_bytes(fixture.canonical({**receipt, "sourceRowsUnchanged": False}))
                with self.assertRaises(RuntimeError): fixture.ProductionFixture(self.root, container, image)
            path.write_bytes(fixture.canonical(receipt))
            live["Image"] = "sha256:" + "c" * 64
            with patch.object(fixture.subprocess, "run", return_value=SimpleNamespace(returncode=0, stdout=json.dumps([live]))):
                with self.assertRaises(RuntimeError): fixture.ProductionFixture(self.root, container, image)


if __name__ == "__main__":
    unittest.main()
