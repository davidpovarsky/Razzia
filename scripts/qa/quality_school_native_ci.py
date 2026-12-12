"""Independent evidence admission for the additive School native continuation.

No application is imported. Raw command, unit, process, report and attachment
records are checked. A framework PASS or producer boolean alone is insufficient.
"""

import argparse
import ast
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
import shutil
import signal
import socket
import subprocess
import sys
import tarfile
import tempfile
import zipfile
import zlib

# Source provenance checks must not create untracked helper bytecode.
sys.dont_write_bytecode = True

from quality_native_auth_ci import file_record, regular_file, require, sha256
from quality_public_preview_ci import build_inventory

SCHEMA = "tadazz-school-native-ci-v1"
TITLE = "School Files 1.1: eight original public questions with real votes, paused reveal reconnect, scores and finale"
PROJECTS = ("chromium", "webkit-ipad")
OUTPUT = "work/ci-e2e/tadazz-show/school-native"
ORIGINAL_REPORT = "work/ci-e2e/tadazz-show/playwright-report.json"
CONFIG = "packages/e2e/playwright.school-native.config.ts"
ORIGINAL_CONFIG = "packages/e2e/playwright.tadazz-show.config.ts"
ROUTING = "packages/e2e/ci-case-routing.json"
# The original153 baseline and all original lane arrays remain exact.
# This routing adds only the separately admitted ordinary Studio support case.
# Previous whole-file SHA256:27447764f4f3f83fa21c7956e92a2b2f20cd0277121745e77dacb309b9abfea2.
ROUTING_SHA = "751cf8a67cab258b30afca9de0ae81ccbb6302268546f4e1a2b37371d3b4fd38"
CONFIG_SHA = "0d2d209cf0cd5aeccbab04c586cc42b460ee033e12e79ec8f38e00fc32e08dae"
ORIGINAL_CONFIG_SHA = "914d80aca079d9db93b54c66768a858ea65702a9a027cb161eef9b561a4b4791"
# Historical 9eb449928baf77cb1bc2dc8af011b348d3d6fbbb oracle qualification.
# Keep its pin as provenance; it is not current-source execution acceptance.
SCHOOL_ORACLE_PREDECESSOR_SHA = "8262ad84d00d93b358f5c1d9090cd64eae25b9062186316bcf0fb7028e166abf"
# eaafbc8629ff6185467b232c29ff34628b8105b5 follows authored product 2549ece:
# its sole oracle delta removes the obsolete closing subtitle. The strict
# authored-object and browser absence assertions remain required.
QUALIFIED_SCHOOL_QA = {
    "packages/e2e/qa/school-native/global-setup.ts": "811291d16a43bd3112782b45c2f3b30baaf428663a4f748d472fc54062a2cbef",
    "packages/e2e/qa/school-native/oracles.ts": "5d89d6173875ec079f54c888c7b489e74fc3309e084cfab10930c13de158967f",
    "packages/e2e/qa/school-native/oracles.test.ts": "e2f99c79490539db5fdb5e9781fe215cad5025f6fd6ad2c9e800ca953ba5239a",
}
BUILD_ARGV = ("pnpm", "--filter", "@razzia/web", "exec", "vite", "build", "--config",
              "../../extensions/site.vite.config.ts", "--configLoader", "runner")
REQUIRED = (
    ".github/workflows/ci.yml", ".github/actions/setup/action.yml",
    ".github/actions/seal-artifact/action.yml", CONFIG, ORIGINAL_CONFIG, ROUTING,
    "scripts/qa/ci_school_native.py", "scripts/qa/quality_school_native_ci.py",
    "scripts/qa/test_quality_school_native_ci.py", "scripts/qa/ci-e2e-routing.py",
    "scripts/qa/quality_native_auth_ci.py", "scripts/qa/quality_public_preview_ci.py",
    "scripts/qa/capture_application_preview.py", "extensions/site.vite.config.ts",
    "packages/web/vite.config.ts", "packages/e2e/utils/fixtures.ts",
    "packages/e2e/utils/manager.ts", "packages/e2e/utils/player.ts",
    "packages/e2e/utils/extension-manager.ts", "packages/e2e/tests/tadazz-full-show-parity.spec.ts",
    "pnpm-lock.yaml", "pnpm-workspace.yaml", "package.json",
) + tuple("packages/e2e/qa/school-native/" + x for x in (
    "school-native.spec.ts", "global-setup.ts", "owned-run.ts", "oracles.ts",
    "oracles.test.ts", "browser-observation.ts"))
MAX_JSON = 32 * 1024 * 1024
MAX_TRACE = 1024 * 1024 * 1024
MAX_INSPECTION = 4 * MAX_TRACE
HASH = re.compile(r"[0-9a-f]{64}\Z")
REVISION = re.compile(r"[0-9a-f]{40}\Z")
UNIT = re.compile(r"tadazz-school-ci-[0-9a-f]{32}-[a-z0-9-]+\.service\Z")
KEYS = ("maths", "language", "science", "geometry", "fractions", "science-sky", "time", "reflection")
QUESTIONS = (
    ("What is 8 × 6?", ("42", "46", "48", "56"), 2, (2, 0, 0)),
    ("Which word is an adjective?", ("Jump", "Quickly", "Bright", "Pencil"), 2, (2, 2, 1)),
    ("What do plants absorb through their roots?", ("Sunlight", "Water", "Clouds", "Moonlight"), 1, (1, 0, 2)),
    ("How many degrees are there in a right angle?", ("45", "90", "180", "360"), 1, (1, 3, 3)),
    ("Which fraction is equal to one half?", ("2/4", "1/4", "3/4", "4/4"), 0, (0, 0, 1)),
    ("Which object orbits Earth?", ("The Sun", "Mars", "The Moon", "Venus"), 2, (2, 0, 3)),
    ("How many minutes are there in an hour and a half?", ("60", "75", "90", "120"), 2, (2, 1, 1)),
    ("Which discovery would you like to explore next?", ("Space and planets", "Animals and nature", "Numbers and puzzles", "Stories and imagination"), None, (1, 1, 3)),
)
PLAYERS = ("School Alice", "School Bob", "School Cara")
TIMELINE = ("opening", "question", "question", "question", "question", "transition",
            "question", "question", "question", "question", "leaderboard", "closing")
PURE_TITLES = (
    "score window independently bounds the real 25-second 1000-point rule",
    "response observation may follow the deadline but the real click must precede it",
    "reversed or nonfinite vote evidence is rejected",
    "a correct-looking result outside the independent score window is rejected",
    "personal correctness cannot be inferred from the largest audience count",
    "wrong answers must earn zero despite a plausible total",
    "an inflated cumulative total is rejected",
    "a survey cannot qualify a personal correctness result",
    "complete independently known eight-question ledger is admitted",
    "a missing original question cannot qualify a completed School journey",
    "a changed original 25-second question cannot qualify",
    "the crowd favourite cannot replace the actual correct answer",
    "a skipped-question flag is rejected even with otherwise plausible rows",
    "the final ledger must retain all three genuine votes",
    "changed submitted answer IDs are rejected",
    "persisted per-question points must match the previously admitted live award",
    "survey correctness and points fields are rejected even when false or zero",
    "a fabricated final score or reordered ranking is rejected",
    "actual classroom catalogue preserves all eight independently authored School cards",
    "actual classroom conversion preserves all eight native questions and its serialized roundtrip",
    "native School rejects explicit survey solutions and changed quiz solution indices",
    "School library listing admits the complete independently expected metadata",
    "School library listing requires one exact subject and imported identity",
    "School library listing rejects missing altered or additional metadata",
    "School library listing rejects stale future or noncanonical update times",
    "School library listing rejects invalid import observation windows",
)
PURE_ARGV = ("pnpm", "--filter", "@razzia/socket", "exec", "node", "--import", "tsx",
             "--test", "--test-reporter=tap", "../e2e/qa/school-native/oracles.test.ts")
OWNERSHIP_POSITIVE = "import subprocess,sys,os; p=subprocess.Popen([sys.executable,'-c','import time;time.sleep(1)'],start_new_session=True); p.wait()"
OWNERSHIP_NEGATIVE = "import subprocess,sys; subprocess.Popen([sys.executable,'-c','import time;time.sleep(60)'],start_new_session=True)"


# Only failures created in this module can contribute public command metadata.
_COMMAND_OUTCOME_TOKEN = object()
_COMMAND_OUTCOME_PHASES = (
    "ownership-positive", "ownership-negative", "original", "verifier-controls",
    "pure-controls", "discovery-command", "school-command",
)


def require_command_exit(condition, phase, exit_code):
    if not condition:
        error = ValueError("Command phase failed")
        error._school_command_outcome = (_COMMAND_OUTCOME_TOKEN, phase, exit_code)
        raise error


def command_failure_outcome(error):
    """Project only token-bound phase/exit metadata, never exception text."""
    if type(error) is not ValueError:
        return {}
    attributes = object.__getattribute__(error, "__dict__")
    if type(attributes) is not dict or len(attributes) != 1:
        return {}
    name, metadata = next(iter(dict.items(attributes)))
    if type(name) is not str or name != "_school_command_outcome":
        return {}
    if type(metadata) is not tuple or len(metadata) != 3:
        return {}
    token, phase, exit_code = metadata
    if token is not _COMMAND_OUTCOME_TOKEN or type(phase) is not str or phase not in _COMMAND_OUTCOME_PHASES:
        return {}
    if type(exit_code) is not int or not -255 <= exit_code <= 255:
        return {}
    return {"commandOutcome": {"phase": phase, "exitCode": exit_code, "classification": "EXIT_MISMATCH"}}


