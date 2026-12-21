"""Post-exit attribution reader. Original strict exit/gameplay gates stay authoritative."""
import argparse
from datetime import datetime, timedelta
import hashlib
import json
import os
from pathlib import Path
import re
import stat

import socket_shutdown_observation as original

LEGACY_PROFILE = "tql-disconnect-attribution-df020f03-v1"
PROFILE = "tql-disconnect-attribution-47ccfbdf-v2"
MAX_RECORDS = 64
MAX_RECORD_BYTES = 4096
MAX_BYTES = 262144
LABELS = (
    "native-disconnect", "registry-manager", "registry-player", "game-disconnect",
    "public-broadcast", "public-snapshot", "adapter-broadcast", "adapter-encode",
    "roster-reconcile", "activity-participant", "activity-enqueue", "activity-drain",
    "sqlite-begin", "sqlite-commit", "sqlite-rollback", "manager-close",
)
HASH_FIELDS = ("collectorSha256", "fixtureSha256", "targetProfileSha256", "pinProfileSha256")
IDENTITY_FIELDS = ("sourceCommit", "runId", "pid", "parentPid") + HASH_FIELDS
LEGACY_FIELDS = set(IDENTITY_FIELDS) | {
    "schemaVersion", "profile", "sequence", "stage", "triggerMask", "at",
    "monotonicNs", "priorRecordSha256", "completedDisconnectCallbacks", "managerCallsCompleted",
    "rows", "openLabels", "completedWrites", "cpuMicros", "rssBytes", "errorCode",
}
FIELDS = LEGACY_FIELDS | {"recipientRows"}
RECIPIENT_GROUPS = (
    "game:totalPlayers", "extensions:state", "other-broadcast",
    "unscoped-apply-or-encode",
)
RECIPIENT_FIELDS = (
    "broadcastEntered", "broadcastReturned", "broadcastThrew",
    "encodeEntered", "encodeReturned", "encodeThrew",
    "applyEntered", "applyReturned", "applyThrew",
    "recipientEntered", "recipientReturned", "recipientThrew",
    "zeroVisitBroadcastReturned", "positiveVisitBroadcastReturned",
    "noApplyBroadcastReturned", "callbackWrapperAllocations",
    "maxRecipientsPerBroadcast",
)
DIGEST = re.compile(r"[0-9a-f]{64}")
DECIMAL = re.compile(r"(?:0|[1-9][0-9]{0,23})")


class AttributionError(ValueError):
    pass


def require(condition, code):
    if not condition:
        raise AttributionError(code)


def integer(value, minimum=0):
    return type(value) is int and minimum <= value <= 9007199254740991


def duration(value):
    require(isinstance(value, str) and DECIMAL.fullmatch(value), "DURATION_FORMAT")
    return int(value)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unique_object(items):
    result = {}
    for key, value in items:
        require(key not in result, "DUPLICATE_JSON_KEY")
        result[key] = value
    return result


def decode(raw):
    return json.loads(raw, object_pairs_hook=unique_object,
                      parse_constant=lambda _value: require(False, "NONFINITE_JSON"))


def identity_valid(identity):
    require(set(identity) == set(IDENTITY_FIELDS), "EXPECTED_IDENTITY_FIELDS")
    require(isinstance(identity["sourceCommit"], str)
            and original.SHA.fullmatch(identity["sourceCommit"]), "EXPECTED_SOURCE")
    require(isinstance(identity["runId"], str)
            and original.RUN.fullmatch(identity["runId"]), "EXPECTED_RUN")
    require(integer(identity["pid"], 1) and integer(identity["parentPid"], 1)
            and identity["pid"] != identity["parentPid"], "EXPECTED_PID")
    for field in HASH_FIELDS:
        require(isinstance(identity[field], str) and DIGEST.fullmatch(identity[field]),
                "EXPECTED_HASH")


