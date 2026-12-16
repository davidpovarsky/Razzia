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
from types import SimpleNamespace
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

    def test_public_counter_projection_uses_existing_snapshot_without_more_host_reads(self):
        snapshot = self.reader().snapshot()
        before = json.loads(json.dumps(snapshot))
        expected = {
            "memory.current": {"status": "OBSERVED", "value": 12345678},
            "memory.peak": {"status": "OBSERVED", "value": 23456789},
            "memory.max": {"status": "OBSERVED", "value": 4294967296},
            "memory.events.low": {"status": "OBSERVED", "value": 0},
            "memory.events.high": {"status": "OBSERVED", "value": 1},
            "memory.events.max": {"status": "OBSERVED", "value": 2},
            "memory.events.oom": {"status": "OBSERVED", "value": 3},
            "memory.events.oom_kill": {"status": "OBSERVED", "value": 1},
            "memory.events.oom_group_kill": {"status": "UNKNOWN", "value": None},
            "pids.current": {"status": "OBSERVED", "value": 57},
            "pids.peak": {"status": "OBSERVED", "value": 86},
            "pids.max": {"status": "OBSERVED", "value": 512},
            "pids.events.max": {"status": "OBSERVED", "value": 3},
        }
        with patch.object(resources, "read_file", side_effect=AssertionError("No extra host read")), \
                patch.object(resources, "directory", side_effect=AssertionError("No extra directory read")):
            actual = resources.public_counter_snapshot(snapshot)
        self.assertEqual(actual, expected)
        self.assertEqual(snapshot, before)

    def test_public_counter_projection_never_echoes_private_or_future_fields(self):
        snapshot = self.reader().snapshot()
        private = "PRIVATE-COUNTER-SENTINEL"
        snapshot.update({"cgroupPath": "/" + private, "containerId": private,
                         "error": private, "processCensus": {"rows": [{"executablePath": private}]}})
        for entry in snapshot["files"].values():
            entry["raw"] = private
            entry["error"] = private
        snapshot["files"][private] = {"status": "OK", "value": private}
        snapshot["files"]["memory.events"]["value"][private] = private
        before = json.loads(json.dumps(snapshot))
        actual = resources.public_counter_snapshot(snapshot)
        encoded = json.dumps(actual, separators=(",", ":"))
        self.assertNotIn(private, encoded)
        self.assertEqual(len(actual), 13)
        self.assertLess(len(encoded.encode("utf-8")), 2048)
        for row in actual.values():
            self.assertEqual(set(row), {"status", "value"})
            self.assertIn(row["status"], ("OBSERVED", "UNKNOWN", "UNLIMITED"))
            if row["status"] == "OBSERVED":
                self.assertIs(type(row["value"]), int)
            else:
                self.assertIsNone(row["value"])
        self.assertEqual(actual["memory.events.oom_kill"], {"status": "OBSERVED", "value": 1})
        self.assertEqual(snapshot, before)

    def test_public_counter_projection_missing_invalid_or_oversized_values_are_unknown(self):
        unknown = {"status": "UNKNOWN", "value": None}
        for snapshot in (None, [], {}, {"status": "ERROR", "files": {}},
                         {"status": "COLLECTED", "files": []},
                         {"status": True, "files": {}}):
            with self.subTest(snapshot=snapshot):
                actual = resources.public_counter_snapshot(snapshot)
                self.assertEqual(len(actual), 13)
                self.assertTrue(all(row == unknown for row in actual.values()))
        original = self.reader().snapshot()
        for value in (None, True, False, -1, 9007199254740992, 1.5, "3", "max", [], {}):
            with self.subTest(value=value):
                snapshot = json.loads(json.dumps(original))
                snapshot["files"]["memory.peak"]["value"] = value
                self.assertEqual(resources.public_counter_snapshot(snapshot)["memory.peak"], unknown)
                self.assertEqual(resources.public_counter_snapshot(snapshot)["pids.peak"],
                                 {"status": "OBSERVED", "value": 86})
        for entry in (None, [], {"status": "MISSING", "value": 0},
                      {"status": True, "value": 0}, {"status": "OK"},
                      {"status": "OK", "value": {"max": True}}):
            with self.subTest(entry=entry):
                snapshot = json.loads(json.dumps(original))
                snapshot["files"]["pids.events"] = entry
                self.assertEqual(resources.public_counter_snapshot(snapshot)["pids.events.max"], unknown)
        (self.group / "pids.peak").unlink()
        self.assertEqual(resources.public_counter_snapshot(self.reader().snapshot())["pids.peak"], unknown)

    def test_public_counter_projection_distinguishes_unlimited_limits_zero_and_exact_integer_bound(self):
        (self.group / "pids.max").write_text("max\n")
        (self.group / "memory.max").write_text("max\n")
        (self.group / "memory.peak").write_text("9007199254740991\n")
        actual = resources.public_counter_snapshot(self.reader().snapshot())
        self.assertEqual(actual["pids.max"], {"status": "UNLIMITED", "value": None})
        self.assertEqual(actual["memory.max"], {"status": "UNLIMITED", "value": None})
        self.assertEqual(actual["memory.peak"], {"status": "OBSERVED", "value": 9007199254740991})
        self.assertEqual(actual["memory.events.low"], {"status": "OBSERVED", "value": 0})
        self.assertEqual(actual["memory.events.oom_group_kill"], {"status": "UNKNOWN", "value": None})

    def test_public_counter_metadata_keeps_snapshot_gaps_and_original_finish_freeze(self):
        snapshot = self.reader().snapshot()
        sampler = self.sampler()
        sampler.initial = snapshot
        sampler.last = {"status": "MISSING", "files": {}}
        sampler.last_valid = snapshot
        sampler.sample_count = 2
        sampler.written_count = 2
        sampler.valid_count = 1
        sampler.status_counts = {"COLLECTED": 1, "MISSING": 1}
        with patch.object(resources, "read_file", side_effect=AssertionError("No extra host read")), \
                patch.object(resources, "directory", side_effect=AssertionError("No extra directory read")):
            result = sampler.finish()
        counters = result["cgroupCounterEvidence"]
        self.assertTrue(counters["diagnosticOnly"])
        self.assertFalse(counters["causeInference"])
        self.assertEqual(counters["initialSnapshot"]["memory.peak"],
                         {"status": "OBSERVED", "value": 23456789})
        self.assertEqual(counters["lastValidSnapshot"], counters["initialSnapshot"])
        self.assertTrue(all(row == {"status": "UNKNOWN", "value": None}
                            for row in counters["lastSnapshot"].values()))
        self.assertEqual((result["sampleCount"], result["writtenSampleCount"],
                          result["readableSnapshotCount"]), (2, 2, 1))
        self.assertEqual((result["status"], result["lastSampleStatus"]), ("PARTIAL", "MISSING"))
        self.assertFalse(result["observerStarted"])
        self.assertFalse(result["shutdownIncomplete"])
        snapshot["files"]["memory.peak"]["value"] = 0
        self.assertEqual(sampler.metadata(), result)


