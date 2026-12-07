"""Independent admission for the unchanged eleven-source public preview runner.

Screenshots, the original JSON/log and exact build bytes are retained. The
original runner does not capture Playwright traces; this verifier never calls
its evidence a trace, full-show acceptance or original-artwork approval.
"""

import base64
import datetime
import hashlib
import json
import math
import os
from pathlib import Path
import re
import stat
import struct
import subprocess
import sys
import zlib

import capture_application_preview as custody
from quality_native_auth_ci import file_record, regular_file, require, sha256, verify_web_stop

SCHEMA = "tadazz-public-preview-ci-v1"
RUNNER = "extensions/qa/product-public-preview.mjs"
ORIGINAL_RUNNER_SHA256 = "eefe7a47605b42ba88c18e1098f12ac9cfdd3250fd9b7c71708ffa2db8f71e58"
ORIGIN = "http://127.0.0.1:3000"
ENGINES = ("chromium", "webkit")
IDS = (
    "great-guessoff", "story", "family-mixup", "perfect-pair",
    "birthday-spotlight", "through-the-years", "the-big-12", "classroom",
    "number-quest", "time-travellers", "around-the-world",
)
REVISION = re.compile(r"[0-9a-f]{40}\Z")
HASH = re.compile(r"[0-9a-f]{64}\Z")
SOURCE_PATHS = (
    RUNNER,
    "scripts/qa/ci_public_previews.py",
    "scripts/qa/quality_public_preview_ci.py",
    "scripts/qa/test_quality_public_preview_ci.py",
    "scripts/qa/ci_native_auth.py",
    "scripts/qa/quality_native_auth_ci.py",
    "scripts/qa/capture_application_preview.py",
    "scripts/qa/test_quality_preview_custody.py",
    "scripts/qa/quality_original_assets.py",
    "scripts/qa/socket_shutdown_observation.mjs",
    ".github/workflows/tql-public-previews.yml",
    ".github/actions/setup/action.yml",
    ".github/actions/seal-artifact/action.yml",
    "extensions/qa/build-application-preview.mjs",
    "extensions/qa/site-fixture-server.ts",
    "extensions/site.vite.config.ts",
    "extensions/package.json",
    "packages/web/vite.config.ts",
    "packages/web/package.json",
    "packages/socket/package.json",
    "packages/e2e/package.json",
    "pnpm-lock.yaml", "pnpm-workspace.yaml", "package.json",
    "extensions/src/site/components/game-preview/application-runtime.ts",
    "extensions/src/site/components/game-preview/application-session.ts",
    "extensions/src/site/components/game-preview/runtime-artifact.ts",
    "extensions/src/server/api/public-preview-source.ts",
    "extensions/src/server/api/application-preview-runtime.ts",
    "extensions/src/presentation/show-library-preview/application-runtime-entry.tsx",
    "extensions/src/presentation/tadazz-v4/TadazzV4Stage.tsx",
    "extensions/src/core/show-library/public-demo-catalogue.ts",
    "extensions/src/core/show-library/family-mixup.ts",
    custody.LIBRARY,
)
MAX_JSON = 8 * 1024 * 1024
MAX_PNG = 8 * 1024 * 1024
MAX_BUILD_BYTES = 512 * 1024 * 1024


def load_json(path, root):
    regular_file(path, root)
    require(0 < path.stat().st_size <= MAX_JSON, "JSON evidence size outside bounds")
    return json.loads(path.read_bytes())


def timestamp(value):
    require(isinstance(value, str), "Evidence timestamp absent")
    parsed = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(parsed.utcoffset() == datetime.timedelta(0), "Evidence time is not UTC")
    return parsed


def source_hashes(repository):
    values = {}
    for name in SOURCE_PATHS:
        path = regular_file(repository / name, repository)
        require(path.stat().st_size <= 2 * 1024 * 1024, "Source size outside bounds")
        values[name] = sha256(path)
    require(values[RUNNER] == ORIGINAL_RUNNER_SHA256,
            "The original public-preview runner body changed")
    return values


