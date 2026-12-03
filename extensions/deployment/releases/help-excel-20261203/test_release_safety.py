"""Focused, entirely in-memory checks for release identity and recovery safety."""
import contextlib
import copy
import importlib.util
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
spec = importlib.util.spec_from_file_location("release_under_test", ROOT / "deploy-integrated.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)
import deploy_base as base

OLD = "a" * 64
NEW = "b" * 64
FOREIGN = "c" * 64
GATEWAY = "e" * 64
OLD_IMAGE = "sha256:" + "1" * 64
NEW_IMAGE = "sha256:" + "2" * 64
TX = "fixture-transaction"


def container(identifier, name, image, running=False, transaction=None):
    return {"Id": identifier, "Name": "/" + name, "Image": image,
            "State": {"Running": running, "StartedAt": "2026-12-03T14:00:00.000000000Z"},
            "Config": {"Env": ["KEEP=fixture"], "Labels": (
                {"com.tadazz.release.transaction": transaction} if transaction else {})},
            "HostConfig": {"LogConfig": {"Type": "json-file", "Config": {}}},
            "Mounts": [{"Type": "bind", "Source": "/fixture/config", "Destination": "/app/config", "RW": True}]}


class FakeDocker:
    def __init__(self, containers):
        self.containers = {value["Id"]: copy.deepcopy(value) for value in containers}
        self.mutations = []
        self.lost_responses = set()
        self.created_payload = None

    def inspect(self, target):
        found = self.containers.get(target)
        if found is None:
            found = next((value for value in self.containers.values() if value["Name"] == "/" + target), None)
        if found is None:
            raise RuntimeError("Docker GET /containers/" + target + "/json: HTTP 404")
        return copy.deepcopy(found)

    def docker_api(self, method, path, body=None):
        assert method == "POST"
        self.mutations.append(path)
        if path == "/containers/create?name=tadazz":
            self.created_payload = copy.deepcopy(body)
            new = container(NEW, "tadazz", body["Image"])
            new["Config"] = {key: copy.deepcopy(value) for key, value in body.items() if key != "HostConfig"}
            new["HostConfig"] = copy.deepcopy(body["HostConfig"])
            new["Mounts"] = copy.deepcopy(self.containers[OLD]["Mounts"])
            self.containers[NEW] = new
            action = "create"
            result = {"Id": NEW}
        else:
            target, action = path.removeprefix("/containers/").split("/", 1)
            assert target in self.containers, "Mutation targeted a name instead of an owned immutable ID"
            value = self.containers[target]
            if action.startswith("stop?"):
                value["State"]["Running"] = False
            elif action == "start":
                value["State"]["Running"] = True
            elif action.startswith("rename?name="):
                name = action.split("=", 1)[1]
                assert not any(item["Id"] != target and item["Name"] == "/" + name for item in self.containers.values())
                value["Name"] = "/" + name
            else:
                raise AssertionError("Unexpected mutation: " + path)
            result = None
        if action in self.lost_responses:
            self.lost_responses.remove(action)
            raise TimeoutError("Response lost after Docker applied the operation")
        return result

    def wait_health(self):
        assert self.inspect("tadazz")["State"]["Running"]

    def probe(self, *args, **kwargs):
        return b"stable-public-response"

    def digest(self, path):
        return "fixture-digest"

    def asset_manifest(self, path):
        return {"fixture-only": "unchanged"}

    def pre_stop_game_evidence(self, original):
        assert self.inspect("tadazz")["Id"] == original["Id"]
        return {"count": 0, "checkStopRaceEliminated": False}


class ReviewedExampleTests(unittest.TestCase):
    def test_exact_canonical_registry_asset_is_admitted(self):
        release.verify_example_asset(dict(release.EXAMPLE_ASSET))

    def test_alias_or_changed_bytes_are_rejected(self):
        for key, wrong in [("path", "web/tadazz-show/templates/unbound-alias.png"),
                           ("bytes", release.EXAMPLE_ASSET["bytes"] + 1),
                           ("sha256", "0" * 64)]:
            with self.subTest(field=key):
                item = {**release.EXAMPLE_ASSET, key: wrong}
                with self.assertRaisesRegex(RuntimeError, "canonical Excel example"):
                    release.verify_example_asset(item)


class RecoveryTests(unittest.TestCase):
    def original(self):
        return container(OLD, "tadazz", OLD_IMAGE, True)

    def failed_state(self):
        return FakeDocker([
            container(OLD, release.ROLLBACK, OLD_IMAGE),
            container(NEW, "tadazz", NEW_IMAGE, True, TX),
        ])

    def test_recovers_unknown_create_response_by_transaction_without_names_for_mutations(self):
        fake = self.failed_state()
        with patch.object(release, "ops", fake):
            result = release.restore_owned_release(self.original(), NEW_IMAGE, None, TX)
        self.assertEqual(result["failedContainer"], NEW)
        self.assertEqual(fake.inspect("tadazz")["Id"], OLD)
        self.assertTrue(fake.inspect(OLD)["State"]["Running"])
        self.assertEqual(fake.inspect(NEW)["Name"], "/" + release.FAILED)
        self.assertFalse(fake.inspect(NEW)["State"]["Running"])

    def test_foreign_live_name_blocks_all_rollback_mutation(self):
        fake = FakeDocker([
            container(OLD, release.ROLLBACK, OLD_IMAGE),
            container(NEW, "owned-candidate", NEW_IMAGE, True, TX),
            container(FOREIGN, "tadazz", NEW_IMAGE, True, "foreign"),
        ])
        with patch.object(release, "ops", fake):
            with self.assertRaisesRegex(RuntimeError, "Foreign container"):
                release.restore_owned_release(self.original(), NEW_IMAGE, NEW, TX)
        self.assertEqual(fake.mutations, [])
        self.assertTrue(fake.inspect(FOREIGN)["State"]["Running"])

    def test_occupied_failed_name_is_detected_before_stopping_candidate(self):
        fake = self.failed_state()
        fake.containers[FOREIGN] = container(FOREIGN, release.FAILED, OLD_IMAGE, False)
        with patch.object(release, "ops", fake):
            with self.assertRaisesRegex(RuntimeError, "already occupied"):
                release.restore_owned_release(self.original(), NEW_IMAGE, NEW, TX)
        self.assertEqual(fake.mutations, [])
        self.assertTrue(fake.inspect(NEW)["State"]["Running"])

    def test_backup_failure_restores_stopped_original_by_id(self):
        fake = FakeDocker([container(OLD, "tadazz", OLD_IMAGE)])
        with patch.object(release, "ops", fake):
            release.restore_owned_release(self.original(), NEW_IMAGE, None, TX)
        self.assertEqual(fake.mutations, ["/containers/" + OLD + "/start"])
        self.assertTrue(fake.inspect(OLD)["State"]["Running"])

    def test_lost_stop_rename_and_start_responses_are_reconciled(self):
        fake = self.failed_state()
        fake.lost_responses = {"stop?t=20", "rename?name=" + release.FAILED, "start"}
        with patch.object(release, "ops", fake):
            release.restore_owned_release(self.original(), NEW_IMAGE, NEW, TX)
        self.assertFalse(fake.lost_responses)
        self.assertEqual(fake.inspect("tadazz")["Id"], OLD)
        self.assertTrue(fake.inspect(OLD)["State"]["Running"])

    def test_unknown_replacement_ownership_never_stops_it(self):
        fake = self.failed_state()
        fake.containers[NEW]["Config"]["Labels"]["com.tadazz.release.transaction"] = "different-release"
        with patch.object(release, "ops", fake):
            with self.assertRaisesRegex(RuntimeError, "ownership"):
                release.restore_owned_release(self.original(), NEW_IMAGE, NEW, TX)
        self.assertEqual(fake.mutations, [])


class ActivationTests(unittest.TestCase):
    def scenario(self, *, lost_create=False, collision=False):
        fake = FakeDocker([container(OLD, "tadazz", OLD_IMAGE, True),
                           container(GATEWAY, "tadazz-phone-gateway", OLD_IMAGE, True)])
        if collision:
            fake.containers[FOREIGN] = container(FOREIGN, release.ROLLBACK, OLD_IMAGE)
        if lost_create:
            fake.lost_responses.add("create")
        value = {"revision": "f" * 40, "baseContainer": OLD, "baseImage": OLD_IMAGE,
                 "bundle": {"sha256": "fixture-bundle"}}
        refreshed = []
        def current(_):
            if refreshed:
                fake.containers[OLD]["Config"]["Env"] = ["KEEP=fresh-fixture"]
                fake.containers[OLD]["HostConfig"]["Memory"] = 1024
            refreshed.append(True)
            return fake.inspect(OLD)
        def command(parts, **kwargs):
            if parts[:2] == ["tar", "-czf"]:
                Path(parts[2]).write_bytes(b"only-a-test-fixture")
            return b""
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "qualification.json").write_text(json.dumps({
                "qualified": True, **value, "image": NEW_IMAGE,
                "bundleSha256": "fixture-bundle", "manifestSha256": "fixture-digest"}))
            with contextlib.ExitStack() as stack:
                for name, replacement in {
                    "ROOT": root, "CONFIG_PATH": root / "config", "ops": fake,
                    "manifest": lambda: value, "current": current, "image": lambda _: {"Id": NEW_IMAGE},
                    "verify_overlay": lambda *_: None, "billing_snapshot": lambda: {"fixture": "unchanged"},
                    "command": command, "routes": lambda _: [],
                }.items():
                    stack.enter_context(patch.object(release, name, replacement))
                with contextlib.redirect_stdout(io.StringIO()):
                    if lost_create:
                        with self.assertRaises(TimeoutError):
                            release.activate()
                    elif collision:
                        with self.assertRaisesRegex(RuntimeError, "already occupied"):
                            release.activate()
                    else:
                        release.activate()
            report_path = root / "deployment-result.json"
            report = json.loads(report_path.read_bytes()) if report_path.exists() else None
        return fake, refreshed, report

    def test_activation_clones_fresh_pre_stop_config_and_preserves_rollback(self):
        fake, refreshed, report = self.scenario()
        self.assertEqual(len(refreshed), 2)
        self.assertEqual(fake.created_payload["Env"], ["KEEP=fresh-fixture"])
        self.assertEqual(fake.created_payload["HostConfig"]["Memory"], 1024)
        self.assertTrue(report["success"])
        self.assertEqual(fake.inspect("tadazz")["Id"], NEW)
        self.assertEqual(fake.inspect(release.ROLLBACK)["Id"], OLD)
        self.assertFalse(fake.inspect(OLD)["State"]["Running"])

    def test_uncertain_create_response_rolls_back_owned_candidate(self):
        fake, _, report = self.scenario(lost_create=True)
        self.assertTrue(report["serviceRolledBack"])
        self.assertFalse(report["success"])
        self.assertEqual(fake.inspect("tadazz")["Id"], OLD)
        self.assertEqual(fake.inspect(release.FAILED)["Id"], NEW)
        self.assertTrue(fake.inspect(OLD)["State"]["Running"])

    def test_retained_rollback_name_blocks_cutover_without_stopping(self):
        fake, _, report = self.scenario(collision=True)
        self.assertEqual(fake.mutations, [])
        self.assertIsNone(report)
        self.assertTrue(fake.inspect(OLD)["State"]["Running"])


