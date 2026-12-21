"""Read opt-in shutdown observations; never override original acceptance."""
import argparse
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import re
import stat

LIMIT = 16 * 1024
SERVER_STAGES = [
    "signals-armed", "handler-enter", "registry-returned",
    "reconciliation-returned", "activity-returned", "io-close-returned",
    "server-close-returned", "before-exit",
]
DRIVER_START = [
    "child-bound", "disconnect-loop-before", "disconnect-loop-after",
    "signal-request", "signal-send-result",
]
DRIVER_GUARD = ["guard-fired", "guard-send-result"]
SHA = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"[0-9a-f]{64}")
RUN = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")


class ObservationError(ValueError):
    pass


def require(condition, code):
    if not condition:
        raise ObservationError(code)


def integer(value, minimum=0):
    return type(value) is int and value >= minimum


def event_clock(value):
    require(isinstance(value, dict), "EVENT_OBJECT_REQUIRED")
    text = value.get("monotonicNs")
    require(isinstance(text, str) and re.fullmatch(r"[0-9]{1,24}", text),
            "MONOTONIC_TIMESTAMP_REQUIRED")
    at = value.get("at")
    require(isinstance(at, str) and len(at) <= 40, "UTC_TIMESTAMP_REQUIRED")
    try:
        parsed = datetime.fromisoformat(at.replace("Z", "+00:00"))
    except ValueError as error:
        raise ObservationError("INVALID_UTC_TIMESTAMP") from error
    require(parsed.tzinfo is not None and parsed.utcoffset() == timedelta(0),
            "UTC_TIMESTAMP_REQUIRED")
    return int(text)


def clocks(rows):
    previous = -1
    for index, row in enumerate(rows):
        require(row.get("sequence") == index and type(row["sequence"]) is int,
                "EVENT_SEQUENCE_MISMATCH")
        current = event_clock(row)
        require(current >= previous, "MONOTONIC_CLOCK_REVERSED")
        previous = current


def parse_driver(raw, source, observer_hash):
    require(raw is not None, "DRIVER_FILE_MISSING")
    require(0 < len(raw) <= LIMIT, "DRIVER_FILE_SIZE")
    value = json.loads(raw)
    require(isinstance(value, dict) and type(value.get("schemaVersion")) is int
            and value["schemaVersion"] == 1, "DRIVER_SCHEMA")
    require(value.get("diagnosticOnly") is True, "DIAGNOSTIC_SCOPE_REQUIRED")
    require(value.get("sourceCommit") == source, "SOURCE_MISMATCH")
    require(value.get("observerModuleSha256") == observer_hash, "OBSERVER_HASH_MISMATCH")
    require(isinstance(value.get("runId"), str) and RUN.fullmatch(value["runId"]),
            "RUN_ID_REQUIRED")
    require(integer(value.get("parentPid"), 1) and integer(value.get("childPid"), 1)
            and value["parentPid"] != value["childPid"], "PROCESS_IDENTITY_REQUIRED")
    require(type(value.get("shutdownGuardMs")) is int
            and value["shutdownGuardMs"] == 5000, "ORIGINAL_GUARD_CHANGED")
    require(value.get("errors") == [], "DRIVER_RECORDED_ERROR")
    rows = value.get("events")
    require(isinstance(rows, list) and len(rows) <= 16
            and all(isinstance(row, dict) for row in rows), "DRIVER_EVENTS_REQUIRED")
    stages = [row.get("stage") for row in rows]
    require(stages in (DRIVER_START + ["child-exit"],
                       DRIVER_START + DRIVER_GUARD + ["child-exit"]),
            "DRIVER_STAGE_ORDER")
    clocks(rows)
    by_stage = {row["stage"]: row for row in rows}
    require(by_stage["child-bound"].get("childPid") == value["childPid"],
            "CHILD_BINDING_MISMATCH")
    require(integer(by_stage["disconnect-loop-before"].get("socketEntries")),
            "SOCKET_ENTRY_COUNT_REQUIRED")
    require(by_stage["signal-request"].get("signal") in ("SIGTERM", "SIGINT"),
            "REQUESTED_SIGNAL_INVALID")
    require(type(by_stage["signal-send-result"].get("sent")) is bool,
            "SIGNAL_SEND_RESULT_REQUIRED")
    if "guard-send-result" in by_stage:
        require(type(by_stage["guard-send-result"].get("sent")) is bool,
                "GUARD_SEND_RESULT_REQUIRED")
    original_exit = value.get("originalExit")
    require(isinstance(original_exit, dict), "CHILD_EXIT_REQUIRED")
    code, signal = original_exit.get("code"), original_exit.get("signal")
    require((integer(code) and signal is None)
            or (code is None and signal in ("SIGTERM", "SIGINT", "SIGKILL")),
            "CHILD_EXIT_INVALID")
    require(by_stage["child-exit"].get("code") == code
            and by_stage["child-exit"].get("signal") == signal,
            "CHILD_EXIT_MISMATCH")
    return value, by_stage


