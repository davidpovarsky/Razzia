#!/usr/bin/env python3
"""Exact-source native Big12 synthetic component run. Requires an external immutable binding."""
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


def resolution_preflight(config):
    source = Path(config["sourceRoot"])
    fixture = ROOT / "fixture.tsx"
    relative = {}
    for name in sorted(set(re.findall(r"(?:from\s*|import\s*)[\"'](\.[^\"']+)[\"']", fixture.read_text()))):
        base = fixture.parent / name
        targets = [base, Path(str(base) + ".ts"), Path(str(base) + ".tsx"), Path(str(base) + ".json"), base / "index.ts", base / "index.tsx"]
        actual = next((target.resolve() for target in targets if target.is_file()), None)
        if actual is None:
            raise RuntimeError("Native fixture relative import cannot resolve: " + name)
        relative[name] = {"path": str(actual), "sha256": sha(actual)}
    if relative != config["resolvedRelativeImports"]:
        raise RuntimeError("Bound native fixture relative mapping changed")
    script = 'const {createRequire}=require("node:module");const fs=require("node:fs");const {createHash}=require("node:crypto");const req=createRequire(process.argv[1]);let out={};for(const n of JSON.parse(process.argv[2])){const p=fs.realpathSync(req.resolve(n));out[n]={path:p,sha256:createHash("sha256").update(fs.readFileSync(p)).digest("hex")}}console.log(JSON.stringify(out));'
    result = subprocess.run(
        [config["node"], "-e", script, config["dependencyRequireFrom"], json.dumps(list(config["resolvedModules"]))],
        capture_output=True, text=True, timeout=10,
    )
    if result.returncode:
        raise RuntimeError("Pinned installed module mapping cannot resolve: " + result.stderr)
    if json.loads(result.stdout) != config["resolvedModules"]:
        raise RuntimeError("Pinned installed module entry changed")
    if git(source, "diff", "--name-only", config["productCommit"], config["sourceHead"]).splitlines() != config["qaCommitPaths"]:
        raise RuntimeError("QA commit includes a product mutation")
    for name in config["productPaths"]:
        expected = subprocess.check_output(["git", "-C", str(source), "show", config["productCommit"] + ":" + name])
        if (source / name).read_bytes() != expected:
            raise RuntimeError("Frozen product blob changed: " + name)
    for item in config["dependencyLinks"]:
        link = Path(item["path"])
        if not link.is_symlink() or str(link.resolve()) != item["target"]:
            raise RuntimeError("Owned dependency link changed: " + str(link))
        package = link / "package.json"
        if item.get("packageJsonSha256") and sha(package) != item["packageJsonSha256"]:
            raise RuntimeError("Pinned dependency manifest changed: " + str(package))
    if git(config["publicFallbackSource"], "rev-parse", "HEAD") != config["publicFallbackHead"]:
        raise RuntimeError("Retained public-asset source identity changed")
    return {"relativeImportCount": len(relative), "bareModuleCount": len(config["resolvedModules"]), "productBlobsUnchanged": len(config["productPaths"])}

