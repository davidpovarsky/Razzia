"""Isolated release-safety checks: no Docker, Caddy or firewall mutation."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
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
NGINX_CONFIG = "# configuration file /etc/nginx/nginx.conf:\nworker_processes 2;\nevents {}\nhttp { server { listen 3000; } }\n"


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
        self.nginx = {"master": {"pid": 124, "startTicks": 1, "networkNamespace": 456},
                      "native": {"pid": 125, "startTicks": 2}, "workers": [(126, 3)],
                      "readyWorkers": [(126, 3)], "retiringWorkers": [], "startingWorkers": []}
        self.nginx_config = NGINX_CONFIG
        self.nginx_configuration_reads = 0
        self.nginx_config_drift_at = None
        self.nginx_test_failure = False
        self.nginx_identity_drift = False
        self.nginx_native_restart = False
        self.nginx_hup_ambiguous = False
        self.nginx_hup_acknowledged = True
        self.nginx_hup_count = 0
        self.nginx_restart_during_drain = False
        self.nginx_immutable_reads = 0
        self.nginx_immutable_failure_at = None

    def nginx_state(self, current):
        return copy.deepcopy(self.nginx)

    def nginx_test(self, current):
        self.trace.append("nginx-test")
        if self.nginx_test_failure:
            raise gate.CommandFailure("nginx", 1)

    def nginx_configuration(self, current):
        self.nginx_configuration_reads += 1
        if self.nginx_configuration_reads == self.nginx_config_drift_at:
            self.nginx_config += "# concurrent configuration change\n"
        return self.nginx_config

    def nginx_sources(self, state):
        return {"nginxExecutableSha256": "d" * 64, "nativeScriptSha256": "e" * 64}

    def nginx_immutable_evidence(self, current, configuration):
        self.nginx_immutable_reads += 1
        if self.nginx_immutable_reads == self.nginx_immutable_failure_at:
            raise gate.GateError("Inspected nginx/native image sources were modified")
        return {"image": current["Image"], "configurationSha256": configuration["configurationSha256"],
                "canonicalSources": configuration["configurationSources"], "unmodifiedImageSources": True}

    def open_pidfd(self, pid):
        if self.nginx_identity_drift:
            self.nginx["master"]["startTicks"] += 1
        return os.open("/dev/null", os.O_RDONLY)

    def nginx_hup(self, pidfd):
        self.trace.append("nginx-hup")
        self.nginx_hup_count += 1
        if self.nginx_hup_acknowledged:
            self.nginx["workers"].append((127, 4))
            self.nginx["readyWorkers"].append((127, 4))
        if self.nginx_native_restart:
            self.nginx["native"]["startTicks"] += 1
        if self.nginx_hup_ambiguous:
            raise gate.CommandFailure("pidfd_send_signal", 255)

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
        if self.nginx_restart_during_drain:
            self.nginx["native"]["startTicks"] += 1
            self.nginx_restart_during_drain = False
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
        self.receipt.update(pid=123, networkNamespace=456)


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
        with patch.object(gate.time, "monotonic", side_effect=[0, 0, 45, 75]), \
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
        with patch.object(gate.time, "monotonic", side_effect=[0, 0, 2]):
            with self.assertRaises(gate.GateError):
                with self.make():
                    self.fail("must not enter")
        self.assertFalse(self.system.rules)
        self.assertNotIn("caddy-write", self.system.trace)

    def test_nginx_hup_is_once_after_all_rules_and_before_full_socket_drain(self):
        self.system.connections = [1, 0, 0]
        with patch.object(gate.time, "sleep", return_value=None):
            with self.make() as owner:
                self.assertEqual(self.system.nginx_hup_count, 1)
                self.assertLess(max(i for i, value in enumerate(self.system.trace) if value == "-I"),
                                self.system.trace.index("nginx-hup"))
                self.assertLess(self.system.trace.index("nginx-hup"), self.system.trace.index("connections:1"))
                self.assertLess(self.system.trace.index("connections:0"), self.system.trace.index("caddy-write"))
                self.assertTrue(owner.receipt["nginxGracefulReload"]["configurationUnchanged"])
                self.assertTrue(owner.receipt["nginxGracefulReload"]["nativeProcessUnchanged"])

    def test_nginx_config_test_failure_aborts_without_signal_or_caddy(self):
        self.system.nginx_test_failure = True
        with self.assertRaises(gate.CommandFailure):
            with self.make():
                self.fail("must not enter")
        self.assertEqual(self.system.nginx_hup_count, 0)
        self.assertFalse(self.system.rules)
        self.assertNotIn("caddy-write", self.system.trace)

    def test_actual_mainthread_comm_still_requires_exact_native_identity(self):
        system = gate.System()
        common = {"networkNamespace": 456, "pidNamespace": 456, "executableIdentity": [1, 2, 3, 4]}
        identities = {
            124: dict(common, pid=124, parentPid=123, startTicks=1, executable="/usr/sbin/nginx",
                      argv=["nginx: master process nginx -g daemon off;"]),
            125: dict(common, pid=125, parentPid=123, startTicks=2, executable="/usr/bin/node",
                      argv=["node", "/app/socket/index.cjs"]),
            126: dict(common, pid=126, parentPid=124, startTicks=3, executable="/usr/sbin/nginx",
                      argv=["nginx: worker process"]),
        }
        with patch.object(system, "run", return_value="PID PPID COMMAND\n124 123 nginx\n125 123 MainThread\n126 124 nginx\n"), \
                patch.object(gate, "process_identity", side_effect=lambda pid: copy.deepcopy(identities[pid])), \
                patch.object(gate.Path, "stat", return_value=SimpleNamespace(st_ino=456)):
            self.assertEqual(system.nginx_state(LIVE)["native"]["pid"], 125)
            identities[125]["argv"] = ["node", "/app/unreviewed.cjs"]
            with self.assertRaises(gate.GateError):
                system.nginx_state(LIVE)

    def test_immutable_config_guard_checks_image_mounts_diff_and_canonical_sources(self):
        system = gate.System()
        configuration = gate.nginx_config_evidence(NGINX_CONFIG)
        current = dict(LIVE, Mounts=[{"Destination": "/app/config"}])
        canonical = ["/etc/nginx/nginx.conf", "/usr/sbin/nginx", "/app/socket/index.cjs"]
        differences = "C /app\nA /app/logs\nC /tmp\nA /tmp/unrelated\n"

        def command(args):
            return json.dumps(canonical) if args[1] == "exec" else differences

        with patch.dict(gate.INSPECTED_NGINX_CONFIG_SHA256, {IMAGE: configuration["configurationSha256"]}), \
                patch.object(system, "run", side_effect=command):
            self.assertTrue(system.nginx_immutable_evidence(current, configuration)["unmodifiedImageSources"])
            for path in ("/etc/nginx", "/etc/nginx/nginx.conf", "/usr/sbin/nginx", "/app/socket/index.cjs"):
                with self.subTest(modified=path):
                    differences = "C " + path + "\n"
                    with self.assertRaises(gate.GateError):
                        system.nginx_immutable_evidence(current, configuration)
            differences = ""
            for destination in ("/etc", "/etc/nginx", "/app/socket", "/usr/sbin/nginx"):
                with self.subTest(mount=destination):
                    with self.assertRaises(gate.GateError):
                        system.nginx_immutable_evidence(dict(current, Mounts=[{"Destination": destination}]), configuration)
            canonical[0] = "/app/config/foreign.conf"
            with self.assertRaises(gate.GateError):
                system.nginx_immutable_evidence(current, configuration)
            with self.assertRaises(gate.GateError):
                system.nginx_immutable_evidence(current, dict(configuration, configurationSha256="0" * 64))

    def test_image_source_drift_during_drain_aborts_before_caddy(self):
        self.system.nginx_immutable_failure_at = 4
        with self.assertRaisesRegex(gate.GateError, "image sources were modified"):
            with self.make():
                self.fail("must not enter")
        self.assertEqual(self.system.nginx_hup_count, 1)
        self.assertFalse(self.system.rules)
        self.assertNotIn("caddy-write", self.system.trace)

    def test_positive_shutdown_or_keepalive_minimum_timeout_is_rejected(self):
        for directive in ("worker_shutdown_timeout 2s;", "keepalive_min_timeout 5s;",
                          "worker_shutdown_timeout unknown;"):
            with self.subTest(directive=directive):
                with self.assertRaises(gate.GateError):
                    gate.nginx_config_evidence(NGINX_CONFIG + directive)
        self.assertEqual(gate.nginx_config_evidence(NGINX_CONFIG +
            "worker_shutdown_timeout 0; keepalive_min_timeout 0ms;")["configurationSources"],
            ["/etc/nginx/nginx.conf"])
        with self.assertRaises(gate.GateError):
            gate.nginx_config_evidence("events {} http {}")

    def test_preexisting_worker_transition_is_not_adopted(self):
        self.system.nginx["retiringWorkers"] = [126]
        with self.assertRaisesRegex(gate.GateError, "already in progress"):
            with self.make():
                self.fail("must not enter")
        self.assertEqual(self.system.nginx_hup_count, 0)
        self.assertFalse(self.system.rules)

    def test_master_identity_drift_before_signal_is_rejected(self):
        self.system.nginx_identity_drift = True
        with self.assertRaisesRegex(gate.GateError, "changed before signaling"):
            with self.make():
                self.fail("must not enter")
        self.assertEqual(self.system.nginx_hup_count, 0)
        self.assertFalse(self.system.rules)

    def test_config_drift_before_signal_is_rejected(self):
        self.system.nginx_config_drift_at = 2
        with self.assertRaisesRegex(gate.GateError, "changed before signaling"):
            with self.make():
                self.fail("must not enter")
        self.assertEqual(self.system.nginx_hup_count, 0)
        self.assertFalse(self.system.rules)

    def test_config_drift_after_hup_never_reloads_again_or_reaches_caddy(self):
        self.system.nginx_config_drift_at = 3
        with self.assertRaisesRegex(gate.GateError, "changed after signaling"):
            with self.make():
                self.fail("must not enter")
        self.assertEqual(self.system.nginx_hup_count, 1)
        self.assertFalse(self.system.rules)
        self.assertNotIn("caddy-write", self.system.trace)

    def test_native_restart_after_hup_aborts_and_preserves_workers(self):
        self.system.nginx_native_restart = True
        with self.assertRaisesRegex(gate.GateError, "native server changed"):
            with self.make():
                self.fail("must not enter")
        self.assertEqual(self.system.nginx_hup_count, 1)
        self.assertEqual(self.system.nginx["workers"], [(126, 3), (127, 4)])
        self.assertFalse(self.system.rules)
        self.assertNotIn("caddy-write", self.system.trace)

    def test_lost_hup_response_is_resolved_from_generation_without_resending(self):
        self.system.nginx_hup_ambiguous = True
        with self.make() as owner:
            self.assertTrue(owner.receipt["nginxGracefulReload"]["signalResponseAmbiguous"])
        self.assertEqual(self.system.nginx_hup_count, 1)

    def test_native_respawn_during_drain_is_rejected_before_caddy(self):
        self.system.nginx_restart_during_drain = True
        with self.assertRaisesRegex(gate.GateError, "changed during connection drain"):
            with self.make():
                self.fail("must not enter")
        self.assertEqual(self.system.nginx_hup_count, 1)
        self.assertFalse(self.system.rules)
        self.assertNotIn("caddy-write", self.system.trace)

    def test_config_drift_during_drain_is_rejected_before_caddy(self):
        self.system.nginx_config_drift_at = 4
        with self.assertRaisesRegex(gate.GateError, "changed during connection drain"):
            with self.make():
                self.fail("must not enter")
        self.assertEqual(self.system.nginx_hup_count, 1)
        self.assertFalse(self.system.rules)
        self.assertNotIn("caddy-write", self.system.trace)

    def test_missing_hup_acknowledgement_aborts_without_resending_or_caddy(self):
        self.system.nginx_hup_acknowledged = False
        with patch.object(gate.time, "monotonic", side_effect=[0, 6]):
            with self.assertRaisesRegex(gate.GateError, "no second signal"):
                with self.make():
                    self.fail("must not enter")
        self.assertEqual(self.system.nginx_hup_count, 1)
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
