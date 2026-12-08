"""Run a separate native authentication CI lane on one original checkout.

One original SITE=false build, 23 focused unit cases and the unchanged two
Playwright pairs. Only the local fixture sends test mail, to an in-process
capture. Original reports, traces and synthetic config snapshots stay private
and must be uploaded solely through the repository's sealing action.
"""

import argparse
import datetime
import json
import os
from pathlib import Path
import re
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

from quality_native_auth_ci import (
    MODES, REVISION, SCHEMA, UNIT_CASES,
    file_record, require, sha256, source_paths, verify_all, verify_config,
)

REPOSITORY = Path(__file__).resolve().parents[2]
MAX_EVIDENCE_BYTES = 64 * 1024 * 1024
MIN_FREE_BYTES = 1024 * 1024 * 1024
CONFIG_PROBE = """
const config = (await import(process.argv[1])).default;
const project = config.projects[0];
console.log(JSON.stringify({
  testDir: config.testDir,
  testMatch: config.testMatch,
  timeout: config.timeout,
  expectTimeout: config.expect.timeout,
  workers: config.workers,
  retries: config.retries,
  fullyParallel: config.fullyParallel,
  baseURL: config.use.baseURL,
  trace: config.use.trace,
  browserName: project.use.browserName,
  viewport: project.use.viewport,
  projects: config.projects.map(item => item.name),
  globalSetup: config.globalSetup ?? null
}));
"""


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def save(path, value, *, replace=False):
    require(replace or not path.exists(), "Receipt already exists")
    descriptor, temporary = tempfile.mkstemp(prefix="." + path.name + ".", dir=path.parent)
    with os.fdopen(descriptor, "w", encoding="utf8") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")
    os.replace(temporary, path)
    path.chmod(0o600)


def git(*arguments):
    return subprocess.run(
        ["git", "-c", "gc.auto=0", "-c", "maintenance.auto=false", *arguments],
        cwd=REPOSITORY,
        env={**os.environ, "GIT_NO_LAZY_FETCH": "1"},
        capture_output=True, check=True, timeout=15,
    ).stdout


def source_hashes():
    hashes = {}
    for name in source_paths(REPOSITORY):
        path = REPOSITORY / name
        require(path.is_file() and not path.is_symlink(),
                "Original source file absent or aliased: " + name)
        require(path.resolve().is_relative_to(REPOSITORY),
                "First-party source resolves outside the checkout")
        hashes[name] = sha256(path)
    return hashes


def source_preflight(candidate):
    require(REVISION.fullmatch(candidate) is not None, "Invalid candidate revision")
    require(git("rev-parse", "HEAD").decode().strip() == candidate,
            "Checkout HEAD does not match the requested candidate")
    git("ls-files", "--error-unmatch", "--", *source_paths(REPOSITORY))
    # This lane runs only committed source. Generated untracked receipts are not inputs.
    git("diff", "--exit-code", "--no-ext-diff", "HEAD")
    for name in ("packages/common/src", "packages/socket/src",
                 "packages/web/src", "extensions/src"):
        path = REPOSITORY / name
        require(path.resolve(strict=True) == path and not path.is_symlink(),
                "First-party workspace root is aliased")
    for owner in ("packages/web", "packages/socket", "packages/e2e", "extensions"):
        for dependency, target in (("common", "packages/common"),
                                   ("socket", "packages/socket"),
                                   ("web", "packages/web"),
                                   ("extensions", "extensions")):
            link = REPOSITORY / f"{owner}/node_modules/@razzia/{dependency}"
            if link.exists():
                require(link.resolve() == REPOSITORY / target,
                        "Workspace dependency resolves outside this checkout")
    return source_hashes()


def clean_environment():
    allowed = ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "XDG_CACHE_HOME",
               "PLAYWRIGHT_BROWSERS_PATH", "SYSTEMROOT")
    env = {key: os.environ[key] for key in allowed if key in os.environ}
    env.update({
        "CI": "1", "GIT_NO_LAZY_FETCH": "1", "TSX_DISABLE_CACHE": "1",
        "TADAZZ_REMOTE_QA": "1", "TADAZZ_SITE_ENABLED": "false",
        "VITE_TADAZZ_INLINE_GAME_PREVIEW": "false",
        "WEB_PORT": "3000", "SOCKET_PORT": "3001", "GAME_SPEED": "1",
        "MANAGER_PASSWORD": "e2e-password",
        "JWT_SECRET": "tql-native-auth-ci-isolated-at-least-32-characters",
        "RESEND_API_KEY": "local-test-mail-only",
        "TADAZZ_AUTH_EMAIL_FROM": "qa@example.invalid",
    })
    return env



