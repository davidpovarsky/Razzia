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
                    "files": [{"path": "theme/src/entry.tsx", "bytes": len(entry),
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
        return jobs

    def verify_builds(self, name="package-runtime"):
        return operator.verify_builds(self.store, self.evidence, name, self.revision)

    def mutate_json(self, path, **changes):
        value = json.loads(path.read_text())
        value.update(changes)
        operator.write_json(path, value)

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

    def test_build_metadata_requires_twelve_successes_and_six_specific_rejections(self):
        self.all_builds()
        result = self.verify_builds()
        self.assertEqual((result["successful"], result["expectedRejections"]), (12, 6))
        self.assertEqual(len(result["builds"]), 18)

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


if __name__ == "__main__":
    unittest.main()
