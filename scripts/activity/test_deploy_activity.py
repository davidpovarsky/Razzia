"""Release adapter safety checks using only synthetic temporary files/SQLite."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("activity_deploy", Path(__file__).with_name("deploy-activity.py"))
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


def policy():
    return {
        "TADAZZ_ACTIVITY_ENABLED": "true", "TADAZZ_ACTIVITY_BROWSER_ENABLED": "true",
        "TADAZZ_ACTIVITY_ENVIRONMENT": "production", "TADAZZ_ACTIVITY_ADMINS": release.OWNER,
        "TADAZZ_ACTIVITY_RELEASE_REVISION": "a" * 40,
        "TADAZZ_ACTIVITY_GLOBAL_ADMINS": release.OWNER, "TADAZZ_ACTIVITY_STAFF_ACCOUNTS": release.OWNER,
        "TADAZZ_ACTIVITY_TRUSTED_PROXIES": "127.0.0.1,::1", "TADAZZ_ACTIVITY_TRUSTED_IP_HEADER": "X-Tadazz-Client-IP",
        "TADAZZ_ACTIVITY_GEOIP_DATABASE": "/app/config/" + release.GEO_NAME,
    }


class AdapterTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix="activity-deploy-test-")
        self.root = Path(self.directory.name)

    def tearDown(self):
        self.directory.cleanup()

    def database(self):
        path = self.root / "synthetic.sqlite"
        with sqlite3.connect(path) as db:
            db.executescript("CREATE TABLE billing_financial_facts(id TEXT PRIMARY KEY, amount INTEGER); INSERT INTO billing_financial_facts VALUES('fixture',199);")
        return path

    def test_environment_preserves_every_existing_value_and_only_adds_activity(self):
        original = ["JWT_SECRET=fixture-existing-private", "PADDLE_ENVIRONMENT=live", "CONFIG_PATH=/app/config"]
        added = {key: "synthetic-key-" + "x" * 48 for key in release.SECRET_KEYS}
        merged = release.merged_environment(original, policy(), added)
        self.assertEqual(merged[:len(original)], original)
        self.assertTrue(all(value.startswith("TADAZZ_ACTIVITY_") for value in merged[len(original):]))
        self.assertEqual(original[0], "JWT_SECRET=fixture-existing-private")

    def test_environment_rejects_non_activity_delta_broad_proxy_or_inferred_admin(self):
        for key, value in [("JWT_SECRET", "replace"), ("TADAZZ_ACTIVITY_TRUSTED_PROXIES", "0.0.0.0/0"),
                           ("TADAZZ_ACTIVITY_ADMINS", "631212f9-0000-4000-8000-000000000000"),
                           ("TADAZZ_ACTIVITY_HMAC_KEY", "supplied")]:
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                release.validate_environment({**policy(), key: value})

    def test_existing_activity_configuration_requires_a_separate_reviewed_upgrade(self):
        with self.assertRaises(RuntimeError):
            release.merged_environment(["TADAZZ_ACTIVITY_HMAC_KEY=keep-existing"], policy(), {key: "x" * 48 for key in release.SECRET_KEYS})

    def test_activity_release_revision_is_required_full_hex_and_bound_to_manifest(self):
        release.validate_environment(policy())
        for invalid in ["", "abc1234", "A" * 40, "g" * 40, "a" * 41]:
            with self.subTest(revision=invalid), self.assertRaisesRegex(RuntimeError, "full lowercase"):
                release.validate_environment({**policy(), "TADAZZ_ACTIVITY_RELEASE_REVISION": invalid})
        helper = self.root / "deploy-integrated.py"
        helper.write_text("# synthetic helper identity only\n")
        release.private_write(self.root / "activity-environment.json", policy())
        base = SimpleNamespace(file_allowed=lambda name: False, manifest=lambda: {"revision": "b" * 40})
        with patch.object(release, "load_module", side_effect=[SimpleNamespace(), base, SimpleNamespace()]):
            with self.assertRaisesRegex(RuntimeError, "differs from artifact manifest"):
                release.ActivityRelease(self.root, helper)

    def test_explicit_qa_admin_can_only_read_its_own_synthetic_tenant(self):
        values = {**policy(), "TADAZZ_ACTIVITY_ADMINS": release.OWNER + "," + release.QA_ADMIN,
                  "TADAZZ_ACTIVITY_TEST_ACCOUNTS": release.QA_ADMIN,
                  "TADAZZ_ACTIVITY_ADMIN_TENANTS": json.dumps({release.QA_ADMIN: [release.QA_ADMIN]})}
        release.validate_environment(values)
        release.validate_environment({**values, "TADAZZ_ACTIVITY_ADMIN_TENANTS": "{}"})
        for key, value in [
            ("TADAZZ_ACTIVITY_GLOBAL_ADMINS", release.OWNER + "," + release.QA_ADMIN),
            ("TADAZZ_ACTIVITY_STAFF_ACCOUNTS", release.OWNER + "," + release.QA_ADMIN),
            ("TADAZZ_ACTIVITY_ADMIN_TENANTS", json.dumps({release.QA_ADMIN: [release.OWNER]})),
            ("TADAZZ_ACTIVITY_ADMIN_TENANTS", json.dumps({release.QA_ADMIN: [release.QA_ADMIN], "foreign-admin": ["foreign-tenant"]})),
            ("TADAZZ_ACTIVITY_TEST_ACCOUNTS", ""),
            ("TADAZZ_ACTIVITY_DEVELOPER_ACCOUNTS", release.QA_ADMIN),
        ]:
            with self.subTest(key=key, value=value), self.assertRaises(RuntimeError):
                release.validate_environment({**values, key: value})

    def test_existing_foreign_drain_is_never_adopted_or_removed(self):
        path = self.root / release.DRAIN_NAME
        path.write_text('{"transaction":"another-release"}')
        flag = release.OwnedDrainFlag(path, "ours")
        with self.assertRaises(FileExistsError): flag.create()
        self.assertIsNone(flag.identity)
        self.assertIn("another-release", path.read_text())

    def test_owned_drain_is_private_and_replacement_cannot_be_removed(self):
        path = self.root / release.DRAIN_NAME
        flag = release.OwnedDrainFlag(path, "ours")
        flag.create()
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        flag.verify()
        replacement = self.root / "foreign"
        replacement.write_bytes(path.read_bytes())
        os.chmod(replacement, 0o600)
        os.replace(replacement, path)
        with self.assertRaises(RuntimeError): flag.remove()
        self.assertTrue(path.exists())

    def test_owned_drain_can_be_resumed_once(self):
        path = self.root / release.DRAIN_NAME
        flag = release.OwnedDrainFlag(path, "ours")
        flag.create(); flag.remove()
        self.assertFalse(path.exists())
        self.assertIsNone(flag.identity)

    def test_additive_billing_schema_preserves_exact_existing_rows(self):
        path = self.database()
        before = release.table_snapshot(path)
        with sqlite3.connect(path) as db:
            db.executescript("ALTER TABLE billing_financial_facts ADD COLUMN provider_environment TEXT NOT NULL DEFAULT 'unknown'; CREATE TABLE billing_checkout_outcomes(id TEXT);")
        release.verify_source_rows(path, before, release.NEW_BILLING_TABLES,
                                   {"billing_financial_facts": {"provider_environment"}})

    def test_existing_source_row_update_or_deletion_is_not_allowed(self):
        path = self.database()
        before = release.table_snapshot(path)
        with sqlite3.connect(path) as db: db.execute("UPDATE billing_financial_facts SET amount=200")
        with self.assertRaises(RuntimeError): release.verify_source_rows(path, before)
        with sqlite3.connect(path) as db: db.execute("DELETE FROM billing_financial_facts")
        with self.assertRaises(RuntimeError): release.verify_source_rows(path, before)

    def test_unreviewed_source_table_or_column_is_not_allowed(self):
        path = self.database()
        before = release.table_snapshot(path)
        with sqlite3.connect(path) as db: db.execute("CREATE TABLE unexpected(id TEXT)")
        with self.assertRaises(RuntimeError): release.verify_source_rows(path, before, release.NEW_BILLING_TABLES)

    def test_caddy_insertion_keeps_other_sites_and_can_switch_only_one_phone_proxy(self):
        original = "{\n    debug\n}\ntadazz.com {\n handle_path /phone/* {\n  reverse_proxy 127.0.0.1:38991\n }\n reverse_proxy 127.0.0.1:3000\n}\nother.example {\n reverse_proxy 127.0.0.1:9999\n}\n"
        snippet = "(tadazz_activity_logs) {\n log {\n  format json\n }\n}\n"
        result = release.persistent_caddy_candidate(original, snippet, True)
        self.assertLess(result.index("(tadazz_activity_logs)"), result.index("import tadazz_activity_logs"))
        self.assertIn("reverse_proxy 127.0.0.1:38992", result)
        self.assertNotIn("38991", result)
        self.assertTrue(result.endswith("other.example {\n reverse_proxy 127.0.0.1:9999\n}\n"))
        with self.assertRaises(RuntimeError): release.persistent_caddy_candidate(result, snippet)

    def test_persistent_caddy_compare_and_replace_never_overwrites_foreign_change(self):
        path = self.root / "Caddyfile"
        path.write_bytes(b"original")
        os.chmod(path, 0o640)
        release.replace_owned_file(path, b"original", b"candidate", "fixture")
        self.assertEqual(path.read_bytes(), b"candidate")
        self.assertEqual(path.stat().st_mode & 0o777, 0o640)
        path.write_bytes(b"foreign")
        with self.assertRaises(RuntimeError): release.replace_owned_file(path, b"candidate", b"original", "fixture")
        self.assertEqual(path.read_bytes(), b"foreign")

    def test_runtime_log_acceptance_rejects_raw_fields_and_recognizable_secrets(self):
        path = self.root / "access.jsonl"
        release.private_write(path, b"")
        info = path.stat()
        baseline = (info.st_dev, info.st_ino, 0)
        started = time.time()
        path.write_text(json.dumps({"ts": started, "request": {"proto": "HTTP/2.0", "method": "GET"}, "status": 200}) + "\n")
        self.assertEqual(release.verify_private_access_log(path, "synthetic-private-marker", baseline, started), 1)
        path.write_text('{"request":{"headers":{"Cookie":"synthetic-private-marker"}}}\n')
        with self.assertRaises(RuntimeError): release.verify_private_access_log(path, "synthetic-private-marker", baseline, started)
        path.write_text('{"request":{"remote_ip":"192.0.2.1"}}\n')
        with self.assertRaises(RuntimeError): release.verify_private_access_log(path, "synthetic-private-marker", baseline, started)

    def test_stale_log_cannot_satisfy_acceptance_and_rotation_requires_fresh_record(self):
        path = self.root / "access.jsonl"
        old = json.dumps({"ts": time.time() - 60, "request": {"method": "GET"}, "status": 200}) + "\n"
        release.private_write(path, old.encode())
        info = path.stat()
        baseline = (info.st_dev, info.st_ino, info.st_size)
        started = time.time()
        with self.assertRaisesRegex(RuntimeError, "No fresh"):
            release.verify_private_access_log(path, "marker", baseline, started, timeout_seconds=.01)
        path.rename(self.root / "rotated.jsonl")
        release.private_write(path, (json.dumps({"ts": time.time(), "request": {"method": "GET"}, "status": 200}) + "\n").encode())
        self.assertEqual(release.verify_private_access_log(path, "marker", baseline, started), 1)

    def test_caddy_delta_requires_redaction_and_unchanged_routes(self):
        old = {"logging": {"logs": {"default": {"encoder": {"format": "json"}}}},
               "apps": {"http": {"servers": {"srv0": {"routes": [{"match": [{"host": ["tadazz.com"]}],
                   "handle": [{"handler": "reverse_proxy", "upstreams": [{"dial": "127.0.0.1:3000"}]}]}]}}}}}
        new = copy.deepcopy(old)
        new["logging"]["logs"]["default"]["exclude"] = ["http.log.access.log0"]
        fields = ["request>uri", "request>headers", "resp_headers", "request>remote_ip", "request>client_ip", "request>remote_port", "request>host", "request>tls", "user_id"]
        new["logging"]["logs"]["log0"] = {"writer": {"filename": str(release.LOG_FILE), "output": "file", "roll_keep": 7, "roll_keep_days": 7, "roll_size_mb": 10},
            "encoder": {"fields": {field: {"filter": "delete"} for field in fields}, "format": "filter", "wrap": {"format": "json"}}, "include": ["http.log.access.log0"]}
        new["apps"]["http"]["servers"]["srv0"]["logs"] = {"logger_names": {"tadazz.com": "log0"}, "skip_hosts": []}
        release.verify_caddy_delta(old, new)
        bad = copy.deepcopy(new)
        del bad["logging"]["logs"]["log0"]["encoder"]["fields"]["request>headers"]
        with self.assertRaises(RuntimeError): release.verify_caddy_delta(old, bad)
        bad = copy.deepcopy(new)
        bad["apps"]["http"]["servers"]["srv0"]["routes"][0]["handle"][0]["upstreams"][0]["dial"] = "127.0.0.1:9999"
        with self.assertRaises(RuntimeError): release.verify_caddy_delta(old, bad)


if __name__ == "__main__":
    unittest.main()
