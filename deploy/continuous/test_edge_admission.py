import importlib.util
import pathlib
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "edge_admission", pathlib.Path(__file__).with_name("edge-admission.py"),
)
admission = importlib.util.module_from_spec(spec)
spec.loader.exec_module(admission)


class EdgeAdmissionTests(unittest.TestCase):
    def setUp(self):
        self.pids = {role: pid for pid, role in enumerate(admission.ROLES, 10)}
        self.live = {
            pid: {"pid": pid, "startTicks": pid * 10, "uid": 1000,
                  "cgroup": f"work.slice/{role}.scope", "cgroupInode": pid * 100}
            for role, pid in self.pids.items()
        }

    def identify(self, pid):
        return self.live[pid].copy()

    def test_only_exact_cgroups_enter_and_gateway_is_not_admitted(self):
        saved = admission.inventory(self.pids, self.identify)
        batch = admission.enabled_batch(saved, self.identify)
        self.assertEqual(batch.count("socket cgroupv2 level 2"), 4)
        self.assertEqual(batch.count("redirect to :3100"), 4)
        self.assertNotIn("gateway.scope", batch)
        self.assertNotIn("skuid", batch)
        self.assertNotIn("flush table", batch)

    def test_reused_process_and_cgroup_path_refuse_stale_receipt(self):
        saved = admission.inventory(self.pids, self.identify)
        self.live[self.pids["sip"]]["cgroupInode"] += 1
        with self.assertRaisesRegex(ValueError, "identity changed"):
            admission.enabled_batch(saved, self.identify)
        self.live[self.pids["sip"]]["cgroupInode"] -= 1
        self.live[self.pids["sip"]]["startTicks"] += 1
        with self.assertRaisesRegex(ValueError, "identity changed"):
            admission.enabled_batch(saved, self.identify)

    def test_parent_cgroup_cannot_accidentally_include_the_gateway(self):
        self.live[self.pids["gateway"]]["cgroup"] = "work.slice/phone.scope/gateway"
        with self.assertRaisesRegex(ValueError, "must be disjoint"):
            admission.inventory(self.pids, self.identify)

    def test_destination_matches_only_tadazz_and_exempts_only_gateway_uid(self):
        batch = admission.destination_batch(23561)
        self.assertIn("meta skuid 23561 return", batch)
        self.assertIn("ip daddr 127.0.0.1 tcp dport 3000 counter redirect to :3100", batch)
        self.assertNotIn("cgroupv2", batch)
        with self.assertRaisesRegex(ValueError, "non-root"):
            admission.destination_batch(0)

    def test_listener_ownership_rejects_wildcard_shared_or_missing_listeners(self):
        exact = 'LISTEN 0 4096 127.0.0.1:3000 0.0.0.0:* users:(("docker-proxy",pid=567,fd=7))'
        for line in ("", exact.replace("127.0.0.1", "0.0.0.0"), exact + "\n" + exact):
            with patch.object(admission.subprocess, "check_output", return_value=line):
                with self.assertRaises(ValueError):
                    admission.listener(3000)
        with patch.object(admission.subprocess, "check_output", return_value=exact):
            self.assertEqual(admission.listener(3000), ("docker-proxy", 567))

    def test_withdraw_only_before_any_concurrent_generation_exists(self):
        state = {"schemaVersion": 1, "legacySlot": "legacy", "defaultSlot": "legacy",
                 "slots": {"legacy": {"port": 3000}}}
        self.assertEqual(admission.disabled_batch(state), f"flush chain {admission.CHAIN}\n")
        state["slots"]["candidate"] = {"port": 3201}
        with self.assertRaisesRegex(ValueError, "legacy-only"):
            admission.disabled_batch(state)


if __name__ == "__main__":
    unittest.main()