def parse_server(raw, driver):
    if raw is None:
        return [], ["SERVER_FILE_MISSING"]
    require(len(raw) <= LIMIT, "SERVER_FILE_SIZE")
    if not raw:
        return [], ["SERVER_RECORDS_MISSING"]
    require(raw.endswith(b"\n"), "SERVER_PARTIAL_LAST_RECORD")
    lines = raw.splitlines()
    require(len(lines) <= 9 and all(lines), "SERVER_RECORD_COUNT")
    rows = [json.loads(line) for line in lines]
    require(all(isinstance(row, dict) for row in rows), "SERVER_RECORD_OBJECT")
    clocks(rows)
    for row in rows:
        require(type(row.get("schemaVersion")) is int and row["schemaVersion"] == 1,
                "SERVER_SCHEMA")
        for field in ("runId", "sourceCommit", "observerModuleSha256", "parentPid"):
            require(row.get(field) == driver[field], "SERVER_IDENTITY_MISMATCH")
        require(type(row.get("parentPid")) is int, "SERVER_PARENT_PID_TYPE")
        require(type(row.get("pid")) is int and row["pid"] == driver["childPid"],
                "SERVER_PID_MISMATCH")
    if any(row.get("stage") == "diagnostic-error" for row in rows):
        return [], ["SERVER_RECORDED_ERROR"]
    require([row.get("stage") for row in rows] == SERVER_STAGES[:len(rows)],
            "SERVER_STAGE_ORDER")
    return rows, []