def candidate_bytes(repository, candidate, expected_hashes):
    """Read actual HEAD and committed bytes, including imports outside the vector."""
    require(REVISION.fullmatch(candidate) is not None, "Invalid candidate revision")
    require(set(expected_hashes) == set(SOURCE_PATHS), "Incomplete source vector")
    environment = {**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_OPTIONAL_LOCKS": "0"}
    prefix = ["git", "-c", "gc.auto=0", "-c", "maintenance.auto=false",
              "-c", "protocol.allow=never"]

    def git(*arguments, data=None):
        return subprocess.run(
            [*prefix, *arguments], cwd=repository, env=environment, input=data,
            capture_output=True, check=True, timeout=15,
        ).stdout

    require(git("rev-parse", "HEAD").decode().strip() == candidate,
            "Actual Git HEAD differs from the tested candidate")
    git("diff", "--exit-code", "--no-ext-diff", "--no-textconv", "HEAD")
    git("ls-files", "--error-unmatch", "--", *SOURCE_PATHS)
    current = source_hashes(repository)
    require(current == expected_hashes, "Current source differs from tested source")
    requests = "".join(candidate + ":" + name + "\n" for name in SOURCE_PATHS).encode()
    raw = git("cat-file", "--batch", data=requests)
    require(len(raw) <= 16 * 1024 * 1024, "Committed source vector exceeded bounds")
    offset = 0
    for name in SOURCE_PATHS:
        newline = raw.find(b"\n", offset)
        require(newline >= offset, "Missing committed source header")
        fields = raw[offset:newline].split()
        require(len(fields) == 3 and fields[1] == b"blob", "Source is not a Git blob")
        size = int(fields[2])
        require(0 <= size <= 2 * 1024 * 1024, "Committed source size outside bounds")
        start = newline + 1
        content = raw[start:start + size]
        require(len(content) == size and raw[start + size:start + size + 1] == b"\n",
                "Truncated committed source")
        require(hashlib.sha256(content).hexdigest() == expected_hashes[name],
                "Tested bytes differ from committed source: " + name)
        offset = start + size + 1
    require(offset == len(raw), "Extra committed source output")
    return current


def verify_png(path, root):
    """Bounded PNG structure and CRC, not an independent visual assessment."""
    regular_file(path, root)
    require(0 < path.stat().st_size <= MAX_PNG, "Screenshot size outside bounds")
    data = path.read_bytes()
    require(data[:8] == b"\x89PNG\r\n\x1a\n", "Screenshot is not PNG")
    offset, count, pixels, seen_data = 8, 0, None, False
    while offset < len(data):
        require(offset + 12 <= len(data), "Truncated PNG chunk")
        length = struct.unpack(">I", data[offset:offset + 4])[0]
        kind = data[offset + 4:offset + 8]
        end = offset + 8 + length
        require(length <= MAX_PNG and end + 4 <= len(data), "PNG chunk size invalid")
        body = data[offset + 8:end]
        crc = struct.unpack(">I", data[end:end + 4])[0]
        require(zlib.crc32(kind + body) & 0xFFFFFFFF == crc, "PNG CRC mismatch")
        if count == 0:
            require(kind == b"IHDR" and length == 13, "PNG header absent")
            pixels = struct.unpack(">II", body[:8])
            require(pixels == (1440, 1000), "Original screenshot viewport changed")
        if kind == b"IDAT":
            require(length > 0, "Empty PNG image payload")
            seen_data = True
        count += 1
        require(count <= 10_000, "PNG chunk count outside bounds")
        offset = end + 4
        if kind == b"IEND":
            require(length == 0 and seen_data and offset == len(data),
                    "Incomplete PNG or trailing bytes")
            return file_record(path, root)
    raise ValueError("PNG end marker missing")


def result_directory(evidence, engine):
    require(engine in ENGINES, "Unknown original browser engine")
    return (evidence / engine / "docs/quality-lab/product-evidence-20261207"
            / ("public-preview-" + engine))


def verify_results(report, engine, directory):
    require(report.get("origin") == ORIGIN, "Wrong original loopback origin")
    require(report.get("evidenceType") ==
            "real-browser-original-application-original-api", "Wrong evidence boundary")
    require(isinstance(report.get("at"), str) and report["at"].endswith("Z"),
            "Original report timestamp absent")
    timestamp(report["at"])
    require(isinstance(report.get("browser"), str) and 0 < len(report["browser"]) <= 128,
            "Actual browser version absent")
    rows = report.get("scenarios")
    require(isinstance(rows, list) and [row.get("id") for row in rows] == list(IDS),
            "Exactly the eleven original source identities and order are required")
    expected_files = {"public-preview-results.json"} | {
        "preview-" + identifier + ".png" for identifier in IDS
    }
    require({path.name for path in directory.iterdir()} == expected_files,
            "Original screenshots missing, duplicated or mixed with failed/reused output")
    screenshots = []
    for row in rows:
        require(row.get("status") == "PASS", "Original preview did not pass: " + row["id"])
        require("error" not in row, "Failed preview error was relabeled as passing")
        require(row.get("openedNative") is True and row.get("closed") is True,
                "Original native readiness or Close was not observed")
        require(isinstance(row.get("firstQuestion"), str) and bool(row["firstQuestion"].strip()),
                "First authored question was not observed")
        require(type(row.get("questionCount")) is int and row["questionCount"] > 0,
                "Original source has no question")
        require(HASH.fullmatch(str(row.get("revision", ""))) is not None,
                "Immutable source revision absent")
        payload = row.get("publicPayload", {})
        require(type(payload.get("status")) is int and payload["status"] == 200
                and HASH.fullmatch(str(payload.get("sha256", ""))) is not None,
                "Original public API result or digest absent")
        require(row.get("errors") == [], "Original browser recorded a page error")
        require(isinstance(row.get("failures"), list), "Resource observations missing")
        for failure in row["failures"]:
            require(isinstance(failure.get("url"), str)
                    and type(failure.get("status")) is int and failure["status"] >= 400,
                    "Malformed resource observation")
            # Preserve the original runner's sole exception exactly.
            require(failure["url"].endswith("/branding/theme.json"),
                    "Original runtime resource failed")
        for phase in ("initialPhase", "phase"):
            require(isinstance(row.get(phase), str) and bool(row[phase]),
                    "Original native phase observation absent")
        elapsed = row.get("elapsedMs")
        require(type(elapsed) in (int, float) and math.isfinite(elapsed) and elapsed >= 0,
                "Original duration invalid")
        images = row.get("images")
        require(isinstance(images, list), "Original image observations missing")
        for image in images:
            require(image.get("complete") is True and type(image.get("width")) is int
                    and image["width"] > 0, "Rendered image did not decode")
        screenshots.append(verify_png(directory / ("preview-" + row["id"] + ".png"),
                                      directory))
    return {"engine": engine, "sourceIds": list(IDS), "actualCases": len(rows),
            "browserVersion": report["browser"], "screenshots": screenshots,
            "traceEvidence": "NOT_CAPTURED_BY_ORIGINAL_RUNNER",
            "scope": "First authored question, rendered images and Close only"}


def verify_command(receipt, command, cwd, outer_seconds):
    require(receipt.get("command") == command and receipt.get("cwd") == str(cwd),
            "Unexpected original command or working directory")
    require(type(receipt.get("outerBoundSeconds")) is int
            and receipt["outerBoundSeconds"] == outer_seconds,
            "Original outer command bound changed")
    require(receipt.get("state") == "COMPLETED" and receipt.get("exit") == 0,
            "Original command failed or did not complete")
    cleanup = receipt.get("cleanup", {})
    require(cleanup.get("started") is True and cleanup.get("exit") == 0
            and cleanup.get("forced") is False and cleanup.get("groupAbsent") is True,
            "Original command cleanup did not complete normally")
    pid = cleanup.get("pid")
    require(type(pid) is int and pid > 0, "Original command cleanup PID absent")
    require(receipt.get("launch") == {
        "pid": pid, "processGroup": pid, "cwd": str(cwd), "startNewSession": True,
    }, "Command cleanup is not bound to its original owned process group")


def verify_preflights(evidence, repository, candidate, python_executable):
    require(python_executable == sys.executable,
            "Preflight Python differs from the actual verifier executable")
    commands = (
        ("verifier-controls", [python_executable, "-m", "unittest", "discover", "-s",
                               "scripts/qa", "-p", "test_quality_public_preview_ci.py", "-v"], 90),
        ("original-assets", [python_executable, "scripts/qa/quality_original_assets.py",
                             "--output", str(evidence / "original-assets.json")], 30),
        ("preview-build", ["node", "extensions/qa/build-application-preview.mjs"], 360),
        ("preview-capture", [python_executable, "scripts/qa/capture_application_preview.py",
                             "--repo-root", str(repository), "--candidate", candidate,
                             "--output", str(evidence / "preview-provenance")], 90),
    )
    for name, command, seconds in commands:
        receipt = load_json(evidence / (name + "-command.json"), evidence)
        verify_command(receipt, command, repository, seconds)


def verify_servers(receipt, repository, candidate, dist):
    require(receipt.get("schema") == SCHEMA and receipt.get("candidate") == candidate,
            "Wrong server receipt candidate")
    require(receipt.get("state") == "COMPLETED", "Original server group incomplete")
    require(receipt.get("authMode") == {"accountsEnabled": False, "socialProviders": []},
            "Wrong isolated original auth configuration")
    require(receipt.get("publicPreviewEnvironment") == {
        "TADAZZ_INLINE_GAME_PREVIEW_ENABLED": "true",
        "TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED": "true",
    }, "Original public preview backend flags are missing or disabled")
    require(receipt.get("portsClosed") == {"3000": True, "3001": True},
            "Original ports remain open or unobserved")
    require(receipt.get("configOwned") is True and receipt.get("configArchived") is True,
            "Owned original config was not preserved and removed from the source path")
    require(receipt.get("sourceUnchanged") is True, "Server source changed")
    require(receipt.get("browserExits") == {"chromium": 0, "webkit": 0},
            "Original browser group recorded a failure")
    for role in ("api", "web"):
        cleanup = receipt.get("cleanup", {}).get(role, {})
        require(cleanup.get("started") is True and cleanup.get("forced") is False
                and cleanup.get("groupAbsent") is True, "Owned server cleanup incomplete")
        pid = cleanup.get("pid")
        require(type(pid) is int and pid > 0, "Owned server PID absent")
        cwd = repository if role == "api" else repository / "packages/web"
        require(receipt.get("launches", {}).get(role) == {
            "pid": pid, "processGroup": pid, "cwd": str(cwd), "startNewSession": True,
        }, "Server launch is not bound to its original owned group")
    require(receipt["cleanup"]["api"].get("exit") == 0,
            "Original API server did not stop normally")
    loader = repository / "packages/socket/node_modules/tsx/dist/loader.mjs"
    require(receipt.get("commands", {}).get("api") ==
            ["node", "--import", str(loader), "extensions/qa/site-fixture-server.ts"],
            "Unexpected original API command")
    require(receipt.get("commands", {}).get("web") == [
        "node", "node_modules/vite/bin/vite.js", "preview",
        "--port", "3000", "--strictPort", "--host", "127.0.0.1",
        "--configLoader", "runner", "--outDir", str(dist),
    ], "Unexpected original Vite command")
    verify_web_stop(receipt, repository, dist)


def build_inventory(dist):
    require(dist.is_dir() and not dist.is_symlink() and dist.resolve() == dist,
            "Original build directory is absent or aliased")
    rows = []
    total = 0
    entries = 0
    for path in sorted(dist.rglob("*")):
        entries += 1
        require(entries <= 10_000, "Build entry count outside bounds")
        mode = path.lstat().st_mode
        require(not stat.S_ISLNK(mode), "Build entry is a symlink")
        if stat.S_ISDIR(mode):
            continue
        require(stat.S_ISREG(mode), "Build entry is not a regular file")
        total += path.stat().st_size
        require(total <= MAX_BUILD_BYTES, "Build inventory exceeds 512MiB")
        rows.append(file_record(path, dist))
    return rows


def verify_build(build, repository, candidate, dist, hashes):
    expected = [
        "node", "--experimental-strip-types", "packages/web/node_modules/vite/bin/vite.js",
        "build", "--config", "extensions/site.vite.config.ts", "--configLoader", "runner",
        "--outDir", str(dist),
    ]
    require(build.get("candidate") == candidate and build.get("sourceHashes") == hashes,
            "Build source differs from candidate")
    require(build.get("siteEnabled") is True and build.get("inlinePreviewEnabled") is True,
            "Build did not use the original public site and native preview")
    require(re.match(r"^v26\.", str(build.get("node", ""))) is not None,
            "Dedicated CI build did not use Node26")
    require(build.get("toolchain", {}).get("node") == build.get("node"),
            "Build toolchain mismatch")
    verify_command(build, expected, repository, 360)
    files = build.get("files")
    require(isinstance(files, list) and bool(files), "Build files absent")
    current = build_inventory(dist)
    require(files == current, "Built files changed or were omitted")
    require("index.html" in {row["path"] for row in files}, "Original site index absent")
    return {"files": len(files), "bytes": sum(row["bytes"] for row in files)}


def verify_preview(directory, repository, candidate, helper_sha):
    receipt = load_json(directory / "receipt.json", directory)
    require(receipt.get("status") == "COMPLETE" and receipt.get("errors") == []
            and receipt.get("candidateCommit") == candidate
            and receipt.get("headBefore") == candidate and receipt.get("headAfter") == candidate,
            "Original preview custody incomplete or wrong candidate")
    require(receipt.get("captureKind") == "local-tree"
            and receipt.get("cleanup", {}).get("complete") is True
            and receipt.get("gitBatchCleanup", {}).get("complete") is True,
            "Original preview custody cleanup incomplete")
    require(receipt.get("captureTool", {}).get("sha256") == helper_sha,
            "Preview capture helper differs from committed source")
    raw = {name: custody.read_regular(directory / "raw", name, custody.RAW_LIMITS[name])
           for name in custody.RAW_PATHS}
    require({row.get("name") for row in receipt.get("files", [])} == set(raw)
            and len(receipt["files"]) == 6, "Six raw preview files required")
    for row in receipt["files"]:
        require(row.get("sourcePath") == custody.RAW_PATHS[row["name"]]
                and row.get("bytes") == len(raw[row["name"]])
                and row.get("sha256") == custody.sha(raw[row["name"]]),
                "Captured preview bytes changed")
    snapshot = custody.GitSnapshot(repository, candidate, custody.Executor())
    try:
        original = snapshot.blob(custody.MANIFEST, retain=True)
        committed = receipt.get("committedManifest", {})
        require(committed.get("sha256") == original["sha256"]
                and committed.get("bytes") == original["bytes"]
                and base64.b64decode(committed.get("originalBytesBase64", ""), validate=True)
                == original["data"], "Original committed preview pin differs")
        validated = custody.verify_bundle(raw, snapshot, original["data"])
        snapshot.finish([row["path"] for row in validated["source"]["firstPartyInputs"]])
    finally:
        snapshot.close()
    require(snapshot.batch_cleanup.get("complete") is True, "Verifier Git cleanup incomplete")
    require(receipt.get("validation") == validated, "Preview validation receipt changed")
    verification = json.loads(raw["verification.json"])
    require(verification["mode"] == "generate-manifest"
            and verification["verifiedManifest"] is False,
            "This CI lane requires explicitly labelled generation evidence")
    require(receipt.get("scope", {}).get("strictStagingAdmission") is False
            and receipt["scope"].get("crossEnvironmentReproduction") is False,
            "Generated preview was mislabeled as strict reproduction")
    return raw, validated


def verify_all(evidence, repository, candidate, dist):
    evidence = evidence.resolve(strict=True)
    repository = repository.resolve(strict=True)
    dist = dist.resolve(strict=True)
    run = load_json(evidence / "run.json", evidence)
    require(run.get("schema") == SCHEMA and run.get("candidate") == candidate
            and run.get("state") == "COMPLETED" and run.get("exit") == 0,
            "Public preview run did not complete")
    require(run.get("headUnchanged") is True and run.get("sourceUnchanged") is True
            and run.get("manifestRestored") is True
            and run.get("original153Changed") is False
            and run.get("verifierControlsExit") == 0,
            "Source, restoration or verifier controls incomplete")
    require(run.get("engines") == list(ENGINES) and run.get("sourceIds") == list(IDS),
            "Original engine/source matrix changed")
    require(run.get("traceEvidence") == "NOT_CAPTURED_BY_ORIGINAL_RUNNER",
            "Trace coverage was overstated")
    hashes = run.get("sourceHashes", {})
    candidate_bytes(repository, candidate, hashes)
    verify_preflights(evidence, repository, candidate, run.get("pythonExecutable"))
    build = load_json(evidence / "build.json", evidence)
    require(build.get("toolchain") == run.get("toolchain"), "Run/build toolchains differ")
    built = verify_build(build, repository, candidate, dist, hashes)
    raw, validation = verify_preview(
        evidence / "preview-provenance", repository, candidate,
        hashes["scripts/qa/capture_application_preview.py"],
    )
    for name in ("renderer.mjs", "renderer.css"):
        file = regular_file(dist / "tadazz-application-runtime" / name, dist)
        require(file.read_bytes() == raw[name], "Packaged native renderer differs from captured build")
    servers = load_json(evidence / "servers.json", evidence)
    verify_servers(servers, repository, candidate, dist)
    archived = evidence / "config.private.snapshot"
    require(archived.is_dir() and not archived.is_symlink()
            and archived.resolve() == archived,
            "Original owned configuration archive is absent or aliased")
    config = repository / "packages/e2e/.config"
    require(not config.exists() and not config.is_symlink(),
            "Original source configuration was not removed")
    engine_results = []
    for engine in ENGINES:
        directory = result_directory(evidence, engine)
        command = load_json(evidence / engine / "browser-command.json", evidence)
        require(command.get("browserEnvironment") ==
                {"TQL_BROWSER": engine, "TQL_PRODUCT_ORIGIN": ORIGIN},
                "Original browser engine/origin environment changed")
        verify_command(command, ["node", str(repository / RUNNER)],
                       evidence / engine / "runner-cwd", 600)
        report = load_json(directory / "public-preview-results.json", evidence)
        require(timestamp(command.get("startedAt")) <= timestamp(report.get("at"))
                <= timestamp(command.get("finishedAt")),
                "Original report is outside its actual browser command interval")
        engine_results.append(verify_results(report, engine, directory))
    return {
        "schema": SCHEMA, "candidate": candidate, "status": "PASS",
        "actualOriginalJourneys": 22, "sourceIds": list(IDS),
        "engines": engine_results, "build": built,
        "previewGeneration": {"mode": "generate-manifest", "strictStagingAdmission": False,
                              "firstPartyInputs": len(validation["source"]["firstPartyInputs"])},
        "traceEvidence": "NOT_CAPTURED_BY_ORIGINAL_RUNNER",
        "limits": ["Not full rounds or original-artwork approval",
                   "No production, account, payment or PSTN acceptance",
                   "The original optional branding resource exception is unchanged"],
    }
