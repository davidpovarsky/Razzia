"""Synthetic filesystem/runner controls, NOT actual container capacity evidence."""
from contextlib import ExitStack, redirect_stdout
import errno
import io
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile
import threading
import time
import unittest
from unittest.mock import call, patch

import ci_operator_packages as operator
import operator_container_resources as resources


class ResourceEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.proc = self.root / "proc"
        self.groups = self.root / "cgroup"
        self.evidence = self.root / "evidence"
        self.container = "a" * 64
        self.pid = 34567
        self.observed = {"Id": self.container, "State": {"Pid": self.pid}}
        self.membership = f"/system.slice/docker-{self.container}.scope"
        self.pid_directory = self.proc / str(self.pid)
        self.pid_directory.mkdir(parents=True)
        (self.pid_directory / "cgroup").write_text(f"0::{self.membership}\n")
        self.group = self.groups / self.membership.lstrip("/")
        self.group.mkdir(parents=True)
        self.evidence.mkdir()
        self.values = {
            "pids.current": "57\n", "pids.peak": "86\n", "pids.max": "512\n",
            "pids.events": "max 3\n", "memory.current": "12345678\n",
            "memory.peak": "23456789\n", "memory.max": "4294967296\n",
            "memory.events": "low 0\nhigh 1\nmax 2\noom 3\noom_kill 1\n",
            "cpu.stat": "usage_usec 987654\nuser_usec 876543\nsystem_usec 111111\nnr_periods 100\nnr_throttled 11\nthrottled_usec 12345\n",
            "cpu.max": "200000 100000\n",
        }
        for name, value in self.values.items():
            (self.group / name).write_text(value)

    def wait_until(self, predicate):
        end = time.monotonic() + 1
        while time.monotonic() < end:
            if predicate():
                return
            time.sleep(0.001)
        self.fail("Synthetic observer condition was not reached")

    def reader(self):
        return resources.CgroupReader(self.container, self.observed, self.proc, self.groups)

    def sampler(self, **kwargs):
        return resources.ResourceSampler(self.evidence, self.container, self.observed,
                                         proc_root=self.proc, cgroup_root=self.groups, **kwargs)

    def test_exact_systemd_cgroupfs_and_rootless_membership(self):
        for path in (self.membership, f"/docker/{self.container}",
                     f"/user.slice/user-1001.slice/user@1001.service/app.slice/docker-{self.container}.scope"):
            with self.subTest(path=path):
                self.assertEqual("/" + "/".join(resources.membership("0::" + path, self.container)), path)

    def test_full_container_id_and_inspect_binding_required_before_host_read(self):
        with patch.object(resources, "directory") as opened:
            for value in ("", self.container[:12], self.container.upper(), "../" + self.container,
                          self.container + "0", 42):
                with self.subTest(value=value), self.assertRaises(resources.EvidenceProblem):
                    resources.CgroupReader(value, self.observed, self.proc, self.groups)
            with self.assertRaisesRegex(resources.EvidenceProblem, "ID_MISMATCH"):
                resources.CgroupReader("b" * 64, self.observed, self.proc, self.groups)
            opened.assert_not_called()

    def test_non_running_or_invalid_pid_is_not_invented_as_zero_usage(self):
        for pid in (0, -1, True, "34567", None, 2**31):
            with self.subTest(pid=pid), self.assertRaisesRegex(
                    resources.EvidenceProblem, "PID_UNAVAILABLE"):
                resources.CgroupReader(self.container, {"Id": self.container, "State": {"Pid": pid}})
        with self.assertRaises(resources.EvidenceProblem):
            resources.CgroupReader(self.container, {"Id": self.container, "State": []})

    def test_v1_missing_and_ambiguous_v2_are_explicit(self):
        for value, status in (("5:memory:/docker/x\n", "UNSUPPORTED"),
                              ("", "UNSUPPORTED"),
                              (f"0::{self.membership}\n0::{self.membership}\n", "REJECTED")):
            with self.subTest(value=value), self.assertRaises(resources.EvidenceProblem) as raised:
                resources.membership(value, self.container)
            self.assertEqual(raised.exception.status, status)

    def test_membership_rejects_traversal_escape_foreign_leaf_and_deleted_group(self):
        invalid = (
            f"/../{self.container}", f"/system.slice/./{self.container}",
            f"/system.slice//{self.container}", f"relative/{self.container}",
            f"/system.slice/{self.container}/child", f"/docker/{'b' * 64}",
            f"/system.slice/docker-{self.container}.scope-foreign",
            f"/system.slice/evil\\parent/{self.container}", f"/system.slice/\x00/{self.container}",
            f"/system.slice/{self.container}/", "/",
        )
        for value in invalid:
            with self.subTest(value=value), self.assertRaises(resources.EvidenceProblem):
                resources.membership("0::" + value, self.container)
        with self.assertRaises(resources.EvidenceProblem) as raised:
            resources.membership(f"0::{self.membership} (deleted)", self.container)
        self.assertEqual(raised.exception.status, "MISSING")

    def test_fixed_counter_values_are_preserved_with_raw_bytes(self):
        result = self.reader().snapshot()
        self.assertEqual(result["status"], "COLLECTED")
        self.assertEqual(set(result["files"]), set(self.values))
        for name, raw in self.values.items():
            self.assertEqual(result["files"][name]["raw"], raw)
        self.assertEqual(result["files"]["pids.current"]["value"], 57)
        self.assertEqual(result["files"]["pids.events"]["value"], {"max": 3})
        self.assertEqual(result["files"]["memory.events"]["value"]["oom_kill"], 1)
        self.assertEqual(result["files"]["cpu.max"]["value"], {"quota": 200000, "period": 100000})
        self.assertEqual(result["files"]["cpu.stat"]["value"]["nr_throttled"], 11)

    def test_max_limits_and_future_stat_keys_remain_exact(self):
        (self.group / "pids.max").write_text("max\n")
        (self.group / "memory.max").write_text("max\n")
        (self.group / "cpu.max").write_text("max 100000\n")
        (self.group / "cpu.stat").write_text("usage_usec 7\nfuture.counter 9\n")
        result = self.reader().snapshot()
        self.assertEqual(result["status"], "COLLECTED")
        self.assertEqual(result["files"]["pids.max"]["value"], "max")
        self.assertEqual(result["files"]["memory.max"]["value"], "max")
        self.assertEqual(result["files"]["cpu.max"]["value"]["quota"], "max")
        self.assertEqual(result["files"]["cpu.stat"]["value"]["future.counter"], 9)

    def test_missing_optional_peak_and_all_missing_are_not_zero(self):
        (self.group / "pids.peak").unlink()
        result = self.reader().snapshot()
        self.assertEqual(result["status"], "PARTIAL")
        self.assertEqual(result["files"]["pids.peak"]["status"], "MISSING")
        self.assertNotIn("value", result["files"]["pids.peak"])
        for path in self.group.iterdir():
            path.unlink()
        result = self.reader().snapshot()
        self.assertEqual(result["status"], "MISSING")
        self.assertTrue(all(item["status"] == "MISSING" and "value" not in item
                            for item in result["files"].values()))

    def test_counter_parse_failures_remain_explicit_and_preserve_adjacent_values(self):
        bad = (("pids.current", "-1\n"), ("pids.current", "max\n"),
               ("pids.events", "max 1\nmax 2\n"), ("memory.events", ""),
               ("cpu.max", "max 0\n"), ("cpu.max", "200000\n"))
        for name, text in bad:
            with self.subTest(name=name, text=text):
                (self.group / name).write_text(text)
                result = self.reader().snapshot()
                self.assertEqual(result["status"], "PARTIAL")
                self.assertEqual(result["files"][name]["status"], "ERROR")
                self.assertNotIn("value", result["files"][name])
                self.assertEqual(result["files"]["memory.peak"]["value"], 23456789)
                (self.group / name).write_text(self.values[name])

    def test_oversized_and_non_ascii_files_are_rejected_without_unbounded_read(self):
        for content in (b"9" * (resources.READ_LIMIT + 1), b"\xff\n"):
            (self.group / "pids.current").write_bytes(content)
            result = self.reader().snapshot()
            self.assertNotIn("value", result["files"]["pids.current"])
            self.assertIn(result["files"]["pids.current"]["status"], ("REJECTED", "ERROR"))
            self.assertEqual(result["files"]["pids.peak"]["value"], 86)

    def test_symlink_root_parent_and_final_directory_are_not_followed(self):
        linked_root = self.root / "linked-groups"
        linked_root.symlink_to(self.groups, target_is_directory=True)
        reader = resources.CgroupReader(self.container, self.observed, self.proc, linked_root)
        self.assertEqual(reader.snapshot()["status"], "REJECTED")
        real_parent = self.root / "hidden-parent"
        parent = self.groups / "system.slice"
        parent.rename(real_parent)
        parent.symlink_to(real_parent, target_is_directory=True)
        self.assertEqual(self.reader().snapshot()["status"], "REJECTED")
        parent.unlink()
        real_parent.rename(parent)
        real_group = self.root / "hidden-group"
        self.group.rename(real_group)
        self.group.symlink_to(real_group, target_is_directory=True)
        self.assertEqual(self.reader().snapshot()["status"], "REJECTED")

    def test_symlink_proc_directory_and_membership_file_are_not_followed(self):
        membership_file = self.pid_directory / "cgroup"
        original = self.root / "outside-membership"
        membership_file.rename(original)
        membership_file.symlink_to(original)
        self.assertEqual(self.reader().snapshot()["status"], "REJECTED")
        membership_file.unlink()
        original.rename(membership_file)
        moved = self.root / "outside-pid"
        self.pid_directory.rename(moved)
        self.pid_directory.symlink_to(moved, target_is_directory=True)
        self.assertEqual(self.reader().snapshot()["status"], "REJECTED")

    def test_counter_symlink_and_fifo_are_never_read(self):
        path = self.group / "memory.current"
        path.unlink()
        outside = self.root / "outside-secret"
        outside.write_text("not kernel data")
        path.symlink_to(outside)
        result = self.reader().snapshot()
        self.assertEqual(result["files"]["memory.current"]["status"], "REJECTED")
        self.assertNotIn("raw", result["files"]["memory.current"])
        path.unlink()
        os.mkfifo(path)
        result = self.reader().snapshot()
        self.assertEqual(result["files"]["memory.current"]["code"], "REGULAR_HOST_FILE_REQUIRED")
        self.assertEqual(outside.read_text(), "not kernel data")

    def test_host_permission_error_is_explicit_without_zero_or_fallback(self):
        original = resources.read_file

        def denied(fd, name):
            if name == "memory.events":
                raise PermissionError(errno.EACCES, "fixture denial")
            return original(fd, name)

        with patch.object(resources, "read_file", side_effect=denied):
            result = self.reader().snapshot()
        item = result["files"]["memory.events"]
        self.assertEqual((item["status"], item["errno"]), ("ERROR", errno.EACCES))
        self.assertNotIn("value", item)
        self.assertEqual(result["files"]["pids.events"]["value"]["max"], 3)

    def test_every_host_open_is_read_only_and_no_follow(self):
        original = resources.os.open
        with patch.object(resources.os, "open", wraps=original) as opened:
            self.assertEqual(self.reader().snapshot()["status"], "COLLECTED")
        for invocation in opened.call_args_list:
            flags = invocation.args[1]
            self.assertEqual(flags & os.O_ACCMODE, os.O_RDONLY)
            self.assertTrue(flags & os.O_NOFOLLOW)

    def test_pinned_group_survives_pid_exit_and_rejects_directory_replacement(self):
        reader = self.reader()
        first = reader.snapshot()
        shutil.rmtree(self.pid_directory)
        self.assertEqual(reader.snapshot()["status"], "COLLECTED")
        old_group = self.root / "old-pinned-group"
        self.group.rename(old_group)
        shutil.copytree(old_group, self.group)
        result = reader.snapshot()
        self.assertEqual((result["status"], result["code"]),
                         ("REJECTED", "CGROUP_DIRECTORY_IDENTITY_CHANGED"))
        self.assertEqual(first["files"]["pids.current"]["value"], 57)

    def test_one_second_daemon_samples_join_and_private_exclusive_files(self):
        sampler = self.sampler()
        with patch.object(sampler.stop_event, "wait", side_effect=[False, True]) as waiting:
            sampler.start()
            sampler.thread.join(timeout=1)
            self.assertFalse(sampler.thread.is_alive())
            result = sampler.finish()
        self.assertEqual(waiting.call_args_list, [call(1), call(1)])
        self.assertTrue(sampler.thread.daemon)
        self.assertFalse(sampler.thread.is_alive())
        self.assertEqual(result["status"], "COLLECTED")
        self.assertEqual(result["sampleCount"], 2)
        self.assertEqual(resources.SHUTDOWN_TIMEOUT_SECONDS, 2)
        self.assertTrue(result["observerJoined"])
        self.assertTrue(result["summaryFinalized"])
        output = self.evidence / "container-resources"
        self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o700)
        for name in ("samples.jsonl", "summary.json"):
            self.assertEqual(stat.S_IMODE((output / name).stat().st_mode), 0o600)
        rows = [json.loads(line) for line in (output / "samples.jsonl").read_text().splitlines()]
        self.assertEqual([row["sequence"] for row in rows], [0, 1])
        original = (output / "samples.jsonl").read_bytes()
        duplicate = self.sampler().start().finish()
        self.assertEqual(duplicate["status"], "ERROR")
        self.assertEqual((output / "samples.jsonl").read_bytes(), original)

    def test_container_disappearance_retains_initial_and_last_valid_snapshot(self):
        with patch.object(resources, "INTERVAL_SECONDS", 0.005):
            sampler = self.sampler().start()
            self.wait_until(lambda: sampler.metadata()["sampleCount"] >= 1)
            shutil.rmtree(self.group)
            shutil.rmtree(self.pid_directory)
            self.wait_until(lambda: sampler.metadata()["lastSampleStatus"] == "MISSING")
            result = sampler.finish()
        summary = json.loads((self.evidence / "container-resources/summary.json").read_text())
        self.assertEqual(result["status"], "PARTIAL")
        self.assertEqual(result["lastSampleStatus"], "MISSING")
        self.assertEqual(summary["initialSnapshot"]["files"]["pids.current"]["value"], 57)
        self.assertEqual(summary["lastValidSnapshot"], summary["initialSnapshot"])
        self.assertEqual(summary["lastSnapshot"]["status"], "MISSING")
        self.assertEqual(summary["lastSnapshot"]["files"], {})
        self.assertFalse(sampler.thread.is_alive())

    def test_missing_initial_proc_and_v1_are_honest_not_capacity_results(self):
        for value in (None, "5:memory:/unrelated\n"):
            with self.subTest(value=value):
                if value is None:
                    (self.pid_directory / "cgroup").unlink()
                else:
                    (self.pid_directory / "cgroup").write_text(value)
                sampler = self.sampler().start()
                result = sampler.finish()
                summary = json.loads((self.evidence / "container-resources/summary.json").read_text())
                self.assertEqual(result["readableSnapshotCount"], 0)
                self.assertIn(result["status"], ("MISSING", "UNSUPPORTED"))
                self.assertIsNone(summary["lastValidSnapshot"])
                self.assertTrue(summary["diagnosticOnly"])
                shutil.rmtree(self.evidence / "container-resources")

    def test_output_failure_is_reported_and_thread_stops(self):
        with patch.object(resources, "INTERVAL_SECONDS", 0.005):
            sampler = self.sampler().start()
            self.wait_until(lambda: sampler.metadata()["writtenSampleCount"] >= 1)
            original = sampler._write

            def denied(fd, text, **kwargs):
                if fd == sampler.log_fd:
                    raise OSError(errno.ENOSPC, "fixture full")
                return original(fd, text, **kwargs)

            with patch.object(sampler, "_write", side_effect=denied):
                self.wait_until(lambda: bool(sampler.metadata()["collectionErrors"]))
                result = sampler.finish()
        self.assertEqual(result["status"], "ERROR")
        self.assertEqual(result["collectionErrors"][0]["errno"], errno.ENOSPC)
        self.assertGreater(result["sampleCount"], result["writtenSampleCount"])
        self.assertTrue(sampler.stop_event.is_set())
        self.assertFalse(sampler.thread.is_alive())

    def test_stuck_reader_has_bounded_stop_and_cannot_publish_after_finish(self):
        entered, release = threading.Event(), threading.Event()
        original = resources.CgroupReader.snapshot

        def blocked(reader):
            entered.set()
            release.wait(10)
            return original(reader)

        with patch.object(resources.CgroupReader, "snapshot", blocked), \
                patch.object(resources, "SHUTDOWN_TIMEOUT_SECONDS", 0.02):
            sampler = self.sampler().start()
            try:
                self.assertTrue(entered.wait(1))
                start = time.monotonic()
                result = sampler.finish()
                self.assertLess(time.monotonic() - start, 1)
                self.assertEqual(result["status"], "ERROR")
                self.assertFalse(result["observerJoined"])
                self.assertTrue(result["observerAliveAtReturn"])
                self.assertTrue(result["shutdownIncomplete"])
                self.assertFalse(result["summaryFinalized"])
                self.assertEqual(result["admittedOperationAtReturn"], "host-read")
                self.assertEqual(result["sampleCount"], 0)
                output = self.evidence / "container-resources"
                before = {path.name: path.read_bytes() for path in output.iterdir()}
                self.assertEqual(before["samples.jsonl"], b"")
                self.assertIsNone(json.loads(before["summary.json"])["completedAt"])
                frozen = sampler.metadata()
            finally:
                release.set()
                sampler.thread.join(timeout=1)
            self.assertFalse(sampler.thread.is_alive())
            self.assertEqual(sampler.metadata(), frozen)
            self.assertEqual({path.name: path.read_bytes() for path in output.iterdir()}, before)

    def test_stalled_output_is_bounded_and_discloses_an_admitted_file_operation(self):
        entered, release = threading.Event(), threading.Event()
        sampler = self.sampler()
        original = resources.os.write
        log_writes = []

        def blocked(fd, data):
            if fd == sampler.log_fd:
                log_writes.append(len(data))
                entered.set()
                release.wait(10)
            return original(fd, data)

        with patch.object(resources.os, "write", side_effect=blocked), \
                patch.object(resources, "SHUTDOWN_TIMEOUT_SECONDS", 0.02):
            sampler.start()
            try:
                self.assertTrue(entered.wait(1))
                start = time.monotonic()
                result = sampler.finish()
                self.assertLess(time.monotonic() - start, 1)
                self.assertEqual(result["status"], "ERROR")
                self.assertFalse(result["observerJoined"])
                self.assertTrue(result["admittedFileOperationMayComplete"])
                self.assertEqual(result["admittedOperationAtReturn"], "evidence-write")
                self.assertEqual(result["writtenSampleCount"], 0)
                frozen = sampler.metadata()
                summary = (self.evidence / "container-resources/summary.json").read_bytes()
            finally:
                release.set()
                sampler.thread.join(timeout=1)
            self.assertFalse(sampler.thread.is_alive())
            self.assertEqual(len(log_writes), 1)  # Only the write admitted before freeze may complete.
            self.assertEqual(sampler.metadata(), frozen)
            self.assertEqual((self.evidence / "container-resources/summary.json").read_bytes(), summary)

    def test_output_root_symlink_is_rejected_without_writing_outside(self):
        outside = self.root / "outside-evidence"
        outside.mkdir()
        self.evidence.rmdir()
        self.evidence.symlink_to(outside, target_is_directory=True)
        result = self.sampler().start().finish()
        self.assertEqual(result["status"], "ERROR")
        self.assertEqual(list(outside.iterdir()), [])


