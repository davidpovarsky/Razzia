#!/usr/bin/env python3
"""Normal Activity upgrade from a verified, already-cleaned release.
No orphan-WAL recovery, fixture mutation or source DB replacement is permitted.
Reuse the qualified Activity operator's admission, image, rollback and route gates.
"""
from __future__ import annotations
import argparse
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import stat
import subprocess
import sys

sys.dont_write_bytecode = True

def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod

HERE = Path(__file__).resolve().parent
upgrade = load(HERE / "upgrade-activity.py", "coherent_activity_upgrade_base")
recovery = load(HERE / "recover-account-wal.py", "coherent_native_identity")
activity, need, sha = upgrade.activity, upgrade.need, upgrade.sha

def inspect(container):
    return json.loads(subprocess.check_output(["docker", "inspect", container], timeout=10))[0]

def identity(info):
    return (info.st_dev, info.st_ino)

def source_config(live):
    mounts = [m for m in live["Mounts"] if m["Destination"] == "/app/config"]
    need(len(mounts) == 1 and mounts[0]["Type"] == "bind" and mounts[0]["RW"] is True,
         "Native configuration bind mount is not uniquely writable")
    config = Path(mounts[0]["Source"])
    need(config.is_absolute() and config.is_dir() and not config.is_symlink(), "Config directory identity invalid")
    return config

def checked_fd_identity(target, entry, config):
    prefix = "/app/config/"
    need(target.startswith(prefix) and not target.endswith(" (deleted)"), "Deleted or unscoped native database descriptor")
    relative = Path(target[len(prefix):])
    need(not relative.is_absolute() and ".." not in relative.parts, "Native database path escaped configuration")
    named = config / relative
    need(named.resolve(strict=True).is_relative_to(config.resolve(strict=True)), "Native DB path escaped bind mount")
    n = named.lstat()
    opened = entry.stat()
    need(stat.S_ISREG(n.st_mode) and n.st_nlink == 1 and stat.S_ISREG(opened.st_mode) and
         opened.st_nlink == 1 and identity(n) == identity(opened), "Named and open native database inode differ")
    return str(relative), identity(n)

def native_db_identities(live, config):
    pid, started = recovery.native_process(live["Id"])
    found = {}
    for entry in (Path("/proc") / str(pid) / "fd").iterdir():
        try:
            target = os.readlink(entry)
        except FileNotFoundError:
            continue
        if target.startswith("/app/config/") and ".sqlite" in target:
            name, inode = checked_fd_identity(target, entry, config)
            need(name not in found, "Duplicate native database descriptor")
            found[name] = inode
    required = {name + suffix for name in ("tadazz-accounts.sqlite", "tadazz-billing.sqlite", "tadazz-activity.sqlite")
                for suffix in ("", "-wal", "-shm")}
    need(required <= set(found), "Expected live database descriptors missing")
    need(recovery.native_process(live["Id"]) == (pid, started), "Native process changed during DB verification")
    return found

def verify_cleaned_predecessor(root, live):
    path = recovery.private_directory(root)
    state_raw = activity.private_bytes(path / "production-fixture-state.private.json")
    receipt_raw = activity.private_bytes(path / "deployment-result.json")
    state, receipt = json.loads(state_raw), json.loads(receipt_raw)
    need(state.get("schemaVersion") == 1 and state.get("state") == "cleaned"
         and state.get("container") == live["Id"] and state.get("image") == live["Image"]
         and state.get("cleanupCustomerRowsPreserved") is True
         and state.get("deploymentReceiptSha256") == sha(receipt_raw)
         and receipt.get("success") is True and receipt.get("container") == live["Id"]
         and receipt.get("image") == live["Image"], "Predecessor cleaned-fixture provenance differs")
    return {"cleanedFixtureStateSha256": sha(state_raw), "priorDeploymentReceiptSha256": sha(receipt_raw)}

