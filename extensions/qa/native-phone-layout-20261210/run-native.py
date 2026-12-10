#!/usr/bin/env python3
"""Exact-source native phone gate; immutable external binding, no automatic retry."""
import argparse
import datetime
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], text=True).strip()


def preflight(manifest):
    config = json.loads(manifest.read_text())
    if config.get("status") != "FROZEN_NOT_RUN":
        raise RuntimeError("Source/runtime binding is not frozen")
    source = Path(config["sourceRoot"])
    if git(source, "rev-parse", "HEAD") != config["sourceHead"]:
        raise RuntimeError("Source HEAD changed")
    if git(source, "status", "--porcelain"):
        raise RuntimeError("Owned QA worktree is not clean")
    changed = git(source, "diff", "--name-only", config["productCommit"], config["sourceHead"]).splitlines()
    if changed != config["qaCommitPaths"] or any(not name.startswith("extensions/qa/native-phone-layout-20261210/") for name in changed):
        raise RuntimeError("QA commit changed product source or an unowned path")
    for name in config["productPaths"]:
        expected = subprocess.check_output(["git", "-C", str(source), "show", config["productCommit"] + ":" + name])
        if (source / name).read_bytes() != expected:
            raise RuntimeError("Frozen product blob changed: " + name)
    for item in config["pins"]:
        if sha(item["path"]) != item["sha256"]:
            raise RuntimeError("Pinned input changed: " + item["path"])
    for item in config["baselineProjection"]:
        expected = subprocess.check_output(["git", "-C", str(source), "show", config["base"] + ":" + item["relative"]])
        if Path(item["path"]).read_bytes() != expected:
            raise RuntimeError("Baseline projection is not the exact original Git blob")
    for item in config["hostStylesheet"]["sourceEquality"]:
        old = subprocess.check_output(["git", "-C", str(source), "show", config["hostStylesheet"]["sourceCommit"] + ":" + item["relative"]])
        current = (source / item["relative"]).read_bytes()
        if current != old or hashlib.sha256(current).hexdigest() != item["sha256"]:
            raise RuntimeError("Unchanged host stylesheet input proof failed")
    if sha(config["hostStylesheet"]["path"]) != config["hostStylesheet"]["sha256"]:
        raise RuntimeError("Retained host stylesheet changed")
    for item in config["dependencyLinks"]:
        target = Path(item["path"])
        if not target.is_symlink() or str(target.resolve()) != item["target"]:
            raise RuntimeError("Owned dependency link changed: " + str(target))
    for item in config["assets"]:
        if sha(item["path"]) != item["sha256"]:
            raise RuntimeError("Pinned original public artwork changed: " + item["path"])
    relative = {}
    fixture = ROOT / "fixture.tsx"
    for name in sorted(set(re.findall(r"(?:from\s*|import\s*)[\"'](\.[^\"']+)[\"']", fixture.read_text()))):
        base = fixture.parent / name
        possibilities = [base, Path(str(base) + ".ts"), Path(str(base) + ".tsx"), Path(str(base) + ".json"), base / "index.ts", base / "index.tsx"]
        target = next((p.resolve() for p in possibilities if p.is_file()), None)
        if target is None:
            raise RuntimeError("Actual fixture-relative import absent: " + name)
        relative[name] = {"path": str(target), "sha256": sha(target)}
    if relative != config["resolvedRelativeImports"]:
        raise RuntimeError("Fixture-relative source mapping changed")
    script = 'const {createRequire}=require("node:module");const fs=require("node:fs");const {createHash}=require("node:crypto");const req=createRequire(process.argv[1]);let out={};for(const n of JSON.parse(process.argv[2])){const p=fs.realpathSync(req.resolve(n));out[n]={path:p,sha256:createHash("sha256").update(fs.readFileSync(p)).digest("hex")}}console.log(JSON.stringify(out));'
    result = subprocess.run([config["node"], "-e", script, config["dependencyRequireFrom"], json.dumps(list(config["resolvedModules"]))], capture_output=True, text=True, timeout=10)
    if result.returncode or json.loads(result.stdout) != config["resolvedModules"]:
        raise RuntimeError("Pinned installed dependency resolution changed: " + result.stderr)
    if not Path(config["browserCache"]).is_dir():
        raise RuntimeError("Pinned installed browser cache absent")
    return {
        "status": "PREFLIGHT_EXACT_SOURCE_RUNTIME_NOT_RUN", "sourceRoot": str(source),
        "sourceHead": config["sourceHead"], "productCommit": config["productCommit"],
        "base": config["base"], "pins": len(config["pins"]),
        "bindingSha256": sha(manifest), "qaPaths": changed,
        "fixtureRelativeImports": len(relative), "bareModuleEntries": len(config["resolvedModules"]),
        "sourceWorktreeClean": True, "visualAcceptance": False, "config": config,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["preflight", "run"], nargs="?", default="preflight")
    parser.add_argument("variant", choices=["models", "before", "candidate"], nargs="?", default="candidate")
    parser.add_argument("--binding", required=True, type=Path)
    parser.add_argument("--run-root", type=Path)
    args = parser.parse_args()
    if not args.binding.is_absolute():
        parser.error("Absolute immutable --binding required")
    bound = preflight(args.binding)
    config = bound.pop("config")
    if args.action == "preflight":
        print(json.dumps(bound, indent=2))
        return
    if args.run_root is None or not args.run_root.is_absolute():
        parser.error("Fresh absolute --run-root required")
    source = Path(config["sourceRoot"])
    run = args.run_root
    if run == source or source in run.parents:
        parser.error("Evidence must remain outside source tree")
    run.mkdir(mode=0o700, exist_ok=False)
    if args.variant == "models":
        (run / "artifacts").mkdir()
        command = [
            config["node"], config["helperTests"]["cli"], "run",
            str(source / "extensions/src/presentation/tadazz-v4/native-stage-layout.test.ts"),
            "--config", config["helperTests"]["config"], "--reporter=json",
            "--maxWorkers=1", "--no-file-parallelism",
            "--outputFile", str(run / "artifacts/HELPER_TESTS.json"),
        ]
    else:
        command = [config["node"], str(ROOT / "native-check.mjs"), str(args.binding), str(run / "artifacts"), args.variant]
    env = dict(os.environ)
    env["PATH"] = "/opt/nodejs/bin:/usr/bin:/bin"
    env["PLAYWRIGHT_BROWSERS_PATH"] = config["browserCache"]
    env["PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD"] = "1"
    env["TADAZZ_NATIVE_PHONE_CACHE_DIR"] = str(run / "artifacts/.vite")
    receipt = {
        "source": bound, "variant": args.variant, "command": command,
        "startedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "scope": "Native GameViewer/host Button/provider/adapter/director/Stage and actual privacy portal components; no full app, socket, collector or physical device acceptance",
    }
    (run / "SOURCE_PREFLIGHT.json").write_text(json.dumps(receipt, indent=2) + "\n")
    with (run / "stdout.log").open("w") as out, (run / "stderr.log").open("w") as err:
        result = subprocess.run(command, cwd=source / "extensions" if args.variant == "models" else source, env=env, stdout=out, stderr=err)
    if args.variant == "models":
        result_file = run / "artifacts/HELPER_TESTS.json"
        tests = json.loads(result_file.read_text()) if result_file.exists() else {}
        expected = config["helperTests"]["expectedTests"]
        passed = result.returncode == 0 and tests.get("success") is True and tests.get("numTotalTests") == expected and tests.get("numPassedTests") == expected and tests.get("numFailedTests") == 0
        native = {"status": "PASS" if passed else "FAIL", "kind": "actual-source-native-layout-tests", "testResult": tests, "expectedTests": expected, "browserStarted": False, "visualAcceptance": False}
        (run / "artifacts/NATIVE_REPORT.json").write_text(json.dumps(native, indent=2) + "\n")
        if not passed and result.returncode == 0:
            result.returncode = 1
    receipt["exitCode"] = result.returncode
    receipt["finishedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    try:
        after = preflight(args.binding)
        after.pop("config")
        receipt["sourceAfter"] = after
    except Exception as error:
        receipt["sourceAfterError"] = str(error)
    (run / "RUN_RECEIPT.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps({"variant": args.variant, "runRoot": str(run), "exitCode": result.returncode, "sourceUnchanged": "sourceAfterError" not in receipt}))
    raise SystemExit(result.returncode or (1 if "sourceAfterError" in receipt else 0))


if __name__ == "__main__":
    main()
