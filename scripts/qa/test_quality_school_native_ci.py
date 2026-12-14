"""Synthetic admission controls; no application, browser or native ports.

These controls deliberately corrupt raw records. Their passing result is not a
School journey, a hosted-CI qualification, or evidence of graceful server exit.
"""

import base64
import copy
import ctypes
import hashlib
import io
import json
import os
from pathlib import Path
import signal
import socket
import struct
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile
import zlib

import ci_school_native as producer
import quality_school_native_ci as check


def put(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False))


def stat_line(pid, start, state="S", group=None, session=None):
    values = [state, "1", str(group or pid), str(session or pid)] + ["0"] * 15 + [str(start)]
    return f"{pid} (synthetic process) " + " ".join(values)


def unit_fixture(directory, repository, phase="controls"):
    nonce = "a" * 32
    unit = f"tadazz-school-ci-{nonce}-{phase}.service"
    cgroup = "/system.slice/" + unit
    python = str(Path(sys.executable).resolve())
    argv = [python, "-c", "raise SystemExit(0)"]
    directory.mkdir(parents=True)
    script = repository / "scripts/qa/ci_school_native.py"
    script.parent.mkdir(parents=True, exist_ok=True)
    script.write_text("# synthetic source binding only\n")
    put(directory.parent / "owner.json", {"nonce": nonce, "uid": os.getuid(), "gid": os.getgid()})
    put(directory.parent / "environment.json", {"CI": "true"})
    request = {"argv": argv, "cwd": str(repository), "seconds": 10, "uid": os.getuid(),
               "gid": os.getgid(), "env": {"CI": "true"}, "unset": []}
    put(directory / "request.json", request)
    payload = [python, str(script), "_payload", str(directory / "request.json")]
    intent = {"unit": unit, "cgroup": cgroup, "cwd": str(repository), "uid": os.getuid(),
              "gid": os.getgid(), "runtimeSeconds": 70, "commandSeconds": 10,
              "before": {"stdout": "LoadState=not-found\n"}, "payloadArgv": payload,
              "producerSha256": check.sha256(script), "requestSha256": check.sha256(directory / "request.json")}
    common = {"Id": unit, "LoadState": "loaded", "Transient": "yes", "UnitFileState": "transient",
              "Type": "exec", "RemainAfterExit": "yes", "Restart": "no", "KillMode": "control-group",
              "UMask": "0077", "WorkingDirectory": str(repository), "User": str(os.getuid()),
              "Group": str(os.getgid()), "RuntimeMaxUSec": "1min 10s", "TimeoutStartUSec": "10s",
              "TimeoutStopUSec": "30s", "InvocationID": "b" * 32, "ExecMainPID": "101",
              "ControlGroup": cgroup, "ExecMainCode": "1", "ExecMainStatus": "0", "Result": "success",
              "ExecStart": "{ path=" + python + " ; argv[]=" + " ".join(payload) + " ; ignore_errors=no ; pid=101 ; }"}
    def sample(active):
        props = {**common, "MainPID": "101" if active else "0", "SubState": "running" if active else "exited",
                 "ActiveState": "active"}
        processes = [{"pid": pid, "stat": stat_line(pid, start), "cgroup": "0::" + cgroup + "\n"}
                     for pid, start in ((101, 10001), (102, 10002))] if active else []
        return {"systemctl": {"exit": 0, "stdout": "".join(f"{k}={v}\n" for k, v in props.items())},
                "cgroup": {"files": [{"path": cgroup + "/cgroup.procs", "data": "101\n102\n" if active else ""}],
                           "proc": processes, "scanErrors": [], "directoryAbsent": False},
                "known": [{"pid": pid, "startTicks": start, "stat": stat_line(pid, start) if active else None}
                          for pid, start in ((101, 10001), (102, 10002))]}
    samples = [sample(True), sample(False)]
    command = {"argv": argv, "cwd": str(repository), "outerSeconds": 10, "envelopePid": 101,
               "envelopeStat": stat_line(101, 10001), "envelopeCgroup": "0::" + cgroup + "\n",
               "pid": 102, "startTicks": 10002, "exit": 0, "timedOut": False, "error": None,
               "startedAt": "2026-12-07T00:00:00+00:00", "finishedAt": "2026-12-07T00:00:01+00:00"}
    for name in ("stdout", "stderr"):
        (directory / name).write_bytes(b"synthetic raw log\n" if name == "stdout" else b"")
        command[name] = check.file_record(directory / name, directory.parent)
    launch = {"pid": 102, "stat": stat_line(102, 10002), "envelopePid": 101, "argv": argv,
              "cwd": str(repository), "newSession": True, "cgroup": "0::" + cgroup + "\n"}
    for name, value in (("unit.intent.json", intent), ("command.json", command), ("command.launch.json", launch)):
        put(directory / name, value)
    (directory / "unit.observations.jsonl").write_text("".join(json.dumps(row) + "\n" for row in samples))
    return intent, samples, command


def properties_change(sample, **changes):
    props = check.properties(sample["systemctl"]["stdout"])
    props.update(changes)
    sample["systemctl"]["stdout"] = "".join(f"{k}={v}\n" for k, v in props.items())


def closed_ports(port=49123):
    return {"errors": [], "ports": {str(port): {"socketRows": [], "listenRows": [], "connect4": "REFUSED",
            "connect6": "REFUSED", "reuse4": "BOUND_AND_LISTENED", "reuse6": "BOUND_AND_LISTENED",
            "plain4": "BOUND", "plain6": "BOUND"}}}


def ledger_and_report():
    cases = [{"file": "tadazz-full-show-parity.spec.ts", "title": f"original retained identity {i}"} for i in range(3)]
    ledger = {"originalSourceCases": 153, "lanes": [{"name": "tadazz-show", "config": "playwright.tadazz-show.config.ts",
              "projects": list(check.PROJECTS), "gameSpeed": 1, "files": [cases[0]["file"]], "cases": cases}]}
    specs = []
    for index, case in enumerate(cases):
        specs.append({**case, "ok": True, "tests": [{"projectName": project, "expectedStatus": "passed", "status": "expected",
            "timeout": 180000 if index == 0 else 120000, "annotations": [],
            "results": [{"status": "passed", "retry": 0, "errors": []}]} for project in check.PROJECTS]})
    report = {"errors": [], "config": {"workers": 1, "fullyParallel": False, "projects": [
        {"name": p, "retries": 0, "repeatEach": 1, "timeout": 120000} for p in check.PROJECTS]},
        "suites": [{"title": "synthetic file", "specs": specs}],
        "stats": {"expected": 6, "unexpected": 0, "flaky": 0, "skipped": 0}}
    return ledger, report


def tap(titles=check.PURE_TITLES):
    return "TAP version 13\n" + "".join(f"ok {i + 1} - {title}\n" for i, title in enumerate(titles)) + \
        f"1..{len(titles)}\n# tests {len(titles)}\n# pass {len(titles)}\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n"


def painted(width=200, height=100):
    return {"presented": True, "reason": "composed-to-document", "opacity": 1, "width": width, "height": height}


def frame(index, elapsed=5000, complete=True):
    question, answers, solution, _ = check.QUESTIONS[index]
    targets = check.percentages(index)
    cards = []
    for i, text in enumerate(answers):
        selected = (i == solution if solution is not None else check.counts(index)[i] == max(check.counts(index))) if complete else False
        classes = (["is-favourite"] if selected else []) + (["is-correct" if selected else "is-incorrect"] if complete and solution is not None else [])
        cards.append({"index": str(i), "text": text, "target": str(targets[i]), "percentage": f"{targets[i] if complete else 10}%",
                      "scaleX": targets[i] / 100, "classes": classes,
                      "paint": {"card": painted(), "layer": painted(), "fill": painted(2 * targets[i]), "label": painted(30, 20)},
                      "badge": {"hidden": str(not selected).lower(), "paint": {**painted(60, 20), "presented": selected},
                                "text": "Correct answer" if solution is not None else "Audience favourite"}})
    return {"theme": "school-files", "version": "1.1.0", "nativeQuestionKey": f"{question}#{index + 1}",
            "question": question, "schoolLayout": "school-files-original-archive", "documentVisibility": "visible",
            "stagePaint": painted(1280, 720), "headingPaint": painted(800, 50), "mode": "results", "scene": "results",
            "cards": cards, "clocks": [{"currentTime": elapsed, "playState": "running"}], "observedAt": 100000 + elapsed,
            "schoolPaused": "false", "timer": {"frames": 0}}


def pause_record():
    first = frame(0, 500, False)
    moving = frame(0, 700, False)
    moving["cards"][0]["percentage"] = "15%"
    paused = frame(0, 900, False)
    paused["cards"][0]["percentage"] = "20%"
    paused["schoolPaused"] = "true"
    paused["clocks"][0]["playState"] = "paused"
    reloaded, held = copy.deepcopy(paused), copy.deepcopy(paused)
    reloaded["observedAt"] = 101000
    held["observedAt"] = 101400
    return {"firstVisiblePartial": first, "beforePointer": moving, "hostPaused": paused, "reloaded": reloaded,
            "held": held, "pointerStartedAt": 100750, "serverElapsed": 900, "holdMs": 400,
            "realReload": True, "realResume": True, "visiblyChangingBeforePointer": True}