def validate_recipients(record, previous, numeric):
    rows = record["recipientRows"]
    require(isinstance(rows, list) and len(rows) == len(RECIPIENT_GROUPS),
            "RECIPIENT_GROUP_COUNT")
    for index, row in enumerate(rows):
        require(isinstance(row, list) and len(row) == len(RECIPIENT_FIELDS)
                and all(integer(value) for value in row), "RECIPIENT_COUNTERS")
        for start in (0, 3, 6, 9):
            require(row[start] == row[start + 1] + row[start + 2],
                    "RECIPIENT_COMPLETION_COUNT")
        require(sum(row[12:15]) == row[1], "RECIPIENT_BROADCAST_OUTCOMES")
        require(row[12] + row[13] <= row[6], "RECIPIENT_BROADCAST_WITHOUT_APPLY")
        require(row[15] == row[6], "RECIPIENT_WRAPPER_COUNT")
        require(row[13] == 0 or row[16] > 0, "POSITIVE_RECIPIENT_MAXIMUM")
        require(row[13] <= row[9] and row[16] <= row[9],
                "RECIPIENT_VISIT_RELATION")
        require(row[6] > 0 or row[9] == 0, "RECIPIENT_WITHOUT_APPLY")
        require(row[0] > 0 or all(row[field] == 0 for field in (12, 13, 14, 16)),
                "RECIPIENT_WITHOUT_BROADCAST")
        if index == 3:
            require(all(row[field] == 0 for field in (0, 1, 2, 12, 13, 14, 16)),
                    "UNSCOPED_BROADCAST_COUNTER")
        if previous is None:
            require(all(value == 0 for value in row), "READY_RECIPIENT_COUNTERS")
        else:
            require(all(value >= old for value, old in
                        zip(row, previous["recipientRows"][index])),
                    "RECIPIENT_COUNTER_REVERSED")
    for field in range(3):
        require(sum(row[field] for row in rows) == numeric[6][field],
                "RECIPIENT_BROADCAST_SPAN_MISMATCH")
        require(sum(row[3 + field] for row in rows) == numeric[7][field],
                "RECIPIENT_ENCODE_SPAN_MISMATCH")


def validate_row(record, index, expected, previous, prior_line, profile=PROFILE):
    legacy = profile == LEGACY_PROFILE
    require(isinstance(record, dict) and set(record) == (LEGACY_FIELDS if legacy else FIELDS),
            "RECORD_FIELDS")
    require(type(record["schemaVersion"]) is int and record["schemaVersion"] == (1 if legacy else 2),
            "RECORD_SCHEMA")
    require(record["profile"] == profile, "PROFILE_MISMATCH")
    for field in IDENTITY_FIELDS:
        require(type(record[field]) is type(expected[field])
                and record[field] == expected[field], "RECORD_IDENTITY_MISMATCH")
    require(type(record["sequence"]) is int and record["sequence"] == index,
            "SEQUENCE_MISMATCH")
    require(record["stage"] == "ready" if index == 0
            else record["stage"] in ("checkpoint", "final"), "STAGE_ORDER")
    require(previous is None or previous["stage"] != "final", "RECORD_AFTER_FINAL")
    require(record["priorRecordSha256"] == (sha(prior_line) if prior_line else None),
            "RECORD_CHAIN_MISMATCH")
    now = duration(record["monotonicNs"])
    require(isinstance(record["at"], str) and len(record["at"]) <= 40, "UTC_REQUIRED")
    try:
        at = datetime.fromisoformat(record["at"].replace("Z", "+00:00"))
    except ValueError as error:
        raise AttributionError("UTC_INVALID") from error
    require(at.tzinfo is not None and at.utcoffset() == timedelta(0), "UTC_REQUIRED")
    require(integer(record["triggerMask"]) and record["triggerMask"] <= 7,
            "TRIGGER_MASK")
    require((record["stage"] == "checkpoint" and record["triggerMask"] > 0)
            or (record["stage"] != "checkpoint" and record["triggerMask"] == 0),
            "TRIGGER_STAGE")
    require(record["errorCode"] is None, "RECORDED_DIAGNOSTIC_ERROR")
    require(record["openLabels"] == [], "UNFINISHED_SPANS")
    require(isinstance(record["rows"], list) and len(record["rows"]) == len(LABELS),
            "SPAN_LABEL_COUNT")
    numeric = []
    for row in record["rows"]:
        require(isinstance(row, list) and len(row) == 6, "SPAN_ROW")
        require(all(integer(value) for value in row[:3]), "SPAN_COUNTS")
        entered, returned, threw = row[:3]
        inclusive, exclusive, maximum = map(duration, row[3:])
        require(entered == returned + threw, "SPAN_COMPLETION_COUNT")
        require(0 <= exclusive <= inclusive and 0 <= maximum <= inclusive,
                "SPAN_DURATION_RELATION")
        require(entered > 0 or (inclusive == exclusive == maximum == 0), "EMPTY_SPAN_TIME")
        numeric.append([entered, returned, threw, inclusive, exclusive, maximum])
    if not legacy:
        validate_recipients(record, previous, numeric)
    require(integer(record["completedDisconnectCallbacks"])
            and record["completedDisconnectCallbacks"] == numeric[0][0], "DISCONNECT_COUNT")
    require(integer(record["managerCallsCompleted"]) and record["managerCallsCompleted"] == numeric[15][0],
            "MANAGER_COUNT")
    writes = record["completedWrites"]
    require(isinstance(writes, list) and len(writes) == 3
            and type(writes[0]) is int and writes[0] == index, "COMPLETED_WRITE_SEQUENCE")
    write_total, write_max = duration(writes[1]), duration(writes[2])
    require(write_max <= write_total, "WRITE_DURATION_RELATION")
    require(index > 0 or (write_total == write_max == 0), "READY_WRITE_COUNTER")
    require(isinstance(record["cpuMicros"], list) and len(record["cpuMicros"]) == 2
            and all(integer(value) for value in record["cpuMicros"]), "PROCESS_CPU")
    require(integer(record["rssBytes"], 1), "PROCESS_RSS")
    if previous is None:
        require(all(all(value == 0 for value in row) for row in numeric), "READY_SPANS")
        require(record["completedDisconnectCallbacks"] == record["managerCallsCompleted"] == 0,
                "READY_COUNTS")
    else:
        require(now >= duration(previous["monotonicNs"]), "CLOCK_REVERSED")
        for current, old in zip(numeric, previous["_numeric"]):
            require(all(a >= b for a, b in zip(current, old)), "SPAN_COUNTER_REVERSED")
        require(all(a >= b for a, b in zip(record["cpuMicros"], previous["cpuMicros"])),
                "CPU_COUNTER_REVERSED")
        require(write_total >= duration(previous["completedWrites"][1])
                and write_max >= duration(previous["completedWrites"][2]),
                "WRITE_COUNTER_REVERSED")
        elapsed = now - duration(previous["monotonicNs"])
        accounted = sum(row[4] - old[4] for row, old in zip(numeric, previous["_numeric"]))
        write_delta = write_total - duration(previous["completedWrites"][1])
        require(accounted + write_delta <= elapsed, "EXCLUSIVE_EXCEEDS_INTERVAL")
        if record["stage"] == "checkpoint":
            mask = record["triggerMask"]
            if mask & 1:
                require(record["completedDisconnectCallbacks"] > previous["completedDisconnectCallbacks"]
                        and record["completedDisconnectCallbacks"] % 32 == 0, "BATCH_TRIGGER")
            if mask & 2:
                require(record["managerCallsCompleted"] > previous["managerCallsCompleted"], "MANAGER_TRIGGER")
            if mask & 4:
                require(record["managerCallsCompleted"] > 0
                        and numeric[11][0] > previous["_numeric"][11][0], "DRAIN_TRIGGER")
    return {**record, "_numeric": numeric}