def read_toolchain(env):
    def version(command):
        return subprocess.run(command, cwd=REPOSITORY, env=env, capture_output=True,
                              text=True, check=True, timeout=5).stdout.strip()

    packages = {}
    for name, location in (
        ("typescript", "node_modules/typescript/package.json"),
        ("vitest", "node_modules/vitest/package.json"),
        ("vite", "packages/web/node_modules/vite/package.json"),
        ("playwright", "packages/e2e/node_modules/@playwright/test/package.json"),
        ("tsx", "packages/socket/node_modules/tsx/package.json"),
        ("hono", "packages/socket/node_modules/hono/package.json"),
        ("socket.io", "packages/socket/node_modules/socket.io/package.json"),
    ):
        path = REPOSITORY / location
        value = json.loads(path.read_text())
        require(isinstance(value.get("version"), str), "Dependency version is missing")
        packages[name] = {"version": value["version"], "packageJsonSha256": sha256(path),
                          "installedPath": location, "resolvedPath": str(path.resolve())}
    return {"node": version(["node", "--version"]),
            "pnpm": version(["pnpm", "--version"]), "packages": packages}


def port_closed(port):
    with socket.socket() as connection:
        connection.settimeout(0.2)
        return connection.connect_ex(("127.0.0.1", port)) != 0


def group_active(pgid):
    for path in Path("/proc").iterdir():
        if not path.name.isdigit():
            continue
        try:
            value = (path / "stat").read_text()
            fields = value[value.rfind(")") + 2:].split()
            if fields[0] != "Z" and int(fields[2]) == pgid:
                return True
        except (FileNotFoundError, ProcessLookupError):
            continue
    return False


def signal_group(pgid, sig):
    try:
        os.killpg(pgid, sig)
    except ProcessLookupError:
        return False
    return True


def stop_owned(process):
    if process is None:
        return {"started": False, "forced": False, "groupAbsent": True}
    forced = False
    leader_running = process.poll() is None
    group_was_active = group_active(process.pid)
    requested_signal = None
    signal_sent = False
    if group_was_active:
        requested_signal = "SIGTERM"
        signal_sent = signal_group(process.pid, signal.SIGTERM)
        deadline = time.monotonic() + 5
        while group_active(process.pid) and time.monotonic() < deadline:
            process.poll()
            time.sleep(0.05)
        if group_active(process.pid):
            forced = True
            signal_group(process.pid, signal.SIGKILL)
    try:
        process.wait(timeout=3)
    except subprocess.TimeoutExpired:
        forced = True
    return {"started": True, "pid": process.pid, "exit": process.returncode,
            "forced": forced, "groupAbsent": not group_active(process.pid),
            "leaderRunningBeforeStop": leader_running,
            "groupActiveBeforeStop": group_was_active,
            "requestedSignal": requested_signal, "signalSent": signal_sent}


def evidence_bytes(evidence):
    total = 0
    for path in evidence.rglob("*"):
        require(not path.is_symlink(), "Evidence output contains a symlink")
        if path.is_file():
            total += path.stat().st_size
    return total


def check_space(evidence):
    require(evidence_bytes(evidence) <= MAX_EVIDENCE_BYTES,
            "64MiB native auth evidence budget exceeded; originals retained")
    data = os.statvfs(REPOSITORY)
    require(data.f_bavail * data.f_frsize >= 256 * 1024 * 1024,
            "Insufficient remaining disk for original evidence")


