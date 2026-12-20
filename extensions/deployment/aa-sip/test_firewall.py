"""Run the shipped firewall script against a stateful command simulator.

No privilege or packet-filter access is used. Only the two command paths in a
temporary script copy are replaced; apply, verify and rollback logic are real.
"""
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import unittest


SOURCE = Path(__file__).resolve().parent / "firewall"
MOCK = r"""
import json, os, sys
from pathlib import Path
path = Path(os.environ["FAKE_FIREWALL_STATE"])
state = json.loads(path.read_text())
family, wait, operation, chain, *rule = sys.argv[1:]
assert wait == "-w"
state["calls"].append([family, operation, chain, *rule])
chains = state[family]
code = 0
if (family == "ipv6" and operation == "-I" and
    os.environ.get("FAKE_FAIL_UID") in rule and not state.get("failed")):
    state["failed"] = True
    code = 1
elif operation == "-S":
    code = 0 if chain in chains else 1
elif operation == "-N":
    if chain in chains: code = 1
    else: chains[chain] = []
elif operation == "-X":
    if chain not in chains or chains[chain]: code = 1
    else: del chains[chain]
elif chain not in chains:
    code = 1
elif operation == "-F":
    chains[chain] = []
elif operation in ("-A", "-I"):
    if operation == "-I" and rule and rule[0].isdigit(): rule = rule[1:]
    if operation == "-I": chains[chain].insert(0, rule)
    else: chains[chain].append(rule)
elif operation == "-C":
    code = 0 if rule in chains[chain] else 1
elif operation == "-D":
    if rule not in chains[chain]: code = 1
    else: chains[chain].remove(rule)
else:
    raise AssertionError("Unsupported simulated operation")
path.write_text(json.dumps(state))
sys.exit(code)
"""


def ipv6_rule(uid, comment):
    return ["-m", "owner", "--uid-owner", str(uid), "-m", "comment",
            "--comment", comment, "-j", "DROP"]


class FirewallTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tadazz-firewall-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.mock = self.root / "packet-filter.py"
        self.mock.write_text(MOCK)
        self.state = self.root / "state.json"
        self.initial = {
            "ipv4": {"INPUT": [["-s", "203.0.113.99", "-j", "DROP"]], "OUTPUT": []},
            "ipv6": {"INPUT": [], "OUTPUT": [ipv6_rule(9000, "unrelated-service")]},
            "calls": [],
        }
        self.state.write_text(json.dumps(self.initial))
        source = SOURCE.read_text()
        for binary, family in [("iptables", "ipv4"), ("ip6tables", "ipv6")]:
            original = f"(/usr/sbin/{binary} -w)"
            self.assertEqual(source.count(original), 1)
            replacement = "(" + shlex.join(
                [sys.executable, "-B", str(self.mock), family, "-w"]) + ")"
            source = source.replace(original, replacement)
        self.assertNotIn("/usr/sbin/iptables", source)
        self.assertNotIn("/usr/sbin/ip6tables", source)
        self.script = self.root / "firewall"
        self.script.write_text(source)
        self.environment = {
            "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
            "TADA_AA_ASTERISK_UID": "5101",
            "TADA_AA_ADAPTER_UID": "5102",
            "TADA_AA_INTERFACE": "fixture0",
            "TADA_AA_BIND_IP": "192.0.2.10",
            "FAKE_FIREWALL_STATE": str(self.state),
        }

    def run_firewall(self, action, expected=0):
        result = subprocess.run(
            ["bash", str(self.script), action], env=self.environment,
            text=True, capture_output=True, timeout=10,
        )
        self.assertEqual(result.returncode, expected, result.stderr)
        return json.loads(self.state.read_text())

    def assert_baseline_only(self, state):
        self.assertEqual(state["ipv4"], self.initial["ipv4"])
        self.assertEqual(state["ipv6"], self.initial["ipv6"])

    def test_classic_has_no_ipv6_egress_for_either_service_and_keeps_ipv4_calls(self):
        state = self.run_firewall("apply")
        for uid, comment in [(5101, "tadazz-aa-sip-asterisk"), (5102, "tadazz-aa-sip-adapter")]:
            self.assertIn(ipv6_rule(uid, comment), state["ipv6"]["OUTPUT"])
        rules = state["ipv4"]["TADA_AA_SIP_OUT"]
        carrier = [r for r in rules if "fixture0" in r and "udp" in r]
        self.assertEqual(len(carrier), 4)
        self.assertTrue(all("5101" in r for r in carrier))
        self.assertIn(
            ["-m", "owner", "--uid-owner", "5101", "-o", "lo", "-p", "tcp",
             "-d", "127.0.0.1", "--dport", "3187", "-j", "ACCEPT"], rules)
        self.run_firewall("verify")
        self.assert_baseline_only(self.run_firewall("remove"))

    def test_fastagi_blocks_all_three_ipv6_uids_and_preserves_local_auth_boundary(self):
        self.environment["TADA_AA_FASTAGI_UID"] = "5103"
        state = self.run_firewall("apply")
        for uid, comment in [(5101, "tadazz-aa-sip-asterisk"),
                             (5102, "tadazz-aa-sip-adapter"),
                             (5103, "tadazz-aa-fastagi")]:
            self.assertIn(ipv6_rule(uid, comment), state["ipv6"]["OUTPUT"])
        rules = state["ipv4"]["TADA_AA_SIP_OUT"]
        self.assertTrue(any("--dport" in r and "3188" in r and "5101" in r for r in rules))
        self.assertTrue(any("--dport" in r and "3187" in r and "5103" in r for r in rules))
        self.assertIn(
            ["-o", "lo", "-p", "tcp", "-d", "127.0.0.1", "--dport", "3188",
             "-m", "owner", "!", "--uid-owner", "5101", "-m", "comment",
             "--comment", "tadazz-aa-fastagi", "-j", "DROP"], state["ipv4"]["OUTPUT"])
        self.run_firewall("verify")
        self.assert_baseline_only(self.run_firewall("remove"))

    def test_adapter_only_reaches_room_edge_after_legacy_loopback_translation(self):
        self.environment["TADA_AA_FASTAGI_UID"] = "5103"
        state = self.run_firewall("apply")
        rules = state["ipv4"]["TADA_AA_SIP_OUT"]
        adapter = ["-m", "owner", "--uid-owner", "5102", "-o", "lo", "-p", "tcp",
                   "-d", "127.0.0.1", "--dport"]
        edge = adapter + [
            "3100", "-m", "conntrack", "--ctstate", "DNAT", "--ctdir", "ORIGINAL",
            "--ctproto", "tcp", "--ctorigdst", "127.0.0.1", "--ctorigdstport", "3000",
            "-m", "comment", "--comment", "tadazz-aa-sip-room-edge", "-j", "ACCEPT",
        ]
        self.assertIn(adapter + ["3000", "-j", "ACCEPT"], rules)
        self.assertEqual([rule for rule in rules if "3100" in rule], [edge])
        self.assertLess(rules.index(edge), rules.index(["-j", "DROP"]))
        self.run_firewall("verify")
        rules.remove(edge)
        self.state.write_text(json.dumps(state))
        self.run_firewall("verify", expected=1)
        self.assert_baseline_only(self.run_firewall("remove"))

    def test_verify_rejects_missing_asterisk_ipv6_rule(self):
        self.run_firewall("apply")
        state = json.loads(self.state.read_text())
        state["ipv6"]["OUTPUT"].remove(ipv6_rule(5101, "tadazz-aa-sip-asterisk"))
        self.state.write_text(json.dumps(state))
        self.run_firewall("verify", expected=1)

    def test_duplicate_apply_fails_without_changing_existing_rules(self):
        before = self.run_firewall("apply")
        after = self.run_firewall("apply", expected=1)
        for family in ["ipv4", "ipv6"]:
            self.assertEqual(after[family], before[family])
        self.run_firewall("verify")

    def test_partial_apply_failure_removes_only_owned_rules(self):
        self.environment["TADA_AA_FASTAGI_UID"] = "5103"
        self.environment["FAKE_FAIL_UID"] = "5102"
        state = self.run_firewall("apply", expected=1)
        self.assertTrue(state["failed"])
        self.assertTrue(any(c[:3] == ["ipv6", "-I", "OUTPUT"] and "5101" in c
                            for c in state["calls"]))
        self.assert_baseline_only(state)


if __name__ == "__main__":
    unittest.main()
