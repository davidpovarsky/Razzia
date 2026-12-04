#!/usr/bin/env python3
"""Guarded repair of the observed, fixture-only account WAL split.

The upgrade operator calls prepare after its owned native admission flag and
full TCP drain, then repair_stopped after the exact old container is stopped.
No live database is replaced, checkpointed, relinked or restored. A divergence
in any non-fixture source row aborts for separate review.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import struct
import subprocess
import sys
import time

sys.dont_write_bytecode = True
FIXTURE_HELPER_SHA = "d8b82e6bad9e556cdfa8694aa97938da40a2ae403400da2d52bf53ce57d180df"
ACCOUNT_COLUMNS = ("id", "email", "salt", "hash", "verified_at", "created_at", "disabled")
QA_IDS = ("f29cae0c-7a1b-4c6e-9f1d-20ae630b9d42", "2adf83a9-077e-41d6-a617-c6c6db9d8406")


def need(condition, message):
    if not condition:
        raise RuntimeError(message)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      default=lambda value: {"blob": value.hex()} if isinstance(value, bytes) else str(value)).encode()


def sha(value):
    return hashlib.sha256(value).hexdigest()


def create_private(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as handle:
        handle.write(value if isinstance(value, bytes) else canonical(value))
        handle.flush()
        os.fsync(handle.fileno())


def private_directory(path):
    path = Path(path)
    info = path.lstat()
    need(stat.S_ISDIR(info.st_mode) and not path.is_symlink() and info.st_uid == os.geteuid()
         and stat.S_IMODE(info.st_mode) == 0o700, "Recovery directory must be owned and private")
    return path.resolve(strict=True)


def empty_named_evidence(wal, shm):
    """Only the initialized zero-frame index reproduced by a read-only opener.

    A read-only last connection can leave an empty WAL/SHM pair (SQLite WAL
    format section 1.4). This is not permission to ignore another generation's
    commits: every byte must equal the canonical, native-endian empty index.
    """
    need(type(wal) is bytes and type(shm) is bytes and wal == b"" and len(shm) == 32768,
         "Named WAL generation is not the proven empty pair")
    order = "<" if sys.byteorder == "little" else ">"
    header = bytearray(48)
    struct.pack_into(order + "I", header, 0, 3007000)
    header[12] = 1  # isInit; all generation, page, frame, salt fields stay zero.
    a = b = 0
    for x, y in struct.iter_unpack(order + "II", header[:40]):
        a = (a + x + b) & 0xffffffff
        b = (b + y + a) & 0xffffffff
    struct.pack_into(order + "II", header, 40, a, b)
    expected = bytearray(32768)
    expected[:48] = expected[48:96] = header
    struct.pack_into(order + "5I", expected, 100, 0, *([0xffffffff] * 4))
    need(shm == bytes(expected), "Named SHM is not the validated initialized zero-frame index")
    return {"mode": "empty_readonly", "walBytes": 0, "shmBytes": len(shm),
            "walSha256": sha(wal), "shmSha256": sha(shm), "formatVersion": 3007000,
            "committedFrames": 0, "databasePages": 0, "backfilledFrames": 0,
            "dualShmHeadersVerified": True, "zeroFrameIndexVerified": True}


def no_external_named_access(identities, *, proc_root=Path("/proc")):
    """Metadata only; never open SQLite or any live source through SQLite."""
    identities = set(identities)
    if not identities:
        return
    for process in proc_root.iterdir():
        if not process.name.isdigit() or int(process.name) == os.getpid():
            continue
        try:
            entries = list((process / "fd").iterdir())
        except FileNotFoundError:
            continue
        except OSError:
            raise RuntimeError("Named sidecar process ownership is unavailable") from None
        for entry in entries:
            try:
                info = entry.stat()
            except FileNotFoundError:
                continue
            except OSError:
                raise RuntimeError("Named sidecar descriptor ownership is unavailable") from None
            need((info.st_dev, info.st_ino) not in identities, "An external process holds a named source sidecar")
    devices = {(os.major(dev), os.minor(dev), inode) for dev, inode in identities}
    for line in (proc_root / "locks").read_text().splitlines():
        matches = re.findall(r"\b([0-9a-fA-F]+):([0-9a-fA-F]+):(\d+)\b", line)
        need(len(matches) == 1, "Source lock ownership is unavailable")
        major, minor, inode = matches[0]
        need((int(major, 16), int(minor, 16), int(inode)) not in devices,
             "A source lock protects the named sidecar generation")


def optional_lstat(path):
    try:
        return path.lstat()
    except FileNotFoundError:
        return None


def row_digest(row):
    return sha(canonical({key: row[key] for key in ACCOUNT_COLUMNS if key != "disabled"}))


def snapshot_connection(db, records):
    """A logical, complete schema/row comparison, omitting only owned fixtures."""
    db.row_factory = sqlite3.Row
    need(db.execute("PRAGMA integrity_check").fetchone()[0] == "ok", "Account database integrity differs")
    need(not db.execute("PRAGMA foreign_key_check").fetchone(), "Account foreign keys differ")
    ids = [record["accountId"] for record in records]
    sessions = [record["sessionId"] for record in records]
    need(tuple(ids) == QA_IDS and len(set(sessions)) == 2, "Unexpected fixture identities")
    for record in records:
        account = db.execute("SELECT * FROM accounts WHERE id=?", (record["accountId"],)).fetchone()
        need(account is not None and row_digest(account) == record["accountDigest"]
             and account["disabled"] in (0, 1), "Fixture account ownership differs")
        rows = db.execute("SELECT * FROM sessions WHERE user_id=?", (record["accountId"],)).fetchall()
        need(all(row["id"] == record["sessionId"] and row["expires_at"] == record["expiresAt"] * 1000 for row in rows),
             "An unowned fixture session exists")
        row = db.execute("SELECT user_id FROM sessions WHERE id=?", (record["sessionId"],)).fetchone()
        need(row is None or row["user_id"] == record["accountId"], "Fixture session belongs to another account")
    schema = [list(row) for row in db.execute("SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name")]
    tables = {}
    for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"):
        quoted = '"' + name.replace('"', '""') + '"'
        rows = [dict(row) for row in db.execute("SELECT * FROM " + quoted)]
        if name == "accounts":
            rows = [row for row in rows if row["id"] not in ids]
        elif name == "sessions":
            rows = [row for row in rows if row["id"] not in sessions]
        values = sorted(canonical(row).decode() for row in rows)
        tables[name] = {"rows": len(values), "sha256": sha(canonical(values))}
    return {"schemaSha256": sha(canonical(schema)), "userVersion": db.execute("PRAGMA user_version").fetchone()[0],
            "tables": tables}


def logical_snapshot(path, records):
    db = sqlite3.connect(path, timeout=5)
    try:
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN")
        value = snapshot_connection(db, records)
        fixture_state = [{"accountId": record["accountId"],
                          "disabled": db.execute("SELECT disabled FROM accounts WHERE id=?", (record["accountId"],)).fetchone()[0],
                          "ownedSessionPresent": db.execute("SELECT 1 FROM sessions WHERE id=?", (record["sessionId"],)).fetchone() is not None}
                         for record in records]
        return {"nonFixture": value, "fixtureState": fixture_state}
    finally:
        db.close()


def native_process(container):
    output = subprocess.check_output(["docker", "top", container, "-eo", "pid,comm"], text=True, timeout=10)
    found = []
    for line in output.splitlines()[1:]:
        parts = line.split()
        if len(parts) != 2 or parts[1] not in ("node", "MainThread"):
            continue
        root = Path("/proc") / parts[0]
        argv = (root / "cmdline").read_bytes().split(b"\0")[:-1]
        if argv == [b"node", b"/app/socket/index.cjs"]:
            raw = (root / "stat").read_text()
            found.append((int(parts[0]), raw[raw.rfind(")") + 2:].split()[19]))
    need(len(found) == 1, "Exact native process is not unique")
    return found[0]


class OwnedAccountWalRecovery:
    def __init__(self, *, fixture_root, recovery_root, expected_container, expected_image):
        need(os.geteuid() == 0, "Account WAL recovery requires the deployment operator")
        self.fixture_root = private_directory(fixture_root)
        self.root = private_directory(recovery_root)
        self.container, self.image = expected_container, expected_image
        helper = self.fixture_root / "production-fixture.py"
        need(sha(helper.read_bytes()) == FIXTURE_HELPER_SHA, "Original fixture helper changed")
        spec = importlib.util.spec_from_file_location("owned_account_wal_fixture", helper)
        self.fixture = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.fixture)
        raw = self.fixture.private_read(self.fixture_root / self.fixture.STATE)
        state = json.loads(raw)
        receipt = self.fixture.private_read(self.fixture_root / "deployment-result.json")
        need(state.get("schemaVersion") == 1 and state.get("state") == "revoked_unverified"
             and state.get("container") == self.container and state.get("image") == self.image
             and state.get("deploymentReceiptSha256") == sha(receipt)
             and state.get("cleanupCustomerRowsPreserved") is True, "Fixture recovery provenance differs")
        self.records = state["records"]
        need([r["accountId"] for r in self.records] == list(QA_IDS), "Only the two existing QA accounts may be repaired")
        self.state_sha = sha(raw)
        self.expected = None
        self.pinned_fds = {}
        self.named_fds = {}
        self.named_generation = None

    def close(self):
        for handles in (getattr(self, "pinned_fds", {}), getattr(self, "named_fds", {})):
            for fd in handles.values():
                os.close(fd)
        self.pinned_fds = {}
        self.named_fds = {}

    def read_named(self):
        values = {}
        for name, fd in getattr(self, "named_fds", {}).items():
            info = os.fstat(fd)
            need(stat.S_ISREG(info.st_mode) and info.st_size <= 128 * 1024 * 1024,
                 "Pinned named file is unexpected or exceeds the reviewed bound")
            values[name] = os.pread(fd, info.st_size + 1, 0)
            need(len(values[name]) == info.st_size, "Named source size changed during capture")
        return values

    def pin_named_generation(self):
        need(not getattr(self, "named_fds", {}), "Named sidecars are already pinned")
        need(optional_lstat(Path(str(self.db_path) + "-journal")) is None,
             "A source rollback journal exists; refusing recovery")
        paths = {"named.wal": Path(str(self.db_path) + "-wal"), "named.shm": Path(str(self.db_path) + "-shm")}
        infos = {name: optional_lstat(path) for name, path in paths.items()}
        self.named_fds, self.named_paths, self.named_identities = {}, paths, {}
        if all(info is None for info in infos.values()):
            self.named_generation = {"mode": "absent"}
            return self.named_generation
        need(all(info is not None for info in infos.values()), "Named source sidecars are incomplete")
        for name, path in paths.items():
            info = infos[name]
            need(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and
                 info.st_size == (0 if name == "named.wal" else 32768),
                 "Named source sidecar is not a regular bounded empty-generation file")
            fd = os.open(path, os.O_RDONLY | os.O_CLOEXEC | os.O_NOFOLLOW)
            self.named_fds[name] = fd
            opened = os.fstat(fd)
            need((opened.st_dev, opened.st_ino) == (info.st_dev, info.st_ino), "Named sidecar identity changed while pinning")
            self.named_identities[name] = {key: getattr(info, key) for key in
                ("st_dev", "st_ino", "st_size", "st_mode", "st_uid", "st_gid", "st_mtime_ns", "st_ctime_ns")}
        values = self.read_named()
        need(self.read_named() == values, "Named generation changed during stable capture")
        self.named_generation = empty_named_evidence(values["named.wal"], values["named.shm"])
        self.verify_named_generation(values=values)
        return self.named_generation

    def verify_named_generation(self, *, after_stop=False, values=None):
        need(optional_lstat(Path(str(self.db_path) + "-journal")) is None,
             "A source rollback journal appeared; refusing recovery")
        mode = self.named_generation["mode"]
        for name, path in self.named_paths.items():
            current = optional_lstat(path)
            if mode == "absent":
                need(current is None, "A new named source generation appeared")
                continue
            before = self.named_identities[name]
            pinned = os.fstat(self.named_fds[name])
            need(all(getattr(pinned, key) == before[key] for key in before if key != "st_ctime_ns"),
                 "Pinned named source generation changed")
            need(pinned.st_nlink in ((0, 1) if after_stop else (1,)), "Named source link ownership changed")
            if current is None:
                need(after_stop and pinned.st_nlink == 0, "Named source disappeared before verified stop")
            else:
                need(stat.S_ISREG(current.st_mode) and current.st_nlink == 1 and
                     all(getattr(current, key) == before[key] for key in before),
                     "Named source path identity or bytes changed")
        if mode == "absent":
            return self.named_generation
        values = self.read_named() if values is None else values
        need(self.read_named() == values, "Named generation changed during verification")
        evidence = empty_named_evidence(values["named.wal"], values["named.shm"])
        need(evidence == self.named_generation, "Named generation no longer matches its preserved evidence")
        no_external_named_access((info["st_dev"], info["st_ino"]) for info in self.named_identities.values())
        return evidence

    def read_pinned(self):
        values = {}
        for name, fd in self.pinned_fds.items():
            info = os.fstat(fd)
            need(stat.S_ISREG(info.st_mode) and info.st_size <= 128 * 1024 * 1024,
                 "Pinned source file is unexpected or exceeds the reviewed bound")
            value = os.pread(fd, info.st_size + 1, 0)
            need(len(value) == info.st_size, "Pinned source size changed while reading")
            values[name] = value
        need(set(values) == {"main.sqlite", "orphan.wal", "orphan.shm"}, "Pinned source descriptors are incomplete")
        return values

    def inspect(self, running):
        value = json.loads(subprocess.check_output(["docker", "inspect", self.container], text=True, timeout=10))[0]
        need(value["Id"] == self.container and value["Image"] == self.image
             and value["State"]["Running"] is running, "Pinned recovery container state differs")
        mounts = value["Mounts"]
        need(len(mounts) == 1 and mounts[0]["Type"] == "bind" and mounts[0]["Destination"] == "/app/config"
             and mounts[0]["RW"] is True, "Recovery configuration mount differs")
        return value

    def prepare(self, live=None, *, drain_flag):
        need(self.expected is None, "Recovery has already been prepared")
        current = self.inspect(True)
        if live is not None:
            need(current["Id"] == live["Id"] and current["Image"] == live["Image"], "Recovery caller identity differs")
        self.config = Path(current["Mounts"][0]["Source"])
        need(not self.config.is_symlink(), "Recovery configuration is linked")
        # The gate already checked authenticated native admission before its
        # NEW-TCP rules. Do not make a new HTTP request through those rules.
        need(drain_flag.path == self.config / "tadazz-release-drain.json", "Recovery drain path differs")
        drain_flag.verify()
        self.drain_flag = drain_flag
        self.db_path = self.config / "tadazz-accounts.sqlite"
        self.pid, self.start_ticks = native_process(self.container)
        fds = {}
        for entry in (Path("/proc") / str(self.pid) / "fd").iterdir():
            try:
                target = os.readlink(entry)
                if target.startswith("/app/config/tadazz-accounts.sqlite"):
                    need(target not in fds, "Duplicate native account file descriptor")
                    fds[target] = entry
            except FileNotFoundError:
                continue
        expected_paths = {"/app/config/tadazz-accounts.sqlite",
                          "/app/config/tadazz-accounts.sqlite-wal (deleted)",
                          "/app/config/tadazz-accounts.sqlite-shm (deleted)"}
        need(set(fds) == expected_paths, "Observed orphan WAL layout changed; inspect before recovery")
        self.pin_named_generation()
        info = self.db_path.lstat()
        native_info = fds["/app/config/tadazz-accounts.sqlite"].stat()
        need(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and not self.db_path.is_symlink()
             and (info.st_dev, info.st_ino) == (native_info.st_dev, native_info.st_ino), "Account database inode differs")
        self.db_identity = (info.st_dev, info.st_ino)
        capture = self.root / "account-wal-recovery-private"
        capture.mkdir(mode=0o700)
        inputs = {"main.sqlite": self.db_path, "orphan.wal": fds["/app/config/tadazz-accounts.sqlite-wal (deleted)"],
                  "orphan.shm": fds["/app/config/tadazz-accounts.sqlite-shm (deleted)"]}
        # Keep the orphan inodes alive through shutdown. A last native write
        # must remain available for post-stop verification even after PID exit.
        for name, path in inputs.items():
            self.pinned_fds[name] = os.open(path, os.O_RDONLY | os.O_CLOEXEC)
            opened, current_info = os.fstat(self.pinned_fds[name]), path.stat()
            need((opened.st_dev, opened.st_ino) == (current_info.st_dev, current_info.st_ino)
                 and (name != "main.sqlite" or (opened.st_dev, opened.st_ino) == self.db_identity)
                 and (name == "main.sqlite" or opened.st_nlink == 0), "Pinned source inode changed")
        first = self.read_pinned()
        named = self.read_named()
        fingerprints = {name: {"bytes": len(value), "sha256": sha(value)} for name, value in {**first, **named}.items()}
        need(self.read_pinned() == first, "Account files changed during stable preservation")
        self.verify_named_generation(values=named)
        for name, value in {**first, **named}.items():
            create_private(capture / name, value)
        validator_path = Path(__file__).with_name("wal-evidence.py")
        spec = importlib.util.spec_from_file_location("owned_wal_evidence", validator_path)
        validator = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(validator)
        self.validator = validator
        wal_evidence = validator.validate_wal_evidence(first["orphan.wal"], first["orphan.shm"])
        logical = {}
        for label, replay in (("disk", False), ("native", True)):
            folder = capture / label
            folder.mkdir(mode=0o700)
            target = folder / "accounts.sqlite"
            create_private(target, first["main.sqlite"])
            if replay:
                create_private(Path(str(target) + "-wal"), first["orphan.wal"][:wal_evidence["committedWalBytes"]])
            logical[label] = logical_snapshot(target, self.records)
        need(logical["disk"]["nonFixture"] == logical["native"]["nonFixture"], "Non-fixture source divergence requires separate recovery review")
        need(all(row["disabled"] == 1 and not row["ownedSessionPresent"] for row in logical["disk"]["fixtureState"]),
             "Preserved disk fixture state differs from the verified revocation")
        need(all(row["disabled"] == 0 and row["ownedSessionPresent"] for row in logical["native"]["fixtureState"]),
             "Orphan WAL did not reproduce the known native fixture state")
        drain_flag.verify()
        need(native_process(self.container) == (self.pid, self.start_ticks), "Native process changed during recovery preparation")
        need(sha(self.fixture.private_read(self.fixture_root / self.fixture.STATE)) == self.state_sha, "Fixture ownership state changed")
        self.verify_named_generation(values=named)
        self.expected = logical["disk"]["nonFixture"]
        self.prepare_receipt = {"prepared": True, "at": time.time(), "container": self.container,
            "image": self.image, "fingerprints": fingerprints, "logical": logical, "walEvidence": wal_evidence,
            "allNonFixtureTablesEqual": True, "sourceTables": len(self.expected["tables"]),
            "namedGeneration": self.named_generation, "namedIdentities": self.named_identities,
            "nativeAdmissionHeld": True, "noLiveDatabaseConnectionOpened": True, "orphanWalReplayVerified": True}
        create_private(self.root / "account-wal-prepared.private.json", self.prepare_receipt)
        return {key: self.prepare_receipt[key] for key in ("prepared", "allNonFixtureTablesEqual", "sourceTables", "nativeAdmissionHeld", "noLiveDatabaseConnectionOpened", "orphanWalReplayVerified")}

    def preserve_after_stop(self):
        """Persist and compare the final orphan state before opening live SQLite."""
        values = self.read_pinned()
        named = self.read_named()
        folder = self.root / "account-wal-after-stop-private"
        folder.mkdir(mode=0o700)
        for name, value in {**values, **named}.items():
            create_private(folder / name, value)
        second, second_named = self.read_pinned(), self.read_named()
        if second != values or second_named != named:
            changed = folder / "changed-second-read"
            changed.mkdir(mode=0o700)
            for name, value in {**second, **second_named}.items():
                create_private(changed / name, value)
        need(second == values, "Pinned source still changes after native process stopped")
        need(second_named == named, "Pinned named generation changes after native stop")
        named_evidence = self.verify_named_generation(after_stop=True, values=named)
        wal = self.validator.validate_wal_evidence(values["orphan.wal"], values["orphan.shm"]) if values["orphan.wal"] else None
        logical = {}
        for label, replay in (("disk", False), ("native", wal is not None)):
            copy_root = folder / label
            copy_root.mkdir(mode=0o700)
            path = copy_root / "accounts.sqlite"
            create_private(path, values["main.sqlite"])
            if replay:
                create_private(Path(str(path) + "-wal"), values["orphan.wal"][:wal["committedWalBytes"]])
            logical[label] = logical_snapshot(path, self.records)
        # All final native commits must be represented on disk and retain the
        # already reviewed customer view. Divergence is preserved, never reset.
        receipt = {"capturedAt": time.time(), "walEvidence": wal, "logical": logical,
                   "namedGeneration": named_evidence,
                   "fingerprints": {name: {"bytes": len(value), "sha256": sha(value)} for name, value in {**values, **named}.items()}}
        create_private(self.root / "account-wal-after-stop.private.json", receipt)
        need(logical["disk"]["nonFixture"] == logical["native"]["nonFixture"] == self.expected,
             "Final non-fixture source divergence requires separate recovery; keep maintenance held")
        self.verify_named_generation(after_stop=True, values=named)
        return {"finalOrphanStatePreserved": True, "finalNonFixtureViewsEqual": True,
                "namedGenerationPreserved": True, "namedGenerationMode": named_evidence["mode"]}

    def repair_stopped(self, live=None):
        need(self.expected is not None, "Stable recovery must be prepared before stopping")
        self.inspect(False)
        self.drain_flag.verify()
        process_stat = Path("/proc") / str(self.pid) / "stat"
        if process_stat.exists():
            raw = process_stat.read_text()
            need(raw[raw.rfind(")") + 2:].split()[19] != self.start_ticks, "Old native process is still alive")
        info = self.db_path.lstat()
        need((info.st_dev, info.st_ino) == self.db_identity and not self.db_path.is_symlink(), "Stopped database identity changed")
        need(sha(self.fixture.private_read(self.fixture_root / self.fixture.STATE)) == self.state_sha, "Fixture ownership state changed before repair")
        post_stop = self.preserve_after_stop()
        db = self.fixture.database(self.db_path)
        try:
            need(snapshot_connection(db, self.records) == self.expected, "Non-fixture rows changed at stop; refusing mutation")
            self.fixture.revoke_fixtures(db, self.records)
            need(snapshot_connection(db, self.records) == self.expected, "Non-fixture rows changed during owned revocation")
            for record in self.records:
                need(db.execute("SELECT disabled FROM accounts WHERE id=?", (record["accountId"],)).fetchone()[0] == 1,
                     "Owned QA account remains enabled")
                need(not db.execute("SELECT 1 FROM sessions WHERE user_id=?", (record["accountId"],)).fetchone(),
                     "Owned QA session remains")
        finally:
            db.close()
        receipt = {"success": True, "at": time.time(), "previousContainer": self.container,
                   "allNonFixtureTablesPreserved": True, "sourceTables": len(self.expected["tables"]),
                   "fixtureAccountsDisabled": True, "fixtureSessionsRemoved": True,
                   "databaseReplacedOrRestored": False, "oldNativeProcessStoppedBeforeMutation": True, **post_stop}
        create_private(self.root / "account-wal-repair.json", receipt)
        self.close()
        return receipt
