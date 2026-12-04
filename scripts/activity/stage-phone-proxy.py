#!/usr/bin/env python3
"""Stage only the reviewed auxiliary phone observer; never modify live gateways.

Run as root after review. No Caddy changes are made. Existing credentials remain
in memory and a private root-owned environment file. The existing stateful gateway
and SIP adapter are neither restarted nor modified. Failure cleanup targets only
the new container with this invocation's immutable transaction labels.
"""
from __future__ import annotations

import argparse
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time
import urllib.request
import uuid

sys.dont_write_bytecode = True
ARTIFACT = "7b46fccbbfb793e8f6b8ecf31b6f40879354d1ad76ff87fdd6476c3cf3805037"
IMAGE = "sha256:db1888623e93a18cb9e4005a0142e01b3e6c503b029bbd7856144a5f41e7aa5e"
GATEWAY = "81f760430248b808ea4546d29c0a715871c307155b6fc1ed86589c8d05e1642b"
GATEWAY_REVISION = "a6e2dcf1594a35d5c6593d6c4fc59299edacd7cd"
GATEWAY_SOURCE_SHA = "5609fac4ce10fb6ad4341f2fcc2e2368d30191fa989e50f27e455bdb8931f715"
SOURCE_FILES = {
    "tada-activity-proxy.cjs": (13704, "79bdc736e627e667b56231def52955c5acf4a36ea9f073ff82237fc198133b3a"),
    "tada-activity.cjs": (1007, "afcfec0e98b7987fd7e1dc50426bda51761610de3c987d4fad9bb420af9c2571"),
}
NAME = "tadazz-phone-activity-proxy"
RELEASE = Path("/opt/tadazz-activity-phone-proxy/releases") / ARTIFACT
ENVIRONMENT = Path("/etc/tadazz-activity-phone-proxy/proxy.env")
APP_ADAPTER = Path(__file__).with_name("deploy-activity.py")


def need(condition, message):
    if not condition:
        raise RuntimeError(message)


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    need(spec is not None and spec.loader is not None, "Reviewed helper cannot be loaded")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def command(args, timeout=20):
    result = subprocess.run(args, capture_output=True, timeout=timeout)
    need(result.returncode == 0, "Proxy stage command failed: " + Path(args[0]).name)
    # Never expose command stderr, request bodies, environment or provider data.
    return result.stdout


def validate_manifest(value):
    need(value.get("schemaVersion") == 1 and value.get("artifactId") == ARTIFACT, "Unexpected proxy artifact")
    files = value.get("files")
    need(isinstance(files, list) and len(files) == 2 and
         {item.get("name"): (item.get("bytes"), item.get("sha256")) for item in files} == SOURCE_FILES,
         "Proxy source manifest differs from the reviewed files")
    runtime = value.get("runtime", {})
    expected = {"imageId": IMAGE, "containerName": NAME, "network": "host", "listener": "127.0.0.1:38992",
                "upstream": "http://127.0.0.1:38991", "entrypoint": ["node"],
                "command": ["/app/phone-gateway/tada-activity-proxy.cjs"], "user": "1000:1000", "readOnly": True,
                "dropCapabilities": ["ALL"], "noNewPrivileges": True, "memoryBytes": 268435456, "pidsLimit": 64,
                "restart": "unless-stopped", "releaseDirectory": str(RELEASE), "privateEnvironmentFile": str(ENVIRONMENT)}
    need(runtime == expected, "Proxy runtime differs from reviewed isolation")
    need(value.get("originalGateway") == {"containerId": GATEWAY, "revision": GATEWAY_REVISION,
                                           "sourceSha256": GATEWAY_SOURCE_SHA}, "Original gateway provenance differs")
    need(value.get("status") == {"path": "/activity/status", "method": "GET", "headerName": "x-tada-pilot-secret",
         "secretPreference": ["TADA_PILOT_INTERNAL_SECRET", "TADA_PILOT_SECRET"],
         "required": {"service": "tadazz-phone-activity-proxy", "schemaVersion": 1, "revision": ARTIFACT,
                      "upstreamPort": 38991, "upstreamAvailable": True, "telemetryEnabled": True,
                      "historicalCallStateComplete": False, "activeCalls": None, "gatewayRestartSafe": False}},
         "Proxy readiness contract differs")
    return value


