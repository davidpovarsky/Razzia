#!/usr/bin/env python3
"""Exact-artifact Activity deployment adapter; stage, then explicit activate.

Reuses the reviewed integrated image builder and ownership-aware container
rollback. All secrets and customer snapshots remain on the deployment host.
An owned NEW-TCP bootstrap gate closes the old-runtime check/stop race. The
shared native drain flag remains present until verification and cleanup finish.
"""
from __future__ import annotations

import argparse
import copy
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import pwd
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
GEO_NAME = "activity-country-2026-12.sqlite"
GEO_SHA = "bc3e1d4aba594b783ebb6f3cf554e63eacad55d9324c0d4e544b4c6d499356df"
GEO_BYTES = 24788992
DRAIN_NAME = "tadazz-release-drain.json"
LOG_DIR = Path("/var/log/caddy/tadazz-activity")
LOG_FILE = LOG_DIR / "events-v1.jsonl"
CADDY_FILE = Path("/etc/caddy/Caddyfile")
SECRET_KEYS = {"TADAZZ_ACTIVITY_HMAC_KEY", "TADAZZ_ACTIVITY_OPERATOR_KEY"}
ALLOWED_ENV = {
    "TADAZZ_ACTIVITY_ENABLED", "TADAZZ_ACTIVITY_BROWSER_ENABLED", "TADAZZ_ACTIVITY_ENVIRONMENT", "TADAZZ_ACTIVITY_RELEASE_REVISION",
    "TADAZZ_ACTIVITY_ADMINS", "TADAZZ_ACTIVITY_GLOBAL_ADMINS", "TADAZZ_ACTIVITY_STAFF_ACCOUNTS",
    "TADAZZ_ACTIVITY_TEST_ACCOUNTS", "TADAZZ_ACTIVITY_DEVELOPER_ACCOUNTS", "TADAZZ_ACTIVITY_ADMIN_TENANTS",
    "TADAZZ_ACTIVITY_TRUSTED_PROXIES", "TADAZZ_ACTIVITY_TRUSTED_IP_HEADER", "TADAZZ_ACTIVITY_GEOIP_DATABASE",
    "TADAZZ_ACTIVITY_PHONE_LINES", "TADAZZ_ACTIVITY_RETENTION_DAYS", "TADAZZ_ACTIVITY_AGGREGATE_RETENTION_DAYS",
    "TADAZZ_ACTIVITY_MAX_PENDING", "TADAZZ_ACTIVITY_ALLOWED_CAMPAIGNS",
}
NEW_BILLING_TABLES = {"billing_financial_facts", "billing_financial_refunds", "billing_checkout_outcomes", "billing_refund_adjustments"}


def need(condition, message):
    if not condition:
        raise RuntimeError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def private_bytes(path):
    info = path.lstat()
    need(stat.S_ISREG(info.st_mode) and not path.is_symlink() and info.st_mode & 0o077 == 0,
         "Release input must be a private regular file: " + path.name)
    return path.read_bytes()


def private_write(path, value):
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as handle:
        handle.write(value if isinstance(value, bytes) else canonical(value))
        handle.flush()
        os.fsync(handle.fileno())


