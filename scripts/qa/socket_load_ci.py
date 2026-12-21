#!/usr/bin/env python3
"""Run and verify the original isolated Socket.IO 20/250 functional probes.

This is not a latency SLA, rendered-browser, paid-tier or provider-capacity gate.
The existing driver owns the original Hono/Game/Socket.IO server and all clocks.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime, timedelta, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
DRIVER = "scripts/qa/socket_load.mjs"
MUTATION_TARGET = "packages/socket/src/services/game/round-manager.ts"
STARTUP_HELPER = "scripts/qa/socket_load_startup.mjs"
SOURCES = (
    "packages/socket/src/app.ts",
    "packages/socket/src/services/game/index.ts",
    MUTATION_TARGET,
    "packages/socket/src/services/activity-store.ts",
    "extensions/src/server/game/audience.ts",
    "extensions/qa/site-fixture-server.ts",
    STARTUP_HELPER,
)
PHASES = (
    "startup",
    "warmup",
    "create-rooms",
    "join-ramp",
    "start-rooms",
    "answer-burst-1",
    "reconnect-after-score",
    "advance-second-question",
    "answer-burst-2",
    "finish-and-persist",
)
CONFIG = {
    "accountsEnabled": False,
    "billingEnabled": False,
    "activityEnabled": True,
    "gameSpeed": 1,
    "apiPort": 39532,
    "joinConcurrency": 10,
}


class GateError(ValueError):
    """A missing, mismatched or failed original observation cannot pass."""


def require(condition, message):
    if not condition:
        raise GateError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def stamp():
    return datetime.now(timezone.utc).isoformat()


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")


def number(value, label, minimum=0):
    require(
        type(value) in (int, float) and math.isfinite(value) and value >= minimum,
        f"{label}: expected a finite number >= {minimum}",
    )
    return value


def ordered_stats(value, count, label):
    require(isinstance(value, dict), f"{label}: missing metrics")
    require(value.get("count") == count and count > 0, f"{label}: wrong sample count")
    values = [number(value.get(k), f"{label}.{k}") for k in ("p50", "p95", "p99", "max")]
    require(values == sorted(values), f"{label}: non-monotonic percentiles")
    return value


def iso(value, label):
    try:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (TypeError, AttributeError, ValueError) as error:
        raise GateError(f"{label}: invalid timestamp") from error
    require(result.tzinfo is not None, f"{label}: timezone required")
    return result


def git(*args, root=ROOT):
    return subprocess.check_output(["git", *args], cwd=root, text=True).strip()


def source_contract(candidate, root=ROOT):
    require(re.fullmatch(r"[0-9a-f]{40}", candidate) is not None, "Full candidate SHA required")
    require(git("rev-parse", f"{candidate}^{{commit}}", root=root) == candidate, "Candidate is not a commit")

    def blob_hash(path):
        return digest(subprocess.check_output(["git", "show", f"{candidate}:{path}"], cwd=root))

    return {path: blob_hash(path) for path in SOURCES}, blob_hash(DRIVER)


def read_metrics(path):
    require(path.is_file(), "Missing original server-metrics.ndjson")
    try:
        rows = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
    except (ValueError, OSError) as error:
        raise GateError("Unreadable original server metrics") from error
    require(rows, "Empty original server metrics")
    return rows


def verify_receipt(receipt, metrics, count, candidate, sources, harness_hash):
    require(count in (20, 250), "Only reviewed legacy20/250 total-client probes are supported")
    return _verify_protocol(receipt, metrics, count, candidate, sources, harness_hash, 2, count // 2, 1)


def verify_fixture_startup(receipt, sources):
    # Preserved old-source reports remain verifiable. Every current run/verify
    # source_contract includes STARTUP_HELPER; receipt fields cannot opt out.
    if STARTUP_HELPER not in sources:
        require(receipt.get("config") == CONFIG, "Original isolated fixture configuration differs")
        require("startupBinding" not in receipt, "Old source cannot claim new IPC readiness")
        return None

    binding = receipt.get("startupBinding")
    require(isinstance(binding, dict), "Missing owned-child startup binding")
    require(set(binding) == {
        "protocolVersion", "transport", "requestedHost", "requestedPort",
        "spawnedChildPid", "reportedChildPid", "boundHost", "boundPort",
        "challengeSha256", "receivedChallengeSha256", "origin", "beganAt",
        "readyReceivedAt", "budgetMs", "healthVerifiedAt", "elapsedMs",
    }, "Unexpected startup binding fields")
    require(type(binding.get("protocolVersion")) is int and binding["protocolVersion"] == 1 and binding.get("transport") == "owned-child-ipc", "Wrong startup protocol")
    require(binding.get("requestedHost") == "127.0.0.1" and type(binding.get("requestedPort")) is int and binding["requestedPort"] == 0, "Child must request loopback kernel port zero")
    port = binding.get("boundPort")
    require(type(port) is int and 0 < port <= 65535 and binding.get("boundHost") == "127.0.0.1", "Invalid child bound loopback endpoint")
    require(binding.get("origin") == f"http://127.0.0.1:{port}", "Startup origin does not match child endpoint")
    config = receipt.get("config")
    require(isinstance(config, dict) and type(config.get("apiPort")) is int and config == {**CONFIG, "apiPort": port}, "Original fixture config or actual bound port differs")
    pid = binding.get("spawnedChildPid")
    require(type(pid) is int and pid > 0 and type(binding.get("reportedChildPid")) is int and binding["reportedChildPid"] == pid, "Readiness is not bound to the spawned child PID")
    challenge = binding.get("challengeSha256")
    require(isinstance(challenge, str) and re.fullmatch(r"[0-9a-f]{64}", challenge) is not None, "Missing startup challenge digest")
    require(binding.get("receivedChallengeSha256") == challenge, "Readiness challenge differs")
    require(type(binding.get("budgetMs")) is int and binding["budgetMs"] == 60000, "Original startup budget differs")
    began = iso(binding.get("beganAt"), "startup beganAt")
    ready = iso(binding.get("readyReceivedAt"), "startup readyReceivedAt")
    healthy = iso(binding.get("healthVerifiedAt"), "startup healthVerifiedAt")
    require(began <= ready <= healthy, "Startup readiness/health order differs")
    elapsed = binding.get("elapsedMs")
    require(type(elapsed) is int and 0 <= elapsed < 60000, "Startup exceeded original60s budget")
    require(healthy - began == timedelta(milliseconds=elapsed), "Startup elapsed and timestamp evidence differ")
    checkpoints = {row.get("phase"): row.get("at") for row in receipt.get("checkpoints", [])}
    require(iso(checkpoints.get("startup"), "startup checkpoint") <= began, "Startup binding precedes original phase")
    require(healthy <= iso(checkpoints.get("warmup"), "warmup checkpoint"), "Health was not verified before warmup")
    return pid


def _verify_protocol(receipt, metrics, count, candidate, sources, harness_hash, room_count, seats_per_room, schema_version):
    require(isinstance(receipt, dict), "Receipt must be an object")
    require(receipt.get("schemaVersion") == schema_version, "Unsupported receipt schema")
    require(receipt.get("status") == "PASS", "Original driver did not PASS")
    require(receipt.get("candidate", {}).get("commit") == candidate, "Wrong candidate SHA")
    require(receipt.get("sourceSha256") == sources, "Original source digests differ")
    require(receipt.get("harnessSha256") == harness_hash, "Original driver digest differs")
    require(receipt.get("productionAcceptance") is False, "Scope must exclude production acceptance")
    startup_pid = verify_fixture_startup(receipt, sources)
    require(receipt.get("targetParticipants") == count, "Wrong requested participant count")
    require(receipt.get("actualParticipants") == count, "Missing actual participants")
    require(receipt.get("targetRooms") == room_count, "Original room scope differs")
    require(
        receipt.get("maximumSimultaneousSocketConnectionsIncludingManagers") == count + room_count,
        "All original participants and managers were not simultaneously connected",
    )
    require(receipt.get("reconnects") == math.ceil(count / 10), "Wrong actual reconnect count")
    require(receipt.get("errors") == [], "Original server reported game/reset errors")

    checkpoints = receipt.get("checkpoints", [])
    require([row.get("phase") for row in checkpoints] == list(PHASES), "Missing or reordered original phases")
    dates = [iso(receipt.get("startedAt"), "startedAt")]
    dates += [iso(row.get("at"), row["phase"]) for row in checkpoints]
    dates += [iso(receipt.get("completedAt"), "completedAt")]
    require(dates == sorted(dates), "Original phase timestamps are not ordered")
    require(dates[-1] > dates[0], "Original execution has no elapsed time")
    ordered_stats(receipt.get("joinMs"), count, "joins")

    rounds = receipt.get("answerRounds", [])
    require(len(rounds) == 2, "Two complete answer rounds are required")
    for index, row in enumerate(rounds, 1):
        require(row.get("round") == index, "Wrong answer round identity")
        require(row.get("accepted") == count, "Missing accepted answers")
        require(row.get("duplicateRejections") == count, "Missing duplicate refusals")
        ordered_stats(row.get("ackIncludingDuplicateMs"), count, f"round{index}.ACK+duplicate")
        number(row.get("burstAndResultFanoutMs"), f"round{index}.burstAndResultFanoutMs")

    participants = receipt.get("participants", [])
    require(len(participants) == count, "Wrong participant receipt denominator")
    expected_keys = {(room, index) for room in range(room_count) for index in range(seats_per_room)}
    actual_keys = [(row.get("roomIndex"), row.get("index")) for row in participants]
    require(set(actual_keys) == expected_keys and len(set(actual_keys)) == count, "Missing or duplicate participant identities")
    for row in participants:
        room, index = row["roomIndex"], row["index"]
        name = f"TQL {room} {index:03d}"
        final = 500 if index % 2 == 0 else 700
        require(row.get("username") == name, "Participant room/name isolation differs")
        require(row.get("finalStatus") == "FINISHED", f"{name}: missing native finish")
        require(row.get("finalExpectedPoints") == final, f"{name}: independent expected score differs")
        require(len(row.get("accepted", [])) == 2, f"{name}: missing per-round ACKs")
        require(all(a.get("accepted") is True for a in row["accepted"]), f"{name}: answer was not accepted")
        require(len(row.get("duplicates", [])) == 2, f"{name}: missing per-round duplicate responses")
        require(
            all(a.get("accepted") is False and a.get("reason") in ("duplicate_answer", "not_accepting_answers") for a in row["duplicates"]),
            f"{name}: duplicate was not refused",
        )
        results = row.get("resultPoints", [])
        require(len(results) == 2, f"{name}: missing original personal results")
        for question, result in enumerate(results):
            correct = (question == 0) == (index % 2 == 0)
            points = (500 if question == 0 else 700) if correct else 0
            require(result.get("correct") is correct, f"{name}: wrong personal correctness")
            require(result.get("points") == points, f"{name}: wrong personal question score")
            require(result.get("myPoints") == (points if question == 0 else final), f"{name}: wrong personal cumulative score")

    ledgers = receipt.get("resultLedgers", [])
    require(len(ledgers) == room_count, "One durable original result ledger per room is required")
    require(len({row.get("id") for row in ledgers}) == room_count and all(row.get("id") for row in ledgers), "Duplicate/missing durable result identity")
    require(len({row.get("quizId") for row in ledgers}) == room_count and all(row.get("quizId") for row in ledgers), "Duplicate/missing saved-quiz identity")
    by_subject = {row.get("subject"): row for row in ledgers}
    require(set(by_subject) == {f"SYNTHETIC TQL load room {room}" for room in range(room_count)}, "Wrong durable room subjects")
    for room in range(room_count):
        ledger = by_subject[f"SYNTHETIC TQL load room {room}"]
        require(ledger.get("gameMode") == "quiz", "Wrong original game mode")
        expected_names = {f"TQL {room} {index:03d}" for index in range(seats_per_room)}
        players = ledger.get("players", [])
        require(len(players) == seats_per_room, "Wrong durable roster count")
        require({p.get("username") for p in players} == expected_names, "Cross-room or duplicate durable roster")
        for player in players:
            index = int(player["username"].split()[-1])
            require(player.get("points") == (500 if index % 2 == 0 else 700), "Wrong durable cumulative score")
        questions = ledger.get("questions", [])
        require(len(questions) == 2, "Wrong durable question count")
        for question_index, question in enumerate(questions):
            answers = question.get("playerAnswers", [])
            require(question.get("playerAnswersCount") == seats_per_room and len(answers) == seats_per_room, "Wrong durable answer count")
            require({a.get("playerName") for a in answers} == expected_names, "Missing/duplicate/cross-room durable answer")
            for answer in answers:
                index = int(answer["playerName"].split()[-1])
                correct = (question_index == 0) == (index % 2 == 0)
                points = (500 if question_index == 0 else 700) if correct else 0
                solution = 50 if question_index == 0 else 25
                require(answer.get("correct") is correct, "Wrong durable correctness")
                require(answer.get("points") == points, "Wrong durable question score")
                require(answer.get("answerIds") == [solution if correct else 0], "Wrong durable submitted answer")

    health = receipt.get("health", [])
    require(health and all(row.get("ok") is True for row in health), "Missing or failed live HTTP health observations")
    require(receipt.get("httpHealthFailures") == 0, "Original HTTP health failed")
    ordered_stats(receipt.get("httpHealthLatencyMs"), len(health), "HTTP health")
    for row in health:
        require(row.get("phase") in PHASES, "Unknown health phase")
        number(row.get("durationMs"), "HTTP duration")
    require(metrics, "Missing original metric rows")
    active = [row for row in metrics if row.get("phase") not in ("startup", "warmup")]
    require(active, "Missing active original metric rows")
    resources = receipt.get("serverResources", {})
    require(resources.get("samples") == len(metrics), "Original metrics denominator differs")
    require(resources.get("activeSamples") == len(active), "Active metrics denominator differs")
    phases = defaultdict(list)
    for row in metrics:
        if startup_pid is not None:
            require(type(row.get("pid")) is int and row["pid"] == startup_pid, "Original monitor PID differs from authenticated child")
        require(row.get("phase") in PHASES, "Unknown original metric phase")
        iso(row.get("at"), "metric timestamp")
        number(row.get("elapsedMs"), "metric interval", minimum=0.001)
        number(row.get("cpuMs"), "metric CPU")
        delay = row.get("eventLoopDelayMs", {})
        for key in ("p50", "p95", "p99", "max"):
            number(delay.get(key), f"event-loop.{key}")
        require(len(row.get("loadavg", [])) == 3, "Missing shared-host load")
        for load in row["loadavg"]:
            number(load, "host load")
        phases[row["phase"]].append(row)
    require(math.isclose(resources.get("largestEventLoopDelayMs", -1), max(row["eventLoopDelayMs"]["max"] for row in active), abs_tol=1e-6), "Original event-loop aggregate differs")
    require(math.isclose(resources.get("activeCpuMs", -1), sum(row["cpuMs"] for row in active), abs_tol=1e-6), "Original CPU aggregate differs")
    require(resources.get("maxRssBytes") == max(row["memory"]["rss"] for row in active), "Original memory aggregate differs")
    for key in ("hostBefore", "hostAfter"):
        require(len(receipt.get(key, {}).get("loadavg", [])) == 3, f"Missing {key} host load")
    exit_info = receipt.get("serverExit", {})
    require(exit_info.get("code") == 0 or exit_info.get("signal") == "SIGTERM", "Original owned server did not stop normally")

    return {
        "status": "PASS",
        "scope": "Original protocol functionality only; no latency SLA, purchased capacity, rendered browser or provider acceptance",
        "candidate": candidate,
        "participants": count,
        "rooms": room_count,
        "acceptedAnswers": count * 2,
        "refusedDuplicates": count * 2,
        "reconnects": math.ceil(count / 10),
        "exactDurableLedgers": room_count,
        "latencyThreshold": None,
        "latencyBudgetStatus": "NOT_DEFINED_BY_ORIGINAL_TQL11",
        "phaseMetricScope": "One-second intervals labelled at interval end can straddle transitions; absent short phases have no interval sample.",
        "phaseMetrics": {
            phase: {
                "samples": len(rows),
                "observedCpuMs": sum(row["cpuMs"] for row in rows),
                "observedIntervalMs": sum(row["elapsedMs"] for row in rows),
                "observedMaxEventLoopDelayMs": max(row["eventLoopDelayMs"]["max"] for row in rows),
            }
            for phase, rows in phases.items()
        },
        "joinMs": receipt["joinMs"],
        "answerRounds": rounds,
        "httpHealthLatencyMs": receipt["httpHealthLatencyMs"],
        "hostBefore": receipt["hostBefore"],
        "hostAfter": receipt["hostAfter"],
    }


def matrix_shape(room_count, seats_per_room):
    require(type(room_count) is int and room_count in (1, 2, 5), "Reviewed room counts are1/2/5")
    require(type(seats_per_room) is int and seats_per_room in (20, 50, 100, 250), "Reviewed per-room counts are20/50/100/250")
    return room_count * seats_per_room


def verify_matrix_receipt(receipt, metrics, room_count, seats_per_room, candidate, sources, harness_hash, options_hash):
    count = matrix_shape(room_count, seats_per_room)
    result = _verify_protocol(receipt, metrics, count, candidate, sources, harness_hash, room_count, seats_per_room, 2)
    require(receipt.get("targetSeatsPerRoom") == seats_per_room, "Per-room count was not declared explicitly")
    require(receipt.get("loadScope") == {
        "participantUnit": "per-room",
        "rooms": room_count,
        "participantsPerRoom": seats_per_room,
        "totalParticipants": count,
        "licenceCapacityAcceptance": False,
    }, "Total clients must not be reinterpreted as purchased seats")
    require(receipt.get("optionsModuleSha256") == options_hash, "Explicit options module digest differs")
    bindings = receipt.get("roomBindings", [])
    require(len(bindings) == room_count, "Missing actual room bindings")
    require({row.get("roomIndex") for row in bindings} == set(range(room_count)), "Room bindings are not unique and complete")
    require(len({row.get("gameId") for row in bindings}) == room_count and all(row.get("gameId") for row in bindings), "Missing or duplicate live room identity")
    require(len({row.get("quizId") for row in bindings}) == room_count and all(row.get("quizId") for row in bindings), "Missing or duplicate saved-quiz binding")
    by_room = {row["roomIndex"]: row for row in bindings}
    ledgers = {row["subject"]: row for row in receipt["resultLedgers"]}
    for room in range(room_count):
        require(by_room[room]["quizId"] == ledgers[f"SYNTHETIC TQL load room {room}"]["quizId"], "Durable results bound to the wrong saved quiz")
    checkpoints = {row["phase"]: iso(row["at"], row["phase"]) for row in receipt["checkpoints"]}
    concurrent = receipt.get("roomConcurrencyObservation", {})
    observed_at = iso(concurrent.get("at"), "concurrent room observation")
    require(checkpoints["start-rooms"] <= observed_at <= checkpoints["answer-burst-1"], "Concurrent observation is outside original first voting")
    observed_rooms = concurrent.get("rooms", [])
    require(len(observed_rooms) == room_count, "Not all rooms were observed concurrently")
    require({row.get("roomIndex") for row in observed_rooms} == set(range(room_count)), "Concurrent room observations are incomplete or duplicated")
    for row in observed_rooms:
        require(row.get("gameId") == by_room[row["roomIndex"]]["gameId"], "Concurrent observation belongs to another live room")
        require(row.get("managerConnected") is True, "Concurrent manager was disconnected")
        require(row.get("phase") == "question", "Room was not in the original voting phase")
        require(row.get("connectedParticipants") == seats_per_room, "Per-room participants were not simultaneously connected")

    reconnects = receipt.get("reconnectObservations", [])
    # Alternate correct/incorrect first-round players across consecutive groups
    # of ten, covering both outcomes in every explicit matrix room.
    expected_keys = {(room, 10 * group + group % 2) for room in range(room_count) for group in range(seats_per_room // 10)}
    actual_keys = [(row.get("roomIndex"), row.get("index")) for row in reconnects]
    require(len(actual_keys) == len(expected_keys) and set(actual_keys) == expected_keys, "Actual reconnect observations do not cover every required room/identity")
    require(len({row.get("socketId") for row in reconnects}) == len(reconnects), "Reconnected sockets are duplicated")
    for row in reconnects:
        room, index = row["roomIndex"], row["index"]
        require(row.get("username") == f"TQL {room} {index:03d}", "Reconnect changed room/player identity")
        require(row.get("previousSocketId") and row.get("socketId") and row["previousSocketId"] != row["socketId"], "Reconnect did not use a fresh socket")
        require(row.get("points") == (500 if index % 2 == 0 else 0), "Reconnect changed first-question score")
        at = iso(row.get("at"), "reconnect timestamp")
        require(checkpoints["reconnect-after-score"] <= at <= checkpoints["advance-second-question"], "Reconnect evidence belongs to another phase")

    return {
        **result,
        "schemaVersion": 2,
        "scope": "Explicit per-room original protocol functionality; no purchased licence or provider capacity acceptance",
        "participantsPerRoom": seats_per_room,
        "concurrentRoomsObserved": room_count,
        "reconnectsPerRoom": {str(room): seats_per_room // 10 for room in range(room_count)},
        "optionsModuleSha256": options_hash,
    }


def matrix_options_hash(candidate):
    return digest(subprocess.check_output(["git", "show", f"{candidate}:scripts/qa/socket_load_options.mjs"], cwd=ROOT))


def verify_matrix_artifact(directory, room_count, seats_per_room, candidate, sources, harness_hash, options_hash):
    try:
        receipt = json.loads((directory / "socket-load.json").read_text())
    except (ValueError, OSError) as error:
        raise GateError("Missing or malformed explicit matrix socket-load.json") from error
    return verify_matrix_receipt(receipt, read_metrics(directory / "server-metrics.ndjson"), room_count, seats_per_room, candidate, sources, harness_hash, options_hash)


def run_matrix(output, candidate, room_count, seats_per_room):
    count = matrix_shape(room_count, seats_per_room)
    require(os.environ.get("TQL_SOCKET_CI_ISOLATED") == "1", "Explicit isolated CI authorization required")
    require(os.environ.get("NODE_ENV") != "production", "Production load is forbidden")
    require(not output.exists(), "Matrix evidence directory must be new")
    require(not output.is_relative_to(ROOT), "Place matrix output outside checkout")
    sources, harness_hash = source_contract(candidate)
    options_hash = matrix_options_hash(candidate)
    ensure_source(candidate, sources, harness_hash)
    output.mkdir(parents=True)
    report = {
        "schemaVersion": 2, "status": "FAIL", "candidate": candidate,
        "startedAt": stamp(), "productionAcceptance": False,
        "rooms": room_count, "participantsPerRoom": seats_per_room,
        "totalParticipants": count, "licenceCapacityAcceptance": False,
        "sourceSha256": sources, "harnessSha256": harness_hash,
        "optionsModuleSha256": options_hash,
    }
    write_json(output / "matrix.json", report)
    try:
        directory = output / "original"
        code = run_probe(count, directory, candidate, matrix={"rooms": room_count, "seatsPerRoom": seats_per_room})
        if code != 0:
            path = directory / "socket-load.json"
            if path.is_file():
                failed = json.loads(path.read_text())
                report["driverStatus"] = failed.get("status")
                if failed.get("status") == "BLOCKED":
                    report["status"] = "BLOCKED"
            raise GateError("Original explicit matrix failed or resource-held")
        ensure_source(candidate, sources, harness_hash)
        require(digest((ROOT / "scripts/qa/socket_load_options.mjs").read_bytes()) == options_hash, "Explicit options module changed during run")
        verified = verify_matrix_artifact(directory, room_count, seats_per_room, candidate, sources, harness_hash, options_hash)
        write_json(directory / "verification.json", verified)
        report["verification"] = verified
        report["status"] = "PASS"
    except BaseException as error:
        report["error"] = f"{type(error).__name__}: {error}"
        raise
    finally:
        report["finishedAt"] = stamp()
        write_json(output / "matrix.json", report)
        files = sorted(p for p in output.rglob("*") if p.is_file() and p.name != "manifest.json")
        write_json(output / "manifest.json", {"candidate": candidate, "files": [{"path": str(p.relative_to(output)), "bytes": p.stat().st_size, "sha256": digest(p.read_bytes())} for p in files]})
    return report


def verify_artifact(directory, count, candidate, sources, harness_hash):
    try:
        receipt = json.loads((directory / "socket-load.json").read_text())
    except (ValueError, OSError) as error:
        raise GateError("Missing or malformed original socket-load.json") from error
    return verify_receipt(receipt, read_metrics(directory / "server-metrics.ndjson"), count, candidate, sources, harness_hash)


def verify_score_fault(receipt, exit_code, candidate, mutated_sources, harness_hash):
    require(exit_code == 1, "Score fault did not cause the original driver to fail")
    require(receipt.get("status") == "FAIL", "Score fault was skipped or reported success")
    require(receipt.get("candidate", {}).get("commit") == candidate, "Mutation candidate mismatch")
    require(receipt.get("sourceSha256") == mutated_sources, "Mutation did not run exact changed source")
    require(receipt.get("harnessSha256") == harness_hash, "Mutation changed the original oracle")
    verify_fixture_startup(receipt, mutated_sources)
    require(receipt.get("productionAcceptance") is False, "Mutation scope differs")
    require(receipt.get("phase") == "answer-burst-1", "Mutation failed outside the known score oracle")
    require(receipt.get("actualParticipants") == 20, "Mutation did not admit all20 original clients")
    require("AssertionError" in receipt.get("error", ""), "Mutation failed without an original score assertion")
    require(receipt.get("errors") == [], "Mutation failed because of unrelated game errors")
    participants = receipt.get("participants", [])
    require(len(participants) == 20, "Mutation lacks participant evidence")
    observed = [
        row for row in participants
        if row.get("index", -1) % 2 == 0
        and row.get("resultPoints")
        and row["resultPoints"][0].get("points") == 501
    ]
    require(observed, "The actual original engine never exposed the injected501 score")
    return {"status": "DETECTED", "fault": "Original estimation maximum score increased by1", "actualWrongScore": 501, "independentExpectedScore": 500, "phase": "answer-burst-1"}


def ensure_source(candidate, sources, harness_hash):
    require(git("rev-parse", "HEAD") == candidate, "Checkout moved during CI probe")
    require(subprocess.run(["git", "diff", "--quiet", "HEAD", "--"], cwd=ROOT).returncode == 0, "Tracked checkout is dirty")
    for path, expected in {**sources, DRIVER: harness_hash}.items():
        require(digest((ROOT / path).read_bytes()) == expected, f"Working source differs: {path}")


def run_probe(count, directory, candidate, timeout=240, matrix=None):
    require(not directory.exists(), "Probe output must be fresh")
    directory.mkdir(parents=True)
    config = ROOT / "packages/e2e/.config"
    require(not config.exists() and not config.is_symlink(), "Existing original fixture config must be preserved")
    command = ["node", DRIVER]
    if matrix is None:
        command += [str(count), str(directory)]
    else:
        command += ["--rooms", str(matrix["rooms"]), "--seats-per-room", str(matrix["seatsPerRoom"]), "--output-dir", str(directory)]
    env = os.environ.copy()
    env["TQL_LOAD_ISOLATED"] = "1"
    env.pop("TQL_LOAD_CPU_PROFILE", None)
    record = {"command": command, "candidate": candidate, "startedAt": stamp(), "timeoutSeconds": timeout, "toolchain": {"node": subprocess.check_output(["node", "--version"], text=True).strip(), "python": sys.version}}
    process = None
    with (directory / "driver.log").open("w") as log:
        try:
            process = subprocess.Popen(command, cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            record["exitCode"] = process.wait(timeout=timeout)
        except BaseException:
            record["exitCode"] = -124
            if process and process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait(timeout=10)
            raise
        finally:
            record["finishedAt"] = stamp()
            record["driverLogSha256"] = digest((directory / "driver.log").read_bytes())
            write_json(directory / "execution.json", record)
            # The original driver normally removes this itself. Only recover a
            # directory created after our empty preflight with its exact marker.
            marker = config / "tql-load-owned"
            if not config.is_symlink() and marker.is_file() and marker.read_text() == "isolated":
                shutil.rmtree(config)
    return record["exitCode"]


def run_ci(output, candidate):
    require(os.environ.get("TQL_SOCKET_CI_ISOLATED") == "1", "Explicit isolated CI authorization required")
    require(os.environ.get("NODE_ENV") != "production", "Production mutation is forbidden")
    require(not output.exists(), "CI evidence directory must be new")
    # Keep the original driver's dirty-worktree observation meaningful.
    require(not output.is_relative_to(ROOT), "Place CI output outside checkout, e.g. RUNNER_TEMP")
    sources, harness_hash = source_contract(candidate)
    ensure_source(candidate, sources, harness_hash)
    output.mkdir(parents=True)
    report = {"schemaVersion": 1, "candidate": candidate, "startedAt": stamp(), "status": "FAIL", "productionAcceptance": False, "sourceSha256": sources, "harnessSha256": harness_hash, "probes": [], "negativeControl": None}
    write_json(output / "suite.json", report)
    try:
        for count in (20, 250):
            directory = output / f"original-{count}"
            ensure_source(candidate, sources, harness_hash)
            require(run_probe(count, directory, candidate) == 0, f"Original{count} driver failed or resource-held")
            ensure_source(candidate, sources, harness_hash)
            verified = verify_artifact(directory, count, candidate, sources, harness_hash)
            write_json(directory / "verification.json", verified)
            report["probes"].append(verified)
            write_json(output / "suite.json", report)

        target = ROOT / MUTATION_TARGET
        original = target.read_bytes()
        text = original.decode()
        needle = "return this.question.maxPoints ?? MAX_POINTS"
        require(text.count(needle) == 1, "Known score mutation anchor changed; review required")
        mutated = text.replace(needle, "return (this.question.maxPoints ?? MAX_POINTS) + 1").encode()
        mutation = {"target": MUTATION_TARGET, "originalSha256": digest(original), "mutatedSha256": digest(mutated), "restored": False}
        write_json(output / "mutation-source.json", mutation)
        try:
            target.write_bytes(mutated)
            changed_sources = {**sources, MUTATION_TARGET: digest(mutated)}
            code = run_probe(20, output / "score-fault-20", candidate)
            receipt = json.loads((output / "score-fault-20/socket-load.json").read_text())
            report["negativeControl"] = verify_score_fault(receipt, code, candidate, changed_sources, harness_hash)
        finally:
            target.write_bytes(original)
            mutation["restoredSha256"] = digest(target.read_bytes())
            mutation["restored"] = target.read_bytes() == original
            write_json(output / "mutation-source.json", mutation)
            require(mutation["restored"], "Failed to restore original source exactly")
        ensure_source(candidate, sources, harness_hash)
        report["status"] = "PASS"
        report["scope"] = "Functional20/250 original protocol acceptance and real20 score-fault detection only"
        report["remainingGaps"] = ["50/100-seat probes", "five simultaneous rooms", "long soak", "approved numeric latency budget", "rendered browser load", "purchased licence capacity", "authentic PSP and physical PSTN"]
    except BaseException as error:
        report["error"] = f"{type(error).__name__}: {error}"
        raise
    finally:
        report["finishedAt"] = stamp()
        write_json(output / "suite.json", report)
        files = sorted(p for p in output.rglob("*") if p.is_file() and p.name != "manifest.json")
        write_json(output / "manifest.json", {"candidate": candidate, "files": [{"path": str(p.relative_to(output)), "bytes": p.stat().st_size, "sha256": digest(p.read_bytes())} for p in files]})
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="operation", required=True)
    run = sub.add_parser("run")
    run.add_argument("--candidate-sha", required=True)
    run.add_argument("--output-dir", type=Path, required=True)
    verify = sub.add_parser("verify")
    verify.add_argument("--candidate-sha", required=True)
    verify.add_argument("--participants", type=int, choices=(20, 250), required=True)
    verify.add_argument("--output-dir", type=Path, required=True)
    for operation in ("run-matrix", "verify-matrix"):
        matrix = sub.add_parser(operation)
        matrix.add_argument("--candidate-sha", required=True)
        matrix.add_argument("--rooms", type=int, choices=(1, 2, 5), required=True)
        matrix.add_argument("--seats-per-room", type=int, choices=(20, 50, 100, 250), required=True)
        matrix.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.operation == "run":
            result = run_ci(args.output_dir.resolve(), args.candidate_sha)
        elif args.operation == "run-matrix":
            result = run_matrix(args.output_dir.resolve(), args.candidate_sha, args.rooms, args.seats_per_room)
        elif args.operation == "verify-matrix":
            sources, harness_hash = source_contract(args.candidate_sha)
            result = verify_matrix_artifact(args.output_dir.resolve(), args.rooms, args.seats_per_room, args.candidate_sha, sources, harness_hash, matrix_options_hash(args.candidate_sha))
        else:
            sources, harness_hash = source_contract(args.candidate_sha)
            result = verify_artifact(args.output_dir.resolve(), args.participants, args.candidate_sha, sources, harness_hash)
        print(json.dumps(result, indent=2))
        return 0
    except (GateError, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
        print(json.dumps({"status": "FAIL", "error": f"{type(error).__name__}: {error}"}), file=sys.stderr)
        return 1


def interrupted(signum, _frame):
    raise InterruptedError(f"CI probe interrupted by signal{signum}")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, interrupted)
    raise SystemExit(main())