def obj(value):
    require(type(value) is dict, "Expected object")
    return value


def number(value):
    require(type(value) in (int, float) and math.isfinite(value), "Expected finite number")
    return value


def same_json(actual, expected):
    """JSON equality with JavaScript's boolean/number distinction preserved."""
    if type(expected) in (int, float):
        return type(actual) in (int, float) and math.isfinite(actual) and actual == expected
    if type(actual) is not type(expected):
        return False
    if type(expected) is list:
        return len(actual) == len(expected) and all(same_json(a, b) for a, b in zip(actual, expected))
    if type(expected) is dict:
        return actual.keys() == expected.keys() and all(same_json(actual[key], value) for key, value in expected.items())
    return actual == expected


def timestamp(value):
    require(type(value) is str, "Timestamp absent")
    parsed = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(parsed.tzinfo is not None and parsed.utcoffset() == datetime.timedelta(0), "Timestamp must be UTC")
    return parsed.timestamp()


def load_json(path, root, limit=MAX_JSON):
    regular_file(path, root)
    require(0 < path.stat().st_size <= limit, "JSON byte limit")
    return json.loads(path.read_bytes())


def git(repository, *args):
    result = subprocess.run(
        ["git", "-c", "gc.auto=0", "-c", "maintenance.auto=false", "-c", "protocol.allow=never",
         "-C", str(repository), *args],
        env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_OPTIONAL_LOCKS": "0"},
        capture_output=True, timeout=30, check=True)
    require(len(result.stdout) <= 16 * 1024 * 1024, "Git metadata byte limit")
    return result.stdout


def input_name(name):
    return (name.startswith(("packages/", "extensions/", "scripts/qa/", ".github/"))
            or name in ("pnpm-lock.yaml", "pnpm-workspace.yaml", "package.json"))


def committed_sources(repository, candidate, required=REQUIRED):
    """Compare working bytes with committed blob IDs, independent of index stat caches."""
    require(REVISION.fullmatch(candidate), "Invalid candidate")
    require(git(repository, "rev-parse", "HEAD").decode().strip() == candidate, "Candidate HEAD changed")
    require(git(repository, "diff", "--name-only", "HEAD", "--").strip() == b"", "Tracked source changed")
    untracked = git(repository, "ls-files", "--others", "--exclude-standard", "-z").decode().split("\0")
    shadows = [name for name in untracked if name and input_name(name)]
    require(not shadows, "Untracked source shadow: " + json.dumps({
        "count": len(shadows), "firstPaths": [name[:512] for name in shadows[:10]],
        "pathLimit": 10, "pathCharacterLimit": 512}, ensure_ascii=True))
    rows = {}
    for entry in git(repository, "ls-tree", "-r", "-z", candidate).split(b"\0"):
        if not entry:
            continue
        header, raw_name = entry.split(b"\t", 1)
        name = raw_name.decode()
        if not input_name(name):
            continue
        mode, kind, blob = header.decode().split()
        require(kind == "blob" and mode in ("100644", "100755"), "Unsupported first-party input type")
        path = regular_file(repository / name, repository)
        size = path.stat().st_size
        require(size <= 512 * 1024 * 1024, "Input file bound")
        object_hash = hashlib.sha1(f"blob {size}\0".encode())
        digest = hashlib.sha256()
        with path.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                object_hash.update(block)
                digest.update(block)
        require(object_hash.hexdigest() == blob, "Committed input bytes differ: " + name)
        rows[name] = {"bytes": size, "sha256": digest.hexdigest(), "gitBlob": blob}
    require(set(required) <= rows.keys(), "Required source input missing")
    require(git(repository, "rev-parse", "HEAD").decode().strip() == candidate, "HEAD changed during source read")
    return rows


def qualified_school_sources(rows):
    for name, expected in {ROUTING: ROUTING_SHA, CONFIG: CONFIG_SHA,
                           ORIGINAL_CONFIG: ORIGINAL_CONFIG_SHA, **QUALIFIED_SCHOOL_QA}.items():
        require(rows.get(name, {}).get("sha256") == expected, "Qualified original/School contract changed: " + name)


def original_argv(ledger):
    require(ledger["originalSourceCases"] == 153, "Original reviewed identity denominator changed")
    lane = next(row for row in ledger["lanes"] if row["name"] == "tadazz-show")
    require(lane["config"] == "playwright.tadazz-show.config.ts" and lane["projects"] == list(PROJECTS) and
            len(lane["cases"]) == 3 and lane["gameSpeed"] == 1, "Original Tadazz lane changed")
    return ["pnpm", "test:e2e", "--config=playwright.tadazz-show.config.ts",
            *[r"(^|/)" + re.escape(name) + "$" for name in lane["files"]], "--reporter=list,json,github"]


def workspace_aliases(repository):
    manifests = [repository / "package.json", repository / "extensions/package.json"]
    manifests += sorted((repository / "packages").glob("*/package.json"))
    manifests += [repository / "extensions/src/mcp-app/package.json"]
    owners = {}
    for path in manifests:
        if path.is_file():
            value = load_json(path, repository)
            if str(value.get("name", "")).startswith("@razzia/"):
                require(value["name"] not in owners, "Duplicate workspace owner")
                owners[value["name"]] = path.parent
    rows = []
    for path in manifests:
        if not path.is_file():
            continue
        value = load_json(path, repository)
        names = {name for group in ("dependencies", "devDependencies", "peerDependencies")
                 for name in value.get(group, {}) if name.startswith("@razzia/")}
        for name in sorted(names):
            alias = path.parent / "node_modules" / name
            require(name in owners and alias.resolve(strict=True) == owners[name], "Foreign or missing workspace alias")
            rows.append({"alias": str(alias.relative_to(repository)), "owner": str(owners[name].relative_to(repository))})
    return rows


def verify_toolchain(repository, value):
    python = Path(sys.executable).resolve(strict=True)
    require(value["python"] == {"path": str(python), "sha256": sha256(python), "version": sys.version,
                                "optimize": sys.flags.optimize} and sys.flags.optimize == 0, "Actual Python identity changed")
    for name, version in (("node", r"v26\.\d+\.\d+"), ("pnpm", r"11\.\d+\.\d+")):
        found = shutil.which(name)
        require(found is not None, "Installed command absent")
        path = Path(found).resolve(strict=True)
        actual = subprocess.run([str(path), "--version"], capture_output=True, text=True, timeout=5)
        require(actual.returncode == 0 and len(actual.stdout) < 4096 and actual.stderr == "", "Tool version query failed")
        require(re.fullmatch(version, actual.stdout.strip()), "Original CI tool major changed")
        require(value["commands"][name] == {"path": str(path), "sha256": sha256(path), "version": actual.stdout.strip()},
                "Actual executable binding changed")
    packages = {"playwright": "packages/e2e/node_modules/@playwright/test/package.json",
                "tsx": "packages/socket/node_modules/tsx/package.json", "vite": "packages/web/node_modules/vite/package.json"}
    require(set(value["packages"]) == set(packages), "Installed package inventory changed")
    for name, relative in packages.items():
        path = (repository / relative).resolve(strict=True)
        require(path.is_file() and path.stat().st_size < 1024 * 1024, "Installed package manifest missing or excessive")
        require(value["packages"][name] == {"path": str(path), "sha256": sha256(path),
                "version": json.loads(path.read_bytes())["version"]}, "Installed package changed")
    require(value["aliases"] == workspace_aliases(repository), "Workspace resolution changed")


def verify_build(build, prepared, repository, candidate, dist):
    require(prepared["distInitiallyAbsent"] is True and build["buildStepOutcome"] == "success" and
            build["candidate"] == candidate and build["sourceBefore"] == prepared["sources"] == build["sourceAfter"] and
            build["argv"] == list(BUILD_ARGV) and build["cwd"] == str(repository) and build["siteEnabled"] == "false",
            "Original SITE=false build recipe not bound")
    require(build["inventory"] == build_inventory(dist) and any(row["path"] == "index.html" and row["bytes"] > 0
            for row in build["inventory"]), "Original complete build not retained")


def properties(text):
    result = {}
    for line in text.splitlines():
        require("=" in line, "Malformed systemctl record")
        key, value = line.split("=", 1)
        require(key not in result, "Duplicate unit property")
        result[key] = value
    return result


def seconds(value):
    units = {"us": 0.000001, "ms": 0.001, "s": 1, "min": 60, "h": 3600, "d": 86400}
    matches = list(re.finditer(r"(\d+(?:\.\d+)?)(us|ms|min|s|h|d)", value))
    require(matches and "".join(m.group() for m in matches) == value.replace(" ", ""), "Unknown unit duration")
    return sum(float(m[1]) * units[m[2]] for m in matches)


def proc_stat(raw):
    require(isinstance(raw, str) and ") " in raw, "Missing process stat")
    left, tail = raw.rsplit(") ", 1)
    values = tail.split()
    require(len(values) >= 20, "Truncated process stat")
    return {"pid": int(left.split(" ", 1)[0]), "state": values[0],
            "pgid": int(values[2]), "sid": int(values[3]), "startTicks": int(values[19])}


