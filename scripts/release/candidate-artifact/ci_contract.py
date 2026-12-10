#!/usr/bin/env python3
"""Source-only proposal: exact-candidate CI admission, toolchain and sealed custody.

This module never deploys, mutates a provider, or accepts product behavior.
The checked-in admission is deliberately unarmed until independent source,
workflow and existing artifact-storage entitlement receipts are recorded.
"""
import argparse
import datetime
import hashlib
import importlib.util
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
BRANCH = "review/tadazz-candidate-artifact-20261210-8f36"
GIB = 1024 ** 3
MIB = 1024 ** 2
RESERVE = 8 * GIB
BUILD_BUDGET = 1536 * MIB
UPLOAD_INPUT_BUDGET = 2 * GIB
NODE_VERSION = "v24.22.0"
NODE_SHA256 = "67ca5783febb8bf85736c79fcdd92c8d6d465a0eb2a082672bcdfa76a506751c"
LOCK_SHA256 = "d192ab3fcbb89595483a3fb69fcdae41b65ebe62b673b536c1c0fff9fac36abd"
SEALER_SHA256 = "2e443362de44f4e7dce619170aec7cbbc8e385a3122ad4038e84db52007eeb2b"
RECIPIENT_SHA256 = "4e12395e13121435ed1fc4c7deaf83b652d3c22c309fd2df56e7899a6aacefec"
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
        "schemaVersion", "state", "repository", "sourceSha", "sourceTreeOid",
        "sourceAcceptanceReference", "sourceAcceptanceReceiptSha256",
        "toolkitReviewReference", "artifactStorage",
    }, "Unexpected admission schema")
    need(type(data["schemaVersion"]) is int and data["schemaVersion"] == 1,
         "Admission schema version mismatch")
    need(data["state"] == "ACCEPTED_SOURCE_AND_BUILD_TOOLKIT",
         "Source-only proposal is not armed for execution")
    need(data["repository"] == REPOSITORY, "Unexpected source repository")
    need(full_sha(data["sourceSha"]) and full_sha(data["sourceTreeOid"]),
         "Exact accepted source commit and tree are required")
    need(full_sha(data["sourceAcceptanceReceiptSha256"], 64),
         "Independent exact-source receipt digest is required")
    for key in ("sourceAcceptanceReference", "toolkitReviewReference"):
        need(isinstance(data[key], str) and 8 <= len(data[key]) <= 1000
             and "\n" not in data[key] and "\r" not in data[key]
             and "PENDING" not in data[key] and "UNVERIFIED" not in data[key],
             "Concrete reviewed receipt reference is required")
    storage = data["artifactStorage"]
    need(type(storage) is dict and set(storage) == {
        "state", "reference", "retentionDays", "maxRuntimeSourceBytes", "maxUploadInputBytes",
    }, "Artifact storage contract mismatch")
    need(storage["state"] == "VERIFIED_NO_NEW_CHARGE",
         "Existing no-new-charge artifact entitlement must be established")
    need(isinstance(storage["reference"], str) and 8 <= len(storage["reference"]) <= 1000
         and "\n" not in storage["reference"] and "\r" not in storage["reference"],
         "Artifact entitlement evidence reference is required")
    need(type(storage["retentionDays"]) is int and storage["retentionDays"] == 1,
         "This proposal permits one day of artifact retention only")
    need(type(storage["maxRuntimeSourceBytes"]) is int
         and storage["maxRuntimeSourceBytes"] == BUILD_BUDGET,
         "Original 1.5 GiB output ceiling must remain unchanged")
    need(type(storage["maxUploadInputBytes"]) is int
         and storage["maxUploadInputBytes"] == UPLOAD_INPUT_BUDGET,
         "Admitted two-file upload input ceiling must remain 2 GiB")
    return data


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
    need(os.environ.get("GITHUB_ACTIONS") == "true"
         and os.environ.get("GITHUB_EVENT_NAME") == "push"
         and os.environ.get("GITHUB_REPOSITORY") == REPOSITORY
         and os.environ.get("GITHUB_REF") == "refs/heads/" + BRANCH
         and os.environ.get("TADAZZ_REPOSITORY_PRIVATE") == "false",
         "Only the reviewed public-repository branch push is admitted")
    toolkit_sha = os.environ["GITHUB_SHA"]
    need(full_sha(toolkit_sha) and git(workspace, "rev-parse", "HEAD") == toolkit_sha,
         "Workflow and build toolkit source differ")
    need(not git(workspace, "status", "--porcelain", "--untracked-files=no"),
         "Build toolkit tracked source is dirty")
    run_id, attempt = os.environ["GITHUB_RUN_ID"], os.environ["GITHUB_RUN_ATTEMPT"]
    need(re.fullmatch("[0-9]{1,16}", run_id) and re.fullmatch("[0-9]{1,5}", attempt),
         "Invalid GitHub run identity")
    label = "gh-" + run_id + "-" + attempt
    temp = physical_directory(os.environ["RUNNER_TEMP"])
    state = temp / ("tadazz-candidate-" + label)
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
    """Inventory physical runtime bytes independently of the sealer's filters."""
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
                     "Runtime contains a hidden descendant excluded by the original sealer")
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


