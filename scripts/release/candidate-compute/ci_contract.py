#!/usr/bin/env python3
"""Unarmed exact-source hosted compute-only build contract.

Only the six original local build stages may run after independent source,
toolkit and exact branch activation review. No Actions artifact/cache/custom
image upload, CMS operation, retained runtime artifact or release is provided.
"""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys

HERE = Path(__file__).resolve().parent
TOOLKIT = HERE.parents[2]
REPOSITORY = "davidpovarsky/Razzia"
BRANCH = "review/tadazz-candidate-compute-20261210-8f36"
GIB = 1024 ** 3
MIB = 1024 ** 2
RESERVE = 8 * GIB
BUILD_BUDGET = 1536 * MIB
REPORT_STDOUT_BUDGET = 16 * MIB
NODE_VERSION = "v24.22.0"
NODE_SHA256 = "67ca5783febb8bf85736c79fcdd92c8d6d465a0eb2a082672bcdfa76a506751c"
LOCK_SHA256 = "d192ab3fcbb89595483a3fb69fcdae41b65ebe62b673b536c1c0fff9fac36abd"
MANIFEST = "extensions/src/core/show-library/application-preview-build.json"
STAGES = (
    "dialog-focus-lifecycle", "native-renderer", "native-verify",
    "canonical-web", "canonical-mcp", "canonical-native-host",
)
RUNTIME_DIRECTORIES = ("overlay/web", "overlay/mcp", "overlay/socket", "native-metadata")


