#!/usr/bin/env python3
"""Guarded, explicit Tadazz MCP cutover on the inspected Oracle Linux host.

Default --action preflight is read-only. On Tadazz production use
deploy/continuous for releases and an off-host verified backup.
The legacy --action qualify-backup and --action deploy modes retain their
historical stop-and-archive behavior for isolated development fixtures.
Deployment NEVER restores over live data,
deletes a container/image/file, generates keys, edits a proxy, or prints secrets.
Run --self-test locally for bounded failure-path/backup tests using synthetic data.
"""

import argparse
import base64
import copy
import datetime as dt
import hashlib
import http.client
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import signal
import socket
import sqlite3
import stat
import struct
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid


CONFIG_ROOT = Path("/var/lib/tadazz-release-5312660/config")
PRODUCTION_HOST = "tadazz-quiz-server"
PUBLIC_ORIGIN = "https://tadazz.com"
# Initial consent advertises the ordered tool-scope union (server/http.ts).
MCP_SCOPES = (
    "tadazz.catalog.read", "tadazz.drafts.read", "tadazz.library.write",
    "tadazz.drafts.write", "tadazz.exports.read",
)
MCP_CHALLENGE = ('Bearer resource_metadata="' + PUBLIC_ORIGIN +
                 '/.well-known/oauth-protected-resource", scope="' + " ".join(MCP_SCOPES) + '"')
LOCAL_ORIGIN = "http://127.0.0.1:3000"
ENV_OVERRIDES = {
    "CONFIG_PATH": "/app/config",
    "SOCKET_PORT": "3001",
    "TADAZZ_MCP_SERVICE_ENABLED": "true",
    "TADAZZ_INLINE_GAME_PREVIEW_ENABLED": "true",
}
# Exact owner-curated publishedGameIds in core/show-library/public-demo-catalogue.ts.
# Historical original themes retain their independent authored-show qualification.
PUBLIC_CATALOGUE_IDS = (
    "great-guessoff", "story", "family-mixup", "perfect-pair", "birthday-spotlight",
    "through-the-years", "the-big-12", "classroom", "number-quest", "time-travellers", "around-the-world",
    "royal-quiz", "mystery-noir", "office-plot-twist",
)
ORIGINAL_THEME_IDS = (
    "royal-quiz", "neon-arcade", "retro-tv", "magic-storybook",
    "crystal-future", "carnival-pop", "sports-arena", "mystery-noir",
)
ORIGINAL_QA_FILES = {"extensions/qa/original-themes/" + name for name in
                     ("account-verify.mjs", "browser-verify.mjs", "audio-observer.mjs", "contract.mjs", "legacy-catalogue.mjs", "prepare-legacy-overlay.mjs", "linux-browser-verify.py")}
MAX_TREE_BYTES = 16 * 1024**3
MAX_FILES = 200000
MAX_LOG_BYTES = 16 * 1024**2
IMAGE_RE = re.compile(r"^sha256:[a-f0-9]{64}$")
SHA_RE = re.compile(r"^[a-f0-9]{40}$")
HEX_RE = re.compile(r"^[a-f0-9]{64}$")
PACKAGE_RUNTIME_SECRET = Path("/var/lib/tadazz-package-runtime/runtime-capability")
PACKAGE_RUNTIME_ENTRYPOINT = ["node", "/app/runtime/bootstrap.mjs"]
PACKAGE_RUNTIME_LABELS = (
    "com.tadazz.package-runtime.source-manifest-sha256",
    "com.tadazz.package-runtime.runtime-sha256",
    "com.tadazz.package-runtime.bootstrap-sha256",
)


class GateError(RuntimeError):
    """Only fixed, non-sensitive reason codes may reach stdout."""


def require(condition, code):
    if not condition:
        raise GateError(code)


def sha256(path):
    result = hashlib.sha256()
    with open(path, "rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def canonical_digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def require_continuous_release_on_production(action):
    if action in ("deploy", "qualify-backup"):
        hostname = socket.gethostname().split(".", 1)[0].lower()
        require(hostname != PRODUCTION_HOST, "PRODUCTION_LEGACY_MUTATION_FORBIDDEN_USE_DEPLOY_CONTINUOUS")


def plain_path(path, directory=True, root_owned=False):
    path = Path(path)
    require(path.is_absolute() and path == Path(os.path.normpath(path)), "PATH_NOT_ABSOLUTE_CANONICAL")
    chain = list(reversed(path.parents)) + [path]
    for index, component in enumerate(chain):
        info = component.lstat()
        require(not stat.S_ISLNK(info.st_mode), "SYMLINK_REJECTED")
        expected_dir = directory or index < len(chain) - 1
        require(stat.S_ISDIR(info.st_mode) if expected_dir else stat.S_ISREG(info.st_mode), "PATH_TYPE_REJECTED")
    if root_owned:
        info = path.stat()
        require(info.st_uid == 0 and not info.st_mode & 0o022, "PATH_OWNER_MODE_REJECTED")
    return path


def read_json(path, limit=1024 * 1024):
    plain_path(path, directory=False)
    require(path.stat().st_size <= limit, "JSON_TOO_LARGE")
    return json.loads(path.read_bytes())


def write_private_json(path, value):
    # Unique destination, no overwrite of previous receipts or private backups.
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
    with os.fdopen(fd, "wb") as stream:
        stream.write(json.dumps(value, indent=2, sort_keys=True).encode() + b"\n")
        stream.flush()
        os.fsync(stream.fileno())


class DockerConnection(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect("/var/run/docker.sock")


def docker_bytes(method, path, body=None, limit=4 * 1024**2):
    connection = DockerConnection("localhost", timeout=45)
    encoded = None if body is None else json.dumps(body).encode()
    try:
        connection.request(method, path, body=encoded, headers={"Content-Type": "application/json"})
        response = connection.getresponse()
        content = response.read(limit + 1)
        require(len(content) <= limit, "DOCKER_RESPONSE_LIMIT")
        # Do not echo Docker error bodies: they can contain env or private paths.
        require(response.status < 400, "DOCKER_HTTP_" + str(response.status))
        return content
    finally:
        connection.close()


def docker_api(method, path, body=None):
    content = docker_bytes(method, path, body)
    return json.loads(content) if content else None


def inspect(container):
    return docker_api("GET", "/containers/" + container + "/json")


def env_map(items):
    result = {}
    for entry in items or []:
        require(isinstance(entry, str) and "=" in entry, "ENV_INVALID")
        name, value = entry.split("=", 1)
        require(name and name not in result, "ENV_DUPLICATE")
        result[name] = value
    return result


def package_runtime_origin(value):
    """An explicit external HTTPS origin, never a URL/path or an alias spelling."""
    require(isinstance(value, str) and 1 <= len(value) <= 256, "PACKAGE_RUNTIME_ORIGIN_INVALID")
    try:
        parsed = urllib.parse.urlsplit(value)
        host, port = parsed.hostname, parsed.port
    except ValueError:
        raise GateError("PACKAGE_RUNTIME_ORIGIN_INVALID") from None
    require(parsed.scheme == "https" and host and
            re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+", host) and
            not parsed.username and not parsed.password and not parsed.path and
            not parsed.query and not parsed.fragment and
            (port is None or 1 <= port <= 65535 and port != 443), "PACKAGE_RUNTIME_ORIGIN_INVALID")
    canonical_origin = "https://" + host + (":" + str(port) if port is not None else "")
    require(value == canonical_origin and value != PUBLIC_ORIGIN, "PACKAGE_RUNTIME_ORIGIN_INVALID")
    return value


def package_runtime_options(args):
    origin = getattr(args, "package_runtime_origin", None)
    container = getattr(args, "expected_package_runtime_container", None)
    image = getattr(args, "expected_package_runtime_image", None)
    revision = getattr(args, "expected_package_runtime_revision", None)
    if origin is None:
        require(container is None and image is None and revision is None, "PACKAGE_RUNTIME_PINS_WITHOUT_ORIGIN")
        return None
    origin = package_runtime_origin(origin)
    require(isinstance(container, str) and HEX_RE.fullmatch(container) and
            isinstance(image, str) and IMAGE_RE.fullmatch(image) and
            isinstance(revision, str) and SHA_RE.fullmatch(revision), "PACKAGE_RUNTIME_PINS_REQUIRED")
    return {"origin": origin, "parentOrigin": PUBLIC_ORIGIN, "container": container,
            "image": image, "sourceRevision": revision}



def managed_client_proxy_options(args):
    pin = getattr(args, "managed_client_proxy_config_sha256", None)
    if pin is None:
        return None
    require(isinstance(pin, str) and HEX_RE.fullmatch(pin), "MANAGED_CLIENT_PROXY_PIN_INVALID")
    return {"configSha256": pin, "host": "tadazz.com", "trust": "loopback"}


def managed_client_proxy_policy(container):
    environment = env_map(container["Config"].get("Env"))
    return {"trust": environment.get("TADAZZ_MANAGED_CLIENT_TRUST_PROXY"),
            "host": environment.get("TADAZZ_MANAGED_CLIENT_PROXY_HOST")}


def managed_client_proxy_config_proof(configuration, options):
    require(hashlib.sha256(canonical(configuration)).hexdigest() == options["configSha256"],
            "MANAGED_CLIENT_PROXY_ACTIVE_CONFIG_CHANGED")
    matches = []

    def visit(value, hosts=None):
        if isinstance(value, list):
            for child in value:
                visit(child, hosts)
        elif isinstance(value, dict):
            matchers = value.get("match")
            if isinstance(matchers, list):
                host_matchers = [m.get("host") for m in matchers if isinstance(m, dict) and "host" in m]
                if host_matchers:
                    hosts = {host for group in host_matchers for host in group}
            if value.get("handler") == "reverse_proxy" and hosts and "tadazz.com" in hosts:
                upstreams = value.get("upstreams", [])
                if any(u.get("dial") == "127.0.0.1:3000" for u in upstreams):
                    require(hosts == {"tadazz.com"} and upstreams == [{"dial": "127.0.0.1:3000"}],
                            "MANAGED_CLIENT_PROXY_SCOPE_CHANGED")
                    request = value.get("headers", {}).get("request", {})
                    header = "x-tadazz-client-ip"
                    values = [v for k, v in request.get("set", {}).items() if k.lower() == header]
                    require(values == [["{http.request.remote.host}"]] and
                            not any(k.lower() == header for k in request.get("add", {})) and
                            not any(k.lower() == header for k in request.get("delete", [])),
                            "MANAGED_CLIENT_PROXY_HEADER_NOT_OVERWRITTEN")
                    matches.append(value)
            for key, child in value.items():
                if key != "match":
                    visit(child, hosts)

    visit(configuration.get("apps", {}).get("http", {}).get("servers", {}))
    require(len(matches) == 1, "MANAGED_CLIENT_PROXY_ROUTE_AMBIGUOUS")
    return dict(options)


def validate_managed_client_proxy(args):
    options = managed_client_proxy_options(args)
    if options is None:
        return None

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, request, fp, code, message, headers, newurl):
            return None

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open("http://127.0.0.1:2019/config/", timeout=5) as response:
        raw = response.read(4 * 1024**2 + 1)
        require(response.status == 200 and len(raw) <= 4 * 1024**2,
                "MANAGED_CLIENT_PROXY_CONFIG_UNAVAILABLE")
    return managed_client_proxy_config_proof(json.loads(raw), options)


def contact_email_to(args):
    value = getattr(args, "contact_email_to", None)
    if value is None:
        return None
    # A single bare ASCII mailbox; reject display names, lists and header injection.
    atom = r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+"
    label = r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    require(isinstance(value, str) and len(value) <= 254 and
            re.fullmatch(atom + r"(?:\." + atom + r")*@" +
                         label + r"(?:\." + label + r")*\.[A-Za-z]{2,63}", value) and
            len(value.split("@")[0]) <= 64, "CONTACT_EMAIL_TO_INVALID")
    return value


def contact_mail_proof(recipient):
    return {"recipient": recipient, "available": True}


def contact_mail_probe(origin):
    _, response = json_probe(origin, "/api/contact/config", expected={"available": True})
    require(response["headers"].get("cache-control") == "no-store", "CONTACT_CONFIG_CACHE_POLICY")
    return {"available": True, "noStore": True, "messageSent": False}


def deployment_env_overrides(origin=None, managed_proxy=None, contact_recipient=None):
    result = dict(ENV_OVERRIDES)
    if contact_recipient is not None:
        result["TADAZZ_CONTACT_EMAIL_TO"] = contact_email_to(argparse.Namespace(contact_email_to=contact_recipient))
    if managed_proxy is not None:
        result.update(TADAZZ_MANAGED_CLIENT_TRUST_PROXY=managed_proxy["trust"],
                      TADAZZ_MANAGED_CLIENT_PROXY_HOST=managed_proxy["host"])
    if origin is not None:
        result.update(TADAZZ_PACKAGE_RUNTIME_ENABLED="true",
                      TADAZZ_PACKAGE_RUNTIME_ORIGIN=package_runtime_origin(origin),
                      TADAZZ_PACKAGE_PARENT_ORIGIN=PUBLIC_ORIGIN)
    return result


def package_runtime_policy(container):
    environment = env_map(container["Config"].get("Env"))
    return {"enabled": environment.get("TADAZZ_PACKAGE_RUNTIME_ENABLED") == "true",
            "origin": environment.get("TADAZZ_PACKAGE_RUNTIME_ORIGIN"),
            "parentOrigin": environment.get("TADAZZ_PACKAGE_PARENT_ORIGIN")}


def desired_package_container(original, origin=None, managed_proxy=None, contact_recipient=None):
    previous = env_map(original["Config"].get("Env"))
    if contact_recipient is not None:
        require(previous.get("RESEND_API_KEY") and
                (previous.get("TADAZZ_CONTACT_EMAIL_FROM", "").strip() or
                 previous.get("TADAZZ_AUTH_EMAIL_FROM", "").strip()),
                "CONTACT_MAIL_TRANSPORT_REQUIRED")
    if origin is not None:
        require(previous.get("TADAZZ_ACCOUNTS_ENABLED") == "true" and
                previous.get("TADAZZ_PACKAGE_INSTALLER_ENABLED") == "true",
                "PACKAGE_RUNTIME_REQUIRES_ACCOUNTS_INSTALLER")
    return {"Config": {"Env": [name + "=" + value for name, value in
                               {**previous, **deployment_env_overrides(origin, managed_proxy, contact_recipient)}.items()]}}


def package_runtime_identity(args):
    options = package_runtime_options(args)
    if options is None:
        return None
    return {**options, "operatorSha256": sha256(Path(__file__).resolve())}


def validate_package_runtime_container(args, container, docker=None):
    """One separately pinned, read-only runtime; never a general mount exception."""
    options = package_runtime_options(args)
    require(options is not None and container["Id"] == options["container"] and
            container["Image"] == options["image"] and
            container.get("Name") == "/tadazz-package-runtime", "PACKAGE_RUNTIME_IDENTITY_CHANGED")
    state = container["State"]
    require(state.get("Running") is True and not state.get("Paused") and not state.get("Restarting"),
            "PACKAGE_RUNTIME_NOT_STABLE_RUNNING")
    image = (docker or docker_api)("GET", "/images/" + options["image"] + "/json")
    require(image["Id"] == options["image"], "PACKAGE_RUNTIME_IMAGE_CHANGED")
    config, host = container["Config"], container["HostConfig"]
    labels = image["Config"].get("Labels") or {}
    container_labels = config.get("Labels") or {}
    require(labels.get("org.opencontainers.image.revision") == options["sourceRevision"] and
            container_labels.get("org.opencontainers.image.revision") == options["sourceRevision"] and
            all(isinstance(labels.get(name), str) and HEX_RE.fullmatch(labels[name]) and
                container_labels.get(name) == labels[name]
                for name in PACKAGE_RUNTIME_LABELS), "PACKAGE_RUNTIME_SOURCE_PIN_MISMATCH")
    require(config.get("User") == "0:0" and image["Config"].get("User") == "0:0" and
            config.get("Entrypoint") == PACKAGE_RUNTIME_ENTRYPOINT and
            image["Config"].get("Entrypoint") == PACKAGE_RUNTIME_ENTRYPOINT and
            config.get("Cmd") in (None, []) and image["Config"].get("Cmd") in (None, []),
            "PACKAGE_RUNTIME_LAUNCH_CONTRACT")
    require(config.get("WorkingDir") == "/app/runtime" and image["Config"].get("WorkingDir") == "/app/runtime",
            "PACKAGE_RUNTIME_LAUNCH_CONTRACT")
    expected_env = {"TADAZZ_PACKAGE_STORE": "/runtime-store",
                    "TADAZZ_PACKAGE_PARENT_ORIGIN": PUBLIC_ORIGIN,
                    "TADAZZ_PACKAGE_RUNTIME_ORIGIN": options["origin"],
                    "TADAZZ_PACKAGE_RUNTIME_PORT": "3192"}
    environment = env_map(config.get("Env"))
    image_env = env_map(image["Config"].get("Env"))
    require(set(environment) <= set(expected_env) | {"PATH", "NODE_VERSION", "YARN_VERSION", "NODE_ENV"} and
            environment == {**image_env, **expected_env}, "PACKAGE_RUNTIME_ENV_CHANGED")
    require(host.get("ReadonlyRootfs") is True and not host.get("Privileged") and
            host.get("CapDrop") == ["ALL"] and not host.get("CapAdd") and
            host.get("SecurityOpt") in (["no-new-privileges"], ["no-new-privileges:true"], ["no-new-privileges=true"]) and
            not host.get("AutoRemove") and not host.get("Tmpfs") and not host.get("Devices") and
            not host.get("DeviceRequests") and not host.get("VolumesFrom") and
            not host.get("PidMode") and not host.get("UTSMode") and
            host.get("IpcMode") == "private", "PACKAGE_RUNTIME_SECURITY_CHANGED")
    require(host.get("NetworkMode") == "bridge" and
            host.get("PortBindings") == {"3192/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3192"}]} and
            not host.get("ExtraHosts") and not host.get("Links"), "PACKAGE_RUNTIME_NETWORK_CHANGED")
    require(host.get("Memory") == 256 * 1024**2 and host.get("MemorySwap") == 256 * 1024**2 and
            host.get("NanoCpus") == 500000000 and host.get("PidsLimit") == 64,
            "PACKAGE_RUNTIME_RESOURCE_LIMITS_CHANGED")
    store = CONFIG_ROOT / "extensions/packages"
    expected_mounts = {"/runtime-store": str(store),
                       "/run/secrets/runtime-capability": str(PACKAGE_RUNTIME_SECRET)}
    mounts = container.get("Mounts", [])
    require(len(mounts) == 2 and {m.get("Destination") for m in mounts} == set(expected_mounts),
            "PACKAGE_RUNTIME_MOUNTS_CHANGED")
    for mount in mounts:
        require(mount.get("Type") == "bind" and mount.get("RW") is False and
                mount.get("Source") == expected_mounts[mount["Destination"]] and
                mount.get("Propagation") == "rprivate", "PACKAGE_RUNTIME_MOUNTS_CHANGED")
    plain_path(store, root_owned=True)
    secret = plain_path(PACKAGE_RUNTIME_SECRET, directory=False, root_owned=True)
    info = secret.stat()
    require(stat.S_IMODE(info.st_mode) in (0o400, 0o600) and info.st_nlink == 1 and
            info.st_size in (64, 65), "PACKAGE_RUNTIME_SECRET_PERMISSIONS")
    return package_runtime_identity(args)


def package_probe_policy(container):
    # Docker Config.Env is immutable for this inspected container identity.
    # Accounts are mandatory here; the application's REMOTE_QA exception cannot
    # admit an account-disabled deployment or change this expected status.
    environment = env_map(container["Config"].get("Env"))
    require(environment.get("TADAZZ_ACCOUNTS_ENABLED") == "true", "PACKAGE_PROBE_ACCOUNTS_REQUIRED")
    enabled = environment.get("TADAZZ_PACKAGE_INSTALLER_ENABLED") == "true"
    return {"accountsEnabled": True, "installerEnabled": enabled,
            "expectedStatus": 401 if enabled else 404}


