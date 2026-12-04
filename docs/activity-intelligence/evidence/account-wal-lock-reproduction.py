#!/usr/bin/env python3
"""Exact-image synthetic control/raw-snapshot reproduction used on 2026-12-04.

Operator-only. Creates an owned temporary directory beneath the existing private
release directory, mounts only each NEW synthetic case directory into a
network-none container, and removes the owned fixtures. No production database,
runtime environment, token, account or container is opened or modified.
"""
import json
import os
from pathlib import Path
import shutil
import sqlite3
import stat
import subprocess
import tempfile
import uuid

IMAGE = "sha256:8dc65f42176b522bc5de7bdaaa74874a758480fbb6b9e70cc68257ed9767b303"
RELEASE = Path("/home/ubuntu/tadazz-activity-8202013c-r6")
NODE = r'''
const {DatabaseSync}=require('node:sqlite'),fs=require('node:fs'),rl=require('node:readline');
const file='/fixture/accounts.sqlite',variant=process.argv[1],db=new DatabaseSync(file);
db.exec("PRAGMA journal_mode=WAL;CREATE TABLE accounts(id TEXT PRIMARY KEY,disabled INTEGER);CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT);INSERT INTO accounts VALUES('customer',0)");
if(variant==='raw-all')for(const suffix of ['', '-wal', '-shm']){const fd=fs.openSync(file+suffix,'r'),buf=Buffer.alloc(fs.fstatSync(fd).size);fs.readSync(fd,buf);fs.closeSync(fd);}
const snap=()=>({sidecars:['-wal','-shm'].map(s=>fs.existsSync(file+s)),disabled:db.prepare("SELECT disabled FROM accounts WHERE id='qa'").get()?.disabled,valid:Boolean(db.prepare("SELECT 1 FROM sessions s JOIN accounts a ON a.id=s.user_id WHERE s.id='qa-session' AND a.disabled=0").get())});
console.log(JSON.stringify({ready:true,node:process.version,sqlite:process.versions.sqlite}));
const timer=setTimeout(()=>process.exit(2),15000);const input=rl.createInterface({input:process.stdin});
(async()=>{for await(const line of input){if(line==='created'||line==='revoked')console.log(JSON.stringify({stage:line,...snap()}));if(line==='close'){db.close();clearTimeout(timer);input.close();break;}}})().catch(()=>process.exit(3));
'''


def main():
    info = RELEASE.lstat()
    if os.geteuid() != 0 or not RELEASE.is_dir() or RELEASE.is_symlink() or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o700:
        raise RuntimeError("Existing root-owned private release directory required")
    root = Path(tempfile.mkdtemp(prefix="sqlite-lock-probe-", dir=RELEASE))
    root.chmod(0o700)
    results = []
    try:
        for variant in ("control", "raw-all"):
            current = root / variant
            current.mkdir(mode=0o700)
            db_path = current / "accounts.sqlite"
            name = "tadazz-owned-wal-probe-" + uuid.uuid4().hex[:12]
            args = ["docker", "run", "--rm", "-i", "--name", name, "--network", "none", "--read-only",
                    "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pids-limit", "64",
                    "--memory", "192m", "--cpus", "0.5", "--mount", "type=bind,src=" + str(current) + ",dst=/fixture",
                    "--entrypoint", "/usr/bin/node", IMAGE, "-e", NODE, variant]
            process = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            try:
                ready = json.loads(process.stdout.readline())
                if not ready.get("ready"):
                    raise RuntimeError("Synthetic native connection did not initialize")
                with sqlite3.connect(db_path) as db:
                    db.execute("INSERT INTO accounts VALUES('qa',0)")
                    db.execute("INSERT INTO sessions VALUES('qa-session','qa')")
                db.close()
                process.stdin.write("created\n")
                process.stdin.flush()
                created = json.loads(process.stdout.readline())
                with sqlite3.connect(db_path) as db:
                    db.execute("DELETE FROM sessions WHERE id='qa-session'")
                    db.execute("UPDATE accounts SET disabled=1 WHERE id='qa'")
                db.close()
                process.stdin.write("revoked\n")
                process.stdin.flush()
                revoked = json.loads(process.stdout.readline())
                with sqlite3.connect(db_path) as db:
                    fresh = {"disabled": db.execute("SELECT disabled FROM accounts WHERE id='qa'").fetchone()[0],
                             "sessions": db.execute("SELECT count(*) FROM sessions WHERE user_id='qa'").fetchone()[0]}
                db.close()
                process.stdin.write("close\n")
                process.stdin.flush()
                process.communicate(timeout=8)
                if process.returncode != 0:
                    raise RuntimeError("Synthetic container failed")
                results.append({"variant": variant, "runtime": ready, "afterCreate": created,
                                "afterRevoke": revoked, "fresh": fresh, "exit": process.returncode})
            finally:
                if process.poll() is None:
                    subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=8)
                    process.kill()
                    process.communicate(timeout=3)
        print(json.dumps({"image": IMAGE, "checks": results, "syntheticOnly": True,
                          "network": "none", "productionMounts": False}))
    finally:
        shutil.rmtree(root)
        print(json.dumps({"ownedTemporaryDirectoryRemoved": not root.exists()}))


if __name__ == "__main__":
    main()
