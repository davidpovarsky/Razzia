"""Diagnose the original 40/20 display fanout on an explicit runner capacity profile.

This is not an operator acceptance lane. The original CI controller, ledger,
tests, resource caps and trusted status remain unchanged.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import threading
import time
import uuid
import zipfile

from ci_operator_packages import (
    TOOLCHAIN, checked_file, file_ref, fixture_identity, operator_lane, read_json,
    require, routing, source_refs, utc, verify_container, verify_image,
    verify_report, write_json, zip_member,
)
from operator_container_resources import ResourceSampler

ROOT = Path(__file__).resolve().parents[2]
TITLE = "concurrent package displays keep authoritative pause, results and reconnect"
FILE = "package-runtime-load.spec.ts"
CAPACITY_PROFILE = "original-fanout-8g-1536"
PIDS_LIMIT = 1536
MEMORY_BYTES = 8 * 1024**3
MIN_HOST_AVAILABLE_BYTES = 10 * 1024**3
MIN_HOST_TOTAL_BYTES = 14 * 1024**3
MIN_HOST_FREE_DISK_BYTES = 2 * 1024**3
BROWSER_WAIT_SECONDS = 1200
CONTROLLER_WALL_SECONDS = 1800
WALL_KILL_GRACE_SECONDS = 20
ORIGINAL_CONTRACT = {'packages/e2e/tests/package-runtime-load.spec.ts': 'c871532622961262ffc5b0879c775a32edd734d7f49eee22c4bf6c39653d9c9f', 'packages/e2e/playwright.package-runtime.config.ts': '322e7fbe4891c7ae031cbe4e294eba0b6f919a497428c4f02ad8e8cc4f196847'}


def selected_lane():
    for name, digest in ORIGINAL_CONTRACT.items():
        contents = (ROOT / name).read_bytes()
        if name == "packages/e2e/tests/package-runtime-load.spec.ts":
            # Admit only the reviewed locator correction and its exact inverse.
            require(hashlib.sha256(contents).hexdigest() ==
                    "8944f7fc4ec5fc933170cd150329cff7c35f517b8941fc8907cc0925e6b78cac",
                    "Exact reviewed meter postimage required")
            reviewed_selector = b'display.frameLocator("iframe").getByRole("meter")'
            original_selector = b'display.frameLocator("iframe").locator(".answers strong")'
            require(contents.count(reviewed_selector) == 1,
                    "Exactly one reviewed meter selector required")
            contents = contents.replace(reviewed_selector, original_selector, 1)
        require(hashlib.sha256(contents).hexdigest() == digest,
                "Original fanout case or configuration changed")
    original = operator_lane("package-runtime")
    cases = [case for case in original["cases"]
             if case["file"] == FILE and case["title"] == TITLE]
    require(len(cases) == 1, "One unchanged original fanout case required")
    return {**original, "name": "diagnostic-package-fanout-8g-1536",
            "cases": cases, "files": [FILE]}


def verify_fanout_builds(store, evidence, revision):
    requests = sorted(store.glob("*/jobs/*/request.json"))
    results = sorted(store.glob("*/jobs/*/result.json"))
    require(len(requests) == 2 and
            {path.parent for path in requests} == {path.parent for path in results},
            "Exactly the two original synthetic fanout builds are required")
    identities = set()
    records = []
    for request_path in requests:
        job = request_path.parent
        request = read_json(request_path, evidence)
        result = read_json(job / "result.json", evidence)
        source = checked_file(job / "source.tadazz", evidence, 100_000_000)
        source_ref = file_ref(source, evidence)
        require(request.get("uploadId") == job.name and
                request.get("sourceDigest") == source_ref["sha256"] and
                result.get("sourceDigest") == source_ref["sha256"],
                "Original build request and result must bind the source archive")
        with zipfile.ZipFile(source) as archive:
            require(len(archive.infolist()) <= 4096, "Unexpected fixture archive")
            manifest = json.loads(zip_member(archive, "manifest.json", 1_000_000))
        identity, theme, declarative, rejection = fixture_identity(
            manifest, "package-runtime", revision)
        require(identity in {"chromium-load", "webkit-load"} and
                identity not in identities and not declarative and rejection is None,
                "Unexpected or duplicate fanout fixture")
        identities.add(identity)
        require(request.get("themes") == [{"id": theme, "entry": "theme/src/entry.tsx"}],
                "Original fixture theme required")
        bundle = file_ref(job / "bundle.json", evidence, 8_000_000)
        require(not result.get("error") and result.get("mediaValidated") is True and
                result.get("toolchain") == TOOLCHAIN and
                result.get("outputDigest") == bundle["sha256"],
                "Actual original media-validated fixture build required")
        output = read_json(job / "bundle.json", evidence)
        require(isinstance(output, dict) and set(output) == {theme},
                "Fixture renderer identity changed")
        records.append({"identity": identity, "source": source_ref, "bundle": bundle,
                        "request": file_ref(request_path, evidence),
                        "result": file_ref(job / "result.json", evidence)})
    require(identities == {"chromium-load", "webkit-load"},
            "Both original browser fixtures required")
    return records


def verify_boundary(observed, evidence, image_id):
    verify_container(observed, evidence)
    host = observed["HostConfig"]
    require(observed["Image"] == image_id, "Immutable candidate image required")
    require(host["PidsLimit"] == PIDS_LIMIT and host["Memory"] == MEMORY_BYTES and
            host["MemorySwap"] == MEMORY_BYTES and
            host["NanoCpus"] == 2_000_000_000 and host["ShmSize"] == 512 * 1024**2,
            "Exact diagnostic capacity profile with no container swap required")
    return {"network": host["NetworkMode"], "readonly": host["ReadonlyRootfs"],
            "user": observed["Config"]["User"], "pidsLimit": host["PidsLimit"],
            "memoryBytes": host["Memory"], "memorySwapBytes": host["MemorySwap"],
            "nanoCpus": host["NanoCpus"],
            "shmBytes": host["ShmSize"], "tmpfs": host["Tmpfs"],
            "ports": host.get("PortBindings"),
            "mountDestinations": [mount["Destination"] for mount in observed["Mounts"]]}


def capacity_failures(observed):
    checks = {
        "hostMemoryTotal": observed["memoryTotalBytes"] >= MIN_HOST_TOTAL_BYTES,
        "hostMemoryAvailable": observed["memoryAvailableBytes"] >= MIN_HOST_AVAILABLE_BYTES,
        "fourUsableHostCpus": len(observed["cpuAffinity"]) >= 4,
        "evidenceDiskHeadroom": observed["evidenceFreeDiskBytes"] >= MIN_HOST_FREE_DISK_BYTES,
        "localLinuxDaemon": observed["daemon"]["osType"] == "linux",
        "daemonMemoryTotal": observed["daemon"]["memoryTotalBytes"] >= MIN_HOST_TOTAL_BYTES,
        "daemonCpus": observed["daemon"]["cpus"] >= 4,
    }
    return [name for name, passed in checks.items() if not passed]


def admit_host_capacity(evidence, phase):
    # This is an observed admission on the actual disposable VM, not a promise
    # inferred from the runner label or GitHub's published nominal capacity.
    daemon_endpoint = os.environ.get("DOCKER_HOST", "")
    require(not daemon_endpoint or daemon_endpoint.startswith("unix://"),
            "Capacity observations require a local Docker daemon")
    context = json.loads(subprocess.check_output(
        ["docker", "context", "inspect"], text=True, timeout=15))
    require(len(context) == 1, "Exactly one active Docker context required")
    context_endpoint = context[0]["Endpoints"]["docker"]["Host"]
    require(context_endpoint.startswith("unix://"),
            "Active Docker context must use a local Unix socket")
    memory = {}
    for line in Path("/proc/meminfo").read_text().splitlines():
        key, value = line.split(":", 1)
        fields = value.split()
        if fields and fields[0].isdigit() and fields[-1] == "kB":
            memory[key] = int(fields[0]) * 1024
    daemon_raw = json.loads(subprocess.check_output(
        ["docker", "info", "--format", "{{json .}}"], text=True, timeout=15))
    disk = os.statvfs(evidence)
    observed = {
        "at": utc(), "phase": phase, "capacityProfile": CAPACITY_PROFILE,
        "daemonEndpoint": context_endpoint,
        "memoryTotalBytes": memory["MemTotal"],
        "memoryAvailableBytes": memory["MemAvailable"],
        "hostSwapTotalBytes": memory.get("SwapTotal"),
        "cpuAffinity": sorted(os.sched_getaffinity(0)),
        "evidenceFreeDiskBytes": disk.f_bavail * disk.f_frsize,
        "daemon": {
            "osType": daemon_raw["OSType"],
            "architecture": daemon_raw["Architecture"],
            "memoryTotalBytes": daemon_raw["MemTotal"],
            "cpus": daemon_raw["NCPU"],
        },
        "containerMemoryBytes": MEMORY_BYTES,
        "containerSwapBytes": 0,
        "containerPidLimit": PIDS_LIMIT,
        "containerCpuQuota": 2,
    }
    observed["failedChecks"] = capacity_failures(observed)
    observed["status"] = "PASS" if not observed["failedChecks"] else "BLOCKED_CAPACITY"
    target = evidence / ("host-capacity-" + phase + ".json")
    write_json(target, observed)
    require(not observed["failedChecks"],
            "Actual runner cannot admit this capacity profile: " +
            ", ".join(observed["failedChecks"]))
    return file_ref(target, evidence)


def inspect(name):
    return json.loads(subprocess.check_output(
        ["docker", "inspect", name], text=True, timeout=15))[0]


def wall_deadline(_signal, _frame):
    raise TimeoutError("External diagnostic wall deadline or cancellation")


def main():
    signal.signal(signal.SIGTERM, wall_deadline)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", required=True)
    parser.add_argument("--capacity-profile", required=True, choices=[CAPACITY_PROFILE])
    args = parser.parse_args()
    require(os.environ.get("GITHUB_ACTIONS") == "true" and
            os.environ.get("TQL_PACKAGE_CI_ISOLATED") == "1" and
            os.environ.get("TQL_OPERATOR_FANOUT_DIAGNOSTIC") == "1",
            "Explicit diagnostic job on disposable GitHub CI only")
    require(os.getuid() != 0, "Use the ordinary CI runner user")
    lane = selected_lane()
    revision = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    subprocess.run(["git", "diff", "--quiet", "HEAD"], cwd=ROOT, check=True)
    image = json.loads(subprocess.check_output(
        ["docker", "image", "inspect", args.image], text=True, timeout=15))[0]
    verify_image(image, args.image, revision)
    evidence = ROOT / "work/quality-lab/operator-fanout-diagnostic"
    require(not evidence.exists(), "Never overwrite a diagnostic attempt")
    evidence.mkdir(parents=True)
    evidence = evidence.resolve(strict=True)
    config_name = "package-staging-fanout-diagnostic"
    store = evidence / config_name / "extensions/packages"
    store.mkdir(parents=True)
    run_identity = uuid.uuid4().hex
    name = "tql-fanout-diagnostic-" + run_identity
    worker = ROOT / "scripts/qa/package-build-worker.py"

    def sources():
        return [*source_refs(lane),
                file_ref(ROOT / "scripts/qa/operator_fanout_diagnostic.py", ROOT),
                file_ref(ROOT / ".github/workflows/operator-fanout-diagnostic.yml", ROOT)]

    before = sources()
    receipt = {
        "schemaVersion": 1, "startedAt": utc(), "candidate": revision,
        "diagnosticOnly": True, "productionAcceptance": False,
        "operatorStatusAccepted": False, "stagedTzilaExecuted": False,
        "status": "DIAGNOSTIC_FAIL", "sourceArtifacts": before,
        "originalPidCap": 512, "diagnosticPidCap": PIDS_LIMIT,
        "originalMemoryBytes": 4 * 1024**3,
        "diagnosticMemoryBytes": MEMORY_BYTES,
        "diagnosticCapacityProfile": args.capacity_profile,
        "diagnosticSwapBytes": 0,
        "predecessorDiagnostic": {
            "run": 48732610390, "status": "DIAGNOSTIC_FAIL",
            "pids": 768, "memoryBytes": 4 * 1024**3,
        },
        "unchangedContract": {
            "chromiumDisplays": 40, "webkitDisplays": 20, "pageBatch": 4,
            "testTimeoutMs": 420_000, "expectTimeoutMs": 20_000,
            "workers": 1, "retries": 0, "cpus": 2,
        },
        "browserWaitTimeoutSeconds": BROWSER_WAIT_SECONDS,
        "externalControllerWallTimeoutSeconds": CONTROLLER_WALL_SECONDS,
        "externalWallKillGraceSeconds": WALL_KILL_GRACE_SECONDS,
        "timingScope": "GNU timeout bounds the whole controller; 1200s bounds docker wait only",
        "expectedCases": 1,
        "expectedBrowserExecutions": 2, "toolchainImage": args.image,
        "runtimeContainer": name,
    }
    write_json(evidence / "admission.json", receipt)
    base = [
        "docker", "run", "--name", name,
        "--label", "tadazz.diagnostic.run=" + run_identity,
        "--network", "none", "--read-only",
        "--user", f"{os.getuid()}:{os.getgid()}", "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges", "--pids-limit", str(PIDS_LIMIT),
        "--memory", str(MEMORY_BYTES), "--memory-swap", str(MEMORY_BYTES),
        "--cpus", "2", "--shm-size", "512m",
        "--tmpfs", "/tmp:rw,nosuid,size=512m",
        "--mount", f"type=bind,src={evidence},dst=/evidence",
        "--env", "TADAZZ_REMOTE_QA=1",
        "--env", f"TADAZZ_PACKAGE_QA_CONFIG_PATH=/evidence/{config_name}",
        "--env", "PLAYWRIGHT_JSON_OUTPUT_FILE=/evidence/playwright-report.json",
        "--env", "PLAYWRIGHT_BROWSERS_PATH=/opt/playwright",
        "--workdir", "/cleanup/packages/e2e", "--entrypoint", "node",
    ]
    # Exact file and existing title. Discovery verifies both original identities.
    test = [
        "node_modules/@playwright/test/cli.js", "test",
        "--config=" + lane["config"], "(^|/)" + re.escape(FILE) + "$",
        "--grep", re.escape(TITLE) + "$", "--workers=1", "--retries=0",
    ]
    stopped = threading.Event()
    calls = []
    errors = []

    def broker():
        with (evidence / "builder.log").open("w") as log:
            while not stopped.is_set():
                try:
                    completed = subprocess.run(
                        [sys.executable, str(worker), str(store), "--image", args.image],
                        cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, timeout=130)
                    calls.append({"at": utc(), "exit": completed.returncode})
                    require(completed.returncode == 0, "Original isolated worker failed")
                except Exception as error:
                    errors.append(str(error))
                    stopped.set()
                    return
                stopped.wait(1)

    thread = threading.Thread(target=broker)
    sampler = None
    container_id = None
    try:
        receipt["hostAdmission"] = admit_host_capacity(evidence, "before-discovery")
        listing = subprocess.run(
            [*base, "--rm", args.image, *test, "--list"],
            cwd=ROOT, capture_output=True, text=True, timeout=60)
        (evidence / "discovery.txt").write_text(listing.stdout)
        (evidence / "discovery-stderr.log").write_text(listing.stderr)
        require(listing.returncode == 0, "Original fanout discovery failed")
        write_json(evidence / "discovery-verification.json",
                   routing.verify_list(lane, listing.stdout))
        receipt["runtimeHostAdmission"] = admit_host_capacity(evidence, "before-runtime")
        launched = subprocess.run(
            [*base, "--detach", args.image, *test, "--output=/evidence/artifacts",
             "--trace=on", "--reporter=list,json"],
            cwd=ROOT, capture_output=True, text=True, timeout=60, check=True)
        container_id = launched.stdout.strip()
        observed = inspect(name)
        require(observed["Id"] == container_id, "Owned container identity mismatch")
        write_json(evidence / "runtime-boundary.json",
                   verify_boundary(observed, evidence, args.image))
        # Retain the original observer; its own census truncation stays explicit.
        sampler = ResourceSampler(evidence, container_id, observed).start()
        thread.start()
        completed = subprocess.run(
            ["docker", "wait", name], capture_output=True, text=True,
            timeout=BROWSER_WAIT_SECONDS)
        require(completed.returncode == 0, "Cannot observe diagnostic completion")
        receipt["browserExit"] = int(completed.stdout.strip())
        require(receipt["browserExit"] == 0, "Original fanout journey failed")
        stopped.set()
        thread.join(timeout=135)
        require(not thread.is_alive() and not errors, "Original worker did not close")
        write_json(evidence / "result-verification.json",
                   verify_report(lane, read_json(
                       evidence / "playwright-report.json", evidence), evidence))
        receipt["builds"] = verify_fanout_builds(store, evidence, revision)
        require(subprocess.check_output(
                    ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip() == revision
                and sources() == before, "Candidate or source changed during diagnostic")
        subprocess.run(["git", "diff", "--quiet", "HEAD"], cwd=ROOT, check=True)
        receipt["status"] = "DIAGNOSTIC_PASS"
    except Exception as error:
        receipt["error"] = str(error)
    finally:
        stopped.set()
        if thread.ident is not None:
            thread.join(timeout=135)
        if thread.is_alive() or errors:
            receipt["status"] = "DIAGNOSTIC_FAIL"
            receipt["brokerClosureFailed"] = True
        if sampler is not None:
            try:
                receipt["resourceEvidence"] = sampler.finish()
                metadata = receipt["resourceEvidence"]
                require(metadata.get("observerStarted") is True and
                        metadata.get("observerJoined") is True and
                        metadata.get("observerAliveAtReturn") is False and
                        metadata.get("shutdownIncomplete") is False,
                        "Diagnostic resource observer did not start and close cleanly")
                require(metadata.get("status") == "COLLECTED" and
                        metadata.get("summaryFinalized") is True and
                        metadata.get("collectionErrors") == [] and
                        type(metadata.get("sampleCount")) is int and
                        metadata["sampleCount"] > 0 and
                        metadata.get("writtenSampleCount") == metadata["sampleCount"] and
                        metadata.get("readableSnapshotCount") == metadata["sampleCount"],
                        "Required resource counters or final evidence are incomplete")
                require(metadata.get("samplePath") == "container-resources/samples.jsonl" and
                        metadata.get("summaryPath") == "container-resources/summary.json",
                        "Original resource evidence paths required")
                samples = checked_file(evidence / metadata["samplePath"],
                                       evidence, 32 * 1024**2)
                count = 0
                with samples.open() as stream:
                    for line in stream:
                        sample = json.loads(line)
                        require(sample.get("status") == "COLLECTED",
                                "Incomplete resource counter sample")
                        count += 1
                require(count == metadata["sampleCount"],
                        "Resource sample count does not bind the actual file")
                summary = read_json(evidence / metadata["summaryPath"], evidence)
                require(summary.get("completedAt") is not None,
                        "Final resource summary is missing completion")
                receipt["resourceEvidenceAcceptance"] = {
                    "status": "PASS_COMPLETE_COUNTER_EVIDENCE",
                    "samples": file_ref(samples, evidence),
                    "summary": file_ref(evidence / metadata["summaryPath"], evidence),
                    "processCensusScope":
                        "Original bounded census limitations remain in raw metadata; "
                        "partial or omitted census is not invented zero.",
                }
            except Exception as error:
                receipt["status"] = "DIAGNOSTIC_FAIL"
                receipt["resourceEvidenceError"] = str(error)
        # A timed-out discovery or detached launch can create the named container
        # before its ID reaches this process. Recover only our unguessable label.
        if container_id is None:
            try:
                probe = subprocess.run(
                    ["docker", "inspect", name], capture_output=True,
                    text=True, timeout=15)
                if probe.returncode == 0:
                    owned = json.loads(probe.stdout)[0]
                    require(owned["Name"] == "/" + name and
                            owned["Config"]["Labels"].get("tadazz.diagnostic.run") ==
                            run_identity, "Unowned discovery container")
                    verify_boundary(owned, evidence, args.image)
                    container_id = owned["Id"]
                else:
                    require("No such" in probe.stderr,
                            "Cannot verify failed discovery container absence")
                    receipt["discoveryContainerAbsent"] = True
            except Exception as error:
                receipt["status"] = "DIAGNOSTIC_FAIL"
                receipt["discoveryClosureError"] = str(error)
        if container_id is not None:
            try:
                log = subprocess.run(
                    ["docker", "logs", name], capture_output=True, text=True, timeout=30)
                (evidence / "browser.log").write_text(log.stdout + log.stderr)
                observed = inspect(name)
                require(observed["Id"] == container_id and
                        observed["Config"]["Labels"].get("tadazz.diagnostic.run") ==
                        run_identity, "Cleanup identity changed")
                forced = observed["State"]["Running"]
                if forced:
                    receipt["status"] = "DIAGNOSTIC_FAIL"
                receipt["forcedCleanup"] = forced
                removal = subprocess.run(
                    ["docker", "rm", * (["--force"] if forced else []), name],
                    capture_output=True, text=True, timeout=30)
                require(removal.returncode == 0, "Owned container cleanup failed")
                probes = []
                for _ in range(2):
                    result = subprocess.run(
                        ["docker", "container", "inspect", container_id],
                        capture_output=True, text=True, timeout=15)
                    require(result.returncode != 0 and
                            "No such" in result.stderr, "Owned container still exists")
                    probes.append({"at": utc(), "absent": True})
                    time.sleep(0.5)
                receipt["closure"] = probes
            except Exception as error:
                receipt["status"] = "DIAGNOSTIC_FAIL"
                receipt["cleanupError"] = str(error)
        receipt["completedAt"] = utc()
        receipt["brokerCalls"] = calls
        receipt["brokerErrors"] = errors
        write_json(evidence / "receipt.json", receipt)
    print(json.dumps({key: value for key, value in receipt.items()
                      if key not in ("sourceArtifacts", "brokerCalls", "builds")}))
    return 0 if receipt["status"] == "DIAGNOSTIC_PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
