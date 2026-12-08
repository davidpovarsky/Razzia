#!/usr/bin/env python3
"""Room admission release guards with synthetic local state only."""
import argparse
import contextlib
import copy
import datetime as dt
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import traceback
import types
import unittest
import urllib.error
from unittest.mock import Mock, patch


SPEC = importlib.util.spec_from_file_location("room_release_operator", Path(__file__).with_name("deploy-mcp-site.py"))
OP = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(OP)
KEY = "synthetic-room-operator-key-0123456789"


def original():
    return {
        "Id": "a" * 64, "Image": "sha256:" + "b" * 64, "Name": "/tadazz",
        "Config": {"Env": ["TADAZZ_ACCOUNTS_ENABLED=true", "TADAZZ_PACKAGE_INSTALLER_ENABLED=false",
                           "TADAZZ_ACTIVITY_OPERATOR_KEY=" + KEY],
                   "Labels": {}, "Cmd": ["synthetic-app"], "Entrypoint": [], "WorkingDir": "/app"},
        "HostConfig": {"NetworkMode": "bridge"}, "Mounts": [],
        "State": {"Running": True, "StartedAt": "2026-01-01T00:00:00Z"},
    }


def options():
    return argparse.Namespace(
        package_runtime_origin=None, expected_package_runtime_container=None,
        expected_package_runtime_image=None, expected_package_runtime_revision=None,
        revision="f" * 40, image="tadazz:synthetic-candidate", image_sha256="sha256:" + "e" * 64,
        expected_container="a" * 64, expected_image="sha256:" + "b" * 64,
        expected_gateway="1" * 64, expected_running_count=3,
        expected_config_sha256="2" * 64, qualification_receipt=None, qualification_sha256=None,
        qualify_candidate=True,
    )