def listener_free(port, tcp_tables=None):
    tables = tcp_tables if tcp_tables is not None else [Path("/proc/net/" + family).read_text() for family in ["tcp", "tcp6"]]
    for table in tables:
        for line in table.splitlines()[1:]:
            columns = line.split()
            need(len(columns) >= 4, "Unrecognized host socket table")
            if int(columns[1].split(":")[1], 16) == port and columns[3] == "0A":
                raise RuntimeError("Candidate proxy port is occupied; never replace its listener")


def source_from_gateway(gateway):
    need(gateway["Id"] == GATEWAY and gateway["Image"] == IMAGE and gateway["State"]["Running"],
         "Live stateful gateway identity changed")
    need(gateway["Config"].get("Labels", {}).get("org.opencontainers.image.revision") == GATEWAY_REVISION,
         "Live gateway revision differs")
    destination = Path("/app/phone-gateway/tada-pilot-gateway.cjs")
    matches = []
    for mount in gateway["Mounts"]:
        root = Path(mount["Destination"])
        if destination == root or root in destination.parents:
            need(mount["Type"] == "bind" and mount["RW"] is False, "Gateway source is not mounted read-only")
            matches.append(Path(mount["Source"]) / destination.relative_to(root))
    need(len(matches) == 1, "Gateway source mount is ambiguous")
    expected = Path("/opt/tadazz-phone-gateway/releases") / GATEWAY_REVISION / "tada-pilot-gateway.cjs"
    need(matches[0] == expected, "Gateway source path differs from inspected release")
    return matches[0]


def proxy_environment(gateway_env, aliases=None):
    need(all("=" in item for item in gateway_env), "Malformed source gateway environment")
    source = {}
    for item in gateway_env:
        key, value = item.split("=", 1)
        # The inspected gateway repeats TADA_PILOT_PORT with identical bytes.
        # No interpretation or old-runtime mutation is needed for equal values.
        need(key not in source or source[key] == value, "Ambiguous source gateway environment")
        source[key] = value
    retained = {key: source[key] for key in ["TADA_PILOT_SECRET", "TADA_PILOT_INTERNAL_SECRET", "TADA_RAZZIA_API_URL"] if key in source}
    need(len(retained.get("TADA_PILOT_SECRET", "")) >= 32 and
         len(retained.get("TADA_PILOT_INTERNAL_SECRET") or retained["TADA_PILOT_SECRET"]) >= 32, "Existing gateway credential unavailable")
    need(retained.get("TADA_RAZZIA_API_URL") == "http://127.0.0.1:3000/api/games/pilot-phone", "Existing protected app callback differs")
    need(all(isinstance(value, str) and not any(c in value for c in ["\n", "\r", "\x00"]) for value in retained.values()),
         "Gateway environment cannot be represented safely")
    values = {**retained, "TADAZZ_ACTIVITY_ENABLED": "true", "TADAZZ_ACTIVITY_PROXY_PORT": "38992",
              "TADAZZ_ACTIVITY_PROXY_UPSTREAM": "http://127.0.0.1:38991", "TADAZZ_ACTIVITY_PROXY_REVISION": ARTIFACT}
    if aliases is not None:
        need(isinstance(aliases, str) and "\n" not in aliases and "\r" not in aliases and "\x00" not in aliases,
             "Phone alias mapping must be a private single-line value")
        parsed = json.loads(aliases)
        need(isinstance(parsed, dict) and len(parsed) <= 50, "Phone aliases are not a bounded object")
        values["TADAZZ_ACTIVITY_PHONE_LINES"] = aliases
    return values


def ensure_directory(path, mode):
    if not path.exists():
        path.mkdir(mode=mode)
        # The operator deliberately runs with umask 077. Set the reviewed
        # traversal mode only on the directory this invocation just created.
        path.chmod(mode)
    info = path.lstat()
    need(stat.S_ISDIR(info.st_mode) and not path.is_symlink() and info.st_uid == 0 and
         stat.S_IMODE(info.st_mode) == mode, "Existing staging directory ownership or permissions differ")


