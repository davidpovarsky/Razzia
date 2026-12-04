#!/usr/bin/env python3
"""Apply a digest-bound source overlay only to the inspected isolated Git worktree."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import subprocess
import tarfile


def blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()


def apply_overlay(root, archive, expected_sha):
    root = root.resolve(strict=True)
    if root.name != "tadazz-activity-intelligence-20261204-8202013c":
        raise ValueError("Use the inspected isolated Activity worktree")
    raw = archive.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected_sha:
        raise ValueError("Source archive digest differs")
    state_path = root / ".activity-overlay-state.json"
    previous = json.loads(state_path.read_text()) if state_path.exists() else {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as tar:
        members = tar.getmembers()
        for member in members:
            p = PurePosixPath(member.name)
            if not member.isfile() or p.is_absolute() or ".." in p.parts or "\\" in member.name:
                raise ValueError("Unsafe source archive entry")
        manifest = json.load(tar.extractfile("activity-overlay-manifest.json"))
        if manifest.get("format") != "tadazz-source-overlay-v1":
            raise ValueError("Unexpected source overlay")
        head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
        if head != manifest["baseRevision"]:
            raise ValueError("Isolated source HEAD changed")
        names = [entry["path"] for entry in manifest["files"]]
        if len(names) != len(set(names)) or set(m.name for m in members) != set(names + ["activity-overlay-manifest.json"]):
            raise ValueError("Source archive membership differs")
        staged = []
        for entry in manifest["files"]:
            name = entry["path"]
            if not name.startswith(("packages/", "extensions/", "docs/activity-intelligence/", "scripts/activity/", "deploy/activity/")):
                raise ValueError("Source path outside Activity integration scope")
            data = tar.extractfile(name).read()
            if len(data) != entry["bytes"] or hashlib.sha256(data).hexdigest() != entry["sha256"] or blob(data) != entry["blob"]:
                raise ValueError("Source bytes differ: " + name)
            dest = root / name
            if dest.is_symlink() or (dest.exists() and not dest.is_file()):
                raise ValueError("Unsafe source destination")
            current = blob(dest.read_bytes()) if dest.exists() else None
            if current not in {entry["baseBlob"], previous.get(name), entry["blob"]}:
                raise ValueError("Concurrent source edit preserved: " + name)
            staged.append((dest, data, entry))
        for dest, data, entry in staged:
            dest.parent.mkdir(parents=True, exist_ok=True)
            temporary = dest.with_name(dest.name + ".activity-write")
            with temporary.open("xb") as output:
                output.write(data)
            os.chmod(temporary, 0o644)
            os.replace(temporary, dest)
            previous[entry["path"]] = entry["blob"]
        temporary = state_path.with_suffix(".tmp")
        temporary.write_text(json.dumps(previous, sort_keys=True))
        os.chmod(temporary, 0o600)
        os.replace(temporary, state_path)
    print(json.dumps({"base": head, "appliedFiles": len(staged), "archiveSha256": expected_sha}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--sha256", required=True)
    args = parser.parse_args()
    apply_overlay(args.root, args.archive, args.sha256)
