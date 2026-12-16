"""Offline receipt mutation controls; no Docker, browser, builder, or JS executes."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import ci_operator_packages as operator


class OperatorMetadataTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.evidence = Path(self.temporary.name).resolve()
        self.store = self.evidence / "package-staging-unit/extensions/packages"
        self.store.mkdir(parents=True)
        (self.evidence / "builder.log").write_text("")
        self.revision = "a" * 40
        self.source_run = "tadazz-codex-" + self.revision[:12] + "-12345678"
        self.ledger = json.loads((operator.ROOT / "packages/e2e/ci-case-routing.json").read_text())

    def lane(self, name="package-runtime"):
        return operator.operator_lane(name, self.ledger)

    def report(self, name="package-runtime"):
        lane = self.lane(name)
        suites = []
        index = 0
        for case in lane["cases"]:
            tests = []
            for project in lane["projects"]:
                index += 1
                relative = f"artifacts/{index}/trace.zip"
                path = self.evidence / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"offline metadata fixture; not a browser trace")
                tests.append({
                    "projectName": project, "status": "expected", "expectedStatus": "passed",
                    "results": [{"status": "passed", "retry": 0, "errors": [],
                                 "attachments": [{"name": "trace", "path": "/evidence/" + relative}]}],
                })
            suites.append({"title": case["file"], "specs": [
                {"file": case["file"], "title": case["title"], "tests": tests}]})
        return {"errors": [], "config": {"projects": [{"name": name} for name in lane["projects"]]},
                "suites": suites, "stats": {"expected": index, "unexpected": 0, "flaky": 0, "skipped": 0}}

    def make_job(self, package_id, theme, rejection=None, declarative=False, job_name=None):
        job_name = job_name or "job-" + str(len(list(self.store.glob("*/jobs/*"))))
        job = self.store / "synthetic-tenant/jobs" / job_name
        job.mkdir(parents=True)
        entry = (operator.REJECTIONS[rejection] if rejection else
                 "offline metadata fixture; never compiled").encode()
        manifest = {"format": "tadazz-package", "formatVersion": 1, "id": package_id,
                    "version": "1.0.1", "displayName": package_id.replace("fixture-complete-", "Synthetic complete "),
                    "author": "TADAZZ QA fixture", "requires": {"packageApi": 1, "runtimeApi": 1},
                    "files": [{"path": "theme/src/entry.tsx", "kind": "source", "bytes": len(entry),
                               "sha256": hashlib.sha256(entry).hexdigest()}]}
        with zipfile.ZipFile(job / "source.tadazz", "w") as archive:
            archive.writestr("manifest.json", json.dumps(manifest))
            archive.writestr("theme/src/entry.tsx", entry)
        digest = hashlib.sha256((job / "source.tadazz").read_bytes()).hexdigest()
        operator.write_json(job / "request.json", {
            "uploadId": job_name, "sourceDigest": digest,
            "themes": [] if declarative else [{"id": theme, "entry": "theme/src/entry.tsx"}],
        })
        if rejection:
            operator.write_json(job / "result.json", {"sourceDigest": digest, "error": "BUILD_REJECTED"})
            with (self.evidence / "builder.log").open("a") as stream:
                stream.write(f"Private build diagnostic {job_name} 1 TADAZZ_BUILD_REJECTED "
                             f"{operator.REJECTION_REASONS[rejection]}\n")
        else:
            operator.write_json(job / "bundle.json", {} if declarative else
                                {theme: {"js": "offline fixture", "css": "", "assets": {}}})
            operator.write_json(job / "result.json", {
                "sourceDigest": digest, "mediaValidated": True, "toolchain": operator.TOOLCHAIN,
                "outputDigest": hashlib.sha256((job / "bundle.json").read_bytes()).hexdigest(),
            })
        return job

    def all_builds(self, name="package-runtime"):
        if name == "package-sequence":
            style = f"sequence-{self.revision[:12]}"
            return [self.make_job("fixture-complete-" + style, "fixture-" + style)]
        jobs = []
        for project in ("chromium", "webkit"):
            for category in ("managed-client", "load", "heavy", "declarative", "arcade", "cinematic",
                             "reject-node", "reject-dynamic", "reject-css"):
                style = category + ("-1796600000000" if category in ("load", "heavy") else "")
                kind = ("theme" if category.startswith("reject-") or category == "cinematic"
                        else "declarative" if category == "declarative" else "complete")
                jobs.append(self.make_job(
                    f"fixture-{kind}-{project}-{style}", f"fixture-{project}-{style}",
                    category.removeprefix("reject-") if category.startswith("reject-") else None,
                    category == "declarative",
                ))
        report = self.report()
        operator.write_json(self.evidence / "playwright-report.json", report)
        for project, arcade in (("chromium", jobs[4]), ("webkit", jobs[13])):
            jobs.append(self.make_export_job(project, arcade, report))
        return jobs

    def make_export_job(self, project, arcade, report):
        source_digest = json.loads((arcade / "request.json").read_text())["sourceDigest"]
        with zipfile.ZipFile(arcade / "source.tadazz") as archive:
            original = json.loads(archive.read("manifest.json"))
        game = ("1" if project == "chromium" else "2") * 8 + "-1111-1111-1111-111111111111"
        imported_game = "3" * 8 + "-1111-1111-1111-111111111111"
        package_id = f"game-{source_digest[:12]}-{game[:8]}"
        job = self.make_job(package_id, "", declarative=True)
        document = b'{"offline":"metadata fixture, not a real browser or build"}'
        manifest = {**original, "id": package_id,
                    "contents": [{"kind": "game", "id": "exported-game",
                                  "path": "games/export.json", "demo": False}],
                    "files": [{"path": "games/export.json", "kind": "descriptor",
                               "bytes": len(document), "sha256": hashlib.sha256(document).hexdigest(),
                               "rights": "owner-authorized",
                               "provenance": "Authenticated owner export of authored game; original asset rights retained",
                               "exportable": True}]}
        with zipfile.ZipFile(job / "source.tadazz", "w") as archive:
            archive.writestr("manifest.json", json.dumps(manifest))
            archive.writestr("games/export.json", document)
        exported = (job / "source.tadazz").read_bytes()
        digest = hashlib.sha256(exported).hexdigest()
        self.mutate_json(job / "request.json", sourceDigest=digest)
        self.mutate_json(job / "result.json", sourceDigest=digest)
        title = "one-file complete React installation without review, independent layouts, live core and sandbox boundary"
        test = next(test for engine, filename, case, test in operator.routing.report_cases(report)
                    if engine == project and filename == "package-runtime.spec.ts" and case == title)
        trace = self.evidence / Path(test["results"][0]["attachments"][0]["path"]).relative_to("/evidence")
        resources = {
            "resources/install.json": json.dumps({"installedGames": [game, "4" * 36]}).encode(),
            "resources/export.tadazz": exported,
            "resources/import.json": json.dumps({"installedGames": [imported_game]}).encode(),
        }
        paths = [
            (f"/api/packages/uploads/{arcade.name}/install", 201, "resources/install.json"),
            (f"/api/packages/uploads/{arcade.name}/games/{game}/export", 200, "resources/export.tadazz"),
            (f"/api/packages/uploads/{job.name}/install", 201, "resources/import.json"),
        ]
        snapshots = [{"snapshot": {
            "request": {"method": "POST", "url": "http://127.0.0.1:3190" + path},
            "response": {"status": status, "content": {"size": len(resources[resource]), "_file": resource}},
        }} for path, status, resource in paths]
        with zipfile.ZipFile(trace, "w") as archive:
            archive.writestr("0-trace.network", "\n".join(json.dumps(item) for item in snapshots))
            for path, body in resources.items():
                archive.writestr(path, body)
        return job

    def export_trace(self, project="chromium"):
        report = json.loads((self.evidence / "playwright-report.json").read_text())
        test = next(test for engine, filename, case, test in operator.routing.report_cases(report)
                    if engine == project and filename == "package-runtime.spec.ts"
                    and case.startswith("one-file complete React installation"))
        return self.evidence / Path(test["results"][0]["attachments"][0]["path"]).relative_to("/evidence")

    @staticmethod
    def rewrite_trace(path, mutate):
        with zipfile.ZipFile(path) as archive:
            contents = {item.filename: archive.read(item) for item in archive.infolist()}
        mutate(contents)
        with zipfile.ZipFile(path, "w") as archive:
            for name, content in contents.items():
                archive.writestr(name, content)

    def verify_builds(self, name="package-runtime"):
        return operator.verify_builds(self.store, self.evidence, name, self.revision)

    def mutate_json(self, path, **changes):
        value = json.loads(path.read_text())
        value.update(changes)
        operator.write_json(path, value)


    def diagnostic(self, report):
        operator.write_json(self.evidence / "playwright-report.json", report)
        return operator.failure_diagnostic(self.lane(), self.evidence)

    def failed_report(self):
        report = self.report()
        test = report["suites"][0]["specs"][0]["tests"][0]
        test["status"] = "unexpected"
        test["results"][0].update(status="failed", errors=[{"message": "offline failure"}])
        return report

    def test_failure_diagnostic_redacts_raw_errors_and_publishes_only_known_identity(self):
        report = self.failed_report()
        marker = "SYNTHETIC_PRIVATE_TOKEN_MUST_NEVER_BE_PUBLIC"
        case = self.lane()["cases"][0]
        error = {
            "message": marker + " https://private.invalid/account?token=" + marker,
            "stack": marker, "snippet": marker,
            "location": {"file": "/cleanup/packages/e2e/tests/" + case["file"],
                         "line": 47, "column": 9, "private": marker},
        }
        result = report["suites"][0]["specs"][0]["tests"][0]["results"][0]
        result.update(errors=[error], error=error, stdout=[{"text": marker}],
                      stderr=[{"text": marker}], attachments=[{"path": marker}])
        report["config"]["privateEnvironment"] = marker
        report["errors"] = [{"message": marker, "stack": marker}]
        before = copy.deepcopy(report)
        diagnostic = self.diagnostic(report)
        self.assertEqual(report, before)
        self.assertEqual(diagnostic["status"], "COLLECTED")
        self.assertTrue(diagnostic["diagnosticOnly"])
        self.assertEqual(diagnostic["recordedResults"], 12)
        self.assertEqual(diagnostic["globalErrorCategory"], "PLAYWRIGHT_GLOBAL_ERROR")
        failure = diagnostic["firstRecordedFailure"]
        self.assertEqual((failure["project"], failure["file"], failure["title"]),
                         ("chromium", case["file"], case["title"]))
        self.assertEqual(failure["category"], "TEST_FAILURE")
        self.assertEqual(failure["location"],
                         {"file": "packages/e2e/tests/" + case["file"], "line": 47, "column": 9})
        encoded = json.dumps(diagnostic)
        for forbidden in (marker, "private.invalid", "stack", "snippet", "stdout",
                          "stderr", "attachments", "privateEnvironment"):
            self.assertNotIn(forbidden, encoded)
        self.assertLessEqual(len(encoded.encode()), 16_384)
        self.assertEqual(diagnostic["report"]["sha256"],
                         hashlib.sha256((self.evidence / "playwright-report.json").read_bytes()).hexdigest())
        with self.assertRaises((RuntimeError, AssertionError)):
            operator.verify_report(self.lane(), report, self.evidence)

    def test_failure_diagnostic_unknown_or_duplicate_identity_is_unknown_without_echo(self):
        original = self.failed_report()
        marker = "SYNTHETIC_UNKNOWN_IDENTITY_PRIVATE_MARKER"
        for field in ("project", "file", "title", "duplicate"):
            report = copy.deepcopy(original)
            spec = report["suites"][0]["specs"][0]
            if field == "project":
                spec["tests"][0]["projectName"] = marker
            elif field == "duplicate":
                report["suites"].append(copy.deepcopy(report["suites"][0]))
            else:
                spec[field] = marker
            with self.subTest(field=field):
                diagnostic = self.diagnostic(report)
                self.assertEqual(diagnostic["status"], "UNAVAILABLE")
                self.assertEqual(diagnostic["reason"], "UNRECOGNIZED_REPORT_IDENTITY")
                self.assertIsNone(diagnostic["reportedIdentities"])
                self.assertIsNone(diagnostic["recordedResults"])
                self.assertIsNone(diagnostic["firstRecordedFailure"])
                self.assertNotIn(marker, json.dumps(diagnostic))

    def test_failure_diagnostic_missing_malformed_and_oversized_report_stay_unknown(self):
        path = self.evidence / "playwright-report.json"
        absent = operator.failure_diagnostic(self.lane(), self.evidence)
        self.assertEqual(absent["reason"], "REPORT_UNAVAILABLE")
        for raw in (b'{"suites":', b'{"suites":"PRIVATE_MARKER","errors":[]}'):
            path.write_bytes(raw)
            diagnostic = operator.failure_diagnostic(self.lane(), self.evidence)
            self.assertEqual(diagnostic["status"], "UNAVAILABLE")
            self.assertEqual(diagnostic["reason"], "MALFORMED_REPORT")
            self.assertIsNone(diagnostic["recordedResults"])
            self.assertNotIn("PRIVATE_MARKER", json.dumps(diagnostic))
        with path.open("wb") as stream:
            stream.truncate(8_000_001)
        oversized = operator.failure_diagnostic(self.lane(), self.evidence)
        self.assertEqual(oversized["reason"], "REPORT_UNAVAILABLE")
        self.assertIsNone(oversized["report"])
        self.assertIsNone(oversized["reportedIdentities"])

    def test_failure_diagnostic_global_error_does_not_invent_a_failed_case(self):
        diagnostic = self.diagnostic({
            "suites": [], "errors": [{"message": "SYNTHETIC_PRIVATE_STARTUP_FAILURE"}],
        })
        self.assertEqual(diagnostic["status"], "COLLECTED")
        self.assertEqual(diagnostic["globalErrorCategory"], "PLAYWRIGHT_GLOBAL_ERROR")
        self.assertEqual(diagnostic["globalErrorCount"], 1)
        self.assertEqual(diagnostic["reportedIdentities"], 0)
        self.assertEqual(diagnostic["recordedResults"], 0)
        self.assertFalse(diagnostic["identitiesComplete"])
        self.assertIsNone(diagnostic["firstRecordedFailure"])
        self.assertNotIn("SYNTHETIC_PRIVATE_STARTUP_FAILURE", json.dumps(diagnostic))

    def test_failure_diagnostic_locations_reject_foreign_paths_and_invalid_numbers(self):
        original = self.failed_report()
        for location in (
                {"file": "/private/credentials", "line": 1, "column": 1},
                {"file": "https://private.invalid/token", "line": 1, "column": 1},
                {"file": self.lane()["cases"][0]["file"], "line": True, "column": 1},
                {"file": self.lane()["cases"][0]["file"], "line": -1, "column": 1},
                {"file": self.lane()["cases"][0]["file"], "line": 1, "column": 1_000_001}):
            report = copy.deepcopy(original)
            report["suites"][0]["specs"][0]["tests"][0]["results"][0]["errors"][0]["location"] = location
            with self.subTest(location=location):
                diagnostic = self.diagnostic(report)
                self.assertEqual(diagnostic["status"], "COLLECTED")
                self.assertIsNone(diagnostic["firstRecordedFailure"]["location"])
                self.assertNotIn("private.invalid", json.dumps(diagnostic))
                self.assertNotIn("/private", json.dumps(diagnostic))

    def test_failure_diagnostic_uses_fixed_status_categories_and_keeps_unrun_results_distinct(self):
        for status, category in (("failed", "TEST_FAILURE"), ("timedOut", "TEST_TIMEOUT"),
                                 ("interrupted", "TEST_INTERRUPTED")):
            report = self.failed_report()
            report["suites"][0]["specs"][0]["tests"][0]["results"][0]["status"] = status
            with self.subTest(status=status):
                diagnostic = self.diagnostic(report)
                self.assertEqual(diagnostic["firstRecordedFailure"]["category"], category)
                self.assertEqual(diagnostic["resultStatusCounts"][status], 1)
        report = self.report()
        report["suites"][0]["specs"][0]["tests"][0]["results"] = []
        report["suites"][0]["specs"][0]["tests"][1]["results"][0]["status"] = "skipped"
        diagnostic = self.diagnostic(report)
        self.assertEqual(diagnostic["recordedResults"], 11)
        self.assertEqual(diagnostic["cases"][0]["category"], "NO_RECORDED_RESULT")
        self.assertEqual(diagnostic["resultStatusCounts"]["skipped"], 1)
        self.assertIsNone(diagnostic["firstRecordedFailure"])

        marker = "SYNTHETIC_PRIVATE_ERROR_DETAIL_MUST_NOT_BE_PUBLIC"
        examples = [
            ("page.goto: net::ERR_CONNECTION_REFUSED at https://private.invalid/" + marker,
             "ERR_CONNECTION_REFUSED"),
            ("page.reload: net::ERR_CONNECTION_RESET", "ERR_CONNECTION_RESET"),
            ("frame.goto: net::ERR_NAME_NOT_RESOLVED", "ERR_NAME_NOT_RESOLVED"),
            ("page.goto: net::ERR_TIMED_OUT", "ERR_TIMED_OUT"),
            ("page.goto: net::ERR_ABORTED", "ERR_ABORTED"),
            ("\x1b[31mTest timeout of 420000ms exceeded.\x1b[39m\n" + marker,
             "TEST_TIMEOUT"),
            ("TimeoutError: page.goto: Timeout 20000ms exceeded.\n" + marker, "API_TIMEOUT"),
            ("page.goto: Target page, context or browser has been closed\n" + marker,
             "TARGET_CLOSED"),
            ("page.goto: Page crashed\n" + marker, "PAGE_CRASHED"),
            ('page.goto: Navigation to "' + marker
             + '" is interrupted by another navigation to "private"', "NAVIGATION_INTERRUPTED"),
            ("Error: Package presentation failed at root-platform-opening: " + marker,
             "PACKAGE_SEQUENCE_ROOT_PLATFORM_OPENING"),
            ("Package presentation failed at answers-not-late: " + marker,
             "PACKAGE_SEQUENCE_ANSWERS_NOT_LATE"),
            ("Package presentation failed at unreviewed-phase: " + marker, "UNCLASSIFIED"),
            (marker + " page.goto: net::ERR_CONNECTION_REFUSED", "UNCLASSIFIED"),
            ("page.goto: net::ERR_CONNECTION_REFUSED_PRIVATE", "UNCLASSIFIED"),
            ("page.goto: net::PRIVATE_" + marker, "UNCLASSIFIED"),
            ("ordinary failure\npage.goto: Page crashed", "UNCLASSIFIED"),
            ("page.goto: Page crashed\n" + marker * 1000, "UNCLASSIFIED"),
            (None, "UNCLASSIFIED"),
            ({"private": marker}, "UNCLASSIFIED"),
        ]
        for message, kind in examples:
            report = self.failed_report()
            result = report["suites"][0]["specs"][0]["tests"][0]["results"][0]
            result.update(error={"message": message, "stack": marker, "value": marker},
                          errors=[{"message": "page.goto: Page crashed\n" + marker}])
            before = copy.deepcopy(report)
            with self.subTest(kind=kind, messageType=type(message).__name__):
                diagnostic = self.diagnostic(report)
                self.assertEqual(report, before)
                self.assertEqual(diagnostic["status"], "COLLECTED")
                self.assertEqual(diagnostic["firstRecordedFailure"]["category"], "TEST_FAILURE")
                self.assertEqual(diagnostic["firstRecordedFailure"]["reportedErrorKind"], kind)
                self.assertEqual(diagnostic["recordedResults"], 12)
                self.assertEqual(diagnostic["resultStatusCounts"]["failed"], 1)
                self.assertIsNone(diagnostic["cases"][1]["reportedErrorKind"])
                self.assertNotIn(marker, json.dumps(diagnostic))
                self.assertNotIn("private.invalid", json.dumps(diagnostic))
                self.assertLessEqual(len(json.dumps(diagnostic).encode()), 16_384)
                with self.assertRaises((RuntimeError, AssertionError)):
                    operator.verify_report(self.lane(), report, self.evidence)
        report = self.failed_report()
        report["suites"][0]["specs"][0]["tests"][0]["results"][0]["errors"][0] = {
            "message": "Error: page.goto: Timeout 20000ms exceeded.\n" + marker,
        }
        diagnostic = self.diagnostic(report)
        self.assertEqual(diagnostic["firstRecordedFailure"]["reportedErrorKind"], "API_TIMEOUT")
        self.assertEqual(diagnostic["reportedErrorKindBasis"], "fixed-message-match-not-root-cause")
        self.assertNotIn(marker, json.dumps(diagnostic))

    def test_failure_diagnostic_rejects_excessive_tree_or_result_shape_without_raw_output(self):
        original = self.failed_report()
        variants = []
        deep = copy.deepcopy(original)
        for _ in range(10):
            deep["suites"] = [{"title": "PRIVATE_DEEP_MARKER", "suites": deep["suites"]}]
        variants.append(deep)
        malformed = copy.deepcopy(original)
        malformed["suites"][0]["specs"][0]["tests"][0]["results"][0]["status"] = "PRIVATE_STATUS_MARKER"
        variants.append(malformed)
        repeated = copy.deepcopy(original)
        result = repeated["suites"][0]["specs"][0]["tests"][0]["results"][0]
        repeated["suites"][0]["specs"][0]["tests"][0]["results"].append(copy.deepcopy(result))
        variants.append(repeated)
        for report in variants:
            diagnostic = self.diagnostic(report)
            self.assertEqual(diagnostic["status"], "UNAVAILABLE")
            self.assertEqual(diagnostic["reason"], "MALFORMED_REPORT")
            self.assertIsNone(diagnostic["recordedResults"])
            self.assertNotIn("PRIVATE_", json.dumps(diagnostic))

    def test_original_identity_contract_is_seven_cases_thirteen_executions(self):
        ledger = operator.routing.read_ledger()
        lanes = [operator.operator_lane(name, ledger) for name in ("package-runtime", "package-sequence")]
        self.assertEqual(sum(len(lane["cases"]) for lane in lanes), 7)
        self.assertEqual(sum(len(operator.routing.expected_identities(lane)) for lane in lanes), 13)
        self.assertEqual(sum(len(lane["cases"]) for lane in ledger["operatorLanes"]), 8)
        with self.assertRaises(RuntimeError):
            operator.operator_lane("staged-release", ledger)
        changed = copy.deepcopy(ledger)
        changed["operatorLanes"][0]["projects"] = ["chromium"]
        with self.assertRaises(RuntimeError):
            operator.operator_lane("package-runtime", changed)

    def test_browser_budget_is_bounded_per_lane_and_read_back(self):
        for lane, memory, pids, shm, cpus in (("package-runtime", 11, 1536, 1024, 3),
                                        ("package-sequence", 4, 512, 512, 2)):
            with self.subTest(lane=lane):
                self.assertEqual(operator.browser_resource_args(lane),
                                 ["--pids-limit", str(pids), "--memory", f"{memory}g",
                                  "--cpus", str(cpus), "--shm-size", f"{shm}m"])
                observed = {"Memory": memory * 1024**3, "PidsLimit": pids,
                            "ShmSize": shm * 1024**2, "NanoCpus": cpus * 10**9}
                self.assertEqual(operator.verify_browser_resources(lane, observed), observed)
                for field in observed:
                    changed = {**observed, field: 0}
                    with self.assertRaises(RuntimeError):
                        operator.verify_browser_resources(lane, changed)

    def test_runner_refuses_non_ci_before_any_docker_call(self):
        with patch.dict(operator.os.environ, {"GITHUB_ACTIONS": "false", "TQL_PACKAGE_CI_ISOLATED": "1"}), \
                patch.object(operator.sys, "argv", ["runner", "--lane", "package-runtime",
                                                 "--image", "sha256:" + "b" * 64]), \
                patch.object(operator.subprocess, "check_output") as read, \
                patch.object(operator.subprocess, "run") as run:
            with self.assertRaises(RuntimeError):
                operator.main()
            read.assert_not_called()
            run.assert_not_called()

    def test_candidate_image_identity_rejects_tag_and_wrong_revision(self):
        image_id = "sha256:" + "b" * 64
        image = {"Id": image_id, "Config": {"Labels": {"org.opencontainers.image.revision": self.revision}}}
        operator.verify_image(image, image_id, self.revision)
        for identifier, revision in [("latest", self.revision), (image_id, "c" * 40)]:
            with self.subTest(identifier=identifier, revision=revision), self.assertRaises(RuntimeError):
                operator.verify_image(image, identifier, revision)

    def test_boundary_rejects_network_root_extra_mount_and_socket(self):
        value = {
            "HostConfig": {"NetworkMode": "none", "ReadonlyRootfs": True, "PortBindings": {},
                           "Privileged": False, "CapDrop": ["ALL"], "SecurityOpt": ["no-new-privileges"],
                           "Tmpfs": {"/tmp": "rw,nosuid,size=512m"}},
            "Config": {"User": "1001:1001"},
            "Mounts": [{"Type": "bind", "Destination": "/evidence", "Source": str(self.evidence), "RW": True}],
        }
        with patch("os.getuid", return_value=1001), patch("os.getgid", return_value=1001):
            operator.verify_container(value, self.evidence)
            for field, wrong in [("NetworkMode", "host"), ("ReadonlyRootfs", False),
                                 ("Privileged", True), ("CapDrop", []), ("SecurityOpt", []),
                                 ("Tmpfs", {"/tmp": "rw"})]:
                changed = copy.deepcopy(value)
                changed["HostConfig"][field] = wrong
                with self.subTest(field=field), self.assertRaises(RuntimeError):
                    operator.verify_container(changed, self.evidence)
            for destination in ("/var/run/docker.sock", "/private"):
                changed = copy.deepcopy(value)
                changed["Mounts"].append({"Type": "bind", "Destination": destination,
                                          "Source": destination, "RW": True})
                with self.subTest(destination=destination), self.assertRaises(RuntimeError):
                    operator.verify_container(changed, self.evidence)
            changed = copy.deepcopy(value)
            changed["Config"]["User"] = "0:0"
            with self.assertRaises(RuntimeError):
                operator.verify_container(changed, self.evidence)

    def test_report_accepts_metadata_fixture_without_admitting_operator_status(self):
        for name, count in (("package-runtime", 12), ("package-sequence", 1)):
            result = operator.verify_report(self.lane(name), self.report(name), self.evidence)
            self.assertEqual(len(result["artifacts"]), count)
            self.assertFalse(result["operatorStatusAccepted"])
            self.assertFalse(result["stagedTzilaExecuted"])

    def test_report_rejects_missing_extra_or_changed_identity(self):
        original = self.report()
        variants = [copy.deepcopy(original) for _ in range(3)]
        variants[0]["suites"].pop()
        variants[1]["suites"].append(copy.deepcopy(variants[1]["suites"][0]))
        variants[2]["suites"][0]["specs"][0]["title"] += " changed"
        for changed in variants:
            with self.assertRaises(AssertionError):
                operator.verify_report(self.lane(), changed, self.evidence)

    def test_report_rejects_skips_retries_and_hidden_errors(self):
        for mutation in ("skip", "retry", "errors"):
            changed = self.report()
            test = changed["suites"][0]["specs"][0]["tests"][0]
            if mutation == "skip":
                test["results"][0]["status"] = "skipped"
            elif mutation == "retry":
                test["results"].append(copy.deepcopy(test["results"][0]))
            else:
                test["results"][0]["errors"] = [{"message": "retained failure"}]
            with self.subTest(mutation=mutation), self.assertRaises((RuntimeError, AssertionError)):
                operator.verify_report(self.lane(), changed, self.evidence)

    def test_report_rejects_missing_foreign_symlinked_and_shared_trace(self):
        original = self.report()
        for path in ("/private/trace.zip", "/evidence/../trace.zip", "/evidence/missing.zip"):
            changed = copy.deepcopy(original)
            changed["suites"][0]["specs"][0]["tests"][0]["results"][0]["attachments"][0]["path"] = path
            with self.subTest(path=path), self.assertRaises((RuntimeError, FileNotFoundError)):
                operator.verify_report(self.lane(), changed, self.evidence)
        changed = copy.deepcopy(original)
        tests = changed["suites"][0]["specs"][0]["tests"]
        tests[1]["results"][0]["attachments"] = copy.deepcopy(tests[0]["results"][0]["attachments"])
        with self.assertRaises(RuntimeError):
            operator.verify_report(self.lane(), changed, self.evidence)
        trace = self.evidence / "artifacts/1/trace.zip"
        trace.unlink()
        trace.symlink_to(self.evidence / "artifacts/2/trace.zip")
        with self.assertRaises(RuntimeError):
            operator.verify_report(self.lane(), original, self.evidence)

    def test_build_metadata_requires_fourteen_successes_and_six_specific_rejections(self):
        self.all_builds()
        result = self.verify_builds()
        self.assertEqual((result["successful"], result["expectedRejections"]), (14, 6))
        self.assertEqual(len(result["builds"]), 20)
        self.assertEqual({item["project"] for item in result["exportLineage"]}, {"chromium", "webkit"})

    def test_export_requires_original_same_project_trace(self):
        self.all_builds()
        chromium, webkit = self.export_trace(), self.export_trace("webkit")
        chromium.write_bytes(webkit.read_bytes())
        with self.assertRaisesRegex(RuntimeError, "original install/export response"):
            self.verify_builds()

    def test_export_requires_exact_response_bytes_not_only_digest_bearing_receipt(self):
        self.all_builds()
        trace = self.export_trace()
        def mutate(contents):
            contents["resources/export.tadazz"] = b"unrelated export with a successful response"
            lines = [json.loads(line) for line in contents["0-trace.network"].splitlines()]
            lines[1]["snapshot"]["response"]["content"]["size"] = len(contents["resources/export.tadazz"])
            contents["0-trace.network"] = "\n".join(json.dumps(item) for item in lines).encode()
        self.rewrite_trace(trace, mutate)
        with self.assertRaisesRegex(RuntimeError, "exact original export response"):
            self.verify_builds()

    def test_export_rejects_missing_body_and_wrong_original_game(self):
        self.all_builds()
        trace = self.export_trace()
        original = trace.read_bytes()
        self.rewrite_trace(trace, lambda contents: contents.pop("resources/export.tadazz"))
        with self.assertRaises(RuntimeError):
            self.verify_builds()
        trace.write_bytes(original)
        def mutate(contents):
            wrong = json.dumps({"installedGames": ["9" * 8 + "-1111-1111-1111-111111111111", "4" * 36]}).encode()
            contents["resources/install.json"] = wrong
        self.rewrite_trace(trace, mutate)
        with self.assertRaisesRegex(RuntimeError, "original install/export response"):
            self.verify_builds()

    def test_export_rejects_ambiguous_lineage_and_reused_original_game(self):
        self.all_builds()
        trace = self.export_trace()
        original = trace.read_bytes()
        def duplicate(contents):
            first = contents["0-trace.network"].splitlines()[0]
            contents["0-trace.network"] += b"\n" + first
        self.rewrite_trace(trace, duplicate)
        with self.assertRaisesRegex(RuntimeError, "ambiguous original"):
            self.verify_builds()
        trace.write_bytes(original)
        def reused(contents):
            contents["resources/import.json"] = json.dumps({
                "installedGames": ["1" * 8 + "-1111-1111-1111-111111111111"]
            }).encode()
        self.rewrite_trace(trace, reused)
        with self.assertRaisesRegex(RuntimeError, "imported as a new game"):
            self.verify_builds()

    def test_export_does_not_admit_arbitrary_extra_game_or_missing_export(self):
        jobs = self.all_builds()
        with zipfile.ZipFile(jobs[-1] / "source.tadazz") as archive:
            manifest = json.loads(archive.read("manifest.json"))
        changed = {**manifest, "displayName": "Unrelated game"}
        with self.assertRaisesRegex(RuntimeError, "Unexpected exported-game"):
            operator.fixture_identity(changed, "package-runtime", self.revision)
        changed = {**manifest, "contents": manifest["contents"] * 2}
        with self.assertRaisesRegex(RuntimeError, "Only the original"):
            operator.fixture_identity(changed, "package-runtime", self.revision)
        shutil.rmtree(jobs[-1])
        with self.assertRaisesRegex(RuntimeError, "Missing or extra"):
            self.verify_builds()

    def test_sequence_metadata_requires_one_real_build(self):
        self.all_builds("package-sequence")
        result = self.verify_builds("package-sequence")
        self.assertEqual((result["successful"], result["expectedRejections"]), (1, 0))

    def test_build_rejects_timeout_or_worker_fallback_without_source_digest(self):
        jobs = self.all_builds()
        negative = jobs[6] / "result.json"
        original = json.loads(negative.read_text())
        for result in ({"error": "BUILD_REJECTED"}, {"error": "BUILD_TIMEOUT"},
                       {**original, "error": "BUILD_TIMEOUT"}):
            operator.write_json(negative, result)
            with self.subTest(result=result), self.assertRaises(RuntimeError):
                self.verify_builds()

    def test_rejection_requires_job_correlated_intended_policy_cause(self):
        self.all_builds()
        log = self.evidence / "builder.log"
        original = log.read_text()
        for changed in ("", original.replace("Dependency not allowed: node:fs", "Media decoder failed"),
                        original.replace("job-6 1", "unrelated-job 1"),
                        original.replace("job-6 1", "job-6 137"),
                        original + original.splitlines()[0] + "\n"):
            log.write_text(changed)
            with self.subTest(diagnostic=changed[:80]), self.assertRaises(RuntimeError):
                self.verify_builds()

    def test_build_rejects_wrong_source_media_toolchain_and_bundle_digest(self):
        jobs = self.all_builds()
        path = jobs[0] / "result.json"
        original = json.loads(path.read_text())
        for field, value in (("sourceDigest", "f" * 64), ("mediaValidated", False),
                             ("toolchain", "unqualified"), ("outputDigest", "f" * 64)):
            operator.write_json(path, {**original, field: value})
            with self.subTest(field=field), self.assertRaises(RuntimeError):
                self.verify_builds()

    def test_build_rejects_missing_duplicate_or_unknown_fixture(self):
        jobs = self.all_builds()
        original = (jobs[0] / "result.json").read_bytes()
        (jobs[0] / "result.json").unlink()
        with self.assertRaises(RuntimeError):
            self.verify_builds()
        (jobs[0] / "result.json").write_bytes(original)
        duplicate = self.make_job("fixture-complete-chromium-arcade", "fixture-chromium-arcade")
        with self.assertRaises(RuntimeError):
            self.verify_builds()
        shutil.rmtree(duplicate)
        unknown = self.make_job("fixture-complete-unrelated", "fixture-unrelated")
        with self.assertRaises(RuntimeError):
            self.verify_builds()
        shutil.rmtree(unknown)
        shutil.rmtree(jobs[0])
        with self.assertRaises(RuntimeError):
            self.verify_builds()

    def test_expected_rejection_does_not_admit_wrong_compiler_input_or_bundle(self):
        jobs = self.all_builds()
        job = jobs[6]
        operator.write_json(job / "bundle.json", {"unexpected": True})
        with self.assertRaises(RuntimeError):
            self.verify_builds()
        (job / "bundle.json").unlink()
        source = job / "source.tadazz"
        with zipfile.ZipFile(source) as archive:
            manifest = json.loads(archive.read("manifest.json"))
        replacement = b"not the original compiler fixture"
        manifest["files"][0].update(bytes=len(replacement), sha256=hashlib.sha256(replacement).hexdigest())
        with zipfile.ZipFile(source, "w") as archive:
            archive.writestr("manifest.json", json.dumps(manifest))
            archive.writestr("theme/src/entry.tsx", replacement)
        digest = hashlib.sha256(source.read_bytes()).hexdigest()
        for name in ("request.json", "result.json"):
            self.mutate_json(job / name, sourceDigest=digest)
        with self.assertRaises(RuntimeError):
            self.verify_builds()

    def test_build_rejects_source_symlink(self):
        jobs = self.all_builds()
        source = jobs[0] / "source.tadazz"
        source.unlink()
        source.symlink_to(jobs[1] / "source.tadazz")
        with self.assertRaises(RuntimeError):
            self.verify_builds()

    def test_sequence_proof_rejects_foreign_partial_or_failed_observation(self):
        proof = {"revision": self.revision, "sourceRun": self.source_run, "passed": True,
                 "currentStep": "complete", **{section: {"passed": True} for section in
                 ("sequence", "continuity", "fallbackLatch", "newQuestionRetry")}}
        operator.verify_sequence(proof, self.revision, self.source_run)
        for field, value in (("revision", "b" * 40), ("sourceRun", self.source_run + "-other"),
                             ("passed", False), ("currentStep", "new-question-sandbox-retry"),
                             ("sequence", {"passed": False}), ("continuity", {}),
                             ("fallbackLatch", {"passed": False}), ("newQuestionRetry", {}),
                             ("failure", "retained failure"), ("failure", ""), ("failureState", {})):
            with self.subTest(field=field), self.assertRaises(RuntimeError):
                operator.verify_sequence({**proof, field: value}, self.revision, self.source_run)


    def test_failure_diagnostic_projects_flattened_aggregate_children_without_reclassifying_primary(self):
        report = self.report()
        title = "concurrent package displays keep authoritative pause, results and reconnect"
        test = next(test for project, filename, case, test in operator.routing.report_cases(report)
                    if project == "webkit" and filename == "package-runtime-load.spec.ts"
                    and case == title)
        test["status"] = "unexpected"
        marker = "SYNTHETIC_PRIVATE_AGGREGATE_DETAIL"
        location = {"file": "/cleanup/packages/e2e/tests/package-runtime-load.spec.ts",
                    "line": 255, "column": 11}
        leaf = {"message": "page.goto: Timeout 20000ms exceeded.\n" + marker,
                "location": {**location, "line": 77, "column": 29}}
        closed = {"message": "browserContext.close: Target page, context or browser has been closed",
                  "location": {**location, "line": 244, "column": 17}}
        nested = {"message": "AggregateError: Participant setup and context cleanup failed\n" + marker,
                  "location": {**location, "line": 200}, "cause": closed}
        outer = {"message": "AggregateError: Runtime display failure and cleanup errors",
                 "location": location, "cause": leaf, "stack": marker}
        # Playwright 1.64 appends each aggregate before its recursively visited children.
        test["results"][0].update(status="failed", error=outer,
                                  errors=[outer, leaf, nested, closed])
        before = copy.deepcopy(report)
        diagnostic = self.diagnostic(report)
        row = next(row for row in diagnostic["cases"]
                   if row["project"] == "webkit" and row["title"] == title)
        self.assertEqual(report, before)
        self.assertEqual(diagnostic["status"], "COLLECTED")
        self.assertEqual(diagnostic["resultStatusCounts"]["failed"], 1)
        self.assertEqual(row["reportedErrorKind"], "UNCLASSIFIED")
        self.assertEqual(row["location"], {"file": "packages/e2e/tests/package-runtime-load.spec.ts",
                                           "line": 255, "column": 11})
        self.assertEqual([detail["ordinal"] for detail in row["reportedErrors"]], [0, 1, 2, 3])
        self.assertEqual([detail["reportedErrorKind"] for detail in row["reportedErrors"]],
                         ["UNCLASSIFIED", "API_TIMEOUT", "UNCLASSIFIED", "TARGET_CLOSED"])
        self.assertEqual(row["reportedErrors"][1]["location"],
                         {"file": "packages/e2e/tests/package-runtime-load.spec.ts",
                          "line": 77, "column": 29})
        self.assertEqual(row["reportedErrors"][3]["location"],
                         {"file": "packages/e2e/tests/package-runtime-load.spec.ts",
                          "line": 244, "column": 17})
        self.assertEqual(diagnostic["firstRecordedFailure"],
                         {key: value for key, value in row.items() if key != "reportedErrors"})
        self.assertNotIn(marker, json.dumps(diagnostic))
        with self.assertRaises((RuntimeError, AssertionError)):
            operator.verify_report(self.lane(), report, self.evidence)

    def test_failure_diagnostic_child_error_projection_redacts_untrusted_fields(self):
        report = self.failed_report()
        marker = "SYNTHETIC_PRIVATE_CHILD_ERROR"
        filename = self.lane()["cases"][0]["file"]
        locations = [
            {"file": "/private/" + marker, "line": 1, "column": 1},
            {"file": "https://private.invalid/" + marker, "line": 1, "column": 1},
            {"file": filename, "line": True, "column": 1},
            {"file": filename, "line": 1.0, "column": 1},
            {"file": filename, "line": 1, "column": 1_000_001},
            {"file": filename, "line": -1, "column": 1},
            [marker],
            None,
        ]
        result = report["suites"][0]["specs"][0]["tests"][0]["results"][0]
        result["errors"] = [
            {"message": {"private": marker}, "stack": marker, "snippet": marker,
             "location": location, "ordinal": marker,
             "cause": {"message": "page.goto: Page crashed", "value": marker}}
            for location in locations
        ]
        result["errors"].append({
            "message": "page.goto: net::ERR_CONNECTION_REFUSED at https://private.invalid/" + marker,
            "location": {"file": "/cleanup/packages/e2e/tests/" + filename,
                         "line": 17, "column": 3, "private": marker},
            "value": marker,
        })
        before = copy.deepcopy(report)
        diagnostic = self.diagnostic(report)
        details = diagnostic["cases"][0]["reportedErrors"]
        self.assertEqual(report, before)
        self.assertEqual(diagnostic["status"], "COLLECTED")
        self.assertEqual([detail["ordinal"] for detail in details], list(range(9)))
        self.assertEqual([detail["location"] for detail in details[:-1]], [None] * 8)
        self.assertEqual([detail["reportedErrorKind"] for detail in details[:-1]],
                         ["UNCLASSIFIED"] * 8)
        self.assertEqual(details[-1]["reportedErrorKind"], "ERR_CONNECTION_REFUSED")
        self.assertEqual(details[-1]["location"],
                         {"file": "packages/e2e/tests/" + filename, "line": 17, "column": 3})
        for detail in details:
            self.assertEqual(set(detail), {"ordinal", "reportedErrorKind", "location"})
        encoded = json.dumps(diagnostic)
        for forbidden in (marker, "private.invalid", "/private/", "stack", "snippet", '"cause":'):
            self.assertNotIn(forbidden, encoded)
        self.assertLessEqual(len(encoded.encode()), 16_384)
        with self.assertRaises((RuntimeError, AssertionError)):
            operator.verify_report(self.lane(), report, self.evidence)

    def test_failure_diagnostic_child_error_projection_keeps_original_32_error_limit(self):
        report = self.failed_report()
        filename = self.lane()["cases"][0]["file"]
        result = report["suites"][0]["specs"][0]["tests"][0]["results"][0]
        result["errors"] = [
            {"message": "page.goto: Page crashed",
             "location": {"file": filename, "line": ordinal + 1, "column": 1}}
            for ordinal in range(32)
        ]
        diagnostic = self.diagnostic(report)
        self.assertEqual(diagnostic["status"], "COLLECTED")
        self.assertEqual([detail["ordinal"] for detail in diagnostic["cases"][0]["reportedErrors"]],
                         list(range(32)))
        self.assertEqual(diagnostic["cases"][0]["reportedErrors"][-1]["location"]["line"], 32)
        self.assertLessEqual(len(json.dumps(diagnostic).encode()), 16_384)
        result["errors"].append({"message": "SYNTHETIC_EXCESS_ERROR_MUST_NOT_BE_PUBLIC"})
        rejected = self.diagnostic(report)
        self.assertEqual(rejected["status"], "UNAVAILABLE")
        self.assertEqual(rejected["reason"], "MALFORMED_REPORT")
        self.assertIsNone(rejected["reportedIdentities"])
        self.assertNotIn("reportedErrors", json.dumps(rejected))
        self.assertNotIn("SYNTHETIC_EXCESS_ERROR", json.dumps(rejected))
        with self.assertRaises((RuntimeError, AssertionError)):
            operator.verify_report(self.lane(), report, self.evidence)

    def test_failure_diagnostic_child_error_projection_overflow_returns_exact_legacy_summary(self):
        report = self.report()
        for _, filename, _, test in operator.routing.report_cases(report):
            test["status"] = "unexpected"
            error = {"message": "page.goto: Page crashed",
                     "location": {"file": filename, "line": 1_000_000, "column": 1_000_000}}
            test["results"][0].update(status="failed", error=error, errors=[error])
        baseline = self.diagnostic(report)
        self.assertEqual(baseline["status"], "COLLECTED")
        self.assertTrue(all("reportedErrors" in row for row in baseline["cases"]))
        expected = copy.deepcopy(baseline)
        for row in expected["cases"]:
            del row["reportedErrors"]
        for _, _, _, test in operator.routing.report_cases(report):
            result = test["results"][0]
            result["errors"] = [copy.deepcopy(result["errors"][0]) for _ in range(32)]
        before = copy.deepcopy(report)
        diagnostic = self.diagnostic(report)
        raw = (self.evidence / "playwright-report.json").read_bytes()
        expected["report"] = {"path": "playwright-report.json", "bytes": len(raw),
                              "sha256": hashlib.sha256(raw).hexdigest()}
        self.assertEqual(report, before)
        self.assertEqual(diagnostic, expected)
        self.assertEqual(json.dumps(diagnostic), json.dumps(expected))
        self.assertEqual(diagnostic["status"], "COLLECTED")
        self.assertEqual(diagnostic["recordedResults"], 12)
        self.assertEqual(diagnostic["resultStatusCounts"]["failed"], 12)
        self.assertTrue(all("reportedErrors" not in row for row in diagnostic["cases"]))
        self.assertLessEqual(len(json.dumps(diagnostic).encode()), 16_384)
        with self.assertRaises((RuntimeError, AssertionError)):
            operator.verify_report(self.lane(), report, self.evidence)

    def test_failure_diagnostic_child_error_projection_distinguishes_unrun_and_empty_arrays(self):
        report = self.report()
        rows = operator.routing.report_cases(report)
        rows[0][3]["results"] = []
        failed = rows[2][3]
        failed["status"] = "unexpected"
        failed["results"][0].update(status="failed", errors=[],
                                    error={"message": "page.goto: Page crashed"})
        before = copy.deepcopy(report)
        diagnostic = self.diagnostic(report)
        self.assertEqual(report, before)
        self.assertEqual(diagnostic["status"], "COLLECTED")
        self.assertEqual(diagnostic["recordedResults"], 11)
        self.assertEqual(diagnostic["cases"][0]["category"], "NO_RECORDED_RESULT")
        self.assertIsNone(diagnostic["cases"][0]["reportedErrors"])
        self.assertEqual(diagnostic["cases"][1]["reportedErrors"], [])
        self.assertEqual(diagnostic["cases"][2]["reportedErrors"], [])
        self.assertEqual(diagnostic["cases"][2]["reportedErrorKind"], "PAGE_CRASHED")
        self.assertEqual(diagnostic["resultStatusCounts"]["failed"], 1)
        with self.assertRaises((RuntimeError, AssertionError)):
            operator.verify_report(self.lane(), report, self.evidence)

        sequence = self.report("package-sequence")
        sequence_test = operator.routing.report_cases(sequence)[0][3]
        sequence_test["status"] = "unexpected"
        sequence_test["results"][0].update(
            status="failed", errors=[{"message": "page.goto: Page crashed"}])
        operator.write_json(self.evidence / "playwright-report.json", sequence)
        sequence_diagnostic = operator.failure_diagnostic(self.lane("package-sequence"), self.evidence)
        self.assertEqual(sequence_diagnostic["status"], "COLLECTED")
        self.assertEqual(sequence_diagnostic["reportedIdentities"], 1)
        self.assertEqual(sequence_diagnostic["recordedResults"], 1)
        self.assertEqual(sequence_diagnostic["cases"][0]["reportedErrors"],
                         [{"ordinal": 0, "reportedErrorKind": "PAGE_CRASHED", "location": None}])
        with self.assertRaises((RuntimeError, AssertionError)):
            operator.verify_report(self.lane("package-sequence"), sequence, self.evidence)


    def test_concurrent_context_is_additive_redacted_and_keeps_aggregate_primary(self):
        report = self.report()
        title = "concurrent package displays keep authoritative pause, results and reconnect"
        test = next(test for project, filename, case, test in operator.routing.report_cases(report)
                    if project == "webkit" and filename == "package-runtime-load.spec.ts"
                    and case == title)
        marker = "SYNTHETIC_CONCURRENT_CONTEXT_PRIVATE"
        outer = {
            "message": "AggregateError: Runtime display failure and cleanup errors",
            "location": {"file": "/cleanup/packages/e2e/tests/package-runtime-load.spec.ts",
                         "line": 255, "column": 11},
            "cause": {"message": marker}, "stack": marker,
        }
        leaf = {
            "message": "page.goto: Page crashed\n" + marker,
            "location": {"file": "/cleanup/packages/e2e/tests/package-runtime-load.spec.ts",
                         "line": 77, "column": 27},
            "snippet": marker,
        }
        test["status"] = "unexpected"
        test["results"][0].update(status="failed", error=outer, errors=[outer, leaf])
        before = copy.deepcopy(report)
        legacy = self.diagnostic(report)
        actual = operator.failure_diagnostic(self.lane(), self.evidence, include_context=True)
        self.assertEqual(report, before)
        self.assertEqual({key: value for key, value in actual.items()
                          if key != "concurrentErrorContext"}, legacy)
        context = actual["concurrentErrorContext"]
        self.assertTrue(context["diagnosticOnly"])
        self.assertEqual(context["basis"], "bounded-fields-not-root-cause")
        self.assertEqual(len(context["cases"]), 1)
        row = context["cases"][0]
        self.assertEqual(actual["cases"][row["caseOrdinal"]]["title"], title)
        self.assertEqual(row["project"], "webkit")
        self.assertEqual(row["primarySource"], "RESULT_ERROR")
        self.assertEqual(row["primary"]["wrapper"], "DISPLAY_FAILURE_AGGREGATE")
        self.assertEqual(row["primary"]["location"],
                         {"source": "CURRENT_CASE", "line": 255, "column": 11})
        self.assertEqual([item["ordinal"] for item in row["errors"]], [0, 1])
        self.assertEqual(row["errors"][1]["location"],
                         {"source": "CURRENT_CASE", "line": 77, "column": 27})
        self.assertIsNone(row["errors"][1]["wrapper"])
        self.assertEqual(legacy["firstRecordedFailure"]["reportedErrorKind"], "UNCLASSIFIED")
        for private in (marker, "stack", "snippet", '"cause":'):
            self.assertNotIn(private, json.dumps(actual))
        with self.assertRaises((RuntimeError, AssertionError)):
            operator.verify_report(self.lane(), report, self.evidence)

    def test_concurrent_context_distinguishes_known_helper_locations_without_path_echo(self):
        original = self.report()
        title = "concurrent package displays keep authoritative pause, results and reconnect"
        filename = "package-runtime-load.spec.ts"
        marker = "SYNTHETIC_PRIVATE_LOCATION"
        examples = [
            (None, "ABSENT", None),
            ([marker], "NON_OBJECT", None),
            ({"file": filename, "line": 7, "column": 3}, "CURRENT_CASE", "CURRENT_CASE"),
            ({"file": "packages/e2e/utils/package-install.ts", "line": 7, "column": 3},
             "PACKAGE_INSTALL_HELPER", "PACKAGE_INSTALL_HELPER"),
            ({"file": "/cleanup/packages/e2e/utils/package-lobby.ts", "line": 7, "column": 3},
             "PACKAGE_LOBBY_HELPER", "PACKAGE_LOBBY_HELPER"),
            ({"file": str(operator.ROOT / "packages/e2e/utils/package-lobby.ts"),
              "line": 7, "column": 3}, "PACKAGE_LOBBY_HELPER", "PACKAGE_LOBBY_HELPER"),
            ({"file": "package-lobby.ts", "line": 7, "column": 3}, "OUTSIDE_KNOWN_SOURCES", None),
            ({"file": "/private/" + marker, "line": 7, "column": 3}, "OUTSIDE_KNOWN_SOURCES", None),
            ({"file": "https://private.invalid/" + marker, "line": 7, "column": 3},
             "OUTSIDE_KNOWN_SOURCES", None),
            ({"file": "packages/e2e/utils/../utils/package-lobby.ts", "line": 7, "column": 3},
             "OUTSIDE_KNOWN_SOURCES", None),
            ({"file": filename, "line": True, "column": 3}, "INVALID_COORDINATES", None),
            ({"file": filename, "line": 7.0, "column": 3}, "INVALID_COORDINATES", None),
            ({"file": filename, "line": 7, "column": 1_000_001}, "INVALID_COORDINATES", None),
        ]
        for location, state, source in examples:
            report = copy.deepcopy(original)
            test = next(test for project, file, case, test in operator.routing.report_cases(report)
                        if project == "chromium" and file == filename and case == title)
            test["status"] = "unexpected"
            test["results"][0].update(status="failed", errors=[{
                "message": marker, "location": location,
                "cause": {"message": "page.goto: Page crashed"},
            }])
            legacy = self.diagnostic(report)
            with self.subTest(state=state, source=source):
                actual = operator.failure_diagnostic(self.lane(), self.evidence, include_context=True)
                self.assertEqual({key: value for key, value in actual.items()
                                  if key != "concurrentErrorContext"}, legacy)
                row = actual["concurrentErrorContext"]["cases"][0]
                self.assertEqual(row["primarySource"], "ERRORS_FIRST")
                detail = row["primary"]
                self.assertEqual(detail["locationState"], state)
                expected = {"source": source, "line": 7, "column": 3} if source else None
                self.assertEqual(detail["location"], expected)
                self.assertEqual(row["errors"][0]["location"], expected)
                for private in (marker, "private.invalid", "/private/", '"cause":'):
                    self.assertNotIn(private, json.dumps(actual))
                with self.assertRaises((RuntimeError, AssertionError)):
                    operator.verify_report(self.lane(), report, self.evidence)

    def test_concurrent_context_keeps_message_bounds_primary_selection_and_original_rejection(self):
        report = self.report()
        title = "concurrent package displays keep authoritative pause, results and reconnect"
        test = next(test for project, filename, case, test in operator.routing.report_cases(report)
                    if project == "chromium" and filename == "package-runtime-load.spec.ts"
                    and case == title)
        marker = "SYNTHETIC_PRIVATE_MESSAGE_VALUE"
        errors = [
            {"value": marker},
            {"message": None},
            {"message": {"private": marker}},
            {"message": ""},
            {"message": marker * 1500},
            {"message": "Runtime display failure and cleanup errors " + marker},
            {"message": "Error: AggregateError: Runtime participant setup and cleanup failed\n" + marker},
        ]
        test["status"] = "unexpected"
        test["results"][0].update(
            status="failed", error={"value": marker, "cause": errors[-1]}, errors=errors,
        )
        legacy = self.diagnostic(report)
        actual = operator.failure_diagnostic(self.lane(), self.evidence, include_context=True)
        row = actual["concurrentErrorContext"]["cases"][0]
        self.assertEqual(row["primarySource"], "RESULT_ERROR")
        self.assertEqual(row["primary"]["messageState"], "ABSENT")
        self.assertIsNone(row["primary"]["wrapper"])
        self.assertEqual([item["messageState"] for item in row["errors"]],
                         ["ABSENT", "NON_STRING", "NON_STRING", "EMPTY", "OVER_BOUND",
                          "BOUNDED", "BOUNDED"])
        self.assertEqual([item["wrapper"] for item in row["errors"]],
                         [None] * 6 + ["PARTICIPANT_SETUP_AGGREGATE"])
        self.assertEqual({key: value for key, value in actual.items()
                          if key != "concurrentErrorContext"}, legacy)
        self.assertNotIn(marker, json.dumps(actual))
        self.assertLessEqual(len(json.dumps(actual).encode()), 16_384)
        test["results"][0]["errors"] = [{"message": marker}] * 33
        self.diagnostic(report)
        rejected = operator.failure_diagnostic(self.lane(), self.evidence, include_context=True)
        self.assertEqual(rejected["status"], "UNAVAILABLE")
        self.assertEqual(rejected["reason"], "MALFORMED_REPORT")
        self.assertNotIn("concurrentErrorContext", rejected)
        self.assertNotIn(marker, json.dumps(rejected))
        with self.assertRaises((RuntimeError, AssertionError)):
            operator.verify_report(self.lane(), report, self.evidence)

    def test_concurrent_context_overflow_and_irrelevant_cases_keep_exact_original_projection(self):
        report = self.report()
        title = "concurrent package displays keep authoritative pause, results and reconnect"
        for _, filename, case, test in operator.routing.report_cases(report):
            if filename == "package-runtime-load.spec.ts" and case == title:
                error = {"message": "page.goto: Page crashed",
                         "location": {"file": filename, "line": 1_000_000, "column": 1_000_000}}
                test["status"] = "unexpected"
                test["results"][0].update(
                    status="failed", error=error, errors=[copy.deepcopy(error) for _ in range(32)],
                )
        before = copy.deepcopy(report)
        legacy = self.diagnostic(report)
        self.assertTrue(all("reportedErrors" in row for row in legacy["cases"]))
        self.assertLessEqual(len(json.dumps(legacy).encode()), 16_384)
        actual = operator.failure_diagnostic(self.lane(), self.evidence, include_context=True)
        self.assertEqual(actual, legacy)
        self.assertEqual(report, before)
        self.assertNotIn("concurrentErrorContext", actual)
        with self.assertRaises((RuntimeError, AssertionError)):
            operator.verify_report(self.lane(), report, self.evidence)
        passed = self.report()
        passed_legacy = self.diagnostic(passed)
        self.assertEqual(operator.failure_diagnostic(self.lane(), self.evidence, include_context=True),
                         passed_legacy)
        unrelated = self.failed_report()
        unrelated_legacy = self.diagnostic(unrelated)
        self.assertEqual(operator.failure_diagnostic(self.lane(), self.evidence, include_context=True),
                         unrelated_legacy)
        sequence = self.report("package-sequence")
        sequence["suites"][0]["specs"][0]["tests"][0]["status"] = "unexpected"
        sequence["suites"][0]["specs"][0]["tests"][0]["results"][0].update(
            status="failed", errors=[{"message": "page.goto: Page crashed"}],
        )
        operator.write_json(self.evidence / "playwright-report.json", sequence)
        sequence_legacy = operator.failure_diagnostic(self.lane("package-sequence"), self.evidence)
        self.assertEqual(operator.failure_diagnostic(self.lane("package-sequence"), self.evidence,
                                                    include_context=True), sequence_legacy)


if __name__ == "__main__":
    unittest.main()