def package_probe_proof(policy):
    require(isinstance(policy, dict) and set(policy) == {"accountsEnabled", "installerEnabled", "expectedStatus"} and
            policy["accountsEnabled"] is True and type(policy["installerEnabled"]) is bool and
            policy["expectedStatus"] == (401 if policy["installerEnabled"] else 404), "PACKAGE_PROBE_POLICY_INVALID")
    return {**policy, "status": policy["expectedStatus"], "contentType": "application/json"}


def record_probe_failure(report, error, key="probeFailure"):
    if isinstance(error, GateError) and hasattr(error, "probe"):
        report[key] = error.probe


def safe_probe_routes(value):
    require(isinstance(value, dict) and len(value) <= 128, "PROBE_DIAGNOSTIC_SCHEMA")
    result = {}
    for path, item in value.items():
        require(isinstance(path, str) and len(path) <= 2048 and
                re.fullmatch(r"(?:GET|HEAD|POST) /[A-Za-z0-9_./-]*", path), "PROBE_DIAGNOSTIC_PATH")
        require(isinstance(item, dict) and set(item) == {"status", "expectedStatus", "contentType"} and
                type(item["status"]) is int and 100 <= item["status"] <= 599 and
                type(item["expectedStatus"]) is int and 100 <= item["expectedStatus"] <= 599 and
                isinstance(item["contentType"], str) and len(item["contentType"]) <= 128 and
                (not item["contentType"] or re.fullmatch(r"[a-z0-9.+-]+/[a-z0-9.+-]+", item["contentType"])),
                "PROBE_DIAGNOSTIC_VALUE")
        result[path] = dict(item)
    return result


def replacement_payload(original, image, revision, run_id, runtime_origin=None, managed_proxy=None, contact_recipient=None):
    payload = copy.deepcopy(original["Config"])
    previous = env_map(payload.get("Env"))
    for name in ("TMPDIR", "TEMP", "TMP"):
        value = previous.get(name)
        if value:
            require(value.startswith("/") and value != "/app/config" and not value.startswith("/app/config/"), "TEMP_INSIDE_CUSTOMER_CONFIG")
    merged = env_map(desired_package_container(original, runtime_origin, managed_proxy, contact_recipient)["Config"]["Env"])
    payload["Env"] = [name + "=" + value for name, value in merged.items()]
    payload["Image"] = image["Id"]
    payload["Labels"] = {
        **(payload.get("Labels") or {}),
        "org.opencontainers.image.revision": revision,
        "com.tadazz.mcp.channel": "private",
        "com.tadazz.mcp.deployment": run_id,
    }
    payload["HostConfig"] = copy.deepcopy(original["HostConfig"])
    return payload


def decode_logs(raw, tty=False):
    if tty:
        return raw.decode("utf-8", errors="replace")
    parts, offset = [], 0
    while offset < len(raw):
        require(len(raw) - offset >= 8, "LOG_FRAME_TRUNCATED")
        channel, zero, length = raw[offset], raw[offset + 1:offset + 4], struct.unpack(">I", raw[offset + 4:offset + 8])[0]
        require(channel in (1, 2) and zero == b"\x00\x00\x00", "LOG_FRAME_INVALID")
        offset += 8
        require(offset + length <= len(raw), "LOG_FRAME_TRUNCATED")
        parts.append(raw[offset:offset + length])
        offset += length
    return b"".join(parts).decode("utf-8", errors="replace")


def native_activity_status(original):
    """Read the authenticated native registry; logs never establish an empty room set.

    The release owner holds its own admission flag across the full transaction.
    This read does not acquire or release that flag and never disconnects a room.
    """
    def same_container(current):
        require(current.get("Id") == original.get("Id") and current.get("Image") == original.get("Image") and
                current.get("Config") == original.get("Config") and
                current.get("HostConfig") == original.get("HostConfig") and
                current.get("Mounts") == original.get("Mounts") and
                current.get("State", {}).get("StartedAt") == original.get("State", {}).get("StartedAt") and
                current.get("State", {}).get("Running") is True and
                not current.get("State", {}).get("Paused") and not current.get("State", {}).get("Restarting"),
                "ROOM_CONTAINER_IDENTITY_CHANGED")

    same_container(inspect("tadazz"))
    environment = env_map(original["Config"].get("Env"))
    key = environment.get("TADAZZ_ACTIVITY_OPERATOR_KEY", "")
    require(isinstance(key, str) and 32 <= len(key) <= 256 and key.isascii() and
            all(33 <= ord(char) <= 126 for char in key), "ROOM_OPERATOR_KEY_UNAVAILABLE")
    expected_revision = environment.get("TADAZZ_RELEASE_REVISION", "unknown")
    require(expected_revision == "unknown" or
            isinstance(expected_revision, str) and SHA_RE.fullmatch(expected_revision),
            "ROOM_REVISION_ENV_INVALID")
    url = LOCAL_ORIGIN + "/api/internal/activity-release"
    query = urllib.request.Request(
        url, method="GET",
        headers={"Host": "tadazz.com", "Accept": "application/json", "Accept-Encoding": "identity",
                 "Cache-Control": "no-store", "X-Tadazz-Release-Key": key})
    began = dt.datetime.now(dt.timezone.utc)
    deadline_start = time.monotonic()
    try:
        response = HTTP.open(query, timeout=5)
    except urllib.error.HTTPError as error:
        code = error.code
        error.close()
        raise GateError("ROOM_STATUS_HTTP_" + str(code)) from None
    except (OSError, ValueError, http.client.HTTPException):
        raise GateError("ROOM_STATUS_UNAVAILABLE") from None
    try:
        with response:
            require(response.status == 200, "ROOM_STATUS_HTTP_" + str(response.status))
            require(response.geturl() == url and not response.headers.get("location"), "ROOM_STATUS_REDIRECT")
            require(response.headers.get("content-type", "").split(";", 1)[0].strip().lower() == "application/json" and
                    response.headers.get("cache-control") == "no-store", "ROOM_STATUS_HEADERS")
            raw = bytearray()
            while True:
                require(time.monotonic() - deadline_start <= 5, "ROOM_STATUS_DEADLINE")
                # read1 performs at most one socket read. A trickling peer cannot
                # extend a full-body read indefinitely; each socket read also has
                # the five-second timeout passed to open().
                chunk = response.read1(4097 - len(raw))
                raw.extend(chunk)
                require(time.monotonic() - deadline_start <= 5, "ROOM_STATUS_DEADLINE")
                require(len(raw) <= 4096, "ROOM_STATUS_BODY_LIMIT")
                if not chunk:
                    break
    except GateError:
        raise
    except (OSError, ValueError, http.client.HTTPException):
        raise GateError("ROOM_STATUS_UNAVAILABLE") from None
    ended = dt.datetime.now(dt.timezone.utc)
    require(time.monotonic() - deadline_start <= 5, "ROOM_STATUS_DEADLINE")
    try:
        def unique_fields(pairs):
            result = {}
            for name, field in pairs:
                if name in result:
                    raise ValueError("duplicate room status field")
                result[name] = field
            return result
        value = json.loads(raw, object_pairs_hook=unique_fields)
    except (ValueError, UnicodeError):
        raise GateError("ROOM_STATUS_JSON_INVALID") from None
    require(isinstance(value, dict) and set(value) == {"draining", "activeRooms", "checkedAt", "revision"} and
            type(value["draining"]) is bool and type(value["activeRooms"]) is int and value["activeRooms"] >= 0 and
            isinstance(value["checkedAt"], str) and
            re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?Z", value["checkedAt"]),
            "ROOM_STATUS_SCHEMA")
    try:
        checked = dt.datetime.fromisoformat(value["checkedAt"].replace("Z", "+00:00"))
    except ValueError:
        raise GateError("ROOM_STATUS_SCHEMA") from None
    require(began - dt.timedelta(seconds=1) <= checked <= ended + dt.timedelta(seconds=1),
            "ROOM_STATUS_STALE")
    require(value["revision"] == expected_revision, "ROOM_STATUS_REVISION_MISMATCH")
    same_container(inspect("tadazz"))
    return {"count": value["activeRooms"], "source": "authenticated-native-registry",
            "container": original["Id"], "image": original["Image"], "lastCountAt": value["checkedAt"],
            "observedAt": ended.isoformat(), "reportedRevision": expected_revision,
            "reportedRevisionBoundToContainerEnvironment": True,
            "newRoomAdmissionHeld": value["draining"], "requiresOwnedDrainAcrossCutover": True,
            "checkStopRaceEliminated": False}


def game_count_evidence(original, *, require_draining=False):
    status = native_activity_status(original)
    require(status["count"] == 0, "ACTIVE_ROOMS_PRESENT")
    require(not require_draining or status["newRoomAdmissionHeld"] is True, "ROOM_ADMISSION_NOT_HELD")
    return status


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None


HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())


def request(origin, path, expected_status=200, method="GET", data=None, max_bytes=4 * 1024**2, host="tadazz.com"):
    require(path.startswith("/") and not path.startswith("//"), "PROBE_PATH_INVALID")
    headers = {"Host": host, "Accept": "*/*", "Accept-Encoding": "identity", "User-Agent": "Tadazz-guarded-release/1"}
    if data is not None:
        headers["Content-Type"] = "text/plain;charset=UTF-8"
    query = urllib.request.Request(origin + path, headers=headers, method=method, data=data)
    try:
        response = HTTP.open(query, timeout=10)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        content_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
        probe = {"path": path.split("?", 1)[0], "method": method, "status": response.status,
                 "expectedStatus": expected_status, "contentType": content_type}
        # Keep only status metadata on a rejected response; never its body,
        # authorization headers or URL query (which may contain a capability).
        if len(content_type) > 128 or (content_type and not re.fullmatch(r"[a-z0-9.+-]+/[a-z0-9.+-]+", content_type)):
            probe["contentType"] = "invalid"
        try:
            content = response.read(max_bytes + 1)
            require(len(content) <= max_bytes, "PROBE_BODY_LIMIT")
            require(response.status == expected_status, "PROBE_STATUS_" + str(response.status) + "_EXPECTED_" + str(expected_status))
        except GateError as error:
            error.probe = probe
            raise
        return {"status": response.status, "headers": {k.lower(): v for k, v in response.headers.items()},
                "body": content, "diagnostic": probe}


def json_probe(origin, path, expected_status=200, expected=None):
    response = request(origin, path, expected_status)
    try:
        require(response["headers"].get("content-type", "").startswith("application/json"), "PROBE_NOT_JSON")
        try:
            value = json.loads(response["body"])
        except (ValueError, UnicodeError):
            raise GateError("PROBE_JSON_INVALID") from None
        if expected is not None:
            require(value == expected, "PROBE_JSON_VALUE")
    except GateError as error:
        error.probe = response["diagnostic"]
        raise
    return value, response


def package_runtime_expected_proof(args):
    identity = package_runtime_identity(args)
    if identity is None:
        return None
    probes = {"health": 200, "missingTicketDenied": 403, "invalidTicketDenied": 403,
              "privateNoStore": True, "noCookies": True, "denialBodiesEmpty": True,
              "securityHeaders": True}
    return {**identity, "readOnlyContainerVerified": True,
            "loopback": dict(probes), "publicHttps": dict(probes)}


def package_runtime_probes(args):
    """Real bounded GETs plus inspected image/security identity; health is not an image attestation."""
    options = package_runtime_options(args)
    if options is None:
        return None
    validate_package_runtime_container(args, inspect(options["container"]))
    host = urllib.parse.urlsplit(options["origin"]).netloc
    expected_permissions = {"camera=()", "microphone=()", "geolocation=()", "autoplay=()"}
    for origin in ("http://127.0.0.1:3192", options["origin"]):
        for path, status in (("/health", 200), ("/render", 403), ("/render?ticket=invalid", 403)):
            response = request(origin, path, status, max_bytes=1024, host=host)
            headers = response["headers"]
            try:
                require({v.strip().lower() for v in headers.get("cache-control", "").split(",")} == {"private", "no-store"} and
                        headers.get("x-content-type-options") == "nosniff" and
                        headers.get("referrer-policy") == "no-referrer" and
                        {v.strip() for v in headers.get("permissions-policy", "").split(",")} == expected_permissions and
                        "set-cookie" not in headers and "location" not in headers and
                        "access-control-allow-origin" not in headers, "PACKAGE_RUNTIME_SECURITY_HEADERS")
                if status == 200:
                    require(headers.get("content-type", "").split(";", 1)[0].strip() == "application/json",
                            "PACKAGE_RUNTIME_HEALTH_NOT_JSON")
                    try:
                        value = json.loads(response["body"])
                    except (ValueError, UnicodeError):
                        raise GateError("PACKAGE_RUNTIME_HEALTH_JSON_INVALID") from None
                    require(value == {"status": "ok"}, "PACKAGE_RUNTIME_HEALTH_INVALID")
                else:
                    require(response["body"] == b"", "PACKAGE_RUNTIME_DENIAL_BODY")
            except GateError as error:
                error.probe = response["diagnostic"]
                raise
    return package_runtime_expected_proof(args)


def billing_disabled_probe(origin):
    value, response = json_probe(origin, "/api/billing/config")
    # Preflight and rollback inspect the legacy response; the qualified candidate
    # also publishes readiness. Accept only these two disabled billing contracts.
    legacy = (isinstance(value, dict) and set(value) == {"enabled"} and
              value["enabled"] is False)
    current = (isinstance(value, dict) and
               set(value) == {"enabled", "configured", "environment", "catalogAvailable"} and
               value["enabled"] is False and value["configured"] is False and
               value["catalogAvailable"] is False and value["environment"] in ("sandbox", "live"))
    if not (legacy or current):
        error = GateError("PROBE_JSON_VALUE")
        error.probe = response["diagnostic"]
        raise error
    return value, response


def live_service_contract(container):
    """Match the existing Google + Creem deployment from its pinned Docker environment."""
    environment = env_map(container["Config"].get("Env")) if container else {}
    if environment.get("TADAZZ_BILLING_ENABLED") != "true":
        return None
    require(environment.get("TADAZZ_ACCOUNTS_ENABLED") == "true" and
            environment.get("TADAZZ_BILLING_PROVIDER") == "creem" and
            environment.get("CREEM_ENVIRONMENT") == "live" and
            all(environment.get(key, "").strip() for key in (
                "TADAZZ_GOOGLE_CLIENT_ID", "TADAZZ_GOOGLE_CLIENT_SECRET",
                "CREEM_API_KEY", "CREEM_WEBHOOK_SECRET")), "LIVE_SERVICE_POLICY_MISMATCH")
    return {"auth": {"accountsEnabled": True, "socialProviders": ["google"]},
            "billing": {"enabled": True, "configured": True, "environment": "live", "catalogAvailable": True}}


def base_probes(origin, package_policy, container=None):
    package_proof = package_probe_proof(package_policy)
    json_probe(origin, "/api/health", expected={"status": "ok"})
    contract = live_service_contract(container)
    if contract is None:
        json_probe(origin, "/api/auth/mode", expected={"accountsEnabled": True})
        billing_disabled_probe(origin)
    else:
        for path, key in (("/api/auth/mode", "auth"), ("/api/billing/config", "billing")):
            actual, response = json_probe(origin, path)
            if canonical_digest(actual) != canonical_digest(contract[key]):
                error = GateError("PROBE_JSON_VALUE")
                error.probe = response["diagnostic"]
                raise error
    for path in ("/api/billing", "/api/quizz", "/api/results", "/api/accounts/me"):
        request(origin, path, 401)
    expected_error = "errors:auth.unauthorized" if package_policy["installerEnabled"] else "not-found"
    _, response = json_probe(origin, "/api/packages/capabilities", package_policy["expectedStatus"],
                             expected={"error": expected_error})
    actual = {**package_policy, "status": response["status"],
              "contentType": response["diagnostic"]["contentType"]}
    if actual != package_proof:
        error = GateError("PACKAGE_PROBE_RESPONSE_MISMATCH")
        error.probe = response["diagnostic"]
        raise error
    return {"packageCapabilities": actual}


def socket_probe(origin):
    query = "/ws/?EIO=4&transport=polling&t=" + uuid.uuid4().hex
    opened = request(origin, query, max_bytes=65536)["body"]
    require(opened.startswith(b"0"), "ENGINEIO_OPEN_PACKET_MISSING")
    packet = json.loads(opened[1:])
    require(isinstance(packet.get("sid"), str) and re.fullmatch(r"[A-Za-z0-9_-]{1,256}", packet["sid"]), "ENGINEIO_SID_INVALID")
    require(isinstance(packet.get("pingInterval"), int) and isinstance(packet.get("pingTimeout"), int), "ENGINEIO_TIMING_MISSING")
    # Close the synthetic transport. No namespace auth, room, player or vote.
    request(origin, query + "&sid=" + packet["sid"], method="POST", data=b"1", max_bytes=65536)


def native_preview_files(stage):
    manifest = read_json(plain_path(stage / "stage-manifest.json", directory=False))
    files = manifest.get("nativeApplicationPreview", {}).get("files")
    require(isinstance(files, list) and len(files) == 2 and
            {item.get("name") for item in files} == {"renderer.mjs", "renderer.css"},
            "NATIVE_PREVIEW_FILES_MISSING")
    for item in files:
        require(isinstance(item.get("bytes"), int) and 0 < item["bytes"] <= 10_000_000 and
                isinstance(item.get("sha256"), str) and HEX_RE.fullmatch(item["sha256"]),
                "NATIVE_PREVIEW_FILE_PIN_INVALID")
        file = plain_path(stage / "web/tadazz-application-runtime" / item["name"], directory=False)
        require(file.stat().st_size == item["bytes"] and sha256(file) == item["sha256"],
                "NATIVE_PREVIEW_PACKAGED_BYTES_CHANGED")
    return files


def native_public_preview_enabled(environment):
    require(environment.get("TADAZZ_INLINE_GAME_PREVIEW_ENABLED") == "true",
            "NATIVE_PREVIEW_FLAG_REQUIRED")
    return environment.get("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED") != "false"


def native_preview_proof(files, public_enabled):
    require(type(public_enabled) is bool, "NATIVE_PUBLIC_PREVIEW_POLICY_INVALID")
    return {"files": files, "inlinePreviewEnabled": True, "packagedHttpBytes": True,
            "privateRuntimeUnauthorized": True, "publicRuntimeEnabled": public_enabled, "publicRuntimeBytesVerified": public_enabled,
            "publicRuntimeInvalidDigestDenied": True, "publicRuntimeInvalidNameDenied": True,
            "publicCatalogueIds": list(PUBLIC_CATALOGUE_IDS) if public_enabled else [],
            "publicCatalogueUnknownIdDenied": True, "authenticatedStudioRender": False}


def native_preview_probes(origin, stage, public_enabled):
    expected = native_preview_proof(native_preview_files(stage), public_enabled)
    files = expected["files"]
    if public_enabled:
        catalogue, _ = json_probe(origin, "/api/extensions/catalogue")
        require(isinstance(catalogue, dict) and set(catalogue) == {"games"} and
                isinstance(catalogue["games"], list) and
                all(isinstance(game, dict) for game in catalogue["games"]) and
                [game.get("id") for game in catalogue["games"]] == list(PUBLIC_CATALOGUE_IDS),
                "PUBLIC_CATALOGUE_IDENTITIES_MISMATCH")
    else:
        json_probe(origin, "/api/extensions/catalogue", 404,
                   expected={"error": "Public games unavailable"})
    json_probe(origin, "/api/extensions/preview/public/unknown-release-example", 404,
               expected={"error": "Preview unavailable"})
    for item in files:
        response = request(origin, "/tadazz-application-runtime/" + item["name"], max_bytes=item["bytes"])
        require(len(response["body"]) == item["bytes"] and
                hashlib.sha256(response["body"]).hexdigest() == item["sha256"],
                "NATIVE_PREVIEW_HTTP_BYTES_MISMATCH")
        request(origin, "/api/extensions/preview/runtime/" + item["sha256"] + "/" + item["name"], 401)
        public_path = "/api/extensions/preview/public-runtime/" + item["sha256"] + "/" + item["name"]
        if public_enabled:
            response = request(origin, public_path, max_bytes=item["bytes"])
            require(len(response["body"]) == item["bytes"] and
                    hashlib.sha256(response["body"]).hexdigest() == item["sha256"],
                    "PUBLIC_NATIVE_PREVIEW_HTTP_BYTES_MISMATCH")
            require(response["headers"].get("cache-control") == "no-store" and
                    response["headers"].get("x-content-type-options") == "nosniff" and
                    response["headers"].get("content-type", "").startswith(
                        "text/css" if item["name"].endswith(".css") else "text/javascript"),
                    "PUBLIC_NATIVE_PREVIEW_HEADERS_MISMATCH")
        else:
            json_probe(origin, public_path, 404, expected={"error": "Preview unavailable"})
        wrong_digest = ("1" if item["sha256"][0] == "0" else "0") + item["sha256"][1:]
        for suffix in (wrong_digest + "/" + item["name"], item["sha256"] + "/unreviewed-runtime.mjs"):
            json_probe(origin, "/api/extensions/preview/public-runtime/" + suffix, 404,
                       expected={"error": "Preview unavailable"})
    return expected