def require_complete_runtime_selection(out, files, inventory):
    expected = {out / name / row["path"] for name in RUNTIME_DIRECTORIES
                for row in inventory[name]}
    selected = {path for path in files
                if any(path.is_relative_to(out / name) for name in RUNTIME_DIRECTORIES)}
    need(selected == expected, "Original sealer selection omits or adds a runtime file")


def upload_input_size(output, maximum):
    """Bound the two actual upload inputs, not GitHub's later ZIP/storage bytes."""
    need(type(maximum) is int and maximum == UPLOAD_INPUT_BUDGET,
         "Admitted two-file upload input ceiling must remain 2 GiB")
    output = physical_directory(output)
    names = {"evidence.cms", "receipt.json"}
    need({path.name for path in output.iterdir()} == names,
         "Upload inputs must contain exactly the original two sealed files")
    total = 0
    for name in names:
        info = (output / name).lstat()
        need(stat.S_ISREG(info.st_mode), "Upload input must be a regular file")
        total += info.st_size
    need(total <= maximum, "Admitted two-file upload input byte ceiling exceeded")
    return total


def sealed_custody(args):
    data = admission()
    root = physical_directory(args.repo)
    need(git(root, "rev-parse", "HEAD") == data["sourceSha"]
         and git(root, "rev-parse", "HEAD^{tree}") == data["sourceTreeOid"],
         "Build evidence checkout identity changed")
    out = physical_directory(root / "work" / "candidate-artifacts" / args.label)
    receipt_error = None
    try:
        receipt = read_json(out / "receipt.json") if (out / "receipt.json").is_file() else None
    except Exception as error:
        receipt = None
        receipt_error = type(error).__name__
    closure = read_json(out / "slot-release.json")
    need(closure["sourceHead"] == data["sourceSha"]
         and (receipt is None or receipt["sourceHead"] == data["sourceSha"]),
         "Build receipt source does not match admitted candidate")
    need(closure["closed"] is True and len(closure["physicalProbes"]) == 2,
         "Original two-probe physical closure is required before artifact custody")
    success = receipt is not None and receipt["status"] == closure["status"] == "PASS_BUILD_ONLY"
    runtime = None
    if success:
        candidate(root, data["sourceSha"], data["sourceTreeOid"], generated=True)
        need([stage["name"] for stage in receipt["results"]] == list(STAGES)
             and all(stage["status"] == "PASS" for stage in receipt["results"]),
             "Six original build stages were not all accepted")
        runtime = verify_producer_binding(out, receipt, closure)
    allowed = [
        "launch.json", "preflight.json", "source-before.json", "source-after.json",
        "commands.json", "build-public-settings.json", "receipt.json", "slot-release.json",
        "resource-observations.json", "active-stage.json", "progress.json",
        "web-inventory.json", "runtime-inventory.json", "application-preview-build.before.json",
        "toolchain.json", "unit.log",
    ] + [stage + ".log" for stage in STAGES]
    patterns = [str(out / name) for name in allowed if (out / name).is_file()]
    if (out / "dialog-focus-lifecycle").is_dir():
        patterns.append(str(out / "dialog-focus-lifecycle"))
    if success:
        for name in RUNTIME_DIRECTORIES:
            need((out / name).is_dir(), "Complete canonical artifact directory is missing")
            patterns.append(str(out / name))
    sealer_path = root / "scripts/qa/seal_artifact.py"
    need(digest(sealer_path) == SEALER_SHA256, "Original CMS sealer source pin changed")
    spec = importlib.util.spec_from_file_location("original_tadazz_sealer", sealer_path)
    sealer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sealer)
    temp = physical_directory(args.runner_temp)
    files = sealer.select_files("\n".join(patterns), root, temp)
    need(files, "No original build evidence exists")
    if success:
        require_complete_runtime_selection(out, files, runtime)
    total = sum(path.stat().st_size for path in files)
    need(total <= BUILD_BUDGET, "Original 1.5 GiB artifact ceiling exceeded")
    for path in files:
        relative = path.relative_to(out)
        need(not any(part in {".git", "node_modules", "home", "private", "customer-data"}
                     or part.startswith(".env") for part in relative.parts),
             "Excluded private/runtime input selected")
        need(path.suffix.lower() not in {".sqlite", ".sqlite3", ".db", ".key", ".p12", ".pfx"}
             and not path.name.endswith(("-wal", "-shm")),
             "Database or private credential material selected")
    manifest = {
        "atUtc":now(), "sourceSha":data["sourceSha"], "sourceTreeOid":data["sourceTreeOid"],
        "toolkitSha":read_json(Path(args.state) / "admission-observation.json")["toolkitSha"],
        "status":"PASS_BUILD_ONLY" if success else "FAIL_ORIGINAL_EVIDENCE_ONLY",
        "releaseReady":False, "deploymentPerformed":False,
        "fullRuntimeIncluded":success, "retentionDays":1,
        "originalWorkerReceiptPresent":receipt is not None,
        "originalWorkerReceiptReadError":receipt_error,
        "producerBinding":{
            "workerReceiptSha256":closure["runnerReceiptSha256"],
            "runtimeInventorySha256":receipt["artifact"]["runtimeInventorySha256"],
            "webInventorySha256":receipt["artifact"]["webInventorySha256"],
            "completeRuntimeSelectionVerified":True,
        } if success else None,
        "trackedSourceStatusObserved":git(root, "status", "--porcelain", "--untracked-files=no"),
        "sourceAcceptance":data["sourceAcceptanceReference"],
        "sourceAcceptanceReceiptSha256":data["sourceAcceptanceReceiptSha256"],
        "toolkitReview":data["toolkitReviewReference"],
        "storageEntitlement":data["artifactStorage"],
        "files":[{"path":str(path.relative_to(out)), "bytes":path.stat().st_size,
                  "mode":stat.S_IMODE(path.stat().st_mode), "sha256":digest(path)} for path in files],
        "excluded":"Database/WAL/SHM, environment files, private keys, checkout/dependencies/home, live captures and provider/account data. The focus fixture contains only its original synthetic checks.",
    }
    handoff = out / "COMPLETE_ARTIFACT_HANDOFF.json"
    save(handoff, manifest)
    patterns.append(str(handoff))
    # The original sealer keeps a gzip archive and CMS output at peak. Reserve
    # both from current measured source bytes; never consume the 8 GiB reserve.
    source_bytes = total + handoff.stat().st_size
    packaging_allocation = 2 * (source_bytes + 16 * MIB)
    need(source_bytes <= BUILD_BUDGET, "Final artifact manifest exceeds original ceiling")
    for folder in (root, temp):
        need(shutil.disk_usage(folder).free >= RESERVE + packaging_allocation,
             "Insufficient reserve for the original archive plus encrypted envelope")
    cert = root / ".github/actions/seal-artifact/recipient.pem"
    fingerprint_path = root / ".github/actions/seal-artifact/recipient.sha256"
    fingerprint = fingerprint_path.read_text().strip()
    need(fingerprint == RECIPIENT_SHA256, "Existing approved artifact recipient changed")
    output, encrypted = sealer.seal(
        "\n".join(patterns), root, temp, cert, fingerprint, data["sourceSha"], "error",
    )
    sealer.validate_upload(output, cert, fingerprint)
    need(encrypted["sourceCommit"] == data["sourceSha"],
         "Sealed receipt bound the toolkit instead of the source")
    need(encrypted["totalSourceBytes"] == source_bytes,
         "Original sealer selected a different artifact set")
    need(shutil.disk_usage(root).free >= RESERVE
         and shutil.disk_usage(temp).free >= RESERVE,
         "Original free-space reserve was not preserved during packaging")
    for item in manifest["files"]:
        path = out / item["path"]
        need(digest(path) == item["sha256"] and path.stat().st_size == item["bytes"]
             and stat.S_IMODE(path.stat().st_mode) == item["mode"],
             "Artifact changed after source-bound sealing")
    if success:
        need(verify_producer_binding(out, receipt, closure) == runtime,
             "Runtime producer binding changed during sealing")
        require_complete_runtime_selection(out, sealer.select_files("\n".join(patterns), root, temp), runtime)
        candidate(root, data["sourceSha"], data["sourceTreeOid"], generated=True)
    else:
        need(git(root, "rev-parse", "HEAD") == data["sourceSha"],
             "Failure evidence source identity changed during sealing")
    upload_bytes = upload_input_size(output, data["artifactStorage"]["maxUploadInputBytes"])
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as handle:
        handle.write("upload_dir=" + str(output) + "\n")
        handle.write("artifact_status=" + manifest["status"] + "\n")
    print(json.dumps({
        "sourceSha":data["sourceSha"], "status":manifest["status"],
        "handoffSha256":digest(handoff), "encryptedSha256":encrypted["encryptedSha256"],
        "encryptedBytes":encrypted["encryptedBytes"],
        "uploadInputBytes":upload_bytes, "maxUploadInputBytes":UPLOAD_INPUT_BUDGET,
        "releaseReady":False,
    }))


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("prepare", "attest", "seal"))
    parser.add_argument("--repo", type=Path)
    parser.add_argument("--state", type=Path)
    parser.add_argument("--node")
    parser.add_argument("--browsers", type=Path)
    parser.add_argument("--label")
    parser.add_argument("--runner-temp", type=Path)
    args = parser.parse_args()
    if args.operation == "prepare":
        prepare()
    elif args.operation == "attest":
        attest(args)
    else:
        need(re.fullmatch("gh-[0-9]{1,16}-[0-9]{1,5}", args.label or ""),
             "Invalid original attempt label")
        sealed_custody(args)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"status":"BLOCKED_OR_FAILED", "error":str(error), "atUtc":now()}))
        sys.exit(1)