def seed_fixture():
    cards = [{"key": "welcome", "kind": "opening", "title": "Class Files", "subtitle": "Choose your answer. Share the moment.", "durationMs": 4000, "advance": "auto"}]
    questions = []
    for index, (question, answers, solution, _) in enumerate(check.QUESTIONS):
        mode = "survey" if solution is None else "quiz"
        cards.append({"key": check.KEYS[index], "kind": mode, "questionType": "single", "question": question,
                      "timeSeconds": 25, "cooldownSeconds": 2, "maxPoints": 0 if solution is None else 1000, "penalty": 0,
                      "correctAnswers": [] if solution is None else [solution + 1],
                      "answers": [{"text": text, "display": "text"} for text in answers]})
        row = {"type": "single", "playMode": mode, "question": question, "answers": list(answers),
               "time": 25, "cooldown": 2, "maxPoints": 0 if solution is None else 1000, "penalty": 0}
        if solution is not None:
            row["solutions"] = [solution]
        questions.append(row)
        if index == 3:
            cards.append({"key": "halfway", "kind": "transition", "title": "Keep the momentum", "description": "There is still time for a surprise.", "durationMs": 2500, "advance": "auto"})
    cards.extend([{"key": "final-scores", "kind": "leaderboard", "title": "Your moment to shine", "durationMs": 6000, "advance": "manual"},
                  {"key": "thank-you", "kind": "closing", "title": "Thanks for playing together!", "durationMs": 5000, "advance": "manual"}])
    theme = {"id": "school-files", "version": "1.1.0", "overrides": {}}
    show = {"format": "tada-show", "version": 1, "title": "School Files", "baseGameMode": "quiz",
            "settings": [], "defaults": {"showTheme": theme}, "cards": cards}
    quiz = {"subject": "School Files", "gameMode": "quiz", "questions": questions}
    ids = [f"question-{i}" for i in range(8)]
    qindex = 0
    timeline = []
    for index, kind in enumerate(check.TIMELINE):
        row = {"id": f"step-{index}", "kind": kind}
        if kind == "question":
            row["questionId"] = ids[qindex]
            qindex += 1
        timeline.append(row)
    extras = {"quizId": "imported-school", "baseDigest": "c" * 64, "revision": 1,
              "defaults": {"showTheme": theme, "leaderboardPolicy": "cardOnly"}, "questionIds": ids, "timeline": timeline}
    seed = {"quizId": "imported-school", "importedBaseDigest": "c" * 64, "authoredShow": show, "quiz": quiz, "extras": extras,
            "authoredShowSha256": check.json_digest(show)}
    imported = {"importedQuizId": "imported-school", "baseDigest": "c" * 64, "authoredShowSha256": seed["authoredShowSha256"],
                "storedQuizSha256": check.json_digest(quiz), "storedExtrasSha256": check.json_digest(extras)}
    return seed, imported


def refresh_seed_hashes(seed, imported):
    seed["authoredShowSha256"] = imported["authoredShowSha256"] = check.json_digest(seed["authoredShow"])
    imported["storedQuizSha256"] = check.json_digest(seed["quiz"])
    imported["storedExtrasSha256"] = check.json_digest(seed["extras"])


def school_fixture(project="chromium"):
    seed, imported = seed_fixture()
    rows, totals = [], [0, 0, 0]
    for index, (_, _, solution, votes) in enumerate(check.QUESTIONS):
        question_only = frame(index)
        question_only.update(scene="question", cards=[], mode="question")
        voting = frame(index, 0, False)
        voting.update(scene="countdown", mode="voting")
        voting["timer"] = {"frames": 1, "digits": 1, "contained": True, "format": "mm:ss", "text": "00:24",
                           "framePaint": painted(100, 80), "digitsPaint": painted(80, 60)}
        windows = [{"votingStartsAt": 100000 + index * 30000, "clickStartedAt": 100300 + index * 30000,
                    "acceptedObservedAt": 100500 + index * 30000} for _ in range(3)]
        deltas = [984 if solution is not None and vote == solution else 0 for vote in votes]
        totals = [a + b for a, b in zip(totals, deltas)]
        last = frame(index, 5000 if solution is not None else 3000)
        row = {"index": index, "key": check.KEYS[index], "questionId": seed["extras"]["questionIds"][index],
               "counts": check.counts(index), "questionOnly": question_only, "voting": voting,
               "windows": windows, "deltas": deltas, "totals": totals[:], "displayFrame": last,
               "revealFrames": [frame(index, 100, False), frame(index, 3500 if solution is not None else 2900, solution is not None), last]}
        if index == 0:
            row["pauseReceipt"] = pause_record()
        rows.append(row)
    observations = {"engines": project, "theme": {"id": "school-files", "version": "1.1.0"},
                    "newCaseBounds": {"caseMs": 180000, "expectMs": 20000}, "bodyAssertionsCompleted": True,
                    "errors": [], "observedQuestions": 8, "authoredShowSha256": imported["authoredShowSha256"],
                    "noResultOrClockInjection": True, "expectedTimeline": seed["extras"]["timeline"],
                    "observations": rows, "gameId": "school-" + project}
    ranking = [{"username": name, "points": points} for name, points in sorted(zip(check.PLAYERS, totals), key=lambda row: -row[1])]
    wires = []
    for participant in range(5):
        wire = [{"name": "extensions:state", "observedAt": 100000 + index * 30000,
                 "data": {"phase": "question", "extras": {"activeTimelineStep": step}}} for index, step in enumerate(seed["extras"]["timeline"])]
        wire.append({"name": "extensions:state", "observedAt": 460000, "data": {"phase": "finished"}})
        finish = {"top": ranking}
        if participant >= 2:
            finish["rank"] = next(i + 1 for i, row in enumerate(ranking) if row["username"] == check.PLAYERS[participant - 2])
        wire.append({"name": "FINISHED", "observedAt": 460001, "data": finish})
        wires.append(wire)
    host, spectator, *player_wires = wires
    for index, observation in enumerate(rows):
        solution = check.QUESTIONS[index][2]
        result = {"questionId": observation["questionId"], "responses": {str(i): n for i, n in enumerate(check.counts(index)) if n}}
        if solution is not None:
            result["solutions"] = [solution]
        host.append({"name": "SHOW_RESPONSES", "observedAt": 102000 + index * 30000, "data": result})
        ranks = sorted(zip(check.PLAYERS, observation["totals"]), key=lambda row: -row[1])
        for player, wire in enumerate(player_wires):
            window = observation["windows"][player]
            wire.extend([{"name": "SELECT_ANSWER", "observedAt": window["votingStartsAt"],
                          "data": {"question": check.QUESTIONS[index][0], "time": 25, "playMode": "quiz" if solution is not None else "survey",
                                   "votingStartsAt": window["votingStartsAt"], "votingEndsAt": window["votingStartsAt"] + 25000}},
                         {"name": "WAIT", "observedAt": window["acceptedObservedAt"], "data": {"text": "game:waitingForAnswers"}}])
            if solution is None:
                wire.append({"name": "WAIT", "observedAt": window["acceptedObservedAt"] + 10, "data": {"text": "game:answerNoted"}})
            else:
                rank = next(i for i, row in enumerate(ranks) if row[0] == check.PLAYERS[player])
                correct = check.QUESTIONS[index][3][player] == solution
                wire.append({"name": "SHOW_RESULT", "observedAt": window["acceptedObservedAt"] + 10,
                             "data": {"correct": correct, "message": "game:correct" if correct else "game:wrong",
                                      "points": observation["deltas"][player], "myPoints": observation["totals"][player],
                                      "rank": rank + 1, "aheadOfMe": ranks[rank - 1][0] if rank else None}})
    for wire, at in ((host, 100850), (spectator, 100950)):
        wire.insert(1, {"name": "extensions:state", "observedAt": at, "data": {"phase": "responses", "questionId": "question-0",
                    "pause": {"paused": True}, "extras": {"resultPlayback": {"elapsedMs": 900}}}})
    host.insert(2, {"name": "extensions:state", "observedAt": 101500, "data": {"phase": "responses", "questionId": "question-0", "pause": {"paused": False}}})
    observations.update(hostWire=host, spectatorWire=spectator, playerWires=player_wires)
    ledger = {"quizId": imported["importedQuizId"], "subject": "School Files", "gameMode": "quiz", "questions": [],
              "players": [{**row, "rank": i + 1} for i, row in enumerate(ranking)]}
    for index, native in enumerate(seed["quiz"]["questions"]):
        question = copy.deepcopy(native)
        question.update(playerAnswersCount=3, playerAnswers=[])
        for player, name in enumerate(check.PLAYERS):
            answer = {"playerName": name, "answerIds": [check.QUESTIONS[index][3][player]]}
            if index != 7:
                answer.update(correct=check.QUESTIONS[index][3][player] == check.QUESTIONS[index][2], points=rows[index]["deltas"][player])
            question["playerAnswers"].append(answer)
        ledger["questions"].append(question)
    return seed, imported, observations, ledger


def png(dimensions=(1280, 720)):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    # Deliberately structural, not a claimed screenshot or pixel/decoder proof.
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", *dimensions, 8, 6, 0, 0, 0)) + \
        chunk(b"IDAT", zlib.compress(b"synthetic structure only")) + chunk(b"IEND", b"")


