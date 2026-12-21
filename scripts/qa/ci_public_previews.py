"""Run the unchanged original public-preview script in its own isolated CI lane."""

import argparse
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request

import capture_application_preview as custody
from ci_native_auth import (
    clean_environment, evidence_bytes, now, port_closed, read_toolchain,
    save, stop_owned, wait_ready,
)
from quality_native_auth_ci import regular_file, require
from quality_public_preview_ci import (
    ENGINES, IDS, ORIGIN, ORIGINAL_RUNNER_SHA256, RUNNER, SCHEMA,
    build_inventory, candidate_bytes, load_json, result_directory, source_hashes, verify_all,
)

REPOSITORY = Path(__file__).resolve().parents[2]
MAX_EVIDENCE_BYTES = 64 * 1024 * 1024
MIN_FREE_BYTES = 768 * 1024 * 1024


def git(*arguments):
    return subprocess.run(
        ["git", "-c", "gc.auto=0", "-c", "maintenance.auto=false",
         "-c", "protocol.allow=never", *arguments],
        cwd=REPOSITORY,
        env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_OPTIONAL_LOCKS": "0"},
        capture_output=True, check=True, timeout=15,
    ).stdout


def budget(evidence):
    require(evidence_bytes(evidence) <= MAX_EVIDENCE_BYTES,
            "64MiB public preview evidence budget exceeded; originals retained")
    space = os.statvfs(REPOSITORY)
    require(space.f_bavail * space.f_frsize >= MIN_FREE_BYTES,
            "768MiB free-space reserve reached; originals retained")


def first_party_roots():
    for name in ("packages/common/src", "packages/socket/src",
                 "packages/web/src", "extensions/src"):
        path = REPOSITORY / name
        require(path.resolve(strict=True) == path and not path.is_symlink(),
                "First-party workspace root is aliased")
    for owner in ("packages/web", "packages/socket", "packages/e2e", "extensions"):
        for dependency, target in (("common", "packages/common"), ("socket", "packages/socket"),
                                   ("web", "packages/web"), ("extensions", "extensions")):
            path = REPOSITORY / f"{owner}/node_modules/@razzia/{dependency}"
            if path.exists():
                require(path.resolve() == REPOSITORY / target,
                        "Workspace dependency resolves outside this checkout")


def source_stable(candidate, hashes, *, generated_manifest):
    require(git("rev-parse", "HEAD").decode().strip() == candidate, "Candidate HEAD changed")
    arguments = ["diff", "--exit-code", "--no-ext-diff", "--no-textconv", "HEAD"]
    if generated_manifest:
        arguments.extend(["--", ".", ":(exclude)" + custody.MANIFEST])
    git(*arguments)
    require(source_hashes(REPOSITORY) == hashes, "Original public-preview source changed")


def run_command(name, command, cwd, env, directory, evidence, seconds, servers=()):
    """Retain terminal metadata even on timeout, startup or evidence-budget failure."""
    receipt = {"schema": SCHEMA, "command": command, "cwd": str(cwd),
               "startedAt": now(), "state": "STARTING", "outerBoundSeconds": seconds}
    process = None
    handle = None
    try:
        handle = (directory / (name + ".log")).open("xb")
        process = subprocess.Popen(command, cwd=cwd, env=env, stdout=handle,
                                   stderr=subprocess.STDOUT, start_new_session=True)
        receipt["launch"] = {"pid": process.pid, "processGroup": os.getpgid(process.pid),
                             "cwd": str(cwd), "startNewSession": True}
        receipt["state"] = "RUNNING"
        save(directory / (name + "-command.json"), receipt)
        deadline = time.monotonic() + seconds
        while process.poll() is None:
            require(time.monotonic() < deadline, "Bounded original command timed out")
            require(all(server.poll() is None for server in servers),
                    "Original server exited during browser execution")
            budget(evidence)
            time.sleep(0.2)
        receipt.update(state="COMPLETED", exit=process.returncode)
    except Exception as error:
        receipt.update(state="ERROR", errorType=type(error).__name__, error=str(error))
    finally:
        receipt["cleanup"] = stop_owned(process)
        receipt["exit"] = None if process is None else process.returncode
        if handle is not None:
            handle.close()
        receipt["finishedAt"] = now()
        path = directory / (name + "-command.json")
        save(path, receipt, replace=path.exists())
    return receipt


