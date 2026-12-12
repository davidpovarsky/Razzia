"""Synthetic admission controls; these never authenticate, build or run a browser."""

import copy
import json
import os
import signal
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
import zipfile

import ci_native_auth as runner

import quality_native_auth_ci as gate


class NativeAuthAdmission(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tql-native-auth-verifier-")
        self.root = Path(self.temp.name)
        self.repo = self.root / "source"
        self.evidence = self.root / "evidence"
        self.dist = self.root / "dist"
        for path in (self.repo, self.evidence, self.dist):
            path.mkdir()
        self.candidate = "a" * 40
        self.omitted_import = self.repo / "packages/web/src/lib/omitted-fixture-import.ts"
        self.omitted_import.parent.mkdir(parents=True)
        self.omitted_import.write_text("export const fixtureOnly = true\n")
        hashes = {}
        for name in gate.SOURCE_PATHS:
            path = self.repo / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(
                'export * from "./omitted-fixture-import"\n'
                if name == "packages/web/src/lib/request-auth.ts"
                else "synthetic verifier source only\n" + name)
            hashes[name] = gate.sha256(path)
        self.git("init", "-q")
        self.git("add", "--all")
        self.git("commit", "-qm", "Synthetic verifier fixture; no application execution")
        self.candidate = self.git("rev-parse", "HEAD").decode().strip()
        (self.dist / "index.html").write_text("synthetic verifier index")
        (self.dist / "app.js").write_text("synthetic verifier bytes")
        self.write("run.json", {
            "schema": gate.SCHEMA, "candidate": self.candidate, "state": "COMPLETED",
            "sourceUnchanged": True, "headUnchanged": True,
            "original153Changed": False, "sourceHashes": hashes,
            "verifierControlsExit": 0, "unitExit": 0,
        })
        self.write("build.json", {
            "schema": gate.SCHEMA, "candidate": self.candidate,
            "status": "PASS", "exit": 0, "siteEnabled": False,
            "sourceHashes": hashes, "node": "v26.0.0",
            "command": [
                "node", "--experimental-strip-types",
                "packages/web/node_modules/vite/bin/vite.js", "build",
                "--config", "extensions/site.vite.config.ts", "--configLoader", "runner",
                "--outDir", str(self.dist),
            ],
            "files": [gate.file_record(p, self.dist) for p in sorted(self.dist.iterdir())],
        })
        self.write("unit-results.json", {
            "success": True, "numTotalTests": 26, "numPassedTests": 26,
            "numFailedTests": 0, "numPendingTests": 0, "numTodoTests": 0,
            "testResults": [{
                "name": str(self.repo / path), "status": "passed",
                "assertionResults": [
                    {"fullName": title, "status": "passed", "failureMessages": []}
                    for title in titles
                ],
            } for path, titles in gate.UNIT_CASES.items()],
        })
        self.traces = {}
        for mode, contract in gate.MODES.items():
            directory = self.evidence / mode
            directory.mkdir()
            self.write(mode + "/config.json", {
                "testDir": "qa", "testMatch": contract["file"], "timeout": 90_000,
                "expectTimeout": 20_000, "workers": 1, "retries": 0,
                "fullyParallel": False, "baseURL": "http://localhost:3000",
                "trace": "on", "browserName": "chromium",
                "viewport": {"width": 1440, "height": 900}, "projects": ["chromium"],
                "globalSetup": "./utils/seed-legacy-manager.ts" if mode == "fixture" else None,
            })
            cleanup = {role: {"started": True, "exit": 0, "forced": False,
                              "groupAbsent": True} for role in ("browser", "web", "api")}
            self.write(mode + "/receipt.json", {
                "schema": gate.SCHEMA, "candidate": self.candidate, "mode": mode,
                "browserExit": 0, "state": "COMPLETED",
                "authMode": {"accountsEnabled": contract["accountsEnabled"],
                             "socialProviders": []},
                "sourceUnchanged": True, "portsClosed": {"3000": True, "3001": True},
                "configArchived": True, "cleanup": cleanup,
            })
            specs = []
            for number, title in enumerate(contract["titles"]):
                target = directory / "artifacts" / str(number)
                target.mkdir(parents=True)
                trace = target / "trace.zip"
                with zipfile.ZipFile(trace, "w") as archive:
                    archive.writestr("test.trace", f"synthetic verifier event only: {mode}/{number}\n")
                self.traces[(mode, number)] = trace
                if number == 0:
                    observation = {
                        "gate": {
                            "guestRequests": 0, "routeFailed": False,
                            "cleanupComplete": True,
                        },
                        "scheduling": {"reloadCalls": 0,
                                       "firstDocumentGuestObserved": False},
                    }
                    if mode == "account":
                        observation = {
                            "observation": {
                                "realLoginSucceeded": True, "roleBeforeGuestDelivery": "manager",
                                "lateBodyProcessingObserved": True,
                                "originalGuestOverwriteObserved": False,
                                "roleAfterGuestDelivery": "manager",
                                "pathAfterReload": "/manager/config",
                            },
                            "gate": {
                                "guestRequests": 1, "fulfilled": True,
                                "responseStatus": 200, "responseRole": "player",
                                "routeFailed": False, "cleanupComplete": True,
                                "heldForMs": 1, "bodyBytes": 5, "bodySha256": "b" * 64,
                            },
                        }
                    self.write(str((target / "sanitized-observations.json").relative_to(self.evidence)),
                               observation)
                specs.append({
                    "file": contract["file"], "title": title, "ok": True,
                    "tests": [{
                        "expectedStatus": "passed", "status": "expected",
                        "projectName": "chromium", "timeout": 90_000, "annotations": [],
                        "results": [{
                            "status": "passed", "retry": 0, "errors": [],
                            "attachments": [{"name": "trace", "contentType": "application/zip",
                                             "path": str(trace)}],
                        }],
                    }],
                })
            self.write(mode + "/results.json", {
                "errors": [], "stats": {"expected": 2, "unexpected": 0, "flaky": 0, "skipped": 0},
                "config": {"workers": 1, "fullyParallel": False, "shard": None,
                           "webServer": None, "projects": [{
                               "name": "chromium", "retries": 0, "repeatEach": 1, "timeout": 90_000,
                           }]},
                "suites": [{"specs": specs}],
            })


    def git(self, *arguments):
        return subprocess.run(
            ["git", "-c", "gc.auto=0", "-c", "maintenance.auto=false",
             "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
             "-c", "user.name=Synthetic verifier", "-c", "user.email=fixture@example.invalid",
             *arguments],
            cwd=self.repo,
            env={**os.environ, "GIT_NO_LAZY_FETCH": "1",
                 "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"},
            capture_output=True, check=True, timeout=5,
        ).stdout

    def tearDown(self):
        self.temp.cleanup()

    def write(self, name, value):
        path = self.evidence / name
        path.write_text(json.dumps(value), encoding="utf8")

    def change(self, name, change):
        value = json.loads((self.evidence / name).read_text())
        change(value)
        self.write(name, value)

    def qualify(self):
        return gate.verify_all(self.evidence, self.repo, self.candidate, self.dist)

    def refuses(self):
        with self.assertRaises((ValueError, OSError, zipfile.BadZipFile,
                                subprocess.CalledProcessError)):
            self.qualify()

    def result(self, value):
        return value["suites"][0]["specs"][0]["tests"][0]["results"][0]

    def owned_vite_stop(self, mode="account", code=143):
        def change(value):
            value["cleanup"]["web"].update({
                "pid": 424242, "exit": code, "leaderRunningBeforeStop": True,
                "groupActiveBeforeStop": True, "requestedSignal": "SIGTERM",
                "signalSent": True,
            })
            value["commands"] = {"web": [
                "node", "node_modules/vite/bin/vite.js", "preview",
                "--port", "3000", "--strictPort", "--host", "127.0.0.1",
                "--configLoader", "runner", "--outDir", str(self.dist),
            ]}
            value["launches"] = {"web": {
                "pid": 424242, "processGroup": 424242,
                "cwd": str(self.repo / "packages/web"), "startNewSession": True,
            }}
        self.change(mode + "/receipt.json", change)

    def test_complete_synthetic_receipt_qualifies_only_the_declared_scope(self):
        result = self.qualify()
        self.assertEqual((result["browserCases"], result["unitCases"]), (4, 26))
        self.assertFalse(result["productionAcceptance"])
        self.assertFalse(result["brandedAccountAcceptance"])
        self.assertFalse(result["original153Changed"])

    def test_original_vite_owned_sigterm_exit_143_qualifies(self):
        self.owned_vite_stop("fixture")
        self.owned_vite_stop("account")
        self.assertEqual(self.qualify()["browserCases"], 4)

    def test_original_vite_direct_sigterm_exit_retains_owned_request_proof(self):
        self.owned_vite_stop(code=-15)
        self.assertEqual(self.qualify()["browserCases"], 4)

    def test_exit_143_without_a_recorded_signal_is_rejected(self):
        self.owned_vite_stop()
        self.change("account/receipt.json", lambda value:
                    value["cleanup"]["web"].update(requestedSignal=None))
        self.refuses()

    def test_exit_143_after_another_signal_is_rejected(self):
        self.owned_vite_stop()
        self.change("account/receipt.json", lambda value:
                    value["cleanup"]["web"].update(requestedSignal="SIGINT"))
        self.refuses()

    def test_exit_143_after_failed_signal_send_is_rejected(self):
        self.owned_vite_stop()
        self.change("account/receipt.json", lambda value:
                    value["cleanup"]["web"].update(signalSent=False))
        self.refuses()

    def test_exit_143_from_an_already_exited_leader_is_rejected(self):
        self.owned_vite_stop()
        self.change("account/receipt.json", lambda value:
                    value["cleanup"]["web"].update(leaderRunningBeforeStop=False))
        self.refuses()

    def test_exit_143_without_a_live_original_group_is_rejected(self):
        self.owned_vite_stop()
        self.change("account/receipt.json", lambda value:
                    value["cleanup"]["web"].update(groupActiveBeforeStop=False))
        self.refuses()

    def test_exit_143_from_an_unrelated_command_is_rejected(self):
        self.owned_vite_stop()
        self.change("account/receipt.json", lambda value:
                    value["commands"].update(web=["sh", "-c", "exit 143"]))
        self.refuses()

    def test_exit_143_from_another_group_or_working_directory_is_rejected(self):
        self.owned_vite_stop()
        original = json.loads((self.evidence / "account/receipt.json").read_text())
        for changed in ({"processGroup": 424243}, {"pid": 424243},
                        {"cwd": str(self.repo)}, {"startNewSession": False}):
            with self.subTest(changed=changed):
                value = copy.deepcopy(original)
                value["launches"]["web"].update(changed)
                self.write("account/receipt.json", value)
                self.refuses()
        self.write("account/receipt.json", original)

    def test_exit_143_without_original_launch_metadata_is_rejected(self):
        self.owned_vite_stop()
        self.change("account/receipt.json", lambda value: value.pop("launches"))
        self.refuses()

    def test_exit_143_does_not_authorize_api_or_browser_failure(self):
        for role in ("api", "browser"):
            with self.subTest(role=role):
                self.owned_vite_stop()
                original = json.loads((self.evidence / "account/receipt.json").read_text())
                value = copy.deepcopy(original)
                value["cleanup"][role]["exit"] = 143
                self.write("account/receipt.json", value)
                self.refuses()
                self.write("account/receipt.json", original)

    def test_exit_143_still_requires_unforced_complete_port_and_group_cleanup(self):
        self.owned_vite_stop()
        original = json.loads((self.evidence / "account/receipt.json").read_text())
        for fault in ("forced", "group", "3000", "3001"):
            with self.subTest(fault=fault):
                value = copy.deepcopy(original)
                if fault in ("3000", "3001"):
                    value["portsClosed"][fault] = False
                else:
                    value["cleanup"]["web"]["forced" if fault == "forced" else "groupAbsent"] = (
                        fault == "forced")
                self.write("account/receipt.json", value)
                self.refuses()
        self.write("account/receipt.json", original)

    def test_missing_mode_is_not_zero_or_pass(self):
        (self.evidence / "account/receipt.json").unlink()
        self.refuses()

    def test_failed_first_attempt_cannot_hide_behind_green_counts(self):
        self.change("account/results.json", lambda v: self.result(v).update(status="failed"))
        self.refuses()

    def test_retry_cannot_replace_original_attempt(self):
        def add(value):
            case = value["suites"][0]["specs"][0]["tests"][0]
            case["results"].append(copy.deepcopy(case["results"][0]))
        self.change("fixture/results.json", add)
        self.refuses()

    def test_skip_or_flaky_is_not_acceptance(self):
        for status in ("skipped", "flaky"):
            with self.subTest(status=status):
                original = json.loads((self.evidence / "fixture/results.json").read_text())
                changed = copy.deepcopy(original)
                changed["stats"][status] = 1
                self.write("fixture/results.json", changed)
                self.refuses()
                self.write("fixture/results.json", original)

    def test_duplicate_identity_cannot_replace_logout(self):
        def change(value):
            specs = value["suites"][0]["specs"]
            specs[1]["title"] = specs[0]["title"]
        self.change("fixture/results.json", change)
        self.refuses()

    def test_unknown_browser_or_file_cannot_qualify(self):
        self.change("account/results.json", lambda v:
                    v["suites"][0]["specs"][0].update(file="other.spec.ts"))
        self.refuses()

    def test_case_timeout_is_preserved(self):
        self.change("account/results.json", lambda v:
                    v["suites"][0]["specs"][0]["tests"][0].update(timeout=180_000))
        self.refuses()

    def test_expect_timeout_is_preserved(self):
        self.change("account/config.json", lambda v: v.update(expectTimeout=30_000))
        self.refuses()

    def test_second_server_or_worker_is_rejected(self):
        self.change("fixture/results.json", lambda v: v["config"].update(workers=2))
        self.refuses()

    def test_wrong_build_revision_is_rejected(self):
        self.change("build.json", lambda v: v.update(candidate="c" * 40))
        self.refuses()

    def test_branded_build_does_not_substitute_for_native(self):
        self.change("build.json", lambda v: v.update(siteEnabled=True))
        self.refuses()

    def test_changed_build_byte_is_detected(self):
        (self.dist / "app.js").write_text("different bytes")
        self.refuses()

    def test_extra_build_file_is_detected(self):
        (self.dist / "unrecorded.js").write_text("unrecorded")
        self.refuses()

    def test_changed_original_source_is_detected(self):
        (self.repo / "packages/web/src/lib/session.ts").write_text("wrong token owner")
        self.refuses()

    def test_missing_source_binding_is_detected(self):
        self.change("run.json", lambda v: v["sourceHashes"].pop("packages/web/src/lib/api.ts"))
        self.refuses()

    def test_missing_trace_is_not_evidence(self):
        self.traces[("account", 0)].unlink()
        self.refuses()

    def test_symlink_trace_is_rejected(self):
        trace = self.traces[("account", 0)]
        other = self.root / "outside.zip"
        trace.rename(other)
        trace.symlink_to(other)
        self.refuses()

    def test_trace_path_traversal_is_rejected(self):
        self.change("account/results.json", lambda v:
                    self.result(v)["attachments"][0].update(
                        path=str(self.evidence / "account/../fixture/artifacts/0/trace.zip")))
        self.refuses()

    def test_missing_late_body_processing_fails(self):
        path = "account/artifacts/0/sanitized-observations.json"
        self.change(path, lambda v: v["observation"].update(lateBodyProcessingObserved=False))
        self.refuses()

    def test_stale_guest_overwrite_is_detected(self):
        path = "account/artifacts/0/sanitized-observations.json"
        self.change(path, lambda v: v["observation"].update(
            originalGuestOverwriteObserved=True, roleAfterGuestDelivery="player"))
        self.refuses()

    def test_wrong_or_unsettled_guest_response_is_rejected(self):
        path = "account/artifacts/0/sanitized-observations.json"
        self.change(path, lambda v: v["gate"].update(responseRole="manager", cleanupComplete=False))
        self.refuses()

    def test_fixture_anonymous_start_is_detected(self):
        path = "fixture/artifacts/0/sanitized-observations.json"
        self.change(path, lambda v: v["gate"].update(guestRequests=1))
        self.refuses()

    def test_401_regression_cannot_be_replaced_by_other_green_unit(self):
        def rename(value):
            unit = next(x for x in value["testResults"] if x["name"].endswith("/api.test.ts"))
            unit["assertionResults"][0]["fullName"] = "unrelated green test"
        self.change("unit-results.json", rename)
        self.refuses()

    def test_failed_unit_is_rejected_even_with_26_pass_count(self):
        self.change("unit-results.json", lambda v:
                    v["testResults"][0]["assertionResults"][0].update(status="failed"))
        self.refuses()

    def test_missing_returning_session_case_is_rejected_with_green_totals(self):
        def remove(value):
            unit = next(x for x in value["testResults"] if x["name"].endswith("/session.test.ts"))
            unit["assertionResults"].pop()
        self.change("unit-results.json", remove)
        self.refuses()

    def test_duplicate_returning_session_case_cannot_replace_logout(self):
        def duplicate(value):
            unit = next(x for x in value["testResults"] if x["name"].endswith("/session.test.ts"))
            unit["assertionResults"][-1]["fullName"] = unit["assertionResults"][-2]["fullName"]
        self.change("unit-results.json", duplicate)
        self.refuses()

    def test_unknown_green_case_cannot_replace_returning_session(self):
        def replace(value):
            unit = next(x for x in value["testResults"] if x["name"].endswith("/session.test.ts"))
            unit["assertionResults"][-1]["fullName"] = "unrelated green renewal case"
        self.change("unit-results.json", replace)
        self.refuses()

    def test_wrong_account_mode_is_rejected(self):
        self.change("account/receipt.json", lambda v:
                    v["authMode"].update(accountsEnabled=False))
        self.refuses()

    def test_forced_cleanup_cannot_qualify(self):
        self.change("account/receipt.json", lambda v:
                    v["cleanup"]["api"].update(forced=True, exit=-9))
        self.refuses()

    def test_lingering_process_cannot_qualify(self):
        self.change("fixture/receipt.json", lambda v:
                    v["cleanup"]["web"].update(groupAbsent=False))
        self.refuses()

    def test_open_port_cannot_qualify(self):
        self.change("fixture/receipt.json", lambda v:
                    v["portsClosed"].update({"3000": False}))
        self.refuses()

    def test_failed_command_cannot_qualify_from_a_stale_report(self):
        self.change("run.json", lambda v: v.update(unitExit=1))
        self.refuses()


    def test_empty_trace_member_cannot_qualify(self):
        trace = self.traces[("account", 0)]
        with zipfile.ZipFile(trace, "w") as archive:
            archive.writestr("test.trace", b"")
        self.refuses()

    def test_corrupted_trace_payload_crc_is_detected(self):
        trace = self.traces[("account", 0)]
        with zipfile.ZipFile(trace) as archive:
            member = archive.getinfo("test.trace")
            offset = member.header_offset + 30 + len(member.filename.encode()) + len(member.extra)
        original = bytearray(trace.read_bytes())
        original[offset] ^= 1
        trace.write_bytes(original)
        # Central directory remains parseable; payload integrity must still fail.
        with zipfile.ZipFile(trace) as archive:
            self.assertEqual(archive.namelist(), ["test.trace"])
        self.refuses()

    def test_same_trace_path_cannot_qualify_twice(self):
        def duplicate(value):
            specs = value["suites"][0]["specs"]
            specs[1]["tests"][0]["results"][0]["attachments"][0]["path"] = str(
                self.traces[("account", 0)])
        self.change("account/results.json", duplicate)
        self.refuses()

    def test_same_trace_bytes_at_a_new_path_are_rejected(self):
        self.traces[("account", 1)].write_bytes(self.traces[("account", 0)].read_bytes())
        self.refuses()

    def test_unsettled_fixture_gate_cannot_qualify(self):
        self.change("fixture/artifacts/0/sanitized-observations.json",
                    lambda v: v["gate"].update(cleanupComplete=False))
        self.refuses()

    def test_fixture_route_failure_cannot_qualify(self):
        self.change("fixture/artifacts/0/sanitized-observations.json",
                    lambda v: v["gate"].update(routeFailed=True))
        self.refuses()

    def test_inconsistent_browser_cleanup_exit_is_rejected(self):
        self.change("account/receipt.json",
                    lambda v: v["cleanup"]["browser"].update(exit=1))
        self.refuses()


    def test_actual_git_head_is_checked_despite_claimed_unchanged_flag(self):
        self.git("commit", "--allow-empty", "-qm", "Different synthetic candidate")
        self.refuses()

    def test_updated_claimed_hash_cannot_hide_uncommitted_source_bytes(self):
        path = self.repo / "packages/web/src/lib/session.ts"
        path.write_text("uncommitted wrong token owner")
        digest = gate.sha256(path)
        for name in ("run.json", "build.json"):
            self.change(name, lambda v: v["sourceHashes"].update({
                "packages/web/src/lib/session.ts": digest,
            }))
        self.refuses()

    def test_required_untracked_source_cannot_qualify(self):
        self.git("rm", "--cached", "--", "packages/web/src/lib/api.ts")
        with self.assertRaises((ValueError, OSError, subprocess.CalledProcessError)):
            self.qualify()


    def test_changed_tracked_import_outside_explicit_vector_is_rejected(self):
        before = json.loads((self.evidence / "run.json").read_text())["sourceHashes"]
        self.omitted_import.write_text("export const fixtureOnly = false\n")
        self.assertEqual(self.git("rev-parse", "HEAD").decode().strip(), self.candidate)
        self.assertEqual({name: gate.sha256(self.repo / name) for name in before}, before)
        self.refuses()

    def test_present_optional_observer_requires_an_explicit_source_binding(self):
        observer = self.repo / gate.OPTIONAL_SOURCE_PATHS[0]
        observer.parent.mkdir(parents=True, exist_ok=True)
        observer.write_text("export const syntheticObserver = true\n")
        self.refuses()

    def test_optimized_python_cannot_disable_rejection(self):
        self.change("build.json", lambda v: v.update(siteEnabled=True))
        command = [
            sys.executable, "-O", str(Path(gate.__file__)), "--evidence", str(self.evidence),
            "--repository", str(self.repo), "--candidate", self.candidate,
            "--dist", str(self.dist),
        ]
        result = subprocess.run(command, capture_output=True, timeout=5, check=False)
        self.assertNotEqual(result.returncode, 0)



class OwnedSignalRecording(unittest.TestCase):
    def process(self, initial=None):
        process = Mock(pid=424242, returncode=initial)
        process.poll.return_value = initial
        def finish(timeout):
            self.assertEqual(timeout, 3)
            process.returncode = 143
            return 143
        process.wait.side_effect = finish
        return process

    def test_successful_sigterm_is_recorded_only_after_the_owned_send(self):
        process = self.process()
        with patch.object(runner, "group_active", side_effect=[True, False, False, False]), \
                patch.object(runner.os, "killpg") as send:
            result = runner.stop_owned(process)
        send.assert_called_once_with(424242, signal.SIGTERM)
        self.assertEqual(result["exit"], 143)
        self.assertTrue(result["leaderRunningBeforeStop"])
        self.assertTrue(result["groupActiveBeforeStop"])
        self.assertEqual(result["requestedSignal"], "SIGTERM")
        self.assertTrue(result["signalSent"])
        self.assertFalse(result["forced"])
        self.assertTrue(result["groupAbsent"])

    def test_disappearing_group_never_claims_a_successful_signal_send(self):
        process = self.process()
        with patch.object(runner, "group_active", side_effect=[True, False, False, False]), \
                patch.object(runner.os, "killpg", side_effect=ProcessLookupError):
            result = runner.stop_owned(process)
        self.assertEqual(result["requestedSignal"], "SIGTERM")
        self.assertFalse(result["signalSent"])

    def test_already_exited_process_never_claims_live_signal_cleanup(self):
        process = self.process(initial=143)
        with patch.object(runner, "group_active", side_effect=[False, False]), \
                patch.object(runner.os, "killpg") as send:
            result = runner.stop_owned(process)
        send.assert_not_called()
        self.assertFalse(result["leaderRunningBeforeStop"])
        self.assertFalse(result["groupActiveBeforeStop"])
        self.assertIsNone(result["requestedSignal"])
        self.assertFalse(result["signalSent"])


class RunnerFailureCustody(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="tql-native-auth-runner-control-")
        self.root = Path(self.temp.name)
        self.repo = self.root / "source"
        self.evidence = self.root / "evidence"
        (self.repo / "packages/e2e").mkdir(parents=True)
        self.evidence.mkdir()
        self.loader = self.repo / "packages/socket/node_modules/tsx/dist/loader.mjs"
        self.loader.parent.mkdir(parents=True)
        self.config = self.repo / "packages/e2e/.config"

    def tearDown(self):
        self.temp.cleanup()

    def mode(self, hash_error=None):
        with patch.object(runner, "REPOSITORY", self.repo), \
                patch.object(runner, "port_closed", return_value=True), \
                patch.object(runner, "source_hashes", return_value={}, side_effect=hash_error), \
                patch.object(runner.subprocess, "run",
                             side_effect=RuntimeError("Synthetic config-probe failure")):
            return runner.run_mode("fixture", self.evidence, self.root / "unused-dist",
                                   {}, "a" * 40, {})

    def test_missing_loader_retains_error_receipt_without_creating_config(self):
        result = self.mode()
        self.assertEqual(result["state"], "ERROR")
        self.assertFalse(self.config.exists())
        self.assertFalse(result["configOwned"])
        self.assertTrue((self.evidence / "fixture/receipt.json").is_file())

    def test_early_probe_failure_archives_only_owned_config(self):
        self.loader.write_text("Synthetic loader is never imported")
        result = self.mode()
        self.assertEqual(result["state"], "ERROR")
        self.assertTrue(result["configOwned"])
        self.assertTrue(result["configArchived"])
        self.assertFalse(self.config.exists())
        self.assertTrue((self.evidence / "fixture/config.private.snapshot").is_dir())

    def test_preexisting_config_is_never_archived_or_removed(self):
        self.loader.write_text("Synthetic loader is never imported")
        self.config.mkdir()
        marker = self.config / "existing.txt"
        marker.write_text("belongs to another run")
        result = self.mode()
        self.assertEqual(result["state"], "ERROR")
        self.assertFalse(result["configOwned"])
        self.assertFalse(result["configArchived"])
        self.assertEqual(marker.read_text(), "belongs to another run")

    def test_source_enumeration_error_still_retains_terminal_mode_receipt(self):
        result = self.mode(OSError("Synthetic source enumeration failure"))
        saved = json.loads((self.evidence / "fixture/receipt.json").read_text())
        self.assertEqual(result, saved)
        self.assertEqual(saved["state"], "ERROR")
        self.assertFalse(saved["sourceUnchanged"])
        self.assertEqual(saved["sourceEnumerationErrorType"], "OSError")

    def test_evidence_enumeration_error_cannot_erase_terminal_failure(self):
        summary = {"state": "COMPLETED"}
        runner.save(self.evidence / "run.json", summary)
        with patch.object(runner, "evidence_bytes",
                          side_effect=OSError("Synthetic evidence enumeration failure")):
            code = runner.finish_summary(self.evidence, summary, 0)
        self.assertEqual(code, 1)
        saved = json.loads((self.evidence / "run.json").read_text())
        self.assertEqual(saved["exit"], 1)
        self.assertEqual(saved["state"], "ERROR")
        self.assertIsNone(saved["evidenceBytes"])
        self.assertEqual(saved["evidenceEnumerationErrorType"], "OSError")


if __name__ == "__main__":
    unittest.main()
