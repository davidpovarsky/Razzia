#!/usr/bin/env python3
"""Copy the existing pilot secret locally and create the independent AGI secret."""

import hmac
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys


def pilot_secret(container):
    serialized = subprocess.check_output(
        ["/usr/bin/docker", "inspect", "--format", "{{json .Config.Env}}", container]
    )
    environment = dict(item.split("=", 1) for item in json.loads(serialized))
    if any(environment.get(key) for key in ("TADA_ACTIVE_GAME_ID", "TADA_ACTIVE_INVITE_CODE")):
        raise SystemExit(f"{container} has a global active game override")
    value = environment.get("TADA_PILOT_SECRET", "").encode()
    if not value or value != value.strip() or any(byte < 32 for byte in value):
        raise SystemExit(f"{container} lacks a usable pilot secret")
    return value


def write(directory, name, value, uid, gid, mode):
    handle = os.open(directory / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    with os.fdopen(handle, "wb") as file:
        file.write(value + b"\n")
        os.fchown(file.fileno(), uid, gid)
        os.fchmod(file.fileno(), mode)


def main():
    app = pilot_secret("tadazz")
    legacy_gateway = pilot_secret("tadazz-phone-gateway")
    if not hmac.compare_digest(app, legacy_gateway):
        raise SystemExit("Active Tadazz and Yemot gateway pilot secrets differ")
    if sys.argv[1] == "verify":
        staged = Path(sys.argv[2]).joinpath("pilot").read_bytes().rstrip(b"\n")
        if not hmac.compare_digest(app, staged):
            raise SystemExit("Active Tadazz pilot secret changed after staging")
        return
    directory = Path(sys.argv[2])
    asterisk_gid, adapter_uid, adapter_gid = map(int, sys.argv[3:6])
    fastagi = len(sys.argv) > 6 and sys.argv[6] == "fastagi"
    token = secrets.token_urlsafe(32).encode()
    if fastagi:
        fastagi_token = secrets.token_urlsafe(32).encode()
        write(directory, "fastagi.env", b"TADA_AA_FASTAGI_TOKEN=" + fastagi_token, 0, 0, 0o400)
        write(directory, "agi", token, 0, 0, 0o400)
    else:
        write(directory, "agi", token, 0, asterisk_gid, 0o640)
    write(directory, "adapter", token, adapter_uid, adapter_gid, 0o400)
    write(directory, "pilot", app, adapter_uid, adapter_gid, 0o400)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError):
        raise SystemExit("Tadazz SIP credential setup failed")