def parse_chain(raw, expected, original_exit, profile=PROFILE):
    """Return only a validated prefix. A final record never assigns the unmeasured tail."""
    result = {
        "schemaVersion": 1 if profile == LEGACY_PROFILE else 2,
        "profile": profile,
        "diagnosticOnly": True,
        "status": "INCOMPLETE",
        "originalAcceptanceOverridden": False,
        "causalDiagnosisEstablished": False,
        "completeTeardownAttribution": False,
        "originalExit": original_exit,
        "problems": [],
        "validPrefixRecords": 0,
        "finalRecordPresent": False,
        "lastWriteDurationReported": False,
        "outsideSpanTimeAttributed": False,
        "spans": [],
        "intervals": [],
    }
    parsed = []
    try:
        require(profile in (LEGACY_PROFILE, PROFILE), "EXPECTED_PROFILE")
        identity_valid(expected)
        require(isinstance(original_exit, dict)
                and set(original_exit) == {"code", "signal"}
                and ((integer(original_exit["code"]) and original_exit["signal"] is None)
                     or (original_exit["code"] is None
                         and original_exit["signal"] in ("SIGTERM", "SIGINT", "SIGKILL"))),
                "ORIGINAL_EXIT_REQUIRED")
        require(raw is not None, "ATTRIBUTION_FILE_MISSING")
        require(type(raw) is bytes and 0 < len(raw) <= MAX_BYTES, "ATTRIBUTION_FILE_SIZE")
        lines = raw.splitlines(keepends=True)
        require(len(lines) <= MAX_RECORDS, "RECORD_CAP")
        previous = None
        prior_line = None
        for index, line in enumerate(lines):
            require(line.endswith(b"\n"), "PARTIAL_LAST_WRITE")
            require(0 < len(line) <= MAX_RECORD_BYTES, "RECORD_BYTE_CAP")
            record = validate_row(decode(line), index, expected, previous, prior_line, profile)
            parsed.append(record)
            previous = record
            prior_line = line
        require(parsed[-1]["stage"] == "final", "FINAL_RECORD_MISSING")
        result["finalRecordPresent"] = True
        require(original_exit == {"code": 0, "signal": None}, "NORMAL_EXIT_NOT_OBSERVED")
        result["status"] = "RECORDED_WITH_LIMITS"
    except (AttributionError, ValueError, TypeError, KeyError, UnicodeError) as error:
        result["problems"].append(
            str(error) if isinstance(error, AttributionError) else "MALFORMED_ATTRIBUTION"
        )
    result["validPrefixRecords"] = len(parsed)
    if parsed:
        last = parsed[-1]
        result.update({
            "identity": expected,
            "firstMonotonicNs": parsed[0]["monotonicNs"],
            "lastMonotonicNs": last["monotonicNs"],
            "completedDisconnectCallbacks": last["completedDisconnectCallbacks"],
            "managerCallsCompleted": last["managerCallsCompleted"],
            "lastStage": last["stage"],
            "lastRecordFullyPresent": True,
            "knownCompletedWriteCount": last["completedWrites"][0],
            "knownCompletedWriteNs": last["completedWrites"][1],
            "knownMaxCompletedWriteNs": last["completedWrites"][2],
            "unreportedCompletedWriteLowerBound": 1,
            "unparsedTailBytes": len(raw) - len(b"".join(raw.splitlines(keepends=True)[:len(parsed)])),
            "unfinishedOrRejectedWriteMayExist": (
                len(raw.splitlines(keepends=True)) > len(parsed) or last["stage"] != "final"
            ),
            "prefixFileSha256": sha(b"".join(raw.splitlines(keepends=True)[:len(parsed)])),
        })
        result["spans"] = [
            {
                "label": label,
                "entered": row[0], "returned": row[1], "threw": row[2],
                "inclusiveNs": str(row[3]), "exclusiveNs": str(row[4]), "maxNs": str(row[5]),
            }
            for label, row in zip(LABELS, last["_numeric"])
        ]
        if profile == PROFILE:
            result["recipientCounts"] = [
                {"eventGroup": group, **dict(zip(RECIPIENT_FIELDS, row))}
                for group, row in zip(RECIPIENT_GROUPS, last["recipientRows"])
            ]
            result["recipientIntervals"] = []
            result["recipientVisitsProveTransportDelivery"] = False
            result["eventGroupIdentifiesRecipientRole"] = False
            result["recipientBookkeepingSeparatelyTimed"] = False
        for before, after in zip(parsed, parsed[1:]):
            elapsed = duration(after["monotonicNs"]) - duration(before["monotonicNs"])
            exclusive = sum(b[4] - a[4] for a, b in zip(before["_numeric"], after["_numeric"]))
            writes = duration(after["completedWrites"][1]) - duration(before["completedWrites"][1])
            result["intervals"].append({
                "fromSequence": before["sequence"], "toSequence": after["sequence"],
                "elapsedNs": str(elapsed),
                "completedExclusiveSpanNs": str(exclusive),
                "completedDiagnosticWriteNs": str(writes),
                "unassignedNs": str(elapsed - exclusive - writes),
                "processWideCpuDeltaMicros": [
                    b - a for a, b in zip(before["cpuMicros"], after["cpuMicros"])
                ],
                "rssBytesAtEnd": after["rssBytes"],
            })
            if profile == PROFILE:
                result["recipientIntervals"].append({
                    "fromSequence": before["sequence"],
                    "toSequence": after["sequence"],
                    "events": [
                        {"eventGroup": group,
                         **{field: b - a for field, a, b in
                            zip(RECIPIENT_FIELDS[:-1], old[:-1], current[:-1])},
                         "maxRecipientsPerBroadcastAtEnd": current[-1]}
                        for group, old, current in zip(
                            RECIPIENT_GROUPS, before["recipientRows"], after["recipientRows"])
                    ],
                })
    result["limits"] = [
        "Completed spans only; no claim to account for the final call/batch or all teardown time.",
        "Nested inclusive durations must not be added; exclusive sums avoid that double count.",
        "Method wall times include wrapper bookkeeping; writes occur outside completed spans.",
        "A following record reports each completed write; the last validated record's write duration remains unknown.",
        "An unfinished or rejected following write is additional unassigned overhead, not a known zero.",
        "Missing/partial final bytes, a killed child, or an open span are incomplete observations.",
        "Byte/attempt limits do not imply a wall-time bound on synchronous filesystem I/O.",
        "CPU values are process-wide; unassigned time is not attributed to SQLite or event-loop backlog.",
        "Original gameplay/5000ms normal-shutdown verdict remains authoritative and unchanged.",
    ]
    if profile == PROFILE:
        result["limits"].extend([
            "Recipient counts are actual adapter.apply callback invocations, not packet delivery acknowledgements.",
            "Only fixed event names are classified; extensions:state does not identify a manager versus public recipient.",
            "Counter wrappers and bookkeeping add unmeasured overhead inside parent spans; callback counts and completed writes do not quantify it.",
            "Activity.enqueue spans include validation and statement work; only BEGIN/COMMIT/ROLLBACK are separately timed SQL spans.",
            "Recipient counters cover the validated prefix only; interrupted callbacks and unparsed tail have unknown counts.",
        ])
    return result


