#!/usr/bin/env python3
"""Deliberate checkout fault controls. Requires an isolated quality git worktree."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import subprocess
import time

root = Path.cwd().resolve()
if os.environ.get("TQL_CHECKOUT_MUTATIONS") != "1":
    raise SystemExit("Set TQL_CHECKOUT_MUTATIONS=1 only in the isolated quality worktree.")
branch = subprocess.check_output(["git", "branch", "--show-current"], text=True).strip()
if not branch.startswith("quality/") or not (root / ".git").is_file():
    raise SystemExit("This control requires a separate quality/* worktree; never run on production.")
out = root / ".tql-evidence"
out.mkdir(exist_ok=True)
paths = [
    "extensions/src/server/billing/stripe/service.ts",
    "extensions/src/server/billing/creem/service.ts",
    "extensions/src/server/billing/checkout-recovery.ts",
]
if subprocess.check_output(["git", "status", "--porcelain", "--", *paths], text=True):
    raise SystemExit("Mutation targets must match the committed source.")
original = {path: (root / path).read_bytes() for path in paths}
digest = lambda value: hashlib.sha256(value).hexdigest()
mutations = [
    {
        "id": "stripe-wrong-intent",
        "path": paths[0],
        "old": '    if (session.client_reference_id !== id) {\n      throw new BillingError("invalidEvent", 400)\n    }\n\n',
        "new": "",
        "test": "TQL-02-RESPONSE-BINDING-stripe",
    },
    {
        "id": "creem-repriced-retry",
        "path": paths[1],
        "old": "        product.price !== price.amountMinor ||\n",
        "new": "",
        "test": "TQL-02-PRICE-DRIFT-creem",
    },
    {
        "id": "expired-idempotency-window",
        "path": paths[2],
        "old": "      age >= replayWindowMs\n",
        "new": "      false\n",
        "test": "TQL-02-GUARD-stripe-aged",
    },
]
receipt = {
    "source_sha": subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
    "started_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "worktree": str(root),
    "provider_layer": "Synthetic provider only; original loopback HTTP and billing code",
    "source_hashes": {path: digest(data) for path, data in original.items()},
    "mutations": [],
}
try:
    for mutation in mutations:
        path = root / mutation["path"]
        text = original[mutation["path"]].decode()
        if text.count(mutation["old"]) != 1:
            raise RuntimeError("Mutation anchor must match exactly once: " + mutation["id"])
        path.write_text(text.replace(mutation["old"], mutation["new"], 1))
        label = "checkout-mutation-" + mutation["id"]
        command = [
            "node", "node_modules/vitest/vitest.mjs", "run",
            "packages/socket/src/api/tql-checkout-recovery.test.ts",
            "--maxWorkers", "1", "--testNamePattern", mutation["test"],
            "--reporter=json", "--outputFile", str(out / (label + ".json")),
        ]
        started = time.time()
        try:
            result = subprocess.run(command, capture_output=True, text=True, timeout=100)
            (out / (label + ".log")).write_text(result.stdout + result.stderr)
            data = json.loads((out / (label + ".json")).read_text())
            failures = [
                item for test in data.get("testResults", [])
                for item in test.get("assertionResults", [])
                if item.get("status") == "failed"
            ]
            detected = result.returncode != 0 and len(failures) == 1 and mutation["test"] in failures[0]["fullName"]
            receipt["mutations"].append({
                "id": mutation["id"], "path": mutation["path"], "test_pattern": mutation["test"],
                "command": command, "exit_code": result.returncode,
                "seconds": time.time() - started, "detected": detected,
                "failed_tests": [item["fullName"] for item in failures],
                "mutated_sha256": digest(path.read_bytes()),
                "receipt": label + ".json",
            })
            print(mutation["id"], "DETECTED" if detected else "NOT DETECTED", flush=True)
            if not detected:
                raise RuntimeError("Critical fault control did not fail as expected.")
        finally:
            path.write_bytes(original[mutation["path"]])
finally:
    for path, data in original.items():
        (root / path).write_bytes(data)
    receipt["restored_hashes"] = {path: digest((root / path).read_bytes()) for path in paths}
    receipt["restored_exactly"] = receipt["restored_hashes"] == receipt["source_hashes"]
    (out / "checkout-mutation-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    if not receipt["restored_exactly"]:
        raise RuntimeError("Critical: original source restoration was not byte-exact.")

label = "checkout-restored-final"
command = [
    "node", "node_modules/vitest/vitest.mjs", "run",
    "packages/socket/src/api/tql-checkout-recovery.test.ts",
    "--maxWorkers", "1", "--reporter=json",
    "--outputFile", str(out / (label + ".json")),
]
result = subprocess.run(command, capture_output=True, text=True, timeout=100)
(out / (label + ".log")).write_text(result.stdout + result.stderr)
data = json.loads((out / (label + ".json")).read_text())
receipt["restored_suite"] = {
    "command": command, "exit_code": result.returncode,
    "passed": data.get("numPassedTests"), "failed": data.get("numFailedTests"),
    "receipt": label + ".json",
}
(out / "checkout-mutation-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
print("restored", receipt["restored_suite"], flush=True)
raise SystemExit(result.returncode)
