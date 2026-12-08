"""Synthetic post-exit controls; no application, provider, browser or load execution."""
import copy
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest

import socket_disconnect_attribution as probe
import socket_shutdown_observation as original

EXPECTED = {
    "sourceCommit": "a" * 40,
    "runId": "11111111-1111-4111-8111-111111111111",
    "pid": 101,
    "parentPid": 100,
    "collectorSha256": "b" * 64,
    "fixtureSha256": "c" * 64,
    "targetProfileSha256": "d" * 64,
    "pinProfileSha256": "e" * 64,
}
NORMAL = {"code": 0, "signal": None}
KILLED = {"code": None, "signal": "SIGKILL"}
OBSERVER = "f" * 64


def records():
    empty = [[0, 0, 0, "0", "0", "0"] for _ in probe.LABELS]
    ready = {
        "schemaVersion": 2,
        "profile": probe.PROFILE,
        **EXPECTED,
        "sequence": 0,
        "stage": "ready",
        "triggerMask": 0,
        "at": "2026-12-07T00:00:00.000Z",
        "monotonicNs": "100",
        "priorRecordSha256": None,
        "completedDisconnectCallbacks": 0,
        "managerCallsCompleted": 0,
        "rows": empty,
        "recipientRows": [[0] * len(probe.RECIPIENT_FIELDS)
                          for _ in probe.RECIPIENT_GROUPS],
        "openLabels": [],
        "completedWrites": [0, "0", "0"],
        "cpuMicros": [100, 100],
        "rssBytes": 1000,
        "errorCode": None,
    }
    checkpoint = copy.deepcopy(ready)
    checkpoint.update({
        "sequence": 1, "stage": "checkpoint", "triggerMask": 1, "monotonicNs": "5000",
        "completedDisconnectCallbacks": 32, "completedWrites": [1, "7", "7"],
        "cpuMicros": [101, 101],
    })
    checkpoint["rows"][0] = [32, 32, 0, "320", "160", "10"]
    checkpoint["rows"][10] = [32, 32, 0, "160", "160", "5"]
    final = copy.deepcopy(checkpoint)
    final.update({
        "sequence": 2, "stage": "final", "triggerMask": 0,
        "monotonicNs": "10000", "completedWrites": [2, "14", "7"],
    })
    return [ready, checkpoint, final]


def encode(values):
    lines = []
    for record in copy.deepcopy(values):
        record["priorRecordSha256"] = hashlib.sha256(lines[-1]).hexdigest() if lines else None
        lines.append((json.dumps(record, separators=(",", ":")) + "\n").encode())
    return b"".join(lines)


def assess(values=None, exit_value=None):
    return probe.parse_chain(encode(records() if values is None else values),
                             EXPECTED, NORMAL if exit_value is None else exit_value)


def recipient_records():
    values = records()
    count = [2, 2, 0, 2, 2, 0, 2, 2, 0, 2, 2, 0, 1, 1, 0, 2, 2]
    state = [1, 1, 0, 1, 1, 0, 1, 1, 0, 2, 2, 0, 0, 1, 0, 1, 2]
    for row in values[1:]:
        row["rows"][6] = [3, 3, 0, "30", "20", "10"]
        row["rows"][7] = [3, 3, 0, "10", "10", "5"]
        row["recipientRows"][0] = list(count)
        row["recipientRows"][1] = list(state)
    return values


