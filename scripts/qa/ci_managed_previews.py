"""Run only the added managed previews in an isolated, networkless CI container.

The existing operator-side worker builds packages in its original separate
networkless sandbox. The application and browser receive no Docker socket.
This runner never starts a historical named container or uses a production path.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import time
import uuid

from quality_managed_preview_ci import LANE, routing, verify_result

ROOT = Path(__file__).resolve().parents[2]


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def verify_container(value, evidence):
    host = value["HostConfig"]
    require(host["NetworkMode"] == "none", "Runtime network must be disabled")
    require(host["ReadonlyRootfs"] is True, "Runtime root must be read-only")
    require(not host.get("PortBindings"), "Runtime must have no published ports")
    require(host.get("Privileged") is False, "Privileged runtime forbidden")
    require("ALL" in host.get("CapDrop", []), "Runtime capabilities must be dropped")
    require("no-new-privileges" in host.get("SecurityOpt", []), "Privilege escalation forbidden")
    require(value["Config"]["User"] == f"{os.getuid()}:{os.getgid()}" and os.getuid() != 0,
            "Runtime must use the ordinary CI user")
    mounts = value["Mounts"]
    binds = [mount for mount in mounts if mount["Type"] == "bind"]
    require(len(binds) == 1 and binds[0]["Destination"] == "/evidence"
            and Path(binds[0]["Source"]).resolve() == evidence
            and binds[0]["RW"] is True, "Unexpected runtime mount")
    require(all(mount["Type"] == "bind" or
                (mount["Type"] == "tmpfs" and mount["Destination"] == "/tmp")
                for mount in mounts), "Unexpected runtime temporary mount")
    require(host.get("Tmpfs") == {"/tmp": "rw,nosuid,size=512m"},
            "Exact bounded temporary filesystem required")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", required=True)
    args = parser.parse_args()
    require(os.environ.get("GITHUB_ACTIONS") == "true"
            and os.environ.get("TQL_PACKAGE_CI_ISOLATED") == "1", "Disposable GitHub CI only")
    require(os.getuid() != 0, "Use the ordinary CI runner user")
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", args.image), "Immutable local toolchain image ID required")
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    image = json.loads(subprocess.check_output(["docker", "image", "inspect", args.image], text=True))[0]
    require(image["Id"] == args.image and
            image["Config"]["Labels"].get("org.opencontainers.image.revision") == revision,
            "Toolchain image belongs to another candidate")
    evidence = ROOT / "work/quality-lab/managed-preview"
    require(not evidence.exists(), "Original evidence directory already exists")
    evidence.mkdir(parents=True)
    evidence = evidence.resolve(strict=True)
    config = evidence / "package-staging-ci"
    store = config / "extensions/packages"
    store.mkdir(parents=True)
    name = "tql-managed-preview-" + uuid.uuid4().hex
    worker = ROOT / "scripts/qa/package-build-worker.py"
    require(worker.is_file(), "Original networkless worker required")
    receipt = {"schemaVersion": 1, "startedAt": datetime.now(timezone.utc).isoformat(),
               "candidate": revision, "toolchainImage": args.image,
               "workerSha256": hashlib.sha256(worker.read_bytes()).hexdigest(),
               "runtimeNetwork": "none", "productionAcceptance": False,
               "expectedCases": 2, "expectedBrowserExecutions": 4, "status": "FAIL"}
    (evidence / "revision.txt").write_text(revision + "\n")
    (evidence / "toolchain.json").write_text(json.dumps(image, indent=2) + "\n")
    base = ["docker", "run", "--name", name, "--network", "none", "--read-only",
            "--user", f"{os.getuid()}:{os.getgid()}", "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges", "--pids-limit", "512",
            "--memory", "4g", "--cpus", "2", "--shm-size", "512m",
            "--tmpfs", "/tmp:rw,nosuid,size=512m",
            "--mount", f"type=bind,src={evidence},dst=/evidence",
            "--env", "TADAZZ_REMOTE_QA=1",
            "--env", "TADAZZ_PACKAGE_QA_CONFIG_PATH=/evidence/package-staging-ci",
            "--env", "PLAYWRIGHT_JSON_OUTPUT_FILE=/evidence/playwright-report.json",
            "--env", "PLAYWRIGHT_BROWSERS_PATH=/opt/playwright",
            "--workdir", "/cleanup/packages/e2e", "--entrypoint", "node"]
    test = ["node_modules/@playwright/test/cli.js", "test",
            "--config=playwright.package-runtime.config.ts",
            *["(^|/)" + case["file"].replace(".", r"\.") + "$" for case in LANE["cases"]]]
    stopped = threading.Event()
    errors = []
    calls = []

    def broker():
        with (evidence / "builder.log").open("w") as log:
            while not stopped.is_set():
                try:
                    result = subprocess.run([sys.executable, str(worker), str(store), "--image", args.image],
                                            cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, timeout=130)
                    calls.append({"at": datetime.now(timezone.utc).isoformat(), "exit": result.returncode})
                    if result.returncode != 0:
                        raise RuntimeError("Original isolated package worker failed")
                except Exception as error:
                    errors.append(str(error))
                    stopped.set()
                    return
                stopped.wait(1)

    thread = threading.Thread(target=broker)
    try:
        # Discovery runs in the same immutable, networkless fixture image.
        listing = subprocess.run([*base, "--rm", args.image, *test, "--list"],
                                 cwd=ROOT, capture_output=True, text=True, timeout=60)
        (evidence / "discovery.txt").write_text(listing.stdout)
        (evidence / "discovery-stderr.log").write_text(listing.stderr)
        require(listing.returncode == 0, "Dedicated fixture discovery failed")
        discovered = routing.verify_list(LANE, listing.stdout)
        (evidence / "discovery-verification.json").write_text(json.dumps(discovered, indent=2) + "\n")
        subprocess.run([*base, "--detach", args.image, *test,
                        "--output=/evidence/artifacts", "--trace=on", "--reporter=list,json"],
                       cwd=ROOT, check=True, capture_output=True, text=True)
        observed = json.loads(subprocess.check_output(["docker", "inspect", name], text=True))[0]
        verify_container(observed, evidence)
        (evidence / "runtime-boundary.json").write_text(json.dumps({
            "network": observed["HostConfig"]["NetworkMode"],
            "readonly": observed["HostConfig"]["ReadonlyRootfs"],
            "user": observed["Config"]["User"],
            "ports": observed["HostConfig"].get("PortBindings"),
            "mountDestinations": [mount["Destination"] for mount in observed["Mounts"]],
        }, indent=2) + "\n")
        thread.start()
        completed = subprocess.run(["docker", "wait", name], capture_output=True, text=True, timeout=1800)
        require(completed.returncode == 0, "Cannot observe browser container completion")
        receipt["browserExit"] = int(completed.stdout.strip())
        require(receipt["browserExit"] == 0, "Actual managed browser journey failed")
        stopped.set()
        thread.join(timeout=135)
        require(not thread.is_alive() and not errors, "Build broker did not finish cleanly")
        report = json.loads((evidence / "playwright-report.json").read_text())
        verified = verify_result(report, evidence)
        (evidence / "result-verification.json").write_text(json.dumps(verified, indent=2) + "\n")
        builds = []
        for path in sorted(store.glob("*/jobs/*/result.json")):
            value = json.loads(path.read_text())
            builds.append({"path": str(path.relative_to(config)),
                           "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "result": value})
        require(len(builds) >= 2 and all(item["result"].get("mediaValidated") is True
                and not item["result"].get("error") for item in builds),
                "Actual successful isolated build receipts required for both browser fixtures")
        receipt["builds"] = builds
        receipt["status"] = "PASS"
    except Exception as error:
        receipt["error"] = str(error)
    finally:
        stopped.set()
        if thread.ident is not None:
            thread.join(timeout=135)
        log = subprocess.run(["docker", "logs", name], capture_output=True, text=True)
        (evidence / "browser.log").write_text(log.stdout + log.stderr)
        subprocess.run(["docker", "rm", "--force", name], capture_output=True, text=True)
        receipt["completedAt"] = datetime.now(timezone.utc).isoformat()
        receipt["brokerCalls"] = calls
        receipt["brokerErrors"] = errors
        (evidence / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps({k: v for k, v in receipt.items() if k not in ("brokerCalls", "builds")}))
    return 0 if receipt["status"] == "PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