def run_logged(command, cwd, env, path, timeout, evidence):
    started = now()
    with path.open("xb") as output:
        process = subprocess.Popen(command, cwd=cwd, env=env,
                                   stdout=output, stderr=subprocess.STDOUT,
                                   start_new_session=True)
        deadline = time.monotonic() + timeout
        try:
            while process.poll() is None:
                require(time.monotonic() < deadline, "Bounded CI command timed out")
                check_space(evidence)
                time.sleep(0.2)
        finally:
            cleanup = stop_owned(process)
    return {"command": command, "startedAt": started, "finishedAt": now(),
            "exit": process.returncode, "cleanup": cleanup}


def wait_ready(url, processes):
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        require(all(process.poll() is None for process in processes),
                "Original server exited before readiness")
        try:
            with urllib.request.urlopen(url, timeout=1) as response:
                if response.status == 200:
                    return
        except (OSError, ValueError):
            pass
        time.sleep(0.1)
    raise RuntimeError("Original loopback server did not become ready within20s")


def run_mode(mode, evidence, dist, env, candidate, hashes):
    directory = evidence / mode
    directory.mkdir(mode=0o700)
    config = REPOSITORY / "packages/e2e/.config"
    loader = REPOSITORY / "packages/socket/node_modules/tsx/dist/loader.mjs"
    commands = {
        "api": ["node", "--import", str(loader), "extensions/qa/site-fixture-server.ts"],
        "web": ["node", "node_modules/vite/bin/vite.js", "preview",
                "--port", "3000", "--strictPort", "--host", "127.0.0.1",
                "--configLoader", "runner", "--outDir", str(dist)],
        "browser": ["node", "node_modules/@playwright/test/cli.js", "test",
                    "--config=playwright.login-bootstrap.config.ts", "--forbid-only"],
    }
    receipt = {"schema": SCHEMA, "candidate": candidate, "mode": mode,
               "startedAt": now(), "state": "STARTING", "commands": commands,
               "launches": {},
               "externalMail": "Original fixture captures Resend locally; other global fetches rejected",
               "limits": {"caseMs": 90_000, "expectMs": 20_000,
                          "workers": 1, "retries": 0, "outerProcessSeconds": 220}}
    save(directory / "receipt.json", receipt)
    api = web = browser = None
    config_owned = False
    handles = []
    try:
        require(loader.is_file(), "Original installed TSX loader missing")
        require(not config.exists() and not config.is_symlink(),
                "Refusing to reuse or remove an existing application config")
        require(port_closed(3000) and port_closed(3001), "Isolated ports already in use")
        config.mkdir(mode=0o700)
        config_owned = True
        for name in ("quizz", "media", "extensions/quizzes"):
            (config / name).mkdir(parents=True, mode=0o700)
        local_env = {**env, "CONFIG_PATH": str(config),
                     "TADAZZ_ACCOUNTS_ENABLED": str(MODES[mode]["accountsEnabled"]).lower(),
                     "TADAZZ_LOGIN_PROBE_MODE": mode,
                     "TADAZZ_LOGIN_PROBE_EVIDENCE": str(directory)}
        probe_command = ["node", "--import", str(loader), "--input-type=module",
                         "-e", CONFIG_PROBE,
                         (REPOSITORY / "packages/e2e/playwright.login-bootstrap.config.ts").as_uri()]
        probe = subprocess.run(probe_command, cwd=REPOSITORY, env=local_env,
                               capture_output=True, check=True, timeout=15)
        (directory / "config-probe.stderr").write_bytes(probe.stderr)
        actual_config = json.loads(probe.stdout)
        verify_config(actual_config, mode)
        save(directory / "config.json", actual_config)
        for role, cwd in (("api", REPOSITORY), ("web", REPOSITORY / "packages/web")):
            log = (directory / (role + ".log")).open("xb")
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
        wait_ready("http://localhost:3000/manager", (api, web))
        with urllib.request.urlopen("http://localhost:3000/api/auth/mode", timeout=2) as response:
            require(response.status == 200, "Original auth mode endpoint failed")
            actual_mode = json.loads(response.read())
        require(actual_mode == {"accountsEnabled": MODES[mode]["accountsEnabled"],
                                "socialProviders": []}, "Wrong original auth mode")
        receipt["authMode"] = actual_mode
        log = (directory / "browser.log").open("xb")
        handles.append(log)
        browser = subprocess.Popen(commands["browser"], cwd=REPOSITORY / "packages/e2e",
                                   env=local_env, stdout=log, stderr=subprocess.STDOUT,
                                   start_new_session=True)
        receipt.update(state="RUNNING", browserStartedAt=now())
        save(directory / "receipt.json", receipt, replace=True)
        deadline = time.monotonic() + 220
        while browser.poll() is None:
            require(api.poll() is None and web.poll() is None,
                    "Owned original server exited during browser execution")
            require(time.monotonic() < deadline, "Original browser outer bound exceeded")
            check_space(evidence)
            time.sleep(0.2)
        receipt.update(state="COMPLETED", browserExit=browser.returncode)
    except Exception as error:
        receipt.update(state="ERROR", errorType=type(error).__name__, error=str(error))
    finally:
        receipt["cleanup"] = {
            "browser": stop_owned(browser), "web": stop_owned(web), "api": stop_owned(api),
        }
        for handle in handles:
            handle.close()
        try:
            receipt["sourceUnchanged"] = source_hashes() == hashes
        except Exception as error:
            receipt["sourceUnchanged"] = False
            receipt["sourceEnumerationErrorType"] = type(error).__name__
            receipt["state"] = "ERROR"
        try:
            receipt["portsClosed"] = {str(port): port_closed(port) for port in (3000, 3001)}
        except Exception as error:
            receipt["portsClosed"] = None
            receipt["portInspectionErrorType"] = type(error).__name__
            receipt["state"] = "ERROR"
        receipt["configArchived"] = False
        receipt["configOwned"] = config_owned
        if config_owned:
            try:
                require(config.is_dir() and not config.is_symlink(), "Owned config changed type")
                config.rename(directory / "config.private.snapshot")
                receipt["configArchived"] = True
            except Exception as error:
                receipt.update(state="ERROR", configCleanupErrorType=type(error).__name__)
        receipt["finishedAt"] = now()
        save(directory / "receipt.json", receipt, replace=True)
    return receipt