def command_passed(receipt):
    return (receipt.get("state") == "COMPLETED" and receipt.get("exit") == 0
            and receipt.get("cleanup", {}).get("forced") is False
            and receipt.get("cleanup", {}).get("groupAbsent") is True)


def run_browsers(evidence, dist, env, candidate, hashes):
    loader = REPOSITORY / "packages/socket/node_modules/tsx/dist/loader.mjs"
    config = REPOSITORY / "packages/e2e/.config"
    commands = {
        "api": ["node", "--import", str(loader), "extensions/qa/site-fixture-server.ts"],
        "web": ["node", "node_modules/vite/bin/vite.js", "preview",
                "--port", "3000", "--strictPort", "--host", "127.0.0.1",
                "--configLoader", "runner", "--outDir", str(dist)],
    }
    receipt = {"schema": SCHEMA, "candidate": candidate, "commands": commands,
               "launches": {}, "startedAt": now(), "state": "STARTING",
               "externalNetwork": "Original Hono fixture rejects outbound fetch; no account/provider action",
               "originalRunnerSha256": ORIGINAL_RUNNER_SHA256,
               "traceEvidence": "NOT_CAPTURED_BY_ORIGINAL_RUNNER"}
    save(evidence / "servers.json", receipt)
    api = web = None
    handles = []
    owned = False
    try:
        require(loader.is_file(), "Original TSX loader missing")
        require(not config.exists() and not config.is_symlink(),
                "Refusing to reuse or remove another application config")
        require(port_closed(3000) and port_closed(3001), "Isolated original ports are in use")
        config.mkdir(mode=0o700)
        owned = True
        for name in ("quizz", "media", "extensions/quizzes"):
            (config / name).mkdir(mode=0o700, parents=True)
        local_env = {**env, "CONFIG_PATH": str(config), "TADAZZ_ACCOUNTS_ENABLED": "false",
                     "TADAZZ_INLINE_GAME_PREVIEW_ENABLED": "true",
                     "TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED": "true",
                     "TADAZZ_APPLICATION_PREVIEW_DIR":
                     str(REPOSITORY / "extensions/dist/application-preview")}
        receipt["publicPreviewEnvironment"] = {
            key: local_env[key] for key in (
                "TADAZZ_INLINE_GAME_PREVIEW_ENABLED", "TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED",
            )
        }
        for role, cwd in (("api", REPOSITORY), ("web", REPOSITORY / "packages/web")):
            log = (evidence / (role + ".log")).open("xb")
            handles.append(log)
            process = subprocess.Popen(commands[role], cwd=cwd, env=local_env,
                                       stdout=log, stderr=subprocess.STDOUT,
                                       start_new_session=True)
            if role == "api":
                api = process
            else:
                web = process
            receipt["launches"][role] = {
                "pid": process.pid, "processGroup": os.getpgid(process.pid),
                "cwd": str(cwd), "startNewSession": True,
            }
        wait_ready("http://127.0.0.1:3001/api/health", (api, web))
        wait_ready(ORIGIN + "/", (api, web))
        with urllib.request.urlopen(ORIGIN + "/api/auth/mode", timeout=2) as response:
            require(response.status == 200, "Original auth mode endpoint failed")
            body = response.read(8193)
            require(len(body) <= 8192, "Auth mode response exceeded bounds")
            receipt["authMode"] = json.loads(body)
        require(receipt["authMode"] == {"accountsEnabled": False, "socialProviders": []},
                "Wrong isolated original auth configuration")
        receipt["state"] = "RUNNING"
        save(evidence / "servers.json", receipt, replace=True)
        receipt["browserExits"] = {}
        for engine in ENGINES:
            directory = evidence / engine
            directory.mkdir(mode=0o700)
            cwd = directory / "runner-cwd"
            cwd.mkdir(mode=0o700)
            # The original ../docs output resolves inside this fresh private engine
            # directory. No historical repository evidence is modified or copied.
            browser_env = {**local_env, "TQL_BROWSER": engine, "TQL_PRODUCT_ORIGIN": ORIGIN}
            result = run_command(
                "browser", ["node", str(REPOSITORY / RUNNER)], cwd, browser_env,
                directory, evidence, 600, servers=(api, web),
            )
            result["browserEnvironment"] = {"TQL_BROWSER": engine, "TQL_PRODUCT_ORIGIN": ORIGIN}
            save(directory / "browser-command.json", result, replace=True)
            receipt["browserExits"][engine] = result.get("exit")
            require(result["cleanup"].get("groupAbsent") is True,
                    "Previous browser did not release its owned process group")
            require(result["cleanup"].get("forced") is False,
                    "Previous browser required forced cleanup")
            require(api.poll() is None and web.poll() is None,
                    "Original server exited before the next browser")
        receipt["state"] = "COMPLETED"
    except Exception as error:
        receipt.update(state="ERROR", errorType=type(error).__name__, error=str(error))
    finally:
        receipt["cleanup"] = {"web": stop_owned(web), "api": stop_owned(api)}
        for handle in handles:
            handle.close()
        try:
            source_stable(candidate, hashes, generated_manifest=True)
            receipt["sourceUnchanged"] = True
        except Exception as error:
            receipt.update(state="ERROR", sourceUnchanged=False,
                           sourceErrorType=type(error).__name__)
        try:
            receipt["portsClosed"] = {str(port): port_closed(port) for port in (3000, 3001)}
        except Exception as error:
            receipt.update(state="ERROR", portsClosed=None,
                           portInspectionErrorType=type(error).__name__)
        receipt["configOwned"] = owned
        receipt["configArchived"] = False
        if owned:
            try:
                require(config.is_dir() and not config.is_symlink(), "Owned config changed type")
                config.rename(evidence / "config.private.snapshot")
                receipt["configArchived"] = True
            except Exception as error:
                receipt.update(state="ERROR", configCleanupErrorType=type(error).__name__)
        receipt["finishedAt"] = now()
        save(evidence / "servers.json", receipt, replace=True)
    return receipt