def assess(driver_raw, server_raw, attribution_raw, source, observer_sha, hashes, profile=PROFILE):
    try:
        require(isinstance(source, str) and original.SHA.fullmatch(source), "EXPECTED_SOURCE")
        require(isinstance(observer_sha, str) and DIGEST.fullmatch(observer_sha), "EXPECTED_OBSERVER_HASH")
        driver, _events = original.parse_driver(driver_raw, source, observer_sha)
        server, server_problems = original.parse_server(server_raw, driver)
        require(server and server[0]["stage"] == "signals-armed", "ORIGINAL_ARMING_REQUIRED")
        expected = {
            "sourceCommit": driver["sourceCommit"],
            "runId": driver["runId"],
            "pid": driver["childPid"],
            "parentPid": driver["parentPid"],
            **hashes,
        }
        result = parse_chain(attribution_raw, expected, driver["originalExit"], profile)
        if result["validPrefixRecords"]:
            require(duration(result["firstMonotonicNs"]) <= original.event_clock(server[0]),
                    "READY_AFTER_ORIGINAL_ARMING")
            if result["finalRecordPresent"] and len(server) == len(original.SERVER_STAGES):
                require(duration(result["lastMonotonicNs"]) >= original.event_clock(server[-1]),
                        "FINAL_BEFORE_ORIGINAL_STOP")
        if server_problems or len(server) != len(original.SERVER_STAGES):
            result["status"] = "INCOMPLETE"
            result["problems"].extend(server_problems or ["ORIGINAL_FIXTURE_STAGES_INCOMPLETE"])
        result["originalObserverVerified"] = True
        return result
    except (AttributionError, original.ObservationError, ValueError, TypeError, KeyError) as error:
        return {
            "schemaVersion": 1, "diagnosticOnly": True, "status": "INCOMPLETE",
            "originalAcceptanceOverridden": False, "causalDiagnosisEstablished": False,
            "completeTeardownAttribution": False, "originalObserverVerified": False,
            "problems": [str(error) if isinstance(error, (AttributionError, original.ObservationError))
                         else "ORIGINAL_OBSERVATION_MALFORMED"],
        }


