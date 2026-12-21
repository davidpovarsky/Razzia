#!/usr/bin/env python3
"""Synthetic custody controls: temporary Git and a fake Docker command adapter.

No Docker image, renderer, application build, browser, network or provider runs.
These controls qualify the capture checks, not an original preview build.
"""

from __future__ import annotations

import copy
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import signal
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import capture_application_preview as capture

ENTRY = "extensions/src/presentation/show-library-preview/application-runtime-entry.tsx"
STYLE = "packages/web/src/index.css"
FAKE_IMAGE = "sha256:" + "a" * 64
FAKE_CONTAINER = "b" * 64


def encoded(value, *, pretty=True):
    return json.dumps(
        value, ensure_ascii=False, indent=2 if pretty else None,
        separators=None if pretty else (",", ":"),
    ).encode("utf-8")


def git(repository, *arguments):
    environment = {
        **capture.GIT_ENV,
        "GIT_AUTHOR_NAME": "Synthetic custody fixture",
        "GIT_AUTHOR_EMAIL": "fixture@example.invalid",
        "GIT_COMMITTER_NAME": "Synthetic custody fixture",
        "GIT_COMMITTER_EMAIL": "fixture@example.invalid",
    }
    result = subprocess.run(
        capture.GIT_PREFIX + list(arguments), cwd=repository,
        env=environment, check=True, capture_output=True, timeout=10,
    )
    return result.stdout.decode().strip()


class Fixture:
    def __init__(self, directory):
        self.root = directory / "repository"
        self.root.mkdir()
        git(self.root, "init", "--quiet")
        self.sources = {
            capture.BUILDER: b"// Synthetic builder bytes; never executed.\n",
            capture.LOCKFILE: b"lockfileVersion: '9.0'\n",
            capture.LIBRARY: b"export const library = 'synthetic';\n",
            ENTRY: b"export const entry = true;\n",
            STYLE: b".synthetic { color: blue; }\n",
        }
        for name, data in self.sources.items():
            self.write(name, data)
        self.write(".gitignore", b"/extensions/dist/\n")
        self.renderers = {"renderer.mjs": b"/* synthetic renderer */\n", "renderer.css": b".synthetic{}\n"}
        self.artifact = {
            "format": "tadazz-first-party-application-renderer",
            "files": [],
            "source": [
                {"path": name, "sha256": capture.sha(self.sources[name])}
                for name in (capture.LIBRARY, ENTRY, STYLE)
            ] + [{
                "path": "../synthetic-build/node_modules/example/index.js",
                "sha256": capture.sha(b"dependency bytes are not independently verified"),
            }],
            "resources": [],
            "toolchain": {
                "node": "v26.0.0",
                "lockfileSha256": capture.sha(self.sources[capture.LOCKFILE]),
                "buildScriptSha256": capture.sha(self.sources[capture.BUILDER]),
            },
        }
        self.registry = {
            "id": "tadazz-native-application",
            "version": "1.0.0",
            "librarySourceSha256": capture.sha(self.sources[capture.LIBRARY]),
            "sourceThemes": [
                {"id": "synthetic-" + str(index), "version": "1.0.0", "rendererId": renderer}
                for index, renderer in enumerate(sorted(capture.RENDERERS))
            ],
        }
        self.mode = "verify-manifest"
        self.changed = False
        self.refresh()
        git(self.root, "add", "--", ".")
        git(self.root, "commit", "--quiet", "-m", "Synthetic custody fixture")
        self.candidate = git(self.root, "rev-parse", "HEAD")
        self.original_pin = self.raw["application-preview-build.json"]

    def write(self, relative, data):
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def refresh(self):
        files = [
            {"name": name, "bytes": len(data), "sha256": capture.sha(data)}
            for name, data in self.renderers.items()
        ]
        self.artifact["files"] = copy.deepcopy(files)
        artifact_raw = encoded(self.artifact)
        registry_raw = encoded(self.registry)
        manifest = {
            "format": "tadazz-application-preview-build", "available": True,
            "files": copy.deepcopy(files),
            "pins": [
                {
                    "portVersion": 3, "identityRuleVersion": 2,
                    "registry": {"id": self.registry["id"], "version": self.registry["version"]},
                    "registrySha256": capture.sha(encoded(self.registry, pretty=False)),
                    "renderer": {"id": theme["rendererId"], "version": "1.0.0"},
                    "rendererBuildSha256": capture.sha(encoded(self.artifact, pretty=False)),
                }
                for theme in self.registry["sourceThemes"]
            ],
        }
        manifest_raw = encoded(manifest) + b"\n"
        verification = {
            "format": "tadazz-application-preview-verification",
            "mode": self.mode,
            "verifiedManifest": self.mode == "verify-manifest",
            "manifestSha256": capture.sha(manifest_raw),
            "artifactSha256": capture.sha(artifact_raw),
            "registrySha256": capture.sha(registry_raw),
            "files": copy.deepcopy(files),
            "inputFiles": len(self.artifact["source"]),
            "generatedSourceChanged": self.changed,
            "liveAuthorityInputs": [],
            "productionChanged": False,
        }
        self.raw = {
            "application-preview-build.json": manifest_raw,
            "artifact.json": artifact_raw,
            "registry.json": registry_raw,
            "verification.json": encoded(verification),
            **self.renderers,
        }
        self.flush()

    def flush(self):
        for name, data in self.raw.items():
            self.write(capture.RAW_PATHS[name], data)

    def edit_verification(self, field, value):
        verification = json.loads(self.raw["verification.json"])
        verification[field] = value
        self.raw["verification.json"] = encoded(verification)
        self.flush()

    def generated(self):
        self.mode = "generate-manifest"
        self.changed = True

    def mutate_json(self, name, transform, *, refresh_hash=True):
        value = json.loads(self.raw[name])
        transform(value)
        self.raw[name] = encoded(value) + (b"\n" if name == "application-preview-build.json" else b"")
        if refresh_hash and name in ("artifact.json", "registry.json", "application-preview-build.json"):
            field = {
                "artifact.json": "artifactSha256",
                "registry.json": "registrySha256",
                "application-preview-build.json": "manifestSha256",
            }[name]
            verification = json.loads(self.raw["verification.json"])
            verification[field] = capture.sha(self.raw[name])
            self.raw["verification.json"] = encoded(verification)
        self.flush()