def finish_summary(evidence, summary, exit_code):
    summary["finishedAt"] = now()
    try:
        summary["evidenceBytes"] = evidence_bytes(evidence)
    except Exception as error:
        summary["evidenceBytes"] = None
        summary["evidenceEnumerationErrorType"] = type(error).__name__
        summary["state"] = "ERROR"
        exit_code = 1
    summary["exit"] = exit_code
    save(evidence / "run.json", summary, replace=True)
    return exit_code


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--evidence", type=Path,
                        default=REPOSITORY / "work/quality-lab/native-auth")
    args = parser.parse_args()
    os.umask(0o077)

    def interrupted(signum, _frame):
        raise InterruptedError("Owned CI runner interrupted by signal" + str(signum))

    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    require(sys.platform == "linux" and Path("/proc").is_dir(),
            "This isolated CI runner requires Linux process-group observation")
    candidate = args.revision
    evidence = args.evidence.absolute()
    require(evidence.is_relative_to(REPOSITORY / "work/quality-lab")
            and ".." not in evidence.parts and not evidence.exists()
            and not evidence.is_symlink(), "Fresh owned CI evidence path required")
    evidence.parent.mkdir(parents=True, exist_ok=True)
    require(evidence.parent.resolve() == evidence.parent, "Evidence parent is aliased")
    evidence.mkdir(mode=0o700)
    runtime = evidence.parent / "native-auth-runtime"
    require(not runtime.exists() and not runtime.is_symlink(),
            "Refusing to reuse another native build")
    runtime.mkdir(mode=0o700)
    dist = runtime / "dist"
    summary = {"schema": SCHEMA, "candidate": candidate, "startedAt": now(),
               "state": "STARTING", "original153Changed": False,
               "sourceUnchanged": False, "headUnchanged": False,
               "productionAcceptance": False, "brandedAccountAcceptance": False,
               "browserCasesPlanned": 4, "unitCasesPlanned": 23,
               "maxEvidenceBytes": MAX_EVIDENCE_BYTES}
    save(evidence / "run.json", summary)
    exit_code = 1
    qualified = None
    try:
        disk = os.statvfs(REPOSITORY)
        require(disk.f_bavail * disk.f_frsize >= MIN_FREE_BYTES,
                "Insufficient disk for one original native build")
        hashes = source_preflight(candidate)
        summary["sourceHashes"] = hashes
        env = clean_environment()
        toolchain = read_toolchain(env)
        node = toolchain["node"]
        require(re.match(r"^v26\.", node) is not None, "Dedicated Node26 CI runtime required")
        summary["node"] = node
        summary["toolchain"] = toolchain
        controls = run_logged(
            [sys.executable, "-m", "unittest", "discover", "-s", "scripts/qa",
             "-p", "test_quality_native_auth_ci.py", "-v"],
            REPOSITORY, env, evidence / "verifier-controls.log", 30, evidence)
        save(evidence / "verifier-controls-command.json", controls)
        summary["verifierControlsExit"] = controls["exit"]
        require(controls["exit"] == 0 and not controls["cleanup"]["forced"]
                and controls["cleanup"]["groupAbsent"], "Verifier fault controls failed")
        assets = run_logged(
            [sys.executable, "scripts/qa/quality_original_assets.py", "--output",
             str(evidence / "original-assets.json")],
            REPOSITORY, env, evidence / "original-assets.log", 30, evidence)
        save(evidence / "original-assets-command.json", assets)
        require(assets["exit"] == 0, "Original canonical asset preflight failed")
        units = run_logged(
            ["node", "node_modules/vitest/vitest.mjs", "run", "--project", "web",
             "--maxWorkers=1", "--no-cache", "--fsModuleCache=false", "--reporter=json",
             "--outputFile=" + str(evidence / "unit-results.json"), *UNIT_CASES],
            REPOSITORY, env, evidence / "units.log", 120, evidence)
        save(evidence / "unit-command.json", units)
        summary["unitExit"] = units["exit"]
        require(not units["cleanup"]["forced"] and units["cleanup"]["groupAbsent"],
                "Focused unit process cleanup failed")
        command = [
            "node", "--experimental-strip-types",
            "packages/web/node_modules/vite/bin/vite.js", "build",
            "--config", "extensions/site.vite.config.ts", "--configLoader", "runner",
            "--outDir", str(dist),
        ]
        built = run_logged(command, REPOSITORY, env, evidence / "build.log", 360, evidence)
        build = {**built, "schema": SCHEMA, "candidate": candidate, "node": node,
                 "siteEnabled": False, "sourceHashes": hashes, "toolchain": toolchain,
                 "status": "PENDING_INVENTORY" if built["exit"] == 0 else "FAIL",
                 "previewArtifactRequiredForTheseFourControls": False}
        save(evidence / "build.json", build)
        try:
            if dist.exists():
                build["files"] = [file_record(path, dist) for path in sorted(dist.rglob("*"))
                                  if path.is_file()]
            build["status"] = "PASS" if built["exit"] == 0 else "FAIL"
        except Exception as error:
            build.update(status="ERROR", inventoryErrorType=type(error).__name__)
            raise
        finally:
            save(evidence / "build.json", build, replace=True)
        require(built["exit"] == 0 and not built["cleanup"]["forced"]
                and built["cleanup"]["groupAbsent"], "Original native build failed")
        require(source_hashes() == hashes, "Build changed original auth source")
        for mode in MODES:
            receipt = run_mode(mode, evidence, dist, env, candidate, hashes)
            require(all(item.get("groupAbsent") is True
                        for item in receipt["cleanup"].values())
                    and all(receipt["portsClosed"].values()),
                    "Previous original mode has not released its resources")
        summary["sourceUnchanged"] = source_hashes() == hashes
        summary["headUnchanged"] = git("rev-parse", "HEAD").decode().strip() == candidate
        source_preflight(candidate)
        summary["state"] = "COMPLETED"
        save(evidence / "run.json", summary, replace=True)
        qualified = verify_all(evidence, REPOSITORY, candidate, dist)
        exit_code = 0
    except Exception as error:
        summary.update(state="ERROR", errorType=type(error).__name__, error=str(error))
    finally:
        exit_code = finish_summary(evidence, summary, exit_code)
        if exit_code == 0 and qualified is not None:
            save(evidence / "qualification.json", qualified)
        print(json.dumps({key: summary.get(key) for key in
                          ("schema", "candidate", "state", "exit", "finishedAt",
                           "unitExit", "verifierControlsExit")}))
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