def mcp_probes(origin, stage, config, public_key_x, public_enabled):
    resource, _ = json_probe(origin, "/.well-known/oauth-protected-resource")
    require(resource.get("resource") == PUBLIC_ORIGIN + "/mcp" and resource.get("authorization_servers") == [PUBLIC_ORIGIN + "/oauth"], "RESOURCE_METADATA_MISMATCH")
    require(resource.get("scopes_supported") == list(MCP_SCOPES), "RESOURCE_SCOPES_MISMATCH")
    issuer, _ = json_probe(origin, "/.well-known/oauth-authorization-server/oauth")
    require(issuer.get("issuer") == PUBLIC_ORIGIN + "/oauth", "ISSUER_METADATA_MISMATCH")
    require(issuer.get("authorization_endpoint") == PUBLIC_ORIGIN + "/oauth/authorize" and issuer.get("token_endpoint") == PUBLIC_ORIGIN + "/oauth/token", "OAUTH_ENDPOINT_MISMATCH")
    require("S256" in issuer.get("code_challenge_methods_supported", []), "PKCE_S256_MISSING")
    require(issuer.get("scopes_supported") == list(MCP_SCOPES), "ISSUER_SCOPES_MISMATCH")
    jwks, _ = json_probe(origin, "/oauth/jwks.json")
    require(isinstance(jwks.get("keys"), list) and len(jwks["keys"]) == 1, "JWKS_COUNT")
    key = jwks["keys"][0]
    require(key.get("kid") == config["keyId"] and key.get("kty") == "OKP" and key.get("crv") == "Ed25519" and key.get("x") == public_key_x and "d" not in key, "JWKS_PUBLIC_KEY_MISMATCH")
    _, protected = json_probe(origin, "/mcp", 401)
    require(protected["headers"].get("www-authenticate") == MCP_CHALLENGE, "MCP_CHALLENGE_MISMATCH")
    for path in ("/studio/oauth-consent?oauth_request=release-smoke", "/studio/native-save-consent/" + "a" * 54):
        for method in ("GET", "HEAD"):
            response = request(origin, path, method=method)
            headers = response["headers"]
            require(headers.get("content-type", "").startswith("text/html"), "CONSENT_NOT_HTML")
            require(headers.get("cache-control") == "no-store" and headers.get("x-frame-options") == "DENY" and headers.get("referrer-policy") == "no-referrer", "CONSENT_SECURITY_HEADERS")
            require("frame-ancestors 'none'" in headers.get("content-security-policy", ""), "CONSENT_CSP")
            require(bool(response["body"]) if method == "GET" else not response["body"], "CONSENT_METHOD_BODY")
    index = (stage / "web/index.html").read_bytes()
    require(request(origin, "/")["body"] == index, "WEB_INDEX_ARTIFACT_MISMATCH")
    assets = sorted(set(re.findall(r'(?:src|href)=["\'](/assets/[^"\'?#]+)', index.decode("utf-8"))))
    require(0 < len(assets) <= 100, "WEB_ENTRY_ASSETS_MISSING")
    for path in assets:
        local = stage / "web" / path.lstrip("/")
        plain_path(local, directory=False)
        require(local.stat().st_size <= 8 * 1024**2, "WEB_ENTRY_ASSET_TOO_LARGE")
        require(hashlib.sha256(request(origin, path, max_bytes=8 * 1024**2)["body"]).hexdigest() == sha256(local), "WEB_ASSET_ARTIFACT_MISMATCH")
    socket_probe(origin)
    return {"oauthAndMcp": True, "consentGetHead": True, "indexAndEntryAssets": len(assets), "engineIoOpenClose": True,
            "nativeApplicationPreview": native_preview_probes(origin, stage, public_enabled),
            "installedHostTest": False, "authenticatedGameplayTest": False}


def wait_health(seconds=50):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            json_probe(LOCAL_ORIGIN, "/api/health", expected={"status": "ok"})
            return
        except Exception:
            time.sleep(1)
    raise GateError("STARTUP_HEALTH_TIMEOUT")


def tree_manifest(root):
    root = plain_path(root)
    result, total, count = {}, 0, 0
    root_device = root.stat().st_dev
    for directory, dirs, files in os.walk(root, followlinks=False):
        for name in sorted(dirs + files):
            path = Path(directory) / name
            info = path.lstat()
            require(info.st_dev == root_device and not stat.S_ISLNK(info.st_mode), "PRIVATE_TREE_LINK_OR_MOUNT")
            require(stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode), "PRIVATE_TREE_SPECIAL_FILE")
            entry = {"kind": "directory" if stat.S_ISDIR(info.st_mode) else "file", "mode": stat.S_IMODE(info.st_mode), "uid": info.st_uid, "gid": info.st_gid}
            if entry["kind"] == "file":
                require(info.st_nlink == 1, "PRIVATE_TREE_HARDLINK")
                total += info.st_size
                count += 1
                require(total <= MAX_TREE_BYTES and count <= MAX_FILES, "PRIVATE_TREE_LIMIT")
                entry.update(size=info.st_size, sha256=sha256(path))
            result[str(path.relative_to(root))] = entry
    return result, total, count


def extract_checked(archive, destination, expected):
    destination.mkdir(mode=0o700)
    seen = set()
    with tarfile.open(archive, "r:gz") as stream:
        members = stream.getmembers()
        require(len(members) == len(expected), "RESTORE_MEMBER_COUNT")
        for member in members:
            relative = PurePosixPath(member.name)
            require(not relative.is_absolute() and ".." not in relative.parts and str(relative) == member.name, "RESTORE_TRAVERSAL")
            require(member.name in expected and member.name not in seen, "RESTORE_UNEXPECTED_MEMBER")
            seen.add(member.name)
            spec = expected[member.name]
            require((member.isdir() and spec["kind"] == "directory") or (member.isfile() and spec["kind"] == "file"), "RESTORE_LINK_OR_SPECIAL")
            require(member.mode == spec["mode"] and member.uid == spec["uid"] and member.gid == spec["gid"], "RESTORE_METADATA_MISMATCH")
            target = destination.joinpath(*relative.parts)
            if member.isdir():
                target.mkdir(mode=0o700, exist_ok=False)
            else:
                require(member.size == spec["size"], "RESTORE_FILE_SIZE")
                fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
                with os.fdopen(fd, "wb") as output, stream.extractfile(member) as source:
                    shutil.copyfileobj(source, output, length=1024 * 1024)
                    output.flush()
                    os.fsync(output.fileno())
                os.chmod(target, spec["mode"])
                if hasattr(os, "chown"):
                    os.chown(target, spec["uid"], spec["gid"])
        # Parent directories retain safe extraction permissions until all writes end.
        for name in sorted(expected, key=lambda value: len(PurePosixPath(value).parts), reverse=True):
            spec = expected[name]
            if spec["kind"] == "directory":
                target = destination / name
                os.chmod(target, spec["mode"])
                if hasattr(os, "chown"):
                    os.chown(target, spec["uid"], spec["gid"])
    restored, _, _ = tree_manifest(destination)
    require(restored == expected, "RESTORE_TREE_HASH_MODE_MISMATCH")


def sqlite_restore_checks(restored, expected, proofs):
    proofs.mkdir(mode=0o700)
    checked = 0
    for name, spec in expected.items():
        if spec["kind"] != "file" or spec["size"] < 16:
            continue
        candidate = restored / name
        with candidate.open("rb") as stream:
            header = stream.read(16)
        if header != b"SQLite format 3\x00":
            continue
        # Only the restored private clone is opened. mode=ro retains WAL semantics;
        # immutable=1 would incorrectly ignore WAL and is deliberately not used.
        target = proofs / (hashlib.sha256(name.encode()).hexdigest() + ".sqlite")
        source = sqlite3.connect(candidate.as_uri() + "?mode=ro", uri=True, timeout=5)
        snapshot = sqlite3.connect(target, timeout=5)
        try:
            require(source.execute("PRAGMA quick_check").fetchall() == [("ok",)], "RESTORED_SQLITE_QUICK_CHECK")
            deadline = time.monotonic() + 60
            def progress(status, remaining, total):
                require(time.monotonic() < deadline, "RESTORED_SQLITE_BACKUP_TIMEOUT")
            source.backup(snapshot, pages=256, sleep=0.01, progress=progress)
            require(snapshot.execute("PRAGMA integrity_check").fetchall() == [("ok",)], "RESTORED_SQLITE_INTEGRITY")
        finally:
            snapshot.close()
            source.close()
        os.chmod(target, 0o600)
        checked += 1
    require(checked > 0, "NO_SQLITE_DATABASE_VERIFIED")
    return checked


def archive_private_backup(config, work):
    expected, total, count = tree_manifest(config)
    require(shutil.disk_usage(work).free >= 3 * total + 1024**3, "BACKUP_DISK_RESERVE")
    write_private_json(work / "private-file-manifest.json", expected)
    archive = work / "production-data-private.tar.gz"
    with open(archive, "xb") as raw:
        os.chmod(archive, 0o600)
        with tarfile.open(fileobj=raw, mode="w:gz", dereference=False, compresslevel=1) as stream:
            # Parent directories precede descendants; no followlinks or wildcard tar.
            for name in sorted(expected, key=lambda value: (len(PurePosixPath(value).parts), value)):
                stream.add(config / name, arcname=name, recursive=False)
        raw.flush()
        os.fsync(raw.fileno())
    require(tree_manifest(config)[0] == expected, "PRODUCTION_CHANGED_DURING_STOPPED_BACKUP")
    receipt = {"archive": str(archive), "sha256": sha256(archive), "treeSha256": hashlib.sha256(canonical(expected)).hexdigest(),
               "files": count, "bytes": total, "restoredBytesAndModesVerified": False,
               "consistency": "application-stopped; raw SQLite/WAL/SHM retained", "productionRestorePerformed": False}
    return expected, receipt


def qualify_private_archive(work, expected, receipt):
    archive = Path(receipt["archive"])
    require(sha256(archive) == receipt["sha256"], "PRIVATE_ARCHIVE_PIN_CHANGED")
    restored = work / "restore-private"
    extract_checked(archive, restored, expected)
    checked = sqlite_restore_checks(restored, expected, work / "sqlite-proof-private")
    receipt.update(restoredBytesAndModesVerified=True, sqliteDatabasesVerified=checked,
                   restoreProof="isolated extracted bytes/modes and SQLite backup/integrity")
    return receipt


def private_backup(config, work):
    expected, receipt = archive_private_backup(config, work)
    qualify_private_archive(work, expected, receipt)
    require(tree_manifest(config)[0] == expected, "PRODUCTION_CHANGED_DURING_RESTORE_PROOF")
    return receipt


def validate_client_shape(client):
    # Mirror native-host/production-config.ts and the protocol's method/digest pairing.
    required = {"clientId", "redirectUris", "scopes"}
    optional = {"tokenEndpointAuthMethod", "clientSecretSha256"}
    require(isinstance(client, dict) and required <= set(client) <= required | optional,
            "PRIVATE_CONFIG_CLIENT_SCHEMA")
    require(isinstance(client["clientId"], str) and 1 <= len(client["clientId"]) <= 256 and
            isinstance(client["scopes"], list) and 1 <= len(client["scopes"]) <= 5 and
            all(isinstance(scope, str) and 1 <= len(scope) <= 128 for scope in client["scopes"]),
            "PRIVATE_CONFIG_CLIENT_SCHEMA")
    method = client.get("tokenEndpointAuthMethod", "none")
    if method == "none":
        require("clientSecretSha256" not in client, "PRIVATE_CONFIG_CLIENT_SCHEMA")
    else:
        require(method in ("client_secret_basic", "client_secret_post") and
                isinstance(client.get("clientSecretSha256"), str) and HEX_RE.fullmatch(client["clientSecretSha256"]),
                "PRIVATE_CONFIG_CLIENT_SCHEMA")


def validate_config(args, config_root=CONFIG_ROOT):
    require(args.expected_config_sha256 and args.client_id and args.redirect_uri and args.expected_jwk_x, "OAUTH_RUNTIME_PINS_REQUIRED")
    require(HEX_RE.fullmatch(args.expected_config_sha256) and re.fullmatch(r"[A-Za-z0-9_-]{43}", args.expected_jwk_x), "OAUTH_RUNTIME_PIN_FORMAT")
    root = plain_path(config_root, root_owned=True)
    for parent in (root / "extensions", root / "extensions/mcp-service"):
        plain_path(parent, root_owned=True)
    file = root / "extensions/mcp-service/runtime.json"
    plain_path(file, directory=False, root_owned=True)
    info = file.stat()
    require(stat.S_IMODE(info.st_mode) == 0o600 and info.st_uid == 0 and info.st_nlink == 1, "PRIVATE_CONFIG_PERMISSIONS")
    require(2 <= info.st_size <= 65536 and sha256(file) == args.expected_config_sha256, "PRIVATE_CONFIG_PIN_MISMATCH")
    data = read_json(file, 65536)
    require(set(data) == {"version", "origin", "keyId", "signingPrivateKeyPem", "ticketEncryptionKey", "clients"}, "PRIVATE_CONFIG_SCHEMA")
    require(data["version"] == 1 and data["origin"] == PUBLIC_ORIGIN, "PRIVATE_CONFIG_ORIGIN")
    require(isinstance(data["keyId"], str) and 0 < len(data["keyId"]) <= 128, "PRIVATE_CONFIG_KEY_ID")
    require(isinstance(data["signingPrivateKeyPem"], str) and "-----BEGIN PRIVATE KEY-----" in data["signingPrivateKeyPem"], "PRIVATE_CONFIG_SIGNING_KEY")
    require(isinstance(data["ticketEncryptionKey"], str) and re.fullmatch(r"[A-Za-z0-9_-]{43}", data["ticketEncryptionKey"]), "PRIVATE_CONFIG_TICKET_KEY")
    require(len(base64.urlsafe_b64decode(data["ticketEncryptionKey"] + "=")) == 32, "PRIVATE_CONFIG_TICKET_KEY")
    clients = data["clients"]
    require(isinstance(clients, list) and 1 <= len(clients) <= 20, "PRIVATE_CONFIG_CLIENTS")
    matching = []
    for client in clients:
        validate_client_shape(client)
        uris = client["redirectUris"]
        require(isinstance(uris, list) and 1 <= len(uris) <= 4, "PRIVATE_CONFIG_REDIRECTS")
        for uri in uris:
            require(isinstance(uri, str) and len(uri) <= 2048, "PRIVATE_CONFIG_REDIRECT")
            parsed = urllib.parse.urlsplit(uri)
            require(parsed.scheme == "https" and parsed.hostname and "*" not in parsed.hostname and not parsed.username and not parsed.password and not parsed.query and not parsed.fragment, "PRIVATE_CONFIG_REDIRECT")
        if client["clientId"] == args.client_id:
            matching.append(client)
    require(len(matching) == 1 and set(matching[0]["redirectUris"]) == set(args.redirect_uri), "PRIVATE_CONFIG_EXPECTED_CLIENT_CALLBACK")
    return data