def read_bounded(path, limit):
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except FileNotFoundError:
        return None
    try:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1
                and info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o600,
                "PRIVATE_REGULAR_FILE_REQUIRED")
        with os.fdopen(fd, "rb", closefd=False) as stream:
            return stream.read(limit + 1)
    finally:
        os.close(fd)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, required=True)
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--observer-sha256", required=True)
    parser.add_argument("--collector-sha256", required=True)
    parser.add_argument("--fixture-sha256", required=True)
    parser.add_argument("--targets-sha256", required=True)
    parser.add_argument("--pin-profile-sha256", required=True)
    parser.add_argument("--profile", choices=(LEGACY_PROFILE, PROFILE), default=PROFILE)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        result = assess(
            read_bounded(args.directory / "driver.json", original.LIMIT),
            read_bounded(args.directory / "server.ndjson", original.LIMIT),
            read_bounded(args.directory / "disconnect-attribution.ndjson", MAX_BYTES),
            args.source_commit, args.observer_sha256, {
                "collectorSha256": args.collector_sha256,
                "fixtureSha256": args.fixture_sha256,
                "targetProfileSha256": args.targets_sha256,
                "pinProfileSha256": args.pin_profile_sha256,
            }, args.profile,
        )
    except (AttributionError, OSError) as error:
        result = {
            "schemaVersion": 1, "diagnosticOnly": True, "status": "INCOMPLETE",
            "originalAcceptanceOverridden": False, "causalDiagnosisEstablished": False,
            "completeTeardownAttribution": False,
            "problems": [str(error) if isinstance(error, AttributionError)
                         else "OBSERVATION_FILE_UNAVAILABLE"],
        }
    fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        json.dump(result, stream, indent=2)
        stream.write("\n")
    print(json.dumps(result))
    return 0 if result["status"] == "RECORDED_WITH_LIMITS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
