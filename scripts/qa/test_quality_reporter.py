"""Fake transport tests of the reporter; these are never mail delivery receipts."""
import copy
import fcntl
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import quality_reporter as qr


ROOT_IDENTITY = {
    "project": "Tadazz", "project_id": qr.PROJECT_ID,
    "conversation_id": "conv-703cd917c1a946d7adc87853914a85d2",
    "run": "chat-4530827812a2436c82b50b403a584149",
    "agent_id": "agent-86734a17903b48738b17d568aead98b6", "agent_kind": "chatgpt",
}


class QualityReporterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tql-reporter-fixture-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.now = 1796601600
        self.hb_path = self.root / "heartbeat.json"
        self.qa_path = self.root / "quality.json"
        self.config = {
            "schemaVersion": 1, "run_id": "tql-report-test-20261207-abc12345",
            "to": qr.RECIPIENT, "from": qr.SENDER,
            "start_epoch": self.now, "end_epoch": self.now + qr.WINDOW,
            "heartbeat_path": str(self.hb_path), "quality_report_path": str(self.qa_path),
            "identity": dict(ROOT_IDENTITY),
        }
        self.calls = []
        self.directory = self.root / self.config["run_id"]
        self.reporter = qr.Reporter(self.config, self.directory, self.transport)
        self.write_hb()
        self.write_qa()

    def write_hb(self, at=None, state="working", collector=None, identity=None):
        at = self.now if at is None else at
        data = {"schema_version": 3, "collected_at": at if collector is None else collector,
                "projects": [{"project_id": qr.PROJECT_ID,
                    "agent_sessions": [{**(identity or ROOT_IDENTITY), "state": state, "at": at,
                        "stage": "בודק תרחישים במערכת מבודדת", "evidence": "fixture only"}]}]}
        self.hb_path.write_text(json.dumps(data), encoding="utf-8")
        return data

    def qa_data(self, at=None, verdict="NO_GO"):
        at = self.now if at is None else at
        status = "PASS" if verdict == "GO" else "NOT_RUN"
        return {"schemaVersion": 1, "verdict": verdict, "generatedAt": qr.stamp(at),
                "runGeneratedAt": qr.stamp(at), "candidate": {"commit": "a" * 40,
                    "imageDigest": "sha256:" + "b" * 64, "configDigest": "c" * 64},
                "environment": "isolated-test-fixture", "inventoryComplete": True,
                "coverage": {"inventory": 18, "executed": 18 if verdict == "GO" else 0,
                    "passed": 18 if verdict == "GO" else 0, "failed": 0, "blocked": 0,
                    "notRun": 0 if verdict == "GO" else 18, "notApplicable": 0,
                    "criticalRequired": 18, "criticalPassed": 18 if verdict == "GO" else 0},
                "blockers": [] if verdict == "GO" else ["Required real provider evidence NOT_RUN"],
                "scenarios": [{"id": f"TQL-{i:02d}-fixture", "lane": f"TQL-{i:02d}",
                               "status": status, "severity": "P1", "mandatory": True} for i in range(18)],
                "defects": []}

    def write_qa(self, at=None, verdict="NO_GO", data=None):
        data = data or self.qa_data(at, verdict)
        self.qa_path.write_text(json.dumps(data), encoding="utf-8")
        return data

    def transport(self, config, request):
        self.calls.append(copy.deepcopy(request))
        return {"ok": True, "status": "accepted", "slot": request["slot"],
                "message_id": "synthetic-message-id-" + request["slot"],
                "to": qr.RECIPIENT, "from": qr.SENDER, "payload_sha256": qr.payload_sha(request)}

    def state(self):
        return json.loads(self.reporter.path.read_text())

    def body(self, at=None):
        at = self.now if at is None else at
        observation = qr.observe(self.config, at)
        return qr.render(self.config, "preview", at, at, observation)["text"]

    def test_recipient_sender_window_and_old_run_cannot_be_changed(self):
        for key, value in (("to", "someone@example.invalid"), ("from", "wrong@example.invalid"),
                           ("run_id", "fleet26h-20261204T1425Z"), ("end_epoch", self.now + 60)):
            config = {**self.config, key: value}
            with self.subTest(key=key), self.assertRaises(qr.ReporterError):
                qr.validate_config(config)

    def test_missing_quality_report_is_unknown_without_success_counts(self):
        self.qa_path.unlink()
        observed = qr.quality_observation(self.config, self.now)
        self.assertEqual(observed["effectiveVerdict"], "UNKNOWN")
        self.assertNotIn("coverage", observed)
        body = self.body()
        self.assertIn("UNKNOWN", body)
        self.assertNotIn("18 עברו", body)

    def test_exact_root_identity_required_other_working_agents_cannot_qualify(self):
        self.write_hb(identity={**ROOT_IDENTITY, "agent_id": "agent-different-root"})
        observed = qr.heartbeat_observation(self.config, self.now)
        self.assertFalse(observed["fresh"])
        self.assertFalse(observed["completed"])
        self.assertIn("לא ניתן לקבוע", self.body())

    def test_stale_root_even_fresh_collector_never_claims_current_activity(self):
        self.write_hb(at=self.now - 601, collector=self.now)
        observed = qr.heartbeat_observation(self.config, self.now)
        self.assertFalse(observed["fresh"])
        self.assertEqual(observed["status"], "STALE")
        self.assertIn("לא ניתן לקבוע", self.body())
        self.assertNotIn(qr.STATE_LABELS["working"], self.body())

    def test_stale_collector_cannot_resurrect_fresh_root_record(self):
        self.write_hb(at=self.now, collector=self.now - 601)
        observed = qr.heartbeat_observation(self.config, self.now)
        self.assertFalse(observed["fresh"])
        self.assertEqual(observed["error"], "future_heartbeat")

    def test_other_run_done_and_stale_done_do_not_stop_reporting(self):
        for identity, at in (({**ROOT_IDENTITY, "run": "chat-another-run-12345678"}, self.now),
                             (ROOT_IDENTITY, self.now - 601)):
            self.write_hb(at=at, state="done", collector=self.now, identity=identity)
            self.assertFalse(qr.heartbeat_observation(self.config, self.now)["completed"])
        result = self.reporter.tick(self.now)
        self.assertEqual(result["slot"], "opening")
        self.assertIsNone(self.state()["stopped"])

    def test_stale_green_report_is_unknown_even_if_re_rendered_now(self):
        data = self.qa_data(self.now - 1801, "GO")
        data["generatedAt"] = qr.stamp(self.now)
        self.write_qa(data=data)
        observed = qr.quality_observation(self.config, self.now)
        self.assertEqual(observed["status"], "STALE")
        self.assertEqual(observed["effectiveVerdict"], "UNKNOWN")
        self.assertIn("אינו קביעה עדכנית", self.body())

    def test_denominator_tampering_and_false_green_are_unknown(self):
        cases = []
        wrong_counts = self.qa_data()
        wrong_counts["coverage"]["passed"] = 18
        cases.append(wrong_counts)
        open_critical = self.qa_data(verdict="GO")
        open_critical["defects"] = [{"id": "critical", "severity": "P1", "status": "OPEN"}]
        cases.append(open_critical)
        image_missing = self.qa_data(verdict="GO")
        image_missing["candidate"]["imageDigest"] = None
        cases.append(image_missing)
        for data in cases:
            self.write_qa(data=data)
            with self.subTest(data=data["coverage"]):
                self.assertEqual(qr.quality_observation(self.config, self.now)["effectiveVerdict"], "UNKNOWN")

    def test_source_only_pass_counts_with_null_identities_preserve_no_go(self):
        data = self.qa_data(verdict="GO")
        data["verdict"] = "NO_GO"
        data["candidate"].update(imageDigest=None, configDigest=None)
        data["blockers"] = ["Exact candidate image/config identity is unverified"]
        data["defects"] = [{"id": "pending", "severity": "P1", "status": "FIXED_PENDING_RETEST"}]
        self.write_qa(data=data)
        observed = qr.quality_observation(self.config, self.now)
        self.assertEqual(observed["effectiveVerdict"], "NO_GO")
        self.assertEqual(observed["coverage"]["passed"], 18)
        self.assertIn("Image: לא אומת", self.body())

    def test_missing_heartbeat_never_written_or_forged_by_tick(self):
        self.hb_path.unlink()
        result = self.reporter.tick(self.now)
        self.assertEqual(result["status"], "accepted")
        self.assertFalse(self.hb_path.exists())
        self.assertIn("לא ניתן לקבוע", self.calls[0]["text"])

    def test_accepted_slot_is_not_sent_again_on_restart(self):
        self.reporter.tick(self.now)
        restarted = qr.Reporter(self.config, self.directory, self.transport)
        result = restarted.tick(self.now + 60)
        self.assertEqual(result["status"], "already_accepted")
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.state()["slots"]["opening"]["attempts"], 1)

    def test_uncertain_send_retries_identical_snapshot_despite_new_results(self):
        def uncertain(config, request):
            self.calls.append(copy.deepcopy(request))
            raise qr.ReporterError("synthetic_response_lost")
        self.reporter.transport = uncertain
        self.assertEqual(self.reporter.tick(self.now)["status"], "delivery_unconfirmed")
        first = self.state()["slots"]["opening"]["payload_sha256"]
        self.write_qa(self.now + 300, "GO")
        self.write_hb(self.now + 300)
        self.reporter.transport = self.transport
        self.reporter.tick(self.now + 300)
        self.assertEqual(self.calls[0], self.calls[1])
        self.assertEqual(first, self.state()["slots"]["opening"]["payload_sha256"])
        self.assertNotIn("18 עברו", self.calls[1]["text"])

    def test_changed_local_payload_or_schedule_fails_closed(self):
        self.reporter.tick(self.now)
        changed = {**self.config, "start_epoch": self.now + 1, "end_epoch": self.now + qr.WINDOW + 1}
        with self.assertRaisesRegex(qr.ReporterError, "immutable_run_config_conflict"):
            qr.Reporter(changed, self.directory, self.transport).tick(self.now + 60)
        state = self.state()
        state["slots"]["opening"]["request"]["text"] = "changed"
        self.reporter.path.write_text(json.dumps(state))
        with self.assertRaisesRegex(qr.ReporterError, "immutable_message_slot_conflict"):
            self.reporter.tick(self.now + 60)
        self.assertEqual(len(self.calls), 1)

    def test_missed_slots_recorded_without_fabricated_backlog(self):
        self.reporter.tick(self.now)
        self.reporter.tick(self.now + 3 * qr.INTERVAL + 70)
        self.assertEqual([row["slot"] for row in self.calls], ["opening", "report-03"])
        self.assertEqual(self.state()["slots"]["report-01"]["status"], "missed")
        self.assertEqual(self.state()["slots"]["report-02"]["status"], "missed")
        self.assertIn("אינו משחזר מצב היסטורי", self.calls[-1]["text"])
        self.assertIn("משבצות קודמות שלא נוצר בהן דיווח: 2", self.calls[-1]["text"])

    def test_old_uncertain_payload_not_replayed_in_new_slot(self):
        def uncertain(config, request):
            self.calls.append(copy.deepcopy(request))
            raise qr.ReporterError("synthetic_timeout")
        self.reporter.transport = uncertain
        self.reporter.tick(self.now)
        self.reporter.transport = self.transport
        self.reporter.tick(self.now + qr.INTERVAL)
        self.assertEqual(self.calls[-1]["slot"], "report-01")
        self.assertEqual(self.state()["slots"]["opening"]["status"], "delivery_unconfirmed")

    def test_root_done_sends_one_honest_completion_and_stops_early(self):
        self.reporter.tick(self.now)
        self.write_hb(self.now + 90, state="done")
        done = self.reporter.tick(self.now + 90)
        self.assertEqual(done["slot"], "alert-completed")
        self.assertEqual(done["stopped"], "root_reported_done")
        self.assertIn("NO_GO", self.calls[-1]["text"])
        self.assertNotEqual(self.calls[-1]["slot"], "final")  # Relay rejects early final.
        self.assertEqual(self.reporter.tick(self.now + 1800)["status"], "stopped")
        self.assertEqual(len(self.calls), 2)

    def test_end_has_one_final_no_duplicate_report_52_and_no_extended_window(self):
        self.reporter.tick(self.now)
        result = self.reporter.tick(self.now + qr.WINDOW)
        self.assertEqual(result["slot"], "final")
        self.assertEqual(result["stopped"], "window_ended")
        self.assertNotIn("report-52", self.state()["slots"])
        self.reporter.tick(self.now + qr.WINDOW + 10000)
        self.assertEqual(len(self.calls), 2)

    def test_expired_window_never_sends_even_when_final_was_missed(self):
        self.reporter.tick(self.now)
        result = self.reporter.tick(self.now + qr.WINDOW + qr.GRACE + 1)
        self.assertEqual(result["reason"], "window_ended_delivery_unverified")
        self.assertEqual(len(self.calls), 1)

    def test_final_retries_only_during_existing_relay_grace(self):
        self.reporter.tick(self.now)
        self.reporter.transport = lambda *_: (_ for _ in ()).throw(qr.ReporterError("synthetic_timeout"))
        self.reporter.tick(self.now + qr.WINDOW)
        self.reporter.transport = self.transport
        result = self.reporter.tick(self.now + qr.WINDOW + 60)
        self.assertEqual(result["slot"], "final")
        self.assertEqual(result["status"], "accepted")

    def test_uncertain_retry_is_bounded_and_no_early_retry(self):
        def uncertain(config, request):
            self.calls.append(copy.deepcopy(request))
            raise qr.ReporterError("synthetic_timeout")
        self.reporter.transport = uncertain
        self.reporter.tick(self.now)
        self.assertEqual(self.reporter.tick(self.now + 20)["status"], "retry_deferred")
        for i in range(1, 6):
            self.reporter.tick(self.now + i * 300)
        self.reporter.tick(self.now + 1799)
        self.assertEqual(len(self.calls), 6)

    def test_new_run_cannot_start_from_an_expired_or_far_future_window(self):
        for now in (self.now + 301, self.now - 301):
            with self.assertRaisesRegex(qr.ReporterError, "new_run_start_is_not_fresh"):
                self.reporter.tick(now)
        self.assertEqual(self.calls, [])

    def test_second_process_cannot_send_while_slot_lock_is_held(self):
        self.directory.mkdir()
        with (self.directory / "reporter.lock").open("a+") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaisesRegex(qr.ReporterError, "reporter_busy"):
                self.reporter.tick(self.now)
        self.assertEqual(self.calls, [])

    def test_wrong_provider_receipt_never_marks_accepted(self):
        def invalid(config, request):
            return {**self.transport(config, request), "to": "someone@example.invalid"}
        self.reporter.transport = invalid
        result = self.reporter.tick(self.now)
        self.assertEqual(result["status"], "delivery_unconfirmed")
        self.assertEqual(self.state()["slots"]["opening"]["status"], "pending")

    def test_symlink_to_existing_fleet_ledger_is_rejected_without_writing_it(self):
        old = self.root / "old-ledger.json"
        old.write_text("preserve-original")
        self.directory.mkdir()
        self.reporter.path.symlink_to(old)
        with self.assertRaisesRegex(qr.ReporterError, "symlink_state_file"):
            self.reporter.tick(self.now)
        self.assertEqual(old.read_text(), "preserve-original")

    def test_production_transport_pins_relay_and_fresh_config_without_credentials(self):
        request = qr.render(self.config, "opening", self.now, self.now, qr.observe(self.config, self.now))
        receipt = self.transport(self.config, request)
        with patch.object(qr.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, json.dumps(receipt).encode(), b"")) as run:
            qr.production_transport(self.config, request)
        argv = run.call_args.args[0]
        self.assertIn("-oStrictHostKeyChecking=yes", argv)
        self.assertIn(qr.RELAY_SHA256, argv[-1])
        self.assertIn("/var/lib/tadazz-quality-reports/" + self.config["run_id"] + "/mail_config.json", argv[-1])
        self.assertIn("relay_config_conflict", argv[-1])
        self.assertNotIn("RESEND_API_KEY", argv[-1])
        self.assertEqual(run.call_args.kwargs["input"], qr.encoded(request))

    def test_cli_default_preview_writes_no_state_and_send_requires_flag(self):
        config_path = self.root / "config.json"
        config_path.write_text(json.dumps(self.config))
        source = Path(qr.__file__)
        preview = subprocess.run([sys.executable, str(source), "--config", str(config_path)], capture_output=True, text=True)
        self.assertEqual(preview.returncode, 0, preview.stderr)
        self.assertEqual(json.loads(preview.stdout)["slot"], "preview")
        refused = subprocess.run([sys.executable, str(source), "--config", str(config_path), "tick"], capture_output=True, text=True)
        self.assertEqual(refused.returncode, 1)
        self.assertIn("sending_requires_explicit_send_flag", refused.stdout)
        self.assertFalse(self.reporter.path.exists())


if __name__ == "__main__":
    unittest.main()