def acquire_deploy_lock(inherited_fd=None, lock_path=Path("/run/lock/tadazz-mcp-deploy.lock")):
    """Own the canonical flock, or duplicate a verified parent's held flock.

    An inherited descriptor must already refer to an exclusive flock on this
    exact private regular file. Reopening the path is never a substitute for
    sharing its open file description. Closing our duplicate leaves the parent
    owner locked across helper boundaries; no helper calls LOCK_UN. All three
    production CLIs require root; synthetic library callers use their own UID.
    """
    import fcntl
    path = Path(lock_path)
    plain_path(path.parent)
    require(path.is_absolute() and path == Path(os.path.normpath(path)), "DEPLOY_LOCK_PATH_UNSAFE")
    owned = None

    def identity(fd):
        current, info = path.lstat(), os.fstat(fd)
        require(stat.S_ISREG(current.st_mode) and stat.S_ISREG(info.st_mode) and
                info.st_uid == os.geteuid() and info.st_nlink == 1 and stat.S_IMODE(info.st_mode) == 0o600 and
                (current.st_dev, current.st_ino) == (info.st_dev, info.st_ino) and
                fcntl.fcntl(fd, fcntl.F_GETFL) & os.O_ACCMODE == os.O_RDWR,
                "DEPLOY_LOCK_UNSAFE")
        return info

    def held_exclusively(fd, info):
        records = []
        for line in Path(f"/proc/self/fdinfo/{fd}").read_text().splitlines():
            if line.startswith("lock:") and " FLOCK " in line:
                records.append(line.split())
        require(len(records) == 1 and len(records[0]) == 9, "INHERITED_RELEASE_LOCK_NOT_HELD")
        fields = records[0]
        require(fields[2:5] == ["FLOCK", "ADVISORY", "WRITE"] and
                fields[5].isdigit() and int(fields[5]) in {os.getpid(), os.getppid()} and
                fields[7:] == ["0", "EOF"], "INHERITED_RELEASE_LOCK_NOT_EXCLUSIVE")
        device = fields[6].split(":")
        require(len(device) == 3 and
                (int(device[0], 16), int(device[1], 16), int(device[2])) ==
                (os.major(info.st_dev), os.minor(info.st_dev), info.st_ino),
                "INHERITED_RELEASE_LOCK_IDENTITY_CHANGED")

    try:
        if inherited_fd is None:
            owned = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
            identity(owned)
            fcntl.flock(owned, fcntl.LOCK_EX | fcntl.LOCK_NB)
        else:
            require(type(inherited_fd) is int and inherited_fd >= 3, "INHERITED_RELEASE_LOCK_FD_INVALID")
            info = identity(inherited_fd)
            held_exclusively(inherited_fd, info)
            # This succeeds only for the same inherited open file description;
            # a separately opened FD conflicts even within the same process.
            fcntl.flock(inherited_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            owned = os.dup(inherited_fd)
            held_exclusively(owned, identity(owned))
        identity(owned)
        return owned
    except BaseException:
        if owned is not None:
            os.close(owned)
        raise


def clone_boot(args, original, image, work, run_id, result):
    """Start only the private restored clone, with network NONE and no ports."""
    restored = plain_path(work / "restore-private", root_owned=True)
    validate_config(args, restored)
    native_files = native_preview_files(work.parent)
    runtime_options = package_runtime_options(args)
    runtime_origin = runtime_options["origin"] if runtime_options else None
    payload = replacement_payload(original, image, args.revision, run_id, runtime_origin, managed_client_proxy_options(args), contact_email_to(args))
    payload["HostConfig"] = {
        "NetworkMode": "none", "Binds": [str(restored) + ":/app/config:rw"],
        "PortBindings": {}, "RestartPolicy": {"Name": "no"}, "Memory": 1024**3,
        "NanoCpus": 1000000000, "PidsLimit": 256, "Privileged": False,
        "LogConfig": {"Type": "json-file", "Config": {"max-size": "5m", "max-file": "1"}},
    }
    name = "tadazz-mcp-restore-proof-" + run_id
    container_id = docker_api("POST", "/containers/create?name=" + name, payload)["Id"]
    result.update(container=container_id, network="none", publishedPorts=False,
                  liveConfigMounted=False, retainedStopped=False, passed=False)
    try:
        candidate = inspect(container_id)
        require(candidate["Image"] == image["Id"] and env_map(candidate["Config"]["Env"]) == env_map(payload["Env"]), "CLONE_IMAGE_ENV_CHANGED")
        require(candidate["HostConfig"]["NetworkMode"] == "none" and not candidate["HostConfig"]["PortBindings"], "CLONE_NETWORK_NOT_ISOLATED")
        mounts = candidate["Mounts"]
        require(len(mounts) == 1 and mounts[0]["Source"] == str(restored) and mounts[0]["Destination"] == "/app/config" and mounts[0]["RW"] is True, "CLONE_MOUNTS_NOT_ISOLATED")
        package_policy = package_probe_policy(candidate)
        runtime_policy = package_runtime_policy(candidate) if runtime_options else None
        public_enabled = native_public_preview_enabled(env_map(candidate["Config"].get("Env")))
        result["packagePolicy"] = package_policy
        if managed_client_proxy_options(args):
            result["managedClientProxyPolicy"] = managed_client_proxy_policy(candidate)
        docker_api("POST", "/containers/" + container_id + "/start")
        # This program contains no credentials. Host/domain and public-key pins are
        # passed as JSON literals; neither private config nor customer data prints.
        program = r'''
const origin = "https://tadazz.com";
const expectedX = EXPECTED_PUBLIC_X;
const expectedScopes = EXPECTED_MCP_SCOPES, expectedChallenge = EXPECTED_MCP_CHALLENGE;
const nativeFiles = NATIVE_PREVIEW_FILES;
const publicEnabled = PUBLIC_PREVIEW_ENABLED, publicCatalogueIds = PUBLIC_CATALOGUE_IDS;
const packagePolicy = PACKAGE_PROBE_POLICY, routes = {};
const packageRuntimePolicy = PACKAGE_RUNTIME_POLICY, contactRecipient = CONTACT_RECIPIENT;
const crypto = require("node:crypto");
let failureCode = "RESTORED_CANDIDATE_PROBE_FAILED";
const fail = (code="RESTORED_CANDIDATE_PROBE_FAILED") => { failureCode=code; throw new Error("clone probe failed"); };
function req(path, status=200, limit=1048576) {
  // Undici may replace caller Host with the loopback transport host. The raw
  // request exercises the exact production Host boundary through local Nginx.
  return new Promise((resolve,reject)=>{
    const q=require("node:http").request({host:"127.0.0.1",port:3000,path,
      headers:{Host:"tadazz.com"},timeout:2500},r=>{
      const chunks=[];let size=0;
      r.on("data",b=>{size+=b.length;if(size>limit){q.destroy();reject(Error("probe limit"));}else chunks.push(b);});
      r.on("end",()=>{routes['GET '+path.split('?')[0]]={status:r.statusCode,expectedStatus:status,
          contentType:String(r.headers['content-type']??'').split(';')[0].trim().toLowerCase()};
        if(r.statusCode!==status){reject(Error("probe status"));return;}
        const body=Buffer.concat(chunks);resolve({body,json:async()=>JSON.parse(body),
          headers:{get:name=>r.headers[name.toLowerCase()]??null}});});
      r.on("error",reject);
    });
    q.on("timeout",()=>q.destroy(Error("probe timeout")));q.on("error",reject);q.end();
  });
}
(async()=>{
  const end=Date.now()+20000; let healthy=false;
  while(Date.now()<end){try{if((await (await req("/api/health")).json()).status==="ok"){healthy=true;break;}}catch{}
    await new Promise(r=>setTimeout(r,250));}
  if(!healthy)fail();
  const contract=LIVE_SERVICE_CONTRACT;
  const auth=await (await req("/api/auth/mode")).json();
  const billing=await (await req("/api/billing/config")).json();
  if(contract===null){
    if(auth.accountsEnabled!==true||billing.enabled!==false)fail();
  }else{
    const {isDeepStrictEqual}=require("node:util");
    if(!isDeepStrictEqual(auth,contract.auth)||!isDeepStrictEqual(billing,contract.billing))fail("RESTORED_SERVICE_CONTRACT");
  }
  if(contactRecipient!==null){
    if(process.env.TADAZZ_CONTACT_EMAIL_TO!==contactRecipient)fail();
    const contact=await req("/api/contact/config");
    if(!contact.headers.get("content-type")?.startsWith("application/json")||
       contact.headers.get("cache-control")!=="no-store"||
       JSON.stringify(await contact.json())!==JSON.stringify({available:true}))fail();
  }
  await req("/api/billing",401);await req("/api/accounts/me",401);
  if(packagePolicy.accountsEnabled!==true||process.env.TADAZZ_ACCOUNTS_ENABLED!=="true"||
     packagePolicy.installerEnabled!==(process.env.TADAZZ_PACKAGE_INSTALLER_ENABLED==="true")||
     packagePolicy.expectedStatus!==(packagePolicy.installerEnabled?401:404))fail();
  if(packageRuntimePolicy!==null&&(packageRuntimePolicy.enabled!==true||
     process.env.TADAZZ_PACKAGE_RUNTIME_ENABLED!=="true"||
     process.env.TADAZZ_PACKAGE_RUNTIME_ORIGIN!==packageRuntimePolicy.origin||
     process.env.TADAZZ_PACKAGE_PARENT_ORIGIN!==packageRuntimePolicy.parentOrigin))fail();
  const capabilityResponse=await req("/api/packages/capabilities",packagePolicy.expectedStatus);
  if(!capabilityResponse.headers.get("content-type")?.startsWith("application/json"))fail();
  const capabilities=await capabilityResponse.json();
  if(capabilities?.error!==(packagePolicy.installerEnabled?"errors:auth.unauthorized":"not-found")||Object.keys(capabilities).length!==1)fail();
  const packageCapabilities={...packagePolicy,...routes['GET /api/packages/capabilities']};
  const metadata=await(await req("/.well-known/oauth-protected-resource")).json();
  if(metadata.resource!==origin+"/mcp")fail();
  if(JSON.stringify(metadata.scopes_supported)!==JSON.stringify(expectedScopes))fail("RESOURCE_SCOPES_MISMATCH");
  const jwks=await(await req("/oauth/jwks.json")).json();
  if(jwks.keys?.length!==1||jwks.keys[0].x!==expectedX||"d" in jwks.keys[0])fail();
  const mcp=await req("/mcp",401);
  if(mcp.headers.get("www-authenticate")!==expectedChallenge)fail("MCP_CHALLENGE_MISMATCH");
  const consent=await req("/studio/oauth-consent?oauth_request=isolated-restore-proof");
  if(consent.headers.get("x-frame-options")!=="DENY"||consent.headers.get("cache-control")!=="no-store")fail();
  if(process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED!=="true"||(process.env.TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED!=="false")!==publicEnabled)fail();
  const catalogueResponse=await req("/api/extensions/catalogue",publicEnabled?200:404);
  if(!catalogueResponse.headers.get("content-type")?.startsWith("application/json"))fail();
  const catalogue=await catalogueResponse.json();
  if(publicEnabled){
    if(!catalogue||Object.keys(catalogue).length!==1||!Array.isArray(catalogue.games)||JSON.stringify(catalogue.games.map(g=>g?.id))!==JSON.stringify(publicCatalogueIds))fail();
  }else if(JSON.stringify(catalogue)!==JSON.stringify({error:"Public games unavailable"}))fail();
  const unavailable=async path=>{
    const r=await req(path,404);
    if(!r.headers.get("content-type")?.startsWith("application/json")||JSON.stringify(await r.json())!==JSON.stringify({error:"Preview unavailable"}))fail();
  };
  await unavailable("/api/extensions/preview/public/unknown-release-example");
  for(const f of nativeFiles){
    const r=await req("/tadazz-application-runtime/"+f.name,200,f.bytes);
    if(r.body.length!==f.bytes||crypto.createHash("sha256").update(r.body).digest("hex")!==f.sha256)fail();
    await req("/api/extensions/preview/runtime/"+f.sha256+"/"+f.name,401);
    const publicPath="/api/extensions/preview/public-runtime/"+f.sha256+"/"+f.name;
    if(publicEnabled){
      const p=await req(publicPath,200,f.bytes);
      if(p.body.length!==f.bytes||crypto.createHash("sha256").update(p.body).digest("hex")!==f.sha256||
         p.headers.get("cache-control")!=="no-store"||p.headers.get("x-content-type-options")!=="nosniff"||
         !p.headers.get("content-type")?.startsWith(f.name.endsWith(".css")?"text/css":"text/javascript"))fail();
    }else await unavailable(publicPath);
    const wrongDigest=(f.sha256[0]==="0"?"1":"0")+f.sha256.slice(1);
    for(const suffix of [wrongDigest+"/"+f.name,f.sha256+"/unreviewed-runtime.mjs"])
      await unavailable("/api/extensions/preview/public-runtime/"+suffix);
  }
  const nativeApplicationPreview={files:nativeFiles,inlinePreviewEnabled:true,packagedHttpBytes:true,privateRuntimeUnauthorized:true,publicRuntimeEnabled:publicEnabled,publicRuntimeBytesVerified:publicEnabled,publicRuntimeInvalidDigestDenied:true,publicRuntimeInvalidNameDenied:true,publicCatalogueIds:publicEnabled?publicCatalogueIds:[],publicCatalogueUnknownIdDenied:true,authenticatedStudioRender:false};
  process.stdout.write(JSON.stringify({ok:true,nativeApplicationPreview,packageCapabilities,routes,
    ...(packageRuntimePolicy===null?{}:{packageRuntimePolicy}),
    ...(contactRecipient===null?{}:{contactMail:{recipient:contactRecipient,available:true}})}));
})().catch(()=>{process.stdout.write(JSON.stringify({ok:false,routes,failureCode}));process.exitCode=1;});
'''.replace("EXPECTED_PUBLIC_X", json.dumps(args.expected_jwk_x)).replace("NATIVE_PREVIEW_FILES", json.dumps(native_files)).replace("PUBLIC_PREVIEW_ENABLED", json.dumps(public_enabled)).replace("PUBLIC_CATALOGUE_IDS", json.dumps(PUBLIC_CATALOGUE_IDS)).replace("LIVE_SERVICE_CONTRACT", json.dumps(live_service_contract(original))).replace("PACKAGE_PROBE_POLICY", json.dumps(package_policy)).replace("PACKAGE_RUNTIME_POLICY", json.dumps(runtime_policy)).replace("CONTACT_RECIPIENT", json.dumps(contact_email_to(args))).replace("EXPECTED_MCP_SCOPES", json.dumps(MCP_SCOPES)).replace("EXPECTED_MCP_CHALLENGE", json.dumps(MCP_CHALLENGE))
        execution = docker_api("POST", "/containers/" + container_id + "/exec", {
            "AttachStdout": True, "AttachStderr": True, "Tty": False, "Cmd": ["node", "-e", program],
        })
        output = docker_bytes("POST", "/exec/" + execution["Id"] + "/start", {"Detach": False, "Tty": False}, limit=65536)
        status = docker_api("GET", "/exec/" + execution["Id"] + "/json")
        result["probeExitCode"] = status["ExitCode"]
        try:
            proof = json.loads(decode_logs(output))
        except (ValueError, UnicodeError):
            raise GateError("RESTORED_CANDIDATE_PROBE_OUTPUT_INVALID") from None
        require(isinstance(proof, dict), "RESTORED_CANDIDATE_PROBE_OUTPUT_INVALID")
        result["routes"] = safe_probe_routes(proof.get("routes", {}))
        if "failureCode" in proof:
            require(proof["failureCode"] in ("RESTORED_CANDIDATE_PROBE_FAILED",
                                             "RESOURCE_SCOPES_MISMATCH", "MCP_CHALLENGE_MISMATCH"),
                    "RESTORED_CANDIDATE_PROBE_FAILURE_CODE_INVALID")
            result["probeFailureCode"] = proof["failureCode"]
        require(not status["Running"] and status["ExitCode"] == 0, "RESTORED_CANDIDATE_BOOT_FAILED")
        expected_keys = {"ok", "nativeApplicationPreview", "packageCapabilities", "routes"}
        recipient = contact_email_to(args)
        if recipient is not None:
            expected_keys.add("contactMail")
            require(proof.get("contactMail") == contact_mail_proof(recipient),
                    "CONTACT_MAIL_RESTORE_PROOF_MISMATCH")
            result["contactMail"] = contact_mail_proof(recipient)
        if runtime_options:
            expected_keys.add("packageRuntimePolicy")
            require(proof.get("packageRuntimePolicy") == runtime_policy,
                    "PACKAGE_RUNTIME_RESTORE_POLICY_MISMATCH")
            result["packageRuntimePolicy"] = runtime_policy
        require(set(proof) == expected_keys and
                proof["ok"] is True and proof["nativeApplicationPreview"] == native_preview_proof(native_files, public_enabled) and
                proof["packageCapabilities"] == package_probe_proof(package_policy),
                "RESTORED_CANDIDATE_PROBES_FAILED")
        result["nativeApplicationPreview"] = native_preview_proof(native_files, public_enabled)
        result["packageCapabilities"] = package_probe_proof(package_policy)
        result["passed"] = True
    finally:
        if inspect(container_id)["State"]["Running"]:
            docker_api("POST", "/containers/" + container_id + "/stop?t=35")
        result["retainedStopped"] = not inspect(container_id)["State"]["Running"]
    return result


def validate_qualification(args, original, image):
    require(args.qualification_receipt and args.qualification_sha256, "RESTORE_BOOT_QUALIFICATION_REQUIRED")
    file = plain_path(args.qualification_receipt, directory=False, root_owned=True)
    require(stat.S_IMODE(file.stat().st_mode) == 0o600 and HEX_RE.fullmatch(args.qualification_sha256) and sha256(file) == args.qualification_sha256, "QUALIFICATION_RECEIPT_PIN")
    receipt = read_json(file)
    runtime_options = package_runtime_options(args)
    runtime_origin = runtime_options["origin"] if runtime_options else None
    desired = desired_package_container(original, runtime_origin, managed_client_proxy_options(args), contact_email_to(args))
    require(receipt.get("success") is True and receipt.get("candidateCloneBoot", {}).get("passed") is True, "CANDIDATE_RESTORE_QUALIFICATION_NOT_PASSED")
    require(receipt.get("candidateCloneBoot", {}).get("nativeApplicationPreview") ==
            native_preview_proof(native_preview_files(Path(args.release_dir)),
                                 native_public_preview_enabled(env_map(desired["Config"]["Env"]))),
            "NATIVE_PREVIEW_RESTORE_QUALIFICATION_MISSING")
    require(receipt.get("candidateCloneBoot", {}).get("packageCapabilities") ==
            package_probe_proof(package_probe_policy(desired)), "PACKAGE_POLICY_RESTORE_QUALIFICATION_MISSING")
    if runtime_options:
        require(receipt.get("packageRuntime") == package_runtime_expected_proof(args) and
                receipt.get("candidateCloneBoot", {}).get("packageRuntimePolicy") == package_runtime_policy(desired),
                "PACKAGE_RUNTIME_RESTORE_QUALIFICATION_MISSING")
    else:
        require("packageRuntime" not in receipt and "packageRuntimePolicy" not in receipt.get("candidateCloneBoot", {}),
                "PACKAGE_RUNTIME_RESTORE_QUALIFICATION_UNEXPECTED")
    require(receipt.get("revision") == args.revision and receipt.get("image") == image["Id"] and receipt.get("sourceImage") == original["Image"] and receipt.get("sourceContainer") == original["Id"] and receipt.get("configSha256") == args.expected_config_sha256, "RESTORE_QUALIFICATION_IDENTITY")
    recipient = contact_email_to(args)
    require(receipt.get("contactEmailTo") == recipient, "CONTACT_EMAIL_QUALIFICATION_MISMATCH")
    if recipient is not None:
        require(receipt.get("candidateCloneBoot", {}).get("contactMail") == contact_mail_proof(recipient),
                "CONTACT_MAIL_RESTORE_QUALIFICATION_MISSING")
    else:
        require("contactMail" not in receipt.get("candidateCloneBoot", {}),
                "CONTACT_MAIL_RESTORE_QUALIFICATION_UNEXPECTED")
    proxy_options = managed_client_proxy_options(args)
    require(receipt.get("managedClientProxy") == proxy_options, "MANAGED_CLIENT_PROXY_QUALIFICATION_MISMATCH")
    if proxy_options:
        require(receipt.get("candidateCloneBoot", {}).get("managedClientProxyPolicy") ==
                managed_client_proxy_policy(desired), "MANAGED_CLIENT_PROXY_CLONE_POLICY_MISMATCH")
    when = dt.datetime.fromisoformat(receipt["finishedAt"])
    age = (dt.datetime.now(dt.timezone.utc) - when).total_seconds()
    require(0 <= age <= 24 * 3600, "RESTORE_QUALIFICATION_EXPIRED")
    return {"sha256": args.qualification_sha256, "candidateCloneBootPassed": True, "ageSeconds": round(age)}


def qualify_backup(args, stage, original, image, others):
    require_continuous_release_on_production("qualify-backup")
    lock_fd = acquire_deploy_lock(getattr(args, "release_lock_fd", None))
    run_id = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex[:8]
    work = stage / ("backup-qualification-" + run_id)
    work.mkdir(mode=0o700)
    report = {"kind": "backup-qualification", "revision": args.revision, "image": image["Id"],
              "sourceContainer": original["Id"], "sourceImage": original["Image"], "success": False,
              "configSha256": args.expected_config_sha256, "candidateCloneBoot": {"passed": False},
              "productionDataRestored": False, "deploymentPerformed": False, "phase": "pre-stop",
              "managedClientProxy": managed_client_proxy_options(args),
              **({"contactEmailTo": contact_email_to(args)} if contact_email_to(args) is not None else {})}
    stop_requested = False
    handlers = {}
    for sig in (signal.SIGTERM, signal.SIGINT):
        handlers[sig] = signal.signal(sig, lambda signum, frame: (_ for _ in ()).throw(GateError("OPERATOR_INTERRUPTED")))
    try:
        if package_runtime_options(args):
            report["packageRuntime"] = package_runtime_probes(args)
        fresh, _, fresh_others = baseline(args)
        require(fresh["Config"] == original["Config"] and fresh["HostConfig"] == original["HostConfig"] and fresh_others == others, "PREFLIGHT_CHANGED_BEFORE_STOP")
        report["roomGate"] = game_count_evidence(fresh, require_draining=True)
        report["phase"] = "archive"
        stop_requested = True
        stopped_at = time.monotonic()
        docker_api("POST", "/containers/" + original["Id"] + "/stop?t=35")
        require(not inspect(original["Id"])["State"]["Running"], "PRODUCTION_STOP_FAILED")
        expected, report["backup"] = archive_private_backup(CONFIG_ROOT, work)
        docker_api("POST", "/containers/" + original["Id"] + "/start")
        wait_health()
        report["oldApplicationResumed"] = True
        report["stopToHealthySeconds"] = round(time.monotonic() - stopped_at, 3)
        report["oldApplicationBaseProbes"] = base_probes(PUBLIC_ORIGIN, package_probe_policy(inspect(original["Id"])), original)
        report["phase"] = "offline-restore-check"
        qualify_private_archive(work, expected, report["backup"])
        if args.qualify_candidate:
            report["phase"] = "isolated-candidate-clone-boot"
            clone_boot(args, original, image, work, run_id, report["candidateCloneBoot"])
        other_containers_unchanged(others, original["Id"], args)
        report.update(success=True, phase="qualified", oldContainerRetained=True,
                      releaseEligible=report["candidateCloneBoot"].get("passed") is True)
    except BaseException as error:
        report["failureCode"] = str(error) if isinstance(error, GateError) else type(error).__name__
        record_probe_failure(report, error)
        if stop_requested:
            for sig in handlers:
                signal.signal(sig, signal.SIG_IGN)
            try:
                rollback_container(original, None, "unused", report)
            except BaseException as restart_error:
                report["oldApplicationResumed"] = False
                report["restartFailureCode"] = str(restart_error) if isinstance(restart_error, GateError) else type(restart_error).__name__
                record_probe_failure(report, restart_error, "restartProbeFailure")
    finally:
        report["finishedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
        report["receiptPath"] = str(work / "backup-qualification-result.json")
        try:
            write_private_json(work / "backup-qualification-result.json", report)
        finally:
            print(json.dumps(report, sort_keys=True))
            for sig, handler in handlers.items():
                signal.signal(sig, handler)
            os.close(lock_fd)
    return 0 if report["success"] else 1


def validate_stage_identity(args, manifest):
    # Build and live rollback identities are explicit independent pins. A source
    # or image change requires fresh matching stage/proxy/restore qualification.
    expected_base = getattr(args, "expected_build_base_image", None)
    require(isinstance(expected_base, str) and IMAGE_RE.fullmatch(expected_base), "BUILD_BASE_PIN_REQUIRED")
    require(manifest.get("sourceSha") == args.revision and
            manifest.get("baseImage") == expected_base, "STAGE_SOURCE_BASE_MISMATCH")
    require(manifest.get("format") == "tadazz-mcp-stage" and manifest.get("version") == 2 and
            manifest.get("imageId") == args.image_sha256, "STAGE_CANDIDATE_IMAGE_MISMATCH")


def original_theme_checks():
    checks = {
        "eight-native-installs-and-isolated-two-to-five-choice-fixtures": {
            "originals": 8, "rounds": 32, "anonymousInstallDenied": True, "crossAccountReadDenied": True},
        "native-editor-eight-theme-round-trip-save-reload-and-history": {
            "switches": 8, "preservedQuestionCount": 6},
        "public-back-clears-current-and-future-votes": {
            "retainedScore": 1000, "clearedQuestions": [2, 3], "replay": True},
        "nine-locales-and-eight-reduced-motion-hebrew-mobile-votes": {
            "locales": 9, "mobileRounds": 8, "storybookFinalRecapEntries": 6},
        "native-pause-replay-previous-and-confirmed-skip": {
            "retainedPausedTimer": True, "replayDiscardsOldVotes": True},
        "original-browser-console-and-resource-integrity": {},
        "immutable-public-masters-after-editor-and-live-games": {},
    }
    for theme in ORIGINAL_THEME_IDS:
        checks["normal-motion-complete-public-show-" + theme] = {
            "rounds": 6, "checkpoints": 3, "interludes": 2, "replay": True}
        checks["reduced-motion-native-two-to-five-choices-votes-images-and-audio-" + theme] = {
            "questions": 4, "realPlayers": 2, "tie": True, "zeroVotes": True,
            "answerImages": 14, "questionImages": 1, "votingLayoutChecks": 4, "resultsLayoutChecks": 4}
    return {name: {"name": name, "passed": True, **detail} for name, detail in checks.items()}


HISTORICAL_INPUTS = {'revision': 'f151c26a646ee811f15380b39f9d27ed0b0fb454',
 'files': {'extensions/src/core/show-library/public-demo-catalogue.ts': 'deb5ddc1f24832c2219bea8ee1eca28f567c42686b7428b87b6fcd804971e258',
           'extensions/src/site/web/marketing/Catalogue.tsx': 'd4612465f8f4cbb00553a2f245c0b4e3e2e1479eefb1047fb68382216f80c7d0',
           'extensions/src/site/web/marketing/ReadyMadeGames.tsx': 'b0ad60a3cc93188281eb21661e89b4b6a2e59500f4b9000987e70e89c6ca3766',
           'packages/web/src/features/quizz/components/studio/installed-theme-catalog.tsx': '791a66a44c85a976c23b34632f09b532fcd5c435d69326b983f34625dd889a3d'},
 'deployable': False,
 'count': 18,
 'questions': 125}


def validate_originals_evidence(manifest, receipt_bytes):
    pins = manifest.get("receiptSha256")
    require(isinstance(pins, dict) and isinstance(pins.get("originals"), str) and
            HEX_RE.fullmatch(pins["originals"]) and
            hashlib.sha256(receipt_bytes).hexdigest() == pins["originals"], "STAGE_ORIGINALS_RECEIPT_PIN_MISMATCH")
    receipt = json.loads(receipt_bytes)
    revision, source_run = manifest.get("sourceSha"), manifest.get("sourceRun")
    require(isinstance(revision, str) and SHA_RE.fullmatch(revision) and isinstance(source_run, str) and
            re.fullmatch(r"tadazz-codex-" + revision[:12] + r"-[a-f0-9]{8}", source_run),
            "STAGE_ORIGINALS_IDENTITY_MISMATCH")
    require(isinstance(receipt, dict) and receipt.get("format") == "tadazz-original-themes-acceptance" and
            type(receipt.get("version")) is int and receipt["version"] == 1 and
            receipt.get("sha") == revision and receipt.get("sourceRun") == source_run and
            isinstance(receipt.get("run"), str) and
            re.fullmatch(r"tadazz-originals-" + revision[:12] + r"-[a-f0-9]{8}", receipt["run"]),
            "STAGE_ORIGINALS_IDENTITY_MISMATCH")
    require(type(receipt.get("exit")) is int and receipt["exit"] == 0 and receipt.get("passed") is True and
            receipt.get("oomKilled") is False and receipt.get("network") == "none" and
            all(receipt.get(field) is False for field in ("customerMountUsed", "productionChanged", "manualListeningPerformed")) and
            all(receipt.get(field) is True for field in (
                "allSourceHashesVerified", "candidateSourceHashesVerifiedBeforeAfter", "sdkCacheHashesVerifiedBeforeAfter",
                "applicationSourcesEqualCandidate", "runtimeQaSourceEqualsCandidate", "sourceReadOnly",
                "readOnlyMountsVerified", "builtArtifactHashesVerifiedBeforeAfter")), "STAGE_ORIGINALS_NOT_QUALIFIED")
    qa_pins = receipt.get("qaSourceSha256")
    require(isinstance(qa_pins, dict) and set(qa_pins) == ORIGINAL_QA_FILES and
            all(isinstance(pin, str) and HEX_RE.fullmatch(pin) for pin in qa_pins.values()) and
            isinstance(receipt.get("sourceManifestSha256"), str) and HEX_RE.fullmatch(receipt["sourceManifestSha256"]),
            "STAGE_ORIGINALS_SOURCE_PIN_MISMATCH")
    inner = receipt.get("browserReceipt")
    require(isinstance(inner, dict) and inner.get("passed") is True and inner.get("platform") == "linux" and
            inner.get("sourceSha") == revision and inner.get("isolatedNativeHost") is True and
            all(inner.get(field) is False for field in ("customerMountUsed", "realEmailSent", "manualListeningPerformed")) and
            not inner.get("error"), "STAGE_ORIGINALS_BROWSER_NOT_QUALIFIED")
    expected = original_theme_checks()
    results = inner.get("results")
    require(isinstance(results, list) and len(results) == len(expected) and
            all(isinstance(item, dict) and isinstance(item.get("name"), str) for item in results),
            "STAGE_ORIGINALS_SCENARIOS_INCOMPLETE")
    actual = {item["name"]: item for item in results}
    require(len(actual) == len(results) and canonical(actual) == canonical(expected), "STAGE_ORIGINALS_SCENARIOS_INCOMPLETE")
    artifacts = receipt.get("builtArtifactsBefore")
    require(isinstance(artifacts, dict) and set(artifacts) == {"web", "widget", "application", "backend"} and
            all(isinstance(files, dict) and files for files in artifacts.values()) and
            artifacts == receipt.get("builtArtifactsAfter"), "STAGE_ORIGINALS_BUILT_ARTIFACT_MISMATCH")
    web = {name.removeprefix("web/"): {"sha256": pin, "bytes": manifest.get("artifactBytes", {}).get(name)}
           for name, pin in manifest.get("artifacts", {}).items() if name.startswith("web/")}
    require(web and artifacts["web"] == web, "STAGE_ORIGINALS_BUILT_ARTIFACT_MISMATCH")
    require(receipt.get("historicalInputs") == {**HISTORICAL_INPUTS, "candidate": revision} and
            receipt.get("historicalWebReadOnly") is True and
            isinstance(receipt.get("historicalWebSha256"), str) and HEX_RE.fullmatch(receipt["historicalWebSha256"]) and
            receipt["historicalWebSha256"] != canonical_digest(web), "STAGE_ORIGINALS_FIXTURE_MISMATCH")
    for group, name, pin, size in (
            ("backend", "index.cjs", manifest.get("backendSha256"), manifest.get("artifactBytes", {}).get("socket/index.cjs")),
            ("widget", "full-show.html", manifest.get("widgetHtmlSha256"), manifest.get("artifactBytes", {}).get("mcp/full-show.html")),
            ("widget", "full-show-artifact.json", manifest.get("widgetManifestSha256"), manifest.get("artifactBytes", {}).get("mcp/full-show-artifact.json"))):
        require(artifacts[group].get(name) == {"sha256": pin, "bytes": size} and
                isinstance(pin, str) and HEX_RE.fullmatch(pin) and type(size) is int and size > 0,
                "STAGE_ORIGINALS_BUILT_ARTIFACT_MISMATCH")
    native = manifest.get("nativeApplicationPreview", {})
    require(isinstance(native, dict), "STAGE_ORIGINALS_BUILT_ARTIFACT_MISMATCH")
    native_files = native.get("files")
    require(isinstance(native_files, list) and len(native_files) == 2 and
            all(isinstance(item, dict) for item in native_files) and
            {item.get("name") for item in native_files} == {"renderer.mjs", "renderer.css"},
            "STAGE_ORIGINALS_BUILT_ARTIFACT_MISMATCH")
    for item in native_files:
        require(artifacts["application"].get(item["name"]) == {"sha256": item["sha256"], "bytes": item["bytes"]},
                "STAGE_ORIGINALS_BUILT_ARTIFACT_MISMATCH")
    for name, pin in (("artifact.json", native.get("artifactSha256")), ("registry.json", native.get("registrySha256"))):
        require(isinstance(pin, str) and HEX_RE.fullmatch(pin) and
                artifacts["application"].get(name, {}).get("sha256") == pin, "STAGE_ORIGINALS_BUILT_ARTIFACT_MISMATCH")
    expected_proof = {"format": "tadazz-original-themes-release-proof", "version": 1, "passed": True,
                      "sourceSha": revision, "sourceRun": source_run, "run": receipt["run"],
                      "familyIds": list(ORIGINAL_THEME_IDS), "requiredChecks": sorted(expected),
                      "sourceManifestSha256": receipt["sourceManifestSha256"], "qaSourceSha256": qa_pins,
                      "historicalWebSha256": receipt["historicalWebSha256"], "builtArtifactsSha256": canonical_digest(artifacts)}
    require(canonical(manifest.get("originalThemes")) == canonical(expected_proof), "STAGE_ORIGINALS_PROOF_MISMATCH")


def validate_stage(args):
    stage = plain_path(args.release_dir, root_owned=True)
    require(re.fullmatch(r"/home/ubuntu/tadazz-mcp-(?:candidate|release)-[a-zA-Z0-9-]+", str(stage)), "RELEASE_PATH_REJECTED")
    file = stage / "stage-manifest.json"
    plain_path(file, directory=False)
    require(sha256(file) == args.stage_manifest_sha256, "STAGE_MANIFEST_PIN_MISMATCH")
    manifest = read_json(file)
    validate_stage_identity(args, manifest)
    artifacts = manifest.get("artifacts")
    require(isinstance(artifacts, dict) and 1 <= len(artifacts) <= 10000, "STAGE_ARTIFACTS_INVALID")
    for name, expected in artifacts.items():
        relative = PurePosixPath(name)
        require(not relative.is_absolute() and ".." not in relative.parts and str(relative) == name and HEX_RE.fullmatch(expected), "STAGE_ARTIFACT_PATH")
        path = plain_path(stage.joinpath(*relative.parts), directory=False)
        require(sha256(path) == expected, "STAGE_ARTIFACT_HASH_MISMATCH")
    require(artifacts.get("socket/index.cjs") == manifest.get("backendSha256") and "web/index.html" in artifacts, "STAGE_CORE_ARTIFACT_MISSING")
    smoke_file = plain_path(stage / "synthetic-smoke-result.json", directory=False)
    require(sha256(smoke_file) == manifest.get("syntheticSmokeSha256"), "STAGE_SMOKE_PIN_MISMATCH")
    smoke = read_json(smoke_file)
    require(smoke.get("image") == args.image_sha256, "STAGE_SMOKE_IMAGE_MISMATCH")
    require(smoke.get("ok") is True and smoke.get("sourceSha") == args.revision and smoke.get("productionTouched") is False and smoke.get("customerMountUsed") is False and smoke.get("network") == "none", "SYNTHETIC_SMOKE_NOT_QUALIFIED")
    require(smoke.get("nativeApplicationPreview") == native_preview_proof(native_preview_files(stage), True),
            "STAGE_NATIVE_PREVIEW_NOT_QUALIFIED")
    originals = plain_path(stage / "evidence/originals-receipt.json", directory=False, root_owned=True)
    require(stat.S_IMODE(originals.stat().st_mode) == 0o600 and originals.stat().st_size <= 32 * 1024**2,
            "STAGE_ORIGINALS_RECEIPT_MODE_SIZE")
    validate_originals_evidence(manifest, originals.read_bytes())
    return stage


def baseline(args):
    runtime_options = package_runtime_options(args)
    proxy_options = validate_managed_client_proxy(args)
    original = inspect("tadazz")
    if managed_client_proxy_policy(original)["trust"] == "loopback":
        require(proxy_options is not None, "MANAGED_CLIENT_PROXY_REVALIDATION_REQUIRED")
    require(original["Id"] == args.expected_container and original["Image"] == args.expected_image, "PRODUCTION_IDENTITY_CHANGED")
    require(original["State"]["Running"] and not original["State"].get("Paused") and not original["State"].get("Restarting"), "PRODUCTION_NOT_STABLE_RUNNING")
    require(original["Config"].get("User") in (None, "", "0", "root"), "PRODUCTION_UID_NOT_ROOT")
    mounts = original["Mounts"]
    require(len(mounts) == 1 and mounts[0]["Type"] == "bind" and mounts[0]["Source"] == str(CONFIG_ROOT) and mounts[0]["Destination"] == "/app/config" and mounts[0]["RW"] is True, "PRODUCTION_MOUNTS_CHANGED")
    host = original["HostConfig"]
    require(host["NetworkMode"] == "bridge" and host["PortBindings"] == {"3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3000"}]} and not host.get("Privileged") and not host.get("AutoRemove"), "PRODUCTION_NETWORK_OR_HOST_CONFIG")
    image = docker_api("GET", "/images/" + urllib.parse.quote(args.image, safe="") + "/json")
    require(image["Id"] == args.image_sha256 and (image["Config"].get("Labels") or {}).get("org.opencontainers.image.revision") == args.revision, "CANDIDATE_IMAGE_PIN_MISMATCH")
    for key in ("Cmd", "Entrypoint", "WorkingDir"):
        require(image["Config"].get(key) == original["Config"].get(key), "CANDIDATE_LAUNCH_CONTRACT_CHANGED")
    require(image["Config"].get("User") in (None, "", "0", "root"), "CANDIDATE_UID_NOT_ROOT")
    running = docker_api("GET", "/containers/json?all=0")
    require(len(running) == args.expected_running_count, "RUNNING_CONTAINER_COUNT_CHANGED")
    others = {}
    for entry in running:
        if entry["Id"] == original["Id"]:
            continue
        other = inspect(entry["Id"])
        if runtime_options and other["Id"] == runtime_options["container"]:
            validate_package_runtime_container(args, other)
        else:
            for mount in other.get("Mounts", []):
                if mount.get("Type") == "bind":
                    source = Path(mount["Source"]).resolve()
                    require(source != CONFIG_ROOT and source not in CONFIG_ROOT.parents and CONFIG_ROOT not in source.parents, "OTHER_CONTAINER_CUSTOMER_MOUNT")
        others[other["Id"]] = (other["Image"], other["State"]["StartedAt"])
    gateway = inspect("tadazz-phone-gateway")
    require(gateway["Id"] == args.expected_gateway and gateway["Id"] in others and gateway["State"]["Running"], "GATEWAY_IDENTITY_CHANGED")
    if runtime_options:
        require(runtime_options["container"] in others, "PACKAGE_RUNTIME_NOT_RUNNING")
    return original, image, others