def raw_members(snapshot, cgroup):
    require(snapshot.get("scanErrors") == [], "Incomplete process/cgroup census")
    pids = set()
    files = snapshot.get("files")
    require(type(files) is list and len(files) <= 128, "Cgroup inventory missing")
    require(type(snapshot.get("directoryAbsent")) is bool and
            (not snapshot["directoryAbsent"] or files == []) and
            len({row["path"] for row in files}) == len(files), "Contradictory cgroup inventory")
    require(snapshot.get("directoryAbsent") is True or any(row.get("path") == cgroup + "/cgroup.procs" for row in files),
            "Existing cgroup root was not read")
    for row in files:
        require(".." not in Path(row["path"]).parts and "//" not in row["path"], "Unsafe cgroup record path")
        require(row["path"] == cgroup + "/cgroup.procs" or
                (row["path"].startswith(cgroup + "/") and row["path"].endswith("/cgroup.procs")),
                "Unbound cgroup record")
        for token in row["data"].split():
            require(token.isdigit() and int(token) > 0, "Malformed cgroup PID")
            pids.add(int(token))
    require(type(snapshot.get("proc")) is list, "Proc membership scan absent")
    require(len({row["pid"] for row in snapshot["proc"]}) == len(snapshot["proc"]), "Duplicate process census")
    for row in snapshot["proc"]:
        value = proc_stat(row["stat"])
        require(value["pid"] == row["pid"], "Proc PID mismatch")
        require(any(line == "0::" + cgroup or line.startswith("0::" + cgroup + "/")
                    for line in row["cgroup"].splitlines()), "Proc belongs to another unit")
        pids.add(value["pid"])
    require(len(pids) <= 4096, "Cgroup PID bound")
    return pids


def verify_unit_records(intent, samples, command, interventions):
    """Raw terminal membership, not groupAbsent/complete producer flags."""
    require(UNIT.fullmatch(intent["unit"]), "Invalid owned unit")
    cgroup = "/system.slice/" + intent["unit"]
    require(intent["cgroup"] == cgroup, "Wrong cgroup binding")
    before = properties(intent["before"]["stdout"])
    require(before.get("LoadState") == "not-found", "Unit was already present")
    require(samples and len(samples) <= 6000, "Unit observations absent or unbounded")
    require(interventions == [], "Outer cleanup intervention prevents acceptance")
    invocation = None
    observed_identities = set()
    for sample in samples:
        require(sample["systemctl"]["exit"] == 0, "Unit query failed")
        p = properties(sample["systemctl"]["stdout"])
        expected = {"Id": intent["unit"], "LoadState": "loaded", "Transient": "yes",
                    "UnitFileState": "transient", "Type": "exec", "RemainAfterExit": "yes",
                    "Restart": "no", "KillMode": "control-group", "UMask": "0077",
                    "WorkingDirectory": intent["cwd"], "User": str(intent["uid"]),
                    "Group": str(intent["gid"])}
        require(all(p.get(k) == v for k, v in expected.items()), "Unit launch properties changed")
        require(seconds(p["RuntimeMaxUSec"]) == intent["runtimeSeconds"], "Unit runtime bound changed")
        require(seconds(p["TimeoutStartUSec"]) == 10 and seconds(p["TimeoutStopUSec"]) == 30,
                "Unit lifecycle bounds changed")
        prefix = "{ path=" + intent["payloadArgv"][0] + " ; argv[]=" + " ".join(intent["payloadArgv"]) + " ; ignore_errors=no ; "
        require(p.get("ExecStart", "").startswith(prefix) and p["ExecStart"].count("argv[]=") == 1,
                "Unit ExecStart differs")
        require(re.fullmatch(r"[0-9a-f]{32}", p.get("InvocationID", "")), "Invocation absent")
        current = (p["InvocationID"], int(p["ExecMainPID"]))
        require(current[1] == command["envelopePid"] and current[1] > 0, "Envelope PID not bound")
        if invocation is None:
            invocation = current
        require(current == invocation, "Unit invocation changed")
        require(p.get("ControlGroup") in ("", cgroup), "Unit moved cgroup")
        members = raw_members(sample["cgroup"], cgroup)
        main_pid = int(p.get("MainPID", "0"))
        require(main_pid == 0 or main_pid == command["envelopePid"] and main_pid in members,
                "Active envelope not in exact owned cgroup")
        for row in sample["cgroup"]["proc"]:
            parsed = proc_stat(row["stat"])
            observed_identities.add((parsed["pid"], parsed["startTicks"]))
    last = samples[-1]
    p = properties(last["systemctl"]["stdout"])
    require(p.get("MainPID") == "0" and p.get("SubState") == "exited" and
            p.get("ActiveState") == "active" and p.get("ExecMainCode") == "1" and
            p.get("ExecMainStatus") == "0" and p.get("Result") == "success",
            "Custody envelope did not terminate normally")
    require(not raw_members(last["cgroup"], cgroup), "Owned descendants remain")
    require(type(last.get("known")) is list, "Known process recheck absent")
    final_known = {(row["pid"], row["startTicks"]) for row in last["known"]}
    require(observed_identities <= final_known, "Observed process omitted from final identity recheck")
    envelope = proc_stat(command["envelopeStat"])
    require(envelope["pid"] == command["envelopePid"] and
            "0::" + cgroup in command["envelopeCgroup"].splitlines(), "Envelope initial cgroup not bound")
    require({(envelope["pid"], envelope["startTicks"]),
             (command["pid"], command["startTicks"])} <= final_known,
            "Command/envelope omitted from final process recheck")
    for row in last["known"]:
        require(type(row["pid"]) is int and row["pid"] > 0 and type(row["startTicks"]) is int,
                "Known process identity absent")
        if row["stat"] is not None:
            value = proc_stat(row["stat"])
            require(value["pid"] == row["pid"] and value["startTicks"] != row["startTicks"],
                    "Known process remains, including zombie")
    require(command.get("error") is None and command.get("timedOut") is False,
            "Command incomplete or outer timeout")
    require(type(command.get("exit")) is int, "Actual command exit missing")
    return invocation


def read_lines(path, root, limit=64 * 1024 * 1024):
    regular_file(path, root)
    require(path.stat().st_size <= limit, "Raw observation byte cap")
    with path.open() as stream:
        rows = []
        for line in stream:
            require(len(line) <= MAX_JSON, "Raw observation line cap")
            rows.append(json.loads(line))
    return rows


def verify_command(directory, root, argv, cwd, bound, expected_exit=0, residual_expected=False):
    intent = load_json(directory / "unit.intent.json", root)
    command = load_json(directory / "command.json", root)
    launch = load_json(directory / "command.launch.json", root)
    request = load_json(directory / "request.json", root)
    owner = load_json(root / "owner.json", root)
    require(intent["unit"] == "tadazz-school-ci-" + owner["nonce"] + "-" + directory.name + ".service" and
            intent["uid"] == request["uid"] == owner["uid"] == os.getuid() and
            intent["gid"] == request["gid"] == owner["gid"] == os.getgid(), "Foreign phase/owner identity")
    expected_payload = [str(Path(sys.executable).resolve()), str(cwd / "scripts/qa/ci_school_native.py"), "_payload", str(directory / "request.json")]
    require(intent["payloadArgv"] == expected_payload and intent["producerSha256"] == sha256(cwd / "scripts/qa/ci_school_native.py") and
            intent["requestSha256"] == sha256(directory / "request.json"), "Unbound custody payload")
    require(request["argv"] == list(argv) and request["cwd"] == str(cwd) and request["seconds"] == bound and
            request["uid"] == os.getuid() and request["gid"] == os.getgid(), "Unbound command request")
    require(intent["runtimeSeconds"] == (5400 if directory.name == "original" else bound + 60), "Service backstop changed")
    environment = load_json(root / "environment.json", root)
    expected_env = dict(environment)
    expected_unset = []
    if directory.name in ("discovery-command", "school-command"):
        expected_env.update(TADAZZ_SCHOOL_NATIVE_RUN_ROOT=str(root / ("discovery" if directory.name == "discovery-command" else "run")),
                            TADAZZ_SCHOOL_NATIVE_DIST=str(cwd / "packages/web/dist"))
        expected_unset = ["PLAYWRIGHT_JSON_OUTPUT_FILE", "TEST_WORKER_INDEX", "TADAZZ_SCHOOL_NATIVE_NONCE"]
    require(request["env"] == expected_env and request["unset"] == expected_unset, "Command environment isolation changed")
    require(command["argv"] == list(argv) and command["cwd"] == str(cwd), "Command argv/cwd changed")
    require(command["outerSeconds"] == bound and intent["commandSeconds"] == bound,
            "Command outer bound changed")
    require(0 <= timestamp(command["finishedAt"]) - timestamp(command["startedAt"]) <= bound + 5,
            "Command timestamps exceed their original outer bound")
    require(command["envelopePid"] == launch["envelopePid"], "Envelope launch mismatch")
    require(launch["argv"] == list(argv) and launch["cwd"] == str(cwd), "Original launch mismatch")
    parsed_launch = proc_stat(launch["stat"])
    require(type(launch["pid"]) is int and launch["pid"] > 0 and
            parsed_launch["pid"] == parsed_launch["pgid"] == parsed_launch["sid"] == launch["pid"] and
            launch["newSession"] is True, "Command PID/new session binding missing")
    require("0::" + intent["cgroup"] in launch["cgroup"].splitlines(), "Command launched outside owned cgroup")
    require(command["pid"] == launch["pid"] and command["startTicks"] == proc_stat(launch["stat"])["startTicks"],
            "Command process identity changed")
    interventions_path = directory / "interventions.jsonl"
    interventions = read_lines(interventions_path, root) if interventions_path.exists() else []
    samples = read_lines(directory / "unit.observations.jsonl", root)
    if residual_expected:
        require(directory.name == "ownership-negative" and command["exit"] == 0 and
                command["error"] is None and command["timedOut"] is False and
                len(interventions) == 1 and interventions[0]["kind"] == "outer-unit-stop" and
                set(interventions[0]["members"]) == raw_members(samples[-1]["cgroup"], intent["cgroup"]),
                "Unbound detached-child qualification failure")
        try:
            verify_unit_records(intent, samples, command, [])
        except ValueError as error:
            require(str(error) == "Owned descendants remain", "Ownership counterexample failed for another reason")
        else:
            raise ValueError("Ownership counterexample was falsely admitted")
    else:
        verify_unit_records(intent, samples, command, interventions)
    require_command_exit(command["exit"] in expected_exit if isinstance(expected_exit, tuple) else command["exit"] == expected_exit,
                         directory.name, command["exit"])
    for name in ("stdout", "stderr"):
        require(file_record(directory / name, root) == command[name], "Command log bytes changed")
    return command


