#!/usr/bin/python3
"""Stage a reviewed SIP security update without changing installed files/services."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat

SOURCE = "84a08c37a66f39f34ba2131d567a1cb465725819"
BASE = "0ddde67487472ae2d45b3ed3f94009d72da1b1ef"
TARGETS = {
    "gateway": "/usr/share/asterisk/agi-bin/tadazz-aa-fastagi.py",
    "dialplan": "/etc/tadazz-aa-sip/asterisk/extensions.conf",
    "firewall": "/opt/tadazz-aa-sip/firewall",
}
DEPENDENCIES = {
    "classic": "/usr/share/asterisk/agi-bin/tadazz-aa-sip.agi",
    "host": "/etc/tadazz-aa-sip/host.env",
    "managed": "/opt/tadazz-aa-sip/managed",
    "asterisk_config": "/etc/tadazz-aa-sip/asterisk/asterisk.conf",
    "modules": "/etc/tadazz-aa-sip/asterisk/modules.conf",
    "pjsip": "/etc/tadazz-aa-sip/asterisk/pjsip.conf",
    "rtp": "/etc/tadazz-aa-sip/asterisk/rtp.conf",
}
KEYS = ["/etc/tadazz-aa-sip/keys/" + name for name in ("fastagi.env", "agi", "adapter", "pilot")]
ENV_EXPRESSION = b"$" + b"{ENV(TADA_AA_FASTAGI_TOKEN)}"
OLD_AGI = b"AGI(agi://127.0.0.1:3188/tadazz-aa-sip," + ENV_EXPRESSION + b")"
NEW_AGI = b"AGI(agi://127.0.0.1:3188/tadazz-aa-sip)"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def metadata(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode):
        raise ValueError("Expected a regular file: " + str(path))
    return {"uid": info.st_uid, "gid": info.st_gid, "mode": stat.S_IMODE(info.st_mode),
            "device": info.st_dev, "inode": info.st_ino, "size": info.st_size,
            "mtime_ns": info.st_mtime_ns}


def read_regular(path, maximum=262144):
    before = metadata(path)
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(descriptor, "rb") as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_ino != before["inode"]
                or info.st_dev != before["device"]):
            raise ValueError("File changed while reading: " + str(path))
        data = stream.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError("Unexpectedly large file: " + str(path))
    return data


def installed(root, path):
    return root / path.lstrip("/")


def transform_dialplan(data):
    if data.count(OLD_AGI) == 1 and data.count(NEW_AGI) == 0:
        result = data.replace(OLD_AGI, NEW_AGI, 1)
    elif data.count(OLD_AGI) == 0 and data.count(NEW_AGI) == 1:
        result = data
    else:
        raise ValueError("Expected exactly one known FastAGI application")
    if ENV_EXPRESSION in result:
        raise ValueError("Another credential interpolation requires review")
    return result


def read_manifest(bundle):
    manifest = json.loads(read_regular(bundle / "manifest.json"))
    if manifest.get("sourceCommit") != SOURCE or manifest.get("baselineCommit") != BASE:
        raise ValueError("This preparer is pinned to the reviewed SIP source")
    if set(manifest["payload"]) != {"gateway", "firewall"}:
        raise ValueError("Unexpected payload scope")
    return manifest


def private_write(path, data):
    descriptor = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(descriptor, "wb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())


def prepare(bundle, stage, root=Path("/")):
    if stage.exists() or stage.is_symlink():
        raise ValueError("Staging path already exists")
    manifest = read_manifest(bundle)
    before, dependencies, key_metadata = {}, {}, {}
    original, replacement = {}, {}
    for name, target in TARGETS.items():
        path = installed(root, target)
        data = read_regular(path)
        info = metadata(path)
        if info["uid"] != os.geteuid() or info["mode"] & 0o022:
            raise ValueError("Installed source ownership/mode requires review: " + target)
        before[name] = {**info, "sha256": digest(data), "target": target}
        original[name] = data
        if name == "dialplan":
            replacement[name] = transform_dialplan(data)
        else:
            pin = manifest["payload"][name]
            if digest(data) not in (pin["beforeSha256"], pin["sha256"]):
                raise ValueError("Unknown installed baseline: " + target)
            replacement[name] = read_regular(bundle / "payload" / name)
            if digest(replacement[name]) != pin["sha256"]:
                raise ValueError("Payload checksum mismatch: " + name)

    for name, target in DEPENDENCIES.items():
        data = read_regular(installed(root, target))
        dependencies[name] = {"target": target, "sha256": digest(data)}
        if name == "classic" and digest(data) != manifest["classicSha256"]:
            raise ValueError("Unknown classic AGI dependency")
        if name == "managed" and b"fastagi" not in data.splitlines():
            raise ValueError("Existing deployment is not FastAGI")
        if name == "modules" and b"require => func_env.so" not in data.splitlines():
            raise ValueError("Existing FastAGI ENV module is not configured")

    host = {}
    for line in read_regular(installed(root, DEPENDENCIES["host"])).decode("ascii").splitlines():
        name, separator, value = line.partition("=")
        if separator:
            if name in host:
                raise ValueError("Duplicate host setting")
            host[name] = value
    uids = {name: int(host[name]) for name in
            ("TADA_AA_ASTERISK_UID", "TADA_AA_ADAPTER_UID", "TADA_AA_FASTAGI_UID")}
    if min(uids.values()) <= 0 or len(set(uids.values())) != 3:
        raise ValueError("Expected three distinct non-root service identities")
    # Only metadata is recorded. Credential contents are never opened or copied.
    for target in KEYS:
        key_metadata[target] = metadata(installed(root, target))

    stage.mkdir(mode=0o700)
    (stage / "before").mkdir(mode=0o700)
    (stage / "after").mkdir(mode=0o700)
    for name in TARGETS:
        private_write(stage / "before" / name, original[name])
        private_write(stage / "after" / name, replacement[name])
    plan = {"sourceCommit": SOURCE, "baselineCommit": BASE, "before": before,
            "afterSha256": {name: digest(data) for name, data in replacement.items()},
            "dependencies": dependencies, "credentialMetadata": key_metadata, "serviceUids": uids}
    private_write(stage / "plan.json", (json.dumps(plan, indent=2) + "\n").encode())
    return plan


def verify(stage, expected, root=Path("/")):
    plan = json.loads(read_regular(stage / "plan.json"))
    if plan.get("sourceCommit") != SOURCE or set(plan["before"]) != set(TARGETS):
        raise ValueError("Unexpected staged update scope")
    if set(plan["dependencies"]) != set(DEPENDENCIES) or set(plan["credentialMetadata"]) != set(KEYS):
        raise ValueError("Unexpected dependency scope")
    for name, target in TARGETS.items():
        saved = plan["before"][name]
        if saved["target"] != target:
            raise ValueError("Unexpected installed target")
        for variant in ("before", "after"):
            expected_hash = saved["sha256"] if variant == "before" else plan["afterSha256"][name]
            if digest(read_regular(stage / variant / name)) != expected_hash:
                raise ValueError("Staged file checksum mismatch: " + name)
        actual = installed(root, target)
        expected_hash = saved["sha256"] if expected == "before" else plan["afterSha256"][name]
        if digest(read_regular(actual)) != expected_hash:
            raise ValueError("Installed file drift: " + target)
        info = metadata(actual)
        if any(info[field] != saved[field] for field in ("uid", "gid", "mode")):
            raise ValueError("Installed permissions changed: " + target)
    for name, target in DEPENDENCIES.items():
        saved = plan["dependencies"][name]
        if saved["target"] != target or digest(read_regular(installed(root, target))) != saved["sha256"]:
            raise ValueError("Dependency drift: " + target)
    for target in KEYS:
        if metadata(installed(root, target)) != plan["credentialMetadata"][target]:
            raise ValueError("Credential metadata changed; inspect without printing values")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    create = sub.add_parser("prepare")
    create.add_argument("--stage-dir", type=Path, required=True)
    check = sub.add_parser("verify")
    check.add_argument("--stage-dir", type=Path, required=True)
    check.add_argument("--expected", choices=("before", "after"), required=True)
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.error("Run on the authorized deployment host as root")
    try:
        if args.action == "prepare":
            plan = prepare(Path(__file__).resolve().parent, args.stage_dir)
            print(json.dumps({"prepared": True, "sourceCommit": SOURCE,
                              "targetCount": len(plan["before"]), "stageDir": str(args.stage_dir)}))
        else:
            verify(args.stage_dir, args.expected)
            print(json.dumps({"verified": args.expected, "sourceCommit": SOURCE}))
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, str(error) + "\n")


if __name__ == "__main__":
    main()