def other_containers_unchanged(others, current_id, args=None):
    running = docker_api("GET", "/containers/json?all=0")
    require({entry["Id"] for entry in running} == set(others) | {current_id}, "OTHER_RUNNING_CONTAINERS_CHANGED")
    for container_id, expected in others.items():
        current = inspect(container_id)
        require(current["State"]["Running"] and (current["Image"], current["State"]["StartedAt"]) == expected, "OTHER_CONTAINER_RESTARTED")
        runtime_options = package_runtime_options(args) if args is not None else None
        if runtime_options and container_id == runtime_options["container"]:
            validate_package_runtime_container(args, current)


def canonical_host_config(host):
    """Docker create materializes an explicitly null OomKillDisable as false."""
    # Moby applies this default without disabling OOM killing:
    # https://github.com/moby/moby/blob/master/daemon/daemon_unix.go
    require(isinstance(host, dict), "HOST_CONFIG_INVALID")
    result = copy.deepcopy(host)
    if "OomKillDisable" in result:
        value = result["OomKillDisable"]
        require(value is None or type(value) is bool, "HOST_CONFIG_OOM_KILL_DISABLE_INVALID")
        if value is None:
            result["OomKillDisable"] = False
    return result


def verify_replacement(original, replacement, payload):
    require(replacement["Image"] == payload["Image"], "REPLACEMENT_IMAGE_CHANGED")
    require(env_map(replacement["Config"].get("Env")) == env_map(payload["Env"]), "REPLACEMENT_ENV_CHANGED")
    require(replacement["Mounts"] == original["Mounts"], "REPLACEMENT_MOUNTS_CHANGED")
    require(canonical_host_config(replacement["HostConfig"]) == canonical_host_config(original["HostConfig"]),
            "REPLACEMENT_HOST_CONFIG_CHANGED")


def rollback_container(original, replacement_id, failed_name, report):
    # Rollback is container-only. The current config volume is always preserved.
    if replacement_id:
        replacement = inspect(replacement_id)
        if replacement["State"]["Running"]:
            docker_api("POST", "/containers/" + replacement_id + "/stop?t=20")
        if replacement["Name"] == "/tadazz":
            docker_api("POST", "/containers/" + replacement_id + "/rename?name=" + failed_name)
    old = inspect(original["Id"])
    require(old["Image"] == original["Image"], "ROLLBACK_IMAGE_CHANGED")
    if old["Name"] != "/tadazz":
        docker_api("POST", "/containers/" + original["Id"] + "/rename?name=tadazz")
    if not old["State"]["Running"]:
        docker_api("POST", "/containers/" + original["Id"] + "/start")
    wait_health()
    resumed = inspect("tadazz")
    require(resumed["Id"] == original["Id"], "ROLLBACK_IDENTITY_MISMATCH")
    report["rollbackBaseProbes"] = base_probes(PUBLIC_ORIGIN, package_probe_policy(resumed), resumed)
    report.update(rolledBack=True, rollbackDataRestored=False, currentCustomerWritesPreserved=True)


