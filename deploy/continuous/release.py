#!/usr/bin/env python3
"""Atomically select the default Tadazz generation without stopping a backend."""

import argparse
import fcntl
import json
import os
import re
import stat
import sys
import tempfile
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


ID = re.compile(r"[a-z][a-z0-9-]{0,63}\Z")
REVISION = re.compile(r"[0-9a-f]{40}\Z")
SHA256 = re.compile(r"[0-9a-f]{64}\Z")
PROOFS = (
    "roomContinuity",
    "sessionContinuity",
    "editorAndSiteDataCompatibility",
    "compatibleSchema",
    "inFlightRequests",
    "immutableAssets",
    "singletonBackgroundJobs",
    "privateAndPhoneIngress",
)
INGRESS_ROUTES = ("phone", "sip", "privateLookup", "privateJoin", "privateCreate")


class ReleaseError(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def require(condition, message):
    if not condition:
        raise ReleaseError(message)


def positive_integer(value):
    return type(value) is int and value > 0


def slot_id(value):
    return isinstance(value, str) and ID.fullmatch(value)


def revision(value):
    return isinstance(value, str) and REVISION.fullmatch(value)


def digest(value):
    return isinstance(value, str) and SHA256.fullmatch(value)


def validate_slot(slot):
    require(isinstance(slot, dict) and revision(slot.get("revision")), "invalid slot revision")
    port = slot.get("port")
    require(type(port) is int and 1024 <= port <= 65535, "invalid loopback slot port")


def asset_path(value):
    if not isinstance(value, str) or not value.startswith("/") or value.startswith("//"):
        return False
    parsed = urlsplit(value)
    return (not parsed.scheme and not parsed.netloc and not parsed.query and not parsed.fragment
            and all(part not in (".", "..") for part in parsed.path.split("/")))


def load_object(path, operator_only=False):
    original = path.lstat()
    require(stat.S_ISREG(original.st_mode) and not original.st_mode & 0o022,
            f"unsafe operator file {path.name}")
    if operator_only:
        require(original.st_uid == os.geteuid(), f"operator must own {path.name}")
    with path.open("rb") as handle:
        current = os.fstat(handle.fileno())
        require((original.st_dev, original.st_ino) == (current.st_dev, current.st_ino),
                f"operator file changed {path.name}")
        value = json.load(handle)
    require(isinstance(value, dict), f"invalid operator file {path.name}")
    return value


def validate_state(state):
    require(state.get("schemaVersion") == 1 and positive_integer(state.get("generation")),
            "invalid routing state")
    slots = state.get("slots")
    require(isinstance(slots, dict) and state.get("defaultSlot") in slots, "missing default slot")
    ports = set()
    for name, details in slots.items():
        require(slot_id(name), "invalid slot identifier")
        validate_slot(details)
        require(details["port"] not in ports, "two generations share a port")
        ports.add(details["port"])
    for prop in ("legacySlot", "previousSlot"):
        require(state.get(prop) is None or state[prop] in slots, "retained slot absent from state")
    assets = state.get("immutableAssets", {})
    hashes = state.get("immutableAssetDigests", {})
    require(isinstance(assets, dict) and isinstance(hashes, dict) and assets.keys() == hashes.keys(),
            "asset path and digest inventories differ")
    for path, name in assets.items():
        require(asset_path(path) and name in slots and digest(hashes[path]), "invalid asset route")
    return state


def write_state(path, value):
    validate_state(value)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                     prefix=f".{path.name}.", delete=False) as handle:
        temp = Path(handle.name)
        try:
            os.fchmod(handle.fileno(), 0o640)
            json.dump(value, handle, indent=2, sort_keys=True)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)
    fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def probe(port, path, key=None):
    headers = {"Accept": "application/json"}
    if key:
        headers["X-Tadazz-Release-Key"] = key
    request = Request(f"http://127.0.0.1:{port}{path}", headers=headers)
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=5) as response:
            require(response.status == 200, f"loopback readiness failed for {path}")
            body = response.read(8 * 1024 * 1024 + 1)
    except (URLError, ConnectionError, TimeoutError) as error:
        raise ReleaseError(f"loopback readiness failed for {path}") from error
    require(len(body) <= 8 * 1024 * 1024, "probe response exceeds safety limit")
    try:
        result = json.loads(body)
    except (ValueError, UnicodeError) as error:
        raise ReleaseError(f"invalid JSON returned by {path}") from error
    require(isinstance(result, dict), f"invalid response returned by {path}")
    return result


