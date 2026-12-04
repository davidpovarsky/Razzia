#!/usr/bin/env python3
"""Issue a new bounded QA session only for the two proven, disabled fixtures.

Used after the corrective startup release to verify non-expiry revocation.
No email, password, customer, billing or game operation is performed. Original
fixture ownership and the successful stopped repair are mandatory inputs.
"""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import time
import uuid

sys.dont_write_bytecode = True
FIXTURE_SHA = "d8b82e6bad9e556cdfa8694aa97938da40a2ae403400da2d52bf53ce57d180df"


def need(value, message):
    if not value:
        raise RuntimeError(message)


def load_fixture(path):
    need(hashlib.sha256(path.read_bytes()).hexdigest() == FIXTURE_SHA, "Reviewed fixture helper differs")
    spec = importlib.util.spec_from_file_location("renew_owned_fixture", path)
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


def renew_existing_fixtures(module, db, records):
    """One transaction; only previously owned disabled accounts can be used."""
    need([record["accountId"] for record in records] == [module.QA_ADMIN, module.QA_MANAGER],
         "Only the original two QA identities can be renewed")
    db.execute("BEGIN IMMEDIATE")
    try:
        before = module.unrelated_digest(db, records)
        for record in records:
            row = db.execute("SELECT * FROM accounts WHERE id=?", (record["accountId"],)).fetchone()
            need(row is not None and module.row_digest(row) == record["accountDigest"] and row["disabled"] == 1,
                 "Proven fixture is not disabled or its ownership changed")
            need(not db.execute("SELECT 1 FROM sessions WHERE user_id=? OR id=?",
                                (record["accountId"], record["sessionId"])).fetchone(),
                 "Existing fixture or colliding session prevents renewal")
        for record in records:
            db.execute("UPDATE accounts SET disabled=0 WHERE id=? AND disabled=1", (record["accountId"],))
            db.execute("INSERT INTO sessions(id,user_id,expires_at) VALUES(?,?,?)",
                       (record["sessionId"], record["accountId"], record["expiresAt"] * 1000))
        need(module.unrelated_digest(db, records) == before, "Unrelated account/session rows changed during renewal")
        db.commit()
        return before
    except BaseException:
        db.rollback()
        raise


