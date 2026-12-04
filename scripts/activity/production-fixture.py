#!/usr/bin/env python3
"""Bounded, revocable QA identities for an already-qualified Tadazz production release.

No email, checkout, entitlement or game operation. Tokens and existing secrets
never enter stdout. Execute as root on the deployment host, after activation.
"""
from __future__ import annotations

import argparse
import base64
import fcntl
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

sys.dont_write_bytecode = True
OWNER = "98d7b2c2-816a-4891-81d1-70594313475d"
QA_ADMIN = "f29cae0c-7a1b-4c6e-9f1d-20ae630b9d42"
QA_MANAGER = "2adf83a9-077e-41d6-a617-c6c6db9d8406"
STATE = "production-fixture-state.private.json"
MANIFEST = "production-fixture.private.json"
TOKEN_NAMES = {QA_ADMIN: "production-fixture-admin.token", QA_MANAGER: "production-fixture-manager.token"}
ACCOUNT_COLUMNS = ("id", "email", "salt", "hash", "verified_at", "created_at", "disabled")
SESSION_COLUMNS = ("id", "user_id", "expires_at")


def need(value, message):
    if not value:
        raise RuntimeError(message)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def sha(value):
    return hashlib.sha256(value).hexdigest()


def private_read(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as handle:
        info = os.fstat(handle.fileno())
        need(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.geteuid()
             and stat.S_IMODE(info.st_mode) == 0o600 and info.st_size <= 131072,
             "Fixture input must be a private owned regular file")
        return handle.read()


def private_create(path, value):
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as handle:
        handle.write(value if isinstance(value, bytes) else canonical(value))
        handle.flush()
        os.fsync(handle.fileno())


def replace_state(path, previous, value):
    need(private_read(path) == previous, "Fixture state changed concurrently")
    temporary = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
    private_create(temporary, value)
    try:
        need(private_read(path) == previous, "Fixture state changed before replacement")
        os.replace(temporary, path)
        fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    finally:
        if temporary.exists():
            temporary.unlink()


def native_jwt(account_id, session_id, issued, expires, secret):
    need(account_id in TOKEN_NAMES and re.fullmatch(r"[a-f0-9-]{36}", session_id), "Fixture token identity differs")
    need(isinstance(secret, str) and len(secret) >= 32, "Existing JWT signing configuration unavailable")
    encoded = lambda value: base64.urlsafe_b64encode(canonical(value)).rstrip(b"=")
    header = encoded({"alg": "HS256", "typ": "JWT"})
    payload = encoded({"sub": account_id, "sid": session_id, "role": "manager", "iat": issued, "exp": expires})
    message = header + b"." + payload
    signature = base64.urlsafe_b64encode(hmac.new(secret.encode(), message, hashlib.sha256).digest()).rstrip(b"=")
    return (message + b"." + signature).decode()


def csv_set(value):
    return {part.strip() for part in value.split(",") if part.strip()}


def verify_policy(env, account_ids):
    need(env.get("TADAZZ_ACTIVITY_ENABLED") == "true" and env.get("TADAZZ_ACTIVITY_ENVIRONMENT") == "production",
         "Production activity runtime is not enabled")
    need(csv_set(env.get("TADAZZ_ACTIVITY_ADMINS", "")) == {OWNER, QA_ADMIN}, "Scoped QA administrator policy differs")
    need(csv_set(env.get("TADAZZ_ACTIVITY_GLOBAL_ADMINS", "")) == {OWNER}
         and csv_set(env.get("TADAZZ_ACTIVITY_STAFF_ACCOUNTS", "")) == {OWNER}, "Genuine global/staff administrator changed")
    need(set(account_ids) <= csv_set(env.get("TADAZZ_ACTIVITY_TEST_ACCOUNTS", ""))
         and not set(account_ids) & csv_set(env.get("TADAZZ_ACTIVITY_DEVELOPER_ACCOUNTS", "")),
         "Every fixture must be explicitly automated_test")
    delegated = json.loads(env.get("TADAZZ_ACTIVITY_ADMIN_TENANTS", "{}"))
    need(delegated in ({}, {QA_ADMIN: [QA_ADMIN]}), "QA administrator has unexpected tenant access")
    need(env.get("TADAZZ_ACCOUNTS_ENABLED") == "true", "Native revocable accounts are disabled")


def database(path):
    info = path.lstat()
    need(stat.S_ISREG(info.st_mode) and not path.is_symlink(), "Native account database missing or linked")
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=rw", uri=True, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    for table, columns in [("accounts", ACCOUNT_COLUMNS), ("sessions", SESSION_COLUMNS)]:
        existing = {row[1] for row in db.execute("PRAGMA table_info(" + table + ")")}
        need(set(columns) <= existing, "Native account/session schema differs")
    need(not db.execute("SELECT 1 FROM sqlite_master WHERE type='trigger' AND tbl_name IN ('accounts','sessions')").fetchone(),
         "Unexpected account/session trigger requires separate review")
    return db


def row_digest(row):
    return sha(canonical({key: row[key] for key in ACCOUNT_COLUMNS if key != "disabled"}))


def unrelated_digest(db, records):
    accounts = [record["accountId"] for record in records]
    sessions = [record["sessionId"] for record in records]
    result = {}
    for table, key, omitted in [("accounts", "id", accounts), ("sessions", "id", sessions)]:
        query = "SELECT * FROM " + table + " WHERE " + key + " NOT IN (" + ",".join("?" for _ in omitted) + ") ORDER BY " + key
        rows = [dict(row) for row in db.execute(query, omitted)]
        result[table] = {"rows": len(rows), "sha256": sha(canonical(rows))}
    return result


def insert_fixtures(db, prepared_rows, records):
    db.execute("BEGIN IMMEDIATE")
    try:
        before = unrelated_digest(db, records)
        for row, record in zip(prepared_rows, records, strict=True):
            need(not db.execute("SELECT 1 FROM accounts WHERE id=? OR email=?", (row["id"], row["email"])).fetchone(),
                 "Fixture account or email already exists; refusing adoption")
            need(not db.execute("SELECT 1 FROM sessions WHERE id=? OR user_id=?", (record["sessionId"], record["accountId"])).fetchone(),
                 "Fixture session identity already exists; refusing adoption")
        for row, record in zip(prepared_rows, records, strict=True):
            db.execute("INSERT INTO accounts(id,email,salt,hash,verified_at,created_at,disabled) VALUES(?,?,?,?,?,?,?)",
                       tuple(row[key] for key in ACCOUNT_COLUMNS))
            db.execute("INSERT INTO sessions(id,user_id,expires_at) VALUES(?,?,?)",
                       (record["sessionId"], record["accountId"], record["expiresAt"] * 1000))
        need(unrelated_digest(db, records) == before, "Unrelated account/session rows changed")
        db.commit()
        return before
    except BaseException:
        db.rollback()
        raise


def revoke_fixtures(db, records):
    db.execute("BEGIN IMMEDIATE")
    try:
        before = unrelated_digest(db, records)
        for record in records:
            row = db.execute("SELECT * FROM accounts WHERE id=?", (record["accountId"],)).fetchone()
            if row is not None:
                need(row_digest(row) == record["accountDigest"], "Fixture account ownership changed; no unrelated account mutation")
            session = db.execute("SELECT * FROM sessions WHERE id=?", (record["sessionId"],)).fetchone()
            if session is not None:
                need(session["user_id"] == record["accountId"] and session["expires_at"] == record["expiresAt"] * 1000,
                     "Fixture session ownership changed")
        for record in records:
            db.execute("DELETE FROM sessions WHERE id=? AND user_id=? AND expires_at=?",
                       (record["sessionId"], record["accountId"], record["expiresAt"] * 1000))
            db.execute("UPDATE accounts SET disabled=1 WHERE id=?", (record["accountId"],))
        need(unrelated_digest(db, records) == before, "Unrelated account/session rows changed during cleanup")
        for record in records:
            row = db.execute("SELECT disabled FROM accounts WHERE id=?", (record["accountId"],)).fetchone()
            need(row is None or row["disabled"] == 1, "Fixture account was not disabled")
            need(not db.execute("SELECT 1 FROM sessions WHERE id=?", (record["sessionId"],)).fetchone(), "Owned fixture session remains")
        db.commit()
        return before
    except BaseException:
        db.rollback()
        raise


def http_status(token, path):
    need(path in {"/api/accounts/me", "/api/activity/capabilities"}, "Unexpected fixture verification endpoint")
    request = urllib.request.Request("http://127.0.0.1:3000" + path,
                                     headers={"Host": "tadazz.com", "Authorization": "Bearer " + token})
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            response.read(8192)
            return response.status
    except urllib.error.HTTPError as response:
        response.read(8192)
        return response.code


class ProductionFixture:
    def __init__(self, root, expected_container, expected_image):
        need(os.geteuid() == 0, "Production fixture operations require root on the deployment host")
        supplied = Path(root)
        need(not supplied.is_symlink(), "Release directory must not be linked")
        self.root = supplied.resolve(strict=True)
        info = self.root.stat()
        need(self.root.is_dir() and info.st_uid == 0 and stat.S_IMODE(info.st_mode) == 0o700,
             "Release directory must be root-owned and private")
        need(re.fullmatch(r"[a-f0-9]{64}", expected_container)
             and re.fullmatch(r"sha256:[a-f0-9]{64}", expected_image), "Exact runtime identity required")
        receipt_bytes = private_read(self.root / "deployment-result.json")
        receipt = json.loads(receipt_bytes)
        need(receipt.get("success") is True and receipt.get("container") == expected_container and receipt.get("image") == expected_image
             and all(receipt.get(key) is True for key in ["sourceRowsUnchanged", "customerFilesUnchanged", "admissionResumed", "gateCleanupVerified"]),
             "Successful exact release and row-preservation receipt required")
        command = subprocess.run(["docker", "inspect", expected_container], capture_output=True, text=True, timeout=10)
        need(command.returncode == 0, "Unable to inspect exact production runtime")
        live = json.loads(command.stdout)[0]
        need(live["Id"] == expected_container and live["Image"] == expected_image and live["State"]["Running"]
             and live["Name"] == "/tadazz", "Exact production runtime is not live")
        mounts = live["Mounts"]
        need(len(mounts) == 1 and mounts[0]["Type"] == "bind" and mounts[0]["Destination"] == "/app/config"
             and mounts[0]["RW"] is True, "Production configuration mount differs")
        config = Path(mounts[0]["Source"])
        need(not config.is_symlink() and config.is_dir(), "Configuration root is linked or missing")
        need(not (config / "tadazz-release-drain.json").exists(), "Another admission hold exists")
        self.db_path = config / "tadazz-accounts.sqlite"
        self.env = dict(value.split("=", 1) for value in live["Config"]["Env"])
        self.container = expected_container
        self.image = expected_image
        self.receipt_sha = sha(receipt_bytes)

    def load_state(self):
        raw = private_read(self.root / STATE)
        value = json.loads(raw)
        need(value.get("schemaVersion") == 1 and value.get("container") == self.container and value.get("image") == self.image
             and value.get("deploymentReceiptSha256") == self.receipt_sha, "Fixture state does not belong to this release")
        records = value.get("records")
        need(isinstance(records, list) and len(records) in (1, 2), "Invalid fixture ownership records")
        ids = [record.get("accountId") for record in records]
        need(ids in ([QA_ADMIN], [QA_ADMIN, QA_MANAGER]), "Unexpected fixture account identity")
        for record in records:
            need(record.get("tokenName") == TOKEN_NAMES[record["accountId"]]
                 and re.fullmatch(r"[a-f0-9-]{36}", record.get("sessionId", ""))
                 and re.fullmatch(r"[a-f0-9]{64}", record.get("accountDigest", ""))
                 and re.fullmatch(r"[a-f0-9]{64}", record.get("tokenSha256", ""))
                 and type(record.get("issuedAt")) is int and type(record.get("expiresAt")) is int,
                 "Malformed fixture ownership record")
        verify_policy(self.env, ids)
        return raw, value

    def create(self, with_manager=False, ttl_seconds=1800):
        need(900 <= ttl_seconds <= 3600, "Fixture lifetime must be 15 to 60 minutes")
        ids = [QA_ADMIN, *([QA_MANAGER] if with_manager else [])]
        verify_policy(self.env, ids)
        for name in [STATE, MANIFEST, *TOKEN_NAMES.values()]:
            need(not (self.root / name).exists() and not (self.root / name).is_symlink(), "Fixture output already exists; inspect status/cleanup first")
        now = int(time.time())
        rows, records, tokens = [], [], []
        for account_id in ids:
            row = {"id": account_id, "email": "activity-qa-" + account_id + "@example.invalid",
                   "salt": secrets.token_hex(16), "hash": secrets.token_hex(64),
                   "verified_at": now * 1000, "created_at": now * 1000, "disabled": 0}
            session_id = str(uuid.uuid4())
            token = native_jwt(account_id, session_id, now, now + ttl_seconds, self.env.get("JWT_SECRET"))
            rows.append(row)
            tokens.append((token + "\n").encode())
            records.append({"accountId": account_id, "email": row["email"], "accountDigest": row_digest(row),
                            "sessionId": session_id, "issuedAt": now, "expiresAt": now + ttl_seconds,
                            "tokenName": TOKEN_NAMES[account_id], "tokenSha256": sha(tokens[-1])})
        state = {"schemaVersion": 1, "state": "prepared", "transaction": uuid.uuid4().hex,
                 "container": self.container, "image": self.image, "deploymentReceiptSha256": self.receipt_sha,
                 "records": records, "createdAt": now, "noEmailPaymentOrGameOperation": True}
        # Intent precedes DB commit so cleanup can recover an uncertain response.
        private_create(self.root / STATE, state)
        for record, token in zip(records, tokens, strict=True):
            private_create(self.root / record["tokenName"], token)
        manifest = {"schemaVersion": 1, "accountId": QA_ADMIN, "expectedEmail": records[0]["email"],
                    "tokenFile": str(self.root / TOKEN_NAMES[QA_ADMIN]), "expectedEnvironment": "production",
                    "foreignTenantId": OWNER, "expiresAt": now + ttl_seconds}
        if with_manager:
            manifest.update(ordinaryAccountId=QA_MANAGER, ordinaryTokenFile=str(self.root / TOKEN_NAMES[QA_MANAGER]))
        private_create(self.root / MANIFEST, manifest)
        with database(self.db_path) as db:
            preserved = insert_fixtures(db, rows, records)
        previous = private_read(self.root / STATE)
        state.update(state="active", customerRowsPreserved=True, originalRowDigests=preserved)
        replace_state(self.root / STATE, previous, state)
        return {"state": "active", "accountIds": ids, "sessions": len(ids), "expiresAt": now + ttl_seconds,
                "fixtureFile": str(self.root / MANIFEST), "customerRowsPreserved": True}

    def cleanup(self):
        previous, state = self.load_state()
        records = state["records"]
        tokens = []
        for record in records:
            path = self.root / record["tokenName"]
            if path.exists():
                raw = private_read(path)
            else:
                # Deterministic reconstruction only of the SAME expired/revoked
                # claims, never a new or longer-lived credential.
                raw = (native_jwt(record["accountId"], record["sessionId"], record["issuedAt"], record["expiresAt"], self.env.get("JWT_SECRET")) + "\n").encode()
            need(sha(raw) == record["tokenSha256"], "Fixture token file ownership changed")
            tokens.append(raw.decode().strip())
        with database(self.db_path) as db:
            preserved = revoke_fixtures(db, records)
        state.update(state="revoked_unverified", revokedAt=int(time.time()), cleanupCustomerRowsPreserved=True, cleanupRowDigests=preserved)
        replace_state(self.root / STATE, previous, state)
        previous = private_read(self.root / STATE)
        for token in tokens:
            for path in ["/api/accounts/me", "/api/activity/capabilities"]:
                need(http_status(token, path) == 401, "Revoked fixture JWT was not rejected by actual HTTP")
        for record in records:
            path = self.root / record["tokenName"]
            if path.exists():
                need(sha(private_read(path)) == record["tokenSha256"], "Fixture token changed before removal")
                path.unlink()
        manifest = self.root / MANIFEST
        if manifest.exists():
            value = json.loads(private_read(manifest))
            need(value.get("accountId") == QA_ADMIN and value.get("tokenFile") == str(self.root / TOKEN_NAMES[QA_ADMIN]), "Fixture manifest ownership changed")
            manifest.unlink()
        state.update(state="cleaned", tokensRemoved=True, actualHttpRevocationVerified=True, finishedAt=int(time.time()))
        replace_state(self.root / STATE, previous, state)
        return {"state": "cleaned", "accountIds": [r["accountId"] for r in records], "ownedSessionsRemoved": True,
                "fixtureAccountsDisabled": True, "customerRowsPreserved": True, "actualHttp401Verified": True, "tokenFilesRemoved": True}

    def status(self):
        if not (self.root / STATE).exists():
            return {"state": "not-created"}
        _, state = self.load_state()
        result = []
        with database(self.db_path) as db:
            for record in state["records"]:
                row = db.execute("SELECT * FROM accounts WHERE id=?", (record["accountId"],)).fetchone()
                session = db.execute("SELECT * FROM sessions WHERE id=?", (record["sessionId"],)).fetchone()
                result.append({"accountId": record["accountId"], "exists": row is not None,
                               "owned": row is not None and row_digest(row) == record["accountDigest"],
                               "disabled": bool(row["disabled"]) if row else None,
                               "ownedSessionPresent": bool(session and session["user_id"] == record["accountId"]),
                               "expiresAt": record["expiresAt"]})
        return {"state": state["state"], "accounts": result, "actualHttpRevocationVerified": state.get("actualHttpRevocationVerified", False)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=["create", "cleanup", "status"])
    parser.add_argument("--release-dir", required=True)
    parser.add_argument("--expected-container", required=True)
    parser.add_argument("--expected-image", required=True)
    parser.add_argument("--with-ordinary-manager", action="store_true")
    parser.add_argument("--ttl-seconds", type=int, default=1800)
    args = parser.parse_args()
    os.umask(0o077)
    with Path("/var/lock/tadazz-release.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        fixture = ProductionFixture(args.release_dir, args.expected_container, args.expected_image)
        result = fixture.create(args.with_ordinary_manager, args.ttl_seconds) if args.operation == "create" else getattr(fixture, args.operation)()
    print(json.dumps(result), flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Do not expose subprocess output, JWT values, SQLite rows or secrets.
        code = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        print(json.dumps({"ok": False, "error": code}), file=sys.stderr, flush=True)
        sys.exit(1)