def ready(name, slot, key, legacy=False):
    if legacy:
        require(key, "TADAZZ_RELEASE_KEY is required for the direct legacy health relay")
        info = probe(3100, "/_tadazz_deploy/legacy-health", key)
        require(info.get("status") == "ok" and info.get("generation") == name
                and info.get("revision") == slot["revision"] and info.get("port") == slot["port"],
                "legacy backend did not report healthy")
        return

    info = probe(slot["port"], "/api/health")
    require(info.get("status") == "ok", "candidate did not report healthy")
    status = probe(slot["port"], "/api/internal/activity-release/rooms", key)
    require(status.get("generation") == name and status.get("revision") == slot["revision"],
            "running backend identity differs from the qualified candidate")
    require(status.get("launchAffinity") is True, "candidate has not enabled shared room launch affinity")
    require(isinstance(status.get("rooms"), list) and type(status.get("activeRooms")) is int
            and status["activeRooms"] >= 0, "candidate lacks the per-generation room registry")


def validated_receipt(state, receipt):
    require(receipt.get("schemaVersion") == 1 and receipt.get("baseGeneration") == state["generation"],
            "receipt is for a different routing generation")
    candidate = receipt.get("candidate")
    validate_slot(candidate)
    name = candidate.get("id")
    require(slot_id(name) and name not in state["slots"], "candidate needs a new slot identifier")
    ports = {slot["port"] for slot in state["slots"].values()}
    require(candidate["port"] not in ports, "candidate would overwrite a retained backend listener")
    qualified = receipt.get("qualifiedRevisions")
    require(isinstance(qualified, list) and all(revision(item) for item in qualified)
            and set(qualified) == {slot["revision"] for slot in state["slots"].values()},
            "qualification does not cover every retained revision")
    proofs = receipt.get("proofs")
    require(isinstance(proofs, dict) and all(proofs.get(proof) is True for proof in PROOFS),
            "required release compatibility qualification is incomplete")
    ingress = receipt.get("privateIngress")
    require(isinstance(ingress, dict)
            and all(ingress.get(route) in ("room-aware-edge", "generation-routes") for route in INGRESS_ROUTES),
            "phone, SIP and private room ingress require room-aware routing evidence")
    backup = receipt.get("offsiteBackup")
    require(isinstance(backup, dict) and isinstance(backup.get("location"), str)
            and backup.get("restoreVerified") is True and digest(backup.get("sha256"))
            and backup.get("baseGeneration") == state["generation"]
            and backup.get("revision") == state["slots"][state["defaultSlot"]]["revision"],
            "a restore-verified off-host backup receipt is required")
    target = urlsplit(backup["location"])
    expected = os.environ.get("TADAZZ_BACKUP_HOST")
    require(expected and expected.lower() not in ("127.0.0.1", "localhost", "::1")
            and target.scheme == "ssh" and target.hostname == expected.lower() and target.path not in ("", "/"),
            "backup receipt does not identify the approved external server")
    assets = receipt.get("immutableAssets")
    require(isinstance(assets, dict), "candidate immutable asset inventory is missing")
    for path, checksum in assets.items():
        require(asset_path(path) and digest(checksum), "candidate immutable asset inventory is invalid")
        old = state["immutableAssetDigests"].get(path)
        require(not old or old == checksum, "candidate changes a retained immutable asset URL")
    return name, {"revision": candidate["revision"], "port": candidate["port"]}, assets


