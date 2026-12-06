"""Negative inputs cannot qualify the new managed-preview lane or sandbox."""
from copy import deepcopy
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from ci_managed_previews import verify_container
from quality_managed_preview_ci import LANE, routing, verify_result


class ManagedPreviewAdmission(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        suites = []
        for index, case in enumerate(LANE["cases"]):
            tests = []
            for project in LANE["projects"]:
                name = f"trace-{index}-{project}.zip"
                (self.root / name).write_bytes(b"validator fixture, not browser evidence")
                tests.append({"projectName": project, "status": "expected", "expectedStatus": "passed",
                              "results": [{"status": "passed", "retry": 0, "errors": [],
                                           "attachments": [{"name": "trace", "path": "/evidence/" + name}]}]})
            suites.append({"title": case["file"], "specs": [{**case, "tests": tests}]})
        self.report = {"errors": [], "suites": suites, "config": {"projects": [
            {"name": p} for p in LANE["projects"]]},
            "stats": {"expected": 4, "skipped": 0, "unexpected": 0, "flaky": 0}}

    def check(self):
        return verify_result(self.report, self.root)

    def test_exact_two_cases_in_both_engines(self):
        value = self.check()
        self.assertEqual(value["actualExpected"], 4)
        self.assertEqual(len(value["artifacts"]), 4)
        self.assertFalse(value["productionAcceptance"])

    def test_missing_case_blocks_admission(self):
        self.report["suites"].pop()
        with self.assertRaises(AssertionError):
            self.check()

    def test_skipped_or_retried_case_blocks_admission(self):
        test = self.report["suites"][0]["specs"][0]["tests"][0]
        test["status"] = "skipped"
        with self.assertRaises(AssertionError):
            self.check()
        test["status"] = "expected"
        test["results"].append(deepcopy(test["results"][0]))
        with self.assertRaisesRegex(AssertionError, "Retries"):
            self.check()

    def test_wrong_or_missing_trace_blocks_admission(self):
        trace = self.report["suites"][0]["specs"][0]["tests"][0]["results"][0]["attachments"][0]
        trace["path"] = "/evidence/../../foreign-trace.zip"
        with self.assertRaises(AssertionError):
            self.check()
        trace["path"] = "/evidence/missing-trace.zip"
        with self.assertRaises(FileNotFoundError):
            self.check()

    def test_four_exact_discovered_identities(self):
        listing = "\n".join(f"  [{project}] › {case['file']}:1:1 › {case['title']}"
                            for case in LANE["cases"] for project in LANE["projects"])
        result = routing.verify_list(LANE, listing + "\nTotal: 4 tests in 2 files\n")
        self.assertEqual(result["projectExecutions"], 4)
        self.assertFalse(result["runtimeExecuted"])


class RuntimeIsolation(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.container = {
            "HostConfig": {"NetworkMode": "none", "ReadonlyRootfs": True,
                           "PortBindings": {}, "Privileged": False, "CapDrop": ["ALL"],
                           "SecurityOpt": ["no-new-privileges"],
                           "Tmpfs": {"/tmp": "rw,nosuid,size=512m"}},
            "Config": {"User": "1001:1001"},
            "Mounts": [{"Type": "bind", "Destination": "/evidence", "Source": str(self.root), "RW": True}],
        }

    def check(self):
        with patch("ci_managed_previews.os.getuid", return_value=1001), patch("ci_managed_previews.os.getgid", return_value=1001):
            verify_container(self.container, self.root)

    def test_original_isolation_contract_is_allowed(self):
        self.check()

    def test_network_or_privilege_changes_are_rejected(self):
        for key, bad in (("NetworkMode", "bridge"), ("ReadonlyRootfs", False),
                         ("Privileged", True), ("CapDrop", []),
                         ("SecurityOpt", []), ("Tmpfs", {}), ("PortBindings", {"3190/tcp": [{"HostPort": "3190"}]})):
            with self.subTest(key=key):
                old = self.container["HostConfig"][key]
                self.container["HostConfig"][key] = bad
                with self.assertRaises(RuntimeError):
                    self.check()
                self.container["HostConfig"][key] = old

    def test_docker_socket_or_other_mount_is_rejected(self):
        self.container["Mounts"].append({"Type": "bind", "Destination": "/var/run/docker.sock",
                                        "Source": "/var/run/docker.sock", "RW": True})
        with self.assertRaises(RuntimeError):
            self.check()

    def test_only_the_declared_tmpfs_can_appear_as_an_additional_mount(self):
        self.container["Mounts"].append({"Type": "tmpfs", "Destination": "/tmp"})
        self.check()
        self.container["Mounts"][-1]["Destination"] = "/cleanup"
        with self.assertRaises(RuntimeError):
            self.check()

    def test_root_runtime_is_rejected(self):
        self.container["Config"]["User"] = "0:0"
        with self.assertRaises(RuntimeError):
            self.check()


if __name__ == "__main__":
    unittest.main()