class RegistryEvidenceTests(unittest.TestCase):
    def original(self):
        return container(OLD, "tadazz", OLD_IMAGE, True)

    def logs(self, *events):
        lines = ["Game cleanup task started", "Tadazz protected native host listening on loopback", *events]
        return "\n".join("2026-12-03T14:00:%02d.000000001Z %s" % (index + 1, line)
                         for index, line in enumerate(lines))

    def test_exact_nonzero_registry_event_blocks_cutover(self):
        with patch.object(base, "command", return_value=self.logs("Game abc added. Total games: 1")):
            with self.assertRaisesRegex(RuntimeError, "Active rooms"):
                base.game_count_evidence(self.original())

    def test_exact_cleanup_event_restores_zero_without_claiming_atomicity(self):
        with patch.object(base, "command", return_value=self.logs(
                "Game abc added. Total games: 1", "Removed 1 empty game(s). Remaining games: 0")):
            result = base.game_count_evidence(self.original())
        self.assertEqual(result["count"], 0)
        self.assertFalse(result["checkStopRaceEliminated"])

    def test_malformed_count_line_fails_closed(self):
        with patch.object(base, "command", return_value=self.logs("untrusted text Total games: 0")):
            with self.assertRaisesRegex(RuntimeError, "Unrecognized registry"):
                base.game_count_evidence(self.original())

    def test_rotation_is_rejected_even_when_count_events_exist(self):
        original = self.original()
        original["HostConfig"]["LogConfig"]["Config"] = {"max-size": "1m"}
        with patch.object(base, "command") as command:
            with self.assertRaisesRegex(RuntimeError, "nonrotating"):
                base.game_count_evidence(original)
        command.assert_not_called()

    def test_missing_startup_evidence_fails_closed(self):
        with patch.object(base, "command", return_value="2026-12-03T14:00:01Z Game abc removed. Total games: 0"):
            with self.assertRaisesRegex(RuntimeError, "startup log"):
                base.game_count_evidence(self.original())


if __name__ == "__main__":
    unittest.main()