def promotion(state, args, key):
    require(key, "TADAZZ_RELEASE_KEY is required")
    receipt = load_object(args.receipt, operator_only=True)
    name, candidate, assets = validated_receipt(state, receipt)
    ready(name, candidate, key)
    next_state = {
        **state, "generation": state["generation"] + 1,
        "defaultSlot": name, "previousSlot": state["defaultSlot"],
        "slots": {**state["slots"], name: candidate},
        "immutableAssets": dict(state["immutableAssets"]),
        "immutableAssetDigests": dict(state["immutableAssetDigests"]),
    }
    for path, checksum in assets.items():
        next_state["immutableAssets"].setdefault(path, name)
        next_state["immutableAssetDigests"].setdefault(path, checksum)
    return next_state


def rollback(state, key):
    require(key, "TADAZZ_RELEASE_KEY is required")
    prior = state.get("previousSlot")
    require(prior is not None, "no previous slot is available")
    ready(prior, state["slots"][prior], key, legacy=prior == state.get("legacySlot"))
    return {**state, "generation": state["generation"] + 1, "defaultSlot": prior,
            "previousSlot": state["defaultSlot"]}


def initialize(args):
    paths = load_object(args.assets, operator_only=True) if args.assets else {}
    require(all(asset_path(path) and digest(checksum) for path, checksum in paths.items()),
            "initial immutable asset inventory is invalid")
    return {
        "schemaVersion": 1, "generation": 1, "defaultSlot": args.slot, "previousSlot": None,
        "legacySlot": args.slot if args.legacy else None,
        "slots": {args.slot: {"revision": args.revision, "port": args.port}},
        "immutableAssets": {path: args.slot for path in paths}, "immutableAssetDigests": paths,
    }


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    ops = parser.add_subparsers(dest="operation", required=True)
    for name in ("initialize", "preflight", "promote", "rollback", "status"):
        command = ops.add_parser(name)
        command.add_argument("--state", required=True, type=Path)
        if name == "initialize":
            command.add_argument("--slot", required=True)
            command.add_argument("--revision", required=True)
            command.add_argument("--port", required=True, type=int)
            command.add_argument("--assets", type=Path)
            command.add_argument("--legacy", action="store_true")
        if name in ("preflight", "promote"):
            command.add_argument("--receipt", required=True, type=Path)
    return parser.parse_args()


def main():
    args = arguments()
    path = args.state.absolute()
    state_dir = path.parent.lstat()
    require(stat.S_ISDIR(state_dir.st_mode) and not state_dir.st_mode & 0o022,
            "routing state requires a protected directory")
    require(state_dir.st_uid == os.geteuid(), "routing state directory must belong to the release operator")
    lock_path = path.with_name(path.name + ".lock")
    fd = os.open(lock_path, os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if args.operation == "initialize":
            require(not path.exists() and not path.is_symlink(), "routing state already exists")
            state = initialize(args)
        else:
            state = validate_state(load_object(path, operator_only=True))
            if args.operation == "status":
                print(json.dumps(state, sort_keys=True))
                return
            if args.operation == "preflight":
                name, slot, _ = validated_receipt(state, load_object(args.receipt, operator_only=True))
                print(json.dumps({"generation": state["generation"], "candidate": {"id": name, **slot}}))
                return
            key = os.environ.get("TADAZZ_RELEASE_KEY")
            state = promotion(state, args, key) if args.operation == "promote" else rollback(state, key)
        write_state(path, state)
        print(json.dumps({"generation": state["generation"], "defaultSlot": state["defaultSlot"]}))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ReleaseError, ValueError) as exc:
        print(f"Tadazz release refused. {exc}", file=sys.stderr)
        sys.exit(1)
