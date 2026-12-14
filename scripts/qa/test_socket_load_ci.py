"""Fail-closed evidence checks using the preserved real701 250-client receipt.

These tests mutate receipt copies, not the engine. The separate CI wrapper also
runs a real20-client engine-score mutation; a unit fixture is not that proof.
"""
from copy import deepcopy
import gzip
import importlib.util
import json
import os
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location(
    "socket_load_ci", Path(__file__).with_name("socket_load_ci.py")
)
lab = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(lab)
BASE = (
    Path(__file__).resolve().parents[2]
    / "docs/quality-lab/evidence/answer-progress-20261207/before"
)


PHASE_PUBLICATION_CONTROL = r"""
import assert from "node:assert/strict"
import fs from "node:fs"
import { join } from "node:path"
import vm from "node:vm"

const [mode, directory, source, phaseJson] = process.argv.slice(1)
const phases = JSON.parse(phaseJson)
const phasePath = join(directory, "phase.txt")
const pendingPath = phasePath + ".owned-control.tmp"
const previous = "join-ramp"
const next = "start-rooms"
fs.writeFileSync(phasePath, previous, { flag: "wx", mode: 0o600 })
const checkpoints = []
let observations = []
let opened = undefined
let closeCount = 0
let unlinkCount = 0
const controlledWrite = (file, value) => {
  // The old path form opens with its original default "w". The current
  // producer supplies the already exclusively opened temporary descriptor.
  const ownsDescriptor = typeof file === "string"
  const descriptor = ownsDescriptor ? fs.openSync(file, "w") : file
  try {
    observations.push(fs.readFileSync(phasePath, "utf8").trim())
    fs.writeSync(descriptor, value.slice(0, 1))
    observations.push(fs.readFileSync(phasePath, "utf8").trim())
    if (mode === "write-failure") {
      throw new Error("Synthetic write failure")
    }
    fs.writeFileSync(descriptor, value.slice(1))
  } finally {
    if (ownsDescriptor) {
      fs.closeSync(descriptor)
    }
  }
}
const context = {
  phase: previous,
  phasePath,
  checkpoints,
  now: () => "controlled-publication-time",
  randomUUID: () => "owned-control",
  openSync: (path, flags, permissions) => {
    assert.equal(path, pendingPath)
    assert.equal(flags, "wx")
    assert.equal(permissions, 0o600)
    opened = fs.openSync(path, flags, permissions)
    return opened
  },
  writeFileSync: controlledWrite,
  closeSync: (descriptor) => {
    assert.equal(descriptor, opened)
    fs.closeSync(descriptor)
    closeCount += 1
  },
  renameSync: (from, to) => {
    assert.equal(from, pendingPath)
    assert.equal(to, phasePath)
    assert.equal(fs.readFileSync(from, "utf8"), next)
    if (mode === "rename-failure") {
      throw new Error("Synthetic rename failure")
    }
    fs.renameSync(from, to)
  },
  unlinkSync: (path) => {
    assert.equal(path, pendingPath)
    unlinkCount += 1
    fs.unlinkSync(path)
  },
}
const mark = vm.runInNewContext('"use strict";\n' + source + "\nmark", context)

if (mode === "window") {
  mark(next)
  assert.deepEqual(observations, [previous, previous])
  assert(observations.every((phase) => phases.includes(phase)))
  assert.equal(fs.readFileSync(phasePath, "utf8"), next)
  assert.equal(fs.statSync(phasePath).mode & 0o777, 0o600)
  assert.deepEqual(fs.readdirSync(directory), ["phase.txt"])
  assert.equal(closeCount, 1)
  assert.equal(unlinkCount, 0)
  assert.throws(() => fs.fstatSync(opened), { code: "EBADF" })
  assert.equal(checkpoints.length, 1)
  assert.equal(checkpoints[0].phase, next)
  assert.equal(checkpoints[0].at, "controlled-publication-time")
  const atomicObservations = [...observations]

  // Original direct-write statement, deliberately retained as a negative
  // control under the same deterministic empty/partial write observation.
  fs.writeFileSync(phasePath, previous)
  observations = []
  const directWrite = vm.runInNewContext(
    '"use strict";\n(name) => writeFileSync(phasePath, name)',
    context,
  )
  directWrite(next)
  assert.deepEqual(observations, ["", next.slice(0, 1)])
  assert(observations.every((phase) => !phases.includes(phase)))
  assert.equal(fs.readFileSync(phasePath, "utf8"), next)
  console.log(JSON.stringify({
    mode,
    atomicObservations,
    oldDirectWriteObservations: observations,
    finalPhase: next,
    checkpointCount: 1,
  }))
} else if (mode === "collision") {
  fs.writeFileSync(pendingPath, "unowned-for-this-publication", {
    flag: "wx",
    mode: 0o600,
  })
  assert.throws(() => mark(next), { code: "EEXIST" })
  assert.equal(fs.readFileSync(phasePath, "utf8"), previous)
  assert.equal(fs.readFileSync(pendingPath, "utf8"), "unowned-for-this-publication")
  assert.equal(opened, undefined)
  assert.equal(closeCount, 0)
  assert.equal(unlinkCount, 0)
  assert.equal(checkpoints.length, 0)
  console.log(JSON.stringify({ mode, previousPreserved: true, unownedPreserved: true }))
} else {
  assert(["write-failure", "rename-failure"].includes(mode))
  assert.throws(() => mark(next), /Synthetic (write|rename) failure/u)
  assert.equal(fs.readFileSync(phasePath, "utf8"), previous)
  assert.deepEqual(observations, [previous, previous])
  assert.deepEqual(fs.readdirSync(directory), ["phase.txt"])
  assert.equal(closeCount, 1)
  assert.equal(unlinkCount, 1)
  assert.throws(() => fs.fstatSync(opened), { code: "EBADF" })
  assert.equal(checkpoints.length, 0)
  console.log(JSON.stringify({
    mode,
    previousPreserved: true,
    descriptorClosed: true,
    ownedTemporaryRemoved: true,
    checkpointCount: 0,
  }))
}
"""


class SocketLoadEvidenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original = json.loads(
            gzip.decompress((BASE / "socket-load.json.gz").read_bytes())
        )
        cls.metrics = [
            json.loads(line)
            for line in gzip.decompress(
                (BASE / "server-metrics.ndjson.gz").read_bytes()
            ).decode().splitlines()
            if line.strip()
        ]
        cls.candidate = "701098f6c3807a31ff3e25005e4176778dfd06bd"
        cls.sources = cls.original["sourceSha256"]
        cls.harness = cls.original["harnessSha256"]

    def verify(self, receipt=None, metrics=None):
        return lab.verify_receipt(
            self.original if receipt is None else receipt,
            self.metrics if metrics is None else metrics,
            250,
            self.candidate,
            self.sources,
            self.harness,
        )

    def test_preserved_actual250_receipt_has_exact_functional_denominator(self):
        result = self.verify()
        self.assertEqual(result["status"], "PASS")
        self.assertEqual(result["acceptedAnswers"], 500)
        self.assertEqual(result["refusedDuplicates"], 500)
        self.assertEqual(result["exactDurableLedgers"], 2)
        self.assertIsNone(result["latencyThreshold"])

    def test_status_string_cannot_substitute_for_original_evidence(self):
        with self.assertRaises(lab.GateError):
            self.verify({"schemaVersion": 1, "status": "PASS"})

    def test_wrong_head_or_source_or_driver_is_rejected(self):
        variants = []
        receipt = deepcopy(self.original)
        receipt["candidate"]["commit"] = "0" * 40
        variants.append(receipt)
        receipt = deepcopy(self.original)
        receipt["sourceSha256"][lab.MUTATION_TARGET] = "0" * 64
        variants.append(receipt)
        receipt = deepcopy(self.original)
        receipt["harnessSha256"] = "0" * 64
        variants.append(receipt)
        for receipt in variants:
            with self.subTest(receipt=variants.index(receipt)):
                with self.assertRaises(lab.GateError):
                    self.verify(receipt)

    def test_resource_hold_is_not_a_passing_skip(self):
        for status in ("BLOCKED", "NOT_RUN", "FAIL"):
            with self.subTest(status=status):
                receipt = deepcopy(self.original)
                receipt["status"] = status
                with self.assertRaises(lab.GateError):
                    self.verify(receipt)

    def test_config_or_production_claim_cannot_widen_scope(self):
        for key, value in (("billingEnabled", True), ("accountsEnabled", True), ("gameSpeed", 5)):
            with self.subTest(key=key):
                receipt = deepcopy(self.original)
                receipt["config"][key] = value
                with self.assertRaises(lab.GateError):
                    self.verify(receipt)
        receipt = deepcopy(self.original)
        receipt["productionAcceptance"] = True
        with self.assertRaises(lab.GateError):
            self.verify(receipt)

    def test_missing_participant_or_duplicate_identity_is_rejected(self):
        receipt = deepcopy(self.original)
        receipt["participants"].pop()
        with self.assertRaises(lab.GateError):
            self.verify(receipt)
        receipt = deepcopy(self.original)
        receipt["participants"][1] = deepcopy(receipt["participants"][0])
        with self.assertRaises(lab.GateError):
            self.verify(receipt)

    def test_accepted_duplicate_is_rejected_even_with_green_totals(self):
        receipt = deepcopy(self.original)
        receipt["participants"][0]["duplicates"][0]["accepted"] = True
        with self.assertRaises(lab.GateError):
            self.verify(receipt)

    def test_personal_score_corruption_is_rejected(self):
        receipt = deepcopy(self.original)
        receipt["participants"][0]["resultPoints"][0]["points"] += 1
        with self.assertRaises(lab.GateError):
            self.verify(receipt)

    def test_durable_score_corruption_is_rejected_even_when_personal_results_match(self):
        receipt = deepcopy(self.original)
        receipt["resultLedgers"][0]["players"][0]["points"] += 1
        with self.assertRaises(lab.GateError):
            self.verify(receipt)
        receipt = deepcopy(self.original)
        receipt["resultLedgers"][0]["questions"][0]["playerAnswers"][0]["points"] += 1
        with self.assertRaises(lab.GateError):
            self.verify(receipt)

    def test_cross_room_durable_answer_is_rejected(self):
        receipt = deepcopy(self.original)
        answers = receipt["resultLedgers"][0]["questions"][0]["playerAnswers"]
        answers[0]["playerName"] = "TQL other room 000"
        with self.assertRaises(lab.GateError):
            self.verify(receipt)

    def test_missing_finish_or_phase_cannot_pass(self):
        receipt = deepcopy(self.original)
        receipt["participants"][0]["finalStatus"] = "WAIT"
        with self.assertRaises(lab.GateError):
            self.verify(receipt)
        receipt = deepcopy(self.original)
        receipt["checkpoints"] = [
            row for row in receipt["checkpoints"] if row["phase"] != "answer-burst-2"
        ]
        with self.assertRaises(lab.GateError):
            self.verify(receipt)

    def test_absent_or_nonfinite_metrics_cannot_pass(self):
        with self.assertRaises(lab.GateError):
            self.verify(metrics=[])
        metrics = deepcopy(self.metrics)
        metrics[0]["cpuMs"] = float("nan")
        with self.assertRaises(lab.GateError):
            self.verify(metrics=metrics)
        receipt = deepcopy(self.original)
        receipt["serverResources"]["largestEventLoopDelayMs"] = 0
        with self.assertRaises(lab.GateError):
            self.verify(receipt)

    def test_slow_but_complete_functionality_does_not_invent_latency_sla(self):
        receipt = deepcopy(self.original)
        stats = receipt["answerRounds"][0]["ackIncludingDuplicateMs"]
        stats.update(p50=8000, p95=9000, p99=9500, max=10000)
        result = self.verify(receipt)
        self.assertEqual(result["status"], "PASS")
        self.assertIsNone(result["latencyThreshold"])
        self.assertEqual(result["latencyBudgetStatus"], "NOT_DEFINED_BY_ORIGINAL_TQL11")
        self.assertEqual(result["answerRounds"][0]["ackIncludingDuplicateMs"]["max"], 10000)

    def test_missing_receipt_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(lab.GateError):
                lab.verify_artifact(
                    Path(directory), 250, self.candidate, self.sources, self.harness
                )

    def test_unapproved_or_production_run_stops_before_source_mutation(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "not-created"
            with patch.dict(os.environ, {}, clear=True):
                with self.assertRaises(lab.GateError):
                    lab.run_ci(output, self.candidate)
            self.assertFalse(output.exists())
            with patch.dict(os.environ, {"TQL_SOCKET_CI_ISOLATED": "1", "NODE_ENV": "production"}, clear=True):
                with self.assertRaises(lab.GateError):
                    lab.run_ci(output, self.candidate)
            self.assertFalse(output.exists())

    def test_score_control_rejects_success_resource_hold_and_unrelated_failure(self):
        # Validator-only fabricated failure receipt. This does not stand in for
        # the wrapper's actual original-engine20 negative-control execution.
        receipt = deepcopy(self.original)
        receipt.update(
            status="FAIL",
            phase="answer-burst-1",
            actualParticipants=20,
            error="AssertionError: 501 !== 500",
        )
        receipt["participants"] = receipt["participants"][:20]
        correct = next(row for row in receipt["participants"] if row["index"] % 2 == 0)
        correct["resultPoints"][0]["points"] = 501

        def verify(row, exit_code):
            return lab.verify_score_fault(
                row, exit_code, self.candidate, self.sources, self.harness
            )

        self.assertEqual(verify(receipt, 1)["status"], "DETECTED")
        with self.assertRaises(lab.GateError):
            verify(receipt, 0)
        for field, value in (("status", "BLOCKED"), ("phase", "startup"), ("error", "Socket timeout")):
            with self.subTest(field=field):
                changed = deepcopy(receipt)
                changed[field] = value
                with self.assertRaises(lab.GateError):
                    verify(changed, 1)
        changed = deepcopy(receipt)
        correct = next(row for row in changed["participants"] if row["index"] % 2 == 0)
        correct["resultPoints"][0]["points"] = 500
        with self.assertRaises(lab.GateError):
            verify(changed, 1)

    def dynamic_port_fixture(self):
        """Synthetic new-protocol metadata on a copy, never an actual IPC run."""
        receipt = deepcopy(self.original)
        sources = {**self.sources, lab.STARTUP_HELPER: "a" * 64}
        receipt["sourceSha256"] = sources
        receipt["config"]["apiPort"] = 45678
        began = next(row["at"] for row in receipt["checkpoints"] if row["phase"] == "startup")
        pid = self.metrics[0]["pid"]
        receipt["startupBinding"] = {
            "protocolVersion": 1, "transport": "owned-child-ipc",
            "requestedHost": "127.0.0.1", "requestedPort": 0,
            "spawnedChildPid": pid, "reportedChildPid": pid,
            "boundHost": "127.0.0.1", "boundPort": 45678,
            "challengeSha256": "b" * 64, "receivedChallengeSha256": "b" * 64,
            "origin": "http://127.0.0.1:45678", "beganAt": began,
            "readyReceivedAt": began, "healthVerifiedAt": began,
            "budgetMs": 60000, "elapsedMs": 0,
        }
        return receipt, sources

    def verify_dynamic_port(self, receipt, sources, metrics=None):
        return lab.verify_receipt(
            receipt, self.metrics if metrics is None else metrics,
            250, self.candidate, sources, self.harness,
        )

    def test_owned_port_metadata_preserves_original_functional_denominator(self):
        receipt, sources = self.dynamic_port_fixture()
        result = self.verify_dynamic_port(receipt, sources)
        self.assertEqual(result["status"], "PASS")
        self.assertEqual(result["acceptedAnswers"], 500)
        self.assertEqual(result["refusedDuplicates"], 500)
        self.assertEqual(result["exactDurableLedgers"], 2)
        self.assertIsNone(result["latencyThreshold"])

    def test_current_source_cannot_omit_readiness_or_downgrade_source_contract(self):
        receipt, sources = self.dynamic_port_fixture()
        del receipt["startupBinding"]
        with self.assertRaisesRegex(lab.GateError, "Missing owned-child startup binding"):
            self.verify_dynamic_port(receipt, sources)
        receipt, sources = self.dynamic_port_fixture()
        del receipt["sourceSha256"][lab.STARTUP_HELPER]
        with self.assertRaisesRegex(lab.GateError, "Original source digests differ"):
            self.verify_dynamic_port(receipt, {**self.sources, lab.STARTUP_HELPER: "a" * 64})

    def test_readiness_cannot_replace_original_config_or_selected_port(self):
        for field, value in (("apiPort", 45679), ("billingEnabled", True), ("gameSpeed", 5), ("extra", True)):
            with self.subTest(field=field):
                receipt, sources = self.dynamic_port_fixture()
                receipt["config"][field] = value
                with self.assertRaisesRegex(lab.GateError, "fixture config or actual bound port differs"):
                    self.verify_dynamic_port(receipt, sources)

    def test_readiness_rejects_wrong_endpoint_pid_challenge_and_extra_fields(self):
        faults = [
            ("requestedPort", 39532), ("requestedPort", False),
            ("boundHost", "0.0.0.0"), ("boundPort", 0), ("boundPort", True),
            ("boundPort", 65536), ("origin", "http://127.0.0.1:45679"),
            ("reportedChildPid", -1), ("reportedChildPid", True),
            ("challengeSha256", "not-a-hash"), ("receivedChallengeSha256", "c" * 64),
            ("transport", "stdout"), ("protocolVersion", 2), ("protocolVersion", True), ("unexpected", True),
        ]
        for field, value in faults:
            with self.subTest(field=field, value=value):
                receipt, sources = self.dynamic_port_fixture()
                receipt["startupBinding"][field] = value
                with self.assertRaises(lab.GateError):
                    self.verify_dynamic_port(receipt, sources)

    def test_monitor_must_belong_to_the_authenticated_fixture_child(self):
        receipt, sources = self.dynamic_port_fixture()
        metrics = deepcopy(self.metrics)
        metrics[0]["pid"] += 1
        with self.assertRaisesRegex(lab.GateError, "monitor PID differs"):
            self.verify_dynamic_port(receipt, sources, metrics)

    def test_readiness_and_health_share_original60_second_budget(self):
        for field, value in (("budgetMs", 120000), ("elapsedMs", 60000), ("elapsedMs", 1)):
            with self.subTest(field=field, value=value):
                receipt, sources = self.dynamic_port_fixture()
                receipt["startupBinding"][field] = value
                with self.assertRaises(lab.GateError):
                    self.verify_dynamic_port(receipt, sources)
        receipt, sources = self.dynamic_port_fixture()
        receipt["startupBinding"]["readyReceivedAt"] = receipt["completedAt"]
        with self.assertRaisesRegex(lab.GateError, "readiness/health order differs"):
            self.verify_dynamic_port(receipt, sources)

    def test_score_fault_admission_also_requires_current_source_readiness(self):
        receipt, sources = self.dynamic_port_fixture()
        receipt.update(status="FAIL", phase="answer-burst-1", actualParticipants=20, error="AssertionError: 501 !== 500")
        receipt["participants"] = receipt["participants"][:20]
        correct = next(row for row in receipt["participants"] if row["index"] % 2 == 0)
        correct["resultPoints"][0]["points"] = 501
        result = lab.verify_score_fault(receipt, 1, self.candidate, sources, self.harness)
        self.assertEqual(result["status"], "DETECTED")
        receipt["startupBinding"]["receivedChallengeSha256"] = "c" * 64
        with self.assertRaisesRegex(lab.GateError, "Readiness challenge differs"):
            lab.verify_score_fault(receipt, 1, self.candidate, sources, self.harness)


    def phase_publication_control(self, mode):
        """Execute only the current private publisher, not the load driver."""
        source = Path(__file__).with_name("socket_load.mjs").read_text()
        start = "const mark = (name) => {"
        end = "\nconst availableMemory ="
        self.assertEqual(source.count(start), 1)
        self.assertEqual(source.count(end), 1)
        body = start + source.split(start, 1)[1].split(end, 1)[0]
        with tempfile.TemporaryDirectory() as directory:
            result = subprocess.run(
                [
                    "node", "--input-type=module", "--eval",
                    PHASE_PUBLICATION_CONTROL, mode, directory, body,
                    json.dumps(lab.PHASES),
                ],
                cwd=Path(__file__).resolve().parents[2],
                text=True, capture_output=True, timeout=10,
            )
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_phase_publication_preserves_complete_labels_and_exposes_old_write_window(self):
        result = self.phase_publication_control("window")
        self.assertEqual(result["atomicObservations"], ["join-ramp", "join-ramp"])
        self.assertEqual(result["oldDirectWriteObservations"], ["", "s"])
        self.assertEqual(result["finalPhase"], "start-rooms")
        self.assertEqual(result["checkpointCount"], 1)

    def test_phase_publication_does_not_overwrite_or_remove_unowned_temporary(self):
        result = self.phase_publication_control("collision")
        self.assertIs(result["previousPreserved"], True)
        self.assertIs(result["unownedPreserved"], True)

    def test_phase_publication_failures_close_and_remove_only_owned_temporary(self):
        for mode in ("write-failure", "rename-failure"):
            with self.subTest(mode=mode):
                result = self.phase_publication_control(mode)
                self.assertIs(result["previousPreserved"], True)
                self.assertIs(result["descriptorClosed"], True)
                self.assertIs(result["ownedTemporaryRemoved"], True)
                self.assertEqual(result["checkpointCount"], 0)


if __name__ == "__main__":
    unittest.main()