def verify_ports(raw, ports=(3010, 3011)):
    require(raw.get("errors") == [] and set(raw["ports"]) == {str(x) for x in ports}, "Port inspection incomplete")
    for port in ports:
        row = raw["ports"][str(port)]
        require(type(row["socketRows"]) is list and all(x["port"] == port and x["family"] in ("tcp", "tcp6")
                and re.fullmatch(r"[0-9A-F]{2}", x["state"]) for x in row["socketRows"]), "Unbound raw socket inventory")
        require(row["listenRows"] == [x for x in row["socketRows"] if x["state"] == "0A"],
                "Raw socket listener hidden by summary")
        require(row["listenRows"] == [] and row["connect4"] == "REFUSED" and
                row["connect6"] in ("REFUSED", "UNSUPPORTED"), "Native listener remains")
        require(row["reuse4"] == "BOUND_AND_LISTENED" and
                row["reuse6"] in ("BOUND_AND_LISTENED", "UNSUPPORTED"), "Native port cannot be reused")
        require(row["plain4"] in ("BOUND", "EADDRINUSE") and row["plain6"] in ("BOUND", "EADDRINUSE", "UNSUPPORTED"),
                "Unexpected plain-bind failure")
        if "EADDRINUSE" in (row["plain4"], row["plain6"]):
            require(row["socketRows"] and all(x["state"] == "06" for x in row["socketRows"]),
                    "Plain-bind ambiguity is not observed TIME_WAIT-only")
        require((row["connect6"] == "UNSUPPORTED") == (row["plain6"] == "UNSUPPORTED") ==
                (row["reuse6"] == "UNSUPPORTED"), "Inconsistent IPv6 support")


def verify_tap(text, expected=PURE_TITLES):
    rows = re.findall(r"^ok (\d+) - (.+)$", text, re.M)
    require([title for _, title in rows] == list(expected) and
            [int(n) for n, _ in rows] == list(range(1, len(expected) + 1)), "Pure control identities changed")
    require(not re.search(r"^not ok\b|^ok[^\n]*# (?:SKIP|TODO)\b", text, re.M | re.I), "Pure control failed/skipped")
    for key, value in (("tests", len(expected)), ("pass", len(expected)), ("fail", 0), ("cancelled", 0), ("skipped", 0), ("todo", 0)):
        require(re.findall(r"^# " + key + r" (\d+)$", text, re.M) == [str(value)], "Pure TAP totals changed")


def verify_python_controls(text, source):
    tree = ast.parse(source)
    expected = sorted(f"{node.name}.{method.name}" for node in tree.body if isinstance(node, ast.ClassDef)
                      for method in node.body if isinstance(method, ast.FunctionDef) and method.name.startswith("test_"))
    found = re.findall(r"^test_\w+ \(test_quality_school_native_ci\.(\w+\.test_\w+)\) \.\.\. ok$", text, re.M)
    require(expected and found == expected and re.findall(r"^Ran (\d+) tests? in ", text, re.M) == [str(len(expected))] and
            re.search(r"^OK$", text, re.M), "Independent verifier controls missing/failed/skipped")


def report_rows(report):
    rows = []
    def visit(suite, parents, file_suite=False):
        titles = parents if file_suite else parents + [suite["title"]]
        for case in suite.get("specs", []):
            for execution in case.get("tests", []):
                rows.append((case, execution, " › ".join(titles + [case["title"]])))
        for child in suite.get("suites", []):
            visit(child, titles)
    for suite in report["suites"]:
        visit(suite, [], True)
    return rows


def original_eligibility(report, ledger, exit_code):
    lane = next(row for row in ledger["lanes"] if row["name"] == "tadazz-show")
    expected = {(p, c["file"], c["title"]) for p in PROJECTS for c in lane["cases"]}
    rows = report_rows(report)
    require(len(rows) == 6 and {(e["projectName"], Path(c["file"]).name, t) for c, e, t in rows} == expected,
            "Original six identity set changed")
    require(report["errors"] == [] and exit_code in (0, 1), "Original startup/interruption prevents continuation")
    require(report["config"]["workers"] == 1 and report["config"]["fullyParallel"] is False and
            {p["name"] for p in report["config"]["projects"]} == set(PROJECTS) and
            all(p["retries"] == 0 and p["repeatEach"] == 1 and p["timeout"] == 120000 for p in report["config"]["projects"]),
            "Original execution policy changed")
    statuses = []
    for _, execution, title in rows:
        require(execution["expectedStatus"] == "passed" and len(execution["results"]) == 1,
                "Original retry/skip/unattempted case")
        require(execution.get("annotations", []) == [], "Original annotation changed")
        require(execution["timeout"] == (180000 if title == lane["cases"][0]["title"] else 120000), "Original case timeout changed")
        result = execution["results"][0]
        require(result["retry"] == 0 and result["status"] in ("passed", "failed", "timedOut"), "Original case incomplete")
        require(execution["status"] == ("expected" if result["status"] == "passed" else "unexpected"),
                "Original raw result/summary differ")
        statuses.append(result["status"])
    require((exit_code == 0) == all(x == "passed" for x in statuses), "Original command/report outcome mismatch")
    require(report["stats"] == {**report["stats"], "expected": statuses.count("passed"),
            "unexpected": len(statuses) - statuses.count("passed"), "flaky": 0, "skipped": 0},
            "Original report totals differ from attempts")
    return {"originalPassed": exit_code == 0, "continuationEligible": True, "statuses": statuses}


def paint(value):
    value = obj(value)
    require(value.get("presented") is True and value.get("reason") == "composed-to-document" and
            number(value.get("opacity")) > 0.01 and number(value.get("width")) > 0 and
            number(value.get("height")) > 0, "Effective paint evidence missing")


def counts(index):
    votes = QUESTIONS[index][3]
    return [votes.count(i) for i in range(4)]


def percentages(index):
    return [math.floor(n * 100 / 3 + 0.5) for n in counts(index)]


def clock(frame):
    require(len(frame["clocks"]) == 1, "Missing/duplicate native clock")
    value = frame["clocks"][0]
    number(value["currentTime"])
    return value


def question_frame(frame, index):
    question = QUESTIONS[index][0]
    require(frame["theme"] == "school-files" and frame["version"] == "1.1.0" and
            frame["nativeQuestionKey"] == f"{question}#{index + 1}" and frame["question"] == question and
            frame["schoolLayout"] == "school-files-original-archive" and frame["documentVisibility"] == "visible",
            "Wrong authored School surface")
    paint(frame["stagePaint"])
    paint(frame["headingPaint"])


def no_verdict(frame):
    for card in frame["cards"]:
        require(not set(card["classes"]) & {"is-correct", "is-incorrect", "is-favourite"} and
                card["badge"]["hidden"] != "false" and card["badge"]["paint"]["presented"] is False, "Early verdict")


def result_frame(frame, index, complete=False, early=False):
    question_frame(frame, index)
    require(frame["mode"] == "results" and len(frame["cards"]) == 4, "Result surface missing")
    targets = percentages(index)
    solution = QUESTIONS[index][2]
    for i, card in enumerate(frame["cards"]):
        require(card["index"] == str(i) and card["text"] == QUESTIONS[index][1][i] and
                card["target"] == str(targets[i]), "Answer/target mismatch")
        for name in ("card", "layer", "label"):
            paint(card["paint"][name])
        bounds = card["paint"]["card"]
        require(card["paint"]["layer"]["width"] >= bounds["width"] * 0.93 and
                card["paint"]["layer"]["height"] >= bounds["height"] * 0.93, "Thin/zero result wrapper")
        classes = card["classes"]
        badge = card["badge"]
        if early:
            no_verdict({"cards": [card]})
        if complete:
            require(card["percentage"] == f"{targets[i]}%" and abs(number(card["scaleX"]) - targets[i] / 100) <= 0.015,
                    "Final percentage/fill mismatch")
            if targets[i]:
                paint(card["paint"]["fill"])
                require(card["paint"]["fill"]["height"] >= bounds["height"] * 0.93 and
                        abs(card["paint"]["fill"]["width"] / bounds["width"] - targets[i] / 100) <= 0.03,
                        "Full-card fill geometry mismatch")
            selected = i == solution if solution is not None else counts(index)[i] == max(counts(index))
            require(("is-favourite" in classes) == selected and
                    ("is-correct" in classes) == (selected and solution is not None) and
                    ("is-incorrect" in classes) == (not selected and solution is not None) and
                    badge["hidden"] == str(not selected).lower() and badge["paint"]["presented"] == selected,
                    "Quiz/survey verdict mismatch")
            if selected:
                paint(badge["paint"])
                require(badge["text"] == ("Correct answer" if solution is not None else "Audience favourite"), "Verdict label changed")
    if complete:
        require(clock(frame)["currentTime"] >= (5000 if solution is not None else 3000), "Reveal incomplete")