def install_file(path, content, mode, helper):
    if path.exists() or path.is_symlink():
        info = path.lstat()
        need(stat.S_ISREG(info.st_mode) and not path.is_symlink() and info.st_uid == 0 and
             stat.S_IMODE(info.st_mode) == mode and path.read_bytes() == content,
             "Existing staging file differs; never overwrite a foreign file")
        return
    helper.private_write(path, content)
    path.chmod(mode)
    need(path.read_bytes() == content and path.stat().st_uid == 0, "Installed file verification failed")


def inspect_optional(ops, target):
    try:
        return ops.inspect(target)
    except RuntimeError as error:
        if str(error).endswith(": HTTP 404"):
            return None
        raise


def owned_container(value, transaction):
    labels = value.get("Config", {}).get("Labels") or {}
    need(value["Image"] == IMAGE and labels.get("com.tadazz.release.transaction") == transaction and
         labels.get("com.tadazz.phone.activity.artifact") == ARTIFACT,
         "Candidate container ownership cannot be established")
    return value


def verify_created_config(candidate, image_env, values, transaction):
    owned_container(candidate, transaction)
    config, host = candidate["Config"], candidate["HostConfig"]
    actual_env = config.get("Env") or []
    expected_env = {**dict(item.split("=", 1) for item in image_env), **values}
    need(len(actual_env) == len(expected_env) and dict(item.split("=", 1) for item in actual_env) == expected_env,
         "New proxy environment differs from approved image defaults and private settings")
    need(candidate["Name"] == "/" + NAME and config.get("User") == "1000:1000" and
         config.get("Entrypoint") == ["node"] and config.get("Cmd") == ["/app/phone-gateway/tada-activity-proxy.cjs"],
         "New proxy entrypoint/user differs")
    need(host.get("NetworkMode") == "host" and host.get("ReadonlyRootfs") is True and
         set(host.get("CapDrop") or []) == {"ALL"} and "no-new-privileges" in " ".join(host.get("SecurityOpt") or []) and
         host.get("Memory") == 268435456 and host.get("PidsLimit") == 64 and
         (host.get("RestartPolicy") or {}).get("Name") == "unless-stopped" and not host.get("Privileged"),
         "New proxy isolation differs from the reviewed manifest")
    mounts = candidate.get("Mounts") or []
    expected_mounts = {"/app/phone-gateway/" + name: str(RELEASE / name) for name in SOURCE_FILES}
    need(len(mounts) == 2 and {m.get("Destination") for m in mounts} == set(expected_mounts) and
         all(m.get("Type") == "bind" and m.get("RW") is False and m.get("Source") == expected_mounts[m["Destination"]] for m in mounts),
         "New proxy has unexpected writable or unqualified mounts")


def caddy_contains_proxy(value):
    if isinstance(value, dict):
        return (value.get("handler") == "reverse_proxy" and any(item.get("dial") == "127.0.0.1:38992" for item in value.get("upstreams", []))) or any(caddy_contains_proxy(item) for item in value.values())
    return isinstance(value, list) and any(caddy_contains_proxy(item) for item in value)


def caddy_config():
    with urllib.request.urlopen("http://127.0.0.1:2019/config/", timeout=5) as response:
        return json.loads(response.read())


def verify_gateway(ops, helper):
    gateway = ops.inspect("tadazz-phone-gateway")
    path = source_from_gateway(gateway)
    need(path.is_file() and not path.is_symlink() and helper.sha(path.read_bytes()) == GATEWAY_SOURCE_SHA, "Host gateway source bytes differ")
    script = "const fs=require('fs'),c=require('crypto');process.stdout.write(c.createHash('sha256').update(fs.readFileSync('/app/phone-gateway/tada-pilot-gateway.cjs')).digest('hex'))"
    need(command(["docker", "exec", GATEWAY, "node", "-e", script]).decode() == GATEWAY_SOURCE_SHA,
         "Running gateway source bytes differ")
    return gateway


def isolation_args():
    return ["--read-only", "--user", "1000:1000", "--cap-drop", "ALL", "--security-opt", "no-new-privileges=true",
            "--memory", "268435456", "--pids-limit", "64", "--entrypoint", "node"]


def mount_args():
    result = []
    for name in SOURCE_FILES:
        result.extend(["--mount", f"type=bind,src={RELEASE / name},dst=/app/phone-gateway/{name},readonly"])
    return result