def original_observation(exit_value=None, stages=8):
    exit_value = NORMAL if exit_value is None else exit_value
    names = list(original.DRIVER_START)
    if exit_value == KILLED:
        names.extend(original.DRIVER_GUARD)
    names.append("child-exit")
    events = []
    for index, name in enumerate(names):
        event = {
            "sequence": index, "stage": name, "at": "2026-12-07T00:00:00.000Z",
            "monotonicNs": str(10000 + index),
        }
        if name == "child-bound":
            event["childPid"] = EXPECTED["pid"]
        if name == "disconnect-loop-before":
            event["socketEntries"] = 3
        if name == "signal-request":
            event["signal"] = "SIGTERM"
        if name in ("signal-send-result", "guard-send-result"):
            event["sent"] = True
        if name == "child-exit":
            event.update(exit_value)
        events.append(event)
    driver = {
        "schemaVersion": 1, "diagnosticOnly": True,
        "sourceCommit": EXPECTED["sourceCommit"], "observerModuleSha256": OBSERVER,
        "runId": EXPECTED["runId"], "parentPid": EXPECTED["parentPid"], "childPid": EXPECTED["pid"],
        "shutdownGuardMs": 5000, "originalExit": exit_value, "events": events, "errors": [],
    }
    server = []
    for index, name in enumerate(original.SERVER_STAGES[:stages]):
        server.append({
            "schemaVersion": 1, "sequence": index, "stage": name,
            "sourceCommit": EXPECTED["sourceCommit"], "runId": EXPECTED["runId"],
            "pid": EXPECTED["pid"], "parentPid": EXPECTED["parentPid"],
            "observerModuleSha256": OBSERVER,
            "at": "2026-12-07T00:00:00.000Z", "monotonicNs": str(100 + index),
        })
    return json.dumps(driver).encode(), b"".join((json.dumps(row) + "\n").encode() for row in server)