class RunnerDiagnosticIsolationTests(unittest.TestCase):
    """Mock orchestration proves result/cleanup contracts, not a Docker execution."""

    def run_fixture(self, lane_name, browser_exit, failure_stage=None):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            revision = "c" * 40
            container = "d" * 64
            image_id = "sha256:" + "e" * 64
            image = {"Id": image_id, "Config": {"Labels": {"org.opencontainers.image.revision": revision}}}
            observed = {
                "Id": container, "Image": image_id, "State": {"Pid": 12345},
                "HostConfig": {"NetworkMode": "none", "ReadonlyRootfs": True, "Memory": 4294967296,
                               "NanoCpus": 2000000000},
                "Config": {"User": "1001:1001"}, "Mounts": [{"Destination": "/evidence"}],
            }
            lane = operator.operator_lane(lane_name)
            events = []
            commands = []
            entered, release = threading.Event(), threading.Event()
            actual_samplers = []

            def check_output(command, **_kwargs):
                commands.append(command)
                if command[:3] == ["docker", "image", "inspect"]:
                    return json.dumps([image])
                if command[:2] == ["docker", "inspect"]:
                    return json.dumps([observed])
                return revision + "\n"

            def run(command, **_kwargs):
                commands.append(command)
                output = ""
                if command[:2] == ["docker", "run"] and "--detach" in command:
                    output = container + "\n"
                if command[:2] == ["docker", "wait"]:
                    events.append("wait")
                    if failure_stage == "stuck-reader":
                        self.assertTrue(entered.wait(1))
                    output = str(browser_exit) + "\n"
                if command[:2] == ["docker", "rm"]:
                    events.append("remove")
                return subprocess.CompletedProcess(command, 0, stdout=output, stderr="")

            class FakeSampler:
                def __init__(self, evidence, full_id, inspection):
                    self.evidence = evidence
                    if full_id != container or inspection != observed:
                        raise AssertionError("Wrong exact runtime identity")
                    events.append("construct")

                def start(self):
                    events.append("start")
                    if failure_stage == "start":
                        raise OSError("synthetic observer start failure")
                    return self

                def finish(self):
                    events.append("finish")
                    if failure_stage == "finish":
                        raise OSError("synthetic observer finish failure")
                    return {"diagnosticOnly": True, "status": "MISSING", "readableSnapshotCount": 0}

            def blocked_snapshot(_reader):
                entered.set()
                release.wait(10)
                return {"at": resources.utc(), "status": "PARTIAL",
                        "files": {"pids.current": {"status": "OK", "raw": "1\\n", "value": 1}}}

            def actual_sampler(evidence, full_id, inspection):
                sampler = resources.ResourceSampler(evidence, full_id, inspection)
                original_finish = sampler.finish

                def finish():
                    events.append("finish")
                    return original_finish()

                sampler.finish = finish
                actual_samplers.append(sampler)
                return sampler

            contexts = [
                patch.dict(operator.os.environ, {"GITHUB_ACTIONS": "true", "TQL_PACKAGE_CI_ISOLATED": "1"}),
                patch.object(operator.os, "getuid", return_value=1001),
                patch.object(operator.os, "getgid", return_value=1001),
                patch.object(operator, "ROOT", root),
                patch.object(operator, "operator_lane", return_value=lane),
                patch.object(operator, "source_refs", return_value=[]),
                patch.object(operator, "verify_container"),
                patch.object(operator.routing, "verify_list", return_value={}),
                patch.object(operator, "read_json", return_value={}),
                patch.object(operator, "verify_report", return_value={}),
                patch.object(operator, "verify_builds", return_value={}),
                patch.object(operator, "verify_sequence", return_value={}),
                patch.object(operator, "file_ref", return_value={}),
                patch.object(operator, "ResourceSampler", actual_sampler if failure_stage == "stuck-reader" else FakeSampler),
                patch.object(resources.CgroupReader, "snapshot", blocked_snapshot),
                patch.object(resources, "SHUTDOWN_TIMEOUT_SECONDS", 0.02),
                patch.object(operator.subprocess, "check_output", side_effect=check_output),
                patch.object(operator.subprocess, "run", side_effect=run),
                patch.object(operator.sys, "argv", ["runner", "--lane", lane_name, "--image", image_id]),
                redirect_stdout(io.StringIO()),
            ]
            with ExitStack() as stack:
                for context in contexts:
                    stack.enter_context(context)
                try:
                    start = time.monotonic()
                    code = operator.main()
                    if actual_samplers:
                        self.assertLess(time.monotonic() - start, 1)
                        frozen = actual_samplers[0].metadata()
                finally:
                    release.set()
                    for sampler in actual_samplers:
                        sampler.thread.join(timeout=1)
                if actual_samplers:
                    self.assertEqual(actual_samplers[0].metadata(), frozen)
                    self.assertFalse(actual_samplers[0].thread.is_alive())
            receipt = json.loads((root / "work/quality-lab/operator-packages" / lane_name / "receipt.json").read_text())
            return code, receipt, events, commands

    def test_failed_original_browser_stays_failed_with_missing_diagnostics_and_sampler_stops_before_rm(self):
        for lane in ("package-runtime", "package-sequence"):
            code, receipt, events, commands = self.run_fixture(lane, 7)
            self.assertEqual((code, receipt["status"], receipt["browserExit"]), (1, "FAIL", 7))
            self.assertEqual(receipt["resourceEvidence"]["status"], "MISSING")
            self.assertLess(events.index("finish"), events.index("remove"))
            self.assertFalse(any(command[:2] == ["docker", "exec"] for command in commands))
            for command in commands:
                if command[:2] == ["docker", "run"]:
                    for name, value in (("--pids-limit", "512"), ("--memory", "4g"),
                                        ("--cpus", "2"), ("--shm-size", "512m")):
                        self.assertEqual(command[command.index(name) + 1], value)

    def test_diagnostic_start_or_finish_error_never_changes_original_success(self):
        for stage in ("start", "finish"):
            code, receipt, events, _ = self.run_fixture("package-runtime", 0, stage)
            self.assertEqual((code, receipt["status"], receipt["browserExit"]), (0, "PASS", 0))
            self.assertEqual(receipt["resourceEvidence"]["status"], "ERROR")
            if stage == "finish":
                self.assertLess(events.index("finish"), events.index("remove"))

    def test_real_observer_stuck_reader_cannot_block_original_cleanup_or_change_verdict(self):
        for browser_exit, status in ((0, "PASS"), (7, "FAIL")):
            code, receipt, events, _ = self.run_fixture("package-runtime", browser_exit, "stuck-reader")
            self.assertEqual(receipt["status"], status)
            self.assertEqual(code, 0 if browser_exit == 0 else 1)
            diagnostic = receipt["resourceEvidence"]
            self.assertEqual(diagnostic["status"], "ERROR")
            self.assertFalse(diagnostic["observerJoined"])
            self.assertTrue(diagnostic["observerAliveAtReturn"])
            self.assertTrue(diagnostic["shutdownIncomplete"])
            self.assertLess(events.index("finish"), events.index("remove"))

    def test_actual_browser_failure_remains_authoritative_if_observer_also_fails(self):
        code, receipt, events, _ = self.run_fixture("package-runtime", 9, "finish")
        self.assertEqual((code, receipt["status"], receipt["browserExit"]), (1, "FAIL", 9))
        self.assertEqual(receipt["resourceEvidence"]["status"], "ERROR")
        self.assertIn("Actual original operator browser journey failed", receipt["error"])
        self.assertLess(events.index("finish"), events.index("remove"))


if __name__ == "__main__":
    unittest.main()
