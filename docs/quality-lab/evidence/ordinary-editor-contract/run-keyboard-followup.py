import datetime, hashlib, json, os, pathlib, subprocess, time

ROOT = pathlib.Path(__file__).resolve().parents[4]
SOURCE_PATHS = [
    "packages/e2e/utils/editor.ts",
    "packages/e2e/tests/editor.spec.ts",
    "packages/e2e/tests/browser-acceptance.spec.ts",
    "packages/e2e/utils/manager.ts",
    "packages/e2e/utils/seed-legacy-manager.ts",
    "packages/e2e/playwright.config.ts",
    "extensions/src/locales/index.ts",
    "extensions/src/locales/site-resources.ts",
    "extensions/src/site/locales/index.ts",
    "packages/e2e/tests/manager.spec.ts",
    "packages/e2e/utils/i18n.ts",
    "packages/web/src/i18n-native.test.ts",
    "packages/web/src/i18n.ts",

    "packages/web/src/features/quizz/components/QuestionEditor/index.tsx",
    "packages/web/src/features/quizz/components/studio/header-controls.tsx",
    "packages/web/src/features/quizz/components/studio/use-composite-quizz-save.ts",
    "packages/web/src/features/quizz/components/studio/studio-editor-context.tsx",
    "packages/web/src/features/quizz/components/studio/studio-snapshot.ts",
    "packages/web/src/features/quizz/components/studio/studio-history-draft.test.ts",
]

def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()

def snapshot():
    return {path: hashlib.sha256((ROOT / path).read_bytes()).hexdigest() for path in SOURCE_PATHS}

def utc():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

tracked_diff_before = git("diff", "--name-only")
index_diff_before = git("diff", "--cached", "--name-only")
assert not tracked_diff_before and not index_diff_before, "Tracked source must be clean before execution"
head = git("rev-parse", "HEAD")
assert head == "2be7bc2b3e779202fefe009b5464e56643caab04", head
evidence = pathlib.Path(__file__).parent / ("keyboard-original-" + head[:8])
evidence.mkdir(exist_ok=False)
receipt = {"schemaVersion": 1, "sourceCommit": head, "startedAt": utc(), "cwd": str(ROOT / "packages/e2e"), "sourceHashesBefore": snapshot(), "productionActionsPerformed": False, "rootOperatorSourceHandoff": "fc2eba4b5bacac994fa96cd108f402556aeb08d8", "independentProofOfProductCommits": ["18c22fabb7790eaf3ec5ef828eaadff3bfa0ed0a", "28e87f6b319c8b64cacb1a802f7373b104abcf89"], "config": "packages/e2e/playwright.config.ts", "testTimeoutMs": 90000, "expectTimeoutMs": 20000, "workers": 1, "retries": 0}
preflight = subprocess.run(["python3", "scripts/qa/quality_original_assets.py", "--output", str(evidence / "asset-preflight.json")], cwd=ROOT, capture_output=True, text=True)
receipt["assetPreflightExit"] = preflight.returncode
if preflight.returncode:
    receipt.update({"completedAt": utc(), "exitCode": preflight.returncode, "stage": "asset-preflight-failed"})
    (evidence / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    raise SystemExit(preflight.returncode)

grep = "uses original Studio controls for every card kind, keyboard navigation and media"
command = ["/usr/local/bin/node", "../../extensions/node_modules/@playwright/test/cli.js", "test", "-c", "playwright.config.ts", "tests/editor.spec.ts", "--project=chromium", "--workers=1", "--retries=0", "--grep", grep, "--reporter=list,json", "--output=" + str(evidence / "artifacts")]
env = os.environ.copy()
env["PLAYWRIGHT_BROWSERS_PATH"] = "/mnt/development/tooling/tadazz/ms-playwright"
env["PLAYWRIGHT_JSON_OUTPUT_FILE"] = str(evidence / "report.json")
receipt.update({"stage": "running-original-browser-config", "command": command, "browserCache": env["PLAYWRIGHT_BROWSERS_PATH"], "reportPath": str(evidence / "report.json"), "logPath": str(evidence / "run.log")})
(evidence / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
receipt["trackedSourceCleanBefore"] = True
receipt["nodeVersion"] = subprocess.check_output(["/usr/local/bin/node", "--version"], text=True).strip()
receipt["playwrightVersion"] = json.loads((ROOT / "extensions/node_modules/@playwright/test/package.json").read_text())["version"]
receipt["hostCpuCount"] = os.cpu_count()
receipt["hostLoadSamples"] = []
receipt["sharedHostContext"] = "Shared host; root coordinates browser/build and load-probe windows. No performance threshold claim."
start = time.monotonic()
with (evidence / "run.log").open("w") as log:
    process = subprocess.Popen(command, cwd=ROOT / "packages/e2e", env=env, stdout=log, stderr=subprocess.STDOUT)
    while True:
        receipt["hostLoadSamples"].append({"observedAt": utc(), "loadAverage1m5m15m": list(os.getloadavg())})
        try:
            process.wait(timeout=5)
            break
        except subprocess.TimeoutExpired:
            pass
    result = subprocess.CompletedProcess(command, process.returncode)
receipt.update({"stage": "completed", "exitCode": result.returncode, "completedAt": utc(), "durationSeconds": time.monotonic() - start, "sourceCommitAfter": git("rev-parse", "HEAD"), "sourceHashesAfter": snapshot()})
receipt["sourceHashesUnchanged"] = receipt["sourceHashesBefore"] == receipt["sourceHashesAfter"]
receipt["trackedSourceCleanAfter"] = not git("diff", "--name-only") and not git("diff", "--cached", "--name-only")
report_path = evidence / "report.json"
if report_path.exists():
    report = json.loads(report_path.read_text())
    receipt["reportStats"] = report.get("stats")
for name in ["run.log", "report.json", "asset-preflight.json"]:
    path = evidence / name
    if path.exists():
        data = path.read_bytes()
        receipt.setdefault("artifacts", []).append({"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
(evidence / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
print(json.dumps({"evidence": str(evidence), "exitCode": result.returncode, "stats": receipt.get("reportStats"), "sourceHashesUnchanged": receipt["sourceHashesUnchanged"]}), flush=True)
raise SystemExit(result.returncode)