class ProcessCensusTests(unittest.TestCase):
    """Only disposable files; no live /proc census, process launch or Docker."""

    reader = ResourceEvidenceTests.reader
    sampler = ResourceEvidenceTests.sampler
    wait_until = ResourceEvidenceTests.wait_until

    def setUp(self):
        ResourceEvidenceTests.setUp(self)
        self.observed.update({
            "Image": "sha256:" + "b" * 64,
            "HostConfig": {"ReadonlyRootfs": True},
            "Config": {"Entrypoint": ["node"]},
            "Mounts": [{"Destination": "/evidence"}],
        })
        self.image = self.root / "synthetic-image"
        self.image.mkdir()
        self.browser = self.pid + 1
        self.server = self.pid + 2
        self.parameters = {}
        self.put_process(self.pid, parent=777, start=100, threads=3, user=50, system=20)
        self.put_process(self.browser, parent=self.pid, start=110, threads=7, user=70, system=30,
                         executable="/opt/playwright/chromium-123/chrome-linux/chrome")
        self.put_process(self.server, parent=self.pid, start=120, threads=2, user=10, system=5)
        (self.group / "cgroup.type").write_text("domain\n")
        self.set_members([self.pid, self.browser, self.server], 12)
        original = resources.os.readlink

        def virtual_executable(path, *, dir_fd=None):
            value = original(path, dir_fd=dir_fd)
            if path == "exe" and value.startswith(str(self.image) + "/"):
                return value[len(str(self.image)):]
            return value

        self.link_patch = patch.object(resources.os, "readlink", side_effect=virtual_executable)
        self.link_patch.start()
        self.addCleanup(self.link_patch.stop)

    def put_process(self, pid, **changes):
        values = self.parameters.get(pid, {
            "parent": self.pid, "start": 130, "threads": 1, "user": 0, "system": 0,
            "executable": "/usr/local/bin/node", "rss": 100,
        }) | changes
        self.parameters[pid] = values
        directory = self.proc / str(pid)
        directory.mkdir(exist_ok=True)
        fields = ["0"] * 50
        fields[0] = "S"
        for index, key in ((1, "parent"), (11, "user"), (12, "system"), (17, "threads"), (19, "start")):
            fields[index] = str(values[key])
        (directory / "stat").write_text(f"{pid} (private ) process name) " + " ".join(fields) + "\n")
        status = f"Name:\tDO_NOT_EMIT_PRIVATE_NAME\nPid:\t{pid}\nTgid:\t{pid}\nPPid:\t{values['parent']}\nThreads:\t{values['threads']}\n"
        if values["rss"] is not None:
            status += f"VmRSS:\t{values['rss']} kB\n"
        (directory / "status").write_text(status)
        (directory / "cgroup").write_text(f"0::{self.membership}\n")
        target = self.image / values["executable"].lstrip("/")
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists():
            target.write_bytes(b"Synthetic non-executable test data")
        link = directory / "exe"
        if link.is_symlink():
            link.unlink()
        link.symlink_to(target)

    def set_members(self, pids, tasks):
        (self.group / "cgroup.procs").write_text("".join(f"{pid}\n" for pid in pids))
        (self.group / "pids.current").write_text(f"{tasks}\n")

    def is_directory(self, fd, pid):
        actual = os.fstat(fd)
        expected = (self.proc / str(pid)).stat()
        return (actual.st_dev, actual.st_ino) == (expected.st_dev, expected.st_ino)

    def census(self, reader=None):
        return (reader or self.reader()).snapshot()["processCensus"]

    def row(self, census, pid):
        return next(row for row in census["rows"] if row["pid"] == pid)

    def test_actual_census_has_independent_thread_arithmetic_and_private_data_boundary(self):
        result = self.reader().snapshot()
        self.assertIn("processCensus", result)
        census = result["processCensus"]
        self.assertEqual(result["status"], "COLLECTED")
        self.assertEqual(census["observedThreads"], 12)
        self.assertEqual(census["status"], "COLLECTED")
        self.assertTrue(census["observedPartitionComplete"])
        self.assertEqual(len(census["rows"]), 3)
        self.assertEqual(sum(row["threads"] for row in census["rows"]), 12)
        self.assertEqual(census["clockTicksPerSecond"], os.sysconf("SC_CLK_TCK"))
        self.assertEqual(census["inspectedInitPid"], self.pid)
        self.assertEqual(census["boundInitStartTicks"], 100)
        self.assertTrue(census["initExecutableQualified"])
        self.assertEqual(census["expectedInitExecutablePath"], "/usr/local/bin/node")
        self.assertTrue(census["rssObservationsComplete"])
        self.assertEqual(census["groups"]["playwright-chromium"], {
            "processes": 1, "threads": 7, "userTicks": 70, "systemTicks": 30,
            "rssApproxBytes": 102400, "rssUnknownProcesses": 0,
        })
        self.assertEqual(census["groups"]["node-server-and-harness"]["threads"], 5)
        self.assertEqual(census["groups"]["node-server-and-harness"]["rssApproxBytes"], 204800)
        self.assertNotIn("DO_NOT_EMIT_PRIVATE_NAME", json.dumps(census))
        self.assertNotIn("private ) process name", json.dumps(census))
        self.assertFalse(census["atomic"])
        self.assertGreater(census["overhead"]["fixedFileReadAttempts"], 0)
        self.assertGreater(census["overhead"]["decodedBytesLowerBound"], 0)
        self.assertGreater(census["overhead"]["wallNs"], 0)
        self.assertGreaterEqual(census["overhead"]["readerThreadCpuNs"], 0)

    def test_same_pid_new_start_never_inherits_old_cpu_delta(self):
        reader = self.reader()
        first = self.census(reader)
        self.assertIsNone(self.row(first, self.browser)["cpuDeltaFromPreviousObservation"])
        self.put_process(self.browser, user=80, system=32)
        second = self.census(reader)
        self.assertEqual(self.row(second, self.browser)["cpuDeltaFromPreviousObservation"],
                         {"userTicks": 10, "systemTicks": 2})
        self.put_process(self.browser, start=999, user=1, system=1)
        third = self.census(reader)
        row = self.row(third, self.browser)
        self.assertTrue(row["pidReusedSincePreviousObservation"])
        self.assertEqual(row["category"], "unclassified")
        self.assertFalse(third["observedPartitionComplete"])
        self.assertIsNone(row["cpuDeltaFromPreviousObservation"])
        self.assertIsNone(row["previousObservationAt"])
        self.assertIsNone(row["previousObservationMonotonicNs"])

    def test_pid_reuse_during_read_rejects_entire_process_observation(self):
        original = resources.read_file
        changed = False

        def swap(fd, name):
            nonlocal changed
            value = original(fd, name)
            if name == "stat" and self.is_directory(fd, self.browser) and not changed:
                changed = True
                self.put_process(self.browser, start=999)
            return value

        with patch.object(resources, "read_file", side_effect=swap):
            census = self.census()
        self.assertFalse(census["processObservationsComplete"])
        self.assertNotIn(self.browser, [row["pid"] for row in census["rows"]])
        self.assertTrue(any(item.get("code") == "PROCESS_IDENTITY_OR_THREAD_COUNT_CHANGED" for item in census["problems"]))

    def test_membership_change_during_read_does_not_cross_container_boundary(self):
        original = resources.read_file
        changed = False

        def move(fd, name):
            nonlocal changed
            value = original(fd, name)
            if name == "cgroup" and self.is_directory(fd, self.browser) and not changed:
                changed = True
                (self.proc / str(self.browser) / "cgroup").write_text("0::/docker/" + "b" * 64 + "\n")
            return value

        with patch.object(resources, "read_file", side_effect=move):
            census = self.census()
        self.assertFalse(census["observedPartitionComplete"])
        self.assertNotIn(self.browser, [row["pid"] for row in census["rows"]])
        self.assertTrue(any(item.get("code") == "CGROUP_DOES_NOT_MATCH_EXACT_CONTAINER" for item in census["problems"]))

    def test_missing_process_and_unknown_executable_never_become_zero_or_known_role(self):
        shutil.rmtree(self.proc / str(self.browser))
        self.put_process(self.server, executable="/private/customer-name/unknown-binary")
        census = self.census()
        self.assertFalse(census["observedPartitionComplete"])
        self.assertEqual(self.row(census, self.server)["category"], "unclassified")
        self.assertNotIn("customer-name", json.dumps(census))
        self.assertTrue(any(item.get("pid") == self.browser and item["status"] == "MISSING"
                            for item in census["problems"]))

    def test_orphan_or_parent_cycle_is_unclassified_even_with_a_known_browser_path(self):
        self.put_process(self.browser, parent=99999)
        census = self.census()
        self.assertEqual(self.row(census, self.browser)["category"], "unclassified")
        self.assertFalse(census["observedPartitionComplete"])
        self.put_process(self.browser, parent=self.server, start=120)
        self.put_process(self.server, parent=self.browser, start=120)
        census = self.census()
        for pid in (self.browser, self.server):
            self.assertEqual(self.row(census, pid)["ancestry"], "UNRESOLVED_PARENT_IDENTITY")

    def test_container_init_start_change_does_not_rebind_executable_roles(self):
        reader = self.reader()
        self.assertTrue(self.census(reader)["observedPartitionComplete"])
        self.put_process(self.pid, start=101)
        census = self.census(reader)
        self.assertFalse(census["observedPartitionComplete"])
        self.assertEqual(self.row(census, self.pid)["ancestry"], "CONTAINER_INIT_IDENTITY_CHANGED")
        self.assertTrue(all(row["category"] == "unclassified" for row in census["rows"]))

    def test_readonly_image_binding_and_full_executable_path_are_required_for_roles(self):
        self.observed["HostConfig"]["ReadonlyRootfs"] = False
        census = self.census()
        self.assertFalse(census["imageExecutableBinding"])
        self.assertTrue(all(row["category"] == "unclassified" for row in census["rows"]))
        self.observed["HostConfig"]["ReadonlyRootfs"] = True
        self.put_process(self.browser, executable="/tmp/opt/playwright/chromium-123/chrome-linux/chrome")
        self.assertEqual(self.row(self.census(), self.browser)["category"], "unclassified")

    def test_changed_browser_executable_identity_is_not_silently_relabelled(self):
        reader = self.reader()
        self.assertTrue(self.census(reader)["observedPartitionComplete"])
        binary = self.image / self.parameters[self.browser]["executable"].lstrip("/")
        retained = binary.with_name("original-binary")
        binary.rename(retained)
        binary.write_bytes(b"different synthetic inode")
        census = self.census(reader)
        row = self.row(census, self.browser)
        self.assertEqual(row["category"], "unclassified")
        self.assertEqual(row["executableProblem"]["code"], "READONLY_EXECUTABLE_IDENTITY_CHANGED")

    def test_webkit_and_chromium_support_processes_use_install_identity_not_process_name(self):
        self.put_process(self.browser, executable="/opt/playwright/webkit-321/minibrowser-wpe/libexec/WebKitWebProcess")
        self.assertEqual(self.row(self.census(), self.browser)["category"], "playwright-webkit")
        self.put_process(self.browser, executable="/opt/playwright/chromium_headless_shell-987/chrome-linux/headless_shell")
        self.assertEqual(self.row(self.census(), self.browser)["category"], "playwright-chromium")

    def test_duplicate_excessive_and_malformed_member_lists_remain_incomplete(self):
        for content, expected in (
            (f"{self.pid}\n{self.pid}\n", "DUPLICATE_MEMBER_PID"),
            ("\n".join(str(pid) for pid in range(1, 514)), "PROCESS_MEMBER_LIMIT"),
            ("0\n", "INVALID_MEMBER_PID"),
            ("1\nnot-a-pid\n", "INVALID_PROCESS_NUMBER"),
        ):
            with self.subTest(expected=expected):
                (self.group / "cgroup.procs").write_text(content)
                snapshot = self.reader().snapshot()
                self.assertEqual(snapshot["status"], "COLLECTED")
                census = snapshot["processCensus"]
                self.assertFalse(census["observedPartitionComplete"])
                self.assertEqual(census["problems"][0]["code"], expected)

    def test_nested_threaded_and_symlinked_topology_are_not_assumed_complete(self):
        for value in ("threaded", "domain threaded", "domain invalid"):
            (self.group / "cgroup.type").write_text(value + "\n")
            self.assertEqual(self.census()["problems"][0]["code"], "PROCESS_CGROUP_TOPOLOGY_UNSUPPORTED")
        (self.group / "cgroup.type").write_text("domain\n")
        child = self.group / "child"
        child.mkdir()
        self.assertEqual(self.census()["problems"][0]["code"], "PROCESS_CGROUP_DESCENDANTS_UNSUPPORTED")
        child.rmdir()
        child.symlink_to(self.root / "missing-child")
        self.assertEqual(self.census()["problems"][0]["code"], "PROCESS_CGROUP_DESCENDANTS_UNSUPPORTED")

    def test_task_sum_mismatch_keeps_original_counter_and_explicit_partial_census(self):
        (self.group / "pids.current").write_text("13\n")
        snapshot = self.reader().snapshot()
        self.assertEqual(snapshot["files"]["pids.current"]["value"], 13)
        census = snapshot["processCensus"]
        self.assertEqual(census["observedThreads"], 12)
        self.assertTrue(census["processObservationsComplete"])
        self.assertFalse(census["taskCountsReconciled"])
        self.assertFalse(census["observedPartitionComplete"])

    def test_member_set_change_is_explicit_and_does_not_retain_departed_row(self):
        original = resources.read_file
        reads = 0

        def departed(fd, name):
            nonlocal reads
            if name == "cgroup.procs":
                reads += 1
                if reads == 2:
                    self.set_members([self.pid, self.server], 5)
            return original(fd, name)

        with patch.object(resources, "read_file", side_effect=departed):
            census = self.census()
        self.assertEqual(census["membersBefore"], [self.pid, self.browser, self.server])
        self.assertEqual(census["membersAfter"], [self.pid, self.server])
        self.assertNotIn(self.browser, [row["pid"] for row in census["rows"]])
        self.assertFalse(census["observedPartitionComplete"])

    def test_oversized_malformed_and_duplicate_proc_fields_preserve_other_members(self):
        directory = self.proc / str(self.browser)
        for name, value in (
            ("stat", "x" * (resources.READ_LIMIT + 1)),
            ("stat", "not numeric process stat\n"),
            ("status", f"Pid: {self.browser}\nPid: {self.browser}\n"),
            ("status", f"Pid: {self.browser}\nTgid: {self.browser}\nPPid: {self.pid}\nThreads: -1\n"),
        ):
            with self.subTest(name=name):
                self.put_process(self.browser)
                (directory / name).write_text(value)
                census = self.census()
                self.assertFalse(census["observedPartitionComplete"])
                self.assertEqual({row["pid"] for row in census["rows"]}, {self.pid, self.server})

    def test_missing_rss_is_unknown_memory_and_does_not_become_zero_measurement(self):
        self.put_process(self.browser, rss=None)
        census = self.census()
        self.assertIsNone(self.row(census, self.browser)["rssApproxBytes"])
        self.assertEqual(census["groups"]["playwright-chromium"]["rssUnknownProcesses"], 1)
        self.assertTrue(census["taskCountsReconciled"])
        self.assertFalse(census["rssObservationsComplete"])
        self.assertEqual(census["status"], "PARTIAL")

    def test_cpu_tick_rate_unavailable_is_not_an_invented_seconds_measurement(self):
        with patch.object(resources.os, "sysconf", side_effect=ValueError("synthetic unavailable")):
            reader = self.reader()
        snapshot = reader.snapshot()
        self.assertEqual(snapshot["status"], "COLLECTED")
        census = snapshot["processCensus"]
        self.assertIsNone(census["clockTicksPerSecond"])
        self.assertEqual(census["status"], "PARTIAL")
        self.assertEqual(self.row(census, self.browser)["userTicks"], 70)

    def test_cpu_regression_before_or_between_samples_rejects_numeric_row(self):
        reader = self.reader()
        self.census(reader)
        self.put_process(self.browser, user=1)
        second = self.census(reader)
        self.assertNotIn(self.browser, [row["pid"] for row in second["rows"]])
        self.assertTrue(any(item.get("code") == "PROCESS_CPU_COUNTER_REGRESSED" for item in second["problems"]))
        self.put_process(self.browser, user=70)
        original = resources.read_file
        reads = 0

        def regression(fd, name):
            nonlocal reads
            value = original(fd, name)
            if name == "stat" and self.is_directory(fd, self.browser):
                reads += 1
                if reads == 1:
                    self.put_process(self.browser, user=1)
            return value

        with patch.object(resources, "read_file", side_effect=regression):
            changed = self.census()
        self.assertNotIn(self.browser, [row["pid"] for row in changed["rows"]])
        self.assertTrue(any(item.get("code") == "PROCESS_CPU_COUNTER_REGRESSED" for item in changed["problems"]))

    def test_executable_changes_during_observation_keeps_numeric_row_unclassified(self):
        original = resources.ProcessCensus._executable
        reads = 0

        def changed(reader, fd):
            nonlocal reads
            observed = original(reader, fd)
            if self.is_directory(fd, self.browser):
                reads += 1
                if reads == 1:
                    self.put_process(self.browser, executable="/private/replacement")
            return observed

        with patch.object(resources.ProcessCensus, "_executable", changed):
            census = self.census()
        row = self.row(census, self.browser)
        self.assertEqual(row["threads"], 7)
        self.assertEqual(row["category"], "unclassified")
        self.assertEqual(row["executableProblem"]["code"], "EXECUTABLE_CHANGED_DURING_READ")
        self.assertFalse(census["observedPartitionComplete"])
        self.assertNotIn("/private/replacement", json.dumps(census))

    def test_init_executable_unavailable_cannot_bind_other_process_roles(self):
        reader = self.reader()
        self.census(reader)
        (self.proc / str(self.pid) / "exe").unlink()
        census = self.census(reader)
        self.assertTrue(all(row["category"] == "unclassified" for row in census["rows"]))
        self.assertEqual(self.row(census, self.pid)["ancestry"], "CONTAINER_INIT_EXECUTABLE_UNAVAILABLE")

    def test_entrypoint_name_does_not_qualify_a_writable_or_unknown_init_executable(self):
        self.put_process(self.pid, executable="/evidence/node")
        census = self.census()
        self.assertEqual(self.row(census, self.pid)["category"], "unclassified")
        self.assertEqual(self.row(census, self.pid)["ancestry"], "CONTAINER_INIT_EXECUTABLE_UNQUALIFIED")
        self.assertFalse(census["initExecutableQualified"])
        self.assertFalse(census["observedPartitionComplete"])
        self.assertTrue(all(row["category"] == "unclassified" for row in census["rows"]))
        self.assertNotIn("/evidence/node", json.dumps(census))

    def test_process_permission_error_preserves_counter_and_other_rows(self):
        original = resources.read_file

        def denied(fd, name):
            if name == "status" and self.is_directory(fd, self.browser):
                raise PermissionError(errno.EACCES, "synthetic denied")
            return original(fd, name)

        with patch.object(resources, "read_file", side_effect=denied):
            snapshot = self.reader().snapshot()
        self.assertEqual(snapshot["status"], "COLLECTED")
        census = snapshot["processCensus"]
        self.assertEqual({row["pid"] for row in census["rows"]}, {self.pid, self.server})
        self.assertEqual(next(item for item in census["problems"] if item.get("pid") == self.browser)["errno"], errno.EACCES)

    def test_directory_and_executable_catalog_bounds_remain_explicit(self):
        with patch.object(resources, "CENSUS_DIRECTORY_LIMIT", 1):
            census = self.census()
        self.assertEqual(census["problems"][0]["code"], "PROCESS_TOPOLOGY_SCAN_LIMIT")
        self.assertFalse(census["observedPartitionComplete"])
        with patch.object(resources, "CENSUS_EXECUTABLE_LIMIT", 0):
            census = self.census()
        self.assertEqual(self.row(census, self.browser)["category"], "unclassified")
        self.assertEqual(self.row(census, self.browser)["executableProblem"]["code"], "EXECUTABLE_CATALOG_LIMIT")

    def test_image_mount_and_entrypoint_mismatch_never_assigns_a_role(self):
        for key, value in (("Mounts", [{"Destination": "/opt/playwright"}]),
                           ("Mounts", []), ("Mounts", None),
                           ("Config", {"Entrypoint": ["different"]}),
                           ("Config", None), ("HostConfig", None),
                           ("Image", "unqualified-image")):
            with self.subTest(key=key, value=value), patch.dict(self.observed, {key: value}):
                census = self.census()
                self.assertFalse(census["imageExecutableBinding"])
                self.assertTrue(all(row["category"] == "unclassified" for row in census["rows"]))

    def test_exact_event_counter_with_partial_census_has_no_allocation_attribution(self):
        self.put_process(self.browser, executable="/unknown")
        snapshot = self.reader().snapshot()
        self.assertEqual(snapshot["files"]["pids.events"]["value"], {"max": 3})
        self.assertEqual(snapshot["processCensus"]["status"], "PARTIAL")
        self.assertFalse(snapshot["processCensus"]["observedPartitionComplete"])
        self.assertFalse(any(key in snapshot for key in ("capacityPassed", "allocationFailure", "causedByBrowser")))

    def test_cancellation_stops_new_proc_reads_after_the_admitted_read_returns(self):
        cancelled = threading.Event()
        original = resources.read_file
        visited = []

        def stop_after_one(fd, name):
            if name == "stat":
                self.assertFalse(cancelled.is_set())
                visited.append(name)
                value = original(fd, name)
                cancelled.set()
                return value
            return original(fd, name)

        reader = resources.CgroupReader(self.container, self.observed, self.proc, self.groups,
                                         cancelled=cancelled.is_set)
        with patch.object(resources, "read_file", side_effect=stop_after_one):
            snapshot = reader.snapshot()
        self.assertEqual(visited, ["stat"])
        self.assertEqual(snapshot["status"], "COLLECTED")
        census = snapshot["processCensus"]
        self.assertFalse(census["observedPartitionComplete"])
        self.assertTrue(any(item.get("code") == "PROCESS_CENSUS_CANCELLED" for item in census["problems"]))

    def test_proc_file_symlink_and_fifo_are_not_opened_for_content(self):
        path = self.proc / str(self.browser) / "status"
        path.unlink()
        secret = self.root / "unrelated-secret"
        secret.write_text("DO_NOT_READ_OR_EMIT")
        path.symlink_to(secret)
        census = self.census()
        self.assertFalse(census["observedPartitionComplete"])
        self.assertTrue(any(item.get("status") == "REJECTED" for item in census["problems"]))
        path.unlink()
        os.mkfifo(path)
        census = self.census()
        self.assertTrue(any(item.get("code") == "REGULAR_HOST_FILE_REQUIRED" for item in census["problems"]))
        self.assertNotIn("DO_NOT_READ_OR_EMIT", json.dumps(census))

    def test_member_proc_directory_symlink_is_not_followed(self):
        member = self.proc / str(self.browser)
        outside = self.root / "unrelated-process-directory"
        member.rename(outside)
        member.symlink_to(outside, target_is_directory=True)
        census = self.census()
        self.assertNotIn(self.browser, [row["pid"] for row in census["rows"]])
        self.assertEqual(next(item for item in census["problems"] if item.get("pid") == self.browser)["status"], "REJECTED")
        self.assertFalse(census["observedPartitionComplete"])

    def test_soft_collection_budget_keeps_counter_evidence_and_discloses_gap(self):
        current = 0

        def clock():
            nonlocal current
            current += 20_000_000
            return current

        with patch.object(resources.time, "monotonic_ns", side_effect=clock):
            snapshot = self.reader().snapshot()
        self.assertEqual(snapshot["status"], "COLLECTED")
        census = snapshot["processCensus"]
        self.assertFalse(census["observedPartitionComplete"])
        self.assertTrue(any(item.get("code") == "PROCESS_CENSUS_SOFT_BUDGET" for item in census["problems"]))
        self.assertGreater(census["overhead"]["wallNs"], resources.CENSUS_SOFT_BUDGET_NS)

    def test_output_budget_omits_census_only_and_stops_further_process_reads(self):
        census = self.census()
        one_size = len(json.dumps(census, separators=(",", ":")).encode()) + len(',"processCensus":')
        sampler = self.sampler()
        original = resources.ProcessCensus._process

        def observed(reader, pid, parts):
            self.assertTrue(sampler._census_allowed())
            return original(reader, pid, parts)

        with patch.object(resources, "CENSUS_OUTPUT_LIMIT", resources.CENSUS_SUMMARY_RESERVE + one_size * 3 // 2), \
                patch.object(resources.ProcessCensus, "_process", observed), \
                patch.object(sampler.stop_event, "wait", side_effect=[False, False, True]):
            sampler.start()
            sampler.thread.join(timeout=2)
            self.assertFalse(sampler.thread.is_alive())
            metadata = sampler.finish()
        self.assertEqual(metadata["sampleCount"], 3)
        self.assertEqual(metadata["status"], "COLLECTED")
        detail = metadata["processCensusEvidence"]
        self.assertTrue(detail["outputLimitReached"])
        self.assertEqual(detail["admittedSamples"], 1)
        self.assertEqual(detail["omittedSamples"], 2)
        self.assertEqual(detail["disabledAtSequence"], 1)
        output = self.evidence / "container-resources"
        rows = [json.loads(line) for line in (output / "samples.jsonl").read_text().splitlines()]
        self.assertTrue(all(row["files"]["pids.current"]["value"] == 12 for row in rows))
        self.assertEqual(sum("processCensus" in row for row in rows), 1)
        retained = sum(len(json.dumps(row["processCensus"], separators=(",", ":")).encode())
                       + len(',"processCensus":') for row in rows if "processCensus" in row)
        self.assertEqual(retained, detail["admittedSampleBytes"])
        self.assertLessEqual(retained + len(json.dumps(detail, indent=2).encode()) * 3,
                             detail["additionalByteLimit"])
        self.assertEqual(detail["completedCombinedSnapshotWrites"], 3)
        summary = json.loads((output / "summary.json").read_text())
        self.assertNotIn("processCensus", summary["initialSnapshot"])
        self.assertEqual(summary["processCensusEvidence"], detail)

    def test_stuck_process_read_uses_original_two_second_freeze_and_no_late_publication(self):
        entered, release = threading.Event(), threading.Event()
        original = resources.ProcessCensus._process

        def blocked(reader, pid, parts):
            entered.set()
            release.wait(10)
            return original(reader, pid, parts)

        with patch.object(resources.ProcessCensus, "_process", blocked):
            sampler = self.sampler().start()
            try:
                self.assertTrue(entered.wait(1))
                started = time.monotonic()
                result = sampler.finish()
                self.assertLess(time.monotonic() - started, 3)
                self.assertEqual(resources.SHUTDOWN_TIMEOUT_SECONDS, 2)
                self.assertTrue(result["shutdownIncomplete"])
                self.assertFalse(result["observerJoined"])
                self.assertEqual(result["sampleCount"], 0)
                frozen = sampler.metadata()
                output = self.evidence / "container-resources"
                original_files = {p.name: p.read_bytes() for p in output.iterdir()}
            finally:
                release.set()
                sampler.thread.join(timeout=2)
            self.assertFalse(sampler.thread.is_alive())
            self.assertEqual(sampler.metadata(), frozen)
            self.assertEqual({p.name: p.read_bytes() for p in output.iterdir()}, original_files)

    def test_stalled_census_output_preserves_two_second_freeze_and_admitted_write_caveat(self):
        entered, release = threading.Event(), threading.Event()
        sampler = self.sampler()
        original = resources.os.write
        writes = []

        def blocked(fd, data):
            if fd == sampler.log_fd:
                writes.append(len(data))
                entered.set()
                release.wait(10)
            return original(fd, data)

        with patch.object(resources.os, "write", side_effect=blocked):
            sampler.start()
            try:
                self.assertTrue(entered.wait(1))
                started = time.monotonic()
                result = sampler.finish()
                self.assertLess(time.monotonic() - started, 3)
                self.assertEqual(resources.SHUTDOWN_TIMEOUT_SECONDS, 2)
                self.assertTrue(result["admittedFileOperationMayComplete"])
                self.assertFalse(result["observerJoined"])
                self.assertEqual(result["writtenSampleCount"], 0)
                self.assertEqual(result["processCensusEvidence"]["admittedSamples"], 1)
                self.assertEqual(result["processCensusEvidence"]["completedCombinedSnapshotWrites"], 0)
                frozen = sampler.metadata()
                summary = (self.evidence / "container-resources/summary.json").read_bytes()
            finally:
                release.set()
                sampler.thread.join(timeout=2)
            self.assertFalse(sampler.thread.is_alive())
            self.assertEqual(writes, [writes[0]])
            self.assertEqual(sampler.metadata(), frozen)
            self.assertEqual((self.evidence / "container-resources/summary.json").read_bytes(), summary)
            # This operation was admitted before freeze; completion is disclosed,
            # not mislabelled as a joined observer or an authoritative sample.
            raw = (self.evidence / "container-resources/samples.jsonl").read_text()
            self.assertEqual(json.loads(raw)["processCensus"]["observedThreads"], 12)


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
                "HostConfig": {"NetworkMode": "none", "ReadonlyRootfs": True,
                               "Memory": (11 if lane_name == "package-runtime" else 4) * 1024**3,
                               "PidsLimit": 1536 if lane_name == "package-runtime" else 512,
                               "ShmSize": (1024 if lane_name == "package-runtime" else 512) * 1024**2,
                               "NanoCpus": 3000000000 if lane_name == "package-runtime" else 2000000000},
                "Config": {"User": "1001:1001"}, "Mounts": [{"Destination": "/evidence"}],
            }
            lane = operator.operator_lane(lane_name)
            events = []
            commands = []
            synthetic_init_host = {"schema": "synthetic-init-host"}
            synthetic_init_contract = {"schema": "synthetic-init-and-node"}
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
                def __init__(self, evidence, full_id, inspection, *, init_contract=None):
                    self.evidence = evidence
                    if (full_id != container or inspection != observed
                            or init_contract != synthetic_init_contract):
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

            def actual_sampler(evidence, full_id, inspection, *, init_contract=None):
                self.assertEqual(init_contract, synthetic_init_contract)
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
                patch.object(operator, "admit_docker_init",
                             side_effect=resources.EvidenceProblem("SYNTHETIC_INIT_REJECTED")
                             if failure_stage == "init-admission" else None,
                             return_value=synthetic_init_host),
                patch.object(operator, "bind_container_init", return_value=synthetic_init_contract),
                patch.object(operator, "verify_docker_init",
                             side_effect=[{"unchanged": True, "bindings": 1},
                                          resources.EvidenceProblem("SYNTHETIC_INIT_CHANGED")]
                             if failure_stage == "init-bookend" else None,
                             return_value={"unchanged": True, "bindings": 1}),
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
                    expected = (("--pids-limit", "1536"), ("--memory", "11g"),
                                ("--cpus", "3"), ("--shm-size", "1024m")) if lane == "package-runtime" else (
                                ("--pids-limit", "512"), ("--memory", "4g"),
                                ("--cpus", "2"), ("--shm-size", "512m"))
                    for name, value in expected:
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



