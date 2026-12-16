"""Run the three unchanged selected-question XLSX cases in owned public CI.

This new lane does not import or impersonate the historical private config.
It reuses the original networkless container, init admission, source observer,
resource limits and sealed evidence lifecycle. A committed renderer is required.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import uuid

sys.dont_write_bytecode = True

from ci_managed_previews import require, verify_container
from ci_operator_packages import read_json, verify_image
from quality_managed_preview_ci import routing
from operator_container_resources import (
    ResourceSampler, admit_docker_init, bind_container_init, verify_docker_init,
)
from capture_application_preview import (
    Executor, GitSnapshot, MANIFEST, RAW_LIMITS, checked, read_regular,
    strict_json, verify_bundle, write_json_exclusive, private_directory, exclusive_file,
)

ROOT = Path(__file__).resolve().parents[2]
MIB = 1024 * 1024
FLOOR = 64 * MIB
TITLE = "real question-library download, append, save and reopen preserve original game"
CASE = "extensions/src/site/tests/browser/studio-question-export.spec.ts"
CONFIG = "extensions/studio-question-export-ci.playwright.config.ts"
WORKER = "scripts/qa/studio-question-export-ci.mjs"
EXPECTED = tuple(
    (project, Path(CASE).name, scenario + " › " + TITLE)
    for project, scenario in (("chromium", "desktop"), ("chromium", "mobile"), ("webkit", "ipad"))
)


def verify_collection(raw):
    """The original project greps select three cases, not a cross-product."""
    rows = []
    totals = []
    text = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", raw)
    for line in text.splitlines():
        match = re.fullmatch(r"\s*\[([^]]+)\] › ([^:]+):(\d+):(\d+) › (.+)", line)
        if match:
            rows.append((match[1], Path(match[2]).name, match[5]))
        total = re.fullmatch(r"Total: (\d+) tests? in (\d+) files?", line)
        if total:
            totals.append((int(total[1]), int(total[2])))
    routing.require_exact_identities(rows, EXPECTED)
    require(totals == [(3, 1)], "Missing or inconsistent original collection total")
    return {"lane": "studio-question-export", "discoveryMatched": True,
            "sourceCases": 3, "projectExecutions": 3, "projects": ["chromium", "webkit"],
            "runtimeExecuted": False}


def verify_discovery(evidence):
    raw = read_regular(evidence, "discovery-stdout.log", MIB).decode("utf-8")
    result = verify_collection(raw)
    write_json_exclusive(evidence / "discovery-verification.json", result)
    return result


def verify_browser(report):
    require(report["errors"] == [], "Playwright reported a global error")
    require(sorted(project["name"] for project in report["config"]["projects"])
            == ["chromium", "webkit"], "Exact original browser projects required")
    require(type(report["config"]["workers"]) is int and report["config"]["workers"] == 1,
            "Original one-worker configuration required")
    for project in report["config"]["projects"]:
        require(all(type(project[key]) is int for key in ("retries", "repeatEach", "timeout"))
                and project["retries"] == 0 and project["repeatEach"] == 1
                and project["timeout"] == 150000, "Original browser timing or retry contract changed")
    rows = routing.report_cases(report)
    routing.require_exact_identities([row[:3] for row in rows], EXPECTED)
    for _, _, _, test in rows:
        require(test["status"] == "expected" and test["expectedStatus"] == "passed",
                "Every original case must pass without a guarded skip")
        results = test["results"]
        require(type(results) is list and len(results) == 1
                and results[0]["status"] == "passed"
                and type(results[0]["retry"]) is int and results[0]["retry"] == 0
                and results[0]["errors"] == [], "One clean natural result per original case required")
    stats = report["stats"]
    require(all(type(stats[key]) is int and stats[key] >= 0
                for key in ("unexpected", "flaky", "skipped", "expected")), "Exact integer result totals required")
    require(stats["unexpected"] == 0 and stats["flaky"] == 0
            and stats["skipped"] == 0 and stats["expected"] == 3, "Original three-case totals required")
    return {"lane": "studio-question-export", "runtimePassed": True, "actualExpected": 3,
            "existingGuardedSkips": 0, "unexpected": 0, "flaky": 0,
            "allActualCaseIdentitiesMatched": True, "operatorAcceptanceAdmitted": False,
            "operatorStatusAccepted": False, "productionAcceptance": False}


def verify_worker_result(result, revision, nonce, manifest_sha256):
    require(type(result) is dict and set(result) == {
        "schema", "operation", "candidate", "nonce", "status", "oldManifestSha256",
        "newManifestSha256", "sourceRows", "sourceAfterRows", "commands", "verified",
        "otherProcesses", "workerPid", "productionAcceptance",
    }, "Exact worker receipt shape required")
    expected = {
        "schema": "studio-question-export-worker-v1", "operation": "browser",
        "candidate": revision, "nonce": nonce,
        "status": "BROWSER_COMPLETED_PENDING_HOST_VERIFICATION",
        "oldManifestSha256": manifest_sha256, "newManifestSha256": manifest_sha256,
    }
    require(all(type(result[key]) is str and result[key] == value
                for key, value in expected.items()), "Worker outcome identity or descendant closure failed")
    require(type(result["otherProcesses"]) is list and result["otherProcesses"] == []
            and result["productionAcceptance"] is False,
            "Worker outcome identity or descendant closure failed")
    require(type(result["workerPid"]) is int and result["workerPid"] > 1
            and type(result["sourceRows"]) is int and 0 < result["sourceRows"] <= 100000
            and type(result["sourceAfterRows"]) is int
            and result["sourceAfterRows"] == result["sourceRows"], "Worker source custody counts required")
    commands = result["commands"]
    require(type(commands) is list and len(commands) == 4, "Four original worker commands required")
    for row, name in zip(commands, ("renderer-verify", "discovery", "discovery-verify", "browser")):
        require(type(row) is dict and set(row) == {"name", "argv", "cwd", "exit", "signal", "errorCode"},
                "Exact original command receipt fields required")
        require(type(row["name"]) is str and row["name"] == name
                and type(row["argv"]) is list and row["argv"]
                and all(type(part) is str for part in row["argv"])
                and type(row["cwd"]) is str and row["cwd"] == (
                    "extensions" if name in ("discovery", "browser") else "")
                and type(row["exit"]) is int and row["exit"] == 0
                and row["signal"] is None and row["errorCode"] is None,
                "All original commands must exit naturally once")
    return {"workerIdentityMatched": True, "allFourCommandsNatural": True,
            "sourceRows": result["sourceRows"], "productionAcceptance": False}


def physical_probe(executor, container_id, contract):
    listed = checked(executor.command(
        ["docker", "ps", "-a", "--no-trunc", "--filter", "id=" + container_id, "--format", "{{.ID}}"],
    ), "Container absence query failed").decode().splitlines()
    require(listed == [], "Owned container remains")
    group = Path("/sys/fs/cgroup").joinpath(*contract["cgroup"]["parts"])
    try:
        group.lstat()
    except FileNotFoundError:
        pass
    else:
        require(False, "Owned container cgroup remains")
    rows = []
    for role in ("init", "node"):
        expected = contract[role]
        path = Path("/proc") / str(expected["pid"]) / "stat"
        try:
            raw = path.read_bytes()
        except FileNotFoundError:
            rows.append({"role": role, "pid": expected["pid"], "absent": True})
            continue
        require(len(raw) <= 16384, "Process identity bound")
        fields = raw[raw.rfind(b")") + 2:].split()
        require(len(fields) > 19 and int(fields[19]) != expected["startTicks"],
                "Owned process or zombie remains")
        rows.append({"role": role, "pid": expected["pid"], "identityReused": True})
    return {"containerAbsent": True, "cgroupAbsent": True, "knownIdentities": rows}


def publish_admission(path, value):
    temporary = path.with_name("admission-publish.json")
    write_json_exclusive(temporary, value)
    os.link(temporary, path)  # Complete bytes appear once; an existing target is an error.
    temporary.unlink()


def memory_available():
    rows = {}
    for line in Path("/proc/meminfo").read_text().splitlines():
        name, value = line.split(":", 1)
        rows[name] = value.split()
    value = rows["MemAvailable"]
    require(len(value) == 2 and value[1] == "kB" and value[0].isdigit(), "Host memory admission unavailable")
    return int(value[0]) * 1024



def verify_source_rows(rows, snapshot):
    require(type(rows) is list and 0 < len(rows) <= 100000, "Copied source inventory bound")
    paths = []
    seen = set()
    for row in rows:
        require(type(row) is dict, "Source row must be an object")
        regular = set(row) == {"path", "bytes", "mode", "sha256", "gitBlob"}
        link = set(row) == {"path", "link", "mode", "gitBlob"}
        require(regular or link, "Unknown copied source shape")
        path = row["path"]
        require(type(path) is str and path not in seen and path in snapshot.tree,
                "Copied source is missing, uncommitted or duplicated")
        require(type(row["gitBlob"]) is str and re.fullmatch(r"[0-9a-f]{40}", row["gitBlob"]),
                "Copied Git blob identity missing")
        expected = snapshot.tree[path]
        require(expected == (row["mode"], "blob", row["gitBlob"]),
                "Image source bytes or mode differ from the current commit")
        if regular:
            require(row["mode"] in ("100644", "100755") and type(row["bytes"]) is int
                    and row["bytes"] >= 0 and type(row["sha256"]) is str
                    and re.fullmatch(r"[0-9a-f]{64}", row["sha256"]), "Regular source shape")
        else:
            require(row["mode"] == "120000" and type(row["link"]) is str,
                    "Internal source link shape")
        seen.add(path)
        paths.append(path)
    return paths



def run_owned(args, revision, evidence, executor, snapshot, receipt):
    container_id = None
    contract = None
    sampler = None
    admission = None
    removed = False
    nonce = uuid.uuid4().hex
    name = "tql-studio-question-export-" + nonce
    try:
        snapshot.git(["diff", "--quiet", "--no-ext-diff", "--no-textconv", revision])
        manifest = snapshot.blob(MANIFEST, retain=True)["data"]
        worker = snapshot.blob(WORKER)
        snapshot.confirm(WORKER, worker["sha256"])
        snapshot.confirm(CASE, "4639412aca59021e36e86d971208d7382f183b4bb212676af1a4299efacd0b42")
        snapshot.confirm("extensions/site.playwright.config.ts",
                         "275991cb4d654f87b464586977625f8ba7806b37b891f5c9f16847b9b0ff205f")
        snapshot.confirm("extensions/studio-question-export.playwright.config.ts",
                         "8d338d26e39918358755d399c13a9456e7274e74f6152e66be7e7cb37b23af90")
        snapshot.confirm(CONFIG, "2079f8083838dec8c0f6e860aa57deb0b6348c8ccb466d32d934fc1bbfebf7db")
        image = strict_json(checked(executor.command(["docker", "image", "inspect", args.image]),
                                    "Image inspection failed"))[0]
        verify_image(image, args.image, revision)
        receipt["committedManifestSha256"] = hashlib.sha256(manifest).hexdigest()
        receipt["manifestGitMode"] = snapshot.tree[MANIFEST][0]
        available = memory_available()
        free = shutil.disk_usage(ROOT).free
        require(available >= 4 * 1024**3 + FLOOR, "Fresh 4GiB plus reserve memory admission")
        require(free >= 4 * 1024**3 + FLOOR, "Fresh owned-workspace disk envelope")
        receipt["freshResourceAdmission"] = {"memoryAvailable": available, "diskFree": free,
                                             "reserve": FLOOR, "workspaceObservedLimit": 4 * 1024**3}
        names = checked(executor.command(["docker", "ps", "-a", "--format", "{{.Names}}"]),
                        "Container inventory unavailable").decode().splitlines()
        require(not any(item.startswith(("tql-", "tadazz-")) for item in names),
                "Competing Tadazz container exists")
        write_json_exclusive(evidence / "image.json", {"id": image["Id"], "candidate": revision})
        admission = admit_docker_init()
        write_json_exclusive(evidence / "init-host.json", admission)
        write_json_exclusive(evidence / "create-intent.json",
                             {"status": "SENT_UNKNOWN_UNTIL_RECEIPT", "name": name, "nonce": nonce})
        created = checked(executor.command([
            "docker", "create", "--init", "--name", name, "--network", "none", "--read-only",
            "--user", f"{os.getuid()}:{os.getgid()}", "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges", "--pids-limit", "512",
            "--memory", "4g", "--cpus", "2", "--shm-size", "512m",
            "--tmpfs", "/tmp:rw,nosuid,size=512m",
            "--mount", f"type=bind,src={evidence},dst=/evidence",
            "--label", "org.tadazz.studio-question-export-attempt=" + nonce,
            "--workdir", "/cleanup", "--entrypoint", "node", args.image,
            WORKER, args.operation, revision, nonce,
        ], timeout=60), "One owned container creation failed").decode().strip()
        require(re.fullmatch(r"[0-9a-f]{64}", created), "Full created container ID required")
        container_id = created
        write_json_exclusive(evidence / "created.json", {"containerId": container_id, "nonce": nonce})
        checked(executor.command(["docker", "start", container_id]), "Container start failed")
        observed = strict_json(checked(executor.command(["docker", "inspect", container_id]),
                                       "Running boundary unavailable"))[0]
        verify_container(observed, evidence)
        require(observed["Image"] == args.image and observed["Id"] == container_id,
                "Runtime image identity mismatch")
        host = observed["HostConfig"]
        require(host["Memory"] == 4 * 1024**3 and host["NanoCpus"] == 2_000_000_000
                and host["PidsLimit"] == 512 and host["ShmSize"] == 512 * MIB,
                "Original resource caps changed")
        require(host["RestartPolicy"]["Name"] in ("", "no"), "Container restart forbidden")
        require(observed["Config"]["Labels"].get("org.tadazz.studio-question-export-attempt") == nonce,
                "Container ownership mismatch")
        contract = bind_container_init(container_id, observed, admission)
        write_json_exclusive(evidence / "init-binding.json", contract)
        write_json_exclusive(evidence / "runtime-boundary.json", {
            "network": host["NetworkMode"], "readOnly": host["ReadonlyRootfs"],
            "uidGid": observed["Config"]["User"], "memory": host["Memory"],
            "nanoCpus": host["NanoCpus"], "pids": host["PidsLimit"], "shm": host["ShmSize"],
            "ports": host.get("PortBindings"), "mounts": observed["Mounts"],
        })
        sampler = ResourceSampler(evidence, container_id, observed, init_contract=contract).start()
        require(sampler.thread is not None and sampler.thread.is_alive(),
                "Original resource observer did not start")
        publish_admission(evidence / "admission.json", {
            "schema": "studio-question-export-admission-v1", "operation": args.operation,
            "candidate": revision, "nonce": nonce, "containerId": container_id,
            "workerSha256": worker["sha256"],
        })
        waited = checked(executor.command(["docker", "wait", container_id], timeout=1800),
                         "Owned container completion unavailable")
        receipt["workerExitCode"] = _worker_exit_code(waited)
        require(waited.strip() == b"0", "Actual worker or original command failed")
        result = read_json(evidence / "worker-result.json", evidence)
        receipt["workerCustody"] = verify_worker_result(
            result, revision, nonce, hashlib.sha256(manifest).hexdigest())
        source_paths = verify_source_rows(read_json(evidence / "source-before.json", evidence)["rows"], snapshot)
        require(len(source_paths) == result["sourceRows"], "Worker source inventory count mismatch")
        raw = {key: read_regular(evidence / "verified", key, RAW_LIMITS[key]) for key in RAW_LIMITS}
        receipt["previewProvenance"] = verify_bundle(raw, snapshot, manifest)
        require(receipt["previewProvenance"]["mode"] == "verify-manifest"
                and receipt["previewProvenance"]["matchesCommittedManifest"] is True,
                "Original strict committed renderer verification required")
        require(shutil.disk_usage(ROOT).free >= FLOOR, "Disk reserve lost")
        require(snapshot.finish(source_paths) == revision, "Current source changed")
        snapshot.git(["diff", "--quiet", "--no-ext-diff", "--no-textconv", revision])
        receipt["discovery"] = verify_collection(
            read_regular(evidence, "discovery-stdout.log", MIB).decode())
        receipt["browser"] = verify_browser(read_json(evidence / "playwright-report.json", evidence))
        receipt["browserExecuted"] = True
        receipt["status"] = "BROWSER_PASSED_PENDING_CLOSURE"
    except Exception as error:
        receipt["status"] = "FAIL"
        receipt["errorType"] = type(error).__name__
        receipt["error"] = str(error)
    finally:
        if sampler is not None:
            try:
                receipt["resourceEvidence"] = sampler.finish()
                require(receipt["resourceEvidence"]["observerStarted"] is True
                        and receipt["resourceEvidence"]["observerJoined"] is True
                        and receipt["resourceEvidence"]["shutdownIncomplete"] is False
                        and receipt["resourceEvidence"]["observerAliveAtReturn"] is False,
                        "Resource observer did not stop")
            except Exception as error:
                receipt["status"] = "FAIL"
                receipt["resourceObserverErrorType"] = type(error).__name__
        if container_id is not None:
            try:
                logs = executor.command(["docker", "logs", container_id], limit=16 * MIB, timeout=30,
                                        target=evidence / "container.log")
                require(type(logs.error) is bytes and len(logs.error) <= 65536,
                        "Owned container stderr bound")
                with exclusive_file(evidence / "container.stderr.log") as stream:
                    require(stream.write(logs.error) == len(logs.error),
                            "Owned container stderr write incomplete")
                require(logs.code == 0, "Owned container logs unavailable")
            except Exception as error:
                receipt["status"] = "FAIL"
                receipt["logCaptureErrorType"] = type(error).__name__
            try:
                final = strict_json(checked(executor.command(["docker", "inspect", container_id]),
                                            "Owned terminal state unavailable"))[0]
                require(final["Id"] == container_id and final["Image"] == args.image
                        and final["Config"]["Labels"].get("org.tadazz.studio-question-export-attempt") == nonce,
                        "Terminal container ownership mismatch")
                receipt["naturalContainerExit"] = (final["State"]["Running"] is False
                                                    and final["State"]["ExitCode"] == 0)
                if receipt["naturalContainerExit"] is not True:
                    receipt["status"] = "FAIL"
                checked(executor.command(["docker", "rm", "--force", container_id], timeout=30),
                        "Owned container removal failed")
                removed = True
                require(contract is not None, "Running init/cgroup identity was never admitted")
                receipt["physicalClosure"] = [physical_probe(executor, container_id, contract),
                                               physical_probe(executor, container_id, contract)]
            except Exception as error:
                receipt["status"] = "FAIL"
                receipt["closureErrorType"] = type(error).__name__
                receipt["closureError"] = str(error)
        if admission is not None:
            try:
                receipt["initBookend"] = verify_docker_init(admission)
            except Exception as error:
                receipt["status"] = "FAIL"
                receipt["initBookendErrorType"] = type(error).__name__
        receipt["containerRemoved"] = removed
        if not removed or len(receipt.get("physicalClosure", [])) != 2:
            receipt["status"] = "FAIL"


def _worker_exit_code(raw):
    """Classify only the already-captured container exit; never read worker files."""
    if type(raw) is not bytes or not 0 < len(raw) <= 16:
        return None
    digits = raw.strip()
    if re.fullmatch(rb"[1-9][0-9]{0,2}", digits) is None:
        return None
    value = int(digits)
    return value if value <= 255 else None


def public_browser_failure_diagnostics(outcome, receipt):
    """Project fixed failure labels from existing custody without new collection."""
    if type(outcome) is not dict or any(type(key) is not str for key in outcome):
        return outcome
    operation, status = outcome.get("operation"), outcome.get("status")
    if type(operation) is not str or operation != "browser" or type(status) is not str or status != "FAIL":
        return outcome
    unavailable = {**outcome, "failureDiagnostics": None}
    if type(receipt) is not dict or len(receipt) > 64:
        return unavailable
    if any(type(key) is not str for key in receipt):
        return unavailable
    stages = (
        ("sourceAdmissionErrorType", "OUTER_OPERATION"),
        ("errorType", "OWNED_OPERATION"),
        ("resourceObserverErrorType", "RESOURCE_OBSERVER_CLOSURE"),
        ("logCaptureErrorType", "CONTAINER_LOG_CUSTODY"),
        ("closureErrorType", "CONTAINER_CLOSURE"),
        ("initBookendErrorType", "INIT_BOOKEND"),
        ("sourceObserverClosureErrorType", "SOURCE_OBSERVER_CLOSURE"),
    )
    codes = {
        "Fresh 4GiB plus reserve memory admission": "HOST_MEMORY_ADMISSION_REJECTED",
        "Fresh owned-workspace disk envelope": "HOST_DISK_ADMISSION_REJECTED",
        "Competing Tadazz container exists": "COMPETING_CONTAINER_REJECTED",
        "Actual worker or original command failed": "WORKER_ZERO_EXIT_REQUIRED",
        "Worker outcome identity or descendant closure failed": "WORKER_CUSTODY_REJECTED",
        "Copied source is missing, uncommitted or duplicated": "SOURCE_INVENTORY_REJECTED",
        "Image source bytes or mode differ from the current commit": "SOURCE_BLOB_MISMATCH",
        "Worker source inventory count mismatch": "SOURCE_COUNT_MISMATCH",
        "Original strict committed renderer verification required": "PREVIEW_MANIFEST_MISMATCH",
        "Current source changed": "SOURCE_CHANGED",
        "Original browser timing or retry contract changed": "BROWSER_CONFIG_MISMATCH",
        "One clean natural result per original case required": "BROWSER_RESULT_REJECTED",
        "Original three-case totals required": "BROWSER_TOTALS_MISMATCH",
    }
    diagnostics = []
    for key, stage in stages:
        if key not in receipt:
            continue
        error_type = receipt[key]
        if type(error_type) is not str or not 0 < len(error_type) <= 128:
            return unavailable
        code = "UNCLASSIFIED"
        if key == "errorType" and error_type == "RuntimeError":
            message = receipt.get("error")
            if type(message) is str and len(message) <= 256:
                code = codes.get(message, "UNCLASSIFIED")
        exit_code = receipt.get("workerExitCode")
        if code == "WORKER_ZERO_EXIT_REQUIRED" and type(exit_code) is int and 1 <= exit_code <= 255:
            diagnostics.append({"stage": "WORKER_COMPLETION", "code": code, "exitCode": exit_code})
        else:
            diagnostics.append({"stage": stage, "code": code})
    return {**outcome, "failureDiagnostics": diagnostics or None}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("browser", "verify-discovery"))
    parser.add_argument("--image")
    args = parser.parse_args()
    require(sys.flags.optimize == 0, "Original assertion guards must remain enabled")
    if args.operation == "verify-discovery":
        verify_discovery(Path("/evidence"))
        return 0
    require(os.environ.get("GITHUB_ACTIONS") == "true"
            and os.environ.get("TQL_PACKAGE_CI_ISOLATED") == "1", "Disposable GitHub CI only")
    require(os.getuid() != 0 and args.image is not None, "Ordinary CI user and exact image required")
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", args.image), "Immutable image ID required")
    revision = os.environ.get("CANDIDATE_SHA", "")
    require(re.fullmatch(r"[0-9a-f]{40}", revision), "Exact current event head required")
    evidence = ROOT / "work/quality-lab/studio-question-export" / args.operation
    private_directory(evidence)  # Its fixed parent is created by the reviewed workflow.
    evidence = evidence.resolve(strict=True)
    executor = Executor()
    snapshot = None
    receipt = {
        "schema": "studio-question-export-ci-v1", "candidate": revision, "operation": args.operation,
        "status": "FAIL", "image": args.image, "productionAcceptance": False,
        "browserExecuted": None, "refreshAdopted": False, "expectedCaseExecutions": 3,
    }
    try:
        snapshot = GitSnapshot(ROOT, revision, executor)
        run_owned(args, revision, evidence, executor, snapshot, receipt)
    except Exception as error:
        receipt["status"] = "FAIL"
        receipt["sourceAdmissionErrorType"] = type(error).__name__
        receipt["sourceAdmissionError"] = str(error)
    finally:
        if snapshot is not None:
            try:
                snapshot.close()
                receipt["sourceObserverClosure"] = snapshot.batch_cleanup
            except Exception as error:
                receipt["status"] = "FAIL"
                receipt["sourceObserverClosureErrorType"] = type(error).__name__
        receipt["commands"] = executor.command_receipts
        if receipt["status"] == "BROWSER_PASSED_PENDING_CLOSURE":
            receipt["status"] = "PASS"
        write_json_exclusive(evidence / "receipt.json", receipt)
    if receipt["status"] == "FAIL":
        # Expose completed steps only. All values stay in the sealed receipt.
        checkpoints = ("freshResourceAdmission", "workerExitCode", "workerCustody",
                       "previewProvenance", "discovery", "browser")
        print(json.dumps({"completedChecks": [key for key in checkpoints if key in receipt]}))
    print(json.dumps(public_browser_failure_diagnostics({key: receipt.get(key) for key in
                     ("schema", "candidate", "operation", "status", "browserExecuted",
                      "expectedCaseExecutions", "refreshAdopted", "productionAcceptance")}, receipt)))
    return 0 if receipt["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
