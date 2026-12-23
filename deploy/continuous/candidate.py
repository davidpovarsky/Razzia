#!/usr/bin/env python3
"""Prepare a qualified Tadazz instance without changing the current route."""

import argparse
import fcntl
import hashlib
import json
import os
import re
import socket
import stat
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

import release


IMAGE = re.compile(r"(?:sha256:|[a-z0-9._:/-]+@sha256:)[0-9a-f]{64}\Z")
ID = re.compile(r"[0-9a-f]{64}\Z")
CONTAINER = re.compile(r"(?:tadazz|tadazz-generation-[a-z][a-z0-9-]{0,63})\Z")
VARIABLE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*\Z")
PACKAGE = re.compile(r"[a-z][a-z0-9-]{0,63}\Z")
LIVE_BIND = "/app/config"
RUNTIME_BIND = "/run/tadazz-continuous/slot"
RESERVATIONS_BIND = "/run/tadazz-continuous/rooms"
STATE_BIND = "/run/tadazz-continuous/state"
MAINTENANCE_DB = f"{LIVE_BIND}/.tadazz-release-maintenance.sqlite"
LABEL = "io.tadazz.release.spec"


def require(condition, message):
    release.require(condition, message)


def path_field(manifest, name, directory):
    value = manifest.get(name)
    require(isinstance(value, str) and value.startswith("/") and not any(c in value for c in ",:\n"),
            f"invalid {name} path")
    path = Path(value)
    require(path.resolve(strict=True) == path, f"{name} requires a real canonical path")
    info = path.stat()
    require(stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode), f"invalid {name} type")
    return path, info


def operator_path(manifest, name, directory):
    path, info = path_field(manifest, name, directory)
    require(info.st_uid == os.geteuid() and not info.st_mode & 0o077, f"{name} must be private to the operator")
    return path


def environment(lines):
    result = {}
    for line in lines:
        if not line or line.startswith("#"):
            continue
        name, sep, value = line.partition("=")
        require(sep and VARIABLE.fullmatch(name) and name not in result and "\x00" not in value,
                "runtime environment needs unique explicit KEY=value entries")
        result[name] = value
    return result


def production_phone_lines(raw):
    lines = json.loads(raw)
    require(isinstance(lines, dict) and lines.get("il") == "+972772263533",
            "unexpected Israeli phone configuration")
    return json.dumps({**lines, "uk": "+443331124923"}, separators=(",", ":"))


def public_packages(names, current=""):
    """A release may add reviewed public designs, but never silently drop one that is live."""
    require(isinstance(names, list) and names and len(set(names)) == len(names)
            and all(isinstance(name, str) and PACKAGE.fullmatch(name) for name in names),
            "invalid public package list")
    require(set(filter(None, current.split(","))) <= set(names), "a live public package would be removed")
    return ",".join(names)


def run(args, timeout=20):
    result = subprocess.run(["docker", *args], capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        raise release.ReleaseError(f"Docker {args[0]} failed with status {result.returncode}")
    return result.stdout.strip()


def inspect(kind, item):
    result = json.loads(run([kind, "inspect", item]))
    require(isinstance(result, list) and len(result) == 1, "unexpected Docker object identity")
    return result[0]


def published_slot(container, port):
    return container["HostConfig"]["PortBindings"] == {
        "3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": str(port)}]
    }


def anchor_info(name, expected_id, port, config):
    anchor = inspect("container", name)
    require(anchor["Id"] == expected_id and anchor["State"]["Running"], "live container identity changed")
    require(anchor["HostConfig"]["NetworkMode"] in ("bridge", "default")
            and not anchor["HostConfig"]["Privileged"] and published_slot(anchor, port),
            "live container routing or isolation differs from the qualified topology")
    mounts = anchor["Mounts"]
    require(all(m["Destination"] in (LIVE_BIND, RUNTIME_BIND, RESERVATIONS_BIND, STATE_BIND) for m in mounts),
            "live container has an additional mount that needs explicit qualified provisioning")
    require(any(m["Destination"] == LIVE_BIND and m["Source"] == str(config)
                and m["Type"] == "bind" and m["RW"] for m in mounts),
            "candidate would not share the exact active production data store")
    return anchor