class InitHostAdmissionTests(unittest.TestCase):
    """Synthetic metadata and owned files; no real daemon or init executable is run."""

    def test_declared_binary_is_bounded_and_unknown_metadata_is_rejected(self):
        for raw in (b"other-init\n", b"../docker-init\n", b"/private/../docker-init\n",
                    b"/private//docker-init\n", b"/private/docker-init/\n",
                    b"\xff\n", b"docker-init\nextra\n", b"x" * 4103):
            with self.subTest(raw=raw[:32]), patch.object(resources.subprocess, "run",
                    return_value=subprocess.CompletedProcess([], 0, stdout=raw)):
                with self.assertRaises(resources.EvidenceProblem):
                    resources._init_declared_binary()
        with patch.object(resources.subprocess, "run",
                return_value=subprocess.CompletedProcess([], 0, stdout=b"docker-init\n")) as command:
            self.assertEqual(resources._init_declared_binary(), "docker-init")
        self.assertEqual(command.call_args.args[0],
                         ["docker", "info", "--format", '{{printf "%.1025s" .InitBinary}}'])
        self.assertIs(command.call_args.kwargs["stderr"], subprocess.DEVNULL)

    def test_unique_fhs_admission_retains_all_absence_and_exact_present_identity(self):
        first, second = resources.INIT_FHS_LOCATIONS[:2]
        pin = {"path": second, "sha256": "a" * 64, "bytes": 12,
               "identity": {"device": 3, "inode": 9}}
        def candidate(path):
            return ({"path": path, "status": "PRESENT", "file": pin}
                    if path == second else {"path": path, "status": "ABSENT"})
        with patch.object(resources, "_init_declared_binary", return_value="docker-init"), \
                patch.object(resources, "_init_candidate", side_effect=candidate) as calls:
            admitted = resources.admit_docker_init()
        self.assertEqual(admitted["selected"], pin)
        self.assertEqual(admitted["selectionBasis"], "UNIQUE_FHS_PREADMISSION")
        self.assertEqual([row["path"] for row in admitted["bindings"]], list(resources.INIT_FHS_LOCATIONS))
        self.assertEqual([item.args[0] for item in calls.call_args_list],
                         list(resources.INIT_FHS_LOCATIONS) * 2)
        with patch.object(resources, "_init_candidate",
                return_value={"status": "PRESENT", "file": pin}):
            with self.assertRaisesRegex(resources.EvidenceProblem, "AMBIGUOUS"):
                resources._init_discover("docker-init")

    def test_no_fhs_binary_does_not_fall_back_to_runner_path(self):
        with patch.object(resources, "_init_candidate",
                side_effect=lambda path: {"path": path, "status": "ABSENT"}) as calls:
            with self.assertRaisesRegex(resources.EvidenceProblem, "NO_FALLBACK"):
                resources._init_discover("docker-init")
        self.assertEqual([item.args[0] for item in calls.call_args_list],
                         list(resources.INIT_FHS_LOCATIONS))
        self.assertNotIn("/usr/bin/docker-init", [item.args[0] for item in calls.call_args_list])

    def test_configured_absolute_location_is_exact_and_access_failure_stops_lookup(self):
        exact = "/opt/daemon/runtime/docker-init"
        pin = {"path": exact, "identity": {"inode": 8}}
        with patch.object(resources, "_init_candidate",
                return_value={"path": exact, "status": "PRESENT", "file": pin}) as calls:
            admitted = resources._init_discover(exact)
            self.assertEqual(admitted["selected"], pin)
            self.assertEqual(admitted["selectionBasis"], "EXPLICIT_CANONICAL_DAEMON_PATH")
        calls.assert_called_once_with(exact)
        with patch.object(resources, "_init_candidate",
                side_effect=resources.EvidenceProblem("INIT_HOST_METADATA_UNAVAILABLE")) as calls:
            with self.assertRaisesRegex(resources.EvidenceProblem, "METADATA_UNAVAILABLE"):
                resources._init_discover("docker-init")
        calls.assert_called_once_with(resources.INIT_FHS_LOCATIONS[0])

    def test_root_ownership_modes_type_links_and_size_are_required(self):
        values = {"st_mode": stat.S_IFREG | 0o755, "st_uid": 0, "st_nlink": 1, "st_size": 1024}
        resources._init_root_binary(SimpleNamespace(**values))
        for change in ({"st_uid": 1001}, {"st_mode": stat.S_IFREG | 0o775},
                       {"st_mode": stat.S_IFREG | 0o777}, {"st_mode": stat.S_IFREG | 0o4755},
                       {"st_mode": stat.S_IFREG | 0o644}, {"st_mode": stat.S_IFIFO | 0o755},
                       {"st_nlink": 2}, {"st_size": 0},
                       {"st_size": resources.INIT_BINARY_LIMIT + 1}):
            with self.subTest(change=change), self.assertRaises(resources.EvidenceProblem):
                resources._init_root_binary(SimpleNamespace(**(values | change)))
        for mode, uid in ((stat.S_IFDIR | 0o777, 0), (stat.S_IFDIR | 0o755, 1001),
                          (stat.S_IFREG | 0o755, 0)):
            with self.subTest(mode=mode, uid=uid), self.assertRaises(resources.EvidenceProblem):
                resources._init_root_directory(SimpleNamespace(st_mode=mode, st_uid=uid))

    def test_owned_binary_hash_bookends_and_symlink_rejection_use_real_file_operations(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "docker-init"
            content = b"synthetic non-executable init fixture"
            path.write_bytes(content)
            # Ownership/ancestor policy is independently tested above. This
            # fixture isolates real no-follow open, hashing and identity bookends.
            with patch.object(resources, "_init_root_directory"), \
                    patch.object(resources, "_init_root_binary"):
                row = resources._init_candidate(str(path))
                self.assertEqual(row["file"]["sha256"], resources.hashlib.sha256(content).hexdigest())
                self.assertEqual(row["file"]["bytes"], len(content))
                self.assertEqual(row["file"]["identity"]["inode"], path.stat().st_ino)
                original = resources.os.read
                changed = False
                def modify(fd, limit):
                    nonlocal changed
                    data = original(fd, limit)
                    if data and not changed:
                        changed = True
                        path.write_bytes(b"changed")
                    return data
                with patch.object(resources.os, "read", side_effect=modify):
                    with self.assertRaises(resources.EvidenceProblem):
                        resources._init_candidate(str(path))
                path.unlink()
                path.symlink_to(Path(directory) / "absent")
                with self.assertRaisesRegex(resources.EvidenceProblem, "METADATA_UNAVAILABLE"):
                    resources._init_candidate(str(path))

    def test_changed_selection_or_file_identity_never_passes_host_bookend(self):
        admission = {"schema": "measured-docker-init-host-v1", "configured": "docker-init",
                     "selected": {"identity": {"inode": 7}}, "bindings": []}
        with patch.object(resources, "_init_declared_binary", return_value="/usr/bin/docker-init"):
            with self.assertRaisesRegex(resources.EvidenceProblem, "BINDING_CHANGED"):
                resources.verify_docker_init(admission)
        changed = json.loads(json.dumps(admission))
        changed["selected"]["identity"]["inode"] = 8
        with patch.object(resources, "_init_declared_binary", return_value="docker-init"), \
                patch.object(resources, "_init_discover", return_value=changed):
            with self.assertRaisesRegex(resources.EvidenceProblem, "BINDING_CHANGED"):
                resources.verify_docker_init(admission)


class InitCensusContractTests(unittest.TestCase):
    """Owned fake proc/cgroup files exercise the actual new binding and census."""

    put_process = ProcessCensusTests.put_process
    set_members = ProcessCensusTests.set_members
    row = ProcessCensusTests.row

    def setUp(self):
        ProcessCensusTests.setUp(self)
        self.observed["HostConfig"].update({"Init": True, "PidMode": ""})
        self.node = self.pid + 3
        self.put_process(self.pid, executable="/sbin/docker-init", threads=1)
        self.put_process(self.node, parent=self.pid, start=105, threads=3)
        self.put_process(self.browser, parent=self.node)
        self.put_process(self.server, parent=self.node)
        self.set_members([self.pid, self.node, self.browser, self.server], 13)
        self.children = self.proc / str(self.pid) / "task" / str(self.pid) / "children"
        self.children.parent.mkdir(parents=True)
        self.children.write_text(f"{self.node}\n")
        binary = self.image / "sbin/docker-init"
        self.admission = {"schema": "measured-docker-init-host-v1",
                          "configured": "docker-init", "bindings": [],
                          "selected": {"path": str(binary),
                                       "identity": resources._init_identity(binary.stat())}}
        self.contract = self.bind()

    def bind(self):
        with patch.object(resources, "verify_docker_init", return_value={"unchanged": True}):
            return resources.bind_container_init(self.container, self.observed, self.admission,
                                                 proc_root=self.proc, cgroup_root=self.groups)

    def reader(self):
        return resources.CgroupReader(self.container, self.observed, self.proc, self.groups,
                                      init_contract=self.contract)

    def test_exact_init_and_node_have_distinct_roles_and_complete_original_arithmetic(self):
        census = self.reader().snapshot()["processCensus"]
        self.assertEqual(census["status"], "COLLECTED")
        self.assertTrue(census["observedPartitionComplete"])
        self.assertTrue(census["initExecutableQualified"])
        self.assertTrue(census["nodeExecutableQualified"])
        self.assertEqual(census["boundNodePid"], self.node)
        self.assertEqual(census["boundInitStartTicks"], 100)
        self.assertEqual(census["boundNodeStartTicks"], 105)
        self.assertEqual(census["groups"]["container-init"]["threads"], 1)
        self.assertEqual(census["groups"]["node-server-and-harness"]["threads"], 5)
        self.assertEqual(census["observedThreads"], 13)

    def test_flag_namespace_image_and_exact_running_init_file_are_required(self):
        for change in ({"Init": False}, {"Init": None}, {"PidMode": "host"},
                       {"ReadonlyRootfs": False}):
            with self.subTest(change=change), patch.dict(self.observed["HostConfig"], change):
                with self.assertRaises(resources.EvidenceProblem):
                    self.bind()
        wrong = json.loads(json.dumps(self.admission))
        wrong["selected"]["identity"]["inode"] += 1
        with patch.object(self, "admission", wrong):
            with self.assertRaisesRegex(resources.EvidenceProblem, "NOT_ADMITTED_FILE"):
                self.bind()

    def test_no_node_or_two_direct_node_children_are_not_an_anchor(self):
        self.children.write_text("")
        with self.assertRaisesRegex(resources.EvidenceProblem, "UNIQUE_DIRECT_NODE"):
            self.bind()
        self.put_process(self.server, parent=self.pid)
        self.children.write_text(f"{self.node} {self.server}\n")
        with self.assertRaisesRegex(resources.EvidenceProblem, "UNIQUE_DIRECT_NODE"):
            self.bind()

    def test_wrong_child_parent_or_foreign_cgroup_is_rejected(self):
        self.put_process(self.node, parent=self.browser)
        with self.assertRaisesRegex(resources.EvidenceProblem, "PARENT_IDENTITY"):
            self.bind()
        self.put_process(self.node, parent=self.pid)
        (self.proc / str(self.node) / "cgroup").write_text("0::/docker/" + "f" * 64 + "\n")
        with self.assertRaises(resources.EvidenceProblem):
            self.bind()

    def test_start_or_executable_change_invalidates_both_anchors_without_rebinding(self):
        reader = self.reader()
        self.assertTrue(reader.snapshot()["processCensus"]["observedPartitionComplete"])
        self.put_process(self.node, start=999)
        census = reader.snapshot()["processCensus"]
        self.assertFalse(census["observedPartitionComplete"])
        self.assertFalse(census["initExecutableQualified"])
        self.assertFalse(census["nodeExecutableQualified"])
        self.assertTrue(all(row["category"] == "unclassified" for row in census["rows"]))
        self.assertEqual(census["boundNodeStartTicks"], 105)
        self.put_process(self.node, start=105)
        self.put_process(self.pid, executable="/private/same-name-init")
        census = self.reader().snapshot()["processCensus"]
        self.assertFalse(census["observedPartitionComplete"])
        self.assertNotIn("/private/same-name-init", json.dumps(census))

    def test_adopted_known_browser_is_counted_but_unknown_and_missing_parents_stay_partial(self):
        self.put_process(self.browser, parent=self.pid)
        census = self.reader().snapshot()["processCensus"]
        self.assertTrue(census["observedPartitionComplete"])
        self.assertEqual(self.row(census, self.browser)["category"], "playwright-chromium")
        self.put_process(self.browser, executable="/private/unknown", parent=self.pid)
        census = self.reader().snapshot()["processCensus"]
        self.assertFalse(census["observedPartitionComplete"])
        self.assertEqual(self.row(census, self.browser)["category"], "unclassified")
        self.put_process(self.browser, executable="/opt/playwright/chromium-123/chrome-linux/chrome",
                         parent=99999)
        census = self.reader().snapshot()["processCensus"]
        self.assertFalse(census["observedPartitionComplete"])
        self.assertEqual(self.row(census, self.browser)["ancestry"], "UNRESOLVED_PARENT_IDENTITY")

    def test_pinned_cgroup_replacement_and_missing_node_never_become_complete(self):
        reader = self.reader()
        old = self.root / "old-exact-group"
        self.group.rename(old)
        shutil.copytree(old, self.group)
        result = reader.snapshot()
        self.assertEqual(result["code"], "CGROUP_DIRECTORY_IDENTITY_CHANGED")
        shutil.rmtree(self.group)
        old.rename(self.group)
        shutil.rmtree(self.proc / str(self.node))
        self.set_members([self.pid, self.browser, self.server], 10)
        census = self.reader().snapshot()["processCensus"]
        self.assertFalse(census["observedPartitionComplete"])
        self.assertFalse(census["nodeExecutableQualified"])

    def test_task_mismatch_is_still_partial_with_valid_reaper_and_node(self):
        (self.group / "pids.current").write_text("14\n")
        snapshot = self.reader().snapshot()
        census = snapshot["processCensus"]
        self.assertEqual(snapshot["files"]["pids.current"]["value"], 14)
        self.assertEqual(census["observedThreads"], 13)
        self.assertFalse(census["taskCountsReconciled"])
        self.assertFalse(census["observedPartitionComplete"])


    def test_empty_owned_group_cannot_qualify_missing_init_and_node_anchors(self):
        shutil.rmtree(self.proc / str(self.pid))
        shutil.rmtree(self.proc / str(self.node))
        self.set_members([], 0)
        snapshot = self.reader().snapshot()
        census = snapshot["processCensus"]
        self.assertEqual(snapshot["status"], "COLLECTED")
        self.assertEqual(snapshot["files"]["pids.current"]["value"], 0)
        self.assertEqual(census["rows"], [])
        self.assertEqual(census["membersBefore"], [])
        self.assertEqual(census["membersAfter"], [])
        self.assertEqual(census["tasksBefore"], 0)
        self.assertEqual(census["tasksAfter"], 0)
        self.assertEqual(census["observedThreads"], 0)
        for key in ("initExecutableQualified", "nodeExecutableQualified",
                    "processObservationsComplete", "taskCountsReconciled",
                    "observedPartitionComplete", "rssObservationsComplete"):
            self.assertFalse(census[key], key)
        self.assertEqual(census["initBindingProblem"]["code"],
                         "INIT_AND_NODE_ANCHORS_UNAVAILABLE")
        self.assertEqual(census["status"], "INCOMPLETE")


class InitRunnerAdmissionTests(unittest.TestCase):
    run_fixture = RunnerDiagnosticIsolationTests.run_fixture

    def test_host_rejection_prevents_both_discovery_and_original_browser_launch(self):
        code, receipt, events, commands = self.run_fixture("package-runtime", 0, "init-admission")
        self.assertEqual((code, receipt["status"]), (1, "FAIL"))
        self.assertFalse(any(command[:2] == ["docker", "run"] for command in commands))
        self.assertNotIn("start", events)
        self.assertNotIn("browserExit", receipt)

    def test_host_bookend_failure_cannot_qualify_original_browser_success(self):
        code, receipt, _, commands = self.run_fixture("package-runtime", 0, "init-bookend")
        self.assertEqual((code, receipt["status"], receipt["browserExit"]), (1, "FAIL", 0))
        self.assertEqual(receipt["initHostBookend"], {"unchanged": False})
        self.assertTrue(all("--init" in command for command in commands
                            if command[:2] == ["docker", "run"]))


if __name__ == "__main__":
    unittest.main()
