"""Isolated release-safety checks: no Docker, Caddy or firewall mutation."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("release_gate", Path(__file__).with_name("release-gate.py"))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

CONTAINER = "a" * 64
IMAGE = "sha256:" + "b" * 64
LIVE = {"Id": CONTAINER, "Image": IMAGE, "State": {"Running": True, "Pid": 123},
        "HostConfig": {"NetworkMode": "bridge"}, "NetworkSettings": {"Networks": {"bridge": {"IPAddress": "172.17.0.2"}}}}
CONFIG = {"apps": {"http": {"servers": {"s": {"routes": [{"handle": [
    {"handler": "reverse_proxy", "upstreams": [{"dial": "127.0.0.1:3000"}]},
    {"handler": "reverse_proxy", "upstreams": [{"dial": "127.0.0.1:3290"}]},
] }]}}}}}
LISTENERS = [{"family": "tcp", "address": "00000000", "port": 3000, "state": "0A"},
             {"family": "tcp", "address": "0100007F", "port": 3001, "state": "0A"}]


class FakeSystem:
    def __init__(self):
        self.live = copy.deepcopy(LIVE)
        self.config = copy.deepcopy(CONFIG)
        self.rules = set()
        self.connections = [0]
        self.trace = []
        self.fail_install = None
        self.lost_load_response = False
        self.inserts = 0

    def inspect(self):
        return copy.deepcopy(self.live)

    def caddy(self, value=None):
        if value is None:
            return copy.deepcopy(self.config)
        self.trace.append("caddy-write")
        self.config = copy.deepcopy(value)
        if self.lost_load_response:
            self.lost_load_response = False
            raise gate.GateError("synthetic lost response")

    def sockets(self, pid):
        count = self.connections.pop(0) if len(self.connections) > 1 else self.connections[0]
        self.trace.append(f"connections:{count}")
        return copy.deepcopy(LISTENERS) + [dict(LISTENERS[0], state="01") for _ in range(count)]

    def run(self, args, *, pass_fds=()):
        assert args[0] == "nsenter", args
        assert pass_fds and args[1].startswith("--net=/proc/self/fd/"), args
        op = next(x for x in args if x in ["-I", "-C", "-D", "-S"])
        start = args.index("INPUT") + 1 + (1 if op == "-I" else 0)
        rule = tuple(args[start:])
        self.trace.append(op)
        if op == "-I":
            self.rules.add(rule)
            self.inserts += 1
            if self.fail_install == self.inserts:
                raise gate.CommandFailure("nsenter", 255)
        if op == "-C" and rule not in self.rules:
            raise gate.CommandFailure("nsenter", 1)
        if op == "-D":
            self.rules.remove(rule)
        return ""


class FakeGate(gate.BootstrapReleaseGate):
    def configure_rules(self, current):
        self.net_fd = os.open("/dev/null", os.O_RDONLY)
        self.rules = gate.admission_rules(self.transaction, "172.17.0.2")
        self.receipt.update(pid=123)


class ReleaseGateTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix="release-gate-test-")
        self.system = FakeSystem()
        self.calls = 0
        self.room_counts = [0]

    def tearDown(self):
        self.directory.cleanup()

    def rooms(self, _):
        count = self.room_counts.pop(0) if len(self.room_counts) > 1 else self.room_counts[0]
        return {"count": count, "source": "synthetic-complete-registry-evidence"}

    def make(self, timeout_seconds=1):
        return FakeGate(expected_container=CONTAINER, expected_image=IMAGE,
                        release_dir=self.directory.name, room_evidence=self.rooms, timeout_seconds=timeout_seconds,
                        system=self.system, lock_path=str(Path(self.directory.name) / "lock"))

    def test_default_allows_75_second_keepalive_to_drain_naturally(self):
        owner = FakeGate(expected_container=CONTAINER, expected_image=IMAGE,
                         release_dir=self.directory.name, room_evidence=self.rooms,
                         system=self.system, lock_path=str(Path(self.directory.name) / "lock"))
        self.assertEqual(owner.timeout, 90)
        self.system.connections = [1, 1, 0, 0]
        with patch.object(gate.time, "monotonic", side_effect=[0, 45, 75]), \
                patch.object(gate.time, "sleep", return_value=None):
            with owner:
                self.assertTrue(owner.receipt["ready"])
                self.assertLess(self.system.trace.index("connections:0"), self.system.trace.index("caddy-write"))
        self.assertFalse(self.system.rules)
        self.assertEqual(self.system.config, CONFIG)

    def test_drain_wait_accepts_120_seconds_and_rejects_out_of_bounds_before_mutation(self):
        for value in (1, 75, 90, 120):
            with self.subTest(accepted=value):
                self.assertEqual(self.make(timeout_seconds=value).timeout, value)
        for value in (0, 121):
            with self.subTest(rejected=value):
                with self.assertRaisesRegex(gate.GateError, "at most 120 seconds"):
                    self.make(timeout_seconds=value)
        self.assertFalse(self.system.trace)
        self.assertFalse(self.system.rules)

    def test_final_logging_config_is_kept_only_after_explicit_commit(self):
        final = copy.deepcopy(CONFIG)
        final["logging"] = {"logs": {"synthetic": {}}}
        with self.make() as owned:
            owned.expose(final)
            owned.commit_exposed()
        self.assertEqual(self.system.config, final)
        self.assertEqual(self.system.rules, set())

    def test_uncommitted_final_exposure_restores_original_on_failure(self):
        final = copy.deepcopy(CONFIG)
        final["logging"] = {"logs": {"synthetic": {}}}
        with self.assertRaisesRegex(RuntimeError, "acceptance"):
            with self.make() as owned:
                owned.expose(final)
                raise RuntimeError("acceptance")
        self.assertEqual(self.system.config, CONFIG)
        self.assertEqual(self.system.rules, set())

    def test_owned_exposure_can_be_regated_before_rollback_health_checks(self):
        final = copy.deepcopy(CONFIG)
        final["logging"] = {"logs": {"synthetic": {}}}
        with self.make() as owned:
            owned.expose(final)
            owned.close_public()
            self.assertEqual(self.system.config, owned.gated)
            owned.remove_rules()
            self.assertEqual(self.system.rules, set())
        self.assertEqual(self.system.config, CONFIG)

    def test_scope_of_admission_rules_preserves_established_connections(self):
        rules = gate.admission_rules("fixture", "172.17.0.2")
        self.assertEqual(len(rules), 4)
        for rule in rules:
            self.assertEqual(rule[rule.index("--ctstate") + 1], "NEW")
            self.assertIn("--syn", rule)
            self.assertIn(rule[rule.index("--dport") + 1], ["3000", "3001"])
            self.assertIn(rule[rule.index("-i") + 1], ["lo", "eth0"])
            self.assertNotIn("-F", rule)

    def test_caddy_replacement_preserves_unrelated_services_and_input(self):
        changed, count = gate.maintenance_config(CONFIG)
        self.assertEqual(count, 1)
        handles = changed["apps"]["http"]["servers"]["s"]["routes"][0]["handle"]
        self.assertEqual(handles[0]["status_code"], 503)
        self.assertEqual(handles[1], CONFIG["apps"]["http"]["servers"]["s"]["routes"][0]["handle"][1])
        self.assertEqual(CONFIG["apps"]["http"]["servers"]["s"]["routes"][0]["handle"][0]["handler"], "reverse_proxy")

    def test_zero_rooms_and_natural_connection_drain_precede_caddy_reload(self):
        self.system.connections = [1, 0, 0]
        with patch.object(gate.time, "sleep", return_value=None):
            with self.make() as owner:
                self.assertTrue(owner.receipt["ready"])
                self.assertTrue(self.system.rules)
                self.assertLess(self.system.trace.index("connections:0"), self.system.trace.index("caddy-write"))
        self.assertFalse(self.system.rules)
        self.assertEqual(self.system.config, CONFIG)
        self.assertTrue(json.loads((Path(self.directory.name) / "gate-final.json").read_text())["restored"])

    def test_initial_active_room_never_installs_rules_or_reloads(self):
        self.room_counts = [1]
        with self.assertRaises(gate.GateError):
            with self.make():
                self.fail("must not enter")
        self.assertFalse(self.system.rules)
        self.assertNotIn("-I", self.system.trace)
        self.assertNotIn("caddy-write", self.system.trace)

    def test_racing_room_aborts_before_caddy_and_restores_admission(self):
        self.room_counts = [0, 1]
        with self.assertRaises(gate.GateError):
            with self.make():
                self.fail("must not enter")
        self.assertFalse(self.system.rules)
        self.assertNotIn("caddy-write", self.system.trace)

    def test_busy_connections_time_out_without_forced_disconnection(self):
        self.system.connections = [2]
        with patch.object(gate.time, "monotonic", side_effect=[0, 2]):
            with self.assertRaises(gate.GateError):
                with self.make():
                    self.fail("must not enter")
        self.assertFalse(self.system.rules)
        self.assertNotIn("caddy-write", self.system.trace)

    def test_ambiguous_rule_install_is_cleaned_up_by_exact_owned_rule(self):
        self.system.fail_install = 2
        with self.assertRaises(gate.CommandFailure):
            with self.make():
                self.fail("must not enter")
        self.assertEqual(self.system.trace.count("-I"), 2)
        self.assertEqual(self.system.trace.count("-D"), 2)
        self.assertFalse(self.system.rules)

    def test_lost_caddy_response_is_resolved_without_duplicate_config_write(self):
        self.system.lost_load_response = True
        with self.make() as owner:
            self.assertTrue(owner.receipt["ready"])
        self.assertEqual(self.system.trace.count("caddy-write"), 2)
        self.assertEqual(self.system.config, CONFIG)

    def test_failed_activation_restores_only_our_admission_and_configuration(self):
        with self.assertRaisesRegex(RuntimeError, "synthetic activation"):
            with self.make():
                raise RuntimeError("synthetic activation")
        self.assertEqual(self.system.config, CONFIG)
        self.assertFalse(self.system.rules)

    def test_foreign_caddy_change_is_not_overwritten_during_restoration(self):
        foreign = {"apps": {"foreign": {}}}
        with self.assertRaises(gate.GateError):
            with self.make():
                self.system.config = copy.deepcopy(foreign)
        self.assertEqual(self.system.config, foreign)
        self.assertFalse(self.system.rules)

    def test_unknown_listener_layout_and_half_closed_connections_fail_closed(self):
        self.assertEqual(gate.classify_sockets(LISTENERS + [dict(LISTENERS[0], state="08")]), 1)
        self.assertEqual(gate.classify_sockets(LISTENERS + [dict(LISTENERS[0], state="06")]), 0)
        with self.assertRaises(gate.GateError):
            gate.classify_sockets(LISTENERS + [dict(LISTENERS[0], port=4000)])

    def test_identity_drift_is_rejected_before_any_mutation(self):
        self.system.live["Id"] = "c" * 64
        with self.assertRaises(gate.GateError):
            with self.make():
                self.fail("must not enter")
        self.assertFalse(self.system.trace)


if __name__ == "__main__":
    unittest.main()
