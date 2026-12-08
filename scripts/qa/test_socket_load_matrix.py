"""Bounded matrix contract checks; synthetic receipts are validator fixtures only."""
from copy import deepcopy
import gzip
import importlib.util
import json
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location(
    "socket_load_ci_matrix", Path(__file__).with_name("socket_load_ci.py")
)
lab = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(lab)
BASE = ROOT / "docs/quality-lab/evidence/answer-progress-20261207/before"


class MatrixContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original = json.loads(gzip.decompress((BASE / "socket-load.json.gz").read_bytes()))
        cls.metrics = [
            json.loads(line)
            for line in gzip.decompress((BASE / "server-metrics.ndjson.gz").read_bytes()).decode().splitlines()
            if line.strip()
        ]
        cls.candidate = "701098f6c3807a31ff3e25005e4176778dfd06bd"
        cls.sources = cls.original["sourceSha256"]
        cls.harness = cls.original["harnessSha256"]
        cls.options_hash = "a" * 64

    def options(self, args, expect_success=True):
        code = (
            'import { parseSocketLoadOptions } from "./scripts/qa/socket_load_options.mjs";'
            'console.log(JSON.stringify(parseSocketLoadOptions(JSON.parse(process.argv[1]), "/tmp/default-probe")));'
        )
        result = subprocess.run(
            ["node", "--input-type=module", "--eval", code, json.dumps(args)],
            cwd=ROOT, text=True, capture_output=True, timeout=10,
        )
        if expect_success:
            self.assertEqual(result.returncode, 0, result.stderr)
            return json.loads(result.stdout)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("ERR_ASSERTION", result.stderr)
        return None

    def test_legacy20_and250_remain_total_counts_across_two_rooms(self):
        for count in (20, 250):
            with self.subTest(count=count):
                result = self.options([str(count), "/tmp/legacy"])
                self.assertEqual(result, {
                    "schemaVersion": 1, "mode": "legacy-total",
                    "count": count, "roomCount": 2, "seatsPerRoom": count // 2,
                    "output": "/tmp/legacy",
                })
        self.assertEqual(self.options([])["count"], 20)

    def test_explicit_matrix_separates_all_four_per_room_sizes_from_total(self):
        for rooms in (1, 2, 5):
            for seats in (20, 50, 100, 250):
                with self.subTest(rooms=rooms, seats=seats):
                    result = self.options([
                        "--rooms", str(rooms), "--seats-per-room", str(seats),
                        "--output-dir", "/tmp/matrix",
                    ])
                    self.assertEqual(result["schemaVersion"], 2)
                    self.assertEqual(result["count"], rooms * seats)
                    self.assertEqual(result["roomCount"], rooms)
                    self.assertEqual(result["seatsPerRoom"], seats)

    def test_invalid_ambiguous_or_unbounded_cli_never_runs(self):
        cases = [
            ["50", "/tmp/unsupported-legacy"],
            ["200", "/tmp/unsupported-legacy"],
            ["--rooms", "6", "--seats-per-room", "250", "--output-dir", "/tmp/out"],
            ["--rooms", "5", "--seats-per-room", "251", "--output-dir", "/tmp/out"],
            ["--rooms", "5", "--seats-per-room", "20"],
            ["--rooms", "5", "--rooms", "2", "--output-dir", "/tmp/out"],
            ["--rooms", "5", "--seats-per-room", "20", "--unknown", "/tmp/out"],
            ["20", "/tmp/out", "--rooms", "5"],
        ]
        for args in cases:
            with self.subTest(args=args):
                self.options(args, expect_success=False)

    def matrix_fixture(self, rooms=5, seats=20):
        """Modeled schema validation only; never written as a real load receipt."""
        result = deepcopy(self.original)
        count = rooms * seats
        result.update(
            schemaVersion=2, targetParticipants=count, actualParticipants=count,
            targetRooms=rooms, targetSeatsPerRoom=seats,
            maximumSimultaneousSocketConnectionsIncludingManagers=count + rooms,
            reconnects=count // 10, optionsModuleSha256=self.options_hash,
            loadScope={
                "participantUnit": "per-room", "rooms": rooms,
                "participantsPerRoom": seats, "totalParticipants": count,
                "licenceCapacityAcceptance": False,
            },
        )
        result["joinMs"]["count"] = count
        for row in result["answerRounds"]:
            row["accepted"] = count
            row["duplicateRejections"] = count
            row["ackIncludingDuplicateMs"]["count"] = count
        templates = {
            p["index"]: p for p in self.original["participants"]
            if p["roomIndex"] == 0 and p["index"] < 2
        }
        result["participants"] = []
        for room in range(rooms):
            for index in range(seats):
                player = deepcopy(templates[index % 2])
                player.update(roomIndex=room, index=index, username=f"TQL {room} {index:03d}")
                result["participants"].append(player)
        ledger_template = next(
            row for row in self.original["resultLedgers"]
            if row["subject"] == "SYNTHETIC TQL load room 0"
        )
        players = {int(row["username"].split()[-1]): row for row in ledger_template["players"]}
        result["resultLedgers"] = []
        for room in range(rooms):
            ledger = deepcopy(ledger_template)
            ledger.update(
                id=f"validator-ledger-{room}", quizId=f"validator-quiz-{room}",
                subject=f"SYNTHETIC TQL load room {room}",
            )
            ledger["players"] = []
            for index in range(seats):
                player = deepcopy(players[index % 2])
                player.update(
                    username=f"TQL {room} {index:03d}",
                    id=f"validator-player-{room}-{index}",
                    clientId=f"validator-client-{room}-{index}",
                )
                ledger["players"].append(player)
            for question in ledger["questions"]:
                answers = {int(row["playerName"].split()[-1]): row for row in question["playerAnswers"]}
                question["playerAnswers"] = []
                for index in range(seats):
                    answer = deepcopy(answers[index % 2])
                    answer.update(
                        playerName=f"TQL {room} {index:03d}",
                        playerId=f"validator-player-{room}-{index}",
                    )
                    question["playerAnswers"].append(answer)
                question["playerAnswersCount"] = seats
            result["resultLedgers"].append(ledger)
        result["roomBindings"] = [
            {"roomIndex": room, "gameId": f"validator-room-{room}", "quizId": f"validator-quiz-{room}"}
            for room in range(rooms)
        ]
        times = {row["phase"]: row["at"] for row in result["checkpoints"]}
        result["roomConcurrencyObservation"] = {
            "at": times["answer-burst-1"],
            "rooms": [
                {
                    "roomIndex": room, "gameId": f"validator-room-{room}",
                    "managerConnected": True, "phase": "question",
                    "connectedParticipants": seats,
                }
                for room in range(rooms)
            ],
        }
        result["reconnectObservations"] = []
        for room in range(rooms):
            for group in range(seats // 10):
                index = 10 * group + group % 2
                result["reconnectObservations"].append({
                    "roomIndex": room, "index": index,
                    "username": f"TQL {room} {index:03d}",
                    "previousSocketId": f"validator-old-{room}-{index}",
                    "socketId": f"validator-new-{room}-{index}",
                    "points": 500 if index % 2 == 0 else 0,
                    "at": times["reconnect-after-score"],
                })
        return result

    def verify(self, receipt, rooms=5, seats=20):
        return lab.verify_matrix_receipt(
            receipt, self.metrics, rooms, seats, self.candidate,
            self.sources, self.harness, self.options_hash,
        )

    def test_validator_fixture_requires_every_room_at_each_reviewed_size(self):
        for seats in (20, 50, 100, 250):
            with self.subTest(seats=seats):
                result = self.verify(self.matrix_fixture(seats=seats), seats=seats)
                self.assertEqual(result["participants"], 5 * seats)
                self.assertEqual(result["participantsPerRoom"], seats)
                self.assertEqual(result["concurrentRoomsObserved"], 5)
                self.assertEqual(result["exactDurableLedgers"], 5)
                self.assertIsNone(result["latencyThreshold"])

    def test_legacy_total250_cannot_be_relabelled_five_rooms_of250(self):
        with self.assertRaises(lab.GateError):
            self.verify(deepcopy(self.original), seats=250)

    def test_one_missing_or_duplicated_room_is_not_concurrent_five(self):
        for kind in ("missing", "duplicate", "disconnected", "not-voting"):
            with self.subTest(kind=kind):
                receipt = self.matrix_fixture()
                rooms = receipt["roomConcurrencyObservation"]["rooms"]
                if kind == "missing":
                    rooms.pop()
                elif kind == "duplicate":
                    rooms[1] = deepcopy(rooms[0])
                elif kind == "disconnected":
                    rooms[1]["managerConnected"] = False
                else:
                    rooms[1]["phase"] = "lobby"
                with self.assertRaises(lab.GateError):
                    self.verify(receipt)

    def test_wrong_per_room_cardinality_is_rejected_even_when_total_matches(self):
        receipt = self.matrix_fixture()
        receipt["roomConcurrencyObservation"]["rooms"][0]["connectedParticipants"] = 19
        receipt["roomConcurrencyObservation"]["rooms"][1]["connectedParticipants"] = 21
        with self.assertRaises(lab.GateError):
            self.verify(receipt)

    def test_missing_room_ledger_or_wrong_saved_quiz_binding_is_rejected(self):
        receipt = self.matrix_fixture()
        receipt["resultLedgers"].pop()
        with self.assertRaises(lab.GateError):
            self.verify(receipt)
        receipt = self.matrix_fixture()
        receipt["roomBindings"][0]["quizId"] = "wrong-quiz"
        with self.assertRaises(lab.GateError):
            self.verify(receipt)

    def test_reconnects_must_observe_actual_fresh_identity_and_score_in_every_room(self):
        for kind in ("missing-room", "old-socket", "wrong-score", "wrong-phase"):
            with self.subTest(kind=kind):
                receipt = self.matrix_fixture()
                rows = receipt["reconnectObservations"]
                if kind == "missing-room":
                    receipt["reconnectObservations"] = [row for row in rows if row["roomIndex"] != 4]
                elif kind == "old-socket":
                    rows[0]["socketId"] = rows[0]["previousSocketId"]
                elif kind == "wrong-score":
                    rows[1]["points"] = 500
                else:
                    rows[0]["at"] = receipt["startedAt"]
                with self.assertRaises(lab.GateError):
                    self.verify(receipt)

    def test_matrix_scope_and_options_hash_are_required(self):
        for kind in ("commercial-claim", "options-hash", "total-versus-per-room"):
            with self.subTest(kind=kind):
                receipt = self.matrix_fixture()
                if kind == "commercial-claim":
                    receipt["loadScope"]["licenceCapacityAcceptance"] = True
                elif kind == "options-hash":
                    receipt["optionsModuleSha256"] = "b" * 64
                else:
                    receipt["targetSeatsPerRoom"] = 100
                with self.assertRaises(lab.GateError):
                    self.verify(receipt)

    def test_five250_current_source_requires_the_same_owned_startup_binding(self):
        # Synthetic schema/control data only, not a five250 execution.
        receipt = self.matrix_fixture(seats=250)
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

        def verify(value):
            return lab.verify_matrix_receipt(value, self.metrics, 5, 250, self.candidate, sources, self.harness, self.options_hash)

        result = verify(receipt)
        self.assertEqual(result["participants"], 1250)
        self.assertEqual(result["acceptedAnswers"], 2500)
        self.assertEqual(result["refusedDuplicates"], 2500)
        self.assertEqual(result["exactDurableLedgers"], 5)
        self.assertEqual(result["reconnects"], 125)
        self.assertIsNone(result["latencyThreshold"])
        missing = deepcopy(receipt)
        del missing["startupBinding"]
        with self.assertRaisesRegex(lab.GateError, "Missing owned-child startup binding"):
            verify(missing)
        mismatched = deepcopy(receipt)
        mismatched["startupBinding"]["reportedChildPid"] += 1
        with self.assertRaisesRegex(lab.GateError, "spawned child PID"):
            verify(mismatched)


if __name__ == "__main__":
    unittest.main()