def safe_status(value):
    keys = ["service", "schemaVersion", "revision", "upstreamPort", "upstreamAvailable", "telemetryEnabled",
            "historicalCallStateComplete", "activeCalls", "gatewayRestartSafe", "inFlightRequests", "trackedCallObservations"]
    result = {key: value[key] for key in keys if key in value}
    for key in ["inFlightRequests", "trackedCallObservations"]:
        if key in result:
            need(type(result[key]) is int and result[key] >= 0, "Invalid bounded proxy status")
    return result


def ready(ops, helper, container_id, transaction, secret, expected, timeout=35):
    deadline = time.monotonic() + timeout
    while True:
        value = owned_container(ops.inspect(container_id), transaction)
        need(value["State"]["Running"], "New proxy exited before readiness")
        try:
            helper.verify_owned_loopback_listener(value["State"]["Pid"], 38992)
            request = urllib.request.Request("http://127.0.0.1:38992/activity/status", headers={"x-tada-pilot-secret": secret})
            with urllib.request.urlopen(request, timeout=3) as response:
                body = json.loads(response.read())
            if all(type(body.get(k)) is type(v) and body.get(k) == v for k, v in expected.items()):
                return safe_status(body)
        except (OSError, ValueError, RuntimeError):
            pass
        need(time.monotonic() < deadline, "Proxy did not reach the exact reviewed readiness state")
        time.sleep(.2)