def load_module(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    need(spec is not None and spec.loader is not None, "Cannot load reviewed release helper")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def validate_environment(values):
    need(isinstance(values, dict) and set(values) <= ALLOWED_ENV, "Unapproved environment delta")
    need(all(isinstance(v, str) and "\x00" not in v and "\n" not in v and "\r" not in v for v in values.values()),
         "Environment values must be single-line strings")
    required = {
        "TADAZZ_ACTIVITY_ENABLED": "true", "TADAZZ_ACTIVITY_BROWSER_ENABLED": "true",
        "TADAZZ_ACTIVITY_ENVIRONMENT": "production",
        "TADAZZ_ACTIVITY_GLOBAL_ADMINS": OWNER, "TADAZZ_ACTIVITY_STAFF_ACCOUNTS": OWNER,
        "TADAZZ_ACTIVITY_TRUSTED_PROXIES": "127.0.0.1,::1", "TADAZZ_ACTIVITY_TRUSTED_IP_HEADER": "X-Tadazz-Client-IP",
        "TADAZZ_ACTIVITY_GEOIP_DATABASE": "/app/config/" + GEO_NAME,
    }
    need(all(values.get(k) == v for k, v in required.items()), "Required reviewed Activity policy differs")
    need(re.fullmatch(r"[a-f0-9]{40}", values.get("TADAZZ_ACTIVITY_RELEASE_REVISION", "")), "Activity release revision must be a full lowercase commit ID")
    admins = values.get("TADAZZ_ACTIVITY_ADMINS", "").split(",")
    need(admins in [[OWNER], [OWNER, QA_ADMIN]], "Only the verified owner and explicitly approved scoped QA administrator are allowed")
    delegated = json.loads(values.get("TADAZZ_ACTIVITY_ADMIN_TENANTS", "{}"))
    need(delegated == {} or delegated == {QA_ADMIN: [QA_ADMIN]}, "Unexpected delegated administrator scope")
    for key in ["TADAZZ_ACTIVITY_TEST_ACCOUNTS", "TADAZZ_ACTIVITY_DEVELOPER_ACCOUNTS"]:
        ids = values.get(key, "").split(",") if values.get(key) else []
        need(all(re.fullmatch(r"[a-f0-9-]{36}", value) for value in ids) and OWNER not in ids and len(set(ids)) == len(ids),
             "Test/developer accounts must be explicit distinct IDs")
    if QA_ADMIN in admins:
        need(QA_ADMIN in values.get("TADAZZ_ACTIVITY_TEST_ACCOUNTS", "").split(",") and
             QA_ADMIN not in values.get("TADAZZ_ACTIVITY_DEVELOPER_ACCOUNTS", "").split(","),
             "Scoped QA administrator must be explicitly classified automated_test")
    for key, lower, upper in [("TADAZZ_ACTIVITY_RETENTION_DAYS", 1, 365),
                              ("TADAZZ_ACTIVITY_AGGREGATE_RETENTION_DAYS", 1, 365),
                              ("TADAZZ_ACTIVITY_MAX_PENDING", 100, 100000)]:
        if key in values:
            need(values[key].isdigit() and lower <= int(values[key]) <= upper, "Activity bound differs")
    aliases = json.loads(values.get("TADAZZ_ACTIVITY_PHONE_LINES", "{}"))
    need(isinstance(aliases, dict) and len(aliases) <= 50, "Phone aliases are not a bounded mapping")
    for number, value in aliases.items():
        need(re.fullmatch(r"[0-9]{5,20}", number) and isinstance(value, dict) and
             set(value) <= {"lineId", "provider", "language"} and
             re.fullmatch(r"[A-Za-z][A-Za-z0-9_:-]{0,63}", value.get("lineId", "")) and
             value.get("provider", "unknown") in {"yemot", "bms", "twilio", "sip", "unknown"} and
             value.get("language", "unknown") in {"he", "en", "unknown"}, "Unreviewed phone alias")
    return values


def merged_environment(original, policy, secret_values):
    validate_environment(policy)
    need(set(secret_values) == SECRET_KEYS and all(isinstance(v, str) and len(v) >= 43 for v in secret_values.values()),
         "Dedicated generated secrets missing")
    keys = [item.split("=", 1)[0] for item in original]
    need(len(set(keys)) == len(keys), "Ambiguous existing environment")
    need(not any(key.startswith("TADAZZ_ACTIVITY_") for key in keys),
         "Activity environment already exists; first-cutover adapter requires a new reviewed plan")
    result = list(original) + [key + "=" + value for key, value in sorted({**policy, **secret_values}.items())]
    need([item for item in result if not item.startswith("TADAZZ_ACTIVITY_")] == original,
         "Non-Activity environment changed")
    return result


class OwnedDrainFlag:
    def __init__(self, path, transaction):
        self.path, self.transaction, self.identity = Path(path), transaction, None
        self.content = canonical({"format": "tadazz-owned-release-drain-v1", "transaction": transaction})

    def create(self):
        private_write(self.path, self.content)
        info = self.path.lstat()
        self.identity = (info.st_dev, info.st_ino)

    def verify(self):
        info = self.path.lstat()
        need(self.identity == (info.st_dev, info.st_ino) and stat.S_ISREG(info.st_mode) and
             not self.path.is_symlink() and info.st_mode & 0o077 == 0 and self.path.read_bytes() == self.content,
             "Shared drain flag is no longer owned by this release")

    def remove(self):
        self.verify()
        self.path.unlink()
        self.identity = None


def table_snapshot(path):
    """Only hashes and schema enter memory; raw source rows never enter receipts."""
    need(path.is_file() and not path.is_symlink(), "Source database missing or linked")
    result = {}
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.execute("BEGIN")
        need(db.execute("PRAGMA quick_check").fetchone()[0] == "ok", "Source database integrity failed")
        for (table,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"):
            quoted = '"' + table.replace('"', '""') + '"'
            columns = db.execute("PRAGMA table_info(" + quoted + ")").fetchall()
            rows = db.execute("SELECT * FROM " + quoted).fetchall()
            values = sorted(json.dumps(row, default=lambda data: {"blob": data.hex()}, separators=(",", ":")) for row in rows)
            result[table] = {"columns": columns, "rows": len(rows), "sha256": sha("\n".join(values).encode())}
    return result


def verify_source_rows(path, before, allowed_new_tables=(), allowed_new_columns=None):
    allowed_new_columns = allowed_new_columns or {}
    after = table_snapshot(path)
    need(set(before) <= set(after) and set(after) - set(before) <= set(allowed_new_tables), "Unexpected source table delta")
    with sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.execute("BEGIN")
        for table, snapshot in before.items():
            old = {row[1]: row for row in snapshot["columns"]}
            new = {row[1]: row for row in after[table]["columns"]}
            need(set(old) <= set(new) and set(new) - set(old) <= set(allowed_new_columns.get(table, ())),
                 "Unexpected source column delta")
            need(all(tuple(new[name]) == tuple(column) for name, column in old.items()), "Existing source column changed")
            quoted = lambda value: '"' + value.replace('"', '""') + '"'
            rows = db.execute("SELECT " + ",".join(quoted(name) for name in old) + " FROM " + quoted(table)).fetchall()
            values = sorted(json.dumps(row, default=lambda data: {"blob": data.hex()}, separators=(",", ":")) for row in rows)
            need(len(rows) == snapshot["rows"] and sha("\n".join(values).encode()) == snapshot["sha256"],
                 "Existing customer/source rows changed during admission hold")


def persistent_caddy_candidate(original, snippet, phone_proxy=False):
    lines = original.splitlines(keepends=True)
    need(sum(line.rstrip() == "tadazz.com {" for line in lines) == 1, "Tadazz site block is not uniquely inspected")
    need("tadazz_activity_logs" not in original, "Activity logging already exists; inspect it before another release")
    need("(tadazz_activity_logs) {" in snippet, "Reviewed logging snippet missing")
    candidate = "".join(snippet + "\n" + line + "    import tadazz_activity_logs\n"
                        if line.rstrip() == "tadazz.com {" else line for line in lines)
    if phone_proxy:
        pattern = r"(?m)^(\s*)reverse_proxy 127\.0\.0\.1:38991\s*$"
        need(len(re.findall(pattern, candidate)) == 1, "Phone upstream is not uniquely inspected")
        candidate = re.sub(pattern, r"\1reverse_proxy 127.0.0.1:38992", candidate)
    return candidate


def verify_caddy_delta(original, candidate, phone_proxy=False):
    """Permit only the expected private log and optional single phone upstream."""
    old, new = copy.deepcopy(original), copy.deepcopy(candidate)
    old_logs, new_logs = old.pop("logging", {}), new.pop("logging", {})
    need(set(old_logs) == {"logs"} and set(old_logs["logs"]) == {"default"}, "Unexpected existing global logging configuration")
    need(set(new_logs) == {"logs"} and set(new_logs["logs"]) == {"default", "log0"}, "Unexpected added logger")
    default = copy.deepcopy(new_logs["logs"]["default"])
    old_default = old_logs["logs"]["default"]
    need(default.pop("exclude", []) == old_default.get("exclude", []) + ["http.log.access.log0"], "Default logger exclusions changed")
    need(default == {k: v for k, v in old_default.items() if k != "exclude"}, "Existing log filter changed")
    log = new_logs["logs"]["log0"]
    fields = ["request>uri", "request>headers", "resp_headers", "request>remote_ip", "request>client_ip",
              "request>remote_port", "request>host", "request>tls", "user_id"]
    need(log == {"writer": {"filename": str(LOG_FILE), "output": "file", "roll_keep": 7, "roll_keep_days": 7, "roll_size_mb": 10},
                 "encoder": {"fields": {field: {"filter": "delete"} for field in fields}, "format": "filter", "wrap": {"format": "json"}},
                 "include": ["http.log.access.log0"]}, "Private log redaction/retention configuration differs")
    additions = 0
    for name, server in new["apps"]["http"]["servers"].items():
        old_server = old["apps"]["http"]["servers"][name]
        need("logs" not in old_server, "Existing HTTP logging needs a separately reviewed merge")
        if "logs" in server:
            value = server.pop("logs")
            need(set(value) == {"logger_names", "skip_hosts"} and value["logger_names"] == {"tadazz.com": "log0"}, "Unexpected HTTP log hosts")
            hosts = {host for route in old_server.get("routes", []) for match in route.get("match", []) for host in match.get("host", [])}
            need(set(value["skip_hosts"]) == hosts - {"tadazz.com"}, "Other virtual hosts would start logging")
            additions += 1
    need(additions == 1, "Tadazz private logger was not attached exactly once")
    switched = 0
    def normalize(node):
        nonlocal switched
        if isinstance(node, dict):
            if phone_proxy and node.get("handler") == "reverse_proxy" and node.get("upstreams") == [{"dial": "127.0.0.1:38992"}]:
                node["upstreams"] = [{"dial": "127.0.0.1:38991"}]
                switched += 1
            for child in node.values(): normalize(child)
        elif isinstance(node, list):
            for child in node: normalize(child)
    normalize(new)
    need(switched == (1 if phone_proxy else 0) and old == new, "Routing, TLS, proxy or unrelated Caddy configuration changed")


def replace_owned_file(path, expected, replacement, transaction):
    need(not path.is_symlink() and path.read_bytes() == expected, "Persistent configuration changed concurrently")
    info = path.stat()
    temp = path.with_name(".tadazz-activity-" + transaction + ".tmp")
    private_write(temp, replacement)
    try:
        os.chown(temp, info.st_uid, info.st_gid)
        os.chmod(temp, stat.S_IMODE(info.st_mode))
        need(path.read_bytes() == expected, "Persistent configuration changed before replacement")
        os.replace(temp, path)
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try: os.fsync(directory)
        finally: os.close(directory)
    finally:
        if temp.exists(): temp.unlink()


def local_probe(path, status=200, key=None):
    headers = {"Host": "tadazz.com"}
    if key: headers["X-Tadazz-Release-Key"] = key
    request = urllib.request.Request("http://127.0.0.1:3000" + path, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=8) as response: code, body = response.status, response.read()
    except urllib.error.HTTPError as response:
        code, body = response.code, response.read()
    need(code == status, "Local acceptance HTTP status differs: " + path)
    return body


def verify_owned_loopback_listener(pid, port):
    need(type(pid) is int and pid > 1, "Proxy process identity missing")
    listeners = []
    for family in ["tcp", "tcp6"]:
        for line in Path(f"/proc/{pid}/net/{family}").read_text().splitlines()[1:]:
            values = line.split()
            address, local_port = values[1].split(":")
            if int(local_port, 16) == port and values[3] == "0A":
                listeners.append((family, address, values[9]))
    need(len(listeners) == 1 and listeners[0][:2] == ("tcp", "0100007F"), "Proxy listener is not exclusively IPv4 loopback")
    sockets = set()
    for path in Path(f"/proc/{pid}/fd").iterdir():
        try: sockets.add(os.readlink(path))
        except FileNotFoundError: pass
    need("socket:[" + listeners[0][2] + "]" in sockets, "Qualified proxy process does not own its listening socket")


def verify_private_access_log(path, marker, baseline, probe_started_at, timeout_seconds=2):
    deadline = time.monotonic() + timeout_seconds
    while True:
        info = path.lstat()
        need(stat.S_ISREG(info.st_mode) and not path.is_symlink() and stat.S_IMODE(info.st_mode) == 0o600,
             "Running Caddy log file is not private")
        same_file = (info.st_dev, info.st_ino) == baseline[:2]
        need(not same_file or info.st_size >= baseline[2], "Access log was unexpectedly truncated during acceptance")
        offset = baseline[2] if same_file else 0  # Rotation creates a new private file.
        start = max(offset, info.st_size - 262144)
        with path.open("rb") as handle:
            handle.seek(start)
            if start > offset: handle.readline()
            raw = handle.read(max(0, info.st_size - handle.tell()))
        need(marker.encode() not in raw, "Synthetic redaction marker survived in Caddy log")
        # A concurrent logger write may not yet have completed its final line.
        lines = raw.split(b"\n")[:-1]
        fresh = False
        for line in lines:
            event = json.loads(line)
            need("resp_headers" not in event and "user_id" not in event and
                 set(event.get("request", {})) <= {"proto", "method"}, "Private access log contains an unapproved request field")
            fresh |= (type(event.get("ts")) in (float, int) and event["ts"] >= probe_started_at and
                      event.get("request", {}).get("method") == "GET" and event.get("status") == 200)
        if fresh: return len(lines)
        need(time.monotonic() < deadline, "No fresh successful access record followed the synthetic probe")
        time.sleep(.025)


class ActivityRelease:
    def __init__(self, root, base_helper, adapter_path=Path(__file__)):
        self.root = Path(root).resolve(strict=True)
        need(self.root.is_dir() and self.root.stat().st_mode & 0o077 == 0, "Release directory must be private")
        self.base_path = Path(base_helper).resolve(strict=True)
        ops_path = self.base_path.with_name("deploy_base.py")
        self.ops = load_module(ops_path, "deploy_base")
        self.base = load_module(self.base_path, "tadazz_integrated_release")
        self.gate_module = load_module(adapter_path.with_name("release-gate.py"), "tadazz_activity_release_gate")
        self.base.ROOT = self.root
        old_allow = self.base.file_allowed
        self.base.file_allowed = lambda name: old_allow(name) or (
            isinstance(name, str) and name.startswith("web/tadazz-show/") and
            str(Path(name)) == name and ".." not in Path(name).parts and "\\" not in name and
            all(not part.startswith(".") for part in Path(name).parts) and Path(name).suffix.lower() in {".mp3", ".wav"})
        self.value = self.base.manifest()
        suffix = self.value["revision"][:12]
        self.base.TAG = "tadazz:activity-" + suffix
        self.base.ROLLBACK = "tadazz-pre-activity-" + suffix
        self.base.FAILED = "tadazz-failed-activity-" + suffix
        self.base.QUALIFIER = "tadazz-isolated-activity-base-" + suffix
        self.fixture_name = "tadazz-isolated-activity-api-" + suffix
        self.policy_path = self.root / "activity-environment.json"
        self.policy = validate_environment(json.loads(private_bytes(self.policy_path)))
        need(self.policy["TADAZZ_ACTIVITY_RELEASE_REVISION"] == self.value["revision"], "Activity release revision differs from artifact manifest")
        self.plan = json.loads(private_bytes(self.root / "activity-release.json"))
        need(set(self.plan) <= {"format", "phoneProxy"} and self.plan.get("format") == "tadazz-activity-release-v1", "Activity release plan differs")
        phone = self.plan.get("phoneProxy")
        if phone is not None:
            need(set(phone) == {"container", "image"} and
                 re.fullmatch(r"[a-f0-9]{64}", phone["container"]) and
                 re.fullmatch(r"sha256:[a-f0-9]{64}", phone["image"]), "Qualified phone proxy identity missing")
        self.bindings = {"adapterSha256": sha(adapter_path.read_bytes()), "gateSha256": sha(adapter_path.with_name("release-gate.py").read_bytes()),
                         "baseHelperSha256": sha(self.base_path.read_bytes()), "baseOpsSha256": sha(ops_path.read_bytes()),
                         "environmentSha256": sha(private_bytes(self.policy_path)), "planSha256": sha(private_bytes(self.root / "activity-release.json")),
                         "loggingSha256": sha(private_bytes(self.root / "Caddyfile.logging")), "geoipSha256": GEO_SHA}
        self.phone_manifest = None
        if phone:
            phone_bytes = private_bytes(self.root / "phone-proxy-manifest.json")
            self.phone_manifest = json.loads(phone_bytes)
            need(self.phone_manifest.get("schemaVersion") == 1 and
                 self.phone_manifest["runtime"]["imageId"] == phone["image"] and
                 re.fullmatch(r"[a-f0-9]{64}", self.phone_manifest.get("artifactId", "")), "Phone manifest identity differs")
            self.bindings["phoneManifestSha256"] = sha(phone_bytes)
        geo = self.root / "activity-geoip.sqlite"
        need(geo.is_file() and not geo.is_symlink() and geo.stat().st_size == GEO_BYTES and self.ops.digest(geo) == GEO_SHA,
             "Exact reviewed GeoIP input missing")

    def prepare_caddy(self):
        original = CADDY_FILE.read_bytes()
        need(not CADDY_FILE.is_symlink(), "Caddyfile unexpectedly linked")
        parsed = json.loads(self.base.command(["caddy", "adapt", "--config", str(CADDY_FILE), "--adapter", "caddyfile"]))
        current = self.gate_module.System().caddy()
        need(parsed == current, "Caddy disk/runtime differ before staging")
        snippet = private_bytes(self.root / "Caddyfile.logging").decode()
        candidate = persistent_caddy_candidate(original.decode(), snippet, bool(self.plan.get("phoneProxy"))).encode()
        private_write(self.root / "caddy-original.private", original)
        private_write(self.root / "caddy-final.private", candidate)
        parsed_final = json.loads(self.base.command(["caddy", "adapt", "--config", str(self.root / "caddy-final.private"), "--adapter", "caddyfile"]))
        verify_caddy_delta(parsed, parsed_final, bool(self.plan.get("phoneProxy")))
        private_write(self.root / "caddy-final.private.json", parsed_final)
        return {"originalCaddySha256": sha(original), "finalCaddySha256": sha(candidate),
                "finalCaddyJsonSha256": sha(canonical(parsed_final))}

    def verify_phone_proxy(self):
        phone = self.plan.get("phoneProxy")
        if not phone: return
        value = self.ops.inspect(phone["container"])
        need(value["Image"] == phone["image"] and value["State"]["Running"], "Qualified phone proxy changed or is unhealthy")
        need(value["HostConfig"]["NetworkMode"] == "host" and value["HostConfig"].get("ReadonlyRootfs") is True and
             value["Config"].get("User") == "1000:1000" and value["Config"].get("Entrypoint") == ["node"] and
             value["Config"].get("Cmd") == ["/app/phone-gateway/tada-activity-proxy.cjs"], "Phone proxy isolation differs")
        verify_owned_loopback_listener(value["State"]["Pid"], 38992)
        need(set(value["HostConfig"].get("CapDrop") or []) == {"ALL"} and
             "no-new-privileges" in " ".join(value["HostConfig"].get("SecurityOpt") or []), "Phone proxy capabilities differ")
        expected_files = {"/app/phone-gateway/" + item["name"]: item for item in self.phone_manifest["files"]}
        need(len(expected_files) == 2 and {item["Destination"] for item in value["Mounts"]} == set(expected_files), "Phone proxy file mounts differ")
        for mount in value["Mounts"]:
            expected = expected_files[mount["Destination"]]
            path = Path(mount["Source"])
            need(mount["Type"] == "bind" and mount["RW"] is False and path.is_file() and not path.is_symlink() and
                 path.stat().st_size == expected["bytes"] and self.ops.digest(path) == expected["sha256"], "Phone proxy artifact bytes differ")
        gateway = self.ops.inspect("tadazz-phone-gateway")
        need(gateway["Id"] == self.phone_manifest["originalGateway"]["containerId"], "Original stateful phone gateway changed")
        environment = dict(item.split("=", 1) for item in gateway["Config"]["Env"])
        secret = environment.get("TADA_PILOT_INTERNAL_SECRET") or environment.get("TADA_PILOT_SECRET")
        need(bool(secret), "Existing internal phone credential is unavailable")
        request = urllib.request.Request("http://127.0.0.1:38992/activity/status", headers={"x-tada-pilot-secret": secret})
        with urllib.request.urlopen(request, timeout=8) as response:
            body = json.loads(response.read())
        expected = {"service": "tadazz-phone-activity-proxy", "schemaVersion": 1, "upstreamPort": 38991,
                    "upstreamAvailable": True, "telemetryEnabled": True, "historicalCallStateComplete": False,
                    "activeCalls": None, "gatewayRestartSafe": False, "revision": self.phone_manifest["artifactId"]}
        need(all(type(body.get(k)) is type(v) and body.get(k) == v for k, v in expected.items()),
             "Phone proxy readiness differs from qualified observation")

    def stage(self):
        self.base.current(self.value)
        caddy = self.prepare_caddy()
        original_qualify = self.base.qualify
        def qualify(value, image):
            original_qualify(value, image)
            self.qualify_activity(image)
        self.base.qualify = qualify
        self.base.stage()
        qualification = json.loads((self.root / "qualification.json").read_bytes())
        qualification["activity"] = {"qualified": True, **self.bindings, **caddy, "sourceDataMounted": False,
                                      "administratorSessionRevocation": True, "optionalConsentRequired": True,
                                      "admissionHoldVerified": True, "isolatedNetwork": "none"}
        (self.root / "qualification.json").write_bytes(canonical(qualification))
        os.chmod(self.root / "qualification.json", 0o600)
        print(json.dumps({"activityQualified": True, "revision": self.value["revision"], "image": qualification["image"],
                          "manifestSha256": qualification["manifestSha256"], "bindings": self.bindings}), flush=True)

    def qualify_activity(self, candidate):
        # The runtime is exact candidate bytes. Fixture account sessions and
        # optional events live only in network-none tmpfs, never production data.
        fixture_admin = "11111111-1111-4111-8111-111111111111"
        fixture_user = "22222222-2222-4222-8222-222222222222"
        bootstrap = r'''const fs=require('fs'),crypto=require('crypto'),cp=require('child_process'),{DatabaseSync}=require('node:sqlite');
const p='/app/config/extensions/mcp-service';fs.mkdirSync(p,{recursive:true,mode:0o700});
const {privateKey}=crypto.generateKeyPairSync('ed25519');
fs.writeFileSync(p+'/runtime.json',JSON.stringify({version:1,origin:'https://tadazz.com',keyId:'activity-isolated',signingPrivateKeyPem:privateKey.export({format:'pem',type:'pkcs8'}),ticketEncryptionKey:crypto.randomBytes(32).toString('base64url'),clients:[{clientId:'activity-isolated',redirectUris:['https://host.example.invalid/callback'],scopes:['tadazz.catalog.read','tadazz.drafts.read','tadazz.drafts.write','tadazz.library.write']}]}),{mode:0o600});
const db=new DatabaseSync('/app/config/tadazz-accounts.sqlite');
db.exec('CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,hash TEXT NOT NULL,verified_at INTEGER,created_at INTEGER NOT NULL,disabled INTEGER NOT NULL DEFAULT 0); CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES accounts(id),expires_at INTEGER NOT NULL);');
for(const [id,sid] of [['11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333'],['22222222-2222-4222-8222-222222222222','44444444-4444-4444-8444-444444444444']]){db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?,?,0)').run(id,id+'@example.invalid','fixture','fixture',Date.now(),Date.now());db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sid,id,Date.now()+3600000)}db.close();
fs.writeFileSync('/app/config/tadazz-release-drain.json',JSON.stringify({transaction:'isolated-fixture'}),{mode:0o600});
process.exit(cp.spawnSync('supervisord',['-c','/etc/supervisord.conf'],{stdio:'inherit'}).status??1);'''
        env = {"NODE_ENV": "production", "CONFIG_PATH": "/app/config", "TADAZZ_SITE_ENABLED": "true", "TADAZZ_ACCOUNTS_ENABLED": "true",
               "TADAZZ_MCP_SERVICE_ENABLED": "true", "TADAZZ_INLINE_GAME_PREVIEW_ENABLED": "true", "TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED": "true",
               "TADAZZ_PACKAGE_RUNTIME_ENABLED": "true", "TADAZZ_PACKAGE_INSTALLER_ENABLED": "true", "TADAZZ_AUTH_EMAIL_FROM": "fixture@example.invalid",
               "RESEND_API_KEY": "isolated-no-network", "JWT_SECRET": "activity-isolated-fixture-32-bytes-minimum", "MANAGER_PASSWORD": "activity-isolated-only",
               "TADAZZ_BILLING_ENABLED": "true", "TADAZZ_STRIPE_ENABLED": "false", "TADAZZ_ACTIVITY_ENABLED": "true",
               "TADAZZ_ACTIVITY_BROWSER_ENABLED": "true", "TADAZZ_ACTIVITY_ENVIRONMENT": "test", "TADAZZ_ACTIVITY_RELEASE_REVISION": self.value["revision"], "TADAZZ_ACTIVITY_ADMINS": fixture_admin,
               "TADAZZ_ACTIVITY_GLOBAL_ADMINS": fixture_admin, "TADAZZ_ACTIVITY_TEST_ACCOUNTS": fixture_admin + "," + fixture_user,
               "TADAZZ_ACTIVITY_HMAC_KEY": "activity-isolated-hmac-key-32-bytes-minimum", "TADAZZ_ACTIVITY_OPERATOR_KEY": "activity-isolated-operator-key-32-bytes-minimum"}
        args = ["docker", "run", "-d", "--name", self.fixture_name, "--network=none", "--tmpfs", "/app/config:rw,nosuid,nodev,size=67108864,mode=0700", "--memory=1g"]
        for k, v in env.items(): args.extend(["-e", k + "=" + v])
        created = False
        try:
            self.base.require_name_available(self.fixture_name)
            self.base.command([*args, candidate, "node", "-e", bootstrap])
            created = True
            deadline = time.monotonic() + 45
            while True:
                probe = subprocess.run(["docker", "exec", self.fixture_name, "node", "-e", "require('http').get('http://127.0.0.1:3000/api/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"], capture_output=True, timeout=5)
                if not probe.returncode: break
                need(time.monotonic() < deadline, "Activity fixture failed to start")
                time.sleep(.5)
            self.base.command(["docker", "exec", self.fixture_name, "node", "-e", ACTIVITY_PROBE], timeout=25)
        finally:
            if created:
                self.base.command(["docker", "rm", "-f", self.fixture_name])

    def install_inputs(self):
        config = self.base.CONFIG_PATH
        geo = config / GEO_NAME
        if geo.exists():
            need(not geo.is_symlink() and geo.stat().st_size == GEO_BYTES and self.ops.digest(geo) == GEO_SHA,
                 "Existing GeoIP file differs; never overwrite it")
        else:
            private_write(geo, (self.root / "activity-geoip.sqlite").read_bytes())
        account = pwd.getpwnam("caddy")
        if LOG_DIR.exists():
            info = LOG_DIR.lstat()
            need(stat.S_ISDIR(info.st_mode) and not LOG_DIR.is_symlink() and stat.S_IMODE(info.st_mode) == 0o700 and
                 info.st_uid == account.pw_uid, "Existing private log directory permissions differ")
        else:
            LOG_DIR.mkdir(mode=0o700)
            os.chown(LOG_DIR, account.pw_uid, account.pw_gid)
        if not LOG_FILE.exists():
            private_write(LOG_FILE, b"")
            os.chown(LOG_FILE, account.pw_uid, account.pw_gid)
        info = LOG_FILE.lstat()
        need(stat.S_ISREG(info.st_mode) and not LOG_FILE.is_symlink() and stat.S_IMODE(info.st_mode) == 0o600 and
             info.st_uid == account.pw_uid, "Existing private log file permissions differ")
        self.base.command(["caddy", "validate", "--config", str(self.root / "caddy-final.private"), "--adapter", "caddyfile"])

    def activate(self):
        value = self.value
        live = self.base.current(value)
        need(not (self.root / "deployment-result.json").exists(), "Deployment receipt already exists; inspect before retry")
        qualification = json.loads(private_bytes(self.root / "qualification.json"))
        candidate = self.base.image(self.base.TAG)["Id"]
        need(qualification.get("qualified") is True and qualification.get("image") == candidate and
             qualification.get("revision") == value["revision"] and qualification.get("baseContainer") == value["baseContainer"] and
             qualification.get("baseImage") == value["baseImage"] and qualification.get("bundleSha256") == value["bundle"]["sha256"] and
             qualification.get("manifestSha256") == self.ops.digest(self.root / "release.json"), "Exact artifact qualification differs")
        acceptance = qualification.get("activity", {})
        need(acceptance.get("qualified") is True and all(acceptance.get(k) == v for k, v in self.bindings.items()), "Exact Activity qualification differs")
        self.base.verify_overlay(value, self.root / "image/overlay")
        original_caddy = private_bytes(self.root / "caddy-original.private")
        final_caddy = private_bytes(self.root / "caddy-final.private")
        final_json = json.loads(private_bytes(self.root / "caddy-final.private.json"))
        need(sha(original_caddy) == acceptance["originalCaddySha256"] and sha(final_caddy) == acceptance["finalCaddySha256"] and
             sha(canonical(final_json)) == acceptance["finalCaddyJsonSha256"] and CADDY_FILE.read_bytes() == original_caddy,
             "Caddy qualification or current disk configuration changed")
        self.verify_phone_proxy()
        before_public = {p: self.ops.probe("https://tadazz.com" + p) for p in ["/api/auth/mode", "/api/billing/catalog", "/api/billing/config"]}
        gateway = self.ops.inspect("tadazz-phone-gateway")["Id"]
        transaction = uuid.uuid4().hex
        flag = OwnedDrainFlag(self.base.CONFIG_PATH / DRAIN_NAME, transaction)
        secret_values = {key: secrets.token_urlsafe(48) for key in SECRET_KEYS}
        environment = merged_environment(live["Config"]["Env"], self.policy, secret_values)
        private_write(self.root / "activity-secrets.private.json", secret_values)
        report = {"format": "tadazz-activity-deployment-v1", "success": False, "transaction": transaction, "revision": value["revision"],
                  "image": candidate, "previousImage": live["Image"], "previousContainer": live["Id"], "startedAt": time.time()}
        replacement_id = None
        mutation = False
        persistent_changed = False
        gate = self.gate_module.BootstrapReleaseGate(expected_container=live["Id"], expected_image=live["Image"],
                    release_dir=self.root, room_evidence=self.ops._registry_count_evidence)
        try:
            with gate:
                try:
                    verify_caddy_delta(gate.original, final_json, bool(self.plan.get("phoneProxy")))
                    live = self.base.current(value)
                    self.base.require_name_available(self.base.ROLLBACK)
                    self.base.require_name_available(self.base.FAILED)
                    flag.create()
                    report["drainFlagOwned"] = True
                    mutation = True
                    self.base.set_running(live["Id"], False)
                    config = self.base.CONFIG_PATH
                    before_assets = self.ops.asset_manifest(config)
                    source_paths = {str(p.relative_to(config)): p for p in config.rglob("*.sqlite") if p.name not in {"tadazz-activity.sqlite", GEO_NAME}}
                    need("tadazz-accounts.sqlite" in source_paths and "tadazz-billing.sqlite" in source_paths, "Expected source databases missing")
                    before_sources = {name: table_snapshot(path) for name, path in source_paths.items()}
                    backup = self.root / "production-data-private.tar.gz"
                    self.base.command(["tar", "-czf", str(backup), "-C", str(config.parent), config.name], timeout=240)
                    backup.chmod(0o600)
                    self.base.command(["tar", "-tzf", str(backup)], timeout=120)
                    report["privateBackupSha256"] = self.ops.digest(backup)
                    self.install_inputs()
                    payload = dict(live["Config"])
                    payload.update(Image=candidate, Env=environment, HostConfig=live["HostConfig"],
                                   Labels={**(payload.get("Labels") or {}), "org.opencontainers.image.revision": value["revision"],
                                           "com.tadazz.release.transaction": transaction})
                    self.base.rename_owned(live["Id"], self.base.ROLLBACK)
                    created = self.ops.docker_api("POST", "/containers/create?name=tadazz", payload)
                    replacement_id = created["Id"]
                    self.base.require_name_owner("tadazz", replacement_id)
                    self.base.set_running(replacement_id, True)
                    self.ops.wait_health()
                    observed = self.ops.inspect(replacement_id)
                    need(observed["Image"] == candidate and observed["Config"]["Env"] == environment and
                         observed["Mounts"] == live["Mounts"] and observed["HostConfig"] == live["HostConfig"], "Runtime configuration changed beyond approved Activity environment")
                    flag.verify()
                    release_status = json.loads(local_probe("/api/internal/activity-release", key=secret_values["TADAZZ_ACTIVITY_OPERATOR_KEY"]))
                    need(release_status.get("draining") is True and release_status.get("activeRooms") == 0, "Native room admission hold is not authoritative")
                    for path, expected in before_public.items():
                        need(local_probe(path) == expected, "Existing authentication or pricing changed")
                    checked = 0
                    for path, status, expected_hash in self.base.routes(value):
                        body = local_probe(path, status)
                        need(expected_hash is None or sha(body) == expected_hash, "Exact local artifact differs")
                        checked += 1
                    for path in ["/api/activity/overview", "/api/activity/customers", "/api/activity/events", "/api/activity/health", "/api/activity/export", "/api/activity/stream"]:
                        local_probe(path, 401)
                    browser = json.loads(local_probe("/api/activity/collect"))
                    need(browser.get("enabled") is True and browser.get("consentRequired") is True, "Optional analytics consent policy differs")
                    activity_db = config / "tadazz-activity.sqlite"
                    activity_tables = table_snapshot(activity_db)
                    need({"activity_events", "activity_outbox", "activity_meta"} <= set(activity_tables), "Activity durable storage did not initialize")
                    need(self.ops.asset_manifest(config) == before_assets, "Existing customer files changed")
                    need({str(p.relative_to(config)) for p in config.rglob("*.sqlite")} == set(source_paths) | {"tadazz-activity.sqlite", GEO_NAME}, "Unexpected new source database")
                    for name, before in before_sources.items():
                        verify_source_rows(source_paths[name], before,
                            NEW_BILLING_TABLES if name == "tadazz-billing.sqlite" else (),
                            {"billing_financial_facts": {"provider_environment"}} if name == "tadazz-billing.sqlite" else {})
                    need(self.ops.inspect("tadazz-phone-gateway")["Id"] == gateway, "Original phone gateway changed")
                    self.verify_phone_proxy()
                    gate.expose(final_json)
                    for path, expected in before_public.items():
                        need(self.ops.probe("https://tadazz.com" + path) == expected, "Public authentication or pricing differs")
                    for path, status, expected_hash in self.base.routes(value):
                        body = self.ops.probe("https://tadazz.com" + path, status=status)
                        need(expected_hash is None or sha(body) == expected_hash, "Exact public artifact differs")
                    marker = "tadazz-release-redaction-fixture-" + transaction
                    log_before = LOG_FILE.stat()
                    log_baseline = (log_before.st_dev, log_before.st_ino, log_before.st_size)
                    probe_started_at = time.time()
                    request = urllib.request.Request("https://tadazz.com/api/health?probe=" + marker,
                        headers={"Authorization": "Bearer " + marker, "Cookie": "fixture=" + marker,
                                 "Referer": "https://example.invalid/" + marker})
                    with urllib.request.urlopen(request, timeout=8) as response:
                        need(response.status == 200, "Synthetic public health probe failed")
                        response.read()
                    report["redactedLogRecordsChecked"] = verify_private_access_log(LOG_FILE, marker, log_baseline, probe_started_at)
                    flag.verify()
                    need(json.loads(local_probe("/api/internal/activity-release", key=secret_values["TADAZZ_ACTIVITY_OPERATOR_KEY"])).get("activeRooms") == 0,
                         "A room appeared during the native hold")
                    replace_owned_file(CADDY_FILE, original_caddy, final_caddy, transaction)
                    persistent_changed = True
                    gate.commit_exposed()
                    report.update(container=replacement_id, checkedRoutes=checked, sourceRowsUnchanged=True, customerFilesUnchanged=True,
                                  nonActivityEnvironmentUnchanged=True, phoneGatewayUnchanged=True, caddyLoggingPersistent=True,
                                  geoipSha256=GEO_SHA, nativeAdmissionHeld=True, caddyRedactionVerified=True)
                except BaseException as failure:
                    if mutation:
                        try:
                            gate.close_public()
                            gate.restore_target = gate.original
                            if persistent_changed:
                                replace_owned_file(CADDY_FILE, final_caddy, original_caddy, transaction)
                                persistent_changed = False
                            gate.remove_rules()
                            report["rollback"] = self.base.restore_owned_release(live, candidate, replacement_id, transaction)
                            report["serviceRolledBack"] = True
                        except BaseException as rollback_error:
                            report["activationFailure"] = str(failure)
                            report["rollbackFailure"] = str(rollback_error)
                            raise RuntimeError("Activation failed and owned rollback is incomplete; inspect private receipt") from rollback_error
                    if flag.identity is not None: flag.remove()
                    raise
            # No potentially game-closing reload/stop remains after this point.
            # If resume cannot verify ownership, leave the healthy candidate held.
            flag.remove()
            report.update(success=True, admissionResumed=True, bootstrapAdmissionRaceEliminated=True,
                          gateCleanupVerified=True, gateTransaction=gate.transaction, finishedAt=time.time())
        except BaseException as error:
            report["failure"] = str(error)
            report["admissionResumed"] = flag.identity is None
            raise
        finally:
            private_write(self.root / "deployment-result.json", report)
            print(json.dumps(report), flush=True)


ACTIVITY_PROBE = r'''
const crypto=require('crypto'),http=require('http'),{DatabaseSync}=require('node:sqlite');
const check=(v,m)=>{if(!v)throw Error(m)};
const jwt=(sub,sid)=>{let h=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),p=Buffer.from(JSON.stringify({sub,sid,role:'manager',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+600})).toString('base64url');return h+'.'+p+'.'+crypto.createHmac('sha256',process.env.JWT_SECRET).update(h+'.'+p).digest('base64url')};
const admin=jwt('11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333'),user=jwt('22222222-2222-4222-8222-222222222222','44444444-4444-4444-8444-444444444444');
const request=(path,token,body,method)=>new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port:3000,path,method:method??(body?'POST':'GET'),headers:{host:'tadazz.com',origin:'https://tadazz.com',...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json','X-Tadazz-Release-Key':process.env.TADAZZ_ACTIVITY_OPERATOR_KEY},timeout:4000},res=>{let chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}));res.on('error',reject)});req.on('error',reject);req.on('timeout',()=>req.destroy(Error('fixture-timeout')));req.end(body?JSON.stringify(body):undefined)});
(async()=>{
const hold=await request('/api/internal/activity-release');check(hold.status===200&&JSON.parse(hold.text).draining===true&&JSON.parse(hold.text).activeRooms===0,'admission hold');
for(const path of ['/overview','/customers','/events','/health','/export']){check((await request('/api/activity'+path)).status===401,'anonymous admin denial');check((await request('/api/activity'+path,user)).status===403,'ordinary manager denial')}
const capabilities=await request('/api/activity/capabilities',admin);check(capabilities.status===200&&JSON.parse(capabilities.text).enabled===true,'enabled admin API');
const denied=await request('/api/activity/collect',user,{schemaVersion:1,consent:'denied',events:[{eventId:crypto.randomUUID(),occurredAt:new Date().toISOString(),name:'page.viewed',metadata:{}}]});check(denied.status===400&&!denied.headers['set-cookie'],'no preconsent identifier');
const id=crypto.randomUUID(),event={schemaVersion:1,consent:'granted',events:[{eventId:id,occurredAt:new Date().toISOString(),name:'page.viewed',metadata:{}}]};
const accepted=await request('/api/activity/collect',user,event);check(accepted.status===202&&accepted.headers['set-cookie'],'durable optional acceptance');
check((await request('/api/activity/collect',user,event)).status===202,'idempotent accepted retry');
await new Promise(r=>setTimeout(r,1200));
const all=await request('/api/activity/events?actorClass=all&environment=test',admin);check(all.status===200&&all.text.includes(id),'durable fixture event visible');
check(JSON.parse(all.text).items.find(event=>event.eventId===id)?.appVersion===process.env.TADAZZ_ACTIVITY_RELEASE_REVISION,'artifact event revision');
const defaults=await request('/api/activity/events',admin);check(defaults.status===200&&!defaults.text.includes(id),'test events excluded by default');
const revoked=await request('/api/activity/collect',undefined,undefined,'DELETE');check(revoked.status===200&&(revoked.headers['set-cookie']??[]).join(';').includes('Max-Age=0'),'optional consent revoke');
const db=new DatabaseSync(process.env.CONFIG_PATH+'/tadazz-accounts.sqlite');db.prepare('DELETE FROM sessions WHERE id=?').run('33333333-3333-4333-8333-333333333333');db.close();
check((await request('/api/activity/capabilities',admin)).status===401,'real session revocation');
console.log(JSON.stringify({qualified:true,durableIngest:true,adminDeniedByDefault:true,revocableSession:true,consentRequired:true,testExcluded:true}));
})().catch(e=>{console.error(e.message);process.exit(1)});
'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=["stage", "activate", "status"])
    parser.add_argument("--release-dir", required=True)
    parser.add_argument("--base-helper", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    release = ActivityRelease(args.release_dir, args.base_helper)
    if args.phase == "status":
        release.base.status()
    elif args.phase == "stage":
        with Path("/var/lock/tadazz-release.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            release.stage()
    else:
        # BootstrapReleaseGate owns the one shared flock across activation.
        release.activate()


if __name__ == "__main__":
    main()