def deploy(args, stage, config, original, image, others):
    require_continuous_release_on_production("deploy")
    lock_fd = acquire_deploy_lock(getattr(args, "release_lock_fd", None))
    qualification = validate_qualification(args, original, image)
    run_id = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex[:8]
    work = stage / ("deployment-" + run_id)
    work.mkdir(mode=0o700)
    backup_name = "tadazz-pre-mcp-" + args.revision[:12] + "-" + run_id
    failed_name = "tadazz-failed-mcp-" + args.revision[:12] + "-" + run_id
    runtime_options = package_runtime_options(args)
    runtime_origin = runtime_options["origin"] if runtime_options else None
    payload = replacement_payload(original, image, args.revision, run_id, runtime_origin, managed_client_proxy_options(args), contact_email_to(args))
    report = {"version": 1, "revision": args.revision, "image": image["Id"], "previousImage": original["Image"],
              "previousContainer": original["Id"], "rollbackContainer": backup_name, "success": False,
              "customerContentPrinted": False, "dataRestorePerformed": False, "phase": "pre-stop",
              "priorRestoreBootQualification": qualification,
              "managedClientProxy": managed_client_proxy_options(args),
              **({"contactEmailTo": contact_email_to(args)} if contact_email_to(args) is not None else {})}
    replacement_id, stop_requested = None, False
    handlers = {}
    for sig in (signal.SIGTERM, signal.SIGINT):
        handlers[sig] = signal.signal(sig, lambda signum, frame: (_ for _ in ()).throw(GateError("OPERATOR_INTERRUPTED")))
    try:
        if runtime_options:
            report["packageRuntime"] = package_runtime_probes(args)
        # Re-read mutable identity/config and all running-container invariants under lock.
        fresh, fresh_image, fresh_others = baseline(args)
        require(fresh["Config"] == original["Config"] and fresh["HostConfig"] == original["HostConfig"] and fresh_others == others and fresh_image["Id"] == image["Id"], "PREFLIGHT_CHANGED_BEFORE_STOP")
        validate_config(args)
        report["roomGate"] = game_count_evidence(fresh, require_draining=True)
        report["phase"] = "stop-and-backup"
        stop_requested = True
        docker_api("POST", "/containers/" + original["Id"] + "/stop?t=35")
        require(not inspect(original["Id"])["State"]["Running"], "PRODUCTION_STOP_FAILED")
        expected, report["backup"] = archive_private_backup(CONFIG_ROOT, work)
        validate_config(args)
        report["phase"] = "create-replacement"
        docker_api("POST", "/containers/" + original["Id"] + "/rename?name=" + backup_name)
        try:
            created = docker_api("POST", "/containers/create?name=tadazz", payload)
            replacement_id = created["Id"]
        except Exception:
            # A lost Docker response may hide a successful create. Identify only
            # this run's label, never stop/rename an unrelated same-name container.
            try:
                possible = inspect("tadazz")
                if (possible["Config"].get("Labels") or {}).get("com.tadazz.mcp.deployment") == run_id:
                    replacement_id = possible["Id"]
            except Exception:
                pass
            raise
        report["replacementContainer"] = replacement_id
        verify_replacement(original, inspect(replacement_id), payload)
        report["phase"] = "startup-and-smoke"
        docker_api("POST", "/containers/" + replacement_id + "/start")
        wait_health()
        verify_replacement(original, inspect(replacement_id), payload)
        candidate = inspect(replacement_id)
        if runtime_options:
            require(package_runtime_policy(candidate) == package_runtime_policy(desired_package_container(original, runtime_origin, managed_client_proxy_options(args), contact_email_to(args))),
                    "PACKAGE_RUNTIME_REPLACEMENT_POLICY_MISMATCH")
            report["packageRuntimeAfterStartup"] = package_runtime_probes(args)
        validate_managed_client_proxy(args)
        package_policy = package_probe_policy(candidate)
        public_enabled = native_public_preview_enabled(env_map(candidate["Config"].get("Env")))
        for origin, label in ((LOCAL_ORIGIN, "loopback"), (PUBLIC_ORIGIN, "publicHttps")):
            report[label] = {"baseProbes": base_probes(origin, package_policy, candidate)}
            report[label].update(mcp_probes(origin, stage, config, args.expected_jwk_x, public_enabled))
            if contact_email_to(args) is not None:
                report[label]["contactMail"] = contact_mail_probe(origin)
        report["phase"] = "fresh-private-restore-check-after-startup"
        qualify_private_archive(work, expected, report["backup"])
        validate_config(args)
        other_containers_unchanged(others, replacement_id, args)
        report.update(success=True, phase="verified", environmentPreservedExcept=sorted(deployment_env_overrides(runtime_origin, managed_client_proxy_options(args), contact_email_to(args))),
                      hostConfigurationUnchanged=True,
                      hostConfigurationComparison="exact-except-present-null-OomKillDisable-equals-false",
                      mountsUnchanged=True, otherContainersUnchanged=True,
                      previousContainerRetainedStopped=not inspect(original["Id"])["State"]["Running"],
                      installedChatGptVerified=False, installedClaudeVerified=False)
    except BaseException as error:
        report["failureCode"] = str(error) if isinstance(error, GateError) else type(error).__name__
        record_probe_failure(report, error)
        if stop_requested:
            for sig in handlers:
                signal.signal(sig, signal.SIG_IGN)
            try:
                rollback_container(original, replacement_id, failed_name, report)
                other_containers_unchanged(others, original["Id"], args)
            except BaseException as rollback_error:
                report["rolledBack"] = False
                report["rollbackFailureCode"] = str(rollback_error) if isinstance(rollback_error, GateError) else type(rollback_error).__name__
                record_probe_failure(report, rollback_error, "rollbackProbeFailure")
        else:
            report["productionChanged"] = False
    finally:
        report["finishedAt"] = dt.datetime.now(dt.timezone.utc).isoformat()
        try:
            write_private_json(work / "deployment-result.json", report)
        finally:
            print(json.dumps(report, sort_keys=True))
            for sig, handler in handlers.items():
                signal.signal(sig, handler)
            os.close(lock_fd)
    return 0 if report["success"] else 1


def game_count_self_tests():
    """Only synthetic HTTP/Docker facts; no keys, network or live data are accessed."""
    checks = []
    key = "synthetic-room-operator-key-0123456789"
    original = {"Id": "a" * 64, "Image": "sha256:" + "b" * 64,
                "Config": {"Env": ["TADAZZ_ACTIVITY_OPERATOR_KEY=" + key]},
                "HostConfig": {"NetworkMode": "bridge"}, "Mounts": [],
                "State": {"StartedAt": "2026-11-12T03:38:48.157101207Z", "Running": True}}
    saved = {name: globals()[name] for name in ("HTTP", "inspect")}
    config = {}
    calls = []

    class Response:
        def __init__(self, value):
            self.status = config.get("status", 200)
            self.headers = config.get("headers", {"content-type": "application/json", "cache-control": "no-store"})
            self.raw = config.get("raw", json.dumps(value).encode())
        def __enter__(self):
            return self
        def __exit__(self, *unused):
            return False
        def geturl(self):
            return config.get("url", LOCAL_ORIGIN + "/api/internal/activity-release")
        def read1(self, limit):
            require(1 <= limit <= 4097, "SELFTEST_ROOM_BODY_BOUND_CHANGED")
            chunk, self.raw = self.raw[:limit], self.raw[limit:]
            return chunk

    class Client:
        def open(self, query, timeout):
            calls.append(query)
            require(query.full_url == LOCAL_ORIGIN + "/api/internal/activity-release" and
                    query.get_method() == "GET" and query.get_header("X-tadazz-release-key") == key and
                    query.get_header("Host") == "tadazz.com" and timeout == 5,
                    "SELFTEST_ROOM_REQUEST_CHANGED")
            if config.get("network_error"):
                raise OSError("synthetic failure containing " + key)
            now = dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=config.get("age", 0))
            value = {"draining": config.get("draining", True), "activeRooms": 0,
                     "checkedAt": now.isoformat().replace("+00:00", "Z"), "revision": "unknown"}
            value.update(config.get("value", {}))
            for field in config.get("remove", []):
                value.pop(field)
            return Response(value)

    def probe(change=None, failure=None, require_draining=False, source=None):
        config.clear()
        config.update(change or {})
        calls.clear()
        container = copy.deepcopy(source or original)
        inspected = 0
        def inspect_synthetic(name):
            nonlocal inspected
            require(name == "tadazz", "SELFTEST_ROOM_INSPECT_SCOPE")
            inspected += 1
            current = copy.deepcopy(container)
            if config.get("identity_phase") == inspected:
                current.update(config.get("identity_change", {"Image": "sha256:" + "c" * 64}))
            return current
        globals().update(HTTP=Client(), inspect=inspect_synthetic)
        try:
            result = game_count_evidence(container, require_draining=require_draining)
        except GateError as error:
            require(str(error) == failure and key not in str(error), "SELFTEST_ROOM_WRONG_FAILURE")
            return None
        require(failure is None, "SELFTEST_ROOM_ACCEPTED_UNSAFE_STATE")
        require(key not in json.dumps(result), "SELFTEST_ROOM_SECRET_LEAK")
        return result

    try:
        result = probe({"draining": False})
        require(result["count"] == 0 and result["source"] == "authenticated-native-registry" and
                result["reportedRevision"] == "unknown" and result["newRoomAdmissionHeld"] is False and
                result["checkStopRaceEliminated"] is False, "SELFTEST_ROOM_LIVE_STATUS")
        checks.append("fresh-authenticated-registry-zero-bound-to-exact-container")
        require(probe(require_draining=True)["newRoomAdmissionHeld"] is True, "SELFTEST_ROOM_DRAINED_ZERO")
        checks.append("held-admission-zero-is-required-before-stop")
        cases = [
            ({"draining": False}, "ROOM_ADMISSION_NOT_HELD"),
            ({"value": {"activeRooms": 1}}, "ACTIVE_ROOMS_PRESENT"),
            ({"value": {"activeRooms": False}}, "ROOM_STATUS_SCHEMA"),
            ({"value": {"activeRooms": "0"}}, "ROOM_STATUS_SCHEMA"),
            ({"value": {"activeRooms": -1}}, "ROOM_STATUS_SCHEMA"),
            ({"value": {"draining": 1}}, "ROOM_STATUS_SCHEMA"),
            ({"remove": ["activeRooms"]}, "ROOM_STATUS_SCHEMA"),
            ({"value": {"unexpected": "private"}}, "ROOM_STATUS_SCHEMA"),
            ({"value": {"checkedAt": "2026-99-99T03:38:49Z"}}, "ROOM_STATUS_SCHEMA"),
            ({"value": {"checkedAt": "yesterday"}}, "ROOM_STATUS_SCHEMA"),
            ({"age": -30}, "ROOM_STATUS_STALE"),
            ({"age": 30}, "ROOM_STATUS_STALE"),
            ({"value": {"revision": "c" * 40}}, "ROOM_STATUS_REVISION_MISMATCH"),
            ({"status": 302}, "ROOM_STATUS_HTTP_302"),
            ({"status": 404}, "ROOM_STATUS_HTTP_404"),
            ({"url": "https://foreign.example"}, "ROOM_STATUS_REDIRECT"),
            ({"headers": {"content-type": "application/json", "cache-control": "no-store", "location": "/elsewhere"}}, "ROOM_STATUS_REDIRECT"),
            ({"headers": {"content-type": "text/html", "cache-control": "no-store"}}, "ROOM_STATUS_HEADERS"),
            ({"headers": {"content-type": "application/json", "cache-control": "public"}}, "ROOM_STATUS_HEADERS"),
            ({"raw": b"x" * 4097}, "ROOM_STATUS_BODY_LIMIT"),
            ({"raw": b"{"}, "ROOM_STATUS_JSON_INVALID"),
            ({"raw": b'{"activeRooms":1,"activeRooms":0}'}, "ROOM_STATUS_JSON_INVALID"),
            ({"raw": b"[]"}, "ROOM_STATUS_SCHEMA"),
            ({"network_error": True}, "ROOM_STATUS_UNAVAILABLE"),
            ({"identity_phase": 1}, "ROOM_CONTAINER_IDENTITY_CHANGED"),
            ({"identity_phase": 2}, "ROOM_CONTAINER_IDENTITY_CHANGED"),
        ]
        for change, failure in cases:
            probe(change, failure, require_draining=True)
            checks.append("native-room-rejects-" + failure.lower())
        for bad_key in ("", "short", "x" * 257, "x" * 32 + "\nInjected: bad"):
            changed = copy.deepcopy(original)
            changed["Config"]["Env"] = ["TADAZZ_ACTIVITY_OPERATOR_KEY=" + bad_key]
            probe(failure="ROOM_OPERATOR_KEY_UNAVAILABLE", source=changed)
            require(not calls, "SELFTEST_ROOM_REQUEST_WITH_INVALID_KEY")
        checks.append("missing-invalid-or-header-injected-key-rejected-before-request")
        require(NoRedirect().redirect_request(None, None, 302, "", {}, "https://foreign.example") is None,
                "SELFTEST_ROOM_REDIRECT_HANDLER_CHANGED")
        checks.append("authenticated-request-never-follows-redirect-or-prints-key")
    finally:
        globals().update(saved)
    return checks


def deployment_identity_self_tests():
    """Synthetic stage and Docker facts exercise independent build/live pins."""
    checks = []
    args = argparse.Namespace(revision="b" * 40, image="tadazz:mcp-selftest",
                              image_sha256="sha256:" + "c" * 64,
                              expected_image="sha256:" + "d" * 64,
                              expected_build_base_image="sha256:" + "9" * 64,
                              expected_container="e" * 64,
                              expected_gateway="f" * 64, expected_running_count=2)
    manifest = {"sourceSha": args.revision, "baseImage": args.expected_build_base_image,
                "format": "tadazz-mcp-stage", "version": 2, "imageId": args.image_sha256}

    def rejected(operation, expected):
        try:
            operation()
        except GateError as error:
            require(str(error) == expected, "SELFTEST_DEPLOY_IDENTITY_WRONG_FAILURE")
            return
        raise GateError("SELFTEST_DEPLOY_IDENTITY_ACCEPTED_CHANGED_PIN")

    require(args.expected_image != args.expected_build_base_image, "SELFTEST_DISTINCT_IMAGE_FIXTURE")
    validate_stage_identity(args, manifest)
    checks.append("qualified-build-base-independent-of-newer-live-rollback-image")
    for field, value in (("baseImage", args.expected_image), ("baseImage", "sha256:" + "a" * 64),
                         ("sourceSha", "a" * 40)):
        changed = {**manifest, field: value}
        rejected(lambda: validate_stage_identity(args, changed), "STAGE_SOURCE_BASE_MISMATCH")
    checks.append("unqualified-base-rejected-even-when-it-matches-live-image")
    checks.append("stage-source-revision-pin-preserved")
    for field, value in (("format", "foreign-stage"), ("version", 1), ("imageId", args.expected_image)):
        changed = {**manifest, field: value}
        rejected(lambda: validate_stage_identity(args, changed), "STAGE_CANDIDATE_IMAGE_MISMATCH")
    checks.append("stage-format-version-candidate-image-pins-preserved")

    launch = {"User": "root", "Cmd": ["supervisord", "-c", "/etc/supervisord.conf"],
              "Entrypoint": None, "WorkingDir": "/"}
    original = {"Id": args.expected_container, "Image": args.expected_image,
                "State": {"Running": True, "StartedAt": "synthetic-start"}, "Config": copy.deepcopy(launch),
                "Mounts": [{"Type": "bind", "Source": str(CONFIG_ROOT), "Destination": "/app/config", "RW": True}],
                "HostConfig": {"NetworkMode": "bridge", "PortBindings": {"3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3000"}]}}}
    gateway = {"Id": args.expected_gateway, "Image": "gateway-image", "Mounts": [],
               "State": {"Running": True, "StartedAt": "synthetic-gateway-start"}}
    candidate = {"Id": args.image_sha256,
                 "Config": {**copy.deepcopy(launch), "Labels": {"org.opencontainers.image.revision": args.revision}}}
    saved = {key: globals()[key] for key in ("inspect", "docker_api")}

    def synthetic_inspect(name):
        if name in ("tadazz", original["Id"]):
            return copy.deepcopy(original)
        if name in ("tadazz-phone-gateway", gateway["Id"]):
            return copy.deepcopy(gateway)
        raise GateError("SELFTEST_DEPLOY_IDENTITY_UNEXPECTED_CONTAINER")

    def synthetic_docker(method, path, body=None):
        require(method == "GET" and body is None, "SELFTEST_DEPLOY_IDENTITY_DOCKER_MUTATION")
        if path == "/images/" + urllib.parse.quote(args.image, safe="") + "/json":
            return copy.deepcopy(candidate)
        if path == "/containers/json?all=0":
            return [{"Id": original["Id"]}, {"Id": gateway["Id"]}]
        raise GateError("SELFTEST_DEPLOY_IDENTITY_UNEXPECTED_DOCKER_READ")

    try:
        globals().update(inspect=synthetic_inspect, docker_api=synthetic_docker)
        current, built, others = baseline(args)
        require(current["Image"] == args.expected_image and built["Id"] == args.image_sha256 and
                set(others) == {args.expected_gateway}, "SELFTEST_DEPLOY_IDENTITY_BASELINE")
        checks.append("different-live-image-retained-as-exact-baseline")
        for field, value, failure in (
                ("expected_image", args.expected_build_base_image, "PRODUCTION_IDENTITY_CHANGED"),
                ("expected_container", "a" * 64, "PRODUCTION_IDENTITY_CHANGED"),
                ("image_sha256", "sha256:" + "a" * 64, "CANDIDATE_IMAGE_PIN_MISMATCH"),
                ("expected_gateway", "a" * 64, "GATEWAY_IDENTITY_CHANGED"),
                ("expected_running_count", 3, "RUNNING_CONTAINER_COUNT_CHANGED")):
            changed_args = copy.copy(args)
            setattr(changed_args, field, value)
            rejected(lambda: baseline(changed_args), failure)
        checks.append("live-container-image-candidate-gateway-count-pins-preserved")
        original["Mounts"][0]["Source"] = "/synthetic-unapproved-config"
        rejected(lambda: baseline(args), "PRODUCTION_MOUNTS_CHANGED")
        original["Mounts"][0]["Source"] = str(CONFIG_ROOT)
        checks.append("live-config-mount-gate-preserved")
        candidate["Config"]["Cmd"] = ["unapproved-entrypoint"]
        rejected(lambda: baseline(args), "CANDIDATE_LAUNCH_CONTRACT_CHANGED")
        checks.append("candidate-launch-contract-gate-preserved")
    finally:
        globals().update(saved)
    return checks