def stage(args):
    need(os.geteuid() == 0, "Production proxy staging must run as root")
    helper = load(APP_ADAPTER, "tadazz_phone_stage_common")
    ops = load(Path(args.ops_helper).resolve(strict=True), "tadazz_phone_stage_ops")
    manifest_bytes = Path(args.manifest).read_bytes()
    manifest = validate_manifest(json.loads(manifest_bytes))
    source = Path(args.source_dir).resolve(strict=True)
    receipt_dir = Path(args.receipt_dir).resolve(strict=True)
    need(not receipt_dir.is_symlink() and receipt_dir.is_dir() and receipt_dir.stat().st_mode & 0o077 == 0,
         "Proxy receipt directory must be private")
    contents = {}
    for name, (size, digest) in SOURCE_FILES.items():
        path = source / name
        need(path.is_file() and not path.is_symlink(), "Exact proxy source file missing")
        data = path.read_bytes()
        need(len(data) == size and helper.sha(data) == digest, "Exact proxy source file differs")
        contents[name] = data
    aliases = None
    if args.activity_environment:
        policy = helper.validate_environment(json.loads(helper.private_bytes(Path(args.activity_environment))))
        aliases = policy.get("TADAZZ_ACTIVITY_PHONE_LINES")
    transaction = uuid.uuid4().hex
    receipt = {"format": "tadazz-phone-proxy-stage-v1", "transaction": transaction, "artifactId": ARTIFACT,
               "manifestSha256": helper.sha(manifest_bytes), "originalGateway": GATEWAY, "success": False,
               "caddyChanged": False, "oldGatewayRestarted": False}
    result_path = receipt_dir / "phone-proxy-stage-result.json"
    need(not result_path.exists(), "Proxy stage receipt exists; inspect it before retry")
    container_id = None
    syntax_name = "tadazz-phone-proxy-syntax-" + transaction
    with Path("/var/lock/tadazz-release.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            gateway = verify_gateway(ops, helper)
            need(inspect_optional(ops, NAME) is None, "Candidate proxy name is occupied; inspect ownership before retry")
            listener_free(38992)
            original_caddy = caddy_config()
            need(not caddy_contains_proxy(original_caddy), "Caddy already uses the candidate port; do not stage over live routing")
            image = ops.docker_api("GET", "/images/" + IMAGE + "/json")
            need(image["Id"] == IMAGE, "Reviewed local gateway image is unavailable")
            values = proxy_environment(gateway["Config"]["Env"], aliases)
            encoded_env = "".join(key + "=" + value + "\n" for key, value in sorted(values.items())).encode()
            # Root-owned traversal directories contain only immutable public code.
            for path in [RELEASE.parent.parent, RELEASE.parent, RELEASE]:
                ensure_directory(path, 0o755)
            ensure_directory(ENVIRONMENT.parent, 0o700)
            for name, data in contents.items(): install_file(RELEASE / name, data, 0o644, helper)
            install_file(ENVIRONMENT, encoded_env, 0o600, helper)
            helper.private_write(receipt_dir / "phone-proxy-stage-plan.private.json", {
                **receipt, "candidateName": NAME, "image": IMAGE, "releaseDirectory": str(RELEASE),
                "environmentFile": str(ENVIRONMENT), "environmentSha256": helper.sha(encoded_env)})
            labels = ["--label", "com.tadazz.release.transaction=" + transaction,
                      "--label", "com.tadazz.phone.activity.artifact=" + ARTIFACT]
            syntax = "const cp=require('child_process');for(const f of ['tada-activity-proxy.cjs','tada-activity.cjs']){const r=cp.spawnSync(process.execPath,['--check','/app/phone-gateway/'+f],{stdio:'ignore'});if(r.status!==0)process.exit(1)}"
            command(["docker", "run", "--rm", "--name", syntax_name, "--network", "none", *isolation_args(),
                     *labels, *mount_args(), IMAGE, "-e", syntax], timeout=25)
            verify_gateway(ops, helper)
            listener_free(38992)
            need(inspect_optional(ops, NAME) is None and caddy_config() == original_caddy, "Proxy/Caddy ownership changed during staging")
            try:
                created = command(["docker", "create", "--name", NAME, "--network", "host", *isolation_args(),
                    "--restart", "unless-stopped", "--log-driver", "json-file", "--log-opt", "max-size=5m", "--log-opt", "max-file=2",
                    *labels, *mount_args(), "--env-file", str(ENVIRONMENT), IMAGE, "/app/phone-gateway/tada-activity-proxy.cjs"])
                container_id = created.decode().strip()
                need(re.fullmatch(r"[a-f0-9]{64}", container_id), "New Docker identity was not acknowledged")
            except BaseException:
                candidate = inspect_optional(ops, NAME)
                if candidate is None: raise
                container_id = owned_container(candidate, transaction)["Id"]
            candidate = owned_container(ops.inspect(container_id), transaction)
            verify_created_config(candidate, image["Config"].get("Env") or [], values, transaction)
            try:
                ops.docker_api("POST", "/containers/" + container_id + "/start")
            except BaseException:
                need(owned_container(ops.inspect(container_id), transaction)["State"]["Running"], "Proxy start was not acknowledged")
            secret = values.get("TADA_PILOT_INTERNAL_SECRET") or values["TADA_PILOT_SECRET"]
            status = ready(ops, helper, container_id, transaction, secret, manifest["status"]["required"])
            verify_gateway(ops, helper)
            need(caddy_config() == original_caddy, "Caddy changed during proxy-only staging")
            receipt.update(success=True, container=container_id, image=IMAGE, status=status,
                           loopbackListenerOwned=True, syntaxQualified=True, oldGatewayUnchanged=True)
        except BaseException as error:
            receipt["failure"] = str(error)
            if container_id is not None:
                try:
                    candidate = owned_container(ops.inspect(container_id), transaction)
                    need(not caddy_contains_proxy(caddy_config()), "Candidate is now routed; retain it for operator reconciliation")
                    if candidate["State"]["Running"]:
                        ops.docker_api("POST", "/containers/" + container_id + "/stop?t=10")
                    ops.docker_api("DELETE", "/containers/" + container_id)
                    receipt["ownedFailedProxyRemoved"] = True
                except BaseException as cleanup_error:
                    receipt["cleanupFailure"] = str(cleanup_error)
            raise
        finally:
            # A timed-out transient syntax container is ours only if both labels
            # and the immutable image match. Never touch a foreign name.
            try:
                syntax = inspect_optional(ops, syntax_name)
                if syntax is not None:
                    owned_container(syntax, transaction)
                    ops.docker_api("DELETE", "/containers/" + syntax["Id"] + "?force=true")
            except BaseException:
                receipt["syntaxCleanupUnverified"] = True
            helper.private_write(result_path, receipt)
    print(json.dumps({"container": receipt["container"], "image": receipt["image"], "status": receipt["status"]}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--source-dir", required=True)
    parser.add_argument("--receipt-dir", required=True)
    parser.add_argument("--ops-helper", required=True)
    parser.add_argument("--activity-environment")
    os.umask(0o077)
    stage(parser.parse_args())