class AttributionTests(unittest.TestCase):
    def incomplete(self, result, code=None):
        self.assertEqual(result["status"], "INCOMPLETE")
        self.assertFalse(result["originalAcceptanceOverridden"])
        self.assertFalse(result["causalDiagnosisEstablished"])
        self.assertFalse(result["completeTeardownAttribution"])
        if code:
            self.assertIn(code, result["problems"])

    def test_normal_chain_retains_unreported_final_write_and_unassigned_time(self):
        result = assess()
        self.assertEqual(result["status"], "RECORDED_WITH_LIMITS")
        self.assertTrue(result["finalRecordPresent"])
        self.assertFalse(result["lastWriteDurationReported"])
        self.assertEqual(result["unreportedCompletedWriteLowerBound"], 1)
        self.assertFalse(result["completeTeardownAttribution"])
        self.assertEqual(result["knownCompletedWriteNs"], "14")
        self.assertEqual(result["intervals"][0]["completedExclusiveSpanNs"], "320")
        self.assertEqual(result["intervals"][0]["completedDiagnosticWriteNs"], "7")
        self.assertEqual(result["intervals"][0]["unassignedNs"], str(4900 - 320 - 7))
        self.assertEqual(result["originalExit"], NORMAL)

    def test_recipient_counts_distinguish_zero_union_and_visits_without_delivery_claim(self):
        result = assess(recipient_records())
        self.assertEqual(result["status"], "RECORDED_WITH_LIMITS")
        count, state, other, unscoped = result["recipientCounts"]
        self.assertEqual(count["broadcastReturned"], 2)
        self.assertEqual(count["zeroVisitBroadcastReturned"], 1)
        self.assertEqual(count["recipientEntered"], 2)
        self.assertEqual(state["recipientEntered"], 2)
        self.assertEqual(state["positiveVisitBroadcastReturned"], 1)
        self.assertEqual(other["recipientEntered"], 0)
        self.assertEqual(unscoped["recipientEntered"], 0)
        self.assertEqual(result["recipientIntervals"][0]["events"][0]["recipientEntered"], 2)
        self.assertEqual(result["recipientIntervals"][1]["events"][0]["recipientEntered"], 0)
        self.assertFalse(result["recipientVisitsProveTransportDelivery"])
        self.assertFalse(result["eventGroupIdentifiesRecipientRole"])
        self.assertFalse(result["recipientBookkeepingSeparatelyTimed"])

    def test_legacy_v1_remains_readable_only_with_explicit_matching_profile(self):
        values = records()
        for row in values:
            row["schemaVersion"] = 1
            row["profile"] = probe.LEGACY_PROFILE
            del row["recipientRows"]
        result = probe.parse_chain(encode(values), EXPECTED, NORMAL, probe.LEGACY_PROFILE)
        self.assertEqual(result["status"], "RECORDED_WITH_LIMITS")
        self.assertEqual(result["knownCompletedWriteNs"], "14")
        self.assertNotIn("recipientCounts", result)
        self.incomplete(probe.parse_chain(encode(values), EXPECTED, NORMAL), "RECORD_FIELDS")

    def test_missing_unknown_boolean_or_extra_recipient_fields_fail_closed(self):
        for change, error in (
            (lambda row: row.pop("recipientRows"), "RECORD_FIELDS"),
            (lambda row: row["recipientRows"].pop(), "RECIPIENT_GROUP_COUNT"),
            (lambda row: row["recipientRows"][0].append(0), "RECIPIENT_COUNTERS"),
            (lambda row: row["recipientRows"][0].__setitem__(0, True), "RECIPIENT_COUNTERS"),
        ):
            with self.subTest(error=error):
                values = recipient_records()
                change(values[1])
                self.incomplete(assess(values), error)

    def test_recipient_triplets_and_outcomes_require_completed_counts(self):
        for field, value, error in (
            (11, 1, "RECIPIENT_COMPLETION_COUNT"),
            (12, 2, "RECIPIENT_BROADCAST_OUTCOMES"),
            (15, 1, "RECIPIENT_WRAPPER_COUNT"),
            (16, 3, "RECIPIENT_VISIT_RELATION"),
        ):
            with self.subTest(field=field):
                values = recipient_records()
                values[1]["recipientRows"][0][field] = value
                self.incomplete(assess(values), error)

    def test_recipient_counts_bind_to_original_broadcast_and_encode_spans(self):
        for span, error in ((6, "RECIPIENT_BROADCAST_SPAN_MISMATCH"),
                            (7, "RECIPIENT_ENCODE_SPAN_MISMATCH")):
            with self.subTest(span=span):
                values = recipient_records()
                values[1]["rows"][span][:3] = [4, 4, 0]
                self.incomplete(assess(values), error)

    def test_rehashed_broadcast_outcomes_require_actual_apply_and_positive_maximum(self):
        for replacement, error in (
            ([2, 2, 0, 2, 2, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1],
             "RECIPIENT_BROADCAST_WITHOUT_APPLY"),
            ([1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0],
             "RECIPIENT_BROADCAST_WITHOUT_APPLY"),
            ([2, 2, 0, 2, 2, 0, 2, 2, 0, 2, 2, 0, 1, 1, 0, 2, 0],
             "POSITIVE_RECIPIENT_MAXIMUM"),
        ):
            with self.subTest(error=error, replacement=replacement):
                values = recipient_records()
                values[1]["recipientRows"][0] = replacement
                for span, offset in ((6, 0), (7, 3)):
                    values[1]["rows"][span][:3] = [
                        sum(row[offset + field] for row in values[1]["recipientRows"])
                        for field in range(3)
                    ]
                self.incomplete(assess(values), error)

    def test_rehashed_reversed_recipient_counter_is_still_rejected(self):
        values = recipient_records()
        values[-1]["recipientRows"][0][9:11] = [1, 1]
        values[-1]["recipientRows"][0][16] = 1
        self.incomplete(assess(values), "RECIPIENT_COUNTER_REVERSED")

    def test_unscoped_apply_cannot_be_relabelled_as_a_completed_broadcast(self):
        values = recipient_records()
        values[1]["recipientRows"][3] = list(values[1]["recipientRows"][1])
        self.incomplete(assess(values), "UNSCOPED_BROADCAST_COUNTER")

    def test_recipient_prefix_survives_kill_without_zero_for_unknown_tail(self):
        values = recipient_records()
        result = assess(values[:2], KILLED)
        self.incomplete(result, "FINAL_RECORD_MISSING")
        self.assertEqual(result["recipientCounts"][0]["recipientEntered"], 2)
        self.assertTrue(result["unfinishedOrRejectedWriteMayExist"])
        self.assertFalse(result["completeTeardownAttribution"])
        fault = copy.deepcopy(result)
        fault["recipientCounts"][0]["recipientEntered"] = 0
        with self.assertRaises(AssertionError):
            self.assertEqual(fault["recipientCounts"][0]["recipientEntered"], 2)

    def test_killed_child_preserves_prefix_without_manufacturing_final(self):
        result = assess(records()[:2], KILLED)
        self.incomplete(result, "FINAL_RECORD_MISSING")
        self.assertEqual(result["validPrefixRecords"], 2)
        self.assertEqual(result["originalExit"], KILLED)
        self.assertEqual(result["completedDisconnectCallbacks"], 32)

    def test_even_present_final_cannot_replace_a_killed_child_exit(self):
        result = assess(exit_value=KILLED)
        self.incomplete(result, "NORMAL_EXIT_NOT_OBSERVED")
        self.assertTrue(result["finalRecordPresent"])
        self.assertEqual(result["originalExit"], KILLED)

    def test_missing_empty_and_nonbytes_files(self):
        for raw in (None, b"", "not bytes"):
            with self.subTest(raw_type=type(raw).__name__):
                self.incomplete(probe.parse_chain(raw, EXPECTED, NORMAL))

    def test_truncated_last_write_keeps_only_prior_complete_records(self):
        raw = encode(records())[:-5]
        result = probe.parse_chain(raw, EXPECTED, NORMAL)
        self.incomplete(result, "PARTIAL_LAST_WRITE")
        self.assertEqual(result["validPrefixRecords"], 2)

    def test_missing_final_record_is_incomplete_on_normal_exit(self):
        self.incomplete(assess(records()[:2]), "FINAL_RECORD_MISSING")

    def test_each_identity_hash_and_process_binding_is_required(self):
        for field in probe.IDENTITY_FIELDS:
            with self.subTest(field=field):
                rows = records()
                rows[1][field] = 999 if field in ("pid", "parentPid") else "0" * len(rows[1][field])
                result = assess(rows)
                self.incomplete(result, "RECORD_IDENTITY_MISMATCH")
                self.assertEqual(result["validPrefixRecords"], 1)

    def test_sequence_gap_cannot_be_rehashed_into_validity(self):
        rows = records()
        rows[1]["sequence"] = 2
        self.incomplete(assess(rows), "SEQUENCE_MISMATCH")

    def test_hash_chain_mismatch_is_rejected(self):
        raw = encode(records())
        lines = raw.splitlines(keepends=True)
        last = json.loads(lines[-1])
        last["priorRecordSha256"] = "0" * 64
        lines[-1] = (json.dumps(last) + "\n").encode()
        self.incomplete(probe.parse_chain(b"".join(lines), EXPECTED, NORMAL), "RECORD_CHAIN_MISMATCH")

    def test_duplicate_json_key_is_rejected(self):
        raw = encode(records()).replace(b'"sequence":0', b'"sequence":0,"sequence":0', 1)
        self.incomplete(probe.parse_chain(raw, EXPECTED, NORMAL), "DUPLICATE_JSON_KEY")

    def test_unknown_or_payload_field_is_rejected_without_echoing_it(self):
        rows = records()
        rows[1]["payload"] = "synthetic-private-control"
        result = assess(rows)
        self.incomplete(result, "RECORD_FIELDS")
        self.assertNotIn("synthetic-private-control", json.dumps(result))

    def test_nan_and_boolean_counter_are_not_numbers(self):
        raw = encode(records()).replace(b'"rssBytes":1000', b'"rssBytes":NaN', 1)
        self.incomplete(probe.parse_chain(raw, EXPECTED, NORMAL), "NONFINITE_JSON")
        rows = records()
        rows[1]["rows"][0][0] = True
        self.incomplete(assess(rows), "SPAN_COUNTS")

    def test_unfinished_span_is_never_a_complete_checkpoint(self):
        rows = records()
        rows[-1]["openLabels"] = [0]
        self.incomplete(assess(rows), "UNFINISHED_SPANS")

    def test_thrown_count_must_account_for_each_entered_call(self):
        rows = records()
        rows[1]["rows"][0][2] = 1
        self.incomplete(assess(rows), "SPAN_COMPLETION_COUNT")

    def test_invalid_durations_and_reversed_counters(self):
        for bad in ("-1", "00", "1.5", 2, "9" * 25):
            with self.subTest(value=bad):
                rows = records()
                rows[1]["rows"][0][3] = bad
                self.incomplete(assess(rows), "DURATION_FORMAT")
        rows = records()
        rows[-1]["rows"][0] = [31, 31, 0, "310", "155", "10"]
        rows[-1]["completedDisconnectCallbacks"] = 31
        self.incomplete(assess(rows), "SPAN_COUNTER_REVERSED")

    def test_exclusive_time_cannot_exceed_its_interval_or_inclusive_time(self):
        rows = records()
        rows[1]["rows"][0][4] = "321"
        self.incomplete(assess(rows), "SPAN_DURATION_RELATION")
        rows = records()
        rows[-1]["rows"][0][3:] = ["99999", "99999", "99999"]
        self.incomplete(assess(rows), "EXCLUSIVE_EXCEEDS_INTERVAL")

    def test_diagnostic_error_and_record_after_final(self):
        rows = records()
        rows[-1]["errorCode"] = "CONTROL_ERROR"
        self.incomplete(assess(rows), "RECORDED_DIAGNOSTIC_ERROR")
        rows = records()
        extra = copy.deepcopy(rows[-1])
        extra.update(sequence=3, stage="checkpoint", triggerMask=1, monotonicNs="20000")
        rows.append(extra)
        self.incomplete(assess(rows), "RECORD_AFTER_FINAL")

    def test_write_sequence_and_monotonic_overhead_are_bound(self):
        rows = records()
        rows[1]["completedWrites"][0] = 0
        self.incomplete(assess(rows), "COMPLETED_WRITE_SEQUENCE")
        rows = records()
        rows[-1]["completedWrites"][1] = "6"
        self.incomplete(assess(rows), "WRITE_DURATION_RELATION")
        rows = records()
        rows[-1]["completedWrites"] = [2, "6", "6"]
        self.incomplete(assess(rows), "WRITE_COUNTER_REVERSED")

    def test_expected_profile_and_stage_are_not_optional(self):
        for field, value, code in (
            ("profile", "other", "PROFILE_MISMATCH"),
            ("schemaVersion", True, "RECORD_SCHEMA"),
            ("stage", "final", "STAGE_ORDER"),
        ):
            with self.subTest(field=field):
                rows = records()
                rows[0][field] = value
                self.incomplete(assess(rows), code)

    def test_trigger_requires_actual_completed_boundary(self):
        rows = records()
        rows[1]["triggerMask"] = 2
        self.incomplete(assess(rows), "MANAGER_TRIGGER")
        rows = records()
        rows[1]["triggerMask"] = 4
        self.incomplete(assess(rows), "DRAIN_TRIGGER")
        rows = records()
        rows[1]["triggerMask"] = 0
        self.incomplete(assess(rows), "TRIGGER_STAGE")

    def test_original_observer_and_fixture_stage_identity_are_bound(self):
        driver, server = original_observation()
        hashes = {field: EXPECTED[field] for field in probe.HASH_FIELDS}
        result = probe.assess(driver, server, encode(records()), EXPECTED["sourceCommit"], OBSERVER, hashes)
        self.assertEqual(result["status"], "RECORDED_WITH_LIMITS")
        self.assertTrue(result["originalObserverVerified"])
        wrong = json.loads(driver)
        wrong["shutdownGuardMs"] = 5001
        self.incomplete(probe.assess(json.dumps(wrong).encode(), server, encode(records()),
                                   EXPECTED["sourceCommit"], OBSERVER, hashes),
                        "ORIGINAL_GUARD_CHANGED")

    def test_missing_original_arming_and_incomplete_original_stop_stay_incomplete(self):
        hashes = {field: EXPECTED[field] for field in probe.HASH_FIELDS}
        driver, server = original_observation(stages=1)
        result = probe.assess(driver, server, encode(records()), EXPECTED["sourceCommit"], OBSERVER, hashes)
        self.incomplete(result, "ORIGINAL_FIXTURE_STAGES_INCOMPLETE")
        self.assertEqual(result["validPrefixRecords"], 3)
        self.incomplete(probe.assess(driver, b"", encode(records()),
                                   EXPECTED["sourceCommit"], OBSERVER, hashes),
                        "ORIGINAL_ARMING_REQUIRED")


    def test_ready_and_final_are_ordered_against_same_child_original_stamps(self):
        hashes = {field: EXPECTED[field] for field in probe.HASH_FIELDS}
        driver, server = original_observation()
        rows = records()
        rows[0]["monotonicNs"] = "200"
        self.incomplete(probe.assess(driver, server, encode(rows),
                                   EXPECTED["sourceCommit"], OBSERVER, hashes),
                        "READY_AFTER_ORIGINAL_ARMING")
        server_rows = [json.loads(line) for line in server.splitlines()]
        server_rows[-1]["monotonicNs"] = "20000"
        altered = b"".join((json.dumps(row) + "\n").encode() for row in server_rows)
        self.incomplete(probe.assess(driver, altered, encode(records()),
                                   EXPECTED["sourceCommit"], OBSERVER, hashes),
                        "FINAL_BEFORE_ORIGINAL_STOP")

    def test_record_and_file_caps_cannot_be_bypassed(self):
        self.incomplete(probe.parse_chain(b"x" * (probe.MAX_BYTES + 1), EXPECTED, NORMAL),
                        "ATTRIBUTION_FILE_SIZE")
        self.incomplete(probe.parse_chain(b"{}\n" * (probe.MAX_RECORDS + 1), EXPECTED, NORMAL),
                        "RECORD_CAP")
        self.incomplete(probe.parse_chain(b" " * probe.MAX_RECORD_BYTES + b"\n", EXPECTED, NORMAL),
                        "RECORD_BYTE_CAP")

    def test_known_attribution_oracle_rejects_a_relabelled_aggregate(self):
        def known_oracle(result):
            self.assertEqual(result["spans"][10]["entered"], 32)
            self.assertEqual(result["spans"][2]["entered"], 0)
            self.assertEqual(result["spans"][10]["inclusiveNs"], "160")
        normal = assess()
        known_oracle(normal)
        fault = copy.deepcopy(normal)
        fault["spans"][2], fault["spans"][10] = fault["spans"][10], fault["spans"][2]
        with self.assertRaises(AssertionError):
            known_oracle(fault)

    def test_private_bounded_file_reader_rejects_mode_and_symlink(self):
        with tempfile.TemporaryDirectory(prefix="tql-attribution-parser-") as directory:
            path = Path(directory) / "receipt"
            path.write_bytes(b"synthetic\n")
            path.chmod(0o600)
            self.assertEqual(probe.read_bounded(path, 20), b"synthetic\n")
            path.chmod(0o644)
            with self.assertRaises(probe.AttributionError):
                probe.read_bounded(path, 20)
            path.chmod(0o600)
            link = Path(directory) / "link"
            link.symlink_to(path)
            with self.assertRaises(OSError):
                probe.read_bounded(link, 20)
            self.assertIsNone(probe.read_bounded(Path(directory) / "missing", 20))

    def test_deliberately_incomplete_exit_is_not_zero(self):
        result = assess(exit_value={"code": 3, "signal": None})
        self.incomplete(result, "NORMAL_EXIT_NOT_OBSERVED")
        self.assertEqual(result["originalExit"]["code"], 3)


if __name__ == "__main__":
    unittest.main()
