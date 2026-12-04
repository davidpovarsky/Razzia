#!/usr/bin/env python3
"""Run all original-gallery viewport partitions and reconcile exact coverage."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import argparse, datetime, fcntl, hashlib, json, os, re, shutil, signal, subprocess, threading, time
from urllib.request import urlopen
from urllib.parse import urlparse

here = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("--manifest", required=True)
parser.add_argument("--revision", required=True)
parser.add_argument("--attempt", required=True)
parser.add_argument("--workers", type=int, default=3, choices=[1, 2, 3])
args = parser.parse_args()
assert re.fullmatch(r"[A-Za-z0-9_-]{1,60}", args.attempt)
assert re.fullmatch(r"[0-9a-f]{40}", args.revision)
manifest_path = Path(args.manifest).resolve()
manifest = json.loads(manifest_path.read_text())
assert manifest["revision"] == args.revision
origin = urlparse(manifest["origin"])
assert origin.scheme == "http" and origin.hostname == "127.0.0.1" and origin.port
with urlopen(manifest["origin"] + "/__qa_status", timeout=15) as response:
    observed = json.load(response)
for key in ["revision", "renderer", "pinSha256", "publicSources"]:
    assert observed[key] == manifest[key], key
assert len(manifest["publicSources"]) == 8
assert sum(game["questions"] for game in manifest["publicSources"]) == 161
node = os.environ.get("QA_NODE") or shutil.which("node")
assert node
lock_path = here / ("matrix-" + args.attempt + ".lock")
lock = lock_path.open("a")
fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
result_path = here / ("matrix-" + args.attempt + ".json")
assert not result_path.exists(), "Do not overwrite a previous acceptance run"
progress_path = here / ("matrix-" + args.attempt + "-progress.json")
assert not progress_path.exists(), "Use a distinct attempt after an interrupted run"
entries = {}
guard = threading.Lock()
started = datetime.datetime.now(datetime.timezone.utc).isoformat()
def persist():
    progress_path.write_text(json.dumps({"startedAt": started, "revision": args.revision, "partitions": entries}, indent=2))
def partition(engine, viewport):
    name = engine + "-" + viewport
    attempt = args.attempt + "-" + viewport
    report_path = here / ("sweep-" + engine + "-" + attempt + ".json")
    log_path = here / ("sweep-" + engine + "-" + attempt + ".log")
    assert not report_path.exists() and not log_path.exists()
    env = dict(os.environ, QA_BROWSER=engine, QA_VIEWPORTS=viewport,
               QA_ATTEMPT=attempt, QA_SERVER_MANIFEST=str(manifest_path),
               QA_EXPECT_REVISION=args.revision)
    with log_path.open("w") as log:
        proc = subprocess.Popen([node, str(here / "sweep.mjs")], cwd=here, env=env,
                                stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        with guard:
            entries[name] = {"engine": engine, "viewport": viewport, "pid": proc.pid,
                             "startedAt": time.time(), "report": report_path.name, "log": log_path.name}
            persist()
        try:
            code = proc.wait(timeout=7200)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGTERM)
            try: proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait(timeout=10)
            code = "timeout"
    with guard:
        entries[name].update(exit=code, finishedAt=time.time())
        persist()
    return name, report_path
futures = {}
errors = []
paths = {}
with ThreadPoolExecutor(max_workers=args.workers) as pool:
    for engine in ["chromium", "webkit"]:
        for viewport in ["desktop", "tablet", "mobile"]:
            futures[pool.submit(partition, engine, viewport)] = (engine, viewport)
    for task in as_completed(futures):
        try:
            name, report_path = task.result()
            paths[name] = report_path
        except Exception as error:
            errors.append({"partition": futures[task], "error": str(error)})
seen = set()
expected_sets = {}
receipts = []
for name, report_path in sorted(paths.items()):
    if not report_path.is_file():
        errors.append({"partition": name, "error": "Missing final receipt"})
        continue
    report = json.loads(report_path.read_text())
    entry = entries[name]
    correct = report["revision"] == args.revision and report["renderer"] == manifest["renderer"]
    keys = {check["key"] for check in report["checks"] if check.get("passed")}
    full_keys = {(entry["engine"], key) for key in keys}
    duplicates = seen.intersection(full_keys)
    seen.update(full_keys)
    expected_sets[name] = {key.split("/", 1)[0] + "/" + key.rsplit("/", 1)[1] for key in keys}
    passed = entry["exit"] == 0 and report["complete"] and correct and len(keys) == 881 and not duplicates
    receipts.append({"partition": name, "complete": passed, "passedFrames": len(keys),
                     "failureCount": len(report["failures"]), "unvisitedCount": len(report["unvisited"]),
                     "pageErrors": len(report["pageErrors"]), "blockedRequests": len(report["blockedRequests"]),
                     "receipt": report_path.name, "sha256": hashlib.sha256(report_path.read_bytes()).hexdigest(),
                     "browser": report.get("browser"), "expectedFrames": report.get("expectedFrames")})
if expected_sets and any(keys != next(iter(expected_sets.values())) for keys in expected_sets.values()):
    errors.append({"error": "Partitions do not cover the same authored chapter inventory"})
result = {"startedAt": started, "finishedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
          "revision": args.revision, "renderer": manifest["renderer"], "pinSha256": manifest["pinSha256"],
          "games": 8, "questions": 161, "chapters": 881, "expectedFrames": 5286,
          "passedFrames": len(seen), "partitions": receipts, "errors": errors,
          "scope": "All authored gallery states/layout/media decoding through the original provider and renderer; full-duration sound and live interactions have separate acceptance.",
          "complete": len(receipts) == 6 and len(seen) == 5286 and not errors and all(x["complete"] for x in receipts)}
result_path.write_text(json.dumps(result, indent=2))
print(json.dumps(result), flush=True)
raise SystemExit(0 if result["complete"] else 1)
