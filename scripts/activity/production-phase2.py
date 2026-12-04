#!/usr/bin/env python3
"""Root-owned production QA after activation and browser acceptance.

Only consent DELETE and one synthetic page observation (retried once) may write.
Native account-session revocation remains production-fixture.py cleanup's job.
No credentials, cookies, response bodies or customer rows enter the receipt.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import fcntl
import hashlib
import hmac
from http.cookies import SimpleCookie
import importlib.util
import json
import os
from pathlib import Path
import re
import sqlite3
import ssl
import stat
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("activity_production_fixture", Path(__file__).with_name("production-fixture.py"))
fixture = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(fixture)
BASE = "https://tadazz.com"
COLLECT = "/api/activity/collect"
COOKIE = "tadazz_activity_session"
RECEIPT = "production-phase2-result.private.json"
READ_PATHS = {"/api/accounts/me", COLLECT, *["/api/activity/" + value for value in ["capabilities", "events", "overview", "health"]]}
EVENT_KEYS = {"schemaVersion", "eventId", "sequence", "name", "occurredAt", "receivedAt", "source", "evidence", "outcome", "tenantId", "accountId", "clientId", "quizId", "roomId", "sessionId", "correlationId", "actorClass", "environment", "appVersion", "mode", "countryCode", "countrySource", "device", "browser", "metadata"}


class VerificationError(RuntimeError):
    pass


def check(value, code):
    if not value:
        raise VerificationError(code)


def iso(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Transport:
    def __init__(self):
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}),
            urllib.request.HTTPSHandler(context=ssl.create_default_context()), NoRedirect())

    def request(self, path, token=None, *, method="GET", body=None, cookie=None):
        parsed = urllib.parse.urlsplit(path)
        check(not parsed.scheme and not parsed.netloc and not parsed.fragment and len(path) <= 2048,
              "request-target-invalid")
        check((method == "GET" and parsed.path in READ_PATHS and body is None)
              or (method in {"POST", "DELETE"} and path == COLLECT), "write-route-forbidden")
        check(method != "POST" or (isinstance(body, dict) and set(body) <= {"schemaVersion", "consent", "events"}
              and body.get("schemaVersion") == 1 and body.get("consent") in {"granted", "denied"}
              and isinstance(body.get("events"), list) and len(body["events"]) == 1
              and set(body["events"][0]) == {"eventId", "occurredAt", "name", "metadata"}
              and body["events"][0]["name"] == "page.viewed"
              and body["events"][0]["metadata"] == {"pageKey": "studio"}), "page-observation-only")
        check(method != "DELETE" or body is None, "delete-body-forbidden")
        headers = {"Accept": "application/json", "User-Agent": "Tadazz-Activity-Production-QA/1"}
        if token:
            check(isinstance(token, str) and re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", token), "token-format-invalid")
            headers["Authorization"] = "Bearer " + token
        if method != "GET":
            headers["Origin"] = BASE
        if cookie:
            check(re.fullmatch(r"[a-f0-9-]{36}\.\d{13}\.[a-f0-9]{64}", cookie), "cookie-format-invalid")
            headers["Cookie"] = COOKIE + "=" + cookie
        raw = fixture.canonical(body) if body is not None else None
        if raw is not None:
            check(len(raw) <= 1024, "observation-too-large")
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(BASE + path, data=raw, headers=headers, method=method)
        try:
            response = self.opener.open(request, timeout=5)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            raw = response.read(262145)
            check(len(raw) <= 262144, "response-too-large")
            check("application/json" in response.headers.get("Content-Type", ""), "response-not-json")
            return response.status, response.headers.get_all("Set-Cookie", []), json.loads(raw)


def private_credentials(subject):
    _, state = subject.load_state()
    check(state.get("state") == "active" and state.get("customerRowsPreserved") is True, "fixture-not-active")
    check([record["accountId"] for record in state["records"]] == [fixture.QA_ADMIN, fixture.QA_MANAGER], "ordinary-fixture-required")
    manifest = json.loads(fixture.private_read(subject.root / fixture.MANIFEST))
    check(manifest.get("schemaVersion") == 1 and manifest.get("accountId") == fixture.QA_ADMIN
          and manifest.get("ordinaryAccountId") == fixture.QA_MANAGER
          and manifest.get("foreignTenantId") == fixture.OWNER
          and manifest.get("expectedEnvironment") == "production", "fixture-manifest-mismatch")
    tokens = {}
    for record, field in zip(state["records"], ["tokenFile", "ordinaryTokenFile"], strict=True):
        path = subject.root / record["tokenName"]
        check(manifest.get(field) == str(path), "credential-path-mismatch")
        check(120 < record["expiresAt"] - time.time() <= 3600, "fixture-expiring-or-overlong")
        raw = fixture.private_read(path)
        check(fixture.sha(raw) == record["tokenSha256"], "credential-ownership-mismatch")
        token = raw.decode("ascii").strip()
        expected = fixture.native_jwt(record["accountId"], record["sessionId"], record["issuedAt"], record["expiresAt"], subject.env.get("JWT_SECRET"))
        check(hmac.compare_digest(token, expected), "credential-claims-mismatch")
        tokens[record["accountId"]] = token
    return state, tokens


class ReadOnlyActivity:
    def __init__(self, path):
        info = path.lstat()
        check(stat.S_ISREG(info.st_mode) and not path.is_symlink() and stat.S_IMODE(info.st_mode) == 0o600,
              "activity-database-not-private")
        self.db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=0.25, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA query_only=ON")
        self.deadline = 0
        self.db.set_progress_handler(lambda: int(time.monotonic() > self.deadline), 1000)
        check(self.query("PRAGMA query_only")[0][0] == 1, "database-not-read-only")

    def query(self, sql, values=()):
        self.deadline = time.monotonic() + 2
        return self.db.execute(sql, values).fetchall()

    def close(self):
        self.db.close()

    def counts(self, event_id, denied_id, day):
        return dict(self.query("""SELECT
          (SELECT count(*) FROM activity_events WHERE event_id=?) events,
          (SELECT count(*) FROM activity_outbox WHERE event_id=?) pending,
          (SELECT count(*) FROM activity_events WHERE event_id=?)+(SELECT count(*) FROM activity_outbox WHERE event_id=?) denied,
          coalesce((SELECT count FROM activity_daily WHERE day=? AND name='page.viewed' AND actor_class='automated_test' AND environment='production' AND mode='unknown'),0) daily,
          coalesce((SELECT value FROM activity_metrics WHERE key='duplicate'),0) duplicates""",
          (event_id, event_id, denied_id, denied_id, day))[0])

    def observation(self, event_id):
        row = self.query("SELECT payload FROM activity_events WHERE event_id=? AND tenant_id=? AND account_id=?",
                         (event_id, fixture.QA_ADMIN, fixture.QA_ADMIN))
        check(len(row) == 1, "owned-observation-missing")
        return json.loads(row[0][0])

    def privacy(self, forbidden_values):
        # Bounded aggregate-only queries. No customer payload is returned to Python.
        sample = "WITH sample AS (SELECT payload FROM activity_events ORDER BY sequence DESC LIMIT 5000) "
        forbidden = "'ip','ipaddress','remote_ip','client_ip','remoteaddress','authorization','cookie','password','token','accesstoken','refreshtoken','email','phone','phonenumber','stack','message','useragent','query','url','path','requestbody','responsebody'"
        sql = sample + """SELECT count(*) checked,
          coalesce(sum(EXISTS(SELECT 1 FROM json_tree(sample.payload) WHERE lower(CAST(key AS TEXT)) IN (""" + forbidden + """))),0) prohibitedKeys,
          coalesce(sum(json_extract(payload,'$.sessionId') IS NOT NULL AND
            (json_type(payload,'$.sessionId')!='text' OR length(json_extract(payload,'$.sessionId'))!=64 OR json_extract(payload,'$.sessionId') GLOB '*[^a-f0-9]*')),0) invalidPseudonyms,
          coalesce(sum((json_extract(payload,'$.countryCode') IS NULL)!=(json_extract(payload,'$.countrySource')='unknown')),0) inconsistentCountry,
          coalesce(sum(json_extract(payload,'$.source')='browser' AND json_extract(payload,'$.evidence')!='browser_observed'),0) invalidBrowserEvidence
          FROM sample"""
        result = dict(self.query(sql)[0])
        check(all(result[key] == 0 for key in result if key != "checked"), "bounded-privacy-scan-failed")
        values = list(dict.fromkeys(value for value in forbidden_values if isinstance(value, str) and len(value) >= 16))
        predicate = " OR ".join("instr(payload,?)>0" for _ in values)
        check(values, "privacy-canaries-missing")
        result["rawCredentialMatches"] = self.query(sample + "SELECT count(*) FROM sample WHERE " + predicate, values)[0][0]
        pending_sample = "WITH sample AS (SELECT payload FROM activity_outbox ORDER BY accepted_at DESC LIMIT 1000) "
        result["pendingRawCredentialMatches"] = self.query(pending_sample + "SELECT count(*) FROM sample WHERE " + predicate, values)[0][0]
        check(result["rawCredentialMatches"] == 0 and result["pendingRawCredentialMatches"] == 0, "raw-credential-retained")
        result["missingDailyAggregates"] = self.query("""WITH sample AS (
          SELECT substr(json_extract(payload,'$.occurredAt'),1,10) day,name,actor_class,environment,coalesce(mode,'unknown') mode
          FROM activity_events ORDER BY sequence DESC LIMIT 5000), grouped AS (
          SELECT day,name,actor_class,environment,mode,count(*) n FROM sample GROUP BY day,name,actor_class,environment,mode)
          SELECT count(*) FROM grouped g LEFT JOIN activity_daily d USING(day,name,actor_class,environment,mode) WHERE d.count IS NULL OR d.count<g.n""")[0][0]
        check(result["missingDailyAggregates"] == 0, "daily-aggregate-missing")
        result["queryOnly"] = True
        result["maximumEventSample"] = 5000
        result["maximumPendingSample"] = 1000
        return result


def optional_cookie(headers, key):
    check(len(headers) == 1, "unexpected-cookie-count")
    cookies = SimpleCookie()
    cookies.load(headers[0])
    check(set(cookies) == {COOKIE}, "unexpected-cookie")
    value = cookies[COOKIE]
    check(value["secure"] and value["httponly"] and value["samesite"].lower() == "lax" and value["path"] == "/", "unsafe-optional-cookie")
    match = re.fullmatch(r"([a-f0-9-]{36})\.(\d{13})\.([a-f0-9]{64})", value.value)
    check(match and value["max-age"] == "1800", "invalid-optional-cookie")
    check(abs(time.time() * 1000 - int(match[2])) < 60_000, "optional-cookie-not-fresh")
    expected = hmac.new(key.encode(), ("activity-cookie-v1:" + match[1] + "." + match[2]).encode(), hashlib.sha256).hexdigest()
    check(hmac.compare_digest(expected, match[3]), "optional-cookie-signature")
    pseudonym = hmac.new(key.encode(), ("tadazz:activity:v1:session\0" + match[1]).encode(), hashlib.sha256).hexdigest()
    return value.value, match[1], pseudonym


def cleared(result):
    status, headers, body = result
    check(status == 200 and body == {"cleared": True} and len(headers) == 1, "consent-clear-failed")
    cookies = SimpleCookie()
    cookies.load(headers[0])
    check(set(cookies) == {COOKIE} and cookies[COOKIE]["max-age"] == "0", "consent-cookie-not-expired")


def verify_observation(event, event_id, pseudonym, revision):
    check(set(event) == EVENT_KEYS - {"sequence"} or set(event) == EVENT_KEYS, "unexpected-observation-fields")
    expected = {"schemaVersion": 1, "eventId": event_id, "name": "page.viewed", "source": "browser",
                "evidence": "browser_observed", "outcome": "observed", "tenantId": fixture.QA_ADMIN,
                "accountId": fixture.QA_ADMIN, "actorClass": "automated_test", "environment": "production",
                "sessionId": pseudonym, "appVersion": revision, "metadata": {"pageKey": "studio"},
                "clientId": None, "quizId": None, "roomId": None, "mode": None}
    check(all(event.get(key) == value for key, value in expected.items()), "trusted-observation-contract-failed")
    source, country = event.get("countrySource"), event.get("countryCode")
    check((source == "unknown" and country is None)
          or (source == "local_geoip" and isinstance(country, str) and re.fullmatch("[A-Z]{2}", country)), "country-provenance-invalid")
    return {"observedSource": source, "countryPresent": country is not None, "independentCountryAccuracyAsserted": False}


class PhaseTwo:
    def __init__(self, subject, client=None):
        self.subject = subject
        self.state, self.tokens = private_credentials(subject)
        self.client = client or Transport()
        self.stage = "prepared"
        self.checks = {}
        self.cookie = None

    def request(self, path, expected, *, token=None, method="GET", body=None, cookie=None):
        result = self.client.request(path, token, method=method, body=body, cookie=cookie)
        check(result[0] == expected, "unexpected-http-status")
        return result

    def run(self):
        admin, ordinary = self.tokens[fixture.QA_ADMIN], self.tokens[fixture.QA_MANAGER]
        db = None
        try:
            self.stage = "identity-and-authorization"
            for account, token in [(fixture.QA_ADMIN, admin), (fixture.QA_MANAGER, ordinary)]:
                body = self.request("/api/accounts/me", 200, token=token)[2]
                check(body.get("id") == account and body.get("verified") is True
                      and body.get("email") == "activity-qa-" + account + "@example.invalid", "qa-identity-mismatch")
            cap = self.request("/api/activity/capabilities", 200, token=admin)[2]
            check(cap.get("enabled") is True and cap.get("environment") == "production" and cap.get("scope") == "tenant"
                  and cap.get("role") == "activity_admin" and cap.get("tenantIds") == [fixture.QA_ADMIN]
                  and cap.get("browserTracking") == "consent_required", "scoped-capability-mismatch")
            for endpoint in ["capabilities", "overview"]:
                self.request("/api/activity/" + endpoint, 401)
                self.request("/api/activity/" + endpoint, 403, token=ordinary)
            self.request("/api/activity/health", 403, token=admin)
            for endpoint in ["events", "overview"]:
                self.request("/api/activity/" + endpoint + "?tenantId=" + fixture.OWNER, 403, token=admin)
            self.checks["scopedAdministratorAndDenials"] = True
            db = ReadOnlyActivity(self.subject.db_path.parent / "tadazz-activity.sqlite")
            self.stage = "consent-and-durable-idempotency"
            cleared(self.request(COLLECT, 200, token=admin, method="DELETE"))
            event_id, denied_id = str(uuid.uuid4()), str(uuid.uuid4())
            at = iso(time.time())
            event = {"eventId": event_id, "occurredAt": at, "name": "page.viewed", "metadata": {"pageKey": "studio"}}
            batch = {"schemaVersion": 1, "consent": "granted", "events": [event]}
            denied = {**batch, "consent": "denied", "events": [{**event, "eventId": denied_id}]}
            rejected = self.request(COLLECT, 400, token=admin, method="POST", body=denied)
            check(not rejected[1], "identifier-created-before-consent")
            baseline = db.counts(event_id, denied_id, at[:10])
            check(baseline["events"] == 0 and baseline["pending"] == 0 and baseline["denied"] == 0, "observation-identity-collision")
            accepted = self.request(COLLECT, 202, token=admin, method="POST", body=batch)
            check(accepted[2] == {"accepted": 1}, "observation-not-accepted")
            self.cookie, raw_cookie_id, pseudonym = optional_cookie(accepted[1], self.subject.env["TADAZZ_ACTIVITY_HMAC_KEY"])
            deadline = time.monotonic() + 8
            while True:
                first = db.counts(event_id, denied_id, at[:10])
                if first["events"] == 1 and first["pending"] == 0:
                    break
                check(time.monotonic() < deadline, "durable-drain-timeout")
                time.sleep(0.2)
            check(first["daily"] == baseline["daily"] + 1, "first-observation-aggregate-delta")
            repeated = self.request(COLLECT, 202, token=admin, method="POST", body=batch, cookie=self.cookie)
            check(repeated[2] == {"accepted": 1} and not repeated[1], "duplicate-retry-contract")
            second = db.counts(event_id, denied_id, at[:10])
            check(second["events"] == 1 and second["pending"] == 0 and second["denied"] == 0
                  and second["daily"] == first["daily"] and second["duplicates"] >= first["duplicates"] + 1,
                  "duplicate-changed-event-or-aggregate")
            self.checks["consentedDurableSingleEventAndAggregate"] = True
            self.stage = "scoped-readback-and-privacy"
            query = urllib.parse.urlencode({"actorClass": "automated_test", "environment": "production", "tenantId": fixture.QA_ADMIN,
                                           "name": "page.viewed", "source": "browser", "q": event_id, "limit": 5})
            page = self.request("/api/activity/events?" + query, 200, token=admin)[2]
            check(isinstance(page.get("items"), list) and len(page["items"]) == 1 and page.get("nextCursor") is None, "scoped-event-readback")
            revision = self.subject.env.get("TADAZZ_ACTIVITY_RELEASE_REVISION")
            check(isinstance(revision, str) and revision != "unknown" and bool(revision), "release-revision-missing")
            geo = verify_observation(page["items"][0], event_id, pseudonym, revision)
            check(verify_observation(db.observation(event_id), event_id, pseudonym, revision) == geo, "api-storage-contract-differs")
            overview = self.request("/api/activity/overview?" + query, 200, token=admin)[2]
            check(overview.get("events") == 1 and overview.get("uniqueSessions") == 1 and overview.get("uniqueVisitors") == 1
                  and overview.get("signups") == 0 and overview.get("gamesCreated") == 0 and overview.get("gamesStarted") == 0
                  and overview.get("revenue") == [], "scoped-overview-not-exact")
            defaults = self.request("/api/activity/events?" + urllib.parse.urlencode({"q": event_id}), 200, token=admin)[2]
            check(defaults.get("items") == [], "synthetic-event-in-customer-default")
            self.checks["scopedReadbackAndCustomerDefaultExclusion"] = True
            raw_cookie = self.cookie
            cleared(self.request(COLLECT, 200, token=admin, method="DELETE", cookie=self.cookie))
            self.cookie = None
            rejected = self.request(COLLECT, 400, token=admin, method="POST", body=denied)
            check(not rejected[1] and db.counts(event_id, denied_id, at[:10])["denied"] == 0, "collection-after-denial")
            self.checks["consentCookieClearedAndDeniedBatchRejected"] = True
            secrets = [*self.tokens.values(), *(record["sessionId"] for record in self.state["records"]),
                       self.subject.env.get("JWT_SECRET"), self.subject.env.get("TADAZZ_ACTIVITY_HMAC_KEY"), raw_cookie, raw_cookie_id]
            privacy = db.privacy(secrets)
            self.checks["boundedReadOnlyPrivacyAndAggregateChecks"] = True
            self.stage = "complete"
            return {"checks": self.checks, "persistedSyntheticPageObservations": 1, "duplicateAttempts": 1,
                    "privacy": privacy, "geography": geo, "databaseWriteOperations": 0,
                    "businessWriteRoutesAllowed": False, "nativeSessionRevocation": "run-production-fixture-cleanup"}
        finally:
            if db is not None:
                db.close()
            if self.cookie is not None:
                try:
                    cleared(self.client.request(COLLECT, admin, method="DELETE", cookie=self.cookie))
                    self.cookie = None
                except Exception:
                    self.checks["optionalCookieCleanupFailed"] = True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release-dir", required=True)
    parser.add_argument("--expected-container", required=True)
    parser.add_argument("--expected-image", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    with Path("/var/lock/tadazz-release.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        subject = fixture.ProductionFixture(args.release_dir, args.expected_container, args.expected_image)
        verifier = PhaseTwo(subject)
        receipt = {"schemaVersion": 1, "success": False, "stage": "prepared", "startedAt": int(time.time()),
                   "container": subject.container, "image": subject.image, "deploymentReceiptSha256": subject.receipt_sha}
        path = subject.root / RECEIPT
        fixture.private_create(path, receipt)
        previous = fixture.private_read(path)
        try:
            receipt.update(verifier.run(), success=True)
        except Exception as error:
            # Only local static verification codes are safe; never exception text.
            receipt.update(error=str(error) if type(error) is VerificationError else type(error).__name__, checks=verifier.checks)
        receipt.update(stage=verifier.stage, finishedAt=int(time.time()))
        fixture.replace_state(path, previous, receipt)
    print(json.dumps(receipt), flush=True)
    return 0 if receipt["success"] else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print(json.dumps({"success": False, "errorClass": type(error).__name__}), file=sys.stderr, flush=True)
        sys.exit(1)