class Response:
    status = 200
    headers = {"content-type": "application/json", "cache-control": "no-store"}

    def __init__(self, **changes):
        value = {"draining": True, "activeRooms": 0, "revision": "unknown",
                 "checkedAt": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")}
        value.update(changes)
        self.raw = json.dumps(value).encode()
        self.reads = 0

    def geturl(self):
        return OP.LOCAL_ORIGIN + "/api/internal/activity-release"

    def read1(self, limit):
        self.reads += 1
        chunk, self.raw = self.raw[:limit], self.raw[limit:]
        return chunk

    def __enter__(self):
        return self

    def __exit__(self, *unused):
        return False


class RoomGateTests(unittest.TestCase):
    def test_both_transactions_refuse_unsafe_rooms_before_any_docker_write(self):
        cases = [
            ("unheld-admission", {"draining": False}, "ROOM_ADMISSION_NOT_HELD"),
            ("active-room", {"activeRooms": 1}, "ACTIVE_ROOMS_PRESENT"),
            ("missing-key", {}, "ROOM_OPERATOR_KEY_UNAVAILABLE"),
            ("container-race", {}, "ROOM_CONTAINER_IDENTITY_CHANGED"),
        ]
        for phase in ("qualify-backup", "deploy"):
            for label, status, failure in cases:
                with self.subTest(phase=phase, case=label):
                    old = original()
                    if label == "missing-key":
                        old["Config"]["Env"] = [entry for entry in old["Config"]["Env"]
                                               if not entry.startswith("TADAZZ_ACTIVITY_OPERATOR_KEY=")]
                    after = copy.deepcopy(old)
                    if label == "container-race":
                        after["Image"] = "sha256:" + "c" * 64
                    http = types.SimpleNamespace(open=Mock(side_effect=lambda *a, **k: Response(**status)))
                    args = options()
                    image = {"Id": args.image_sha256}
                    with tempfile.TemporaryDirectory(prefix="room-release-no-stop-synthetic-") as directory:
                        stage = Path(directory)
                        descriptor = os.open(stage / "synthetic-lock", os.O_CREAT | os.O_RDWR, 0o600)
                        output = io.StringIO()
                        with patch.object(OP, "acquire_deploy_lock", return_value=descriptor), \
                             patch.object(OP, "validate_qualification", return_value={"syntheticUnitFixture": True}), \
                             patch.object(OP, "baseline", return_value=(old, image, {})), \
                             patch.object(OP, "validate_config"), \
                             patch.object(OP, "inspect", side_effect=[old, after]), \
                             patch.object(OP, "HTTP", http), \
                             patch.object(OP, "archive_private_backup", side_effect=AssertionError("unsafe backup")), \
                             patch.object(OP, "docker_api") as docker, contextlib.redirect_stdout(output):
                            if phase == "deploy":
                                result = OP.deploy(args, stage, {}, old, image, {})
                            else:
                                result = OP.qualify_backup(args, stage, old, image, {})
                        self.assertEqual(result, 1)
                        docker.assert_not_called()
                        if label == "missing-key":
                            http.open.assert_not_called()
                        else:
                            http.open.assert_called_once()
                        report = json.loads(output.getvalue())
                        self.assertFalse(report["success"])
                        self.assertEqual(report["phase"], "pre-stop")
                        self.assertEqual(report["failureCode"], failure)
                        if phase == "deploy":
                            self.assertFalse(report["productionChanged"])
                        else:
                            self.assertFalse(report["deploymentPerformed"])
                        self.assertNotIn(KEY, output.getvalue())
                        receipts = list(stage.glob("deployment-*/deployment-result.json")) if phase == "deploy" else [Path(report["receiptPath"])]
                        self.assertEqual(len(receipts), 1)
                        receipt = receipts[0]
                        self.assertEqual(json.loads(receipt.read_text()), report)
                        self.assertNotIn(KEY, receipt.read_text())

    def test_preflight_observation_keeps_unknown_revision_and_admission_state_truthful(self):
        old = original()
        client = types.SimpleNamespace(open=Mock(return_value=Response(draining=False)))
        with patch.object(OP, "inspect", return_value=old), patch.object(OP, "HTTP", client):
            result = OP.game_count_evidence(old)
        self.assertEqual(result["reportedRevision"], "unknown")
        self.assertTrue(result["reportedRevisionBoundToContainerEnvironment"])
        self.assertFalse(result["newRoomAdmissionHeld"])
        self.assertFalse(result["checkStopRaceEliminated"])
        self.assertEqual(result["container"], old["Id"])
        self.assertEqual(result["image"], old["Image"])
        self.assertNotIn(KEY, json.dumps(result))

    def test_explicit_environment_revision_must_match_the_registry(self):
        old = original()
        revision = "f" * 40
        old["Config"]["Env"].append("TADAZZ_RELEASE_REVISION=" + revision)
        with patch.object(OP, "inspect", return_value=old), \
             patch.object(OP, "HTTP", types.SimpleNamespace(open=Mock(return_value=Response(revision=revision)))):
            self.assertEqual(OP.game_count_evidence(old, require_draining=True)["reportedRevision"], revision)
        with patch.object(OP, "inspect", return_value=old), \
             patch.object(OP, "HTTP", types.SimpleNamespace(open=Mock(return_value=Response(revision="unknown")))):
            with self.assertRaisesRegex(OP.GateError, "^ROOM_STATUS_REVISION_MISMATCH$"):
                OP.game_count_evidence(old, require_draining=True)

    def test_invalid_revision_environment_is_rejected_before_authenticated_request(self):
        old = original()
        old["Config"]["Env"].append("TADAZZ_RELEASE_REVISION=latest")
        client = types.SimpleNamespace(open=Mock(side_effect=AssertionError("unexpected HTTP")))
        with patch.object(OP, "inspect", return_value=old), patch.object(OP, "HTTP", client):
            with self.assertRaisesRegex(OP.GateError, "^ROOM_REVISION_ENV_INVALID$"):
                OP.game_count_evidence(old)
        client.open.assert_not_called()

    def test_trickling_body_cannot_extend_the_deadline(self):
        old = original()
        response = Response()
        with patch.object(OP, "inspect", return_value=old), \
             patch.object(OP, "HTTP", types.SimpleNamespace(open=Mock(return_value=response))), \
             patch.object(OP.time, "monotonic", side_effect=[100, 100, 106]):
            with self.assertRaisesRegex(OP.GateError, "^ROOM_STATUS_DEADLINE$"):
                OP.game_count_evidence(old, require_draining=True)
        self.assertEqual(response.reads, 1)

    def test_http_exception_details_are_not_exposed_in_tracebacks(self):
        old = original()
        error = urllib.error.HTTPError(OP.LOCAL_ORIGIN, 404, KEY, {}, io.BytesIO())
        client = types.SimpleNamespace(open=Mock(side_effect=error))
        with patch.object(OP, "inspect", return_value=old), patch.object(OP, "HTTP", client):
            try:
                OP.game_count_evidence(old)
            except OP.GateError as failure:
                self.assertEqual(str(failure), "ROOM_STATUS_HTTP_404")
                self.assertNotIn(KEY, "".join(traceback.format_exception(failure)))
            else:
                self.fail("HTTP error was accepted")


if __name__ == "__main__":
    unittest.main(verbosity=2)