def host_config_self_tests():
    """Exercise the real replacement guard with the observed Docker normalization."""
    original = {
        "Image": "old-image", "Config": {"Env": ["EXAMPLE=synthetic"]},
        "Mounts": [{"Type": "bind", "Source": "/synthetic/config", "Destination": "/app/config", "RW": True}],
        "HostConfig": {
            "OomKillDisable": None, "NetworkMode": "bridge",
            "PortBindings": {"3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3000"}]},
            "Binds": ["/synthetic/config:/app/config:rw"], "Privileged": False,
            "AutoRemove": False, "ReadonlyRootfs": False, "SecurityOpt": ["no-new-privileges"],
            "CapAdd": None, "CapDrop": ["NET_RAW"], "Devices": [], "DeviceRequests": None,
            "Memory": 2 * 1024**3, "MemorySwappiness": None, "NanoCpus": 1000000000,
            "PidsLimit": 256, "LogConfig": {"Type": "json-file", "Config": {"max-size": "5m"}},
            "RestartPolicy": {"Name": "unless-stopped", "MaximumRetryCount": 0},
        },
    }
    payload = replacement_payload(original, {"Id": "candidate-image"}, "b" * 40, "synthetic")
    require(payload["HostConfig"] == original["HostConfig"] and
            payload["HostConfig"]["OomKillDisable"] is None, "SELFTEST_CREATE_HOST_CONFIG_CHANGED")
    replacement = {"Image": payload["Image"], "Config": {"Env": copy.deepcopy(payload["Env"])},
                   "Mounts": copy.deepcopy(original["Mounts"]), "HostConfig": copy.deepcopy(original["HostConfig"])}
    checks = []

    def verify_case(label, old, new, failure=None):
        before = copy.deepcopy((old, new, payload))
        try:
            verify_replacement(old, new, payload)
        except GateError as error:
            require(str(error) == failure, "SELFTEST_HOST_CONFIG_WRONG_FAILURE")
        else:
            require(failure is None, "SELFTEST_HOST_CONFIG_ACCEPTED_CHANGE")
        require((old, new, payload) == before, "SELFTEST_HOST_CONFIG_INPUT_MUTATED")
        checks.append(label)

    for old_value, new_value, label in (
            (None, None, "null-null"), (None, False, "null-false"),
            (False, None, "false-null"), (False, False, "false-false"),
            (True, True, "true-true")):
        old, new = copy.deepcopy(original), copy.deepcopy(replacement)
        old["HostConfig"]["OomKillDisable"] = old_value
        new["HostConfig"]["OomKillDisable"] = new_value
        verify_case("host-config-oom-" + label + "-accepted", old, new)
    for old_value, new_value in ((True, False), (False, True), (True, None), (None, True)):
        old, new = copy.deepcopy(original), copy.deepcopy(replacement)
        old["HostConfig"]["OomKillDisable"] = old_value
        new["HostConfig"]["OomKillDisable"] = new_value
        verify_case("host-config-oom-" + str(old_value) + "-" + str(new_value) + "-rejected",
                    old, new, "REPLACEMENT_HOST_CONFIG_CHANGED")
    for side in ("original", "replacement"):
        for value in (0, 1, "false", "true", [], {}):
            old, new = copy.deepcopy(original), copy.deepcopy(replacement)
            target = old if side == "original" else new
            target["HostConfig"]["OomKillDisable"] = value
            verify_case("host-config-oom-invalid-" + side + "-" + repr(value), old, new,
                        "HOST_CONFIG_OOM_KILL_DISABLE_INVALID")
        for present_value in (None, False, True):
            old, new = copy.deepcopy(original), copy.deepcopy(replacement)
            missing, present = (old, new) if side == "original" else (new, old)
            del missing["HostConfig"]["OomKillDisable"]
            present["HostConfig"]["OomKillDisable"] = present_value
            verify_case("host-config-oom-missing-" + side + "-versus-" + str(present_value), old, new,
                        "REPLACEMENT_HOST_CONFIG_CHANGED")
    old, new = copy.deepcopy(original), copy.deepcopy(replacement)
    del old["HostConfig"]["OomKillDisable"]
    del new["HostConfig"]["OomKillDisable"]
    verify_case("host-config-oom-both-missing-preserved", old, new)
    for key, value in (
            ("NetworkMode", "none"), ("PortBindings", {"3000/tcp": [{"HostIp": "0.0.0.0", "HostPort": "3000"}]}),
            ("Binds", ["/synthetic/other:/app/config:rw"]), ("Privileged", True), ("AutoRemove", True),
            ("ReadonlyRootfs", True), ("SecurityOpt", None), ("CapAdd", ["SYS_ADMIN"]), ("CapDrop", []),
            ("Devices", [{"PathOnHost": "/dev/synthetic"}]), ("DeviceRequests", []),
            ("Memory", 3 * 1024**3), ("MemorySwappiness", 0), ("NanoCpus", 2000000000),
            ("PidsLimit", 257), ("LogConfig", {"Type": "none", "Config": {}}),
            ("RestartPolicy", {"Name": "always", "MaximumRetryCount": 0}),
            ("UnexpectedDockerField", None)):
        new = copy.deepcopy(replacement)
        new["HostConfig"]["OomKillDisable"] = False
        new["HostConfig"][key] = value
        verify_case("host-config-other-field-" + key + "-rejected", original, new,
                    "REPLACEMENT_HOST_CONFIG_CHANGED")
    new = copy.deepcopy(replacement)
    del new["HostConfig"]["SecurityOpt"]
    verify_case("host-config-other-missing-key-rejected", original, new, "REPLACEMENT_HOST_CONFIG_CHANGED")
    new = copy.deepcopy(replacement)
    new["Image"] = "different-image"
    verify_case("host-config-guard-still-rejects-image-change", original, new, "REPLACEMENT_IMAGE_CHANGED")
    new = copy.deepcopy(replacement)
    new["Config"]["Env"].append("UNEXPECTED=synthetic")
    verify_case("host-config-guard-still-rejects-env-change", original, new, "REPLACEMENT_ENV_CHANGED")
    new = copy.deepcopy(replacement)
    new["Mounts"][0]["RW"] = False
    verify_case("host-config-guard-still-rejects-mount-change", original, new, "REPLACEMENT_MOUNTS_CHANGED")
    return checks


def billing_probe_self_tests():
    """Exercise the real request/JSON/base-probe chain with synthetic HTTP only."""
    origin, path = "https://synthetic.invalid", "/api/billing/config"
    routes, calls, checks = {}, [], []
    saved_http = globals()["HTTP"]

    class SyntheticResponse(io.BytesIO):
        def __init__(self, body, status, content_type):
            super().__init__(body)
            self.status = status
            self.headers = {"content-type": content_type, "x-private": "synthetic-header-secret"}

        def read(self, size=-1):
            require(size == 4 * 1024**2 + 1, "SELFTEST_BILLING_READ_BOUND")
            return super().read(size)

    class SyntheticHTTP:
        def open(self, query, timeout):
            parsed = urllib.parse.urlsplit(query.full_url)
            require(parsed.scheme == "https" and parsed.netloc == "synthetic.invalid" and
                    query.get_method() == "GET" and timeout == 10, "SELFTEST_BILLING_HTTP_SCOPE")
            require(parsed.path in routes, "SELFTEST_BILLING_UNEXPECTED_PATH")
            calls.append(parsed.path)
            return SyntheticResponse(*routes[parsed.path])

    def response(value, status=200, content_type="application/json"):
        return (json.dumps(value).encode(), status, content_type)

    def reject(body, code="PROBE_JSON_VALUE", status=200, content_type="application/json",
               diagnostic_type=None):
        routes[path] = (body, status, content_type)
        try:
            billing_disabled_probe(origin)
        except GateError as error:
            require(str(error) == code, "SELFTEST_BILLING_WRONG_FAILURE")
            expected = {"path": path, "method": "GET", "status": status,
                        "expectedStatus": 200, "contentType": diagnostic_type or content_type}
            require(getattr(error, "probe", None) == expected, "SELFTEST_BILLING_DIAGNOSTIC")
            report = {}
            record_probe_failure(report, error)
            require(report == {"probeFailure": expected} and "secret" not in json.dumps(report),
                    "SELFTEST_BILLING_DIAGNOSTIC_DISCLOSURE")
        else:
            raise GateError("SELFTEST_BILLING_INVALID_ACCEPTED")

    try:
        globals()["HTTP"] = SyntheticHTTP()
        legacy = {"enabled": False}
        current = {"enabled": False, "configured": False, "environment": "sandbox",
                   "catalogAvailable": False}
        # Both package modes use the exact base_probes called by old preflight,
        # new startup, and rollback; no private endpoint becomes anonymous.
        for value in (legacy, current, {**current, "environment": "live"}):
            for installer in (False, True):
                policy = {"accountsEnabled": True, "installerEnabled": installer,
                          "expectedStatus": 401 if installer else 404}
                routes.clear()
                routes.update({
                    "/api/health": response({"status": "ok"}),
                    "/api/auth/mode": response({"accountsEnabled": True}),
                    path: response(value),
                    "/api/packages/capabilities": response(
                        {"error": "errors:auth.unauthorized" if installer else "not-found"},
                        policy["expectedStatus"]),
                })
                for private_path in ("/api/billing", "/api/quizz", "/api/results", "/api/accounts/me"):
                    routes[private_path] = response({"error": "errors:auth.unauthorized"}, 401)
                before = len(calls)
                proof = base_probes(origin, policy)
                require(proof == {"packageCapabilities": package_probe_proof(policy)} and
                        calls[before:] == ["/api/health", "/api/auth/mode", path, "/api/billing",
                                           "/api/quizz", "/api/results", "/api/accounts/me",
                                           "/api/packages/capabilities"], "SELFTEST_BILLING_BASE_PROBES")
        checks.append("billing-legacy-and-current-sandbox-live-disabled-contracts-pass-both-package-modes")
        live = {"Config": {"Env": ["TADAZZ_BILLING_ENABLED=true", "TADAZZ_ACCOUNTS_ENABLED=true",
                "TADAZZ_BILLING_PROVIDER=creem", "CREEM_ENVIRONMENT=live",
                "CREEM_API_KEY=fixture", "CREEM_WEBHOOK_SECRET=fixture",
                "TADAZZ_GOOGLE_CLIENT_ID=fixture", "TADAZZ_GOOGLE_CLIENT_SECRET=fixture"]}}
        contract = live_service_contract(live)
        routes["/api/auth/mode"] = response(contract["auth"])
        routes[path] = response(contract["billing"])
        base_probes(origin, policy, live)
        for endpoint, bad in (("/api/auth/mode", {"accountsEnabled": True}),
                              (path, {**contract["billing"], "configured": False}),
                              (path, {**contract["billing"], "enabled": 1}),
                              (path, {**contract["billing"], "environment": "sandbox"})):
            saved_route = routes[endpoint]
            routes[endpoint] = response(bad)
            try:
                base_probes(origin, policy, live)
            except GateError as exc:
                require(str(exc) == "PROBE_JSON_VALUE", "SELFTEST_LIVE_SERVICE_REJECTION")
            else:
                raise GateError("SELFTEST_LIVE_SERVICE_DRIFT_ACCEPTED")
            finally:
                routes[endpoint] = saved_route
        checks.append("preserves-live-google-creem-contract-and-rejects-drift")

        invalid = [None, False, 0, [], "false", {}, {**legacy, "extra": False},
                   {**current, "apiKey": "synthetic-body-secret"}]
        for field in current:
            invalid.append({key: value for key, value in current.items() if key != field})
        for value in (True, 0, 0.0, "false", None, [], {}):
            invalid.append({"enabled": value})
            for field in ("enabled", "configured", "catalogAvailable"):
                invalid.append({**current, field: value})
        for environment in ("production", "", None, False, 0, [], {}):
            invalid.append({**current, "environment": environment})
        for value in invalid:
            reject(json.dumps(value).encode())
        checks.append("billing-strict-schema-boolean-and-environment-rejections-" + str(len(invalid)))

        reject(b"{", code="PROBE_JSON_INVALID")
        reject(bytes([0xff]), code="PROBE_JSON_INVALID")
        reject(b"synthetic-body-secret", code="PROBE_NOT_JSON", content_type="text/plain")
        reject(b"synthetic-body-secret", code="PROBE_NOT_JSON",
               content_type="invalid synthetic-header-secret", diagnostic_type="invalid")
        reject(b"synthetic-body-secret", code="PROBE_STATUS_503_EXPECTED_200", status=503)
        reject(b"x" * (4 * 1024**2 + 1), code="PROBE_BODY_LIMIT")
        checks.append("billing-http-status-json-type-body-limit-and-private-diagnostics-preserved")

        # A billing-specific compatibility change must not relax generic probes.
        for strict_path, expected in (("/api/health", {"status": "ok"}),
                                      ("/api/auth/mode", {"accountsEnabled": True})):
            routes[strict_path] = response({**expected, "extra": "synthetic-body-secret"})
            try:
                json_probe(origin, strict_path + "?capability=synthetic-query-secret", expected=expected)
            except GateError as error:
                require(str(error) == "PROBE_JSON_VALUE", "SELFTEST_BILLING_GENERIC_EQUALITY")
                report = {}
                record_probe_failure(report, error)
                require(error.probe == {"path": strict_path, "method": "GET", "status": 200,
                                        "expectedStatus": 200, "contentType": "application/json"} and
                        "secret" not in json.dumps(report), "SELFTEST_BILLING_GENERIC_DIAGNOSTIC")
            else:
                raise GateError("SELFTEST_BILLING_GENERIC_EXTRA_KEY_ACCEPTED")
        checks.append("billing-compatibility-keeps-generic-json-exact-and-query-body-headers-private")
    finally:
        globals()["HTTP"] = saved_http
    return checks


