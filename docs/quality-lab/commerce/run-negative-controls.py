#!/usr/bin/env python3
"""Exercise known faults only in an explicitly authorized isolated quality worktree.

Run from the repository root:
  TQL_ALLOW_ISOLATED_MUTATION=1 python3 docs/quality-lab/commerce/run-negative-controls.py

Every source file is restored in finally and its SHA256 compared. Timeouts and
setup failures are never accepted as detection. Real external calls are absent:
the selected Vitest fixture owns temporary storage and loopback HTTP/Socket.IO.
"""
import datetime
import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess
import sys

root = Path.cwd()
if os.environ.get("TQL_ALLOW_ISOLATED_MUTATION") != "1":
    raise SystemExit("Explicit isolated mutation authorization is required")
branch = subprocess.check_output(["git", "branch", "--show-current"], text=True).strip()
if not (root / ".git").is_file() or not branch.startswith("quality/"):
    raise SystemExit("Refusing to mutate outside a separate quality/ worktree")
head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
evidence = root / ".tql-evidence"
evidence.mkdir(exist_ok=True)
test_file = "packages/socket/src/api/tql-commercial-licence.test.ts"
mutations = [
    {
        "id": "zero-minute-gating",
        "file": "extensions/src/server/billing/phone-meter.ts",
        "before": "const unlimited = isEventLicence(game.plan_id)",
        "after": "const unlimited = false",
        "test": "TQL-03-NATIVE-20",
        "expected": "First phone admission to a paid unlimited licence is rejected",
    },
    {
        "id": "cross-quiz-entitlement",
        "file": "extensions/src/server/billing/entitlements.ts",
        "before": "Boolean(quizId && g.sourceQuizId === quizId)",
        "after": "Boolean(quizId)",
        "test": "TQL-03-ISOLATION",
        "expected": "Copied saved quiz wrongly creates a room with HTTP201 instead of400",
    },
    {
        "id": "participant-cap-plus-one",
        "file": "extensions/src/server/billing/entitlements.ts",
        "before": "this.count(gameId) >= game.participants",
        "after": "this.count(gameId) > game.participants",
        "test": "TQL-03-NATIVE-20",
        "expected": "The first participant beyond the purchased mixed cap is wrongly admitted",
    },
    {
        "id": "rejected-call-marked-ended",
        "file": "packages/socket/src/services/billing.ts",
        "before": "cancelPhoneCallReservation(billing.database, gameId, callId)",
        "after": "endPhoneCall(billing.database, gameId, callId)",
        "test": "TQL-04-RETRY",
        "expected": "A corrected retry on the same still-connected provider call is rejected",
    },
]
records = []

def digest(data):
    return hashlib.sha256(data).hexdigest()

def run(label, selected=None):
    report = evidence / (label + ".json")
    command = [
        "node", "node_modules/vitest/vitest.mjs", "run", test_file,
        "--maxWorkers", "1", "--reporter=json", "--outputFile", str(report),
    ]
    if selected:
        command.extend(["-t", selected])
    started = datetime.datetime.now(datetime.timezone.utc).isoformat()
    with (evidence / (label + ".log")).open("w") as log:
        process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            code = process.wait(timeout=120)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait()
            code = 124
    result = json.loads(report.read_text()) if report.exists() else {}
    failures = [
        {"title": item.get("fullName"), "messages": item.get("failureMessages", [])}
        for suite in result.get("testResults", [])
        for item in suite.get("assertionResults", [])
        if item.get("status") == "failed"
    ]
    return {
        "command": command, "started_utc": started,
        "finished_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "exit_code": code, "failures": failures,
        "tests": {key: result.get(key) for key in (
            "numTotalTests", "numPassedTests", "numFailedTests", "numPendingTests", "success"
        )},
    }

for mutation in mutations:
    path = root / mutation["file"]
    subprocess.run(["git", "diff", "--exit-code", "HEAD", "--", mutation["file"]], check=True, stdout=subprocess.DEVNULL)
    original = path.read_bytes()
    text = original.decode()
    occurrences = text.count(mutation["before"])
    if occurrences != (2 if mutation["id"] == "rejected-call-marked-ended" else 1):
        raise SystemExit("Source no longer matches the reviewed fault insertion: " + mutation["id"])
    changed = text.replace(mutation["before"], mutation["after"]).encode()
    record = {**mutation, "base_sha": head, "original_sha256": digest(original), "mutated_sha256": digest(changed)}
    try:
        path.write_bytes(changed)
        record.update(run("mutation-" + mutation["id"], mutation["test"]))
        record["detected"] = (
            record["exit_code"] == 1
            and len(record["failures"]) == 1
            and mutation["test"] in record["failures"][0]["title"]
        )
    finally:
        path.write_bytes(original)
        record["restored_sha256"] = digest(path.read_bytes())
        record["restored_exactly"] = record["restored_sha256"] == record["original_sha256"]
        records.append(record)
        (evidence / "mutation-receipt.json").write_text(json.dumps(records, indent=2) + "\n")
    print(json.dumps({"id": record["id"], "detected": record.get("detected"), "restored": record["restored_exactly"]}), flush=True)

final = {"id": "restored-normal-source", "base_sha": head, **run("mutation-restored-normal")}
records.append(final)
(evidence / "mutation-receipt.json").write_text(json.dumps(records, indent=2) + "\n")
success = all(record.get("detected") and record.get("restored_exactly") for record in records[:-1]) and final["exit_code"] == 0
print(json.dumps({"complete": True, "all_faults_detected_and_source_restored": success, "normal_tests": final["tests"]}), flush=True)
sys.exit(0 if success else 1)