def school_report_fixture(root):
    seed, imported = seed_fixture()
    executions = []
    for project in check.PROJECTS:
        _, _, observation, ledger = school_fixture(project)
        attachments = []
        for name, value in (("school-native-observations", observation), ("school-final-ledger", ledger)):
            attachments.append({"name": name, "contentType": "application/json",
                                "body": base64.b64encode(json.dumps(value).encode()).decode()})
        for index, key in enumerate(check.KEYS):
            attachments.append({"name": f"school-{index + 1}-{key}", "contentType": "image/png",
                                "body": base64.b64encode(png()).decode()})
        dimensions = (1920, 1080) if project == "chromium" else (1194, 834)
        for name in ("school-final-scores", "school-real-winner"):
            attachments.append({"name": name, "contentType": "image/png", "body": base64.b64encode(png(dimensions)).decode()})
        trace = root / (project + "-trace.zip")
        with zipfile.ZipFile(trace, "w") as archive:
            archive.writestr("test.trace", json.dumps({"synthetic": project}) + "\n")
        attachments.append({"name": "trace", "contentType": "application/zip", "path": str(trace)})
        executions.append({"projectName": project, "expectedStatus": "passed", "status": "expected", "timeout": 180000,
                           "annotations": [], "results": [{"status": "passed", "retry": 0, "errors": [],
                           "startTime": "2026-12-07T00:00:01Z", "duration": 1000, "attachments": attachments}]})
    report = {"errors": [], "config": {"workers": 1, "fullyParallel": False, "projects": [
        {"name": p, "retries": 0, "repeatEach": 1, "timeout": 180000} for p in check.PROJECTS]},
        "suites": [{"title": "file", "specs": [{"title": check.TITLE, "file": "school-native.spec.ts", "ok": True, "tests": executions}]}],
        "stats": {"expected": 2, "unexpected": 0, "flaky": 0, "skipped": 0, "startTime": "2026-12-07T00:00:01Z", "duration": 1000}}
    return seed, imported, report


