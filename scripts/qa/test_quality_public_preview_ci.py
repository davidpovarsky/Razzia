"""Synthetic false-positive controls. No application, browser or provider runs."""

import copy
import json
import os
from pathlib import Path
import struct
import subprocess
import re
import sys
import tempfile
import unittest
from unittest import mock
import zlib

import capture_application_preview as custody
import ci_public_previews as producer
import quality_public_preview_ci as quality
from test_quality_preview_custody import Fixture as CustodyFixture


REPOSITORY = Path(__file__).resolve().parents[2]
CANDIDATE = "a" * 40


def encode(value):
    return (json.dumps(value, indent=2) + "\n").encode()


def png(index):
    def chunk(kind, body):
        return (struct.pack(">I", len(body)) + kind + body
                + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF))

    pixels = (b"\x00" + bytes((index, 20, 40)) * 1440) * 1000
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", 1440, 1000, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(pixels))
            + chunk(b"IEND", b""))


PNG_FIXTURES = tuple(png(index) for index in range(len(quality.IDS)))


def painted_target():
    return {
        "connected": True, "chainComplete": True, "presented": True,
        "bounds": {"x": 10, "y": 10, "width": 200, "height": 40},
        "viewportIntersection": {"width": 200, "height": 40}, "opacityProduct": 1,
        "ancestry": [
            {"tag": "H2", "display": "block", "visibility": "visible", "opacity": 1,
             "shadowHostBoundary": True},
            {"tag": "HTML", "display": "block", "visibility": "visible", "opacity": 1,
             "shadowHostBoundary": False},
        ],
    }


def paint_receipt(row, voting=False):
    family = row["id"] == "family-mixup"
    expected = {
        "cardKey": "synthetic-first-" + row["id"], "question": row["firstQuestion"],
        "answerCount": 2, "timerRequiredInVoting": True,
        "themeId": quality.PAINT_THEMES[row["id"]],
        "themeVersion": "1.1.0" if family else "1.0.0",
        "engine": "tadazz-original-stage" if family else "tadazz-classic-stage",
        "originalFamily": quality.PAINT_THEMES[row["id"]] if family else None,
        "opacityFloor": 0.01,
    }
    initial = {
        "sampledAt": 10001, "visibilityState": "visible", "ready": "true",
        "phase": "voting" if voting else "question", "chapter": "1",
        "themeId": expected["themeId"], "engine": expected["engine"], "root": painted_target(),
        "nativeCount": 1, "nativeQuestionKey": expected["cardKey"], "nativeScene": "question",
        "nativeFamily": expected["originalFamily"],
        "nativeVersion": expected["themeVersion"] if family else None,
        "heading": [{**painted_target(), "text": expected["question"]}],
        "choices": [{**painted_target(), "index": str(index)} for index in range(2)] if voting else [],
        "timerFrames": [painted_target()] if voting else [],
        "timerDigits": [{**painted_target(), "text": "00:20"}] if voting else [],
        "timerDigitsOwnedByFrame": voting, "animationCount": 1,
        "animations": [{"playState": "running", "currentTime": 1}],
    }
    final = copy.deepcopy(initial)
    final["sampledAt"] = 10002
    return {
        "schema": quality.PAINT_SCHEMA, "id": row["id"], "status": "COMPOSED_FOREGROUND_READY",
        "expected": expected, "readinessMs": 15000, "startedAt": 10000, "deadlineAt": 25000,
        "finishedAt": 10003, "elapsedMs": 3, "sampleCount": 1, "initial": initial, "final": final,
        "nativeClockMutated": False, "animationSeekOrFinish": False, "actualRasterPaintClaim": False,
        "votingPaint": "COMPOSED_FOREGROUND_READY" if voting else "NOT_RUN",
    }


def result():
    report = {
        "at": "2026-12-07T00:00:01.000Z", "origin": quality.ORIGIN, "browser": "synthetic-1",
        "evidenceType": "real-browser-original-application-original-api",
        "scenarios": [{
            "id": identifier, "status": "PASS", "errors": [], "failures": [],
            "publicPayload": {"status": 200, "sha256": "b" * 64},
            "revision": "c" * 64, "questionCount": 1, "openedNative": True,
            "initialPhase": "opening", "firstQuestion": "Synthetic question " + identifier,
            "phase": "question", "images": [], "closed": True, "elapsedMs": 1000,
        } for identifier in quality.IDS],
    }
    for row in report["scenarios"]:
        row["firstQuestionPaint"] = paint_receipt(row)
    return report


