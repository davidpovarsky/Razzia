"""Synthetic parser controls; these are not Tadazz load receipts."""
import json
import unittest
from socket_shutdown_observation import assess, DRIVER_START, DRIVER_GUARD, SERVER_STAGES

SOURCE = "a" * 40
HASH = "b" * 64
RUN = "12345678-1234-1234-1234-123456789abc"

def event(stage, i, **fields):
    return {"stage": stage, "sequence": i, "at": "2026-12-07T00:00:00.000Z",
            "monotonicNs": str((i + 1) * 1000000), **fields}

def pair(count=8, guard=False, code=0, signal=None):
    stages = DRIVER_START + (DRIVER_GUARD if guard else []) + ["child-exit"]
    events = [event(stage, i) for i, stage in enumerate(stages)]
    by = {row["stage"]: row for row in events}
    by["child-bound"]["childPid"] = 102
    by["disconnect-loop-before"]["socketEntries"] = 3
    by["signal-request"]["signal"] = "SIGTERM"
    by["signal-send-result"]["sent"] = True
    if guard:
        by["guard-send-result"]["sent"] = True
    by["child-exit"].update({"code": code, "signal": signal})
    identity = {"sourceCommit": SOURCE, "observerModuleSha256": HASH, "runId": RUN,
                "parentPid": 101, "schemaVersion": 1}
    driver = {**identity, "diagnosticOnly": True, "childPid": 102,
              "shutdownGuardMs": 5000, "originalExit": {"code": code, "signal": signal},
              "events": events, "errors": []}
    rows = [{**identity, "pid": 102, **event(stage, i)}
            for i, stage in enumerate(SERVER_STAGES[:count])]
    return driver, rows

def evaluate(driver, rows):
    return assess(None if driver is None else json.dumps(driver).encode(),
                  None if rows is None else b"".join(json.dumps(r).encode() + b"\n" for r in rows),
                  SOURCE, HASH)