def need(value, message):
    if not value:
        raise RuntimeError(message)


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def digest(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for block in iter(lambda: handle.read(MIB), b""):
            h.update(block)
    return h.hexdigest()


def no_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        need(key not in result, "Duplicate JSON property")
        result[key] = value
    return result


def read_json(path):
    path = Path(path)
    need(path.is_file() and not path.is_symlink(), "Regular JSON input required")
    need(path.stat().st_size <= 8 * MIB, "Bounded JSON input exceeded")
    return json.loads(path.read_text(), object_pairs_hook=no_duplicate_keys)


def save(path, value):
    path = Path(path)
    with path.open("x") as handle:
        json.dump(value, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    path.chmod(0o600)


def git(root, *arguments):
    return subprocess.check_output(
        ["git", "-c", "gc.auto=0", "-c", "maintenance.auto=false", *arguments],
        cwd=root, text=True, timeout=20,
        env={**os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_NO_LAZY_FETCH": "1"},
    ).strip()


def full_sha(value, length=40):
    return isinstance(value, str) and re.fullmatch("[0-9a-f]{" + str(length) + "}", value)


def physical_directory(path):
    path = Path(path)
    need(path.is_absolute() and path.resolve(strict=True) == path,
         "Absolute unaliased owned directory required")
    need(path.is_dir() and not path.is_symlink(), "Directory required")
    return path


def admission():
    data = read_json(HERE / "admission.json")
    need(set(data) == {
        "schemaVersion", "state", "mode", "repository", "sourceSha", "sourceTreeOid",
        "sourceAcceptanceReference", "sourceAcceptanceReceiptSha256",
        "toolkitReviewReference", "toolkitReviewReceiptSha256", "activationReference",
        "computeOnly",
    }, "Unexpected compute-only admission schema")
    need(type(data["schemaVersion"]) is int and data["schemaVersion"] == 1,
         "Admission schema version mismatch")
    need(data["state"] == "ACCEPTED_SOURCE_AND_COMPUTE_TOOLKIT",
         "Source-only compute proposal is not armed for execution")
    need(data["mode"] == "COMPUTE_ONLY_NO_RETAINED_ARTIFACT"
         and data["repository"] == REPOSITORY, "Unexpected compute mode or repository")
    need(full_sha(data["sourceSha"]) and full_sha(data["sourceTreeOid"]),
         "Exact accepted source commit and tree are required")
    for key in ("sourceAcceptanceReceiptSha256", "toolkitReviewReceiptSha256"):
        need(full_sha(data[key], 64), "Independent source/toolkit receipt digest required")
    for key in ("sourceAcceptanceReference", "toolkitReviewReference", "activationReference"):
        need(isinstance(data[key], str) and 8 <= len(data[key]) <= 1000
             and "\n" not in data[key] and "\r" not in data[key]
             and "PENDING" not in data[key] and "UNVERIFIED" not in data[key],
             "Concrete reviewed source/toolkit/activation reference required")
    scope = data["computeOnly"]
    need(type(scope) is dict and set(scope) == {
        "runner", "repositoryVisibility", "actionsArtifacts", "actionsCaches",
        "customRunnerImages", "cms", "retainedReleaseArtifact", "maxGeneratedBytes",
    }, "Compute-only scope contract mismatch")
    need(scope["runner"] == "ubuntu-24.04" and scope["repositoryVisibility"] == "public",
         "Only the existing public standard runner scope is admitted")
    for key in ("actionsArtifacts", "actionsCaches", "customRunnerImages", "cms", "retainedReleaseArtifact"):
        need(scope[key] is False, "Persistent storage/CMS operation is outside compute-only scope")
    need(type(scope["maxGeneratedBytes"]) is int and scope["maxGeneratedBytes"] == BUILD_BUDGET,
         "Original 1.5 GiB local generated-output ceiling must remain unchanged")
    return data


def workflow_context(workspace):
    need(os.environ.get("GITHUB_ACTIONS") == "true"
         and os.environ.get("GITHUB_EVENT_NAME") == "push"
         and os.environ.get("GITHUB_REPOSITORY") == REPOSITORY
         and os.environ.get("GITHUB_REF") == "refs/heads/" + BRANCH
         and os.environ.get("TADAZZ_REPOSITORY_PRIVATE") == "false",
         "Only the reviewed public-repository compute branch push is admitted")
    need(os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
         and os.environ.get("RUNNER_OS") == "Linux"
         and os.environ.get("RUNNER_ARCH") == "X64",
         "Only a standard GitHub-hosted Linux x64 runner is admitted")
    expected_workflow = REPOSITORY + "/.github/workflows/tadazz-candidate-compute.yml@refs/heads/" + BRANCH
    need(os.environ.get("GITHUB_WORKFLOW_REF") == expected_workflow,
         "Workflow path/branch identity differs from this reviewed compute lane")
    event = read_json(Path(os.environ["GITHUB_EVENT_PATH"]))
    need(event.get("repository", {}).get("full_name") == REPOSITORY
         and event["repository"].get("private") is False
         and event.get("ref") == "refs/heads/" + BRANCH,
         "Actual push payload is not the admitted public source repository/branch")
    toolkit_sha = os.environ["GITHUB_SHA"]
    need(full_sha(toolkit_sha) and event.get("after") == toolkit_sha
         and git(workspace, "rev-parse", "HEAD") == toolkit_sha,
         "Push, workflow and build toolkit source differ")
    os_release = dict(line.split("=", 1) for line in Path("/etc/os-release").read_text().splitlines()
                      if "=" in line and not line.startswith("#"))
    need(os_release.get("ID", "").strip('"') == "ubuntu"
         and os_release.get("VERSION_ID", "").strip('"') == "24.04",
         "Observed runner OS differs from the ubuntu-24.04 contract")
    return toolkit_sha


def candidate(root, expected, tree=None, generated=False):
    root = physical_directory(root)
    need((root / ".git").is_dir() and not (root / ".git").is_symlink(),
         "Fresh isolated checkout required")
    need(git(root, "rev-parse", "HEAD") == expected, "Candidate HEAD mismatch")
    if tree is not None:
        need(git(root, "rev-parse", "HEAD^{tree}") == tree, "Candidate tree mismatch")
    args = ["diff", "--exit-code", "--no-ext-diff", "--no-textconv", "HEAD"]
    if generated:
        args += ["--", ".", ":(exclude)" + MANIFEST]
    git(root, *args)
    if not generated:
        need(not git(root, "status", "--porcelain", "--untracked-files=no"),
             "Tracked candidate source must be clean")
    need(digest(root / "pnpm-lock.yaml") == LOCK_SHA256, "Reviewed lockfile changed")
    return root


def browser_files(root):
    root = physical_directory(root)
    rows = []
    total = 0
    for path in sorted(root.rglob("*")):
        need(not path.is_symlink(), "Browser input contains a symlink")
        if not path.is_file():
            continue
        size = path.stat().st_size
        total += size
        need(total <= 2 * GIB and len(rows) < 20000,
             "Bounded browser toolchain inventory exceeded")
        rows.append({"path":str(path.relative_to(root)), "bytes":size, "sha256":digest(path)})
    need(rows and any("chromium_headless_shell-1248/" in row["path"] for row in rows),
         "Original Playwright 1.64.0 headless browser revision is absent")
    return rows


def node_identity(node):
    node = Path(node).resolve(strict=True)
    need(node.is_file() and digest(node) == NODE_SHA256,
         "Original Node 24.22.0 x64 binary pin changed")
    output = subprocess.check_output(
        [str(node), "-p", "JSON.stringify({version:process.version,arch:process.arch,modules:process.versions.modules})"],
        text=True, timeout=10,
    )
    value = json.loads(output)
    need(value == {"version":NODE_VERSION, "arch":"x64", "modules":"137"},
         "Original Node toolchain identity changed")
    return {"path":str(node), "sha256":NODE_SHA256, **value}


def validate_toolchain(proof_path, proof_sha, root, node, browsers):
    need(digest(proof_path) == proof_sha, "Toolchain receipt changed")
    proof = read_json(proof_path)
    need(proof["sourceSha"] == git(root, "rev-parse", "HEAD"),
         "Toolchain belongs to a different candidate")
    need(proof["node"] == node_identity(node), "Node binary differs from attestation")
    need(proof["browserRoot"] == str(physical_directory(browsers))
         and proof["browserFiles"] == browser_files(browsers),
         "Installed original browser inputs changed")
    need(proof["lockSha256"] == digest(root / "pnpm-lock.yaml") == LOCK_SHA256,
         "Frozen dependency lock changed")
    return proof


def prepare():
    data = admission()
    workspace = physical_directory(os.environ["GITHUB_WORKSPACE"])
    need(workspace == TOOLKIT, "Toolkit checkout does not match the workflow workspace")
    toolkit_sha = workflow_context(workspace)
    need(not git(workspace, "status", "--porcelain", "--untracked-files=no"),
         "Build toolkit tracked source is dirty")
    run_id, attempt = os.environ["GITHUB_RUN_ID"], os.environ["GITHUB_RUN_ATTEMPT"]
    need(re.fullmatch("[0-9]{1,16}", run_id) and re.fullmatch("[0-9]{1,5}", attempt),
         "Invalid GitHub run identity")
    label = "gh-" + run_id + "-" + attempt
    temp = physical_directory(os.environ["RUNNER_TEMP"])
    state = temp / ("tadazz-compute-" + label)
    browsers = temp / ("tadazz-browsers-" + label)
    need(not state.exists() and not browsers.exists(), "Fresh attempt directories required")
    need(shutil.disk_usage(workspace).free >= RESERVE + BUILD_BUDGET,
         "Original disk admission failed before setup")
    state.mkdir(mode=0o700)
    browsers.mkdir(mode=0o700)
    save(state / "admission-observation.json", {
        "atUtc":now(), "source":data, "toolkitSha":toolkit_sha,
        "admissionSha256":digest(HERE / "admission.json"),
        "repositoryVisibility":"public", "runnerLabel":"ubuntu-24.04",
        "mode":"COMPUTE_ONLY_NO_RETAINED_ARTIFACT", "persistentUploads":False,
        "runId":run_id, "attempt":attempt, "productionChanged":False,
    })
    values = {
        "source_sha":data["sourceSha"], "source_tree":data["sourceTreeOid"],
        "label":label, "state":str(state), "browsers":str(browsers),
        "toolkit_sha":toolkit_sha,
        "source_reference":data["sourceAcceptanceReference"],
        "slot_reference":"github-run:" + run_id + "/attempt:" + attempt,
    }
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as handle:
        for key, value in values.items():
            need("\n" not in value and "\r" not in value, "Invalid output value")
            handle.write(key + "=" + value + "\n")


def attest(args):
    data = admission()
    root = candidate(args.repo, data["sourceSha"], data["sourceTreeOid"])
    state = physical_directory(args.state)
    original = read_json(state / "admission-observation.json")
    need(original["admissionSha256"] == digest(HERE / "admission.json"),
         "Admission changed after source selection")
    pnpm = subprocess.check_output(["pnpm", "--version"], text=True, timeout=10).strip()
    need(re.fullmatch("11\\.[0-9]+\\.[0-9]+", pnpm), "Existing pnpm 11 route required")
    proof = {
        "atUtc":now(), "sourceSha":data["sourceSha"], "sourceTreeOid":data["sourceTreeOid"],
        "toolkitSha":original["toolkitSha"], "node":node_identity(args.node),
        "pnpmVersion":pnpm, "install":"pnpm install --frozen-lockfile --ignore-scripts",
        "lockSha256":digest(root / "pnpm-lock.yaml"),
        "browserRoot":str(physical_directory(args.browsers)),
        "browserFiles":browser_files(args.browsers),
        "sourceAcceptanceReference":data["sourceAcceptanceReference"],
        "sourceAcceptanceReceiptSha256":data["sourceAcceptanceReceiptSha256"],
        "toolkitReviewReference":data["toolkitReviewReference"],
        "productionChanged":False,
    }
    path = state / "toolchain.json"
    save(path, proof)
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as handle:
        handle.write("node=" + proof["node"]["path"] + "\n")
        handle.write("toolchain=" + str(path) + "\n")
        handle.write("toolchain_sha256=" + digest(path) + "\n")


def runtime_inventory(out):
    """Retain the original complete physical runtime inventory checks."""
    result = {}
    for name in RUNTIME_DIRECTORIES:
        folder = physical_directory(out / name)
        rows = []

        def unreadable(error):
            raise RuntimeError("Runtime inventory directory could not be read") from error

        for directory, directories, files in os.walk(folder, followlinks=False, onerror=unreadable):
            for entry in sorted(directories + files):
                path = Path(directory) / entry
                need(not entry.startswith("."),
                     "Runtime contains a hidden descendant outside the original complete-runtime contract")
                info = path.lstat()
                need(stat.S_ISDIR(info.st_mode) if entry in directories
                     else stat.S_ISREG(info.st_mode),
                     "Runtime inventory contains a symlink or non-regular entry")
                if entry in files:
                    rows.append({"path":str(path.relative_to(folder)), "bytes":info.st_size,
                                 "mode":stat.S_IMODE(info.st_mode), "sha256":digest(path)})
        need(rows, "Complete runtime directory has no files")
        result[name] = sorted(rows, key=lambda item: item["path"])
    return result


def verify_producer_binding(out, receipt, closure):
    """Bind current outputs to the worker receipt already pinned by closure."""
    need(digest(out / "receipt.json") == closure.get("runnerReceiptSha256")
         and read_json(out / "receipt.json") == receipt,
         "Original worker receipt does not match physical closure")
    artifact = receipt["artifact"]
    need(digest(out / "runtime-inventory.json") == artifact.get("runtimeInventorySha256"),
         "Producer runtime inventory digest is missing or changed")
    produced = read_json(out / "runtime-inventory.json")
    need(set(produced) == {"schemaVersion", "sourceHead", "directories"}
         and type(produced["schemaVersion"]) is int and produced["schemaVersion"] == 1
         and produced["sourceHead"] == receipt["sourceHead"],
         "Producer runtime inventory belongs to another source or schema")
    current = runtime_inventory(out)
    need(produced["directories"] == current,
         "Complete runtime bytes, modes or file set changed after the producer receipt")
    web = current["overlay/web"]
    expected_web = [{key: row[key] for key in ("path", "bytes", "sha256")} for row in sorted(web, key=lambda row: Path(row["path"]))]
    need(digest(out / "web-inventory.json") == artifact["webInventorySha256"]
         and read_json(out / "web-inventory.json") == expected_web,
         "Original web inventory no longer matches the complete physical web output")
    need(artifact["webRoot"] == str(out / "overlay/web")
         and type(artifact["webFiles"]) is int and artifact["webFiles"] == len(web)
         and type(artifact["webBytes"]) is int
         and artifact["webBytes"] == sum(row["bytes"] for row in web),
         "Original web path/count/byte binding changed")
    scalar_paths = {
        "webIndexSha256":"overlay/web/index.html",
        "nativeManifestSha256":"native-metadata/application-preview-build.json",
        "nativeArtifactSha256":"native-metadata/artifact.json",
        "mcpHtmlSha256":"overlay/mcp/full-show.html",
        "mcpManifestSha256":"overlay/mcp/full-show-artifact.json",
        "hostIndexSha256":"overlay/socket/index.cjs",
        "hostArtifactSha256":"overlay/socket/artifact.json",
    }
    for key, path in scalar_paths.items():
        need(digest(out / path) == artifact[key], "Recorded producer artifact changed: " + key)
    native = read_json(out / "native-metadata/application-preview-build.json")
    native_artifact = read_json(out / "native-metadata/artifact.json")
    verification = read_json(out / "native-metadata/verification.json")
    need(native["files"] == artifact["nativeFiles"] == native_artifact["files"] == verification["files"],
         "Original native file manifests no longer agree")
    web_by_path = {row["path"]:row for row in web}
    for item in artifact["nativeFiles"]:
        need(type(item) is dict and set(item) == {"name", "bytes", "sha256"}
             and isinstance(item["name"], str) and type(item["bytes"]) is int
             and full_sha(item["sha256"], 64), "Invalid original native file record")
        actual = web_by_path.get("tadazz-application-runtime/" + item["name"])
        need(actual is not None and actual["bytes"] == item["bytes"]
             and actual["sha256"] == item["sha256"],
             "Packaged native file differs from the original producer manifest")
    need(verification["verifiedManifest"] is True
         and verification["generatedSourceChanged"] is False
         and verification["liveAuthorityInputs"] == [] and verification["productionChanged"] is False
         and verification["manifestSha256"] == artifact["nativeManifestSha256"]
         and verification["artifactSha256"] == artifact["nativeArtifactSha256"]
         and verification["registrySha256"] == digest(out / "native-metadata/registry.json"),
         "Native verification/registry producer binding changed")
    mcp = read_json(out / "overlay/mcp/full-show-artifact.json")
    host = read_json(out / "overlay/socket/artifact.json")
    need(mcp["sha256"] == artifact["mcpHtmlSha256"]
         and mcp["bytes"] == (out / "overlay/mcp/full-show.html").stat().st_size
         and mcp["resourceUri"] == "ui://tadazz/full-show/v3.html"
         and host["sha256"] == artifact["hostIndexSha256"]
         and host["bytes"] == (out / "overlay/socket/index.cjs").stat().st_size
         and host["fullShowManifestSha256"] == artifact["mcpManifestSha256"],
         "MCP/native-host producer pairing changed")
    return current


def verify_stage_logs(out, results):
    """Bind all six original log byte strings to the producer's recorded hashes."""
    need([stage["name"] for stage in results] == list(STAGES),
         "Original six stage-log identities required")
    bound = {}
    total = 0
    for stage in results:
        name = stage["name"] + ".log"
        path = out / name
        need(path.is_file() and not path.is_symlink()
             and stat.S_ISREG(path.lstat().st_mode), "Original stage log missing or irregular: " + name)
        need(full_sha(stage.get("logSha256"), 64), "Original producer stage-log digest missing")
        total += path.stat().st_size
        need(total <= REPORT_STDOUT_BUDGET, "Original stage logs exceed the existing raw-read bound")
        raw = path.read_bytes()
        need(hashlib.sha256(raw).hexdigest() == stage["logSha256"],
             "Original stage log differs from producer bytes: " + name)
        bound[name] = {"bytes":len(raw), "sha256":stage["logSha256"]}
    return bound


def encode_report_stdout(records, report, budget=REPORT_STDOUT_BUDGET, token=None):
    """Measure the exact stdout packet before emitting any of its bytes."""
    need(type(budget) is int and 0 < budget <= REPORT_STDOUT_BUDGET, "Invalid reporter stdout bound")
    token = token or hashlib.sha256(os.urandom(32)).hexdigest()
    need(full_sha(token, 64), "Invalid workflow-command suspension token")
    chunks = []
    total = 0

    def append(raw):
        nonlocal total
        total += len(raw)
        need(total <= budget, "Encoded reporter stdout byte ceiling exceeded")
        chunks.append(raw)

    append(("::stop-commands::" + token + "\n").encode("ascii"))
    for record in records:
        append((json.dumps(record, ensure_ascii=True) + "\n").encode("utf-8"))
    append(("::" + token + "::\n").encode("ascii"))
    append((json.dumps(report, ensure_ascii=True) + "\n").encode("utf-8"))
    packet = b"".join(chunks)
    need(len(packet) == total, "Reporter byte-accounting mismatch")
    return packet


def compute_report(args):
    """Print bounded producer evidence to ordinary Actions logs; never upload files."""
    data = admission()
    root = physical_directory(args.repo)
    state = physical_directory(args.state)
    observed = read_json(state / "admission-observation.json")
    need(observed["admissionSha256"] == digest(HERE / "admission.json")
         and observed["source"] == data, "Admission changed after preparation")
    need(git(root, "rev-parse", "HEAD") == data["sourceSha"]
         and git(root, "rev-parse", "HEAD^{tree}") == data["sourceTreeOid"],
         "Compute source checkout identity changed")
    out = root / "work/candidate-compute" / args.label
    report = {
        "schemaVersion":1, "mode":"COMPUTE_ONLY_NO_RETAINED_ARTIFACT",
        "atUtc":now(), "sourceSha":data["sourceSha"], "sourceTreeOid":data["sourceTreeOid"],
        "toolkitSha":observed["toolkitSha"], "sourceAcceptance":data["sourceAcceptanceReference"],
        "sourceAcceptanceReceiptSha256":data["sourceAcceptanceReceiptSha256"],
        "toolkitReview":data["toolkitReviewReference"],
        "toolkitReviewReceiptSha256":data["toolkitReviewReceiptSha256"],
        "activationReference":data["activationReference"],
        "status":"FAIL_OR_NOT_EXECUTED", "runtimeArtifactRetained":False,
        "actionsArtifactUpload":False, "actionsCacheUpload":False,
        "customRunnerImageUpload":False, "cmsPerformed":False,
        "releaseReady":False, "deploymentPerformed":False,
        "limitations":"Runner-local outputs only. Logs/summary preserve compute evidence, not a reusable release artifact. No independent product/runtime acceptance is inferred.",
    }
    error = None
    bound_stage_logs = {}
    try:
        out = physical_directory(out)
        receipt = read_json(out / "receipt.json")
        closure = read_json(out / "slot-release.json")
        need(receipt["sourceHead"] == closure["sourceHead"] == data["sourceSha"],
             "Original receipts belong to another source")
        need(receipt["status"] == closure["status"] == "PASS_BUILD_ONLY"
             and closure["closed"] is True and len(closure["physicalProbes"]) == 2
             and closure["observedOriginalCaps"] is True
             and closure["observedOOM"] is False and closure["forced"] == [],
             "Original complete build/physical closure was not accepted")
        need([stage["name"] for stage in receipt["results"]] == list(STAGES)
             and all(stage["status"] == "PASS" and stage["exit"] == 0
                     and stage["signals"] == [] for stage in receipt["results"]),
             "Six original stages did not pass without intervention")
        candidate(root, data["sourceSha"], data["sourceTreeOid"], generated=True)
        runtime = verify_producer_binding(out, receipt, closure)
        bound_stage_logs = verify_stage_logs(out, receipt["results"])
        report.update(
            status="PASS_COMPUTE_ONLY", stages=receipt["results"],
            workerReceiptSha256=digest(out / "receipt.json"),
            physicalClosureSha256=digest(out / "slot-release.json"),
            runtimeInventorySha256=receipt["artifact"]["runtimeInventorySha256"],
            webInventorySha256=receipt["artifact"]["webInventorySha256"],
            directories={name:{"files":len(rows), "bytes":sum(row["bytes"] for row in rows)}
                         for name, rows in runtime.items()},
            completePhysicalRuntimeChecked=True,
            stageLogBinding=bound_stage_logs,
        )
    except Exception as caught:
        error = type(caught).__name__ + ":" + str(caught)
        report["error"] = error

    # Deliberate allowlist: metadata and raw compiler/fixture logs, never built
    # JS/HTML/media, credentials, caches, private inputs or database files.
    names = [
        "launch.json", "preflight.json", "commands.json", "build-public-settings.json",
        "receipt.json", "slot-release.json", "resource-observations.json", "progress.json",
        "web-inventory.json", "runtime-inventory.json", "toolchain.json", "unit.log",
        "dialog-focus-lifecycle/receipt.json",
    ] + [stage + ".log" for stage in STAGES]
    metadata = []
    records = []
    total = 0
    try:
        for name in names:
            path = out / name
            if not path.exists():
                need(name not in bound_stage_logs, "Verified original stage log disappeared: " + name)
                continue
            need(path.resolve(strict=True).is_relative_to(out)
                 and not path.is_symlink() and stat.S_ISREG(path.lstat().st_mode),
                 "Compute evidence is not an owned regular file")
            total += path.stat().st_size
            need(total <= REPORT_STDOUT_BUDGET, "Bounded raw log evidence exceeds16MiB; no upload fallback")
            raw = path.read_bytes()
            if name in bound_stage_logs:
                need(len(raw) == bound_stage_logs[name]["bytes"]
                     and hashlib.sha256(raw).hexdigest() == bound_stage_logs[name]["sha256"],
                     "Original stage log changed while preparing stdout: " + name)
            metadata.append((name, raw))
        if report["status"] == "PASS_COMPUTE_ONLY":
            need(set(bound_stage_logs) <= {name for name, _raw in metadata},
                 "Complete original compiler logs were not selected")
        records = [{"computeEvidenceFile":name, "bytes":len(raw),
                    "sha256":hashlib.sha256(raw).hexdigest(), "utf8":raw.decode("utf-8")}
                   for name, raw in metadata]
        report["loggedEvidence"] = [{"path":name, "bytes":len(raw),
                                     "sha256":hashlib.sha256(raw).hexdigest()}
                                    for name, raw in metadata]
        report["rawEvidenceInputBytes"] = total
        report["completeOriginalStageLogsInStdout"] = report["status"] == "PASS_COMPUTE_ONLY"
    except Exception as caught:
        report["status"] = "FAIL_EVIDENCE_REPORT"
        report["evidenceError"] = type(caught).__name__ + ":" + str(caught)
        report["completeOriginalStageLogsInStdout"] = False
        error = error or report["evidenceError"]
        records = [{"computeEvidenceFile":name, "bytes":len(raw),
                    "sha256":hashlib.sha256(raw).hexdigest(), "contentOmitted":True}
                   for name, raw in metadata]
    report["controlledReporterStdoutBudgetBytes"] = REPORT_STDOUT_BUDGET
    report["stdoutBudgetScope"] = "This reporter's JSON/envelopes/newlines/command frames/final status only; excludes other Actions logs, GitHub framing, stderr and step summary."
    try:
        packet = encode_report_stdout(records, report)
    except Exception as caught:
        report["status"] = "FAIL_EVIDENCE_REPORT"
        report["evidenceError"] = type(caught).__name__ + ":" + str(caught)
        report["completeOriginalStageLogsInStdout"] = False
        report["rawContentsOmittedFromStdout"] = True
        error = error or report["evidenceError"]
        # Preserve bounded partial failure metadata without claiming complete
        # raw logs and without falling back to an artifact/cache upload.
        records = [{"computeEvidenceFile":name, "bytes":len(raw),
                    "sha256":hashlib.sha256(raw).hexdigest(), "contentOmitted":True}
                   for name, raw in metadata]
        packet = encode_report_stdout(records, report)
    sys.stdout.buffer.write(packet)
    sys.stdout.buffer.flush()
    with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a") as summary:
        summary.write("## Exact candidate compute-only result\n\n")
        summary.write("- Status: `" + report["status"] + "`\n")
        summary.write("- Source: `" + data["sourceSha"] + "`\n")
        summary.write("- Source tree: `" + data["sourceTreeOid"] + "`\n")
        summary.write("- Toolkit: `" + observed["toolkitSha"] + "`\n")
        summary.write("- Controlled reporter stdout bytes: `" + str(len(packet)) + "` / `" + str(REPORT_STDOUT_BUDGET) + "`\n")
        summary.write("- Runtime artifact retained: **false**\n")
        summary.write("- Actions artifact/cache/custom-image upload and CMS: **none**\n")
        summary.write("- Release ready: **false**\n\n")
        summary.write("Source-bound build/closure receipts and bounded original logs are in this job's ordinary log. "
                      "Reusable artifact custody and independent product gates remain separate.\n")
    return 0 if error is None and report["status"] == "PASS_COMPUTE_ONLY" else 1


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("prepare", "attest", "report"))
    parser.add_argument("--repo", type=Path)
    parser.add_argument("--state", type=Path)
    parser.add_argument("--node")
    parser.add_argument("--browsers", type=Path)
    parser.add_argument("--label")
    args = parser.parse_args()
    if args.operation == "prepare":
        prepare()
    elif args.operation == "attest":
        attest(args)
    else:
        need(re.fullmatch("gh-[0-9]{1,16}-[0-9]{1,5}", args.label or ""),
             "Invalid original attempt label")
        return compute_report(args)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        # A later failure cannot append unaccounted bytes to the stdout packet.
        print(json.dumps({"status":"BLOCKED_OR_FAILED", "error":str(error)[:2000], "atUtc":now()}), file=sys.stderr)
        sys.exit(1)