def public_preview_self_tests():
    """Exercise the real candidate preview probes with pinned synthetic bytes."""
    checks, routes, calls = [], {}, []
    saved_http = globals()["HTTP"]
    origin = "https://synthetic.invalid"
    # Runtime fixtures exceed the small 404 JSON body so status and body-limit
    # rejection cases remain independent.
    content = {"renderer.mjs": b"export const synthetic = true;\n" * 4,
               "renderer.css": b".synthetic { color: #123456; }\n" * 4}
    files = [{"name": name, "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest()}
             for name, body in content.items()]

    class SyntheticResponse(io.BytesIO):
        def __init__(self, body, status, headers):
            super().__init__(body)
            self.status, self.headers = status, headers

    class SyntheticHTTP:
        def open(self, query, timeout):
            parsed = urllib.parse.urlsplit(query.full_url)
            require(parsed.scheme == "https" and parsed.netloc == "synthetic.invalid" and
                    query.get_method() == "GET" and timeout == 10, "SELFTEST_PREVIEW_HTTP_SCOPE")
            require(parsed.path in routes, "SELFTEST_PREVIEW_UNEXPECTED_PATH")
            calls.append(parsed.path)
            return SyntheticResponse(*routes[parsed.path])

    def response(body, status=200, content_type="application/json"):
        return (body if isinstance(body, bytes) else json.dumps(body).encode(), status,
                {"content-type": content_type, "cache-control": "no-store",
                 "x-content-type-options": "nosniff"})

    def populate(enabled):
        routes.clear()
        routes["/api/extensions/catalogue"] = response(
            {"games": [{"id": value} for value in PUBLIC_CATALOGUE_IDS]} if enabled
            else {"error": "Public games unavailable"}, 200 if enabled else 404)
        routes["/api/extensions/preview/public/unknown-release-example"] = response(
            {"error": "Preview unavailable"}, 404)
        for item in files:
            body = content[item["name"]]
            mime = "text/css" if item["name"].endswith(".css") else "text/javascript"
            routes["/tadazz-application-runtime/" + item["name"]] = response(body, content_type=mime)
            routes["/api/extensions/preview/runtime/" + item["sha256"] + "/" + item["name"]] = response(
                {"error": "errors:auth.unauthorized"}, 401)
            routes["/api/extensions/preview/public-runtime/" + item["sha256"] + "/" + item["name"]] = (
                response(body, content_type=mime) if enabled
                else response({"error": "Preview unavailable"}, 404))
            wrong_digest = ("1" if item["sha256"][0] == "0" else "0") + item["sha256"][1:]
            for suffix in (wrong_digest + "/" + item["name"], item["sha256"] + "/unreviewed-runtime.mjs"):
                routes["/api/extensions/preview/public-runtime/" + suffix] = response(
                    {"error": "Preview unavailable"}, 404)

    with tempfile.TemporaryDirectory(prefix="tadazz-preview-selftest-") as temporary:
        stage = Path(temporary)
        runtime = stage / "web/tadazz-application-runtime"
        runtime.mkdir(parents=True)
        for name, body in content.items():
            (runtime / name).write_bytes(body)
        (stage / "stage-manifest.json").write_bytes(canonical({"nativeApplicationPreview": {"files": files}}))

        def reject(path, value, code, enabled=True):
            populate(enabled)
            routes[path] = value
            try:
                native_preview_probes(origin, stage, enabled)
            except GateError as error:
                require(str(error) == code, "SELFTEST_PREVIEW_WRONG_FAILURE")
                report = {}
                record_probe_failure(report, error)
                require("synthetic-private" not in json.dumps(report),
                        "SELFTEST_PREVIEW_DIAGNOSTIC_DISCLOSURE")
            else:
                raise GateError("SELFTEST_PREVIEW_INVALID_ACCEPTED")

        try:
            globals()["HTTP"] = SyntheticHTTP()
            for flag, enabled in ((None, True), ("true", True), ("false", False), ("", True)):
                original = {"Config": {"Env": ["TADAZZ_ACCOUNTS_ENABLED=true"], "Labels": {}},
                            "HostConfig": {}}
                if flag is not None:
                    original["Config"]["Env"].append("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED=" + flag)
                payload = replacement_payload(original, {"Id": "sha256:" + "a" * 64}, "b" * 40, "test")
                environment = env_map(payload["Env"])
                require(native_public_preview_enabled(environment) is enabled and
                        environment.get("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED") == flag,
                        "SELFTEST_PREVIEW_ENV_POLICY_CHANGED")
                populate(enabled)
                before = len(calls)
                proof = native_preview_probes(origin, stage, enabled)
                require(proof == native_preview_proof(files, enabled) and
                        len(calls) - before == 2 + 5 * len(files),
                        "SELFTEST_PREVIEW_COMPLETE_PROOF")
            checks.append("public-preview-exact-enabled-default-true-and-preserved-false-optout")
            try:
                native_public_preview_enabled({"TADAZZ_INLINE_GAME_PREVIEW_ENABLED": "false",
                                               "TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED": "true"})
            except GateError as error:
                require(str(error) == "NATIVE_PREVIEW_FLAG_REQUIRED", "SELFTEST_PREVIEW_FLAG_FAILURE")
            else:
                raise GateError("SELFTEST_PREVIEW_INLINE_DISABLED_ACCEPTED")
            checks.append("public-preview-keeps-inline-preview-required")

            item = files[0]
            public_path = "/api/extensions/preview/public-runtime/" + item["sha256"] + "/" + item["name"]
            body = content[item["name"]]
            reject(public_path, response(b"x" * len(body), content_type="text/javascript"),
                   "PUBLIC_NATIVE_PREVIEW_HTTP_BYTES_MISMATCH")
            reject(public_path, response(body + b"x", content_type="text/javascript"),
                   "PROBE_BODY_LIMIT")
            reject(public_path, response(body, content_type="text/html"),
                   "PUBLIC_NATIVE_PREVIEW_HEADERS_MISMATCH")
            reject(public_path, response({"error": "Preview unavailable"}, 404),
                   "PROBE_STATUS_404_EXPECTED_200")
            reject(public_path, response(body, content_type="text/javascript"),
                   "PROBE_STATUS_200_EXPECTED_404", False)
            checks.append("public-preview-rejects-corrupt-size-hash-type-and-wrong-policy-status")

            wrong_digest = ("1" if item["sha256"][0] == "0" else "0") + item["sha256"][1:]
            for suffix in (wrong_digest + "/" + item["name"], item["sha256"] + "/unreviewed-runtime.mjs"):
                reject("/api/extensions/preview/public-runtime/" + suffix,
                       response(body, content_type="text/javascript"), "PROBE_STATUS_200_EXPECTED_404")
            reject("/api/extensions/preview/runtime/" + item["sha256"] + "/" + item["name"],
                   response(body, content_type="text/javascript"), "PROBE_STATUS_200_EXPECTED_401")
            checks.append("public-preview-rejects-unpinned-digest-name-and-private-runtime-access")

            for catalogue in ({"games": []}, {"games": [{"id": value} for value in PUBLIC_CATALOGUE_IDS[:10]]},
                              {"games": [{"id": value} for value in PUBLIC_CATALOGUE_IDS[:11]]},
                              {"games": [{"id": value} for value in PUBLIC_CATALOGUE_IDS[:-1]]},
                              {"games": [{"id": value} for value in reversed(PUBLIC_CATALOGUE_IDS)]},
                              {"games": [{"id": value} for value in (*PUBLIC_CATALOGUE_IDS[:-1], PUBLIC_CATALOGUE_IDS[0])]},
                              {"games": [{"id": value} for value in (*PUBLIC_CATALOGUE_IDS[:-1], "synthetic-private")]},
                              {"games": [{"id": value} for value in (*PUBLIC_CATALOGUE_IDS, "synthetic-private")]},
                              {"games": [{"id": value} for value in PUBLIC_CATALOGUE_IDS],
                               "private": "synthetic-private"}):
                reject("/api/extensions/catalogue", response(catalogue),
                       "PUBLIC_CATALOGUE_IDENTITIES_MISMATCH")
            reject("/api/extensions/preview/public/unknown-release-example",
                   response({"private": "synthetic-private"}), "PROBE_STATUS_200_EXPECTED_404")
            reject("/api/extensions/catalogue", response({"games": []}),
                   "PROBE_STATUS_200_EXPECTED_404", False)
            checks.append("public-preview-rejects-unreviewed-catalogue-unknown-id-and-optout-leak")
        finally:
            globals()["HTTP"] = saved_http
    return checks


def originals_evidence_self_tests():
    """Keep the additive proof mandatory through candidate deployment."""
    revision = "b" * 40
    source_run = "tadazz-codex-" + revision[:12] + "-12345678"
    def spec(value):
        return {"sha256": hashlib.sha256(value.encode()).hexdigest(), "bytes": len(value.encode())}
    application = {name: spec(name) for name in ("renderer.mjs", "renderer.css", "artifact.json", "registry.json", "verification.json")}
    web = {"index.html": spec("index.html"), **{"tadazz-application-runtime/" + name: application[name]
                                               for name in ("renderer.mjs", "renderer.css")}}
    widget = {name: spec(name) for name in ("full-show.html", "full-show-artifact.json", "full-show.js")}
    backend = {name: spec(name) for name in ("index.cjs", "artifact.json")}
    artifacts = {"web": web, "widget": widget, "application": application, "backend": backend}
    payload = {**{"web/" + name: item for name, item in web.items()}, "socket/index.cjs": backend["index.cjs"],
               "mcp/full-show.html": widget["full-show.html"], "mcp/full-show-artifact.json": widget["full-show-artifact.json"]}
    qa_pins = {name: "a" * 64 for name in ORIGINAL_QA_FILES}
    results = list(original_theme_checks().values())
    receipt = {"format": "tadazz-original-themes-acceptance", "version": 1,
               "sha": revision, "sourceRun": source_run, "run": "tadazz-originals-" + revision[:12] + "-12345678",
               "passed": True, "exit": 0, "oomKilled": False, "network": "none",
               "sourceReadOnly": True, "customerMountUsed": False, "productionChanged": False,
               "manualListeningPerformed": False, "allSourceHashesVerified": True,
               "candidateSourceHashesVerifiedBeforeAfter": True, "sdkCacheHashesVerifiedBeforeAfter": True,
               "applicationSourcesEqualCandidate": True, "runtimeQaSourceEqualsCandidate": True,
               "readOnlyMountsVerified": True, "builtArtifactHashesVerifiedBeforeAfter": True,
               "sourceManifestSha256": canonical_digest(qa_pins), "qaSourceSha256": qa_pins,
               "builtArtifactsBefore": artifacts, "builtArtifactsAfter": artifacts,
               "browserReceipt": {"passed": True, "platform": "linux", "sourceSha": revision,
                                  "isolatedNativeHost": True, "customerMountUsed": False,
                                  "realEmailSent": False, "manualListeningPerformed": False, "results": results}}
    receipt.update(historicalInputs={**HISTORICAL_INPUTS, "candidate": revision},
                   historicalWebSha256="a"*64, historicalWebReadOnly=True)
    proof = {"format": "tadazz-original-themes-release-proof", "version": 1, "passed": True,
             "sourceSha": revision, "sourceRun": source_run, "run": receipt["run"],
             "familyIds": list(ORIGINAL_THEME_IDS), "requiredChecks": sorted(original_theme_checks()),
             "sourceManifestSha256": receipt["sourceManifestSha256"], "qaSourceSha256": qa_pins,
             "historicalWebSha256": receipt["historicalWebSha256"], "builtArtifactsSha256": canonical_digest(artifacts)}
    raw = canonical(receipt)
    manifest = {"sourceSha": revision, "sourceRun": source_run, "receiptSha256": {"originals": hashlib.sha256(raw).hexdigest()},
                "originalThemes": proof, "artifacts": {name: item["sha256"] for name, item in payload.items()},
                "artifactBytes": {name: item["bytes"] for name, item in payload.items()},
                "backendSha256": backend["index.cjs"]["sha256"], "widgetHtmlSha256": widget["full-show.html"]["sha256"],
                "widgetManifestSha256": widget["full-show-artifact.json"]["sha256"],
                "nativeApplicationPreview": {"files": [{"name": name, **application[name]} for name in ("renderer.mjs", "renderer.css")],
                                             "artifactSha256": application["artifact.json"]["sha256"],
                                             "registrySha256": application["registry.json"]["sha256"]}}
    validate_originals_evidence(manifest, raw)
    checks = ["originals-stage-proof-exact-source-artifacts-and-23-scenarios"]
    def reject(name, changed_manifest, changed_raw, expected):
        try:
            validate_originals_evidence(changed_manifest, changed_raw)
        except GateError as error:
            require(str(error) == expected, "SELFTEST_ORIGINALS_STAGE_WRONG_FAILURE")
            checks.append("originals-stage-rejects-" + name)
        else:
            raise GateError("SELFTEST_ORIGINALS_STAGE_ACCEPTED_INVALID_PROOF")
    reject("changed-receipt-bytes", manifest, raw + b"\n", "STAGE_ORIGINALS_RECEIPT_PIN_MISMATCH")
    for field, expected in (("receiptSha256", "STAGE_ORIGINALS_RECEIPT_PIN_MISMATCH"),
                            ("originalThemes", "STAGE_ORIGINALS_PROOF_MISMATCH")):
        changed_manifest = copy.deepcopy(manifest)
        del changed_manifest[field]
        reject("missing-" + field, changed_manifest, raw, expected)
    mobile_index = next(index for index, item in enumerate(results) if item["name"] ==
                        "nine-locales-and-eight-reduced-motion-hebrew-mobile-votes")
    failures = (
        ("revision", ("sha",), "c" * 40, "STAGE_ORIGINALS_IDENTITY_MISMATCH"),
        ("source-run", ("sourceRun",), source_run[:-8] + "00000000", "STAGE_ORIGINALS_IDENTITY_MISMATCH"),
        ("oom", ("oomKilled",), True, "STAGE_ORIGINALS_NOT_QUALIFIED"),
        ("mutable-fixture", ("historicalWebReadOnly",), False, "STAGE_ORIGINALS_FIXTURE_MISMATCH"),
        ("production-reuse", ("historicalWebSha256",), canonical_digest(artifacts["web"]), "STAGE_ORIGINALS_FIXTURE_MISMATCH"),
        ("published-fixture", ("historicalInputs", "deployable"), True, "STAGE_ORIGINALS_FIXTURE_MISMATCH"),
        ("qa-overlay", ("runtimeQaSourceEqualsCandidate",), False, "STAGE_ORIGINALS_NOT_QUALIFIED"),
        ("live-data", ("customerMountUsed",), True, "STAGE_ORIGINALS_NOT_QUALIFIED"),
        ("non-linux", ("browserReceipt", "platform"), "win32", "STAGE_ORIGINALS_BROWSER_NOT_QUALIFIED"),
        ("missing-family", ("browserReceipt", "results"), results[:-1], "STAGE_ORIGINALS_SCENARIOS_INCOMPLETE"),
        ("duplicate-case", ("browserReceipt", "results"), [*results[:-1], results[0]], "STAGE_ORIGINALS_SCENARIOS_INCOMPLETE"),
        ("truncated-storybook", ("browserReceipt", "results", mobile_index, "storybookFinalRecapEntries"), 2, "STAGE_ORIGINALS_SCENARIOS_INCOMPLETE"),
        ("changed-after", ("builtArtifactsAfter", "web", "index.html", "sha256"), "d" * 64, "STAGE_ORIGINALS_BUILT_ARTIFACT_MISMATCH"),
        ("controller-pin", ("qaSourceSha256", "extensions/qa/original-themes/linux-browser-verify.py"), "d" * 64, "STAGE_ORIGINALS_PROOF_MISMATCH"),
    )
    for name, path, value, expected in failures:
        changed = json.loads(json.dumps(receipt))
        target = changed
        for key in path[:-1]:
            target = target[key]
        target[path[-1]] = copy.deepcopy(value)
        changed_raw = canonical(changed)
        changed_manifest = copy.deepcopy(manifest)
        changed_manifest["receiptSha256"]["originals"] = hashlib.sha256(changed_raw).hexdigest()
        reject(name, changed_manifest, changed_raw, expected)
    # Even an internally matching before/after receipt cannot substitute other
    # web bytes for the staged payload that deploy independently hashes.
    changed = json.loads(json.dumps(receipt))
    changed["builtArtifactsBefore"]["web"]["index.html"]["sha256"] = "d" * 64
    changed["builtArtifactsAfter"] = copy.deepcopy(changed["builtArtifactsBefore"])
    changed_raw = canonical(changed)
    changed_manifest = copy.deepcopy(manifest)
    changed_manifest["receiptSha256"]["originals"] = hashlib.sha256(changed_raw).hexdigest()
    changed_manifest["originalThemes"]["builtArtifactsSha256"] = canonical_digest(changed["builtArtifactsBefore"])
    reject("different-staged-web", changed_manifest, changed_raw, "STAGE_ORIGINALS_BUILT_ARTIFACT_MISMATCH")
    return checks


def client_shape_self_tests():
    sample = {"clientId": "fixture", "redirectUris": ["https://example.invalid/cb"], "scopes": ["openid"]}
    checks = []
    for method in (None, "none", "client_secret_basic", "client_secret_post"):
        candidate = dict(sample)
        if method:
            candidate["tokenEndpointAuthMethod"] = method
        if method in ("client_secret_basic", "client_secret_post"):
            candidate["clientSecretSha256"] = "a" * 64
        validate_client_shape(candidate)
        checks.append("client-valid-" + (method or "implicit"))
    for label, patch in (
        ("unknown-field", {"unknown": True}),
        ("unknown-method", {"tokenEndpointAuthMethod": "unknown"}),
        ("unpaired", {"clientSecretSha256": "a" * 64}),
        ("unexpected-digest", {"tokenEndpointAuthMethod": "none", "clientSecretSha256": "a" * 64}),
        ("missing-digest", {"tokenEndpointAuthMethod": "client_secret_basic"}),
        ("invalid-digest", {"tokenEndpointAuthMethod": "client_secret_post", "clientSecretSha256": "x" * 64}),
        ("bad-scopes", {"scopes": []}),
    ):
        try:
            validate_client_shape({**sample, **patch})
        except GateError as exc:
            require(str(exc) == "PRIVATE_CONFIG_CLIENT_SCHEMA", "SELFTEST_CLIENT_WRONG_FAILURE")
            checks.append("client-reject-" + label)
        else:
            raise AssertionError("invalid client shape accepted")
    return checks


def self_test():
    """Synthetic, no Docker/network/customer access; retained only in temp dir."""
    checks = (client_shape_self_tests() + game_count_self_tests() + deployment_identity_self_tests() +
              host_config_self_tests() + billing_probe_self_tests() + public_preview_self_tests() + originals_evidence_self_tests())
    original = {"Config": {"Env": ["SECRET=private-value", "SOCKET_PORT=9999", "PATH=/bin"], "Labels": {"existing": "yes"}}, "HostConfig": {"NetworkMode": "bridge"}}
    payload = replacement_payload(original, {"Id": "sha256:" + "a" * 64}, "b" * 40, "test")
    require(env_map(payload["Env"]) == {"SECRET": "private-value", "PATH": "/bin", **ENV_OVERRIDES}, "SELFTEST_ENV_PRESERVATION")
    require(original["Config"]["Env"][1] == "SOCKET_PORT=9999", "SELFTEST_ORIGINAL_MUTATED")
    checks.append("env-preserved-with-only-four-overrides")
    try:
        env_map(["X=a", "X=b"])
        raise AssertionError("duplicate accepted")
    except GateError:
        checks.append("duplicate-env-rejected")
    try:
        replacement_payload({"Config": {"Env": ["TMPDIR=/app/config/tmp"]}, "HostConfig": {}}, {"Id": "test"}, "test", "test")
        raise AssertionError("unsafe temp accepted")
    except GateError:
        checks.append("customer-temp-rejected")
    with tempfile.TemporaryDirectory(prefix="tadazz-deploy-selftest-") as temp:
        root = Path(temp)
        source, work = root / "config", root / "proof"
        source.mkdir(mode=0o700)
        work.mkdir(mode=0o700)
        (source / "nested").mkdir(mode=0o750)
        (source / "nested" / "synthetic.txt").write_text("synthetic-owned-data\n")
        db = sqlite3.connect(source / "synthetic.sqlite")
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("CREATE TABLE sample(value TEXT)")
        db.execute("INSERT INTO sample VALUES ('synthetic-only')")
        db.commit()
        # Live WAL in an otherwise quiescent synthetic database verifies replay
        # semantics of the restored clone (no immutable=1 shortcut).
        receipt = private_backup(source, work)
        require(receipt["sqliteDatabasesVerified"] == 1 and receipt["restoredBytesAndModesVerified"], "SELFTEST_BACKUP")
        db.close()
        checks.append("private-archive-restore-hashes-modes-sqlite-wal")
        # A readable tar with same-sized tampered payload must not pass restore.
        bad = root / "tampered.tar.gz"
        expected = {"owned.txt": {"kind": "file", "mode": 0o600, "uid": os.getuid(), "gid": os.getgid(),
                                  "size": 4, "sha256": hashlib.sha256(b"good").hexdigest()}}
        with tarfile.open(bad, "w:gz") as stream:
            member = tarfile.TarInfo("owned.txt")
            member.size, member.mode, member.uid, member.gid = 4, 0o600, os.getuid(), os.getgid()
            stream.addfile(member, io.BytesIO(b"evil"))
        try:
            extract_checked(bad, root / "bad-restore", expected)
            raise AssertionError("tampered restore accepted")
        except GateError as error:
            require(str(error) == "RESTORE_TREE_HASH_MODE_MISMATCH", "SELFTEST_WRONG_TAMPER_FAILURE")
            checks.append("same-size-tampered-restore-rejected")
        if hasattr(os, "symlink"):
            os.symlink(source / "nested/synthetic.txt", source / "forbidden-link")
            try:
                tree_manifest(source)
                raise AssertionError("symlink accepted")
            except GateError:
                checks.append("private-tree-symlink-rejected")
    # Fault after new startup: restore the old container, retain the failed one,
    # and make no data-restore/delete API request. Also cover failure before create.
    saved = {key: globals()[key] for key in ("inspect", "docker_api", "wait_health", "base_probes")}
    try:
        for replacement in ("new", None):
            state = {"old": {"Id": "old", "Image": "old-image", "Name": "/old-retained" if replacement else "/tadazz", "State": {"Running": False},
                             "Config": {"Env": ["TADAZZ_ACCOUNTS_ENABLED=true"]}}}
            if replacement:
                state["new"] = {"Id": "new", "Image": "new-image", "Name": "/tadazz", "State": {"Running": True}}
            calls = []
            def fake_inspect(name):
                if name == "tadazz":
                    return copy.deepcopy(next(item for item in state.values() if item["Name"] == "/tadazz"))
                return copy.deepcopy(state[name])
            def fake_docker(method, path, body=None):
                calls.append((method, path))
                require(method == "POST" and body is None, "SELFTEST_UNEXPECTED_DOCKER_MUTATION")
                container_id = path.split("/")[2]
                if "/stop?" in path:
                    state[container_id]["State"]["Running"] = False
                elif "/start" in path:
                    state[container_id]["State"]["Running"] = True
                elif "/rename?name=" in path:
                    state[container_id]["Name"] = "/" + path.split("name=", 1)[1]
                else:
                    raise GateError("SELFTEST_UNEXPECTED_DOCKER_MUTATION")
            globals().update(inspect=fake_inspect, docker_api=fake_docker, wait_health=lambda: None, base_probes=lambda origin, policy, container=None: None)
            report = {}
            rollback_container({"Id": "old", "Image": "old-image"}, replacement, "failed-retained", report)
            require(state["old"]["State"]["Running"] and state["old"]["Name"] == "/tadazz" and report["rolledBack"] and not report["rollbackDataRestored"], "SELFTEST_ROLLBACK_FAILED")
            if replacement:
                require(not state["new"]["State"]["Running"] and state["new"]["Name"] == "/failed-retained", "SELFTEST_FAILED_CANDIDATE_NOT_RETAINED")
        checks.append("rollback-before-and-after-create-preserves-live-data-and-containers")
    finally:
        globals().update(saved)
    print(json.dumps({"selfTest": "PASS", "checks": checks, "productionTouched": False}))
    return 0


def main():
    if sys.argv[1:] == ["--self-test"]:
        return self_test()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--action", choices=("preflight", "qualify-backup", "deploy"), default="preflight")
    parser.add_argument("--release-lock-fd", type=int, help="Inherited verified canonical flock FD from the release transaction owner")
    parser.add_argument("--image", required=True)
    parser.add_argument("--image-sha256", required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--expected-container", required=True)
    parser.add_argument("--expected-image", required=True)
    parser.add_argument("--expected-build-base-image", required=True,
                        help="Immutable base image qualified by the matching stage/proxy receipt, independent of rollback image")
    parser.add_argument("--expected-gateway", required=True)
    parser.add_argument("--expected-running-count", type=int, default=7)
    parser.add_argument("--release-dir", required=True)
    parser.add_argument("--stage-manifest-sha256", required=True)
    parser.add_argument("--expected-config-sha256")
    parser.add_argument("--expected-jwk-x", help="Public Ed25519 JWK x derived when the persistent signing key is generated; never the private key")
    parser.add_argument("--client-id")
    parser.add_argument("--redirect-uri", action="append")
    parser.add_argument("--qualify-candidate", action="store_true", help="In qualify-backup mode only, boot the candidate on restored private data with no network/ports")
    parser.add_argument("--qualification-receipt", help="Pinned successful candidate-on-restored-data receipt required for deploy")
    parser.add_argument("--qualification-sha256")
    parser.add_argument("--package-runtime-origin", help="Explicit optional HTTPS sandbox origin; preserves original runtime config when omitted")
    parser.add_argument("--expected-package-runtime-container", help="Exact running read-only sandbox container ID, required with --package-runtime-origin")
    parser.add_argument("--expected-package-runtime-image", help="Immutable sandbox image sha256, required with --package-runtime-origin")
    parser.add_argument("--expected-package-runtime-revision", help="Independent qualified 40-hex sandbox source revision, required with --package-runtime-origin")
    parser.add_argument("--contact-email-to", help="Explicit contact-form recipient; preserves existing sender and mail credentials, and requires matching restored-candidate proof")
    parser.add_argument("--managed-client-proxy-config-sha256", help="Explicit opt-in for the exact active Caddy config that overwrites the client IP header on tadazz.com")
    args = parser.parse_args()
    require_continuous_release_on_production(args.action)
    contact_email_to(args)
    runtime_options = package_runtime_options(args)
    runtime_origin = runtime_options["origin"] if runtime_options else None
    os.umask(0o077)
    require(sys.platform == "linux" and os.geteuid() == 0, "LINUX_ROOT_REQUIRED")
    require(SHA_RE.fullmatch(args.revision) and IMAGE_RE.fullmatch(args.image_sha256) and IMAGE_RE.fullmatch(args.expected_image), "SHA_ARGUMENT_INVALID")
    require(all(HEX_RE.fullmatch(value) for value in (args.expected_container, args.expected_gateway, args.stage_manifest_sha256)), "PIN_ARGUMENT_INVALID")
    require(2 <= args.expected_running_count <= 50, "RUNNING_COUNT_INVALID")
    require(not args.qualify_candidate or args.action == "qualify-backup", "QUALIFY_FLAG_WRONG_ACTION")
    stage = validate_stage(args)
    config = validate_config(args) if args.action != "qualify-backup" or args.qualify_candidate else None
    original, image, others = baseline(args)
    desired = replacement_payload(original, image, args.revision, "preflight", runtime_origin, managed_client_proxy_options(args), contact_email_to(args))
    room = game_count_evidence(original)
    package_policy = package_probe_policy(original)
    base_results = {"loopback": base_probes(LOCAL_ORIGIN, package_policy, original),
                    "publicHttps": base_probes(PUBLIC_ORIGIN, package_policy, original)}
    runtime_proof = package_runtime_probes(args) if runtime_options else None
    if args.action == "qualify-backup":
        return qualify_backup(args, stage, original, image, others)
    if args.action == "preflight":
        print(json.dumps({"preflight": "PASS", "revision": args.revision, "image": image["Id"],
                          "productionChanged": False, "roomGate": room, "runningContainers": len(others) + 1,
                          "configPinnedAndPrivate": True, "candidateStagePinned": True,
                          "baseProbes": base_results, "managedClientProxy": managed_client_proxy_options(args),
                          **({"contactEmailTo": contact_email_to(args)} if contact_email_to(args) is not None else {}),
                          **({"packageRuntime": runtime_proof,
                              "desiredPackageRuntimePolicy": package_runtime_policy({"Config": desired})} if runtime_options else {}),
                          "backupRestoreProof": "performed-only-after-stop-in-deploy", "installedHostVerified": False}))
        return 0
    return deploy(args, stage, config, original, image, others)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        # Never emit raw tracebacks from customer file/SQLite/Docker exceptions.
        failure = {"success": False, "failureCode": str(error) if isinstance(error, GateError) else type(error).__name__}
        record_probe_failure(failure, error)
        print(json.dumps(failure))
        sys.exit(1)
