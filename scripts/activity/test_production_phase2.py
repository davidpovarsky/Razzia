"""Synthetic-only phase-2 checks: no production, Docker, DNS or HTTP calls."""
import contextlib
import hashlib
import hmac
import importlib.util
import io
import json
from pathlib import Path
import sqlite3
import tempfile
import time
import unittest
from unittest.mock import patch
import urllib.parse
import uuid

spec = importlib.util.spec_from_file_location("production_phase2", Path(__file__).with_name("production-phase2.py"))
phase2 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(phase2)
fixture = phase2.fixture


class SyntheticHttp:
    def __init__(self, subject, tokens):
        self.subject, self.tokens = subject, tokens
        self.path = subject.db_path.parent / "tadazz-activity.sqlite"
        self.calls = []
        self.cookie_id = str(uuid.uuid4())
        payload = self.cookie_id + "." + str(int(time.time() * 1000))
        self.key = subject.env["TADAZZ_ACTIVITY_HMAC_KEY"]
        signature = hmac.new(self.key.encode(), ("activity-cookie-v1:" + payload).encode(), hashlib.sha256).hexdigest()
        self.cookie = payload + "." + signature
        self.cookie_header = phase2.COOKIE + "=" + self.cookie + "; Path=/; Max-Age=1800; Secure; HttpOnly; SameSite=Lax"
        self.bad_actor = False

    def request(self, path, token=None, *, method="GET", body=None, cookie=None):
        self.calls.append((method, path))
        parsed = urllib.parse.urlsplit(path)
        query = urllib.parse.parse_qs(parsed.query)
        account = next((key for key, value in self.tokens.items() if value == token), None)
        if parsed.path == phase2.COLLECT:
            if method == "DELETE":
                return 200, [phase2.COOKIE + "=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax"], {"cleared": True}
            if body["consent"] == "denied":
                return 400, [], {"error": "invalid-activity-batch"}
            event = body["events"][0]
            with sqlite3.connect(self.path) as db:
                if db.execute("SELECT 1 FROM activity_events WHERE event_id=?", (event["eventId"],)).fetchone():
                    db.execute("UPDATE activity_metrics SET value=value+1 WHERE key='duplicate'")
                    return 202, [], {"accepted": 1}
                stored = {"schemaVersion": 1, **event, "receivedAt": event["occurredAt"], "source": "browser",
                          "evidence": "browser_observed", "outcome": "observed", "tenantId": account, "accountId": account,
                          "clientId": None, "quizId": None, "roomId": None, "correlationId": str(uuid.uuid4()),
                          "sessionId": hmac.new(self.key.encode(), ("tadazz:activity:v1:session\0" + self.cookie_id).encode(), hashlib.sha256).hexdigest(),
                          "actorClass": "customer" if self.bad_actor else "automated_test", "environment": "production",
                          "appVersion": self.subject.env["TADAZZ_ACTIVITY_RELEASE_REVISION"], "mode": None,
                          "countryCode": "GB", "countrySource": "local_geoip", "device": "unknown", "browser": "unknown"}
                db.execute("INSERT INTO activity_events(event_id,name,tenant_id,account_id,actor_class,environment,mode,payload) VALUES(?,?,?,?,?,?,?,?)",
                           (event["eventId"], "page.viewed", account, account, stored["actorClass"], "production", None, json.dumps(stored)))
                db.execute("INSERT INTO activity_daily VALUES(?,'page.viewed','automated_test','production','unknown',1) ON CONFLICT(day,name,actor_class,environment,mode) DO UPDATE SET count=count+1", (event["occurredAt"][:10],))
            return 202, [self.cookie_header], {"accepted": 1}
        if not account:
            return 401, [], {"error": "unauthorized"}
        if parsed.path == "/api/accounts/me":
            return 200, [], {"id": account, "verified": True, "email": "activity-qa-" + account + "@example.invalid"}
        if account != fixture.QA_ADMIN:
            return 403, [], {"error": "activity-admin-required"}
        if query.get("tenantId") == [fixture.OWNER]:
            return 403, [], {"error": "tenant-forbidden"}
        if parsed.path.endswith("/health"):
            return 403, [], {"error": "platform-scope-required"}
        if parsed.path.endswith("/capabilities"):
            return 200, [], {"enabled": True, "environment": "production", "scope": "tenant", "role": "activity_admin",
                             "tenantIds": [fixture.QA_ADMIN], "browserTracking": "consent_required"}
        with sqlite3.connect(self.path) as db:
            events = [dict(json.loads(row[1]), sequence=row[0]) for row in db.execute("SELECT sequence,payload FROM activity_events WHERE event_id=? AND actor_class=?",
                       (query.get("q", [""])[0], query.get("actorClass", ["customer"])[0]))]
        if parsed.path.endswith("/events"):
            return 200, [], {"items": events, "nextCursor": None}
        if parsed.path.endswith("/overview"):
            return 200, [], {"events": len(events), "uniqueSessions": len(events), "uniqueVisitors": len(events),
                             "signups": 0, "gamesCreated": 0, "gamesStarted": 0, "revenue": []}
        raise AssertionError("Unexpected synthetic endpoint")


class PhaseTwoTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="activity-phase2-unit-")
        self.root = Path(self.temp.name)
        self.account_path = self.root / "tadazz-accounts.sqlite"
        with sqlite3.connect(self.account_path) as db:
            db.executescript("""CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,hash TEXT NOT NULL,verified_at INTEGER,created_at INTEGER NOT NULL,disabled INTEGER NOT NULL DEFAULT 0);
              CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES accounts(id),expires_at INTEGER NOT NULL);
              INSERT INTO accounts VALUES('customer','customer@example.invalid','original-salt','original-hash',1,1,0);""")
        self.activity_path = self.root / "tadazz-activity.sqlite"
        with sqlite3.connect(self.activity_path) as db:
            db.executescript("""CREATE TABLE activity_events(sequence INTEGER PRIMARY KEY,event_id TEXT UNIQUE,name TEXT,tenant_id TEXT,account_id TEXT,actor_class TEXT,environment TEXT,mode TEXT,payload TEXT);
              CREATE TABLE activity_outbox(event_id TEXT,payload TEXT,accepted_at INTEGER);
              CREATE TABLE activity_daily(day TEXT,name TEXT,actor_class TEXT,environment TEXT,mode TEXT,count INTEGER,PRIMARY KEY(day,name,actor_class,environment,mode));
              CREATE TABLE activity_metrics(key TEXT PRIMARY KEY,value INTEGER);
              INSERT INTO activity_metrics VALUES('duplicate',0);""")
        self.activity_path.chmod(0o600)
        self.subject = fixture.ProductionFixture.__new__(fixture.ProductionFixture)
        self.subject.root, self.subject.db_path = self.root, self.account_path
        self.subject.container, self.subject.image, self.subject.receipt_sha = "a" * 64, "sha256:" + "b" * 64, "c" * 64
        self.subject.env = {
            "TADAZZ_ACTIVITY_ENABLED": "true", "TADAZZ_ACTIVITY_ENVIRONMENT": "production",
            "TADAZZ_ACTIVITY_ADMINS": fixture.OWNER + "," + fixture.QA_ADMIN,
            "TADAZZ_ACTIVITY_GLOBAL_ADMINS": fixture.OWNER, "TADAZZ_ACTIVITY_STAFF_ACCOUNTS": fixture.OWNER,
            "TADAZZ_ACTIVITY_TEST_ACCOUNTS": fixture.QA_ADMIN + "," + fixture.QA_MANAGER,
            "TADAZZ_ACCOUNTS_ENABLED": "true", "JWT_SECRET": "synthetic-only-session-secret-for-testing",
            "TADAZZ_ACTIVITY_HMAC_KEY": "synthetic-only-privacy-secret-for-testing",
            "TADAZZ_ACTIVITY_RELEASE_REVISION": "synthetic-v4",
        }
        self.subject.create(with_manager=True)
        _, self.tokens = phase2.private_credentials(self.subject)
        self.client = SyntheticHttp(self.subject, self.tokens)

    def tearDown(self):
        self.temp.cleanup()

    def test_complete_phase2_single_observation_duplicate_private_aggregate_receipt(self):
        result = phase2.PhaseTwo(self.subject, self.client).run()
        self.assertTrue(all(result["checks"].values()))
        self.assertEqual(result["persistedSyntheticPageObservations"], 1)
        self.assertEqual(result["privacy"]["checked"], 1)
        self.assertFalse(result["geography"]["independentCountryAccuracyAsserted"])
        self.assertEqual([method for method, path in self.client.calls if method != "GET"], ["DELETE", "POST", "POST", "POST", "DELETE", "POST"])
        with sqlite3.connect(self.account_path) as db:
            self.assertEqual(db.execute("SELECT disabled FROM accounts WHERE id=?", (fixture.QA_ADMIN,)).fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT count(*) FROM sessions").fetchone()[0], 2)
        rendered = json.dumps(result)
        for value in [*self.tokens.values(), self.client.cookie, self.client.cookie_id, "customer@example.invalid"]:
            self.assertNotIn(value, rendered)

    def test_database_connection_cannot_write_and_rejects_public_file(self):
        database = phase2.ReadOnlyActivity(self.activity_path)
        with self.assertRaises(sqlite3.OperationalError):
            database.query("INSERT INTO activity_metrics VALUES('forbidden',1)")
        database.close()
        self.activity_path.chmod(0o644)
        with self.assertRaises(phase2.VerificationError): phase2.ReadOnlyActivity(self.activity_path)

    def test_readonly_privacy_scan_fails_on_pii_key_without_returning_row(self):
        with sqlite3.connect(self.activity_path) as db:
            db.execute("INSERT INTO activity_events(event_id,payload) VALUES('synthetic',?)", (json.dumps({"metadata": {"email": "synthetic@example.invalid"}}),))
        database = phase2.ReadOnlyActivity(self.activity_path)
        try:
            with self.assertRaisesRegex(phase2.VerificationError, "bounded-privacy-scan-failed"):
                database.privacy(list(self.tokens.values()))
        finally:
            database.close()

    def test_transport_rejects_business_routes_and_non_page_writes_before_network(self):
        transport = phase2.Transport()
        invalid = [
            ("/api/activity/privacy/erase", {"method": "POST", "body": {}}),
            ("/api/accounts/me", {"method": "DELETE"}),
            ("https://elsewhere.invalid/api/activity/events", {}),
            ("//elsewhere.invalid/api/activity/events", {}),
            (phase2.COLLECT, {"method": "POST", "body": {"schemaVersion": 1, "consent": "granted", "events": [{"eventId": str(uuid.uuid4()), "occurredAt": phase2.iso(time.time()), "name": "checkout.succeeded", "metadata": {"pageKey": "studio"}}]}}),
        ]
        with patch.object(transport.opener, "open", side_effect=AssertionError("Network must not be used")):
            for target, kwargs in invalid:
                with self.subTest(target=target), self.assertRaises(phase2.VerificationError):
                    transport.request(target, **kwargs)
        self.assertIsNone(phase2.NoRedirect().redirect_request(None, None, 302, None, None, "https://elsewhere.invalid"))

    def test_fixture_private_token_or_expiry_changes_fail_closed(self):
        path = self.root / fixture.TOKEN_NAMES[fixture.QA_ADMIN]
        original = path.read_bytes()
        path.write_text("not-the-owned-credential")
        with self.assertRaisesRegex(phase2.VerificationError, "credential-ownership-mismatch"):
            phase2.private_credentials(self.subject)
        path.write_bytes(original)
        _, state = self.subject.load_state()
        with patch.object(phase2.time, "time", return_value=state["records"][0]["expiresAt"] - 60):
            with self.assertRaisesRegex(phase2.VerificationError, "fixture-expiring-or-overlong"):
                phase2.private_credentials(self.subject)

    def test_server_actor_misclassification_fails_and_clears_optional_cookie(self):
        self.client.bad_actor = True
        verifier = phase2.PhaseTwo(self.subject, self.client)
        with self.assertRaises(phase2.VerificationError): verifier.run()
        self.assertIsNone(verifier.cookie)
        self.assertEqual(self.client.calls[-1], ("DELETE", phase2.COLLECT))

    def test_untrusted_country_or_raw_session_cannot_be_success(self):
        result = phase2.PhaseTwo(self.subject, self.client).run()
        self.assertEqual(result["geography"]["observedSource"], "local_geoip")
        with sqlite3.connect(self.activity_path) as db:
            event = json.loads(db.execute("SELECT payload FROM activity_events").fetchone()[0])
        for change in [{"countrySource": "trusted_edge"}, {"sessionId": self.client.cookie_id}, {"metadata": {"pageKey": "studio", "email": "synthetic@example.invalid"}}]:
            with self.subTest(change=change), self.assertRaises(phase2.VerificationError):
                phase2.verify_observation({**event, **change}, event["eventId"], event["sessionId"], "synthetic-v4")

    def test_failure_receipt_never_logs_raw_exception_credentials(self):
        output = io.StringIO()
        argv = ["production-phase2.py", "--release-dir", str(self.root), "--expected-container", self.subject.container, "--expected-image", self.subject.image]
        sensitive = "synthetic-private-token-should-never-be-printed"
        with patch.object(phase2.sys, "argv", argv), patch.object(fixture, "ProductionFixture", return_value=self.subject), \
             patch.object(phase2.Path, "open", return_value=io.StringIO()), patch.object(phase2.fcntl, "flock"), \
             patch.object(phase2.PhaseTwo, "run", side_effect=ValueError(sensitive)), contextlib.redirect_stdout(output):
            code = phase2.main()
        self.assertEqual(code, 1)
        self.assertNotIn(sensitive, output.getvalue())
        receipt = json.loads(fixture.private_read(self.root / phase2.RECEIPT))
        self.assertFalse(receipt["success"])
        self.assertEqual(receipt["error"], "ValueError")


if __name__ == "__main__":
    unittest.main()
