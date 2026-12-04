import importlib.util
import json
from pathlib import Path
import socket
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("gateway_ready", HERE / "gateway-ready.py")
ready = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ready)

PID, UID = 1234, 5103
STATE = "ActiveState=active\nSubState=running\nMainPID=1234\n"
LISTENER = 'LISTEN 0 128 127.0.0.1:3188 0.0.0.0:* users:(("python3",pid=1234,fd=3))\n'


class ReadinessTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="sip-readiness-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.proc = self.root / "proc"
        for process in ("1234", "self"):
            (self.proc / process / "ns").mkdir(parents=True)
            (self.proc / process / "ns/net").symlink_to("net:[fixture-1]")
        (self.proc / "1234/status").write_text("Name:\tpython3\nUid:\t5103\t5103\t5103\t5103\n")
        self.stat = "1234 (python worker) " + " ".join(["S", *(["0"] * 18), "4242", "0"]) + "\n"
        (self.proc / "1234/stat").write_text(self.stat)

    def command(self, parts):
        if parts[0] == "systemctl":
            self.assertEqual(parts[-1], ready.UNIT)
            return STATE
        self.assertEqual(parts, ["ss", "-H", "-ltnp", "sport = :3188"])
        return LISTENER

    def test_active_owned_loopback_listener_is_ready_without_any_tcp_connection(self):
        with patch.object(socket, "create_connection", side_effect=AssertionError("TCP must not be attempted")):
            value = ready.probe_once(UID, self.command, self.proc)
        self.assertTrue(value["ready"])
        self.assertEqual(value["mainPid"], PID)
        self.assertFalse(value["tcpConnectionAttempted"])

    def test_inactive_starting_or_invalid_unit_metadata_fails_closed(self):
        for state in (STATE.replace("active", "inactive", 1), STATE.replace("running", "start"),
                      STATE.replace("1234", "0"), STATE + "MainPID=2345\n"):
            with self.subTest(state=state), self.assertRaises(RuntimeError):
                ready.service_snapshot(lambda _: state)

    def test_wildcard_ipv6_duplicate_or_unowned_listener_is_not_ready(self):
        for text in (LISTENER.replace("127.0.0.1", "0.0.0.0"), LISTENER.replace("127.0.0.1:3188", "[::1]:3188"),
                     LISTENER + LISTENER, LISTENER.replace("pid=1234", "pid=2345"),
                     LISTENER.replace('users:(("python3",pid=1234,fd=3))', ""),
                     LISTENER.replace("fd=3", "fd=3,pid=2345"), ""):
            with self.subTest(text=text), self.assertRaises(RuntimeError):
                ready.listener_owned_by(text, PID)

    def test_process_uid_must_match_the_nonroot_staged_service(self):
        for uid in (0, 5102, True):
            with self.subTest(uid=uid), self.assertRaises(RuntimeError):
                ready.probe_once(uid, self.command, self.proc)
        (self.proc / "1234/status").write_text("Uid:\t5103\t0\t5103\t5103\n")
        with self.assertRaisesRegex(RuntimeError, "staged service UID"):
            ready.probe_once(UID, self.command, self.proc)

    def test_a_different_network_namespace_is_rejected(self):
        path = self.proc / "1234/ns/net"
        path.unlink(); path.symlink_to("net:[other]")
        with self.assertRaisesRegex(RuntimeError, "namespace"):
            ready.probe_once(UID, self.command, self.proc)

    def test_service_restart_during_inspection_is_rejected(self):
        calls = 0
        def command(parts):
            nonlocal calls
            if parts[0] == "systemctl":
                calls += 1
                return STATE if calls == 1 else STATE.replace("1234", "2345")
            return LISTENER
        with self.assertRaisesRegex(RuntimeError, "changed during"):
            ready.probe_once(UID, command, self.proc)

    def test_reused_pid_starttime_change_is_rejected(self):
        def command(parts):
            if parts[0] == "ss":
                (self.proc / "1234/stat").write_text(self.stat.replace("4242", "4243"))
                return LISTENER
            return STATE
        with self.assertRaisesRegex(RuntimeError, "changed during"):
            ready.probe_once(UID, command, self.proc)

    def test_staged_uid_requires_known_source_and_three_distinct_identities(self):
        stage = self.root / "stage"; stage.mkdir()
        value = {"sourceCommit": ready.prepare.SOURCE,
                 "serviceUids": {"TADA_AA_ASTERISK_UID": 5101, "TADA_AA_ADAPTER_UID": 5102, "TADA_AA_FASTAGI_UID": 5103}}
        (stage / "plan.json").write_text(json.dumps(value))
        self.assertEqual(ready.staged_uid(stage), UID)
        for change in ("source", "duplicate", "root"):
            changed = json.loads(json.dumps(value))
            if change == "source": changed["sourceCommit"] = "unreviewed"
            elif change == "duplicate": changed["serviceUids"]["TADA_AA_FASTAGI_UID"] = 5102
            else: changed["serviceUids"]["TADA_AA_FASTAGI_UID"] = 0
            (stage / "plan.json").write_text(json.dumps(changed))
            with self.subTest(change=change), self.assertRaises(RuntimeError): ready.staged_uid(stage)

    def test_readiness_retries_startup_with_a_bounded_budget(self):
        now, calls = [0.0], [0]
        def sleep(duration): now[0] += duration
        def probe(uid, run):
            calls[0] += 1
            if calls[0] < 3: raise RuntimeError("starting")
            return {"ready": True}
        result = ready.wait_ready(UID, 1, probe=probe, clock=lambda: now[0], sleep=sleep)
        self.assertTrue(result["ready"])
        self.assertEqual(calls[0], 3)
        self.assertLessEqual(now[0], 1)
        def failed(uid, run): raise RuntimeError("not owned")
        with self.assertRaisesRegex(RuntimeError, "not established"):
            ready.wait_ready(UID, 1, probe=failed, clock=lambda: now[0], sleep=sleep)
        self.assertLessEqual(now[0], 1.5)

    def test_readiness_rejects_an_unbounded_or_empty_timeout_before_inspection(self):
        for budget in (0, -1, 11):
            with self.subTest(budget=budget), self.assertRaises(RuntimeError):
                ready.wait_ready(UID, budget, probe=lambda *_: self.fail("must not inspect"))

    def test_root_tcp_probe_contradicts_installed_firewall_and_is_absent_from_runbook(self):
        firewall = (HERE.parent / "firewall").read_text()
        self.assertIn('fastagi_local=(-o lo -p tcp -d 127.0.0.1 --dport 3188 -m owner ! --uid-owner "$TADA_AA_ASTERISK_UID"', firewall)
        operations = (HERE / "OPERATIONS.md").read_text()
        self.assertNotIn("socket.create_connection", operations)
        self.assertIn("sip_gateway_ready", operations)
        functions = (HERE / "operator-functions.bash").read_text()
        self.assertIn('"$SIP_BUNDLE/gateway-ready.py"', functions)
        self.assertNotIn("/dev/tcp", functions)


if __name__ == "__main__":
    unittest.main()
