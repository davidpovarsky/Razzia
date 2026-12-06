#!/usr/bin/python3
"""Read-only FastAGI readiness using its unit, PID and owned loopback listener.

The installed firewall intentionally rejects root TCP connections to FastAGI.
Do not connect, send an AGI handshake, read credentials or change packet rules.
"""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import time

import prepare

UNIT = "tadazz-aa-sip-fastagi.service"
ADDRESS = "127.0.0.1:3188"


def need(condition, message):
    if not condition:
        raise RuntimeError(message)


def service_snapshot(run):
    text = run(["systemctl", "show", "--property=ActiveState", "--property=SubState",
                "--property=MainPID", UNIT])
    need(len(text) <= 4096, "Unexpectedly large service metadata")
    fields = {}
    for line in text.splitlines():
        key, separator, value = line.partition("=")
        need(separator and key not in fields, "Malformed service metadata")
        fields[key] = value
    need(set(fields) == {"ActiveState", "SubState", "MainPID"}, "Service metadata fields differ")
    need(fields["ActiveState"] == "active" and fields["SubState"] == "running",
         "FastAGI unit is not active and running")
    need(re.fullmatch(r"[1-9][0-9]*", fields["MainPID"]) is not None, "FastAGI MainPID is invalid")
    return int(fields["MainPID"])


def process_identity(pid, expected_uid, proc_root=Path("/proc")):
    process = proc_root / str(pid)
    text = (process / "status").read_text()
    need(len(text) <= 65536, "Unexpectedly large process metadata")
    entries = [line.split()[1:] for line in text.splitlines() if line.startswith("Uid:")]
    need(len(entries) == 1 and len(entries[0]) == 4 and
         all(value.isdecimal() and int(value) == expected_uid for value in entries[0]),
         "FastAGI MainPID does not have the staged service UID")
    namespace = os.readlink(process / "ns/net")
    need(namespace == os.readlink(proc_root / "self/ns/net"), "FastAGI network namespace differs")
    raw = (process / "stat").read_text()
    head, delimiter, tail = raw.rpartition(") ")
    values = tail.split()
    need(delimiter and head.startswith(str(pid) + " (") and len(values) > 19 and values[19].isdecimal(),
         "FastAGI process identity metadata is malformed")
    return (pid, values[19], namespace)


def listener_owned_by(text, pid):
    need(len(text) <= 16384, "Unexpectedly large listener metadata")
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    need(len(lines) == 1, "Expected exactly one FastAGI listener")
    fields = lines[0].split(None, 5)
    need(len(fields) == 6 and fields[0] == "LISTEN" and fields[3] == ADDRESS,
         "FastAGI listener is not the exact IPv4 loopback address")
    owners = re.findall(r"\bpid=([1-9][0-9]*)\b", fields[5])
    need(bool(owners) and {int(value) for value in owners} == {pid},
         "FastAGI listener is not exclusively owned by the active MainPID")


def probe_once(expected_uid, run, proc_root=Path("/proc")):
    need(type(expected_uid) is int and expected_uid > 0, "Expected a non-root FastAGI service UID")
    pid = service_snapshot(run)
    before = process_identity(pid, expected_uid, proc_root)
    listener_owned_by(run(["ss", "-H", "-ltnp", "sport = :3188"]), pid)
    need(service_snapshot(run) == pid and process_identity(pid, expected_uid, proc_root) == before,
         "FastAGI service changed during readiness inspection")
    return {"ready": True, "unit": UNIT, "mainPid": pid, "listener": ADDRESS,
            "processUidVerified": True, "sameNetworkNamespace": True,
            "tcpConnectionAttempted": False, "productionChanged": False}


def run_command(parts, timeout):
    return subprocess.run(parts, check=True, capture_output=True, text=True, timeout=timeout).stdout


def wait_ready(expected_uid, budget=10.0, *, probe=None, clock=time.monotonic, sleep=time.sleep):
    need(type(expected_uid) is int and expected_uid > 0, "Expected a non-root FastAGI service UID")
    need(0 < budget <= 10, "Readiness budget must be greater than zero and at most ten seconds")
    probe = probe or probe_once
    deadline = clock() + budget
    last_error = "FastAGI readiness was not established"

    def run(parts):
        remaining = deadline - clock()
        need(remaining > 0, "FastAGI readiness deadline reached")
        return run_command(parts, min(1.0, remaining))

    while clock() < deadline:
        try:
            return probe(expected_uid, run)
        except (OSError, RuntimeError, subprocess.SubprocessError) as error:
            # Errors describe only service/listener metadata; no process env or credentials.
            last_error = str(error)
        remaining = deadline - clock()
        if remaining > 0:
            sleep(min(0.25, remaining))
    raise RuntimeError("FastAGI readiness not established: " + last_error)


def staged_uid(stage):
    value = json.loads(prepare.read_regular(stage / "plan.json"))
    need(value.get("sourceCommit") == prepare.SOURCE, "Staged SIP source identity differs")
    uids = value.get("serviceUids", {})
    expected = {"TADA_AA_ASTERISK_UID", "TADA_AA_ADAPTER_UID", "TADA_AA_FASTAGI_UID"}
    need(isinstance(uids, dict) and set(uids) == expected and
         all(type(uid) is int and uid > 0 for uid in uids.values()) and len(set(uids.values())) == 3,
         "Expected three distinct staged non-root service identities")
    return uids["TADA_AA_FASTAGI_UID"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage-dir", type=Path, required=True)
    parser.add_argument("--timeout", type=float, default=10.0)
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.error("Run in the authorized root deployment session to inspect listener ownership")
    try:
        print(json.dumps(wait_ready(staged_uid(args.stage_dir), args.timeout)))
    except (OSError, RuntimeError, ValueError) as error:
        parser.exit(1, str(error) + "\n")


if __name__ == "__main__":
    main()