def renew(root, previous_root, expected_container, expected_image, ttl_seconds=1800):
    need(900 <= ttl_seconds <= 3600, "QA lifetime must be 15 to 60 minutes")
    root, previous_root = Path(root), Path(previous_root)
    need(root.resolve() != previous_root.resolve() and not previous_root.is_symlink(), "Distinct owned release directories required")
    module = load_fixture(root / "production-fixture.py")
    fixture = module.ProductionFixture(root, expected_container, expected_image)
    module.verify_policy(fixture.env, [module.QA_ADMIN, module.QA_MANAGER])
    old_raw = module.private_read(previous_root / module.STATE)
    old = json.loads(old_raw)
    previous_receipt_raw = module.private_read(previous_root / "deployment-result.json")
    previous_receipt = json.loads(previous_receipt_raw)
    need(old.get("schemaVersion") == 1 and old.get("state") in ("revoked_unverified", "cleaned")
         and old.get("deploymentReceiptSha256") == module.sha(previous_receipt_raw)
         and previous_receipt.get("success") is True
         and old.get("container") == previous_receipt.get("container")
         and old.get("image") == previous_receipt.get("image")
         and old.get("cleanupCustomerRowsPreserved") is True, "Previous fixture provenance differs")
    old_records = old.get("records", [])
    need([record.get("accountId") for record in old_records] == [module.QA_ADMIN, module.QA_MANAGER],
         "Previous fixture identities differ")
    repair = json.loads(module.private_read(root / "account-wal-repair.json"))
    need(repair.get("success") is True and repair.get("previousContainer") == old["container"]
         and all(repair.get(key) is True for key in ("allNonFixtureTablesPreserved", "fixtureAccountsDisabled",
             "fixtureSessionsRemoved", "oldNativeProcessStoppedBeforeMutation"))
         and repair.get("databaseReplacedOrRestored") is False, "Stopped owned-fixture repair is not verified")
    for name in (module.STATE, module.MANIFEST, *module.TOKEN_NAMES.values()):
        need(not (root / name).exists() and not (root / name).is_symlink(), "New fixture outputs already exist; inspect before retry")
    now = int(time.time())
    records, tokens = [], []
    for prior in old_records:
        account_id, session_id = prior["accountId"], str(uuid.uuid4())
        token = (module.native_jwt(account_id, session_id, now, now + ttl_seconds, fixture.env.get("JWT_SECRET")) + "\n").encode()
        records.append({"accountId": account_id, "email": prior["email"], "accountDigest": prior["accountDigest"],
                        "sessionId": session_id, "issuedAt": now, "expiresAt": now + ttl_seconds,
                        "tokenName": module.TOKEN_NAMES[account_id], "tokenSha256": module.sha(token)})
        tokens.append(token)
    state = {"schemaVersion": 1, "state": "prepared", "transaction": uuid.uuid4().hex,
             "container": expected_container, "image": expected_image, "deploymentReceiptSha256": fixture.receipt_sha,
             "records": records, "createdAt": now, "noEmailPaymentOrGameOperation": True,
             "previousOwnershipStateSha256": module.sha(old_raw), "renewedPreviouslyOwnedDisabledFixtures": True}
    module.private_create(root / module.STATE, state)
    for record, token in zip(records, tokens, strict=True):
        module.private_create(root / record["tokenName"], token)
    module.private_create(root / module.MANIFEST, {"schemaVersion": 1, "accountId": module.QA_ADMIN,
        "expectedEmail": records[0]["email"], "tokenFile": str(root / module.TOKEN_NAMES[module.QA_ADMIN]),
        "expectedEnvironment": "production", "foreignTenantId": module.OWNER, "expiresAt": now + ttl_seconds,
        "ordinaryAccountId": module.QA_MANAGER, "ordinaryTokenFile": str(root / module.TOKEN_NAMES[module.QA_MANAGER])})
    db = module.database(fixture.db_path)
    try:
        preserved = renew_existing_fixtures(module, db, records)
    finally:
        db.close()
    previous = module.private_read(root / module.STATE)
    state.update(state="active", customerRowsPreserved=True, originalRowDigests=preserved)
    module.replace_state(root / module.STATE, previous, state)
    # Real HTTP acceptance must precede any UI work. No token is printed.
    need(module.http_status(tokens[0].decode().strip(), "/api/accounts/me") == 200
         and module.http_status(tokens[0].decode().strip(), "/api/activity/capabilities") == 200
         and module.http_status(tokens[1].decode().strip(), "/api/accounts/me") == 200
         and module.http_status(tokens[1].decode().strip(), "/api/activity/capabilities") == 403,
         "Renewed actual HTTP identity/RBAC acceptance failed; cleanup required")
    return {"state": "active", "accountIds": [record["accountId"] for record in records], "sessions": 2,
            "expiresAt": now + ttl_seconds, "fixtureFile": str(root / module.MANIFEST),
            "customerRowsPreserved": True, "renewedOnlyProvenDisabledFixtures": True, "actualHttpVerified": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release-dir", required=True)
    parser.add_argument("--previous-release-dir", required=True)
    parser.add_argument("--expected-container", required=True)
    parser.add_argument("--expected-image", required=True)
    parser.add_argument("--ttl-seconds", type=int, default=1800)
    args = parser.parse_args()
    os.umask(0o077)
    with Path("/var/lock/tadazz-release.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        print(json.dumps(renew(args.release_dir, args.previous_release_dir, args.expected_container, args.expected_image,
                               args.ttl_seconds)), flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error) if isinstance(error, RuntimeError) else type(error).__name__}),
              file=sys.stderr, flush=True)
        sys.exit(1)