def score_window(window):
    start, click, observed = [number(window[k]) for k in ("votingStartsAt", "clickStartedAt", "acceptedObservedAt")]
    require(start <= click <= observed and click < start + 25_000, "Invalid vote window")
    return (math.floor(max(0, 1000 - (observed - start) * 1000 / 25_000) + 0.5),
            math.floor(max(0, 1000 - (click - start) * 1000 / 25_000) + 0.5))


def verify_pause(value):
    value = obj(value)
    first, moving = value["firstVisiblePartial"], value["beforePointer"]
    for frame in (first, moving, value["hostPaused"], value["reloaded"], value["held"]):
        result_frame(frame, 0, early=True)
    a, b = clock(first), clock(moving)
    require(a["playState"] == b["playState"] == "running" and 0 < a["currentTime"] < b["currentTime"] < 3000,
            "No changing partial native clock before pointer")
    def label(frame):
        text = frame["cards"][0]["percentage"]
        require(re.fullmatch(r"\d+%", text), "Partial percentage missing")
        return int(text[:-1])
    require(0 < label(first) < label(moving) < max(percentages(0)), "No visible changing percentage before pointer")
    require(first["observedAt"] < moving["observedAt"] <= value["pointerStartedAt"], "Pointer preceded partial paint")
    elapsed = number(value["serverElapsed"])
    require(400 <= elapsed < 3000 and value["holdMs"] == 400, "Pause window changed")
    paused, reloaded, held = value["hostPaused"], value["reloaded"], value["held"]
    for frame in (paused, reloaded, held):
        require(frame["schoolPaused"] == "true" and clock(frame)["playState"] == "paused" and
                abs(clock(frame)["currentTime"] - elapsed) <= 150, "Pause alignment mismatch")
    require(clock(reloaded) == clock(held) and
            [x["percentage"] for x in paused["cards"]] == [x["percentage"] for x in reloaded["cards"]] ==
            [x["percentage"] for x in held["cards"]] and held["observedAt"] - reloaded["observedAt"] >= 400,
            "Reload freeze changed")
    require(value["realReload"] is True and value["realResume"] is True and value["visiblyChangingBeforePointer"] is True,
            "Pause actions incomplete")


def verify_observations(value, project, imported):
    require(value["engines"] == project and value["theme"] == {"id": "school-files", "version": "1.1.0"} and
            value["newCaseBounds"] == {"caseMs": 180_000, "expectMs": 20_000} and
            value["bodyAssertionsCompleted"] is True and value["errors"] == [] and value["observedQuestions"] == 8,
            "School body incomplete")
    require(value["authoredShowSha256"] == imported["authoredShowSha256"] and value["noResultOrClockInjection"] is True,
            "School source mismatch")
    require([x["kind"] for x in value["expectedTimeline"]] == list(TIMELINE), "Timeline changed")
    rows = value["observations"]
    require(len(rows) == 8 and [x["key"] for x in rows] == list(KEYS), "Original question inventory changed")
    totals = [0, 0, 0]
    for index, row in enumerate(rows):
        require(same_json(row["index"], index) and same_json(row["counts"], counts(index)), "Audience counts changed")
        question_frame(row["questionOnly"], index)
        require(row["questionOnly"]["scene"] == "question" and row["questionOnly"]["cards"] == [] and
                row["questionOnly"]["timer"]["frames"] == 0, "Question-only scene changed")
        voting = row["voting"]
        question_frame(voting, index)
        require([x["text"] for x in voting["cards"]] == list(QUESTIONS[index][1]), "Voting choices changed")
        timer = voting["timer"]
        require(timer["frames"] == timer["digits"] == 1 and timer["contained"] is True and timer["format"] == "mm:ss" and
                re.fullmatch(r"00:(?:0\d|1\d|2[0-5])", timer["text"]), "Original countdown changed")
        paint(timer["framePaint"])
        paint(timer["digitsPaint"])
        require(len(row["windows"]) == len(row["deltas"]) == 3, "Missing genuine votes")
        for player, (window, award) in enumerate(zip(row["windows"], row["deltas"])):
            require(type(award) is int, "Noninteger award")
            low, high = score_window(window)
            correct = QUESTIONS[index][2] is not None and QUESTIONS[index][3][player] == QUESTIONS[index][2]
            require((0 < award <= 1000 and low <= award <= high) if correct else award == 0, "Award outside independent vote window")
            totals[player] += award
        require(same_json(row["totals"], totals), "Cumulative score changed")
        if index == 0:
            verify_pause(row["pauseReceipt"])
        result_frame(row["displayFrame"], index, complete=True)
        frames = row["revealFrames"]
        require(2 < len(frames) <= 401 and all(f["mode"] == "results" and
                f["nativeQuestionKey"] == f"{QUESTIONS[index][0]}#{index + 1}" for f in frames), "Reveal history missing or changed")
        early = [f for f in frames if 0 < clock(f)["currentTime"] < 3000]
        require(early, "No original early reveal frames")
        for frame in early:
            no_verdict(frame)
        if QUESTIONS[index][2] is not None:
            emphasis = [f for f in frames if 3000 <= clock(f)["currentTime"] < 5000]
            require(emphasis, "Original two-second verdict interval not observed")
            require(all([c["percentage"] for c in frame["cards"]] == [f"{x}%" for x in percentages(index)]
                        for frame in emphasis), "Percentages changed during verdict interval")
        else:
            require(all(not set(card["classes"]) & {"is-correct", "is-incorrect"}
                        for frame in frames for card in frame["cards"]), "Survey correctness cue appeared")
        result_frame(frames[-1], index, complete=True)
    return totals


def json_digest(value):
    """The retained seed contains JSON values; object insertion order is retained."""
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, separators=(",", ":"),
                                    allow_nan=False).encode()).hexdigest()


def verify_library_listing(imported, command=None):
    """Check the retained canonical row; whole-list uniqueness is a setup assertion."""
    row = obj(imported["libraryListing"])
    window = obj(imported["libraryObservation"])
    start, finish = window["importStartedAt"], window["listedAt"]
    require(type(start) is int and type(finish) is int and 0 < start <= finish <= 9007199254740991,
            "Library import observation window invalid")
    require(type(imported["importedQuizId"]) is str and re.fullmatch(r"[A-Za-z0-9_-]+", imported["importedQuizId"]),
            "Library imported identity invalid")
    updated = row.get("updatedAt")
    require(type(updated) is str and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z", updated),
            "Library update is not canonical UTC milliseconds")
    parsed = datetime.datetime.fromisoformat(updated.replace("Z", "+00:00"))
    difference = parsed - datetime.datetime(1970, 1, 1, tzinfo=datetime.timezone.utc)
    millis = difference.days * 86400000 + difference.seconds * 1000 + difference.microseconds // 1000
    require(start <= millis <= finish, "Library update is outside actual import-to-list window")
    require(same_json(row, {"id": imported["importedQuizId"], "subject": "School Files", "questionCount": 8,
                           "posterUrl": "/tadazz-show/school-files/poster.png", "updatedAt": updated}),
            "Library canonical five-field metadata changed")
    if command is not None:
        require(timestamp(command["startedAt"]) * 1000 <= start <= finish <= timestamp(command["finishedAt"]) * 1000,
                "Library observation lies outside its actual command")


def verify_seed(seed, imported):
    show, quiz, extras = seed["authoredShow"], seed["quiz"], seed["extras"]
    require(seed["quizId"] == imported["importedQuizId"] == extras["quizId"] and
            seed["importedBaseDigest"] == imported["baseDigest"] == extras["baseDigest"], "Import identity changed")
    require(json_digest(show) == seed["authoredShowSha256"] == imported["authoredShowSha256"] and
            json_digest(quiz) == imported["storedQuizSha256"] and
            json_digest(extras) == imported["storedExtrasSha256"], "Raw retained import content changed")
    require(show["format"] == "tada-show" and same_json(show["version"], 1) and show["title"] == "School Files" and
            show["baseGameMode"] == "quiz" and show["settings"] == [] and
            show["defaults"]["showTheme"] == {"id": "school-files", "version": "1.1.0", "overrides": {}},
            "Authored School identity changed")
    cards = show["cards"]
    require(len(cards) == 12 and [x["kind"] for x in cards] ==
            ["opening", "quiz", "quiz", "quiz", "quiz", "transition", "quiz", "quiz", "quiz", "survey", "leaderboard", "closing"],
            "Authored twelve-card journey changed")
    expected_scenes = {
        0: {"key": "welcome", "kind": "opening", "title": "Class Files", "subtitle": "Choose your answer. Share the moment.", "durationMs": 4000, "advance": "auto"},
        5: {"key": "halfway", "kind": "transition", "title": "Keep the momentum", "description": "There is still time for a surprise.", "durationMs": 2500, "advance": "auto"},
        10: {"key": "final-scores", "kind": "leaderboard", "title": "Your moment to shine", "durationMs": 6000, "advance": "manual"},
        11: {"key": "thank-you", "kind": "closing", "title": "Thanks for playing together!", "durationMs": 5000, "advance": "manual"},
    }
    require(all(same_json(cards[index], value) for index, value in expected_scenes.items()), "Authored non-question scene changed")
    authored = [x for x in cards if x["kind"] in ("quiz", "survey")]
    require(quiz["subject"] == "School Files" and quiz["gameMode"] == "quiz" and len(quiz["questions"]) == 8,
            "Retained native question inventory changed")
    for index, (question, answers, solution, _) in enumerate(QUESTIONS):
        mode = "survey" if solution is None else "quiz"
        require(same_json(authored[index], {"key": KEYS[index], "kind": mode, "questionType": "single", "question": question,
                "timeSeconds": 25, "cooldownSeconds": 2, "maxPoints": 0 if solution is None else 1000,
                "penalty": 0, "correctAnswers": [] if solution is None else [solution + 1],
                "answers": [{"text": answer, "display": "text"} for answer in answers]}), "Original authored question changed")
        row = quiz["questions"][index]
        for key, expected in {"type": "single", "playMode": mode, "question": question, "answers": list(answers),
                              "solutions": None if solution is None else [solution], "time": 25, "cooldown": 2,
                              "maxPoints": 0 if solution is None else 1000, "penalty": 0}.items():
            require(same_json(row.get(key), expected), "Retained native question field changed: " + key)
        if solution is None:
            require("solutions" not in row, "Canonical serialized native survey must omit solutions")
    require(extras["revision"] == 1 and extras["defaults"]["showTheme"] == show["defaults"]["showTheme"] and
            extras["defaults"]["leaderboardPolicy"] == "cardOnly", "Retained native theme/revision changed")
    require(len(extras["questionIds"]) == len(set(extras["questionIds"])) == 8 and
            len(extras["timeline"]) == 12 and [x["kind"] for x in extras["timeline"]] == list(TIMELINE) and
            [x["questionId"] for x in extras["timeline"] if x["kind"] == "question"] == extras["questionIds"],
            "Retained native timeline mapping changed")
    return seed


