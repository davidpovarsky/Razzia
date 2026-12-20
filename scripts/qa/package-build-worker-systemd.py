#!/usr/bin/env python3
"""Bounded, networkless package builder for isolated Linux development QA.

This is a transient service, not a production worker or an installed timer.
Only the selected source tree and one synthetic package enter the private root.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
import uuid


def sha(data):
    return hashlib.sha256(data).hexdigest()


def run_job(source, job):
    with tempfile.TemporaryDirectory(prefix="tadazz-parity-builder-") as tmp:
        area = Path(tmp)
        area.chmod(0o755)
        root = area / "root"
        root.mkdir(mode=0o755)
        for name in ["usr", "etc", "tmp", "dev", "proc", "cleanup", "input", "output"]:
            (root / name).mkdir()
        for name in ["bin", "sbin", "lib", "lib64"]:
            (root / name).symlink_to("usr/" + name)
        incoming = area / "input"
        incoming.mkdir(mode=0o755)
        package = job / "source.tadazz"
        if package.is_symlink() or not package.is_file():
            raise RuntimeError("Invalid synthetic package input")
        package_bytes = package.read_bytes()
        (incoming / "source.tadazz").write_bytes(package_bytes)
        (incoming / "source.tadazz").chmod(0o444)
        output = area / "output"
        output.mkdir(mode=0o755)
        os.chown(output, 65534, 65534)
        readonly = ["/usr", "/etc/alternatives", "/etc/ld.so.cache", f"{incoming}:/input", f"{Path(shutil.which('node')).resolve()}:/node"]
        source_paths = [
            "package.json", "tsconfig.json", "node_modules",
            "extensions/package.json", "extensions/tsconfig.json",
            "extensions/node_modules", "extensions/src", "extensions/game-templates",
            "extensions/qa/package-builder.ts", "extensions/qa/package-media-probe.ts",
            "packages/common", "packages/web/package.json", "packages/web/node_modules",
            "packages/web/src/locales",
        ]
        for relative in source_paths:
            item = source / relative
            if item.exists():
                readonly.append(f"{item}:/cleanup/{relative}")
        unit = "tadazz-parity-build-" + uuid.uuid4().hex
        properties = [
            f"RootDirectory={root}", "WorkingDirectory=/cleanup",
            "BindReadOnlyPaths=" + " ".join(readonly), f"BindPaths={output}:/output",
            "PrivateNetwork=yes", "PrivateDevices=yes", "MountAPIVFS=yes",
            "NoNewPrivileges=yes", "CapabilityBoundingSet=", "User=nobody",
            "Group=nogroup", "ProtectSystem=strict", "ProtectHome=yes",
            "ReadWritePaths=/output /tmp", "RestrictSUIDSGID=yes",
            "RestrictAddressFamilies=AF_UNIX",
            "TemporaryFileSystem=/tmp:rw,nosuid,noexec,size=128M,mode=1777",
            "MemoryMax=768M", "TasksMax=48", "CPUQuota=100%",
            "LimitFSIZE=100000000", "RuntimeMaxSec=45", "TimeoutStopSec=3",
            "KillMode=control-group", "Environment=TADAZZ_BUILD_SANDBOX=1",
        ]
        command = ["systemd-run", "--quiet", "--wait", "--pipe", "--collect", "--unit=" + unit]
        for value in properties:
            command += ["-p", value]
        command += [
            "/node", "--import", "/cleanup/extensions/node_modules/tsx/dist/loader.mjs",
            "/cleanup/extensions/qa/package-builder.ts", "/input/source.tadazz", "/output",
        ]
        started = time.monotonic()
        try:
            result = subprocess.run(command, capture_output=True, text=True, timeout=55)
            status, diagnostic = result.returncode, (result.stdout + result.stderr)[-10000:]
        except subprocess.TimeoutExpired:
            subprocess.run(["systemctl", "stop", unit], capture_output=True, timeout=8)
            status, diagnostic = 124, "Transient sandbox exceeded its wall-clock budget"
        if not (output / "result.json").exists():
            (output / "result.json").write_text(json.dumps({
                "sourceDigest": sha(package_bytes),
                "error": "BUILD_TIMEOUT" if status == 124 else "BUILD_REJECTED",
            }))
        result_data = json.loads((output / "result.json").read_text())
        if result_data.get("sourceDigest") != sha(package_bytes):
            raise RuntimeError("Build receipt belongs to a different package")
        for name in ["bundle.json", "result.json"]:
            item = output / name
            if not item.exists():
                continue
            if item.is_symlink() or not item.is_file() or item.stat().st_size > 8_000_000:
                raise RuntimeError("Unsafe build output")
            temporary = job / (name + ".tmp")
            temporary.write_bytes(item.read_bytes())
            temporary.chmod(0o644)
            os.replace(temporary, job / name)
        proof = {
            "unit": unit, "exitCode": status, "seconds": round(time.monotonic() - started, 3),
            "sourceDigest": sha(package_bytes), "privateNetwork": True, "privateRoot": True,
            "uid": 65534, "readOnlySource": True, "memoryMax": 768 * 1024 * 1024,
            "tasksMax": 48, "runtimeMaxSeconds": 45,
            "sdkSha256": sha((source / "extensions/src/presentation/package-runtime/sdk.tsx").read_bytes()),
            "builderSha256": sha((source / "extensions/qa/package-builder.ts").read_bytes()),
            "diagnostic": diagnostic,
        }
        (job / "qa-sandbox-proof.json").write_text(json.dumps(proof, indent=2) + "\n")
        print(json.dumps({"job": job.name, **proof}), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-root", required=True, type=Path)
    parser.add_argument("--store", required=True, type=Path)
    parser.add_argument("--watch-seconds", type=int, default=0)
    args = parser.parse_args()
    if os.geteuid() != 0 or not 0 <= args.watch_seconds <= 3600:
        raise SystemExit("An authorized transient Linux QA worker is required")
    source = args.source_root.resolve(strict=True)
    if not re.fullmatch(r"/mnt/development/projects/tadazz-external-parity-[a-z0-9-]+", str(source)):
        raise SystemExit("Only the isolated parity source worktree is admitted")
    store = args.store.resolve()
    allowed = source / ".parity-evidence" / "config"
    if store != allowed / "extensions/packages":
        raise SystemExit("Only this worktree's synthetic package store is admitted")
    until = time.monotonic() + args.watch_seconds
    while True:
        if store.is_dir():
            for request in sorted(store.glob("*/jobs/*/request.json")):
                job = request.parent.resolve(strict=True)
                if store not in job.parents or request.is_symlink():
                    raise RuntimeError("Unsafe build request")
                if not (job / "result.json").exists():
                    run_job(source, job)
        if not args.watch_seconds or time.monotonic() >= until or (source / ".parity-evidence/stop-builder").exists():
            break
        time.sleep(1)


if __name__ == "__main__":
    main()