class CoherentAccountGuard:
    def __init__(self, live, config, root):
        self.live, self.config, self.root = live, config, root
        self.stop_attempted = False
        self.before = None
        self.main_inodes = {}
        self.check_running(live)

    def check_running(self, live):
        observed = inspect(live["Id"])
        need(observed["Id"] == live["Id"] and observed["Image"] == live["Image"]
             and observed["State"]["Running"] is True and source_config(observed) == self.config,
             "Native container or configuration identity changed")
        return observed

    def capture(self, live, flag, gate):
        need(gate.receipt.get("ready") is True, "Full connection gate is not ready")
        flag.verify()
        gate.zero_rooms()
        first = native_db_identities(self.check_running(live), self.config)
        paths = {str(p.relative_to(self.config)): p for p in self.config.rglob("*.sqlite")
                 if p.name not in {"tadazz-activity.sqlite", activity.GEO_NAME}}
        need({"tadazz-accounts.sqlite", "tadazz-billing.sqlite"} <= set(paths), "Expected source databases missing")
        self.before = {name: activity.table_snapshot(path) for name, path in paths.items()}
        second = native_db_identities(self.check_running(live), self.config)
        need(first == second, "Native database descriptors changed during read-only snapshot")
        self.main_inodes = {name: inode for name, inode in first.items() if name.endswith(".sqlite")}
        flag.verify()
        gate.zero_rooms()
        activity.private_write(self.root / "coherent-account-preflight.json",
            {"nativeNamedInodesVerified": True, "sourceDatabaseCount": len(paths),
             "sourceTables": sum(len(v) for v in self.before.values()), "fixtureMutation": False})
        self.stop_attempted = True

    def verify_main_inodes(self):
        for name, inode in self.main_inodes.items():
            info = (self.config / name).lstat()
            need(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and identity(info) == inode,
                 "An existing database file was replaced or unlinked")

    def establish(self, live, flag, gate, stop, snapshot):
        self.capture(live, flag, gate)
        stop()
        observed = inspect(live["Id"])
        need(observed["Id"] == live["Id"] and observed["Image"] == live["Image"]
             and observed["State"]["Running"] is False, "Original native process stop is not verified")
        self.verify_main_inodes()
        flag.verify()
        baseline = snapshot()
        need(baseline[1] == self.before, "Source rows changed across the stopped baseline; preserve maintenance")
        self.verify_main_inodes()
        flag.verify()
        return baseline, {"prepared": True, "normalCoherentUpgrade": True,
                          "allSourceRowsPreservedAcrossStop": True, "fixtureMutation": False,
                          "databaseReplacedOrRestored": False}

    def verify_candidate(self, observed):
        self.verify_main_inodes()
        current = native_db_identities(self.check_running(observed), self.config)
        # Required account/billing/activity descriptors are checked by native_db_identities.
        # An optional database may be opened lazily after startup; the named file
        # must still retain its inode, and every open descriptor must match it.
        changed = sorted(name for name, inode in self.main_inodes.items()
                         if name in current and current[name] != inode)
        need(not changed, "Candidate native database identity changed: " + ", ".join(changed))
        activity.private_write(self.root / "coherent-candidate-inodes.json",
            {"namedMainInodesPreserved": True, "openedDatabaseNames": sorted(current),
             "notYetOpenMainNames": sorted(set(self.main_inodes) - set(current))})

    def safe_pre_stop_refusal(self, live):
        if self.stop_attempted:
            return False
        try:
            self.check_running(live)
            return True
        except Exception:
            return False

    def close(self):
        pass

class CoherentUpgradeRelease(upgrade.UpgradeRelease):
    def __init__(self, root, base_helper):
        super().__init__(root, base_helper, Path(__file__))
        live = self.base.current(self.value)
        self.bindings.update({"genericUpgradeBaseSha256": sha((HERE / "upgrade-activity.py").read_bytes()),
                              **verify_cleaned_predecessor(self.plan["fixtureRoot"], live)})
        self.config = source_config(live)
        need(self.config == self.base.CONFIG_PATH, "Reviewed deployment mount differs")

    def stage(self):
        live = self.base.current(self.value)
        native_db_identities(live, self.config)
        return super().stage()

    def create_account_guard(self, live):
        verify_cleaned_predecessor(self.plan["fixtureRoot"], live)
        return CoherentAccountGuard(live, self.config, self.root)

    def establish_baseline(self, guard, live, flag, gate, stop, snapshot):
        return guard.establish(live, flag, gate, stop, snapshot)

    def safe_pre_stop_refusal(self, guard, live):
        return guard.safe_pre_stop_refusal(live)

    def verify_candidate_account_guard(self, guard, observed):
        guard.verify_candidate(observed)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=["stage", "activate", "status"])
    parser.add_argument("--release-dir", required=True)
    parser.add_argument("--base-helper", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    release = CoherentUpgradeRelease(args.release_dir, args.base_helper)
    if args.phase == "stage":
        with Path("/var/lock/tadazz-release.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            release.stage()
    elif args.phase == "activate":
        release.activate()
    else:
        release.base.status()

if __name__ == "__main__":
    main()