def assess(driver_raw, server_raw, source, observer_hash):
    result = {
        "schemaVersion": 1, "diagnosticOnly": True,
        "originalAcceptanceOverridden": False,
        "causalDiagnosisEstablished": False,
        "status": "INCOMPLETE", "problems": [],
        "handlerEntryObserved": None, "lastObservedFixtureStage": None,
    }
    try:
        require(isinstance(source, str) and SHA.fullmatch(source), "EXPECTED_SOURCE_REQUIRED")
        require(isinstance(observer_hash, str) and DIGEST.fullmatch(observer_hash),
                "EXPECTED_OBSERVER_HASH_REQUIRED")
        driver, events = parse_driver(driver_raw, source, observer_hash)
        result.update({
            "sourceCommit": source, "observerModuleSha256": observer_hash,
            "runId": driver["runId"], "parentPid": driver["parentPid"],
            "childPid": driver["childPid"], "originalExit": driver["originalExit"],
            "shutdownGuardMs": 5000,
            "signalSendConfirmed": events["signal-send-result"]["sent"],
            "guardFiringObserved": "guard-fired" in events,
        })
        rows, problems = parse_server(server_raw, driver)
        result["problems"].extend(problems)
        if not rows:
            result["problems"].append("FIXTURE_ARMING_NOT_OBSERVED")
        else:
            result["handlerEntryObserved"] = any(
                row["stage"] == "handler-enter" for row in rows)
            result["lastObservedFixtureStage"] = rows[-1]["stage"]
            result["fixtureStagesObserved"] = [row["stage"] for row in rows]
            if len(rows) != len(SERVER_STAGES):
                result["problems"].append("FIXTURE_STAGE_RECORDS_INCOMPLETE")
        if not events["signal-send-result"]["sent"]:
            result["problems"].append("SIGNAL_SEND_NOT_CONFIRMED")
        normal = driver["originalExit"] == {"code": 0, "signal": None}
        if not normal:
            result["problems"].append("NORMAL_FIXTURE_EXIT_NOT_OBSERVED")
        if driver["originalExit"]["signal"] == "SIGKILL":
            result["terminationObservation"] = (
                "DRIVER_GUARD_SEND_RECORDED"
                if events.get("guard-send-result", {}).get("sent") is True
                else "SIGKILL_WITHOUT_CONFIRMED_DRIVER_GUARD_SEND"
            )
        else:
            result["terminationObservation"] = "ORIGINAL_EXIT_RECORDED"
        interval = lambda start, end: (
            int(events[end]["monotonicNs"]) - int(events[start]["monotonicNs"])
        ) / 1_000_000
        result["driverIntervalsMs"] = {
            "disconnectLoop": interval("disconnect-loop-before", "disconnect-loop-after"),
            "requestedSignalToExit": interval("signal-request", "child-exit"),
            "requestedSignalToGuard": interval("signal-request", "guard-fired")
            if "guard-fired" in events else None,
        }
        result["fixtureIntervalsMs"] = [
            {"from": before["stage"], "to": after["stage"],
             "elapsed": (int(after["monotonicNs"]) - int(before["monotonicNs"])) / 1_000_000}
            for before, after in zip(rows, rows[1:])
        ]
        result["status"] = "COLLECTED" if not result["problems"] else "INCOMPLETE"
    except (ObservationError, ValueError, TypeError, KeyError, UnicodeError) as error:
        result["status"] = "INCOMPLETE"
        result["problems"].append(
            str(error) if isinstance(error, ObservationError) else "MALFORMED_OBSERVATION"
        )
    result["limits"] = [
        "Observation only; original strict protocol/exit verifier remains authoritative.",
        "Missing entry is not proof of signal-handler starvation.",
        "A recorded guard request is not exclusive attribution of the termination signal.",
        "Intervals are within each process and include instrumentation overhead.",
        "No production, capacity, durability or runtime-version cause acceptance.",
    ]
    return result


def read_bounded(path):
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except FileNotFoundError:
        return None
    try:
        require(stat.S_ISREG(os.fstat(fd).st_mode), "REGULAR_OBSERVATION_FILE_REQUIRED")
        with os.fdopen(fd, "rb", closefd=False) as stream:
            return stream.read(LIMIT + 1)
    finally:
        os.close(fd)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--driver", type=Path, required=True)
    parser.add_argument("--server", type=Path, required=True)
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--observer-sha256", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        result = assess(read_bounded(args.driver), read_bounded(args.server),
                        args.source_commit, args.observer_sha256)
    except (ObservationError, OSError) as error:
        result = {
            "schemaVersion": 1, "diagnosticOnly": True, "status": "INCOMPLETE",
            "originalAcceptanceOverridden": False, "causalDiagnosisEstablished": False,
            "problems": [str(error) if isinstance(error, ObservationError)
                         else "OBSERVATION_FILE_UNAVAILABLE"],
        }
    fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        json.dump(result, stream, indent=2)
        stream.write("\n")
    print(json.dumps(result))
    return 0 if result["status"] == "COLLECTED" else 1


if __name__ == "__main__":
    raise SystemExit(main())