class OwnershipControls(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.directory = self.repo / "evidence/controls"
        self.intent, self.samples, self.command = unit_fixture(self.directory, self.repo)

    def verify(self):
        return check.verify_unit_records(self.intent, self.samples, self.command, [])

    def test_raw_bound_invocation_and_empty_terminal_are_admitted(self):
        self.assertEqual(self.verify(), ("b" * 32, 101))

    def test_descendant_cannot_hide_behind_group_absent_summary(self):
        self.samples[-1]["groupAbsent"] = True
        self.samples[-1]["cgroup"]["files"][0]["data"] = "999\n"
        with self.assertRaisesRegex(ValueError, "Owned descendants remain"):
            self.verify()

    def test_zombie_with_same_start_time_is_rejected(self):
        self.samples[-1]["known"][1]["stat"] = stat_line(102, 10002, "Z")
        with self.assertRaisesRegex(ValueError, "including zombie"):
            self.verify()

    def test_reused_pid_with_new_start_time_does_not_claim_old_process_alive(self):
        self.samples[-1]["known"][1]["stat"] = stat_line(102, 20002)
        self.verify()

    def test_changed_invocation_is_rejected(self):
        properties_change(self.samples[-1], InvocationID="c" * 32)
        with self.assertRaisesRegex(ValueError, "invocation changed"):
            self.verify()

    def test_wrong_execstart_is_rejected(self):
        properties_change(self.samples[-1], ExecStart="{ path=/bin/true ; argv[]=/bin/true ; ignore_errors=no ; }")
        with self.assertRaisesRegex(ValueError, "ExecStart differs"):
            self.verify()

    def test_changed_runtime_bound_is_rejected(self):
        properties_change(self.samples[-1], RuntimeMaxUSec="71s")
        with self.assertRaisesRegex(ValueError, "runtime bound"):
            self.verify()

    def test_same_unit_name_with_wrong_owner_is_rejected(self):
        properties_change(self.samples[-1], User=str(os.getuid() + 1))
        with self.assertRaisesRegex(ValueError, "launch properties"):
            self.verify()

    def test_observed_detached_child_must_receive_final_identity_recheck(self):
        self.samples[0]["cgroup"]["proc"].append({"pid": 103, "stat": stat_line(103, 10003), "cgroup": "0::" + self.intent["cgroup"]})
        with self.assertRaisesRegex(ValueError, "omitted from final"):
            self.verify()

    def test_missing_existing_cgroup_root_is_rejected(self):
        self.samples[-1]["cgroup"]["files"] = []
        with self.assertRaisesRegex(ValueError, "root was not read"):
            self.verify()

    def test_cgroup_scan_error_is_not_empty_membership(self):
        self.samples[-1]["cgroup"]["scanErrors"] = ["EACCES"]
        with self.assertRaisesRegex(ValueError, "Incomplete process"):
            self.verify()

    def test_outer_forced_cleanup_cannot_qualify_an_ordinary_command(self):
        with self.assertRaisesRegex(ValueError, "Outer cleanup intervention"):
            check.verify_unit_records(self.intent, self.samples, self.command, [{"kind": "outer-unit-stop"}])

    def test_envelope_zero_does_not_hide_actual_child_timeout(self):
        self.command["timedOut"] = True
        with self.assertRaisesRegex(ValueError, "Command incomplete"):
            self.verify()

    def test_complete_command_requires_raw_launch_and_log_binding(self):
        check.verify_command(self.directory, self.directory.parent, self.command["argv"], self.repo, 10)
        (self.directory / "stdout").write_bytes(b"changed log")
        with self.assertRaisesRegex(ValueError, "log bytes changed"):
            check.verify_command(self.directory, self.directory.parent, self.command["argv"], self.repo, 10)

    def test_missing_launch_cannot_be_replaced_by_complete_boolean(self):
        (self.directory / "command.launch.json").unlink()
        self.command["complete"] = True
        put(self.directory / "command.json", self.command)
        with self.assertRaises(FileNotFoundError):
            check.verify_command(self.directory, self.directory.parent, self.command["argv"], self.repo, 10)

    def test_changed_child_session_is_rejected(self):
        path = self.directory / "command.launch.json"
        launch = json.loads(path.read_text())
        launch["stat"] = stat_line(102, 10002, session=101)
        put(path, launch)
        with self.assertRaisesRegex(ValueError, "new session"):
            check.verify_command(self.directory, self.directory.parent, self.command["argv"], self.repo, 10)

    def test_original_child_failure_is_not_custody_envelope_success(self):
        self.command["exit"] = 7
        put(self.directory / "command.json", self.command)
        with self.assertRaisesRegex(ValueError, "^Command phase failed$") as failure:
            check.verify_command(self.directory, self.directory.parent, self.command["argv"], self.repo, 10)
        self.assertIs(type(failure.exception), ValueError)
        self.assertEqual(failure.exception.args, ("Command phase failed",))
        self.assertEqual(check.command_failure_outcome(failure.exception), {})

    def test_phase_stop_refuses_foreign_nonce_before_service_command(self):
        owner = producer.UnitOwner(self.directory.parent, self.repo, "c" * 32, {})
        with patch.object(producer, "unit_properties") as query:
            with self.assertRaisesRegex(ValueError, "foreign unit ownership"):
                owner.stop(self.directory, forced=True)
            query.assert_not_called()


class ProcessCensusControls(unittest.TestCase):
    """Synthetic proc files test the census contract, not a running service."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.unit = "tadazz-school-ci-" + "d" * 32 + "-census-source-control.service"
        self.cgroup = "/system.slice/" + self.unit
        self.directory = self.root / "424242"
        self.directory.mkdir()
        (self.directory / "cgroup").write_text("0::" + self.cgroup + "\n")
        (self.directory / "stat").write_text(stat_line(424242, 87654))
        self.real_read = producer.read_small

    def snapshot(self, denied=None):
        def source_path(value):
            return self.root if str(value) == "/proc" else Path(value)

        def read(path, limit=65536):
            if denied is not None and path == self.directory / denied:
                raise PermissionError(13, "Permission denied", str(path))
            return self.real_read(path, limit)

        with patch.object(producer, "Path", side_effect=source_path), \
                patch.object(producer, "read_small", side_effect=read), \
                patch.object(producer.os, "readlink", side_effect=PermissionError(13, "Permission denied")) as auxiliary:
            value = producer.group_snapshot(self.unit)
        return value, auxiliary

    def test_unreadable_auxiliary_metadata_cannot_erase_owned_identity(self):
        value, auxiliary = self.snapshot()
        self.assertEqual(value["scanErrors"], [])
        self.assertEqual(check.raw_members(value, self.cgroup), {424242})
        self.assertEqual(value["proc"], [{"pid": 424242, "stat": stat_line(424242, 87654),
                                         "cgroup": "0::" + self.cgroup + "\n"}])
        auxiliary.assert_not_called()

    def test_zombie_identity_is_still_part_of_complete_census(self):
        (self.directory / "stat").write_text(stat_line(424242, 87654, state="Z"))
        value, _ = self.snapshot()
        self.assertEqual(value["scanErrors"], [])
        self.assertEqual(check.raw_members(value, self.cgroup), {424242})
        identity = check.proc_stat(value["proc"][0]["stat"])
        self.assertEqual((identity["state"], identity["startTicks"]), ("Z", 87654))

    def test_unreadable_membership_remains_an_incomplete_census(self):
        value, _ = self.snapshot(denied="cgroup")
        self.assertTrue(value["scanErrors"])
        self.assertEqual(value["scanErrors"][0]["type"], "PermissionError")
        with self.assertRaisesRegex(ValueError, "Incomplete process/cgroup census"):
            check.raw_members(value, self.cgroup)

    def test_unreadable_identity_stat_remains_an_incomplete_census(self):
        value, _ = self.snapshot(denied="stat")
        self.assertTrue(value["scanErrors"])
        self.assertEqual(value["scanErrors"][0]["type"], "PermissionError")
        with self.assertRaisesRegex(ValueError, "Incomplete process/cgroup census"):
            check.raw_members(value, self.cgroup)


class PayloadControls(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.phase = self.root / "phase"
        self.phase.mkdir(mode=0o700)

    def execute(self, code, seconds):
        request = {"uid": os.getuid(), "gid": os.getgid(), "argv": [sys.executable, "-c", code],
                   "cwd": str(self.root), "seconds": seconds, "env": {"PYTHONDONTWRITEBYTECODE": "1"},
                   "unset": [], "evidenceRoot": str(self.root)}
        path = self.phase / "request.json"
        put(path, request)
        command = [sys.executable, str(Path(producer.__file__).resolve()), "_payload", str(path)]
        result = subprocess.run(command, capture_output=True, timeout=5, env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        return json.loads((self.phase / "command.json").read_text())

    def test_real_nonzero_child_exit_is_retained_in_normal_envelope(self):
        receipt = self.execute("print('actual synthetic child');raise SystemExit(7)", 2)
        self.assertEqual(receipt["exit"], 7)
        self.assertIsNone(receipt["error"])
        self.assertFalse(receipt["timedOut"])
        self.assertEqual((self.phase / "stdout").read_text(), "actual synthetic child\n")
        self.assertFalse(Path(f"/proc/{receipt['pid']}").exists())

    def test_timeout_publishes_incomplete_and_owned_child_is_explicitly_cleaned(self):
        libc = ctypes.CDLL(None, use_errno=True)
        prior = ctypes.c_int()
        self.assertEqual(libc.prctl(37, ctypes.byref(prior), 0, 0, 0), 0)
        self.assertEqual(libc.prctl(36, 1, 0, 0, 0), 0)
        try:
            receipt = self.execute("import time;time.sleep(10)", 0.1)
            self.assertTrue(receipt["timedOut"])
            self.assertIsNone(receipt["exit"])
            self.assertIn("outer deadline", receipt["error"])
        finally:
            try:
                launch_path = self.phase / "command.launch.json"
                if launch_path.exists():
                    launch = json.loads(launch_path.read_text())
                    original = check.proc_stat(launch["stat"])
                    pid = original["pid"]
                    path = Path(f"/proc/{pid}/stat")
                    if path.exists():
                        identity = check.proc_stat(path.read_text())
                        self.assertEqual(identity["startTicks"], original["startTicks"])
                        self.assertEqual(identity["pgid"], pid)
                        os.killpg(pid, signal.SIGKILL)
                        os.waitpid(pid, 0)
                    self.assertFalse(path.exists())
            finally:
                self.assertEqual(libc.prctl(36, prior.value, 0, 0, 0), 0)


class SourceControls(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        for name, content in (("package.json", "{}\n"), ("extensions/src/imported.ts", "export const original = 1\n"),
                              ("scripts/qa/entry.py", "# candidate\n")):
            path = self.repo / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content)
        self.git("init", "-q")
        self.git("add", ".")
        self.git("-c", "user.name=Synthetic Control", "-c", "user.email=control@example.invalid", "commit", "-qm", "fixture")
        self.head = self.git("rev-parse", "HEAD").decode().strip()

    def git(self, *args):
        return check.git(self.repo, *args)

    def install_real_helper_entrypoints(self):
        source = Path(producer.__file__).resolve().parent
        for name in ("ci_school_native.py", "quality_school_native_ci.py",
                     "quality_native_auth_ci.py", "quality_public_preview_ci.py",
                     "capture_application_preview.py"):
            (self.repo / "scripts/qa" / name).write_bytes((source / name).read_bytes())
        self.git("add", ".")
        self.git("-c", "user.name=Synthetic Control", "-c", "user.email=control@example.invalid",
                 "commit", "-qm", "real helper entrypoints")
        self.head = self.git("rev-parse", "HEAD").decode().strip()

    def run_real_helper_command(self, *arguments):
        environment = dict(os.environ)
        for key in ("PYTHONDONTWRITEBYTECODE", "PYTHONPYCACHEPREFIX", "PYTHONPATH", "PYTHONHOME"):
            environment.pop(key, None)
        environment["PYTHONNOUSERSITE"] = "1"
        result = subprocess.run([sys.executable, *arguments], cwd=self.repo, env=environment,
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result

    def assert_read_only_helper_entrypoint(self, name):
        self.install_real_helper_entrypoints()
        result = self.run_real_helper_command("scripts/qa/" + name, "--help")
        self.assertIn("usage:", result.stdout)
        untracked = self.git("ls-files", "--others", "--exclude-standard", "-z").decode().split("\0")
        untracked = [name for name in untracked if name]
        self.assertEqual(untracked, [], "Read-only helper created untracked source inputs")
        rows = check.committed_sources(self.repo, self.head, required=("package.json",))
        self.assertEqual(len(rows), 8)

    def test_producer_entrypoint_preserves_committed_source_without_external_bytecode_flag(self):
        self.assert_read_only_helper_entrypoint("ci_school_native.py")

    def test_verifier_entrypoint_preserves_committed_source_without_external_bytecode_flag(self):
        self.assert_read_only_helper_entrypoint("quality_school_native_ci.py")

    def test_routing_entrypoint_preserves_committed_source_without_external_bytecode_flag(self):
        source = Path(producer.__file__).resolve().parent
        for name in ("ci-e2e-routing.py", "quality_lab.py"):
            (self.repo / "scripts/qa" / name).write_bytes((source / name).read_bytes())
        self.git("add", ".")
        self.git("-c", "user.name=Synthetic Control", "-c", "user.email=control@example.invalid",
                 "commit", "-qm", "real routing entrypoint")
        self.head = self.git("rev-parse", "HEAD").decode().strip()
        result = self.run_real_helper_command("scripts/qa/ci-e2e-routing.py", "--help")
        self.assertIn("usage:", result.stdout)
        untracked = [name for name in self.git("ls-files", "--others", "--exclude-standard", "-z").decode().split("\0") if name]
        self.assertEqual(untracked, [], "Read-only routing helper created untracked source inputs")
        rows = check.committed_sources(self.repo, self.head, required=("package.json",))
        self.assertEqual(len(rows), 5)

    def test_source_shadow_rejection_records_bounded_actual_paths(self):
        names = ["extensions/src/shadow\nfile.js"] + [f"extensions/src/shadow-{index:02d}.js" for index in range(10)]
        for name in names:
            (self.repo / name).write_text("// untracked source\n")
        with self.assertRaises(ValueError) as caught:
            check.committed_sources(self.repo, self.head, required=("package.json",))
        message = str(caught.exception)
        prefix = "Untracked source shadow: "
        self.assertTrue(message.startswith(prefix), message)
        details = json.loads(message[len(prefix):])
        self.assertEqual(details["count"], len(names))
        self.assertEqual(details["firstPaths"], sorted(names)[:10])
        self.assertEqual(len(details["firstPaths"]), 10)
        self.assertNotIn("\n", message)

    def test_real_generated_bytecode_remains_an_untracked_source_shadow(self):
        self.run_real_helper_command("-m", "py_compile", "scripts/qa/entry.py")
        self.assertTrue(list((self.repo / "scripts/qa/__pycache__").glob("entry.*.pyc")))
        with self.assertRaisesRegex(ValueError, "Untracked source shadow"):
            check.committed_sources(self.repo, self.head, required=("package.json",))

    def test_real_temp_git_committed_bytes_are_admitted(self):
        rows = check.committed_sources(self.repo, self.head, required=("package.json",))
        self.assertEqual(len(rows), 3)

    def test_omitted_import_changed_with_assume_unchanged_is_rejected(self):
        self.git("update-index", "--assume-unchanged", "extensions/src/imported.ts")
        (self.repo / "extensions/src/imported.ts").write_text("export const original = 2\n")
        self.assertEqual(self.git("diff", "--name-only", "HEAD"), b"")
        with self.assertRaisesRegex(ValueError, "Committed input bytes differ"):
            check.committed_sources(self.repo, self.head, required=("package.json",))

    def test_untracked_source_shadow_is_rejected(self):
        (self.repo / "extensions/src/imported.js").write_text("throw new Error('shadow')")
        with self.assertRaisesRegex(ValueError, "Untracked source shadow"):
            check.committed_sources(self.repo, self.head, required=("package.json",))

    def test_wrong_candidate_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Candidate HEAD"):
            check.committed_sources(self.repo, "0" * 40, required=("package.json",))

    def test_committed_symlink_input_is_rejected(self):
        (self.repo / "extensions/src/alias.ts").symlink_to("imported.ts")
        self.git("add", ".")
        self.git("-c", "user.name=Synthetic Control", "-c", "user.email=control@example.invalid", "commit", "-qm", "link")
        head = self.git("rev-parse", "HEAD").decode().strip()
        with self.assertRaisesRegex(ValueError, "Unsupported first-party"):
            check.committed_sources(self.repo, head, required=("package.json",))

    def test_prior_control_pin_cannot_qualify_current_26(self):
        rows = {name: {"sha256": digest} for name, digest in {check.ROUTING: check.ROUTING_SHA,
                check.CONFIG: check.CONFIG_SHA, check.ORIGINAL_CONFIG: check.ORIGINAL_CONFIG_SHA,
                **check.QUALIFIED_SCHOOL_QA}.items()}
        check.qualified_school_sources(rows)
        rows["packages/e2e/qa/school-native/oracles.test.ts"]["sha256"] = "92686f224cef87dbc57be7f45bbeaa5cffd4195c927d7e4e3020c823f6a71c11"
        with self.assertRaisesRegex(ValueError, "Qualified original/School"):
            check.qualified_school_sources(rows)


class CurrentRoutingSourceControls(unittest.TestCase):
    def source_rows(self):
        repository = Path(check.__file__).resolve().parents[2]
        names = (check.ROUTING, check.CONFIG, check.ORIGINAL_CONFIG, *check.QUALIFIED_SCHOOL_QA)
        rows = {name: {"sha256": hashlib.sha256((repository / name).read_bytes()).hexdigest()}
                for name in names}
        return rows, json.loads((repository / check.ROUTING).read_bytes())

    def test_current_routing_keeps_original_six_and_separate_family_acceptance(self):
        rows, ledger = self.source_rows()
        check.qualified_school_sources(rows)
        self.assertEqual(ledger["originalSourceCases"], 153)
        lane = next(row for row in ledger["lanes"] if row["name"] == "tadazz-show")
        self.assertEqual(lane["projects"], ["chromium", "webkit-ipad"])
        self.assertEqual(len(lane["cases"]) * len(lane["projects"]), 6)
        self.assertEqual(check.original_argv(ledger), ["pnpm", "test:e2e", "--config=playwright.tadazz-show.config.ts",
                         r"(^|/)tadazz\-full\-show\-parity\.spec\.ts$", "--reporter=list,json,github"])
        self.assertEqual(ledger["nativeFamilyAcceptance"], {
            "name": "native-family-entrance", "config": "playwright.family-entrance.config.ts",
            "projects": ["chromium"], "browsers": "chromium", "buildOrdinarySite": False,
            "remoteQa": "1", "gameSpeed": 1, "files": ["native-family-entrance.spec.ts"],
            "cases": [{"file": "native-family-entrance.spec.ts",
                       "title": "native Family default runs sequential entrances in a real three-role room"}],
            "existingGuardedCases": [],
        })

    def test_changed_original_case_is_rejected_with_family_acceptance_present(self):
        rows, ledger = self.source_rows()
        check.qualified_school_sources(rows)
        lane = next(row for row in ledger["lanes"] if row["name"] == "tadazz-show")
        lane["cases"][0]["title"] += " changed original identity"
        rows[check.ROUTING]["sha256"] = hashlib.sha256(json.dumps(ledger).encode()).hexdigest()
        with self.assertRaises(ValueError) as caught:
            check.qualified_school_sources(rows)
        self.assertEqual(str(caught.exception),
                         "Qualified original/School contract changed: packages/e2e/ci-case-routing.json")


class OriginalAndControlInventory(unittest.TestCase):
    def test_exact_original_six_pass_are_eligible(self):
        ledger, report = ledger_and_report()
        self.assertTrue(check.original_eligibility(report, ledger, 0)["originalPassed"])

    def test_completed_original_failure_can_continue_without_becoming_pass(self):
        ledger, report = ledger_and_report()
        execution = report["suites"][0]["specs"][0]["tests"][0]
        execution["status"], execution["results"][0]["status"] = "unexpected", "timedOut"
        report["stats"].update(expected=5, unexpected=1)
        result = check.original_eligibility(report, ledger, 1)
        self.assertTrue(result["continuationEligible"])
        self.assertFalse(result["originalPassed"])

    def test_original_setup_failure_blocks_school(self):
        ledger, report = ledger_and_report()
        report["errors"] = [{"message": "global setup failed"}]
        with self.assertRaisesRegex(ValueError, "startup/interruption"):
            check.original_eligibility(report, ledger, 1)

    def test_original_skipped_case_blocks_school(self):
        ledger, report = ledger_and_report()
        report["suites"][0]["specs"][0]["tests"][0]["results"][0]["status"] = "skipped"
        with self.assertRaisesRegex(ValueError, "case incomplete"):
            check.original_eligibility(report, ledger, 1)

    def test_original_retry_is_rejected(self):
        ledger, report = ledger_and_report()
        execution = report["suites"][0]["specs"][0]["tests"][0]
        execution["results"].append(copy.deepcopy(execution["results"][0]))
        with self.assertRaisesRegex(ValueError, "retry/skip"):
            check.original_eligibility(report, ledger, 0)

    def test_original_deadline_increase_is_rejected(self):
        ledger, report = ledger_and_report()
        report["suites"][0]["specs"][0]["tests"][0]["timeout"] = 240000
        with self.assertRaisesRegex(ValueError, "case timeout"):
            check.original_eligibility(report, ledger, 0)

    def test_original_missing_identity_is_rejected(self):
        ledger, report = ledger_and_report()
        report["suites"][0]["specs"].pop()
        with self.assertRaisesRegex(ValueError, "identity set"):
            check.original_eligibility(report, ledger, 0)

    def test_original_argv_and_153_denominator_are_independent(self):
        ledger, _ = ledger_and_report()
        self.assertEqual(check.original_argv(ledger), ["pnpm", "test:e2e", "--config=playwright.tadazz-show.config.ts",
                         r"(^|/)tadazz\-full\-show\-parity\.spec\.ts$", "--reporter=list,json,github"])
        ledger["originalSourceCases"] = 155
        with self.assertRaisesRegex(ValueError, "denominator"):
            check.original_argv(ledger)

    def test_exact_26_pure_controls_are_required(self):
        check.verify_tap(tap())
        for count in (18, 19, 20, 21, 25):
            with self.subTest(count=count), self.assertRaisesRegex(ValueError, "identities"):
                check.verify_tap(tap(check.PURE_TITLES[:count]))

    def test_tap_skip_and_duplicate_identity_are_rejected(self):
        with self.assertRaises(ValueError):
            check.verify_tap(tap().replace("ok 1 - ", "ok 1 - # SKIP ", 1))
        with self.assertRaises(ValueError):
            check.verify_tap(tap().replace("ok 2 - ", "ok 1 - ", 1))

    def test_python_scalar_ok_cannot_replace_raw_test_identities(self):
        source = "class A:\n    def test_one(self):\n        pass\n"
        valid = "test_one (test_quality_school_native_ci.A.test_one) ... ok\n\nRan 1 test in 0.001s\n\nOK\n"
        check.verify_python_controls(valid, source)
        with self.assertRaisesRegex(ValueError, "missing/failed"):
            check.verify_python_controls("Ran 1 test in 0.001s\nOK\n", source)


class PortControls(unittest.TestCase):
    def test_closed_raw_ports_are_admitted(self):
        check.verify_ports(closed_ports(), (49123,))

    def test_listener_cannot_hide_behind_empty_summary(self):
        value = closed_ports()
        value["ports"]["49123"]["socketRows"] = [{"family": "tcp", "port": 49123, "state": "0A"}]
        with self.assertRaisesRegex(ValueError, "hidden by summary"):
            check.verify_ports(value, (49123,))

    def test_observed_time_wait_requires_reusable_listen_and_refusal(self):
        value = closed_ports()
        row = value["ports"]["49123"]
        row.update(plain4="EADDRINUSE", socketRows=[{"family": "tcp", "port": 49123, "state": "06"}])
        check.verify_ports(value, (49123,))
        row["reuse4"] = "EADDRINUSE"
        with self.assertRaisesRegex(ValueError, "cannot be reused"):
            check.verify_ports(value, (49123,))

    def test_unexplained_bind_failure_is_not_time_wait(self):
        value = closed_ports()
        value["ports"]["49123"]["plain4"] = "EADDRINUSE"
        with self.assertRaisesRegex(ValueError, "TIME_WAIT-only"):
            check.verify_ports(value, (49123,))

    def test_real_ephemeral_listener_is_rejected_then_closed(self):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            port = listener.getsockname()[1]
            self.assertNotIn(port, (3010, 3011))
            with self.assertRaisesRegex(ValueError, "listener"):
                check.live_ports_closed((port,))
        check.live_ports_closed((port,))


class LibraryControls(unittest.TestCase):
    def setUp(self):
        self.value = {"importedQuizId": "school-library", "libraryObservation": {"importStartedAt": 1796601600000,
                      "listedAt": 1796601601000}, "libraryListing": {"id": "school-library", "subject": "School Files",
                      "questionCount": 8, "posterUrl": "/tadazz-show/school-files/poster.png",
                      "updatedAt": "2026-12-07T00:00:00.500Z"}}

    def test_actual_retained_five_fields_and_interval_are_checked(self):
        check.verify_library_listing(self.value)

    def test_missing_extra_or_changed_listing_fields_are_rejected(self):
        for key, invalid in (("id", "wrong-id"), ("subject", "Wrong title"), ("questionCount", 7),
                             ("questionCount", True), ("posterUrl", "/other.png"), ("extra", "ignored")):
            value = copy.deepcopy(self.value)
            value["libraryListing"][key] = invalid
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "five-field"):
                check.verify_library_listing(value)
        del self.value["libraryListing"]["posterUrl"]
        with self.assertRaisesRegex(ValueError, "five-field"):
            check.verify_library_listing(self.value)

    def test_stale_future_or_noncanonical_listing_time_is_rejected(self):
        for updated in ("2026-12-06T23:59:59.999Z", "2026-12-07T00:00:01.001Z", "2026-12-07T00:00:00.500+00:00"):
            self.value["libraryListing"]["updatedAt"] = updated
            with self.subTest(updated=updated), self.assertRaises(ValueError):
                check.verify_library_listing(self.value)

    def test_nonfinite_boolean_or_reversed_window_is_rejected(self):
        for start, end in ((True, 1796601601000), (1796601600000, float("inf")), (1796601601000, 1796601600000)):
            self.value["libraryObservation"] = {"importStartedAt": start, "listedAt": end}
            with self.subTest(start=start), self.assertRaisesRegex(ValueError, "window invalid"):
                check.verify_library_listing(self.value)

    def test_listing_cannot_precede_actual_school_command(self):
        command = {"startedAt": "2026-12-07T00:00:02Z", "finishedAt": "2026-12-07T00:00:03Z"}
        with self.assertRaisesRegex(ValueError, "outside its actual command"):
            check.verify_library_listing(self.value, command)


class SchoolSemanticControls(unittest.TestCase):
    def setUp(self):
        self.seed, self.imported, self.observations, self.ledger = school_fixture()

    def test_independent_eight_question_import_observation_wires_and_ledger(self):
        check.verify_seed(self.seed, self.imported)
        check.verify_observations(self.observations, "chromium", self.imported)
        check.verify_wires(self.observations, self.seed)
        check.verify_ledger(self.ledger, self.observations["observations"])

    def test_obsolete_closing_subtitle_is_rejected_even_when_hashes_agree(self):
        self.seed["authoredShow"]["cards"][11]["subtitle"] = "Keep the laughter. Take the memories."
        refresh_seed_hashes(self.seed, self.imported)
        with self.assertRaisesRegex(ValueError, "Authored non-question scene changed"):
            check.verify_seed(self.seed, self.imported)

    def test_wrong_lead_in_is_rejected_even_when_content_hashes_agree(self):
        self.seed["quiz"]["questions"][0]["cooldown"] = 3
        refresh_seed_hashes(self.seed, self.imported)
        with self.assertRaisesRegex(ValueError, "cooldown"):
            check.verify_seed(self.seed, self.imported)

    def test_native_survey_solutions_must_be_absent_not_empty_or_null(self):
        for invalid in ([], [0], None, False):
            with self.subTest(value=invalid):
                self.seed["quiz"]["questions"][7]["solutions"] = invalid
                refresh_seed_hashes(self.seed, self.imported)
                with self.assertRaises(ValueError):
                    check.verify_seed(self.seed, self.imported)

    def test_authored_survey_requires_empty_correct_answers(self):
        self.seed["authoredShow"]["cards"][9]["correctAnswers"] = [1]
        refresh_seed_hashes(self.seed, self.imported)
        with self.assertRaisesRegex(ValueError, "authored question"):
            check.verify_seed(self.seed, self.imported)

    def test_seven_scored_quizzes_keep_exact_native_indices(self):
        for index in range(7):
            seed, imported = seed_fixture()
            seed["quiz"]["questions"][index]["solutions"] = []
            refresh_seed_hashes(seed, imported)
            with self.subTest(index=index), self.assertRaisesRegex(ValueError, "solutions"):
                check.verify_seed(seed, imported)

    def test_boolean_is_not_native_solution_index_one(self):
        self.seed["quiz"]["questions"][2]["solutions"] = [True]
        refresh_seed_hashes(self.seed, self.imported)
        with self.assertRaisesRegex(ValueError, "solutions"):
            check.verify_seed(self.seed, self.imported)

    def test_native_ledger_survey_solution_null_is_not_undefined(self):
        self.ledger["questions"][7]["solutions"] = None
        with self.assertRaisesRegex(ValueError, "Survey.*solutions"):
            check.verify_ledger(self.ledger, self.observations["observations"])

    def test_timeline_question_mapping_cannot_reuse_one_id(self):
        self.seed["extras"]["questionIds"][1] = self.seed["extras"]["questionIds"][0]
        refresh_seed_hashes(self.seed, self.imported)
        with self.assertRaisesRegex(ValueError, "timeline mapping"):
            check.verify_seed(self.seed, self.imported)

    def test_missing_question_cannot_qualify_body_completed_true(self):
        self.observations["observations"].pop()
        with self.assertRaisesRegex(ValueError, "question inventory"):
            check.verify_observations(self.observations, "chromium", self.imported)

    def test_zero_opacity_ancestor_is_rejected(self):
        self.observations["observations"][0]["displayFrame"]["headingPaint"]["opacity"] = 0
        with self.assertRaisesRegex(ValueError, "Effective paint"):
            check.verify_observations(self.observations, "chromium", self.imported)

    def test_positive_card_does_not_allow_zero_result_wrapper(self):
        self.observations["observations"][0]["displayFrame"]["cards"][0]["paint"]["layer"]["width"] = 0
        with self.assertRaisesRegex(ValueError, "Effective paint"):
            check.verify_observations(self.observations, "chromium", self.imported)

    def test_thin_result_track_is_not_full_card(self):
        value = frame(0)
        value["cards"][0]["paint"]["layer"]["height"] = 3
        with self.assertRaisesRegex(ValueError, "Thin/zero"):
            check.result_frame(value, 0, complete=True)

    def test_zero_percent_inner_fill_can_have_zero_width(self):
        value = frame(0)
        self.assertEqual(check.percentages(0)[1], 0)
        value["cards"][1]["paint"]["fill"].update(width=0, presented=False)
        check.result_frame(value, 0, complete=True)

    def test_score_window_uses_javascript_rounding_at_half(self):
        low, high = check.score_window({"votingStartsAt": 100000, "clickStartedAt": 100012.5, "acceptedObservedAt": 100012.5})
        self.assertEqual((low, high), (1000, 1000))

    def test_consistent_live_and_ledger_inflation_outside_window_is_rejected(self):
        row = self.observations["observations"][0]
        row["deltas"][0] = 1000
        row["totals"][0] = 1000
        with self.assertRaisesRegex(ValueError, "independent vote window"):
            check.verify_observations(self.observations, "chromium", self.imported)

    def test_no_visible_change_before_pointer_is_rejected(self):
        value = pause_record()
        value["beforePointer"]["cards"][0]["percentage"] = value["firstVisiblePartial"]["cards"][0]["percentage"]
        with self.assertRaisesRegex(ValueError, "visible changing percentage"):
            check.verify_pause(value)

    def test_reloaded_percentage_drift_is_rejected(self):
        value = pause_record()
        value["held"]["cards"][0]["percentage"] = "21%"
        with self.assertRaisesRegex(ValueError, "Reload freeze"):
            check.verify_pause(value)

    def test_paused_clock_must_match_actual_server_elapsed(self):
        value = pause_record()
        value["hostPaused"]["clocks"][0]["currentTime"] = 1100
        with self.assertRaisesRegex(ValueError, "Pause alignment"):
            check.verify_pause(value)

    def test_original_3000_and_2000_reveal_intervals_remain_separate(self):
        self.observations["observations"][0]["revealFrames"][1]["clocks"][0]["currentTime"] = 5000
        with self.assertRaisesRegex(ValueError, "two-second verdict"):
            check.verify_observations(self.observations, "chromium", self.imported)

    def test_early_correctness_cue_is_rejected(self):
        self.observations["observations"][0]["revealFrames"][0]["cards"][2]["classes"] = ["is-correct"]
        with self.assertRaisesRegex(ValueError, "Early verdict"):
            check.verify_observations(self.observations, "chromium", self.imported)

    def test_survey_cannot_acquire_personal_points_or_correctness(self):
        self.ledger["questions"][7]["playerAnswers"][0]["correct"] = False
        with self.assertRaisesRegex(ValueError, "Survey has"):
            check.verify_ledger(self.ledger, self.observations["observations"])

    def test_missing_persisted_vote_is_rejected(self):
        self.ledger["questions"][0]["playerAnswers"].pop()
        with self.assertRaisesRegex(ValueError, "persisted votes"):
            check.verify_ledger(self.ledger, self.observations["observations"])

    def test_crowd_favourite_does_not_replace_correct_quiz_answer(self):
        self.ledger["questions"][0]["solutions"] = [0]
        with self.assertRaisesRegex(ValueError, "Correct answer"):
            check.verify_ledger(self.ledger, self.observations["observations"])

    def test_wrong_native_wait_cannot_bind_score_window(self):
        event = next(x for x in self.observations["playerWires"][0] if x["name"] == "WAIT")
        event["observedAt"] += 1
        with self.assertRaisesRegex(ValueError, "actual WAIT"):
            check.verify_wires(self.observations, self.seed)

    def test_missing_actual_pause_state_is_rejected(self):
        self.observations["hostWire"] = [x for x in self.observations["hostWire"] if x["data"].get("pause", {}).get("paused") is not True]
        with self.assertRaisesRegex(ValueError, "state acknowledgement"):
            check.verify_wires(self.observations, self.seed)

    def test_wrong_wire_audience_count_is_rejected(self):
        event = next(x for x in self.observations["hostWire"] if x["name"] == "SHOW_RESPONSES")
        event["data"]["responses"]["0"] = 1
        with self.assertRaisesRegex(ValueError, "audience result"):
            check.verify_wires(self.observations, self.seed)

    def test_final_ranking_must_match_all_live_awards(self):
        self.ledger["players"][0]["points"] += 1
        with self.assertRaisesRegex(ValueError, "Final scores"):
            check.verify_ledger(self.ledger, self.observations["observations"])


class EvidenceControls(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def trace(self, members):
        path = self.root / "trace.zip"
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_STORED) as archive:
            for name, data in members:
                archive.writestr(name, data)
        return path

    def test_nonempty_trace_with_crc_is_structurally_admitted(self):
        path = self.trace([("test.trace", b'{"type":"synthetic-event"}\n')])
        self.assertGreater(check.verify_trace(path), 0)

    def test_empty_named_trace_is_rejected(self):
        path = self.trace([("test.trace", b"")])
        with self.assertRaisesRegex(ValueError, "Nonempty original trace"):
            check.verify_trace(path)

    def test_trace_crc_corruption_is_rejected(self):
        path = self.trace([("test.trace", b"unique trace body")])
        raw = path.read_bytes()
        path.write_bytes(raw.replace(b"unique trace body", b"Unique trace body", 1))
        with self.assertRaises(zipfile.BadZipFile):
            check.verify_trace(path)

    def test_trace_traversal_is_rejected(self):
        path = self.trace([("../test.trace", b"event")])
        with self.assertRaises(ValueError):
            check.verify_trace(path)

    def test_trace_expansion_limit_is_enforced_before_reading(self):
        path = self.trace([("test.trace", b"x" * 65)])
        with patch.object(check, "MAX_TRACE", 64), self.assertRaisesRegex(ValueError, "bound|cap"):
            check.verify_trace(path)

    def test_png_viewports_are_role_specific_not_public_preview_1440(self):
        for dimensions in ((1280, 720), (1920, 1080), (1194, 834)):
            check.verify_school_png(png(dimensions), dimensions)
        with self.assertRaisesRegex(ValueError, "viewport changed"):
            check.verify_school_png(png((1440, 1000)), (1280, 720))

    def test_png_crc_and_missing_end_are_rejected(self):
        data = png()
        broken = bytearray(data)
        broken[30] ^= 1
        with self.assertRaisesRegex(ValueError, "CRC"):
            check.verify_school_png(bytes(broken), (1280, 720))
        with self.assertRaisesRegex(ValueError, "end marker"):
            check.verify_school_png(data[:-12], (1280, 720))

    def test_attachment_cannot_escape_or_alias_private_root(self):
        outside = self.root / "outside"
        outside.write_bytes(b"{}")
        evidence = self.root / "evidence"
        evidence.mkdir()
        (evidence / "alias.json").symlink_to(outside)
        with self.assertRaisesRegex(ValueError, "Symlink"):
            check.attachment_bytes({"path": str(evidence / "alias.json")}, evidence, 100)
        with self.assertRaisesRegex(ValueError, "escapes"):
            check.attachment_bytes({"path": str(outside)}, evidence, 100)

    def test_attachment_cannot_claim_two_storage_forms(self):
        with self.assertRaisesRegex(ValueError, "Ambiguous"):
            check.attachment_bytes({"path": str(self.root / "x"), "body": base64.b64encode(b"{}").decode()}, self.root, 100)

    def test_config_archive_retains_seed_exactly(self):
        config = self.root / "config"
        config.mkdir()
        (config / "school-seed.json").write_bytes(b'{"synthetic":true}\n')
        row = producer.archive_config(config, self.root / "config.tar.gz", self.root)
        self.assertEqual(check.verify_config_archive(row, self.root, ("school-seed.json",))["school-seed.json"], b'{"synthetic":true}\n')
        row["inventory"][0]["sha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "hash differs"):
            check.verify_config_archive(row, self.root)

    def test_config_symlink_is_refused_without_removing_original(self):
        config = self.root / "config"
        config.mkdir()
        (config / "alias").symlink_to("/dev/null")
        with self.assertRaisesRegex(ValueError, "symlink"):
            producer.archive_config(config, self.root / "config.tar.gz", self.root, remove=True)
        self.assertTrue(config.is_dir())

    def test_build_inventory_detects_changed_generated_bytes(self):
        dist = self.root / "dist"
        dist.mkdir()
        (dist / "index.html").write_text("<html>synthetic build</html>")
        sources = {"synthetic": {"sha256": "a" * 64}}
        prepared = {"distInitiallyAbsent": True, "sources": sources}
        build = {"buildStepOutcome": "success", "candidate": "b" * 40, "sourceBefore": sources, "sourceAfter": sources,
                 "argv": list(check.BUILD_ARGV), "cwd": str(self.root), "siteEnabled": "false", "inventory": check.build_inventory(dist)}
        check.verify_build(build, prepared, self.root, "b" * 40, dist)
        (dist / "index.html").write_text("<html>changed build</html>")
        with self.assertRaisesRegex(ValueError, "build not retained"):
            check.verify_build(build, prepared, self.root, "b" * 40, dist)


class SchoolReportControls(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.seed, self.imported, self.report = school_report_fixture(self.root)

    def executions(self):
        return self.report["suites"][0]["specs"][0]["tests"]

    def verify(self, command=None):
        return check.verify_school_report(self.report, self.root, self.imported, self.seed, command)

    def test_complete_synthetic_pair_is_admitted_only_as_record_validation(self):
        self.assertEqual(self.verify()["schoolCases"], 2)

    def test_setup_error_cannot_qualify_empty_original_report(self):
        self.report["errors"] = [{"message": "actual setup failed"}]
        with self.assertRaisesRegex(ValueError, "pair did not pass"):
            self.verify()

    def test_one_engine_cannot_substitute_for_both(self):
        self.executions()[1]["projectName"] = "chromium"
        with self.assertRaisesRegex(ValueError, "identities"):
            self.verify()

    def test_retry_is_rejected_despite_expected_summary(self):
        self.executions()[0]["results"][0]["retry"] = 1
        with self.assertRaisesRegex(ValueError, "original attempt failed"):
            self.verify()

    def test_case_deadline_increase_is_rejected(self):
        self.executions()[0]["timeout"] = 200000
        with self.assertRaisesRegex(ValueError, "deadline changed"):
            self.verify()

    def test_missing_original_question_png_is_rejected(self):
        result = self.executions()[0]["results"][0]
        result["attachments"] = [x for x in result["attachments"] if x["name"] != "school-8-reflection"]
        with self.assertRaisesRegex(ValueError, "attachment missing"):
            self.verify()

    def test_shared_trace_path_cannot_qualify_two_engines(self):
        traces = [next(x for x in row["results"][0]["attachments"] if x["name"] == "trace") for row in self.executions()]
        traces[1]["path"] = traces[0]["path"]
        with self.assertRaisesRegex(ValueError, "Trace reused"):
            self.verify()

    def test_copied_trace_bytes_under_new_name_are_rejected(self):
        traces = [next(x for x in row["results"][0]["attachments"] if x["name"] == "trace") for row in self.executions()]
        Path(traces[1]["path"]).write_bytes(Path(traces[0]["path"]).read_bytes())
        with self.assertRaisesRegex(ValueError, "Trace reused"):
            self.verify()

    def test_report_cannot_precede_actual_browser_command(self):
        command = {"startedAt": "2026-12-07T00:00:03Z", "finishedAt": "2026-12-07T00:00:05Z"}
        with self.assertRaisesRegex(ValueError, "outside.*command interval"):
            self.verify(command)

    def test_matching_actual_interval_is_admitted(self):
        self.verify({"startedAt": "2026-12-07T00:00:00Z", "finishedAt": "2026-12-07T00:00:03Z"})


class CommandOutcomeControls(unittest.TestCase):
    def failure(self, phase="school-command", exit_code=7):
        with self.assertRaises(ValueError) as caught:
            check.require_command_exit(False, phase, exit_code)
        self.assertIs(type(caught.exception), ValueError)
        self.assertEqual(caught.exception.args, ("Command phase failed",))
        return caught.exception

    def outer(self, verifier, failure=None):
        with tempfile.TemporaryDirectory() as temporary:
            repository = Path(temporary).resolve()
            output = repository / check.OUTPUT
            output.mkdir(parents=True, mode=0o700)
            put(output / "owner.json", {"syntheticSerializationOnly": True})
            dist = repository / "packages/web/dist"
            candidate = "b" * 40
            module = check if verifier else producer
            operation = "verify_all" if verifier else "continue_school"
            argv = ["synthetic-school-reporting", "verify" if verifier else "continue",
                    "--repo-root", str(repository), "--candidate", candidate,
                    "--output", str(output), "--dist", str(dist)]
            stdout = io.StringIO()
            prior_umask = os.umask(0o077)
            try:
                with patch.object(module, operation, side_effect=failure,
                                  return_value={"syntheticSerializationOnly": True} if verifier else None) as work, \
                        patch.object(sys, "argv", argv), patch.object(sys, "stdout", stdout):
                    with self.assertRaises(SystemExit) as stopped:
                        module.main()
                work.assert_called_once_with(repository, candidate, output, dist)
                paths = list(output.glob("verification.json" if verifier else "continue-error-*.json"))
                records = [json.loads(path.read_text()) for path in paths]
                self.assertEqual(len(paths), 1 if verifier or failure is not None else 0)
                for path in paths:
                    self.assertEqual(path.stat().st_mode & 0o7777, 0o600)
                if records:
                    self.assertEqual(json.loads(stdout.getvalue()), records[0])
                else:
                    self.assertEqual(stdout.getvalue(), "")
                return stopped.exception.code, records
            finally:
                os.umask(prior_umask)

    def test_known_phase_command_failure_keeps_actual_rejection_and_private_records(self):
        with tempfile.TemporaryDirectory() as temporary:
            repository = Path(temporary).resolve()
            directory = repository / "evidence/ownership-positive"
            _, _, command = unit_fixture(directory, repository, phase="ownership-positive")
            self.assertEqual(check.verify_command(directory, directory.parent, command["argv"], repository, 10), command)
            private = "SYNTHETIC_PRIVATE_CUSTOMER_LOG"
            (directory / "stdout").write_text(private)
            command["stdout"] = check.file_record(directory / "stdout", directory.parent)
            command["exit"] = 7
            put(directory / "command.json", command)
            with self.assertRaises(ValueError) as caught:
                check.verify_command(directory, directory.parent, command["argv"], repository, 10)
            self.assertIs(type(caught.exception), ValueError)
            self.assertEqual(caught.exception.args, ("Command phase failed",))
            outcome = check.command_failure_outcome(caught.exception)
            self.assertEqual(outcome, {"commandOutcome": {"phase": "ownership-positive", "exitCode": 7,
                                                         "classification": "EXIT_MISMATCH"}})
            public = json.dumps(outcome)
            for forbidden in (private, str(repository), command["argv"][0], "stdout", "stderr", "argv", "cwd"):
                self.assertNotIn(forbidden, public)
            self.assertEqual(json.loads((directory / "command.json").read_text()), command)
            self.assertEqual((directory / "stdout").read_text(), private)

    def test_public_projection_omits_unowned_and_hostile_metadata_without_hooks(self):
        class Hostile:
            __hash__ = object.__hash__

            def __getattribute__(self, name):
                raise AssertionError("Metadata attribute hook invoked")

            def __str__(self):
                raise AssertionError("Metadata string hook invoked")

            def __eq__(self, other):
                raise AssertionError("Metadata equality hook invoked")

            def __int__(self):
                raise AssertionError("Metadata integer hook invoked")

        class HostileError(ValueError):
            def __getattribute__(self, name):
                raise AssertionError("Exception attribute hook invoked")

            def __str__(self):
                raise AssertionError("Exception string hook invoked")

        class StringSubclass(str):
            def __eq__(self, other):
                raise AssertionError("String subclass equality invoked")

        class IntegerSubclass(int):
            def __le__(self, other):
                raise AssertionError("Integer subclass comparison invoked")

        class TupleSubclass(tuple):
            def __len__(self):
                raise AssertionError("Tuple subclass length invoked")

        class DictionarySubclass(dict):
            def __len__(self):
                raise AssertionError("Dictionary subclass length invoked")

        valid = self.failure()
        token = object.__getattribute__(valid, "__dict__")["_school_command_outcome"][0]
        hostile = Hostile()
        private = "SYNTHETIC_PRIVATE_PATH_OR_CUSTOMER"
        invalid = [ValueError(private), RuntimeError(private), OSError(13, private), HostileError(private)]
        for metadata in (
            (object(), "school-command", 7), (hostile, "school-command", 7),
            [token, "school-command", 7], (token, "school-command"), (token, "school-command", 7, private),
            TupleSubclass((token, "school-command", 7)), (token, private, 7), (token, hostile, 7),
            (token, StringSubclass("school-command"), 7), (token, "school-command", True),
            (token, "school-command", IntegerSubclass(7)), (token, "school-command", hostile),
        ):
            error = ValueError(private)
            error._school_command_outcome = metadata
            invalid.append(error)
        wrong_key = ValueError(private)
        wrong_key.__dict__[hostile] = (token, "school-command", 7)
        invalid.append(wrong_key)
        extra = self.failure()
        extra.private = private
        invalid.append(extra)
        dictionary_subclass = ValueError(private)
        dictionary_subclass.__dict__ = DictionarySubclass({"_school_command_outcome": (token, "school-command", 7)})
        invalid.append(dictionary_subclass)
        for index, error in enumerate(invalid):
            with self.subTest(index=index):
                self.assertEqual(check.command_failure_outcome(error), {})

    def test_numeric_projection_bounds_do_not_turn_failure_into_acceptance(self):
        self.assertIsNone(check.require_command_exit(True, "school-command", 0))
        for exit_code in (-255, -9, 7, 255):
            with self.subTest(exit_code=exit_code):
                error = self.failure(exit_code=exit_code)
                self.assertEqual(check.command_failure_outcome(error),
                                 {"commandOutcome": {"phase": "school-command", "exitCode": exit_code,
                                                     "classification": "EXIT_MISMATCH"}})
        for exit_code in (-256, 256, None, "7", 7.0, False):
            with self.subTest(exit_code=exit_code):
                error = self.failure(exit_code=exit_code)
                self.assertEqual(check.command_failure_outcome(error), {})

    def test_producer_public_serializer_preserves_failure_success_and_unrelated_errors(self):
        code, records = self.outer(False, self.failure())
        self.assertEqual(code, 1)
        self.assertEqual(records[0]["phase"], "continue")
        self.assertEqual(records[0]["status"], "BLOCKED")
        self.assertEqual(records[0]["errorType"], "ValueError")
        self.assertEqual(records[0]["error"], "Command phase failed")
        self.assertEqual(records[0]["commandOutcome"],
                         {"phase": "school-command", "exitCode": 7, "classification": "EXIT_MISMATCH"})
        code, records = self.outer(False, ValueError("Unrelated synthetic failure"))
        self.assertEqual(code, 1)
        self.assertEqual(records[0]["status"], "BLOCKED")
        self.assertEqual(records[0]["error"], "Unrelated synthetic failure")
        self.assertNotIn("commandOutcome", records[0])
        code, records = self.outer(False)
        self.assertEqual(code, 0)
        self.assertEqual(records, [])

    def test_verifier_public_serializer_preserves_failure_success_and_unrelated_errors(self):
        code, records = self.outer(True, self.failure())
        self.assertEqual(code, 1)
        self.assertEqual(records[0]["status"], "INCOMPLETE")
        self.assertEqual(records[0]["errorType"], "ValueError")
        self.assertEqual(records[0]["error"], "Command phase failed")
        self.assertEqual(records[0]["commandOutcome"],
                         {"phase": "school-command", "exitCode": 7, "classification": "EXIT_MISMATCH"})
        code, records = self.outer(True, ValueError("Unrelated synthetic failure"))
        self.assertEqual(code, 1)
        self.assertEqual(records[0]["status"], "INCOMPLETE")
        self.assertEqual(records[0]["error"], "Unrelated synthetic failure")
        self.assertNotIn("commandOutcome", records[0])
        code, records = self.outer(True)
        self.assertEqual(code, 0)
        self.assertEqual(records, [{"status": "QUALIFIED", "syntheticSerializationOnly": True}])


class PassiveTimelineCarrierControls(unittest.TestCase):
    def setUp(self):
        self.seed, self.imported, self.observations, self.ledger = school_fixture()

    def test_producer_null_lobby_and_finished_steps_keep_the_complete_journey(self):
        wires = [self.observations["hostWire"], self.observations["spectatorWire"],
                 *self.observations["playerWires"]]
        for wire in wires:
            wire.insert(0, {"name": "extensions:state", "observedAt": 99999,
                            "data": {"phase": "lobby", "extras": {"activeTimelineStep": None}}})
            finished = next(event for event in wire if event["name"] == "extensions:state" and
                            event["data"].get("phase") == "finished")
            finished["data"]["extras"] = {"activeTimelineStep": None}
        check.verify_wires(self.observations, self.seed)

    def test_missing_optional_timeline_fields_keep_existing_semantics(self):
        for data in ({"phase": "lobby"}, {"phase": "responses", "extras": {}},
                     {"phase": "lobby", "extras": {"activeTimelineStep": {}}}):
            with self.subTest(data=data):
                observations = copy.deepcopy(self.observations)
                observations["hostWire"].insert(0, {"name": "extensions:state",
                                                    "observedAt": 99999, "data": data})
                check.verify_wires(observations, self.seed)

    def test_null_boundary_step_cannot_replace_a_required_timeline_identity(self):
        first = self.observations["hostWire"][0]
        self.assertEqual(first["data"]["extras"]["activeTimelineStep"]["id"],
                         self.seed["extras"]["timeline"][0]["id"])
        first["data"]["extras"]["activeTimelineStep"] = None
        with self.assertRaisesRegex(ValueError, "Original twelve-step journey not observed"):
            check.verify_wires(self.observations, self.seed)

    def test_transient_responses_phase_null_step_keeps_the_complete_journey(self):
        wire = self.observations["hostWire"]
        finished_index = next(index for index, event in enumerate(wire)
                              if event["name"] == "extensions:state" and
                              event["data"].get("phase") == "finished")
        wire.insert(finished_index, {"name": "extensions:state", "observedAt": 459999,
                                     "data": {"phase": "responses",
                                              "questionId": self.seed["extras"]["questionIds"][-1],
                                              "extras": {"activeTimelineStep": None}}})
        check.verify_wires(self.observations, self.seed)

    def test_null_and_malformed_extras_are_rejected_without_coercion(self):
        for extras in (None, [], False, 0, "malformed"):
            with self.subTest(extras=extras):
                observations = copy.deepcopy(self.observations)
                observations["hostWire"].insert(0, {"name": "extensions:state", "observedAt": 99999,
                                                    "data": {"phase": "lobby", "extras": extras}})
                with self.assertRaisesRegex(ValueError, "Passive state extras must be an object"):
                    check.verify_wires(observations, self.seed)

    def test_malformed_nonnull_timeline_steps_are_rejected_without_coercion(self):
        for step in ([], False, 0, "malformed"):
            with self.subTest(step=step):
                observations = copy.deepcopy(self.observations)
                observations["hostWire"].insert(0, {"name": "extensions:state", "observedAt": 99999,
                                                    "data": {"phase": "lobby", "extras": {"activeTimelineStep": step}}})
                with self.assertRaisesRegex(ValueError, "Passive timeline step must be an object"):
                    check.verify_wires(observations, self.seed)


if __name__ == "__main__":
    unittest.main()