def verify_wires(value, seed):
    """Reconcile original passive Socket.IO records, not body-completed booleans."""
    require(value["expectedTimeline"] == seed["extras"]["timeline"], "Wire timeline belongs to another imported show")
    timeline = [x["id"] for x in seed["extras"]["timeline"]]
    identifiers = seed["extras"]["questionIds"]
    rows = value["observations"]
    require([row["questionId"] for row in rows] == identifiers and len(value["playerWires"]) == 3,
            "Native question/participant identities changed")
    final_totals = rows[-1]["totals"]
    ranking = [{"username": name, "points": points} for name, points in
               sorted(zip(PLAYERS, final_totals), key=lambda pair: -pair[1])]
    wires = [value["hostWire"], value["spectatorWire"], *value["playerWires"]]
    for wire in wires:
        require(type(wire) is list and 0 < len(wire) <= 20000, "Missing or excessive passive wire evidence")
        for event in wire:
            require(type(event.get("name")) is str and type(event.get("data")) is dict, "Malformed passive event")
            number(event["observedAt"])
        states = [event for event in wire if event["name"] == "extensions:state"]
        require(states and states[-1]["data"].get("phase") == "finished", "Native participant did not finish")
        steps = []
        for event in states:
            extras = event["data"].get("extras", {})
            require(type(extras) is dict, "Passive state extras must be an object")
            step = extras.get("activeTimelineStep", {})
            if step is None:
                continue
            require(type(step) is dict, "Passive timeline step must be an object")
            steps.append(step.get("id"))
        steps = [item for item in steps if isinstance(item, str)]
        require([item for index, item in enumerate(steps) if index == 0 or item != steps[index - 1]] == timeline,
                "Original twelve-step journey not observed by each participant")
        finish = [event for event in wire if event["name"] == "FINISHED"]
        require(finish and finish[-1]["data"].get("top") == ranking, "Native finale ranking differs")
    host = value["hostWire"]
    for index, observation in enumerate(rows):
        result = [event for event in host if event["name"] == "SHOW_RESPONSES" and
                  event["data"].get("questionId") == identifiers[index]]
        expected_counts = {str(answer): count for answer, count in enumerate(counts(index)) if count}
        solution = QUESTIONS[index][2]
        require(result and same_json(result[-1]["data"].get("responses"), expected_counts) and
                same_json(result[-1]["data"].get("solutions"), None if solution is None else [solution]),
                "Actual native audience result changed")
        if solution is None:
            require("solutions" not in result[-1]["data"], "Survey wire acquired a correctness field")
        rank = sorted(zip(PLAYERS, observation["totals"]), key=lambda pair: -pair[1])
        for player, wire in enumerate(value["playerWires"]):
            window = observation["windows"][player]
            selected = [(position, event) for position, event in enumerate(wire) if event["name"] == "SELECT_ANSWER" and
                        event["data"].get("question") == QUESTIONS[index][0] and
                        event["data"].get("votingStartsAt") == window["votingStartsAt"] and
                        event["observedAt"] <= window["clickStartedAt"]]
            require(selected, "Vote window lacks original native SELECT_ANSWER")
            start, voting = selected[-1]
            require(voting["data"].get("time") == 25 and voting["data"].get("playMode") == ("survey" if solution is None else "quiz") and
                    number(voting["data"].get("votingEndsAt")) - window["votingStartsAt"] == 25000, "Native voting clock changed")
            end = next((position for position in range(start + 1, len(wire)) if wire[position]["name"] == "SELECT_ANSWER" and
                        wire[position]["data"].get("question") != QUESTIONS[index][0]), len(wire))
            segment = wire[start:end]
            require(any(event["name"] == "WAIT" and event["data"].get("text") == "game:waitingForAnswers" and
                        event["observedAt"] == window["acceptedObservedAt"] for event in segment), "Vote window lacks actual WAIT receipt")
            scored = [event["data"] for event in segment if event["name"] == "SHOW_RESULT"]
            if solution is None:
                require(not scored and any(event["name"] == "WAIT" and event["data"].get("text") == "game:answerNoted"
                        for event in segment), "Survey acquired personal correctness or missed acknowledgement")
            else:
                correct = QUESTIONS[index][3][player] == solution
                position = next(i for i, pair in enumerate(rank) if pair[0] == PLAYERS[player])
                require(scored and all(same_json(scored[-1].get(key), expected) for key, expected in {
                    "correct": correct, "message": "game:correct" if correct else "game:wrong",
                    "points": observation["deltas"][player], "myPoints": observation["totals"][player],
                    "rank": position + 1, "aheadOfMe": rank[position - 1][0] if position else None}.items()),
                    "Native personal result differs from independently bounded award/rank")
    pause = rows[0]["pauseReceipt"]
    for wire, frame in ((value["hostWire"], pause["hostPaused"]), (value["spectatorWire"], pause["reloaded"])):
        require(any(event["name"] == "extensions:state" and event["data"].get("phase") == "responses" and
                event["data"].get("questionId") == identifiers[0] and event["data"].get("pause", {}).get("paused") is True and
                event["data"].get("extras", {}).get("resultPlayback", {}).get("elapsedMs") == pause["serverElapsed"] and
                pause["pointerStartedAt"] <= event["observedAt"] <= frame["observedAt"] for event in wire),
                "Paused paint lacks actual host/spectator state acknowledgement")
    require(any(event["name"] == "extensions:state" and event["data"].get("questionId") == identifiers[0] and
            event["data"].get("pause", {}).get("paused") is False and event["observedAt"] >= pause["held"]["observedAt"]
            for event in value["hostWire"]), "Real native resume state missing")
    for index, wire in enumerate(value["playerWires"]):
        finish = [event for event in wire if event["name"] == "FINISHED"][-1]
        require(finish["data"].get("rank") == next(i + 1 for i, row in enumerate(ranking) if row["username"] == PLAYERS[index]),
                "Native personal final rank changed")


def verify_ledger(ledger, observations):
    require(ledger["subject"] == "School Files" and ledger["gameMode"] == "quiz" and len(ledger["questions"]) == 8,
            "Final ledger inventory changed")
    totals = [0, 0, 0]
    for index, (question, observation) in enumerate(zip(ledger["questions"], observations)):
        expected, answers, solution, votes = QUESTIONS[index]
        require(question["question"] == expected and question["type"] == "single" and question["time"] == 25 and
                question["cooldown"] == 2 and question["answers"] == list(answers) and not question.get("skipped", False) and "skipReason" not in question,
                "Persisted original question changed")
        require(question["playMode"] == ("survey" if solution is None else "quiz") and
                question["maxPoints"] == (0 if solution is None else 1000) and question["penalty"] == 0,
                "Persisted quiz/survey policy changed")
        require(same_json(question.get("solutions"), None if solution is None else [solution]), "Correct answer changed")
        if solution is None:
            require("solutions" not in question, "Survey ledger solutions must remain absent")
        players = question["playerAnswers"]
        require(question["playerAnswersCount"] == 3 and len(players) == 3 and
                {x["playerName"] for x in players} == set(PLAYERS), "Missing/duplicate persisted votes")
        for player, name in enumerate(PLAYERS):
            answer = next(x for x in players if x["playerName"] == name)
            require(same_json(answer["answerIds"], [votes[player]]), "Persisted vote IDs changed")
            award = observation["deltas"][player]
            if solution is None:
                require("correct" not in answer and "points" not in answer, "Survey has correctness or points")
            else:
                require(answer["correct"] is (votes[player] == solution) and same_json(answer["points"], award),
                        "Persisted award differs from live award")
            totals[player] += award
    expected = sorted(zip(PLAYERS, totals), key=lambda row: -row[1])
    require(same_json(ledger["players"], [{"username": name, "points": points, "rank": index + 1}
            for index, (name, points) in enumerate(expected)]), "Final scores/ranking changed")