def preflight(manifest):
    config = json.loads(manifest.read_text())
    if config.get("status") != "FROZEN_NOT_RUN":
        raise RuntimeError("Final source/assets binding is not frozen")
    source = Path(config["sourceRoot"])
    if (source / "extensions/qa/big12-star-list").resolve() != ROOT:
        raise RuntimeError("Binding belongs to another source tree")
    if git(source, "rev-parse", "HEAD") != config["sourceHead"]:
        raise RuntimeError("Exact source HEAD changed")
    if git(source, "status", "--porcelain"):
        raise RuntimeError("Source worktree is not clean")
    changed = git(source, "diff", "--name-only", config["base"], config["sourceHead"]).splitlines()
    if sorted(changed) != sorted(config["allowedSourceDelta"]):
        raise RuntimeError("Bound authorized source delta changed")
    for item in config["pins"]:
        if sha(item["path"]) != item["sha256"]:
            raise RuntimeError("Pinned input changed: " + item["path"])
    for relative in [
        "extensions/src/presentation/tadazz-v4/TadazzV4Stage.tsx",
        "extensions/src/presentation/tadazz-v4/motion.ts",
        "extensions/src/presentation/tadazz-show/TadazzV4StageAdapter.tsx",
        "extensions/src/presentation/tadazz-show/show-director.ts",
        "extensions/src/presentation/school-files/school-files.css",
        "extensions/src/presentation/original-themes/ApprovedThemeScene.tsx",
    ]:
        if git(source, "diff", config["base"], config["sourceHead"], "--", relative):
            raise RuntimeError("Unowned shared source changed: " + relative)
    if not Path(config["dependencyNodePath"]).is_dir():
        raise RuntimeError("Pinned dependency lookup directory absent")
    resolution = resolution_preflight(config)
    if not Path(config["browserCache"]).is_dir():
        raise RuntimeError("Existing validated browser cache absent")
    before = Path(config["variants"]["before"])
    factory = "extensions/src/presentation/tadazz-v4/components.tsx"
    actual = subprocess.check_output(["git", "-C", str(source), "show", config["base"] + ":" + factory])
    if before.read_bytes() != actual:
        raise RuntimeError("Baseline projection is not exact base native components")
    after = (source / factory).read_bytes()
    import_line = b'import { Big12StarListArt } from "../celebrations/Big12StarListArt"\n'
    insertion = b'      <Big12StarListArt data={data} />\n'
    if after.count(import_line) != 1 or after.count(insertion) != 1:
        raise RuntimeError("Exact two-line shared integration is absent")
    if after.replace(import_line, b"").replace(insertion, b"") != actual:
        raise RuntimeError("Native components changed outside the two owned lines")
    return {
        "status": "PREFLIGHT_EXACT_SOURCE_RUNTIME_NOT_RUN",
        "sourceHead": config["sourceHead"], "sourceRoot": str(source), "sourceWorktreeClean": True,
        "sourceDelta": changed, "pins": len(config["pins"]), "bindingSha256": sha(manifest),
        "visualAcceptance": False, "resolution": resolution, "config": config,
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
            str(source / "extensions/src/presentation/celebrations/big12-star-list.test.ts"),
            "--config", config["helperTests"]["config"], "--reporter=json",
            "--maxWorkers=1", "--no-file-parallelism",
            "--outputFile", str(run / "artifacts/HELPER_TESTS.json"),
        ]
    else:
        command = [
            config["node"], str(ROOT / "native-check.mjs"), str(source),
            config["dependencyRequireFrom"], config["dependencyNodePath"],
            config["publicFallbackRoot"], config["variants"][args.variant],
            str(run / "artifacts"), args.variant, str(ROOT / "fixture.tsx"), str(args.binding),
        ]
    env = dict(os.environ)
    env["PATH"] = "/opt/nodejs/bin:/usr/bin:/bin"
    env["PLAYWRIGHT_BROWSERS_PATH"] = config["browserCache"]
    env["PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD"] = "1"
    env["XDG_CACHE_HOME"] = str(run / "artifacts/.cache")
    receipt = {
        "source": bound, "variant": args.variant, "command": command,
        "startedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "scope": "Actual native provider/controller/Stage with synthetic component teams; no joined players, application, socket or physical device acceptance",
    }
    (run / "SOURCE_PREFLIGHT.json").write_text(json.dumps(receipt, indent=2) + "\n")
    with (run / "stdout.log").open("w") as out, (run / "stderr.log").open("w") as err:
        result = subprocess.run(command, cwd=source / "extensions" if args.variant == "models" else source, env=env, stdout=out, stderr=err)
    if args.variant == "models":
        result_file = run / "artifacts/HELPER_TESTS.json"
        tests = json.loads(result_file.read_text()) if result_file.exists() else {}
        expected = config["helperTests"]["expectedTests"]
        passed = result.returncode == 0 and tests.get("success") is True and tests.get("numTotalTests") == expected and tests.get("numPassedTests") == expected and tests.get("numFailedTests") == 0
        native = {"status": "PASS" if passed else "FAIL", "kind": "actual-source-helper-tests", "testResult": tests, "expectedTests": expected, "browserStarted": False, "visualAcceptance": False}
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
    print(json.dumps({
        "variant": args.variant, "runRoot": str(run), "exitCode": result.returncode,
        "sourceUnchanged": "sourceAfterError" not in receipt,
    }))
    raise SystemExit(result.returncode or (1 if "sourceAfterError" in receipt else 0))

if __name__ == "__main__":
    main()