def writable_bind(container, target, source):
    return any(m["Destination"] == target and m["Source"] == str(source)
               and m["Type"] == "bind" and m["RW"] for m in container["Mounts"])


def verify_generation_storage(container, name, slot, plan):
    env = environment(container["Config"]["Env"])
    require(container["State"]["Running"] and published_slot(container, slot["port"]),
            "a retained generation's listener or running status differs from routing state")
    require(env.get("TADAZZ_RELEASE_GENERATION") == name
            and env.get("TADAZZ_RELEASE_REVISION") == slot["revision"]
            and env.get("TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR") == RESERVATIONS_BIND
            and env.get("TADAZZ_RELEASE_MAINTENANCE_DB") == MAINTENANCE_DB,
            "a retained generation uses a different room ownership or maintenance lease")
    require(writable_bind(container, LIVE_BIND, plan["config"])
            and writable_bind(container, RESERVATIONS_BIND, plan["reservations"])
            and writable_bind(container, RUNTIME_BIND, plan["runtime"].parent / name),
            "retained generations must share the same production and reservation stores with distinct runtime directories")


def checked_manifest(state, receipt, manifest, state_path):
    name, slot, assets = release.validated_receipt(state, receipt)
    image = manifest.get("image")
    host = manifest.get("hostname")
    anchor = manifest.get("anchorContainer")
    anchor_id = manifest.get("anchorId")
    require(manifest.get("schemaVersion") == 1 and isinstance(host, str) and bool(host),
            "invalid candidate provisioning manifest")
    require(isinstance(image, str) and IMAGE.fullmatch(image) and receipt["candidate"].get("image") == image,
            "qualified candidate receipt must pin the exact immutable Docker image")
    require(isinstance(anchor, str) and CONTAINER.fullmatch(anchor)
            and isinstance(anchor_id, str) and ID.fullmatch(anchor_id),
            "manifest must pin the exact currently serving container")
    current_name = state["defaultSlot"]
    require(anchor == "tadazz" if current_name == state.get("legacySlot")
            else anchor == "tadazz-generation-" + current_name, "manifest does not address the current default slot")
    config, _ = path_field(manifest, "liveConfig", directory=True)
    envfile = operator_path(manifest, "envFile", directory=False)
    inventory = operator_path(manifest, "immutableAssetInventory", directory=False)
    require(release.load_object(inventory, operator_only=True) == assets,
            "immutable build assets differ from the qualified receipt")
    reservations = operator_path(manifest, "reservationsDirectory", directory=True)
    slots = operator_path(manifest, "slotRuntimeRoot", directory=True)
    runtime = slots / name
    check = manifest.get("roomCheckUrl")
    require(isinstance(check, str), "shared room admission requires a stable checker URL")
    checker = urlsplit(check)
    require(checker.scheme == "https" and checker.hostname and checker.port in (None, 443)
            and checker.path == "/api/games/check"
            and not (checker.username or checker.password or checker.query or checker.fragment),
            "room checker must use the verified HTTPS ingress and exact check route")
    require(host != "tadazz-quiz-server" or checker.hostname == "tadazz.com",
            "London needs the verified Tadazz room checker")
    name_on_host = "tadazz-generation-" + name
    provisioned = {
        "CONFIG_PATH": LIVE_BIND,
        "TADAZZ_RELEASE_REVISION": slot["revision"],
        "TADAZZ_ACTIVITY_RELEASE_REVISION": slot["revision"],
        "TADAZZ_RELEASE_GENERATION": name,
        "TADAZZ_RELEASE_DRAIN_PATH": RUNTIME_BIND + "/draining.json",
        "TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR": RESERVATIONS_BIND,
        "TADAZZ_RELEASE_ROOM_CHECK_URL": check,
        "TADAZZ_RELEASE_MAINTENANCE_ROLE": "follower",
        "TADAZZ_RELEASE_MAINTENANCE_DB": MAINTENANCE_DB,
    }
    env_bytes = envfile.read_bytes()
    env = environment(env_bytes.decode("utf-8").splitlines())
    require(not any(key.startswith("TADAZZ_RELEASE_") for key in env),
            "per-generation release settings belong to the provisioning manifest")
    if host == "tadazz-quiz-server":
        provisioned["TADA_SHARED_PHONE_LINES"] = production_phone_lines(env.get("TADA_SHARED_PHONE_LINES", "{}"))
    if "publicPackages" in manifest:
        provisioned["TADAZZ_PUBLIC_PACKAGE_IDS"] = public_packages(manifest["publicPackages"])
    spec = {
        "slot": name, "revision": slot["revision"], "image": image, "port": slot["port"],
        "config": str(config), "runtime": str(runtime), "reservations": str(reservations),
        "routeDirectory": str(state_path.parent), "envSha256": hashlib.sha256(env_bytes).hexdigest(),
        "settings": provisioned,
    }
    pin = hashlib.sha256(json.dumps(spec, sort_keys=True).encode()).hexdigest()
    args = ["run", "--detach", "--pull=never", "--name", name_on_host, "--network", "bridge",
            "--restart", "unless-stopped", "--publish", f"127.0.0.1:{slot['port']}:3000",
            "--label", f"{LABEL}={pin}", "--env-file", str(envfile)]
    for host_path, container_path, mode in (
        (config, LIVE_BIND, ""), (runtime, RUNTIME_BIND, ""),
        (reservations, RESERVATIONS_BIND, ""), (state_path.parent, STATE_BIND, ",readonly"),
    ):
        args.extend(["--mount", f"type=bind,source={host_path},target={container_path}{mode}"])
    for key, value in provisioned.items():
        if env.get(key) != value:
            args.extend(["--env", f"{key}={value}"])
    args.append(image)
    return {
        "slot": slot, "id": name, "host": host, "anchor": anchor, "anchorId": anchor_id,
        "anchorPort": state["slots"][current_name]["port"], "config": config, "runtime": runtime,
        "anchorSlot": current_name, "anchorGeneration": state["slots"][current_name],
        "anchorLegacy": current_name == state.get("legacySlot"), "reservations": reservations,
        "retained": {id: item for id, item in state["slots"].items() if id != state.get("legacySlot")},
        "image": image, "env": env, "provisioned": provisioned, "dockerArgs": args,
        "name": name_on_host, "pin": pin,
    }