def attachment_bytes(attachment, evidence, limit):
    require(("path" in attachment) != ("body" in attachment), "Ambiguous attachment storage")
    if "path" in attachment:
        path = regular_file(Path(attachment["path"]), evidence)
        require(0 < path.stat().st_size <= limit, "Attachment size bound")
        return path.read_bytes()
    text = attachment["body"]
    require(type(text) is str and len(text) <= 4 * ((limit + 2) // 3), "Inline attachment size bound")
    data = base64.b64decode(text, validate=True)
    require(0 < len(data) <= limit, "Inline attachment empty or oversized")
    return data


def verify_school_png(data, dimensions):
    """PNG structure/CRC only; exact original School page viewport per attachment."""
    require(0 < len(data) <= 8 * 1024 * 1024 and data[:8] == b"\x89PNG\r\n\x1a\n", "School screenshot is absent or not PNG")
    offset, chunks, image_data = 8, 0, False
    while offset < len(data):
        require(offset + 12 <= len(data), "Truncated PNG chunk")
        length = struct.unpack(">I", data[offset:offset + 4])[0]
        kind = data[offset + 4:offset + 8]
        end = offset + 8 + length
        require(length <= 8 * 1024 * 1024 and end + 4 <= len(data), "PNG chunk outside bounds")
        body = data[offset + 8:end]
        require(zlib.crc32(kind + body) & 0xFFFFFFFF == struct.unpack(">I", data[end:end + 4])[0], "PNG CRC mismatch")
        if chunks == 0:
            require(kind == b"IHDR" and length == 13 and struct.unpack(">II", body[:8]) == dimensions,
                    "Original School screenshot viewport changed")
        if kind == b"IDAT":
            require(length > 0, "Empty screenshot image payload")
            image_data = True
        chunks += 1
        require(chunks <= 10000, "PNG chunk count bound")
        offset = end + 4
        if kind == b"IEND":
            require(length == 0 and image_data and offset == len(data), "PNG is incomplete or has trailing bytes")
            return
    raise ValueError("PNG end marker absent")


def verify_trace(path):
    total = events = 0
    with zipfile.ZipFile(path) as archive:
        members = archive.infolist()
        require(0 < len(members) <= 8192 and len({x.filename for x in members}) == len(members), "Trace member count/duplicates")
        require(sum(x.file_size for x in members) <= MAX_TRACE, "Trace expanded size cap")
        for member in members:
            name = Path(member.filename)
            require(not name.is_absolute() and ".." not in name.parts and not stat.S_ISLNK(member.external_attr >> 16),
                    "Unsafe trace member")
            if member.is_dir():
                continue
            with archive.open(member) as stream:
                for block in iter(lambda: stream.read(64 * 1024), b""):
                    total += len(block)
                    require(total <= MAX_TRACE, "Trace actual expansion cap")
                    if member.filename.endswith(".trace"):
                        events += len(block)
        require(events > 0, "Nonempty original trace stream missing")
    return total


def verify_school_report(report, evidence, imported, seed, command=None):
    require(report["errors"] == [] and report["stats"]["expected"] == 2 and
            all(report["stats"][k] == 0 for k in ("unexpected", "flaky", "skipped")), "School pair did not pass exactly")
    config = report["config"]
    if command is not None:
        start, finish = timestamp(command["startedAt"]), timestamp(command["finishedAt"])
        report_start = timestamp(report["stats"]["startTime"])
        require(start <= report_start <= finish and report_start + number(report["stats"]["duration"]) / 1000 <= finish + 1,
                "School report is outside its actual command interval")
    require(config["workers"] == 1 and config["fullyParallel"] is False and config.get("shard") is None,
            "School concurrency changed")
    projects = config["projects"]
    require([p["name"] for p in projects] == list(PROJECTS) and all(
        p["retries"] == 0 and p["repeatEach"] == 1 and p["timeout"] == 180_000 for p in projects), "School project bounds changed")
    rows = report_rows(report)
    require(len(rows) == 2 and {(e["projectName"], Path(c["file"]).name, title) for c, e, title in rows} ==
            {(p, "school-native.spec.ts", TITLE) for p in PROJECTS}, "School identities changed")
    paths, trace_hashes, game_ids = set(), set(), set()
    total_inspected = 0
    for case, execution, _ in rows:
        require(case["ok"] is True and execution["expectedStatus"] == "passed" and execution["status"] == "expected" and
                execution["timeout"] == 180_000 and execution.get("annotations", []) == [] and len(execution["results"]) == 1,
                "School retry/annotation/deadline changed")
        result = execution["results"][0]
        if command is not None:
            result_start = timestamp(result["startTime"])
            require(start <= result_start <= finish and number(result["duration"]) > 0 and
                    result_start + result["duration"] / 1000 <= finish + 1, "Case result is outside the actual browser interval")
        require(result["status"] == "passed" and result["retry"] == 0 and result["errors"] == [] and not result.get("error"),
                "School original attempt failed")
        attachments = result["attachments"]
        by_name = {}
        for item in attachments:
            require(item["name"] not in by_name, "Duplicate attachment name")
            by_name[item["name"]] = item
        expected = {f"school-{i + 1}-{key}" for i, key in enumerate(KEYS)} | {
            "school-final-scores", "school-real-winner", "school-final-ledger", "school-native-observations", "trace"}
        require(expected <= by_name.keys(), "Mandatory School original attachment missing")
        for name in expected - {"trace"}:
            item = by_name[name]
            is_json = name in ("school-final-ledger", "school-native-observations")
            require(item["contentType"] == ("application/json" if is_json else "image/png"), "Attachment content type changed")
            data = attachment_bytes(item, evidence, MAX_JSON)
            total_inspected += len(data)
            if "path" in item:
                require(item["path"] not in paths, "Reused attachment path between cases")
                paths.add(item["path"])
            if not is_json:
                manager_dimensions = (1920, 1080) if execution["projectName"] == "chromium" else (1194, 834)
                dimensions = manager_dimensions if name in ("school-final-scores", "school-real-winner") else (1280, 720)
                verify_school_png(data, dimensions)
        observation = json.loads(attachment_bytes(by_name["school-native-observations"], evidence, MAX_JSON))
        verify_observations(observation, execution["projectName"], imported)
        verify_wires(observation, seed)
        require(type(observation["gameId"]) is str and re.fullmatch(r"[A-Za-z0-9_-]+", observation["gameId"]) and
                observation["gameId"] not in game_ids, "Missing or reused game across engines")
        game_ids.add(observation["gameId"])
        ledger = json.loads(attachment_bytes(by_name["school-final-ledger"], evidence, MAX_JSON))
        require(ledger["quizId"] == imported["importedQuizId"], "Ledger belongs to another imported game")
        verify_ledger(ledger, observation["observations"])
        trace = by_name["trace"]
        require(trace["contentType"] == "application/zip" and "body" not in trace, "Trace representation changed")
        path = regular_file(Path(trace["path"]), evidence)
        digest = sha256(path)
        require(str(path) not in paths and digest not in trace_hashes, "Trace reused across engines")
        paths.add(str(path)); trace_hashes.add(digest)
        total_inspected += verify_trace(path)
        require(total_inspected <= MAX_INSPECTION, "Aggregate evidence inspection cap")
    return {"schoolCases": 2, "pureControls": len(PURE_TITLES), "scoreScope": "bounded click-to-WAIT reconciliation"}


def verify_config_archive(row, evidence, selected=()):
    path = regular_file(Path(row["archive"]["path"]), evidence)
    require(file_record(path, evidence) == row["archive"]["record"], "Retained config archive changed")
    expected = {item["path"]: item for item in row["inventory"]}
    require(len(expected) == len(row["inventory"]) <= 10000, "Config inventory duplicate/bound")
    observed, total, retained = {}, 0, {}
    with tarfile.open(path, "r|gz") as archive:
        for member in archive:
            name = Path(member.name)
            require(member.isfile() and not name.is_absolute() and ".." not in name.parts and member.name not in observed,
                    "Unsafe config archive member")
            require(member.name in expected and member.size == expected[member.name]["bytes"], "Config member inventory differs")
            total += member.size
            require(total <= 256 * 1024 * 1024, "Config archive expanded bound")
            digest = hashlib.sha256()
            stream = archive.extractfile(member)
            require(stream is not None, "Regular config member is unreadable")
            content = bytearray()
            actual_size = 0
            for block in iter(lambda: stream.read(64 * 1024), b""):
                digest.update(block)
                actual_size += len(block)
                require(actual_size <= member.size, "Config member exceeded declared size")
                if member.name in selected:
                    content.extend(block)
                    require(len(content) <= MAX_JSON, "Selected config JSON byte bound")
            require(actual_size == member.size, "Config member was truncated")
            require(digest.hexdigest() == expected[member.name]["sha256"], "Config member hash differs")
            observed[member.name] = True
            if member.name in selected:
                retained[member.name] = bytes(content)
    require(set(observed) == set(expected), "Retained config archive incomplete")
    require(set(retained) == set(selected), "Required raw config record missing")
    return retained


def live_unit_absent(unit):
    require(UNIT.fullmatch(unit), "Invalid final unit identity")
    result = subprocess.run(["systemctl", "show", unit, "--property=LoadState", "--no-pager"],
                            capture_output=True, text=True, timeout=5)
    require(properties(result.stdout).get("LoadState") == "not-found", "Owned unit still loaded in actual host")
    cgroup = "/system.slice/" + unit
    require(not (Path("/sys/fs/cgroup") / cgroup.lstrip("/")).exists(), "Owned cgroup still exists in actual host")
    processes = [p for p in Path("/proc").iterdir() if p.name.isdigit()]
    require(len(processes) <= 8192, "Independent final census bound")
    for process in processes:
        try:
            membership = (process / "cgroup").read_text()
        except (FileNotFoundError, ProcessLookupError):
            continue
        require(not any(line == "0::" + cgroup or line.startswith("0::" + cgroup + "/") for line in membership.splitlines()),
                "Owned process/zombie remains in actual host")


def live_known_absent(directory, output):
    samples = read_lines(directory / "unit.observations.jsonl", output)
    identities = {(row["pid"], row["startTicks"]) for sample in samples for row in sample["known"]}
    command = load_json(directory / "command.json", output)
    envelope = proc_stat(command["envelopeStat"])
    identities.update(((command["pid"], command["startTicks"]), (envelope["pid"], envelope["startTicks"])))
    for pid, start in identities:
        try:
            raw = Path(f"/proc/{pid}/stat").read_text()
        except (FileNotFoundError, ProcessLookupError):
            continue
        require(proc_stat(raw)["startTicks"] != start, "Known command process or zombie remains after unload")


def live_ports_closed(ports=(3010, 3011)):
    """Independent terminal read; synthetic qualification uses ephemeral ports."""
    for name in ("tcp", "tcp6"):
        raw = Path("/proc/net") / name
        with raw.open() as stream:
            data = stream.read(4 * 1024 * 1024 + 1)
        require(len(data) <= 4 * 1024 * 1024, "Independent socket table bound")
        for line in data.splitlines()[1:]:
            fields = line.split()
            require(not (int(fields[1].rsplit(":", 1)[1], 16) in ports and fields[3] == "0A"),
                    "Independent terminal read found a native listener")
    for port in ports:
        for family, address in ((socket.AF_INET, "127.0.0.1"), (socket.AF_INET6, "::1")):
            try:
                with socket.socket(family, socket.SOCK_STREAM) as connection:
                    connection.settimeout(0.2)
                    require(connection.connect_ex((address, port)) == 111, "Independent connection found a listener or ambiguity")
            except OSError as error:
                require(family == socket.AF_INET6 and error.errno in (97, 99), "Independent socket inspection failed")


def verify_all(repository, candidate, output, dist):
    require(repository.resolve() == repository and output == repository / OUTPUT and dist == repository / "packages/web/dist",
            "Noncanonical CI paths")
    prepared = load_json(output / "prepared.json", output)
    require(prepared["candidate"] == candidate and prepared["sources"] == committed_sources(repository, candidate),
            "Candidate bytes changed")
    qualified_school_sources(prepared["sources"])
    verify_toolchain(repository, prepared["toolchain"])
    build = load_json(output / "build.json", output)
    verify_build(build, prepared, repository, candidate, dist)
    python = prepared["toolchain"]["python"]["path"]
    expected_original = original_argv(load_json(repository / ROUTING, repository))
    require(prepared["originalArgv"] == expected_original and prepared["verifierArgv"] ==
            [python, "-m", "unittest", "discover", "-s", "scripts/qa", "-p", "test_quality_school_native_ci.py", "-v"],
            "Required original/control command changed")
    verify_ports(load_json(output / "initial-ports.json", output))
    verify_command(output / "ownership-positive", output, [python, "-c", OWNERSHIP_POSITIVE], repository, 10)
    verify_command(output / "ownership-negative", output, [python, "-c", OWNERSHIP_NEGATIVE], repository, 10,
                   residual_expected=True)
    original_command = verify_command(output / "original", output, expected_original, repository, 5400, (0, 1))
    original_path = repository / ORIGINAL_REPORT
    require(file_record(original_path, repository) == load_json(output / "original-report.json", output), "Original report changed")
    original = original_eligibility(load_json(original_path, repository), load_json(repository / ROUTING, repository), original_command["exit"])
    verify_config_archive(load_json(output / "original-discovery-config.json", output), output)
    verify_ports(load_json(output / "boundary-ports.json", output))
    verify_command(output / "verifier-controls", output, prepared["verifierArgv"], repository, 60)
    verify_python_controls((output / "verifier-controls/stderr").read_text(),
                           (repository / "scripts/qa/test_quality_school_native_ci.py").read_text())
    verify_command(output / "pure-controls", output, PURE_ARGV, repository, 20)
    verify_tap((output / "pure-controls/stdout").read_text())
    verify_command(output / "discovery-command", output, ("pnpm", "test:e2e", "--config=playwright.school-native.config.ts", "--list"), repository, 90)
    listing = (output / "discovery-command/stdout").read_text()
    seen = re.findall(r"^\s*\[([^]]+)\].*?school-native\.spec\.ts:\d+:\d+ › (.+)$", listing, re.M)
    require(seen == [(p, TITLE) for p in PROJECTS], "School discovery identity mismatch")
    school_command = verify_command(output / "school-command", output, ("pnpm", "test:e2e", "--config=playwright.school-native.config.ts"), repository, 1200)
    require(timestamp(original_command["finishedAt"]) <= timestamp(school_command["startedAt"]), "Original and School commands overlap")
    run = output / "run"
    config = load_json(run / "evidence/configuration.json", output)
    require(config["caseTimeoutMs"] == 180_000 and config["expectTimeoutMs"] == 20_000 and config["workers"] == 1 and
            config["retries"] == 0 and config["gameSpeed"] == 1 and config["questionSeconds"] == 25 and
            config["projects"] == list(PROJECTS) and config["dist"] == str(dist), "School configuration changed")
    run_owner = load_json(run / "school-native-owner.json", output)
    discovery_owner = load_json(output / "discovery/school-native-owner.json", output)
    require(run_owner["nonce"] != discovery_owner["nonce"] and run_owner["root"] == str(run) and
            discovery_owner["root"] == str(output / "discovery"), "School run root reused")
    imported = load_json(run / "evidence/import-receipt.json", output)
    require(imported["passed"] is True and imported["originalPublicId"] == "classroom" and imported["questions"] == 8 and
            imported["timelineCards"] == 12 and imported["gameSpeed"] == 1 and imported["genuinePasswordLogins"] == 1 and
            imported["importedSemanticsPreserved"] is True and imported["tokenPersistedByFixture"] is False and
            all(HASH.fullmatch(imported[k]) for k in ("authoredShowSha256", "baseDigest", "normalizedBundleSha256", "storedQuizSha256", "storedExtrasSha256")),
            "Genuine School import/readback missing")
    verify_library_listing(imported, school_command)
    final = load_json(output / "final.json", output)
    require(final["errors"] == [] and final["candidate"] == candidate and final["buildInventory"] == build["inventory"],
            "Final custody incomplete")
    verify_ports(final["ports"])
    intents = {load_json(p, output)["unit"] for p in output.glob("*/unit.intent.json")}
    require(len(final["units"]) == len(intents) and {row["unit"] for row in final["units"]} == intents and
            len(intents) == 7, "Final unit roster incomplete")
    for record in final["units"]:
        require(properties(record["systemctl"]["stdout"]).get("LoadState") == "not-found" and
                not raw_members(record["cgroup"], "/system.slice/" + record["unit"]), "Owned unit still present")
        live_unit_absent(record["unit"])
        directory = next(path.parent for path in output.glob("*/unit.intent.json") if load_json(path, output)["unit"] == record["unit"])
        live_known_absent(directory, output)
    expected_configs = {str(repository / "packages/e2e/.config"), str(output / "discovery/config"), str(output / "run/config")}
    require(len(final["configs"]) == 3 and {row["removedPath"] for row in final["configs"]} == expected_configs, "Final config roster incomplete")
    seed = None
    for row in final["configs"]:
        require(not Path(row["removedPath"]).exists() and not Path(row["removedPath"]).is_symlink(), "Owned config not removed")
        selected = ("school-seed.json",) if row["removedPath"] == str(output / "run/config") else ()
        raw = verify_config_archive(row, output, selected)
        if selected:
            seed = verify_seed(json.loads(raw["school-seed.json"]), imported)
    require(seed is not None, "Raw genuine imported seed not preserved")
    result = verify_school_report(load_json(run / "evidence/playwright-report.json", output), output, imported, seed, school_command)
    live_ports_closed()
    require(final["sources"] == committed_sources(repository, candidate), "Source changed after evidence read")
    return {"schema": SCHEMA, "school": result, "original": original,
            "overallOriginalJobPass": original["originalPassed"], "hostedExecution": "actual receipts required",
            "traceAdmissionScope": "structure and CRC; no independent trace-event replay or visual artwork qualification",
            "normalizedBundleHashScope": "pinned setup assertion; pre-import random-ID draft is not separately retained",
            "libraryUniquenessScope": "pinned setup checks the whole list; independent verifier rechecks its retained canonical row and observation window"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("verify",))
    parser.add_argument("--repo-root", type=Path, required=True)
    parser.add_argument("--candidate", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--dist", type=Path, required=True)
    args = parser.parse_args()
    repo = args.repo_root.resolve()
    output = args.output.absolute()
    require(output == repo / OUTPUT and output.resolve() == output and output.is_dir(), "Verification output is not owned/canonical")
    def deadline(_signal, _frame):
        raise TimeoutError("Independent evidence admission exceeded its 120-second bound")
    old_handler = signal.signal(signal.SIGALRM, deadline)
    signal.alarm(120)
    exit_code = 1
    try:
        result = {"status": "QUALIFIED", **verify_all(repo, args.candidate, output, args.dist.absolute())}
        exit_code = 0
    except Exception as error:
        result = {"schema": SCHEMA, "status": "INCOMPLETE", "candidate": args.candidate,
                  "errorType": type(error).__name__, "error": str(error)}
        result.update(command_failure_outcome(error))
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, old_handler)
    raw = (json.dumps(result, indent=2) + "\n").encode()
    with os.fdopen(os.open(output / "verification.json", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as stream:
        stream.write(raw)
    print(raw.decode(), end="")
    raise SystemExit(exit_code)


if __name__ == "__main__":
    main()