class FakeDocker(capture.Executor):
    """Only models the documented command boundary; it is not Docker evidence."""

    def __init__(self, fixture):
        self.fixture = fixture
        self.calls = []
        self.exists = False
        self.name = None
        self.nonce = None
        self.revision = fixture.candidate
        self.volumes = None
        self.omit_config_volumes = False
        self.fail_copy_number = None
        self.copy_count = 0
        self.member_kind = None
        self.extra_member = False
        self.bad_member_name = None
        self.bad_owner = False
        self.running = False
        self.fail_remove = False
        self.fail_absence = False
        self.create_failure_after_creation = False
        self.corrupt_tar = False
        self.pax = None

    def result(self, value=b"", code=0):
        if isinstance(value, dict):
            value = encoded(value)
        elif isinstance(value, str):
            value = value.encode()
        return capture.CommandResult(code, value, b"synthetic-command-error" if code else b"")

    def command(self, arguments, **options):
        if arguments[0] != "docker":
            return super().command(arguments, **options)
        self.calls.append(list(arguments))
        command = arguments[1:]
        if command[:2] == ["image", "inspect"]:
            template = command[command.index("--format") + 1]
            # Reproduce the actual de42 Docker CLI boundary recorded in all three
            # sealed CI receipts. This adapter does not execute Go templates.
            if self.omit_config_volumes and ".Config.Volumes" in template:
                return capture.CommandResult(
                    1, b"\n",
                    b'template parsing error: map has no entry for key "Volumes"\n',
                )
            return self.result({
                "Id": FAKE_IMAGE, "Revision": self.revision, "Volumes": self.volumes,
                "Os": "linux", "Architecture": "amd64",
            })
        if command[0] == "create":
            self.exists = True
            self.name = command[command.index("--name") + 1]
            for index, item in enumerate(command):
                if item == "--label" and command[index + 1].startswith(capture.LABEL + "="):
                    self.nonce = command[index + 1].split("=", 1)[1]
            return self.result(FAKE_CONTAINER + "\n", code=1 if self.create_failure_after_creation else 0)
        if command[:2] == ["container", "inspect"]:
            if not self.exists:
                return self.result(code=1)
            return self.result({
                "Id": FAKE_CONTAINER, "Name": "/" + self.name, "Image": FAKE_IMAGE,
                "State": {
                    "Status": "running" if self.running else "created",
                    "Running": self.running, "Pid": 1234 if self.running else 0,
                },
                "ReadonlyRootfs": True, "NetworkMode": "none", "Mounts": [],
                "Capture": "another-owner" if self.bad_owner else self.nonce,
                "Candidate": self.fixture.candidate,
            })
        if command[0] == "cp":
            self.copy_count += 1
            if self.copy_count == self.fail_copy_number:
                options["target"].write_bytes(b"")
                return self.result(code=1)
            source = command[1].split(":", 1)[1]
            relative = source.removeprefix(capture.IMAGE_ROOT + "/")
            name = next(key for key, value in capture.RAW_PATHS.items() if value == relative)
            archive_bytes = io.BytesIO()
            with tarfile.open(fileobj=archive_bytes, mode="w", format=tarfile.PAX_FORMAT) as archive:
                member = tarfile.TarInfo(self.bad_member_name or name)
                data = self.fixture.raw[name]
                member.size = len(data)
                if self.member_kind is not None:
                    member.type = self.member_kind
                    member.linkname = "../../outside"
                    member.size = 0
                if self.pax is not None:
                    member.pax_headers = self.pax
                archive.addfile(member, io.BytesIO(data) if member.isfile() else None)
                if self.extra_member:
                    second = tarfile.TarInfo("unexpected")
                    second.size = 1
                    archive.addfile(second, io.BytesIO(b"x"))
            data = archive_bytes.getvalue()
            if self.corrupt_tar:
                data = data[:600]
            require_limit = options["limit"]
            if len(data) > require_limit:
                raise capture.CaptureError("command-output-limit")
            with capture.exclusive_file(options["target"]) as target:
                target.write(data)
            return self.result()
        if command[:2] == ["container", "rm"]:
            if self.fail_remove:
                return self.result(code=1)
            self.exists = False
            return self.result(FAKE_CONTAINER + "\n")
        if command[:2] == ["container", "ls"]:
            if self.fail_absence:
                return self.result(code=1)
            return self.result((FAKE_CONTAINER + "\n") if self.exists else b"")
        raise AssertionError("Undeclared Docker operation: " + repr(command))