def execute(plan, wait_seconds):
    require(socket.gethostname() == plan["host"], "candidate preparation refused on a different host")
    key = os.environ.get("TADAZZ_RELEASE_KEY")
    require(key, "TADAZZ_RELEASE_KEY is required")
    check = [plan["anchor"], plan["anchorId"], plan["anchorPort"], plan["config"]]
    anchor = anchor_info(*check)
    for name, slot in plan["retained"].items():
        container = anchor if name == plan["anchorSlot"] else inspect("container", "tadazz-generation-" + name)
        verify_generation_storage(container, name, slot, plan)
    anchor_env = environment(anchor["Config"]["Env"])
    if "TADA_SHARED_PHONE_LINES" in plan["provisioned"]:
        require(production_phone_lines(anchor_env.get("TADA_SHARED_PHONE_LINES", "{}"))
                == plan["provisioned"]["TADA_SHARED_PHONE_LINES"], "non-UK phone configuration changed")
    if "TADAZZ_PUBLIC_PACKAGE_IDS" in plan["provisioned"]:
        public_packages(plan["provisioned"]["TADAZZ_PUBLIC_PACKAGE_IDS"].split(","),
                        anchor_env.get("TADAZZ_PUBLIC_PACKAGE_IDS", ""))
    ignore = {"PATH", *plan["provisioned"]}
    require(all(plan["env"].get(name) == value for name, value in anchor_env.items() if name not in ignore),
            "candidate runtime environment differs from active site settings")
    require(plan["env"].get("TADAZZ_ACTIVITY_OPERATOR_KEY") == key,
            "readiness credential does not match the candidate's operator key")
    release.ready(plan["anchorSlot"], plan["anchorGeneration"], key, legacy=plan["anchorLegacy"])
    image = inspect("image", plan["image"])
    require((image["Config"].get("Labels") or {}).get("org.opencontainers.image.revision")
            == plan["slot"]["revision"], "local immutable image does not have the qualified source revision")
    runtime = plan["runtime"]
    runtime.mkdir(mode=0o700, exist_ok=True)
    info = runtime.lstat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.geteuid() and not info.st_mode & 0o077
            and runtime.resolve(strict=True) == runtime, "candidate runtime directory is not private")
    require(not (runtime / "draining.json").exists(), "candidate has a stale admission drain marker")
    matches = run(["container", "ls", "-a", "--filter", "name=^/" + plan["name"] + "$", "--format", "{{.ID}}"])
    if matches:
        staged = inspect("container", plan["name"])
    else:
        container_id = run(plan["dockerArgs"], timeout=45)
        require(ID.fullmatch(container_id), "candidate did not return a precise container identity")
        staged = inspect("container", container_id)
    require((staged["Config"].get("Labels") or {}).get(LABEL) == plan["pin"] and staged["Image"] == image["Id"],
            "candidate name belongs to another immutable deployment")
    verify_generation_storage(staged, plan["id"], plan["slot"], plan)
    require(environment(staged["Config"]["Env"]).get("TADAZZ_RELEASE_MAINTENANCE_ROLE") == "follower",
            "candidate must serve as a maintenance follower during overlap")
    if "TADA_SHARED_PHONE_LINES" in plan["provisioned"]:
        require(environment(staged["Config"]["Env"]).get("TADA_SHARED_PHONE_LINES")
                == plan["provisioned"]["TADA_SHARED_PHONE_LINES"], "UK phone routing mismatch")
    deadline = time.monotonic() + wait_seconds
    while True:
        try:
            release.ready(plan["id"], plan["slot"], key)
            break
        except release.ReleaseError:
            if time.monotonic() >= deadline:
                raise
            time.sleep(1)
    after = anchor_info(*check)
    require(after["State"]["StartedAt"] == anchor["State"]["StartedAt"], "live backend restarted during preparation")
    release.ready(plan["anchorSlot"], plan["anchorGeneration"], key, legacy=plan["anchorLegacy"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", required=True, type=Path)
    parser.add_argument("--receipt", required=True, type=Path)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--execute", action="store_true")
    parser.add_argument("--startup-timeout", type=int, default=45)
    args = parser.parse_args()
    path = args.state.absolute()
    root = path.parent.lstat()
    require(stat.S_ISDIR(root.st_mode) and root.st_uid == os.geteuid() and not root.st_mode & 0o022
            and path.parent.resolve(strict=True) == path.parent,
            "routing state must be in a protected operator directory")
    require(1 <= args.startup_timeout <= 600, "invalid bounded startup timeout")
    fd = os.open(path.with_name(path.name + ".lock"), os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = release.validate_state(release.load_object(path, operator_only=True))
        receipt = release.load_object(args.receipt, operator_only=True)
        manifest = release.load_object(args.manifest, operator_only=True)
        plan = checked_manifest(state, receipt, manifest, path)
        if args.execute:
            if socket.gethostname() == "tadazz-quiz-server":
                legacy_lock = os.open("/run/lock/tadazz-mcp-deploy.lock", os.O_RDWR | os.O_NOFOLLOW)
                with os.fdopen(legacy_lock, "r+") as production:
                    fcntl.flock(production, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    execute(plan, args.startup_timeout)
            else:
                execute(plan, args.startup_timeout)
        print(json.dumps({"slot": plan["id"], "container": plan["name"],
                          "image": plan["image"], "port": plan["slot"]["port"],
                          "prepared": args.execute, "publicRouteChanged": False}, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.TimeoutExpired, release.ReleaseError) as exc:
        print(f"Tadazz candidate refused. {exc}", file=sys.stderr)
        sys.exit(1)
