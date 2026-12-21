"""Suppress the health failure signal in an isolated checkout; require red tests."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    if os.environ.get("TQL_MUTATION_ISOLATED") != "1" or os.environ.get("NODE_ENV") == "production":
        raise RuntimeError("Requires an explicitly isolated non-production checkout")
    source = root / "packages/socket/src/services/activity-runtime.ts"
    original = source.read_bytes()
    before = hashlib.sha256(original).hexdigest()
    needle = b"for (const [operation, since] of runtimeTaskFailures)"
    replacement = b"for (const [operation, since] of [] as Array<[RuntimeTask, number]>)"
    if original.count(needle) != 1:
        raise RuntimeError("Exact mutation seam changed; independent review is required")
    out = args.output_dir.resolve()
    out.mkdir(parents=True, exist_ok=True)
    report_file = out / "vitest-mutation.json"
    command = ["node", "node_modules/vitest/vitest.mjs", "run", "--project", "socket",
               "packages/socket/src/services/activity-runtime-health.test.ts",
               "--reporter=json", "--outputFile=" + str(report_file)]
    try:
        source.write_bytes(original.replace(needle, replacement))
        result = subprocess.run(command, cwd=root, text=True, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, timeout=60)
        (out / "mutation-output.log").write_text(result.stdout)
        report = json.loads(report_file.read_text())
        killed = result.returncode != 0 and report.get("numFailedTests") == 3
        receipt = {
            "schemaVersion": 1, "mutation": "suppress-background-health-failure",
            "environment": "isolated-unit-mutation", "killed": killed,
            "productAcceptance": False, "beforeSha256": before,
            "mutationSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "exitCode": result.returncode, "failedAssertions": report.get("numFailedTests"),
            "command": command,
        }
    finally:
        source.write_bytes(original)
        if hashlib.sha256(source.read_bytes()).hexdigest() != before:
            raise RuntimeError("Mutation restore verification failed")
    receipt["originalRestored"] = True
    (out / "mutation-receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps(receipt))
    return 0 if killed else 1


if __name__ == "__main__":
    sys.exit(main())