class PreviewCustodyControls(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tql-preview-custody-synthetic-")
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        self.fixture = Fixture(self.base)
        self.output_counter = 0

    def run_capture(self, *, candidate=None, docker=None, image=None):
        self.output_counter += 1
        destination = self.base / ("capture-" + str(self.output_counter))
        result = capture.capture(
            self.fixture.root,
            candidate or self.fixture.candidate,
            destination,
            image=image,
            executor=docker,
        )
        self.assertEqual(json.loads((destination / "receipt.json").read_text()), result)
        self.assertEqual((destination.stat().st_mode & 0o777), 0o700)
        self.assertEqual(((destination / "receipt.json").stat().st_mode & 0o777), 0o600)
        return result, destination

    def assert_error(self, code, **options):
        result, destination = self.run_capture(**options)
        self.assertEqual(result["status"], "ERROR")
        self.assertTrue(any(code in error["code"] for error in result["errors"]), result["errors"])
        self.assertFalse(result["scope"]["strictStagingAdmission"])
        return result, destination

    def test_local_six_originals_commit_binding_and_private_modes(self):
        result, destination = self.run_capture()
        self.assertEqual(result["status"], "COMPLETE", result["errors"])
        self.assertEqual(len(result["files"]), 6)
        self.assertEqual(result["headBefore"], self.fixture.candidate)
        self.assertEqual(result["headAfter"], self.fixture.candidate)
        self.assertEqual(result["validation"]["source"]["firstPartyInputsVerified"], 3)
        self.assertEqual(result["validation"]["source"]["dependencyInputLabelsPreserved"], 1)
        self.assertFalse(result["validation"]["source"]["dependencyPayloadsIndependentlyVerified"])
        self.assertEqual(result["captureTool"]["sha256"], capture.sha(Path(capture.__file__).read_bytes()))
        self.assertEqual(result["captureTool"]["version"], 1)
        self.assertTrue(result["gitBatchCleanup"]["complete"])
        for name, expected in self.fixture.raw.items():
            path = destination / "raw" / name
            self.assertEqual(path.read_bytes(), expected)
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)

    def test_generation_keeps_distinct_original_commit_pin_without_stage_admission(self):
        self.fixture.generated()
        self.fixture.artifact["source"][-1]["path"] = "../another-host/node_modules/example/index.js"
        self.fixture.refresh()
        result, _ = self.run_capture()
        self.assertEqual(result["status"], "COMPLETE", result["errors"])
        self.assertEqual(result["committedManifest"]["sha256"], capture.sha(self.fixture.original_pin))
        self.assertFalse(result["validation"]["matchesCommittedManifest"])
        self.assertEqual(result["validation"]["qualification"], "generation-evidence-only")
        self.assertFalse(result["validation"]["strictStagingAdmission"])
        self.assertFalse(result["validation"]["independentReproductionExecuted"])

    def test_unchanged_generation_is_still_generation_only(self):
        self.fixture.mode = "generate-manifest"
        self.fixture.refresh()
        result, _ = self.run_capture()
        self.assertEqual(result["status"], "COMPLETE", result["errors"])
        self.assertTrue(result["validation"]["matchesCommittedManifest"])
        self.assertEqual(result["validation"]["qualification"], "generation-evidence-only")

    def test_unknown_verification_mode_rejected(self):
        self.fixture.edit_verification("mode", "verify-success")
        self.assert_error("verification-mode")

    def test_generation_cannot_claim_verified_manifest(self):
        self.fixture.mode = "generate-manifest"
        self.fixture.refresh()
        self.fixture.edit_verification("verifiedManifest", True)
        self.assert_error("verification-mode-flags")

    def test_strict_mode_cannot_claim_generated_source_changed(self):
        self.fixture.edit_verification("generatedSourceChanged", True)
        self.assert_error("strict-manifest-baseline")

    def test_strict_mode_requires_exact_committed_manifest(self):
        self.fixture.artifact["source"][-1]["path"] = "../other-host/node_modules/example/index.js"
        self.fixture.refresh()
        self.assert_error("strict-manifest-baseline")

    def test_raw_artifact_tamper_rejected(self):
        self.fixture.raw["artifact.json"] += b" "
        self.fixture.flush()
        self.assert_error("verification-raw-hash-mismatch")

    def test_renderer_tamper_rejected(self):
        self.fixture.write(capture.RAW_PATHS["renderer.mjs"], b"changed renderer")
        self.assert_error("renderer-file-mismatch")

    def test_wrong_compact_pin_rejected_even_with_updated_raw_manifest_hash(self):
        self.fixture.mutate_json(
            "application-preview-build.json",
            lambda value: value["pins"][0].update(rendererBuildSha256="0" * 64),
        )
        self.fixture.mode = "generate-manifest"
        self.fixture.edit_verification("mode", "generate-manifest")
        self.fixture.edit_verification("verifiedManifest", False)
        self.assert_error("three-canonical-pins-mismatch")

    def test_pretty_whitespace_is_preserved_raw_but_compacts_to_original_pin(self):
        self.fixture.raw["artifact.json"] = b"\n\t" + self.fixture.raw["artifact.json"] + b"\n"
        self.fixture.edit_verification("artifactSha256", capture.sha(self.fixture.raw["artifact.json"]))
        result, destination = self.run_capture()
        self.assertEqual(result["status"], "COMPLETE", result["errors"])
        self.assertEqual((destination / "raw" / "artifact.json").read_bytes(), self.fixture.raw["artifact.json"])

    def test_missing_renderer_retains_closed_partial_files_and_failure_receipt(self):
        (self.fixture.root / capture.RAW_PATHS["renderer.css"]).unlink()
        result, destination = self.assert_error("No such file")
        self.assertEqual(len(result["files"]), 5)
        self.assertEqual(len(list((destination / "raw").iterdir())), 5)

    def test_source_leaf_symlink_rejected(self):
        path = self.fixture.root / capture.RAW_PATHS["renderer.mjs"]
        path.unlink()
        outside = self.base / "outside"
        outside.write_bytes(self.fixture.renderers["renderer.mjs"])
        path.symlink_to(outside)
        self.assert_error("Too many levels")

    def test_source_parent_symlink_rejected(self):
        path = self.fixture.root / "extensions/dist"
        moved = self.fixture.root / "elsewhere"
        path.rename(moved)
        path.symlink_to(moved, target_is_directory=True)
        self.assert_error("Not a directory")

    def test_existing_output_is_never_overwritten(self):
        destination = self.base / "already-present"
        destination.mkdir()
        marker = destination / "receipt.json"
        marker.write_bytes(b"original")
        with self.assertRaises(FileExistsError):
            capture.capture(self.fixture.root, self.fixture.candidate, destination)
        self.assertEqual(marker.read_bytes(), b"original")

    def test_first_party_traversal_rejected_without_reading_target(self):
        self.fixture.generated()
        self.fixture.artifact["source"][0]["path"] = "../outside.ts"
        self.fixture.refresh()
        self.assert_error("path-traversal")

    def test_duplicate_input_rejected(self):
        self.fixture.generated()
        self.fixture.artifact["source"].append(copy.deepcopy(self.fixture.artifact["source"][0]))
        self.fixture.refresh()
        self.assert_error("source-entry-duplicate-or-hash")

    def test_candidate_style_inventory_omission_rejected(self):
        self.fixture.generated()
        self.fixture.artifact["source"] = [
            row for row in self.fixture.artifact["source"] if row["path"] != STYLE
        ]
        self.fixture.refresh()
        self.assert_error("candidate-style-input-omitted")

    def test_input_count_mismatch_rejected(self):
        self.fixture.edit_verification("inputFiles", 100)
        self.assert_error("input-inventory-count")

    def test_builder_hash_is_bound_to_candidate_blob(self):
        self.fixture.generated()
        self.fixture.artifact["toolchain"]["buildScriptSha256"] = "0" * 64
        self.fixture.refresh()
        self.assert_error("candidate-source-hash-mismatch")

    def test_lock_hash_is_bound_to_candidate_blob(self):
        self.fixture.generated()
        self.fixture.artifact["toolchain"]["lockfileSha256"] = "0" * 64
        self.fixture.refresh()
        self.assert_error("candidate-source-hash-mismatch")

    def test_declared_first_party_hash_cannot_replace_committed_bytes(self):
        self.fixture.generated()
        self.fixture.artifact["source"][0]["sha256"] = "0" * 64
        self.fixture.refresh()
        self.assert_error("candidate-source-hash-mismatch")

    def test_dirty_working_source_rejected_with_head_and_artifact_unchanged(self):
        self.fixture.write(ENTRY, b"export const entry = false;\n")
        self.assert_error("working-source-hash-mismatch")

    def test_uncommitted_declared_source_rejected(self):
        self.fixture.generated()
        self.fixture.artifact["source"].append({"path": "packages/common/src/new.json", "sha256": capture.sha(b"{}")})
        self.fixture.write("packages/common/src/new.json", b"{}")
        self.fixture.refresh()
        self.assert_error("first-party-input-not-committed")

    def test_candidate_must_equal_actual_git_head(self):
        self.assert_error("candidate-head-mismatch", candidate="0" * 40)

    def test_real_head_change_during_verification_rejected(self):
        original = capture.GitSnapshot.verify_source
        def verify_then_commit(snapshot, artifact, registry):
            result = original(snapshot, artifact, registry)
            git(snapshot.repository, "commit", "--quiet", "--allow-empty", "-m", "Synthetic head move")
            return result
        with patch.object(capture.GitSnapshot, "verify_source", verify_then_commit):
            self.assert_error("candidate-head-changed")

    def test_late_source_change_after_hashing_rejected(self):
        original = capture.GitSnapshot.verify_source
        def verify_then_mutate(snapshot, artifact, registry):
            result = original(snapshot, artifact, registry)
            self.fixture.write(ENTRY, b"export const entry = false;\n")
            return result
        with patch.object(capture.GitSnapshot, "verify_source", verify_then_mutate):
            self.assert_error("working-source-changed-after-verification")

    def test_untracked_style_source_rejected_even_if_ignored(self):
        self.fixture.write("extensions/src/new.ts", b"export const newValue = 1;\n")
        with (self.fixture.root / ".git/info/exclude").open("a") as target:
            target.write("extensions/src/new.ts\n")
        self.assert_error("uncommitted-style-input")

    def test_working_first_party_symlink_rejected(self):
        path = self.fixture.root / ENTRY
        path.unlink()
        outside = self.base / "entry"
        outside.write_bytes(self.fixture.sources[ENTRY])
        path.symlink_to(outside)
        self.assert_error("Too many levels")

    def test_file_limit_is_enforced_before_payload_read(self):
        with patch.dict(capture.RAW_LIMITS, {"renderer.mjs": 3}):
            self.assert_error("file-size-limit")

    def test_image_mode_copies_exactly_six_and_never_starts_a_container(self):
        docker = FakeDocker(self.fixture)
        result, destination = self.run_capture(docker=docker, image=FAKE_IMAGE)
        self.assertEqual(result["status"], "COMPLETE", result["errors"])
        self.assertEqual(result["imageCapture"]["copyCommands"], 6)
        self.assertTrue(result["cleanup"]["complete"])
        self.assertFalse(docker.exists)
        self.assertEqual(len([call for call in docker.calls if call[1] == "cp"]), 6)
        self.assertFalse(any(call[1] in ("run", "start", "exec", "kill", "stop") for call in docker.calls))
        create = next(call for call in docker.calls if call[1] == "create")
        self.assertIn("--read-only", create)
        self.assertEqual(create[create.index("--network") + 1], "none")
        for name, data in self.fixture.raw.items():
            self.assertEqual((destination / "raw" / name).read_bytes(), data)

    def test_image_with_omitted_optional_volumes_captures_six_originals(self):
        docker = FakeDocker(self.fixture)
        docker.omit_config_volumes = True
        result, destination = self.run_capture(docker=docker, image=FAKE_IMAGE)
        self.assertEqual(result["status"], "COMPLETE", result["errors"])
        self.assertEqual(result["imageCapture"]["copyCommands"], 6)
        self.assertTrue(result["cleanup"]["complete"])
        self.assertFalse(docker.exists)
        for name, data in self.fixture.raw.items():
            self.assertEqual((destination / "raw" / name).read_bytes(), data)

    def test_explicit_null_and_empty_volume_maps_remain_valid(self):
        for volumes in (None, {}):
            with self.subTest(volumes=volumes):
                docker = FakeDocker(self.fixture)
                docker.volumes = volumes
                result, _ = self.run_capture(docker=docker, image=FAKE_IMAGE)
                self.assertEqual(result["status"], "COMPLETE", result["errors"])
                self.assertEqual(result["imageCapture"]["copyCommands"], 6)
                self.assertTrue(result["cleanup"]["complete"])
                self.assertFalse(docker.exists)

    def test_mutable_image_tag_rejected_before_docker_creation(self):
        docker = FakeDocker(self.fixture)
        self.assert_error("immutable-image-required", docker=docker, image="latest")
        self.assertEqual(docker.calls, [])

    def test_image_revision_mismatch_rejected_before_create(self):
        docker = FakeDocker(self.fixture)
        docker.revision = "0" * 40
        self.assert_error("image-candidate-mismatch", docker=docker, image=FAKE_IMAGE)
        self.assertFalse(any(call[1] == "create" for call in docker.calls))

    def test_declared_image_volume_rejected(self):
        docker = FakeDocker(self.fixture)
        docker.volumes = {"/cleanup": {}}
        self.assert_error("image-declared-volumes", docker=docker, image=FAKE_IMAGE)
        self.assertFalse(docker.exists)

    def test_wrong_container_owner_is_never_removed(self):
        docker = FakeDocker(self.fixture)
        docker.bad_owner = True
        result, _ = self.assert_error("container-ownership", docker=docker, image=FAKE_IMAGE)
        self.assertFalse(result["cleanup"]["complete"])
        self.assertTrue(docker.exists)
        self.assertFalse(any(call[1:3] == ["container", "rm"] for call in docker.calls))

    def test_started_container_is_rejected_without_kill_or_force_remove(self):
        docker = FakeDocker(self.fixture)
        docker.running = True
        result, _ = self.assert_error("container-not-never-started", docker=docker, image=FAKE_IMAGE)
        self.assertFalse(result["cleanup"]["complete"])
        self.assertFalse(any(call[1:3] == ["container", "rm"] for call in docker.calls))

    def test_copy_failure_retains_partial_and_removes_only_owned_container(self):
        docker = FakeDocker(self.fixture)
        docker.fail_copy_number = 3
        result, _ = self.assert_error("docker-copy-failed", docker=docker, image=FAKE_IMAGE)
        self.assertEqual(len(result["files"]), 2)
        self.assertEqual(len(result["imageCapture"]["failedTransfers"]), 1)
        self.assertFalse(result["imageCapture"]["failedTransfers"][0]["transferComplete"])
        self.assertTrue(result["cleanup"]["complete"])
        self.assertFalse(docker.exists)

    def test_tar_symlink_rejected(self):
        docker = FakeDocker(self.fixture)
        docker.member_kind = tarfile.SYMTYPE
        result, _ = self.assert_error("docker-copy-member", docker=docker, image=FAKE_IMAGE)
        self.assertTrue(result["cleanup"]["complete"])

    def test_tar_hardlink_rejected(self):
        docker = FakeDocker(self.fixture)
        docker.member_kind = tarfile.LNKTYPE
        self.assert_error("docker-copy-member", docker=docker, image=FAKE_IMAGE)

    def test_tar_path_traversal_rejected(self):
        docker = FakeDocker(self.fixture)
        docker.bad_member_name = "../outside"
        self.assert_error("docker-copy-member", docker=docker, image=FAKE_IMAGE)
        self.assertFalse((self.base / "outside").exists())

    def test_extra_tar_member_rejected(self):
        docker = FakeDocker(self.fixture)
        docker.extra_member = True
        self.assert_error("docker-copy-extra-member", docker=docker, image=FAKE_IMAGE)

    def test_truncated_tar_rejected_and_owned_container_cleaned(self):
        docker = FakeDocker(self.fixture)
        docker.corrupt_tar = True
        result, destination = self.assert_error("unexpected end", docker=docker, image=FAKE_IMAGE)
        self.assertTrue(result["cleanup"]["complete"])
        failed = result["imageCapture"]["failedTransfers"]
        self.assertEqual(len(failed), 1)
        retained = destination / failed[0]["name"]
        self.assertEqual(retained.stat().st_size, 600)
        self.assertEqual(retained.stat().st_mode & 0o777, 0o600)
        self.assertEqual(capture.sha(retained.read_bytes()), failed[0]["sha256"])
        self.assertFalse(failed[0]["transferComplete"])


    def test_safe_timestamp_pax_metadata_is_not_a_link_or_path_override(self):
        docker = FakeDocker(self.fixture)
        docker.pax = {"mtime": "1730000000.123456789"}
        result, _ = self.run_capture(docker=docker, image=FAKE_IMAGE)
        self.assertEqual(result["status"], "COMPLETE", result["errors"])

    def test_pax_path_override_rejected(self):
        docker = FakeDocker(self.fixture)
        docker.pax = {"path": "wrong-file"}
        self.assert_error("docker-copy-member", docker=docker, image=FAKE_IMAGE)

    def test_cleanup_failure_cannot_leave_complete_capture_status(self):
        docker = FakeDocker(self.fixture)
        docker.fail_remove = True
        result, _ = self.assert_error("container-remove-failed", docker=docker, image=FAKE_IMAGE)
        self.assertIn("validation", result)
        self.assertFalse(result["cleanup"]["complete"])

    def test_daemon_absence_query_failure_is_not_container_absence(self):
        docker = FakeDocker(self.fixture)
        docker.fail_absence = True
        result, _ = self.assert_error("container-absence-query-failed", docker=docker, image=FAKE_IMAGE)
        self.assertFalse(result["cleanup"]["complete"])

    def test_failed_create_receipt_recovers_only_its_labelled_created_container(self):
        docker = FakeDocker(self.fixture)
        docker.create_failure_after_creation = True
        result, _ = self.assert_error("container-create-failed", docker=docker, image=FAKE_IMAGE)
        self.assertTrue(result["cleanup"]["complete"])
        self.assertFalse(docker.exists)

    def test_duplicate_json_key_rejected(self):
        self.fixture.raw["verification.json"] = b'{"format":"x","format":"y"}'
        self.fixture.flush()
        self.assert_error("duplicate-json-key")

    def test_boolean_count_cannot_substitute_integer_inventory(self):
        self.fixture.edit_verification("inputFiles", True)
        self.assert_error("input-inventory-count")

    def test_live_authority_and_production_claims_are_rejected(self):
        self.fixture.edit_verification("productionChanged", True)
        self.assert_error("verification-authority")

    def test_tracked_candidate_input_is_not_exempted_by_node_modules_label(self):
        relative = "extensions/src/vendor/node_modules/owned.ts"
        self.fixture.write(relative, b"export const tracked = true;\n")
        git(self.fixture.root, "add", "--force", "--", relative)
        git(self.fixture.root, "commit", "--quiet", "-m", "Synthetic tracked input")
        self.fixture.candidate = git(self.fixture.root, "rev-parse", "HEAD")
        self.fixture.generated()
        self.fixture.artifact["source"].append({"path": relative, "sha256": "0" * 64})
        self.fixture.refresh()
        self.assert_error("candidate-source-hash-mismatch")

    def test_exited_command_leader_cannot_leave_child_holding_output_pipe(self):
        pid_file = self.base / "synthetic-child-pid.json"
        program = (
            "import json,os,sys,time\n"
            "child=os.fork()\n"
            "if child==0:\n"
            " time.sleep(30)\n"
            " os._exit(0)\n"
            "with open(sys.argv[1],'x') as f:\n"
            " json.dump({'parent':os.getpid(),'child':child},f)\n"
            "os._exit(0)\n"
        )
        executor = capture.Executor()
        child = None
        try:
            with self.assertRaisesRegex(capture.CaptureError, "command-timeout"):
                executor.command([sys.executable, "-B", "-c", program, str(pid_file)], timeout=0.3)
            pids = json.loads(pid_file.read_text())
            child = pids["child"]
            record = executor.command_receipts[-1]
            cleanup = record["cleanup"]
            self.assertEqual(cleanup["leaderExitBeforeCleanup"], 0)
            self.assertEqual(cleanup["parentReturnCode"], 0)
            self.assertTrue(cleanup["parentReaped"])
            self.assertIn(child, cleanup["activeMembersBefore"])
            self.assertTrue(cleanup["killGroupSent"])
            self.assertEqual(cleanup["activeMembersAfter"], [])
            self.assertTrue(cleanup["complete"])
            path = Path("/proc") / str(child) / "stat"
            if path.exists():
                raw = path.read_bytes()
                state = raw[raw.rfind(b")") + 2:].split()[0]
                self.assertIn(state, (b"Z", b"X"), "The actual child still executes after the group cleanup")
                self.assertFalse(cleanup["noResidualProcessIdsObserved"])
            self.assertEqual(record["status"], "ERROR")
        finally:
            # Independent test-fixture cleanup also covers a deliberately broken
            # implementation, without ever targeting an application/provider.
            if child is None and pid_file.exists():
                child = json.loads(pid_file.read_text())["child"]
            if child is not None:
                path = Path("/proc") / str(child) / "stat"
                if path.exists():
                    raw = path.read_bytes()
                    fields = raw[raw.rfind(b")") + 2:].split()
                    if int(fields[2]) == json.loads(pid_file.read_text())["parent"]:
                        try:
                            os.kill(child, signal.SIGKILL)
                        except ProcessLookupError:
                            pass


    def test_compaction_keeps_string_spaces_escapes_unicode_and_number_bytes(self):
        # Use a separate valid JSON specimen with intentional representation.
        raw = '{"text": "inside  space \\" quote", "escape": "\\\\n", "number": 1.0, "he": "שלום"}'.encode()
        expected = '{"text":"inside  space \\" quote","escape":"\\\\n","number":1.0,"he":"שלום"}'.encode()
        self.assertEqual(capture.compact_builder_json(raw), expected)


if __name__ == "__main__":
    unittest.main()