class ShutdownObservationTests(unittest.TestCase):
    def scoped(self, result):
        self.assertTrue(result["diagnosticOnly"])
        self.assertFalse(result["originalAcceptanceOverridden"])
        self.assertFalse(result["causalDiagnosisEstablished"])
        self.assertNotEqual(result["status"], "PASS")

    def incomplete(self, result, problem=None):
        self.scoped(result)
        self.assertEqual(result["status"], "INCOMPLETE")
        if problem:
            self.assertIn(problem, result["problems"])

    def test_full_normal_is_only_collected(self):
        result = evaluate(*pair())
        self.scoped(result)
        self.assertEqual(result["status"], "COLLECTED")
        self.assertEqual(result["problems"], [])
        self.assertTrue(result["handlerEntryObserved"])
        self.assertEqual(result["lastObservedFixtureStage"], "before-exit")
        self.assertFalse(result["guardFiringObserved"])

    def test_guard_before_entry_is_not_starvation_proof(self):
        result = evaluate(*pair(1, True, None, "SIGKILL"))
        self.incomplete(result, "FIXTURE_STAGE_RECORDS_INCOMPLETE")
        self.assertFalse(result["handlerEntryObserved"])
        self.assertEqual(result["lastObservedFixtureStage"], "signals-armed")
        self.assertEqual(result["terminationObservation"], "DRIVER_GUARD_SEND_RECORDED")

    def test_guard_after_entry_retains_actual_last_stage(self):
        result = evaluate(*pair(4, True, None, "SIGKILL"))
        self.incomplete(result, "NORMAL_FIXTURE_EXIT_NOT_OBSERVED")
        self.assertTrue(result["handlerEntryObserved"])
        self.assertEqual(result["lastObservedFixtureStage"], "reconciliation-returned")

    def test_sigkill_without_confirmed_guard_remains_unattributed(self):
        for guard in [False, True]:
            driver, rows = pair(8, guard, None, "SIGKILL")
            if guard:
                next(r for r in driver["events"] if r["stage"] == "guard-send-result")["sent"] = False
            result = evaluate(driver, rows)
            self.incomplete(result, "NORMAL_FIXTURE_EXIT_NOT_OBSERVED")
            self.assertEqual(result["terminationObservation"], "SIGKILL_WITHOUT_CONFIRMED_DRIVER_GUARD_SEND")

    def test_false_signal_send_is_incomplete(self):
        driver, rows = pair()
        driver["events"][4]["sent"] = False
        self.incomplete(evaluate(driver, rows), "SIGNAL_SEND_NOT_CONFIRMED")

    def test_before_exit_stamp_does_not_prove_completed_exit(self):
        driver, rows = pair(8, True, None, "SIGKILL")
        self.assertEqual(rows[-1]["stage"], "before-exit")
        self.incomplete(evaluate(driver, rows), "NORMAL_FIXTURE_EXIT_NOT_OBSERVED")

    def test_missing_empty_and_all_partial_prefixes_are_incomplete(self):
        for rows, problem in [(None, "SERVER_FILE_MISSING"), ([], "SERVER_RECORDS_MISSING")]:
            result = evaluate(pair()[0], rows)
            self.incomplete(result, problem)
            self.assertIsNone(result["handlerEntryObserved"])
        for count in range(1, 8):
            with self.subTest(count=count):
                self.incomplete(evaluate(*pair(count)), "FIXTURE_STAGE_RECORDS_INCOMPLETE")

    def test_malformed_truncated_oversized_server_fail_closed(self):
        driver, rows = pair()
        for raw, problem in [
            (json.dumps(rows[0]).encode(), "SERVER_PARTIAL_LAST_RECORD"),
            (b"{broken}\n", "MALFORMED_OBSERVATION"),
            (b"x" * 16385, "SERVER_FILE_SIZE"),
            (b"\n", "SERVER_RECORD_COUNT"),
            (b"null\n", "SERVER_RECORD_OBJECT"),
        ]:
            with self.subTest(problem=problem):
                self.incomplete(assess(json.dumps(driver).encode(), raw, SOURCE, HASH), problem)

    def test_server_identity_fields_are_bound(self):
        for key, bad in {"sourceCommit": "c"*40, "observerModuleSha256": "d"*64,
                         "runId": "ffffffff-1234-1234-1234-123456789abc",
                         "pid": 103, "parentPid": 104}.items():
            with self.subTest(key=key):
                driver, rows = pair()
                rows[3][key] = bad
                self.incomplete(evaluate(driver, rows))

    def test_stage_sequence_clock_and_schema_faults_fail_closed(self):
        for key, bad, problem in [
            ("stage", "signals-armed", "SERVER_STAGE_ORDER"),
            ("sequence", 9, "EVENT_SEQUENCE_MISMATCH"),
            ("sequence", True, "EVENT_SEQUENCE_MISMATCH"),
            ("monotonicNs", "0", "MONOTONIC_CLOCK_REVERSED"),
            ("monotonicNs", "-1", "MONOTONIC_TIMESTAMP_REQUIRED"),
            ("at", "2026-12-07T01:00:00+01:00", "UTC_TIMESTAMP_REQUIRED"),
            ("schemaVersion", True, "SERVER_SCHEMA"),
        ]:
            with self.subTest(key=key, bad=bad):
                driver, rows = pair()
                rows[3][key] = bad
                self.incomplete(evaluate(driver, rows), problem)

    def test_recorded_diagnostic_error_is_incomplete(self):
        driver, rows = pair(3)
        rows[-1].update({"stage": "diagnostic-error", "errorCode": "EIO"})
        result = evaluate(driver, rows)
        self.incomplete(result, "SERVER_RECORDED_ERROR")
        self.assertIsNone(result["handlerEntryObserved"])

    def test_driver_guard_identity_schema_exit_faults_fail_closed(self):
        for key, bad, problem in [
            ("shutdownGuardMs", 5001, "ORIGINAL_GUARD_CHANGED"),
            ("schemaVersion", True, "DRIVER_SCHEMA"),
            ("sourceCommit", "c"*40, "SOURCE_MISMATCH"),
            ("observerModuleSha256", "d"*64, "OBSERVER_HASH_MISMATCH"),
            ("parentPid", True, "PROCESS_IDENTITY_REQUIRED"),
            ("childPid", 101, "PROCESS_IDENTITY_REQUIRED"),
            ("errors", ["EIO"], "DRIVER_RECORDED_ERROR"),
            ("diagnosticOnly", False, "DIAGNOSTIC_SCOPE_REQUIRED"),
            ("originalExit", {"code": None, "signal": None}, "CHILD_EXIT_INVALID"),
        ]:
            with self.subTest(key=key):
                driver, rows = pair()
                driver[key] = bad
                self.incomplete(evaluate(driver, rows), problem)

    def test_driver_event_binding_order_and_exit_match_are_required(self):
        for index, key, bad, problem in [
            (0, "childPid", 103, "CHILD_BINDING_MISMATCH"),
            (2, "stage", "signal-request", "DRIVER_STAGE_ORDER"),
            (5, "code", 1, "CHILD_EXIT_MISMATCH"),
            (1, "socketEntries", True, "SOCKET_ENTRY_COUNT_REQUIRED"),
        ]:
            driver, rows = pair()
            driver["events"][index][key] = bad
            self.incomplete(evaluate(driver, rows), problem)

    def test_missing_malformed_oversized_driver_fail_closed(self):
        for raw, problem in [(None, "DRIVER_FILE_MISSING"), (b"", "DRIVER_FILE_SIZE"),
                             (b"x"*16385, "DRIVER_FILE_SIZE"), (b"{", "MALFORMED_OBSERVATION")]:
            with self.subTest(problem=problem):
                self.incomplete(assess(raw, None, SOURCE, HASH), problem)

    def test_expected_source_and_observer_digest_are_required(self):
        driver, rows = pair()
        raw = json.dumps(driver).encode()
        server = b"".join(json.dumps(row).encode()+b"\n" for row in rows)
        self.incomplete(assess(raw, server, "not-a-commit", HASH), "EXPECTED_SOURCE_REQUIRED")
        self.incomplete(assess(raw, server, SOURCE, "not-a-hash"), "EXPECTED_OBSERVER_HASH_REQUIRED")

if __name__ == "__main__":
    unittest.main()