def restore_manifest(path, original, observed, original_mode):
    """Restore only bytes still equal to this runner's observed generated state."""
    regular_file(path, REPOSITORY)
    require(path.read_bytes() == observed, "Generated manifest changed outside this runner")
    descriptor, temporary = tempfile.mkstemp(prefix=".tql-preview-restore-", dir=path.parent)
    try:
        os.fchmod(descriptor, original_mode)
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(original)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    require(path.read_bytes() == original, "Original manifest restoration did not persist")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--evidence", type=Path,
                        default=REPOSITORY / "work/quality-lab/public-previews")
    args = parser.parse_args()
    os.umask(0o077)

    def interrupted(signum, _frame):
        raise RuntimeError("Public preview CI interrupted by signal " + str(signum))

    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    require(sys.platform == "linux" and Path("/proc").is_dir(),
            "Original process-group observation requires Linux")
    evidence = args.evidence.absolute()
    require(evidence.is_relative_to(REPOSITORY / "work/quality-lab")
            and ".." not in evidence.parts and not evidence.exists()
            and not evidence.is_symlink(), "Fresh owned evidence directory required")
    evidence.parent.mkdir(parents=True, exist_ok=True)
    require(evidence.parent.resolve() == evidence.parent, "Evidence parent is aliased")
    evidence.mkdir(mode=0o700)
    candidate = args.revision
    runtime = evidence.parent / "public-preview-runtime"
    dist = runtime / "dist"
    manifest_path = REPOSITORY / custody.MANIFEST
    original = observed = None
    original_mode = None
    hashes = None
    completed = False
    qualification = None
    run = {"schema": SCHEMA, "candidate": candidate, "startedAt": now(), "state": "STARTING",
           "pythonExecutable": sys.executable, "pythonVersion": sys.version,
           "pythonFlags": repr(sys.flags),
           "engines": list(ENGINES), "sourceIds": list(IDS), "original153Changed": False,
           "traceEvidence": "NOT_CAPTURED_BY_ORIGINAL_RUNNER", "manifestRestored": False,
           "productionAcceptance": False, "originalArtworkApproval": False,
           "maxEvidenceBytes": MAX_EVIDENCE_BYTES, "minimumFreeBytes": MIN_FREE_BYTES}
    save(evidence / "run.json", run)
    try:
        budget(evidence)
        require(not runtime.exists() and not runtime.is_symlink(),
                "Refusing to reuse another public site build")
        runtime.mkdir(mode=0o700)
        hashes = source_hashes(REPOSITORY)
        candidate_bytes(REPOSITORY, candidate, hashes)
        first_party_roots()
        run["sourceHashes"] = hashes
        original = regular_file(manifest_path, REPOSITORY).read_bytes()
        original_mode = manifest_path.stat().st_mode & 0o777
        observed = original
        (evidence / "committed-application-preview-build.json").write_bytes(original)
        run["committedManifestSha256"] = custody.sha(original)
        env = {**clean_environment(), "TADAZZ_SITE_ENABLED": "true",
               "VITE_TADAZZ_INLINE_GAME_PREVIEW": "true",
               "TADAZZ_ACCOUNTS_ENABLED": "false"}
        toolchain = read_toolchain(env)
        require(toolchain["node"].startswith("v26."), "Dedicated Node26 CI runtime required")
        run["toolchain"] = toolchain
        controls = run_command(
            "verifier-controls",
            [sys.executable, "-m", "unittest", "discover", "-s", "scripts/qa",
             "-p", "test_quality_public_preview_ci.py", "-v"],
            REPOSITORY, env, evidence, evidence, 90,
        )
        run["verifierControlsExit"] = controls.get("exit")
        require(command_passed(controls), "Public-preview verifier controls failed")
        assets = run_command(
            "original-assets",
            [sys.executable, "scripts/qa/quality_original_assets.py", "--output",
             str(evidence / "original-assets.json")],
            REPOSITORY, env, evidence, evidence, 30,
        )
        require(command_passed(assets), "Original canonical asset preflight failed")
        inline_css = run_command(
            "native-inline-css-controls",
            ["node", "--test", "extensions/qa/native-preview-inline-css.test.mjs"],
            REPOSITORY, env, evidence, evidence, 20,
        )
        require(command_passed(inline_css), "Native inline CSS controls failed")
        preview = run_command(
            "preview-build", ["node", "extensions/qa/build-application-preview.mjs"],
            REPOSITORY, env, evidence, evidence, 360,
        )
        # Record the exact owned post-command state even when the original build fails.
        observed = regular_file(manifest_path, REPOSITORY).read_bytes()
        (evidence / "generated-application-preview-build.json").write_bytes(observed)
        run["generatedManifestSha256"] = custody.sha(observed)
        require(command_passed(preview), "Original native preview build failed")
        source_stable(candidate, hashes, generated_manifest=True)
        captured = run_command(
            "preview-capture",
            [sys.executable, "scripts/qa/capture_application_preview.py",
             "--repo-root", str(REPOSITORY), "--candidate", candidate,
             "--output", str(evidence / "preview-provenance")],
            REPOSITORY, env, evidence, evidence, 90,
        )
        require(command_passed(captured), "Original native preview custody failed")
        command = [
            "node", "--experimental-strip-types",
            "packages/web/node_modules/vite/bin/vite.js", "build",
            "--config", "extensions/site.vite.config.ts", "--configLoader", "runner",
            "--outDir", str(dist),
        ]
        built = run_command("site-build", command, REPOSITORY, env, evidence, evidence, 360)
        build = {**built, "candidate": candidate, "sourceHashes": hashes,
                 "siteEnabled": True, "inlinePreviewEnabled": True,
                 "node": toolchain["node"], "toolchain": toolchain}
        try:
            if dist.exists():
                build["files"] = build_inventory(dist)
        except Exception as error:
            build.update(state="ERROR", inventoryErrorType=type(error).__name__)
            raise
        finally:
            save(evidence / "build.json", build)
        require(command_passed(built), "Original public site build failed")
        source_stable(candidate, hashes, generated_manifest=True)
        servers = run_browsers(evidence, dist, env, candidate, hashes)
        require(servers.get("state") == "COMPLETED", "Original public browser group incomplete")
        completed = True
    except Exception as error:
        run.update(state="ERROR", errorType=type(error).__name__, error=str(error))
    finally:
        if original is not None and observed is not None:
            try:
                require(git("rev-parse", "HEAD").decode().strip() == candidate,
                        "Refusing manifest restoration after candidate change")
                restore_manifest(manifest_path, original, observed, original_mode)
                run["manifestRestored"] = True
            except Exception as error:
                run.update(state="ERROR", manifestRestoreErrorType=type(error).__name__,
                           manifestRestoreError=str(error))
                completed = False
        try:
            if hashes is not None:
                candidate_bytes(REPOSITORY, candidate, hashes)
                run.update(sourceUnchanged=True, headUnchanged=True)
        except Exception as error:
            run.update(state="ERROR", sourceUnchanged=False,
                       finalSourceErrorType=type(error).__name__)
            completed = False
        run["finishedAt"] = now()
        run["exit"] = 1
        if completed and run.get("manifestRestored") is True:
            run.update(state="COMPLETED", exit=0)
        save(evidence / "run.json", run, replace=True)
    if run["exit"] == 0:
        try:
            qualification = verify_all(evidence, REPOSITORY, candidate, dist)
        except Exception as error:
            run.update(state="ERROR", exit=1, admissionErrorType=type(error).__name__,
                       admissionError=str(error))
    try:
        budget(evidence)
        run["evidenceBytes"] = evidence_bytes(evidence)
    except Exception as error:
        run.update(state="ERROR", exit=1, evidenceBytes=None,
                   evidenceErrorType=type(error).__name__)
    run["finishedAt"] = now()
    save(evidence / "run.json", run, replace=True)
    if run["exit"] == 0 and qualification is not None:
        save(evidence / "qualification.json", qualification)
    if run["exit"] != 0:
        # Fixed labels only. Keep raw errors, paths and browser evidence private.
        labels = {
            "Original native preview build failed": "PREVIEW_BUILD",
            "Original native preview custody failed": "PREVIEW_CUSTODY",
            "Original public site build failed": "SITE_BUILD",
            "Original public browser group incomplete": "BROWSER_GROUP",
            "Original browser group recorded a failure": "BROWSER_EXIT",
            "Original command failed or did not complete": "COMMAND_EXIT",
            "Original screenshots missing, duplicated or mixed with failed/reused output": "SCREENSHOTS",
            "Original API server did not stop normally": "API_SHUTDOWN",
            "Owned server cleanup incomplete": "SERVER_CLEANUP",
        }
        for engine in ENGINES:
            try:
                report = load_json(result_directory(evidence, engine) / "public-preview-results.json", evidence)
                stages = []
                for expected, row in zip(IDS, report["scenarios"]):
                    if row.get("id") != expected:
                        break
                    if row.get("status") == "PASS":
                        stages.append("PASS")
                        continue
                    error = str(row.get("error", ""))
                    stages.append(next((label for fragment, label in (
                        ("name: 'Pause'", "PAUSE"), ("name: 'Next'", "NEXT"),
                        ("name: 'Close'", "CLOSE"), ("locator.waitFor", "OPEN"),
                        ("failed runtime resource", "RESOURCE"), ("page error", "PAGE"),
                        ("Timeout", "TIMEOUT"), ("paint", "PAINT"),
                    ) if fragment in error), "OTHER"))
                print(json.dumps({"previewChecks": engine, "orderedStages": stages}))
            except Exception:
                print(json.dumps({"previewChecks": engine, "orderedStages": "UNAVAILABLE"}))
        fields = ("error", "admissionError", "finalSourceError", "manifestRestoreError")
        print(json.dumps({"failureChecks": {k: labels.get(run[k], "UNCLASSIFIED")
                                           for k in fields if type(run.get(k)) is str}}))
    print(json.dumps({key: run.get(key) for key in
                      ("schema", "candidate", "state", "exit", "finishedAt",
                       "verifierControlsExit", "manifestRestored")}))
    return run["exit"]


if __name__ == "__main__":
    raise SystemExit(main())