class ResultControls(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tql-public-preview-result-control-")
        self.directory = Path(self.temporary.name)
        self.report = result()
        (self.directory / "public-preview-results.json").write_bytes(encode(self.report))
        for identifier, image in zip(quality.IDS, PNG_FIXTURES, strict=True):
            (self.directory / ("preview-" + identifier + ".png")).write_bytes(image)

    def tearDown(self):
        self.temporary.cleanup()

    def verify(self):
        return quality.verify_results(self.report, "chromium", self.directory)

    def rejected(self):
        with self.assertRaises((ValueError, RuntimeError, TypeError, KeyError)):
            self.verify()

    def test_synthetic_original_eleven_contract_qualifies_metadata_only(self):
        verified = self.verify()
        self.assertEqual(verified["actualCases"], 11)
        self.assertEqual(verified["traceEvidence"], "NOT_CAPTURED_BY_ORIGINAL_RUNNER")

    def test_missing_original_identity_is_rejected(self):
        self.report["scenarios"].pop()
        self.rejected()

    def test_duplicate_identity_cannot_replace_an_original(self):
        self.report["scenarios"][-1]["id"] = quality.IDS[0]
        self.rejected()

    def test_reordered_or_subset_matrix_is_rejected(self):
        self.report["scenarios"].reverse()
        self.rejected()

    def test_actual_failed_big12_is_not_counted_as_pass(self):
        self.report["scenarios"][6]["status"] = "FAIL"
        self.rejected()

    def test_not_run_is_not_counted_as_pass(self):
        self.report["scenarios"][6]["status"] = "NOT_RUN"
        self.rejected()

    def test_retained_error_cannot_be_relabeled_pass(self):
        self.report["scenarios"][6]["error"] = "Preview playback could not continue"
        self.rejected()

    def test_native_readiness_is_required(self):
        self.report["scenarios"][6]["openedNative"] = False
        self.rejected()

    def test_original_close_is_required(self):
        self.report["scenarios"][6]["closed"] = False
        self.rejected()

    def test_first_authored_question_is_required(self):
        self.report["scenarios"][6]["firstQuestion"] = ""
        self.rejected()

    def test_real_public_source_response_is_required(self):
        self.report["scenarios"][6]["publicPayload"]["status"] = 404
        self.rejected()

    def test_public_source_digest_is_required(self):
        self.report["scenarios"][6]["publicPayload"]["sha256"] = "missing"
        self.rejected()

    def test_immutable_source_revision_is_required(self):
        self.report["scenarios"][6]["revision"] = None
        self.rejected()

    def test_page_error_rejects_the_journey(self):
        self.report["scenarios"][6]["errors"] = ["React rejected object child"]
        self.rejected()

    def test_renderer_resource_failure_is_rejected(self):
        self.report["scenarios"][6]["failures"] = [
            {"url": quality.ORIGIN + "/tadazz-application-runtime/renderer.mjs", "status": 404},
        ]
        self.rejected()

    def test_original_optional_branding_exception_is_preserved(self):
        self.report["scenarios"][6]["failures"] = [
            {"url": quality.ORIGIN + "/branding/theme.json", "status": 404},
        ]
        self.verify()

    def test_failed_visible_image_is_rejected(self):
        self.report["scenarios"][6]["images"] = [{"src": "/test.png", "complete": True, "width": 0}]
        self.rejected()

    def test_text_only_question_retains_original_empty_image_contract(self):
        self.assertEqual(self.report["scenarios"][6]["images"], [])
        self.verify()

    def test_missing_screenshot_is_rejected(self):
        (self.directory / "preview-the-big-12.png").unlink()
        self.rejected()

    def test_failed_or_reused_output_cannot_mix_with_passed_results(self):
        (self.directory / "preview-the-big-12-failure.png").write_bytes(PNG_FIXTURES[0])
        self.rejected()

    def test_corrupt_png_crc_is_rejected(self):
        path = self.directory / "preview-the-big-12.png"
        content = bytearray(path.read_bytes())
        content[29] ^= 1
        path.write_bytes(content)
        self.rejected()

    def test_screenshot_symlink_is_rejected(self):
        path = self.directory / "preview-the-big-12.png"
        path.unlink()
        path.symlink_to(self.directory / "preview-story.png")
        self.rejected()

    def test_production_origin_cannot_be_admitted_as_isolated_ci(self):
        self.report["origin"] = "https://tadazz.com"
        self.rejected()

    def test_invalid_report_time_is_rejected(self):
        self.report["at"] = "Z"
        self.rejected()

    def test_nan_duration_is_rejected(self):
        self.report["scenarios"][6]["elapsedMs"] = float("nan")
        self.rejected()

    def test_missing_paint_proof_cannot_reuse_old_visibility_only_pass(self):
        self.report["scenarios"][0].pop("firstQuestionPaint")
        self.rejected()

    def test_paint_failure_or_retained_error_cannot_be_relabeled_pass(self):
        paint = self.report["scenarios"][0]["firstQuestionPaint"]
        paint["error"] = "Original opacity guard rejected the scene"
        self.rejected()

    def test_ready_flag_does_not_override_zero_opacity_measurement(self):
        target = self.report["scenarios"][0]["firstQuestionPaint"]["final"]["heading"][0]
        target["ancestry"][0]["opacity"] = 0
        target["opacityProduct"] = 0
        self.rejected()

    def test_individually_positive_ancestors_do_not_override_low_product(self):
        target = self.report["scenarios"][0]["firstQuestionPaint"]["final"]["heading"][0]
        target["ancestry"][0]["opacity"] = 0.02
        target["ancestry"][1]["opacity"] = 0.02
        target["opacityProduct"] = 0.0004
        self.rejected()

    def test_forged_opacity_product_and_truncated_chain_are_rejected(self):
        target = self.report["scenarios"][0]["firstQuestionPaint"]["final"]["heading"][0]
        target["opacityProduct"] = 0.5
        self.rejected()
        target["opacityProduct"] = 1
        target["ancestry"].pop()
        self.rejected()

    def test_collapsed_or_detached_heading_is_not_admitted(self):
        target = self.report["scenarios"][0]["firstQuestionPaint"]["final"]["heading"][0]
        target["ancestry"][0]["visibility"] = "collapse"
        self.rejected()
        target["ancestry"][0]["visibility"] = "visible"
        target["connected"] = False
        self.rejected()

    def test_false_viewport_intersection_is_not_admitted(self):
        target = self.report["scenarios"][0]["firstQuestionPaint"]["final"]["heading"][0]
        target["bounds"]["x"] = 1600
        self.rejected()

    def test_duplicate_heading_or_native_stage_is_rejected(self):
        final = self.report["scenarios"][0]["firstQuestionPaint"]["final"]
        final["heading"].append(copy.deepcopy(final["heading"][0]))
        self.rejected()
        final["heading"].pop()
        final["nativeCount"] = 2
        self.rejected()

    def test_wrong_authored_text_or_question_key_is_rejected(self):
        paint = self.report["scenarios"][0]["firstQuestionPaint"]
        paint["final"]["heading"][0]["text"] = "Unrelated heading"
        self.rejected()
        paint["final"]["heading"][0]["text"] = paint["expected"]["question"]
        paint["final"]["nativeQuestionKey"] = "other-card"
        self.rejected()

    def test_initially_unmounted_native_surface_can_paint_in_the_same_checkpoint(self):
        row = self.report["scenarios"][0]
        for voting in (False, True):
            row["firstQuestionPaint"] = paint_receipt(row, voting=voting)
            paint = row["firstQuestionPaint"]
            paint["initial"].update(phase="question", nativeCount=0, nativeQuestionKey=None,
                                    heading=[], choices=[], timerFrames=[], timerDigits=[])
            self.verify()
            paint["final"]["chapter"] = "2"
            self.rejected()
            paint["final"]["chapter"] = paint["initial"]["chapter"]
            paint["final"]["nativeQuestionKey"] = "another-card"
            self.rejected()

    def test_conflicting_or_ambiguous_initial_identity_is_not_delayed_mount(self):
        paint = self.report["scenarios"][0]["firstQuestionPaint"]
        for count, key in ((1, "another-card"), (1, None),
                           (2, paint["expected"]["cardKey"]), (0, paint["expected"]["cardKey"]),
                           (False, None)):
            paint["initial"].update(nativeCount=count, nativeQuestionKey=key)
            self.rejected()
        paint["initial"]["nativeCount"] = 0
        paint["initial"].pop("nativeQuestionKey")
        self.rejected()

    def test_unrelated_chapter_or_backwards_phase_is_rejected(self):
        paint = self.report["scenarios"][0]["firstQuestionPaint"]
        paint["final"]["chapter"] = "2"
        self.rejected()
        paint["final"]["chapter"] = "1"
        paint["initial"]["phase"] = "voting"
        self.rejected()

    def test_shared_readiness_budget_cannot_be_extended(self):
        paint = self.report["scenarios"][0]["firstQuestionPaint"]
        paint["readinessMs"] = 20000
        self.rejected()
        paint["readinessMs"] = 15000
        paint["deadlineAt"] += 1
        self.rejected()

    def test_late_sample_cannot_claim_readiness_within_original_budget(self):
        paint = self.report["scenarios"][0]["firstQuestionPaint"]
        paint["final"]["sampledAt"] = 25001
        paint["finishedAt"] = 25002
        paint["elapsedMs"] = 15002
        self.rejected()

    def test_clock_seek_or_raster_claim_is_rejected(self):
        paint = self.report["scenarios"][0]["firstQuestionPaint"]
        paint["animationSeekOrFinish"] = True
        self.rejected()
        paint["animationSeekOrFinish"] = False
        paint["actualRasterPaintClaim"] = True
        self.rejected()

    def test_question_only_cannot_claim_positive_voting_acceptance(self):
        self.report["scenarios"][0]["firstQuestionPaint"]["votingPaint"] = "COMPOSED_FOREGROUND_READY"
        self.rejected()

    def test_actual_voting_shape_with_two_authored_answers_qualifies_metadata_only(self):
        row = self.report["scenarios"][0]
        row["firstQuestionPaint"] = paint_receipt(row, voting=True)
        verified = self.verify()
        self.assertEqual(verified["firstQuestionPaint"][0]["votingPaint"], "COMPOSED_FOREGROUND_READY")

    def test_voting_requires_all_authored_cards_without_visibility_filtering(self):
        row = self.report["scenarios"][0]
        row["firstQuestionPaint"] = paint_receipt(row, voting=True)
        row["firstQuestionPaint"]["final"]["choices"].pop()
        self.rejected()

    def test_voting_timer_requires_one_frame_and_one_contained_digits(self):
        row = self.report["scenarios"][0]
        for change in ("missing", "duplicate", "outside"):
            row["firstQuestionPaint"] = paint_receipt(row, voting=True)
            final = row["firstQuestionPaint"]["final"]
            if change == "missing":
                final["timerDigits"] = []
            elif change == "duplicate":
                final["timerFrames"].append(painted_target())
            else:
                final["timerDigitsOwnedByFrame"] = False
            self.rejected()

    def test_voting_timer_itself_must_be_painted(self):
        row = self.report["scenarios"][0]
        row["firstQuestionPaint"] = paint_receipt(row, voting=True)
        row["firstQuestionPaint"]["final"]["timerDigits"][0]["presented"] = False
        self.rejected()

    def test_unreviewed_theme_revision_or_engine_is_not_a_fallback(self):
        paint = self.report["scenarios"][0]["firstQuestionPaint"]
        paint["expected"]["themeVersion"] = "9.0.0"
        self.rejected()
        paint["expected"]["themeVersion"] = "1.0.0"
        paint["final"]["engine"] = "razzia-native-stage"
        self.rejected()

    def test_school_revision_requires_its_explicit_original_family_contract(self):
        row = self.report["scenarios"][7]
        paint = row["firstQuestionPaint"]
        paint["expected"].update(themeVersion="1.1.0", engine="tadazz-original-stage",
                                 originalFamily="school-files")
        self.rejected()
        for snapshot in (paint["initial"], paint["final"]):
            snapshot.update(engine="tadazz-original-stage", nativeFamily="school-files",
                            nativeVersion="1.1.0")
        self.verify()
        paint["final"]["nativeVersion"] = "1.0.0"
        self.rejected()


class ClassicCoverRevisionControls(unittest.TestCase):
    identifiers = ("perfect-pair", "birthday-spotlight", "through-the-years", "the-big-12")

    def row(self, identifier, voting=True):
        row = {"id": identifier, "firstQuestion": "Synthetic authored question"}
        row["firstQuestionPaint"] = paint_receipt(row, voting=voting)
        row["firstQuestionPaint"]["expected"]["themeVersion"] = "1.1.0"
        return row

    def test_four_reviewed_cover_revisions_retain_classic_question_and_voting_paint(self):
        for identifier in self.identifiers:
            for voting in (False, True):
                with self.subTest(identifier=identifier, voting=voting):
                    row = self.row(identifier, voting)
                    actual = quality.verify_first_question_paint(row)
                    self.assertEqual(actual, {
                        "id": identifier, "phase": "voting" if voting else "question", "chapter": "1",
                        "firstQuestionPaint": "COMPOSED_FOREGROUND_READY",
                        "votingPaint": "COMPOSED_FOREGROUND_READY" if voting else "NOT_RUN",
                        "actualRasterPaintClaim": False,
                    })

    def test_published_native_first_question_identity(self):
        for identifier, version, key, question in (
            ("story", "1.2.0", "hero", "Our story needs a hero. Who will it be?"),
            ("time-travellers", "1.1.0", "pyramids", "Which ancient civilization built the pyramids at Giza?"),
            ("around-the-world", "1.1.0", "continent", "On which continent is Kenya?"),
            ("number-quest", "1.1.1", "number-quest-addition", "What is 48 + 27?"),
        ):
            row = {"id": identifier, "firstQuestion": question}
            paint = row["firstQuestionPaint"] = paint_receipt(row)
            paint["expected"].update(themeVersion=version, cardKey=key, answerCount=4)
            for stage in ("initial", "final"):
                paint[stage]["nativeQuestionKey"] = key
            quality.verify_first_question_paint(row)
            paint["expected"]["cardKey"] = "other"
            with self.assertRaisesRegex(ValueError, "no reviewed native paint contract"):
                quality.verify_first_question_paint(row)

    def test_reviewed_covers_reject_other_versions(self):
        for identifier in self.identifiers:
            for version in ("0.9.0", "1.1.1", "1.2.0", "2.0.0", "1.1.0 "):
                with self.subTest(identifier=identifier, version=version):
                    row = self.row(identifier)
                    row["firstQuestionPaint"]["expected"]["themeVersion"] = version
                    with self.assertRaisesRegex(ValueError, "^Public theme has no reviewed native paint contract$"):
                        quality.verify_first_question_paint(row)

    def test_cover_allowlist_does_not_admit_unreviewed_classic_revisions(self):
        for identifier in ("great-guessoff", "story", "number-quest", "time-travellers", "around-the-world"):
            with self.subTest(identifier=identifier):
                with self.assertRaisesRegex(ValueError, "^Public theme has no reviewed native paint contract$"):
                    quality.verify_first_question_paint(self.row(identifier))

    def test_reviewed_covers_require_classic_engine_and_absent_original_family(self):
        for identifier in self.identifiers:
            for section, field, value, error in (
                ("expected", "engine", "tadazz-original-stage", "Public theme has no reviewed native paint contract"),
                ("expected", "originalFamily", identifier, "Public theme has no reviewed native paint contract"),
                ("final", "engine", "tadazz-original-stage", "Wrong or unready native stage"),
                ("final", "nativeFamily", identifier, "Wrong or unready native stage"),
                ("final", "nativeVersion", "1.1.0", "Wrong or unready native stage"),
            ):
                with self.subTest(identifier=identifier, section=section, field=field):
                    row = self.row(identifier)
                    row["firstQuestionPaint"][section][field] = value
                    with self.assertRaisesRegex(ValueError, "^" + error + "$"):
                        quality.verify_first_question_paint(row)


class PaintSourceControls(unittest.TestCase):
    def test_exact_additive_projection_preserves_all_original_runner_bytes(self):
        projected = quality.original_runner_projection((REPOSITORY / quality.RUNNER).read_bytes())
        self.assertEqual(quality.hashlib.sha256(projected).hexdigest(), quality.ORIGINAL_RUNNER_SHA256)

    def test_removing_original_image_or_close_oracle_is_rejected(self):
        source = (REPOSITORY / quality.RUNNER).read_bytes()
        for before, after in ((b"img.complete && img.naturalWidth > 0", b"true"),
                              (b'getByRole("button", { name: "Close", exact: true })',
                               b'getByRole("button", { name: "Next", exact: true })')):
            self.assertIn(before, source)
            with self.assertRaises(ValueError):
                quality.original_runner_projection(source.replace(before, after, 1))

    def test_code_inside_addition_markers_cannot_hide_arbitrary_changes(self):
        source = (REPOSITORY / quality.RUNNER).read_bytes()
        changed = source.replace(b"await requireFirstQuestionPaint(stage, item.firstQuestionPaint, expect)",
                                 b"void requireFirstQuestionPaint(stage, item.firstQuestionPaint, expect)")
        with self.assertRaises(ValueError):
            quality.original_runner_projection(changed)

    def test_original_heading_five_second_cap_cannot_be_widened(self):
        source = (REPOSITORY / quality.RUNNER).read_bytes()
        before = b"remainingFirstQuestionBudget(item.firstQuestionPaint, 5000)"
        self.assertEqual(source.count(before), 1)
        with self.assertRaises(ValueError):
            quality.original_runner_projection(source.replace(
                before, b"remainingFirstQuestionBudget(item.firstQuestionPaint, 15000)", 1))

    def test_existing_bounded_ci_control_command_executes_real_node_paint_controls(self):
        completed = subprocess.run(
            ["node", "--test", "--test-reporter=tap", str(REPOSITORY / quality.PAINT_CONTROLS)],
            cwd=REPOSITORY, capture_output=True, timeout=30, check=False,
        )
        self.assertLessEqual(len(completed.stdout) + len(completed.stderr), 256 * 1024)
        output = completed.stdout.decode("utf-8")
        self.assertEqual(completed.returncode, 0, output + completed.stderr.decode("utf-8"))
        total = re.search(r"^# tests (\d+)$", output, re.MULTILINE)
        self.assertIsNotNone(total)
        self.assertGreaterEqual(int(total.group(1)), 35)
        for field in ("fail", "cancelled", "skipped", "todo"):
            self.assertRegex(output, rf"(?m)^# {field} 0$")
        sys.stdout.write("Synthetic native-paint Node controls; no browser execution.\n" + output)


def server_receipt(repository, dist, web_exit=0):
    loader = repository / "packages/socket/node_modules/tsx/dist/loader.mjs"
    cleanup = {
        role: {"started": True, "pid": pid, "exit": 0, "forced": False, "groupAbsent": True,
               "leaderRunningBeforeStop": True, "groupActiveBeforeStop": True,
               "requestedSignal": "SIGTERM", "signalSent": True}
        for role, pid in (("api", 31001), ("web", 31002))
    }
    cleanup["web"]["exit"] = web_exit
    return {
        "schema": quality.SCHEMA, "candidate": CANDIDATE, "state": "COMPLETED",
        "authMode": {"accountsEnabled": False, "socialProviders": []},
        "publicPreviewEnvironment": {
            "TADAZZ_INLINE_GAME_PREVIEW_ENABLED": "true",
            "TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED": "true",
        },
        "portsClosed": {"3000": True, "3001": True}, "sourceUnchanged": True,
        "configOwned": True, "configArchived": True, "cleanup": cleanup,
        "browserExits": {"chromium": 0, "webkit": 0},
        "commands": {
            "api": ["node", "--import", str(loader), "extensions/qa/site-fixture-server.ts"],
            "web": ["node", "node_modules/vite/bin/vite.js", "preview", "--port", "3000",
                    "--strictPort", "--host", "127.0.0.1", "--configLoader", "runner",
                    "--outDir", str(dist)],
        },
        "launches": {
            role: {"pid": pid, "processGroup": pid, "startNewSession": True,
                   "cwd": str(repository if role == "api" else repository / "packages/web")}
            for role, pid in (("api", 31001), ("web", 31002))
        },
    }


class CleanupControls(unittest.TestCase):
    def setUp(self):
        self.repository = Path("/synthetic/repository")
        self.dist = self.repository / "work/quality-lab/public-preview-runtime/dist"
        self.receipt = server_receipt(self.repository, self.dist)

    def verify(self):
        quality.verify_servers(self.receipt, self.repository, CANDIDATE, self.dist)

    def rejected(self):
        with self.assertRaises((ValueError, RuntimeError, TypeError, KeyError)):
            self.verify()

    def test_original_zero_exit_metadata_qualifies(self):
        self.verify()

    def test_owned_requested_vite143_metadata_qualifies(self):
        self.receipt["cleanup"]["web"]["exit"] = 143
        self.verify()

    def test_owned_requested_vite_negative15_metadata_qualifies(self):
        self.receipt["cleanup"]["web"]["exit"] = -15
        self.verify()

    def test_vite143_without_successful_signal_is_rejected(self):
        self.receipt["cleanup"]["web"].update(exit=143, signalSent=False)
        self.rejected()

    def test_vite143_with_wrong_signal_is_rejected(self):
        self.receipt["cleanup"]["web"].update(exit=143, requestedSignal="SIGINT")
        self.rejected()

    def test_forced_cleanup_cannot_be_admitted(self):
        self.receipt["cleanup"]["web"]["forced"] = True
        self.rejected()

    def test_live_process_group_cannot_be_admitted(self):
        self.receipt["cleanup"]["api"]["groupAbsent"] = False
        self.rejected()

    def test_open_port_cannot_be_admitted(self):
        self.receipt["portsClosed"]["3000"] = False
        self.rejected()

    def test_api143_is_not_normalized_to_success(self):
        self.receipt["cleanup"]["api"]["exit"] = 143
        self.rejected()

    def test_wrong_zero_exit_web_command_is_rejected(self):
        self.receipt["commands"]["web"] = ["node", "different-server.js"]
        self.rejected()

    def test_wrong_owned_group_identity_is_rejected(self):
        self.receipt["launches"]["api"]["processGroup"] = 123
        self.rejected()

    def test_missing_config_archive_is_rejected(self):
        self.receipt["configArchived"] = False
        self.rejected()

    def test_original_browser_failure_is_not_erased_by_server_cleanup(self):
        self.receipt["browserExits"]["webkit"] = 1
        self.rejected()

    def test_missing_backend_environment_evidence_is_rejected(self):
        del self.receipt["publicPreviewEnvironment"]
        self.rejected()

    def test_missing_backend_inline_flag_is_rejected(self):
        del self.receipt["publicPreviewEnvironment"]["TADAZZ_INLINE_GAME_PREVIEW_ENABLED"]
        self.rejected()

    def test_missing_public_catalogue_flag_is_rejected(self):
        del self.receipt["publicPreviewEnvironment"]["TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED"]
        self.rejected()

    def test_disabled_backend_inline_flag_is_rejected(self):
        self.receipt["publicPreviewEnvironment"]["TADAZZ_INLINE_GAME_PREVIEW_ENABLED"] = "false"
        self.rejected()

    def test_disabled_public_catalogue_flag_is_rejected(self):
        self.receipt["publicPreviewEnvironment"]["TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED"] = "false"
        self.rejected()

    def test_frontend_flag_does_not_replace_backend_admission(self):
        self.receipt["publicPreviewEnvironment"] = {"VITE_TADAZZ_INLINE_GAME_PREVIEW": "true"}
        self.rejected()


class LaunchEnvironmentControls(unittest.TestCase):
    """Inspect the real producer launch arguments; no subprocess or HTTP runs."""

    def capture_api_environment(self, supplied):
        with tempfile.TemporaryDirectory(prefix="tql-public-preview-launch-control-") as temporary:
            repository = Path(temporary) / "repository"
            evidence = Path(temporary) / "private-evidence"
            evidence.mkdir()
            loader = repository / "packages/socket/node_modules/tsx/dist/loader.mjs"
            loader.parent.mkdir(parents=True)
            loader.write_text("/* synthetic non-executed loader */\n")
            (repository / "packages/e2e").mkdir(parents=True)
            seen = []

            def record_without_starting(command, **kwargs):
                seen.append((command, kwargs))
                raise RuntimeError("Synthetic inspection stops before the original API starts")

            with (
                mock.patch.object(producer, "REPOSITORY", repository),
                mock.patch.object(producer.subprocess, "Popen", side_effect=record_without_starting),
                mock.patch.object(producer, "stop_owned", return_value={"started": False}),
                mock.patch.object(producer, "port_closed", return_value=True),
                mock.patch.object(producer, "source_stable"),
            ):
                receipt = producer.run_browsers(evidence, repository / "dist", supplied, CANDIDATE, {})
            self.assertEqual(len(seen), 1)
            self.assertEqual(seen[0][0], ["node", "--import", str(loader), "extensions/qa/site-fixture-server.ts"])
            self.assertEqual(receipt["state"], "ERROR")
            self.assertEqual(receipt["error"], "Synthetic inspection stops before the original API starts")
            self.assertTrue(receipt["configArchived"])
            self.assertFalse((repository / "packages/e2e/.config").exists())
            self.assertNotIn("browserExits", receipt)
            return seen[0][1]["env"], receipt

    def test_producer_api_launch_sets_required_backend_flags_after_clean_environment(self):
        supplied = producer.clean_environment()
        self.assertNotIn("TADAZZ_INLINE_GAME_PREVIEW_ENABLED", supplied)
        self.assertNotIn("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", supplied)
        actual, receipt = self.capture_api_environment(supplied)
        self.assertEqual(actual.get("TADAZZ_INLINE_GAME_PREVIEW_ENABLED"), "true")
        self.assertEqual(actual.get("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED"), "true")
        self.assertEqual(receipt["publicPreviewEnvironment"], {
            "TADAZZ_INLINE_GAME_PREVIEW_ENABLED": "true",
            "TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED": "true",
        })
        self.assertEqual(actual["TADAZZ_ACCOUNTS_ENABLED"], "false")
        self.assertEqual(actual["GAME_SPEED"], "1")

    def test_owned_server_flags_override_disabled_incoming_values(self):
        supplied = {**producer.clean_environment(),
                    "TADAZZ_INLINE_GAME_PREVIEW_ENABLED": "false",
                    "TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED": "false"}
        actual, _ = self.capture_api_environment(supplied)
        self.assertEqual(actual.get("TADAZZ_INLINE_GAME_PREVIEW_ENABLED"), "true")
        self.assertEqual(actual.get("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED"), "true")
        self.assertEqual(supplied["TADAZZ_INLINE_GAME_PREVIEW_ENABLED"], "false")
        self.assertEqual(supplied["TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED"], "false")


class InlineCssProducerControls(unittest.TestCase):
    """Exercise the real producer ordering without launching any subprocess."""

    def capture_until_build(self, guard_changes=None):
        with tempfile.TemporaryDirectory(prefix="tql-inline-css-producer-control-") as temporary:
            repository = Path(temporary)
            evidence = repository / "work/quality-lab/public-previews"
            manifest = repository / custody.MANIFEST
            manifest.parent.mkdir(parents=True)
            original = b'{"synthetic":"unchanged"}\n'
            manifest.write_bytes(original)
            seen = []

            def inspect_without_launching(name, command, cwd, env, directory, output, seconds):
                seen.append({
                    "name": name, "command": command, "cwd": str(cwd),
                    "directory": str(directory), "evidence": str(output), "seconds": seconds,
                })
                if name == "preview-build":
                    raise RuntimeError("Synthetic control stops before any build")
                receipt = {
                    "state": "COMPLETED", "exit": 0,
                    "cleanup": {"forced": False, "groupAbsent": True},
                }
                if name == "native-inline-css-controls":
                    receipt.update(guard_changes or {})
                return receipt

            with (
                mock.patch.object(producer, "REPOSITORY", repository),
                mock.patch.object(sys, "argv", [
                    "ci_public_previews.py", "--revision", CANDIDATE,
                    "--evidence", str(evidence),
                ]),
                mock.patch.object(producer.signal, "signal"),
                mock.patch.object(producer.os, "umask"),
                mock.patch.object(producer, "budget"),
                mock.patch.object(producer, "source_hashes", return_value={}),
                mock.patch.object(producer, "candidate_bytes"),
                mock.patch.object(producer, "first_party_roots"),
                mock.patch.object(producer, "clean_environment", return_value={}),
                mock.patch.object(producer, "read_toolchain", return_value={"node": "v26.synthetic"}),
                mock.patch.object(producer, "git", return_value=(CANDIDATE + "\n").encode()),
                mock.patch.object(producer, "run_command", side_effect=inspect_without_launching),
                mock.patch("builtins.print"),
            ):
                exit_code = producer.main()
            receipt = json.loads((evidence / "run.json").read_bytes())
            self.assertEqual(exit_code, 1)
            self.assertEqual(receipt["state"], "ERROR")
            self.assertTrue(receipt["manifestRestored"])
            self.assertEqual(manifest.read_bytes(), original)
            return seen, receipt, str(repository), str(evidence)

    def test_inline_css_guard_runs_after_assets_and_before_original_build(self):
        seen, receipt, repository, evidence = self.capture_until_build()
        self.assertEqual([row["name"] for row in seen], [
            "verifier-controls", "original-assets", "native-inline-css-controls", "preview-build",
        ])
        self.assertEqual(seen[2], {
            "name": "native-inline-css-controls",
            "command": ["node", "--test", "extensions/qa/native-preview-inline-css.test.mjs"],
            "cwd": repository, "directory": evidence, "evidence": evidence, "seconds": 20,
        })
        self.assertEqual(receipt["error"], "Synthetic control stops before any build")

    def test_failed_inline_css_guard_prevents_original_build(self):
        seen, receipt, _, _ = self.capture_until_build({"state": "ERROR", "exit": 1})
        self.assertEqual([row["name"] for row in seen], [
            "verifier-controls", "original-assets", "native-inline-css-controls",
        ])
        self.assertEqual(receipt["error"], "Native inline CSS controls failed")

    def test_zero_exit_inline_css_guard_without_cleanup_prevents_original_build(self):
        seen, receipt, _, _ = self.capture_until_build({
            "cleanup": {"forced": False, "groupAbsent": False},
        })
        self.assertNotIn("preview-build", [row["name"] for row in seen])
        self.assertEqual(receipt["error"], "Native inline CSS controls failed")


def local_git(repository, *args):
    return subprocess.run(
        ["git", "-c", "gc.auto=0", "-c", "maintenance.auto=false",
         "-c", "protocol.allow=never", *args],
        cwd=repository, env={**os.environ, "GIT_NO_LAZY_FETCH": "1",
                            "GIT_AUTHOR_NAME": "Synthetic preview control",
                            "GIT_AUTHOR_EMAIL": "qa@example.invalid",
                            "GIT_COMMITTER_NAME": "Synthetic preview control",
                            "GIT_COMMITTER_EMAIL": "qa@example.invalid"},
        capture_output=True, check=True, timeout=10,
    ).stdout


class SourceControls(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tql-public-preview-source-control-")
        self.repository = Path(self.temporary.name)
        local_git(self.repository, "init", "--quiet")
        for name in quality.SOURCE_PATHS:
            path = self.repository / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes((REPOSITORY / quality.RUNNER).read_bytes()
                             if name == quality.RUNNER else b"Synthetic source; not executed.\n")
        self.omitted = self.repository / "extensions/src/imported-outside-receipt.ts"
        self.omitted.write_text("export const synthetic = true;\n")
        self.pin = self.repository / custody.MANIFEST
        self.pin.parent.mkdir(parents=True, exist_ok=True)
        self.pin.write_text('{"synthetic":true}\n')
        local_git(self.repository, "add", ".")
        local_git(self.repository, "commit", "--quiet", "-m", "Synthetic committed source")
        self.candidate = local_git(self.repository, "rev-parse", "HEAD").decode().strip()
        self.hashes = quality.source_hashes(self.repository)

    def tearDown(self):
        self.temporary.cleanup()

    def verify(self):
        return quality.candidate_bytes(self.repository, self.candidate, self.hashes)

    def test_actual_temporary_git_head_and_committed_bytes_are_bound(self):
        self.assertEqual(self.verify(), self.hashes)

    def test_tracked_import_outside_explicit_vector_is_still_checked(self):
        self.verify()
        self.omitted.write_text("export const synthetic = false;\n")
        with self.assertRaises(subprocess.CalledProcessError):
            self.verify()

    def test_generation_pin_must_be_restored_before_final_admission(self):
        self.pin.write_text('{"synthetic":"generated"}\n')
        with self.assertRaises(subprocess.CalledProcessError):
            self.verify()

    def test_wrong_actual_candidate_is_rejected(self):
        with self.assertRaises((ValueError, RuntimeError)):
            quality.candidate_bytes(self.repository, "f" * 40, self.hashes)

    def test_runner_oracle_body_cannot_be_replaced(self):
        (self.repository / quality.RUNNER).write_text("process.exit(0)\n")
        with self.assertRaises((ValueError, RuntimeError)):
            quality.source_hashes(self.repository)

    def test_inline_css_loader_and_controls_are_required_source_bindings(self):
        for name in (
            "extensions/qa/native-preview-inline-css.mjs",
            "extensions/qa/native-preview-inline-css.test.mjs",
        ):
            with self.subTest(source=name):
                self.assertIn(name, quality.SOURCE_PATHS)
                self.assertEqual(self.hashes[name], quality.sha256(self.repository / name))
                original = self.hashes.pop(name)
                try:
                    with self.assertRaisesRegex(ValueError, "Incomplete source vector"):
                        self.verify()
                finally:
                    self.hashes[name] = original

    def test_missing_required_source_binding_is_rejected(self):
        self.hashes.pop(quality.RUNNER)
        with self.assertRaises((ValueError, RuntimeError)):
            self.verify()

    def test_current_hash_vector_cannot_replace_committed_bytes(self):
        target = self.repository / "scripts/qa/ci_public_previews.py"
        target.write_text("Different source\n")
        self.hashes = quality.source_hashes(self.repository)
        with self.assertRaises(subprocess.CalledProcessError):
            self.verify()


class PreviewCustodyControls(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tql-public-preview-custody-control-")
        self.base = Path(self.temporary.name)
        self.fixture = CustodyFixture(self.base)
        self.fixture.generated()
        self.fixture.renderers["renderer.mjs"] = b"/* synthetic generated renderer; not executed */\n"
        self.fixture.refresh()
        self.directory = self.base / "capture"
        captured = custody.capture(self.fixture.root, self.fixture.candidate, self.directory)
        self.assertEqual(captured["status"], "COMPLETE")
        self.fixture.write(custody.MANIFEST, self.fixture.original_pin)
        self.helper_sha = quality.sha256(Path(custody.__file__))

    def tearDown(self):
        self.temporary.cleanup()

    def verify(self):
        return quality.verify_preview(self.directory, self.fixture.root,
                                      self.fixture.candidate, self.helper_sha)

    def edit_receipt(self, change):
        path = self.directory / "receipt.json"
        data = json.loads(path.read_bytes())
        change(data)
        path.write_bytes(encode(data))

    def test_synthetic_generated_bundle_remains_generation_only(self):
        raw, _ = self.verify()
        self.assertFalse(json.loads(raw["verification.json"])["verifiedManifest"])

    def test_missing_raw_renderer_is_rejected(self):
        (self.directory / "raw/renderer.mjs").unlink()
        with self.assertRaises((ValueError, RuntimeError, OSError)):
            self.verify()

    def test_tampered_raw_renderer_is_rejected(self):
        (self.directory / "raw/renderer.mjs").write_bytes(b"changed")
        with self.assertRaises((ValueError, RuntimeError)):
            self.verify()

    def test_generation_cannot_claim_strict_staging(self):
        self.edit_receipt(lambda d: d["scope"].update(strictStagingAdmission=True))
        with self.assertRaises((ValueError, RuntimeError)):
            self.verify()

    def test_capture_cleanup_failure_is_not_ignored(self):
        self.edit_receipt(lambda d: d["cleanup"].update(complete=False))
        with self.assertRaises((ValueError, RuntimeError)):
            self.verify()

    def test_wrong_committed_pin_is_rejected(self):
        self.edit_receipt(lambda d: d["committedManifest"].update(sha256="f" * 64))
        with self.assertRaises((ValueError, RuntimeError)):
            self.verify()

    def test_wrong_capture_helper_source_is_rejected(self):
        with self.assertRaises((ValueError, RuntimeError)):
            quality.verify_preview(self.directory, self.fixture.root,
                                   self.fixture.candidate, "f" * 64)


class CommandControls(unittest.TestCase):
    def setUp(self):
        self.cwd = Path("/synthetic/runner-cwd")
        self.command = ["node", "/synthetic/original-runner.mjs"]
        self.receipt = {
            "command": self.command[:], "cwd": str(self.cwd), "state": "COMPLETED", "exit": 0,
            "outerBoundSeconds": 600,
            "launch": {"pid": 32001, "processGroup": 32001,
                       "cwd": str(self.cwd), "startNewSession": True},
            "cleanup": {"started": True, "pid": 32001, "exit": 0,
                        "forced": False, "groupAbsent": True},
        }

    def verify(self):
        quality.verify_command(self.receipt, self.command, self.cwd, 600)

    def test_synthetic_closed_command_metadata_qualifies(self):
        self.verify()

    def test_nonzero_browser_exit_cannot_be_normalized(self):
        self.receipt["exit"] = 143
        with self.assertRaises((ValueError, RuntimeError)):
            self.verify()

    def test_inconsistent_cleanup_exit_is_rejected(self):
        self.receipt["cleanup"]["exit"] = -9
        with self.assertRaises((ValueError, RuntimeError)):
            self.verify()

    def test_original_private_cwd_is_required(self):
        self.receipt["cwd"] = "/synthetic/repository/extensions"
        with self.assertRaises((ValueError, RuntimeError)):
            self.verify()

    def test_missing_original_process_launch_is_rejected(self):
        self.receipt.pop("launch")
        with self.assertRaises(ValueError):
            self.verify()

    def test_missing_cleanup_pid_is_rejected(self):
        self.receipt["cleanup"].pop("pid")
        with self.assertRaises(ValueError):
            self.verify()

    def test_wrong_cleanup_pid_is_rejected(self):
        self.receipt["cleanup"]["pid"] = 32002
        with self.assertRaises(ValueError):
            self.verify()

    def test_wrong_original_process_group_is_rejected(self):
        self.receipt["launch"]["processGroup"] = 32002
        with self.assertRaises(ValueError):
            self.verify()

    def test_command_without_owned_new_session_is_rejected(self):
        self.receipt["launch"]["startNewSession"] = False
        with self.assertRaises(ValueError):
            self.verify()

    def test_changed_outer_browser_bound_is_rejected(self):
        self.receipt["outerBoundSeconds"] = 1200
        with self.assertRaises(ValueError):
            self.verify()


class PreflightControls(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tql-public-preview-preflight-control-")
        self.evidence = Path(self.temporary.name)
        self.repository = Path("/synthetic/repository")
        self.python = sys.executable
        commands = (
            ("verifier-controls", [self.python, "-m", "unittest", "discover", "-s",
                                   "scripts/qa", "-p", "test_quality_public_preview_ci.py", "-v"], 90),
            ("original-assets", [self.python, "scripts/qa/quality_original_assets.py", "--output",
                                 str(self.evidence / "original-assets.json")], 30),
            ("native-inline-css-controls",
             ["node", "--test", "extensions/qa/native-preview-inline-css.test.mjs"], 20),
            ("preview-build", ["node", "extensions/qa/build-application-preview.mjs"], 360),
            ("preview-capture", [self.python, "scripts/qa/capture_application_preview.py",
                                 "--repo-root", str(self.repository), "--candidate", CANDIDATE,
                                 "--output", str(self.evidence / "preview-provenance")], 90),
        )
        for index, (name, command, seconds) in enumerate(commands):
            pid = 33001 + index
            receipt = {
                "command": command, "cwd": str(self.repository), "state": "COMPLETED", "exit": 0,
                "outerBoundSeconds": seconds,
                "launch": {"pid": pid, "processGroup": pid, "cwd": str(self.repository),
                           "startNewSession": True},
                "cleanup": {"started": True, "pid": pid, "exit": 0, "forced": False,
                            "groupAbsent": True},
            }
            (self.evidence / (name + "-command.json")).write_bytes(encode(receipt))

    def tearDown(self):
        self.temporary.cleanup()

    def verify(self):
        quality.verify_preflights(self.evidence, self.repository, CANDIDATE, self.python)

    def mutate(self, name, changes):
        path = self.evidence / (name + "-command.json")
        receipt = json.loads(path.read_bytes())
        receipt.update(changes)
        path.write_bytes(encode(receipt))

    def test_all_four_original_preflight_receipts_are_bound(self):
        self.verify()

    def test_additive_inline_css_preflight_receipt_qualifies(self):
        receipt = json.loads((self.evidence / "native-inline-css-controls-command.json").read_bytes())
        self.assertEqual(receipt["command"], [
            "node", "--test", "extensions/qa/native-preview-inline-css.test.mjs",
        ])
        self.assertEqual(receipt["outerBoundSeconds"], 20)
        self.verify()

    def test_missing_inline_css_preflight_receipt_is_rejected(self):
        (self.evidence / "native-inline-css-controls-command.json").unlink()
        with self.assertRaises((ValueError, OSError)):
            self.verify()

    def test_failed_inline_css_preflight_is_rejected(self):
        self.mutate("native-inline-css-controls", {"state": "ERROR", "exit": 1})
        with self.assertRaises(ValueError):
            self.verify()

    def test_wrong_inline_css_preflight_command_is_rejected(self):
        self.mutate("native-inline-css-controls", {
            "command": ["node", "--test", "extensions/qa/public-preview-paint.test.mjs"],
        })
        with self.assertRaises(ValueError):
            self.verify()

    def test_inline_css_preflight_twenty_second_bound_is_required(self):
        self.mutate("native-inline-css-controls", {"outerBoundSeconds": 21})
        with self.assertRaises(ValueError):
            self.verify()

    def test_inline_css_preflight_requires_its_owned_cleanup(self):
        self.mutate("native-inline-css-controls", {
            "cleanup": {"started": True, "pid": 33003, "exit": 0, "forced": False,
                        "groupAbsent": False},
        })
        with self.assertRaises(ValueError):
            self.verify()

    def test_missing_original_asset_preflight_receipt_is_rejected(self):
        (self.evidence / "original-assets-command.json").unlink()
        with self.assertRaises((ValueError, OSError)):
            self.verify()

    def test_failed_original_asset_preflight_is_rejected(self):
        self.mutate("original-assets", {"exit": 1})
        with self.assertRaises(ValueError):
            self.verify()

    def test_failed_original_preview_build_is_rejected(self):
        self.mutate("preview-build", {"state": "ERROR", "exit": 1})
        with self.assertRaises(ValueError):
            self.verify()

    def test_failed_original_preview_capture_is_rejected(self):
        self.mutate("preview-capture", {"exit": 1})
        with self.assertRaises(ValueError):
            self.verify()

    def test_failed_verifier_controls_cannot_be_replaced_by_scalar_zero(self):
        self.mutate("verifier-controls", {"exit": 1})
        with self.assertRaises(ValueError):
            self.verify()

    def test_each_preflight_outer_bound_is_preserved(self):
        for name in ("verifier-controls", "original-assets", "preview-build", "preview-capture"):
            with self.subTest(command=name):
                path = self.evidence / (name + "-command.json")
                before = path.read_bytes()
                self.mutate(name, {"outerBoundSeconds": 999})
                with self.assertRaises(ValueError):
                    self.verify()
                path.write_bytes(before)

    def test_python_executable_substitution_is_rejected(self):
        self.python = "/synthetic/another-python"
        with self.assertRaises(ValueError):
            self.verify()


class BuildInventoryControls(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tql-public-preview-build-control-")
        self.dist = Path(self.temporary.name)
        (self.dist / "index.html").write_text("<p>Synthetic inventory only</p>\n")

    def tearDown(self):
        self.temporary.cleanup()

    def test_synthetic_regular_build_inventory_records_exact_bytes(self):
        rows = quality.build_inventory(self.dist)
        self.assertEqual([row["path"] for row in rows], ["index.html"])
        self.assertEqual(rows[0]["sha256"], quality.sha256(self.dist / "index.html"))

    def test_symlink_directory_cannot_hide_uninventoried_files(self):
        (self.dist / "linked").symlink_to(self.dist, target_is_directory=True)
        with self.assertRaises(ValueError):
            quality.build_inventory(self.dist)

    def test_symlink_file_cannot_substitute_build_bytes(self):
        (self.dist / "linked.html").symlink_to(self.dist / "index.html")
        with self.assertRaises(ValueError):
            quality.build_inventory(self.dist)

    def test_sparse_oversize_build_is_rejected_before_hashing(self):
        with (self.dist / "oversize.bin").open("wb") as stream:
            stream.truncate(quality.MAX_BUILD_BYTES + 1)
        with self.assertRaises(ValueError):
            quality.build_inventory(self.dist)


class ManifestRestorationControls(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="tql-public-preview-restore-control-")
        self.repository = Path(self.temporary.name)
        self.path = self.repository / "generated-pin.json"
        self.original = b'{"synthetic":"committed"}\n'
        self.generated = b'{"synthetic":"generated"}\n'
        self.path.write_bytes(self.generated)

    def tearDown(self):
        self.temporary.cleanup()

    def test_only_observed_generated_pin_is_restored_exactly(self):
        with mock.patch.object(producer, "REPOSITORY", self.repository):
            producer.restore_manifest(self.path, self.original, self.generated, 0o644)
        self.assertEqual(self.path.read_bytes(), self.original)
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o644)

    def test_external_change_is_preserved_and_restoration_rejected(self):
        unexpected = b'{"synthetic":"other-owner"}\n'
        self.path.write_bytes(unexpected)
        with mock.patch.object(producer, "REPOSITORY", self.repository):
            with self.assertRaises(ValueError):
                producer.restore_manifest(self.path, self.original, self.generated, 0o644)
        self.assertEqual(self.path.read_bytes(), unexpected)


if __name__ == "__main__":
    unittest.main()
