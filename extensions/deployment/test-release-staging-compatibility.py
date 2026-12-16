#!/usr/bin/env python3
"""Release compatibility regression gates using synthetic immutable inputs only."""
import argparse
import copy
import importlib.util
import json
from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[2]


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


STAGE = load("release_stage_compatibility", "stage-mcp-site.py")
DEPLOY = load("release_deploy_compatibility", "deploy-mcp-site.py")
BASE = "sha256:" + "a" * 64
NGINX = """server {
    listen 3000;
    root /app/web;
    include /etc/nginx/tadazz/server.conf;
}
"""


class ReleaseCompatibilityTests(unittest.TestCase):
    def matrix(self):
        return {"checks": [
            {"label": "native-application-preview-build",
             "command": ["node", STAGE.NATIVE_APP_BUILDER, "--verify-manifest"]},
            {"label": "native-application-package",
             "command": ["env", "TADAZZ_REMOTE_QA=1", "node", STAGE.NATIVE_APP_PROBE]},
            {"label": "native-site-build",
             "command": ["env", "VITE_TADAZZ_INLINE_GAME_PREVIEW=true",
                         "VITE_TADAZZ_THEME_BUILDER_ENABLED=true", "node", "build-production-site.mjs"]},
        ]}

    def widget(self):
        return {
            "origin": STAGE.ORIGIN,
            "resourceUri": "ui://tadazz/full-show/v3.html",
            "mimeType": "text/html;profile=mcp-app",
            "csp": {"connectDomains": [STAGE.ORIGIN], "resourceDomains": [STAGE.ORIGIN],
                    "frameDomains": ["https://www.tadazz.com"], "baseUriDomains": [STAGE.ORIGIN]},
        }

    def test_explicit_immutable_base_accepts_current_reviewed_image(self):
        STAGE.verify_build_base({"Id": BASE, "Os": "linux", "Architecture": "arm64"}, BASE)

    def test_base_requires_immutable_identity_and_exact_platform(self):
        for pin in (None, "", "latest", "tadazz:current", "sha256:" + "a" * 63):
            with self.subTest(pin=pin), self.assertRaisesRegex(STAGE.GateError, "BASE_IMAGE_PIN_REQUIRED"):
                STAGE.verify_build_base({"Id": BASE, "Os": "linux", "Architecture": "arm64"}, pin)
        for change in ({"Id": "sha256:" + "b" * 64}, {"Os": "windows"}, {"Architecture": "amd64"}):
            with self.subTest(change=change), self.assertRaisesRegex(STAGE.GateError, "BASE_IMAGE_MISMATCH"):
                STAGE.verify_build_base({"Id": BASE, "Os": "linux", "Architecture": "arm64", **change}, BASE)

    def test_nginx_initial_and_already_qualified_inputs_are_idempotent(self):
        expected = NGINX.replace("server {", "server {\n    include /etc/nginx/tadazz/mcp-routes.conf;", 1)
        self.assertEqual(STAGE.qualified_nginx_config(NGINX), expected)
        self.assertEqual(STAGE.qualified_nginx_config(expected), expected)

    def test_nginx_rejects_changed_or_duplicated_include_and_shape(self):
        expected = STAGE.qualified_nginx_config(NGINX)
        include = "    include /etc/nginx/tadazz/mcp-routes.conf;"
        invalid = [
            expected.replace(include, include + "\n" + include),
            expected.replace("/etc/nginx/tadazz/mcp-routes.conf", "/unreviewed/mcp-routes.conf"),
            expected.replace(include, "  " + include),
            expected.replace("server {\n" + include, include + "\nserver {"),
            expected.replace("listen 3000;", "listen 3001;"),
            expected.replace("root /app/web;", "root /private;"),
            expected.replace("include /etc/nginx/tadazz/server.conf;", ""),
            expected + NGINX,
        ]
        for value in invalid:
            with self.subTest(value=value), self.assertRaisesRegex(STAGE.GateError, "BASE_NGINX_SHAPE_CHANGED"):
                STAGE.qualified_nginx_config(value)

    def test_current_widget_allows_only_the_exact_isolated_runtime(self):
        STAGE.verify_widget_resource_policy(self.widget())
        for domains in ([], [STAGE.ORIGIN], ["http://www.tadazz.com"],
                        ["https://*.tadazz.com"], ["https://www.tadazz.com/"],
                        ["https://www.tadazz.com", "https://foreign.example"]):
            candidate = self.widget()
            candidate["csp"]["frameDomains"] = domains
            with self.subTest(domains=domains), self.assertRaisesRegex(STAGE.GateError, "WIDGET_RESOURCE_POLICY_MISMATCH"):
                STAGE.verify_widget_resource_policy(candidate)

    def test_widget_still_rejects_expanded_resource_connect_and_base_domains(self):
        for field in ("connectDomains", "resourceDomains", "baseUriDomains"):
            candidate = self.widget()
            candidate["csp"][field].append("https://foreign.example")
            with self.subTest(field=field), self.assertRaisesRegex(STAGE.GateError, "WIDGET_RESOURCE_POLICY_MISMATCH"):
                STAGE.verify_widget_resource_policy(candidate)
        for field, value in (("origin", "https://foreign.example"), ("resourceUri", "ui://foreign/main"),
                             ("mimeType", "text/html")):
            candidate = {**self.widget(), field: value}
            with self.subTest(field=field), self.assertRaisesRegex(STAGE.GateError, "WIDGET_RESOURCE_POLICY_MISMATCH"):
                STAGE.verify_widget_resource_policy(candidate)

    def test_current_native_site_flags_require_exact_single_assignments(self):
        STAGE.verify_application_matrix(self.matrix())
        for name in ("VITE_TADAZZ_INLINE_GAME_PREVIEW", "VITE_TADAZZ_THEME_BUILDER_ENABLED"):
            for operation in ("missing", "false", "duplicate", "conflicting"):
                candidate = self.matrix()
                command = candidate["checks"][2]["command"]
                if operation == "missing":
                    command.remove(name + "=true")
                elif operation == "false":
                    command[command.index(name + "=true")] = name + "=false"
                else:
                    command.append(name + ("=true" if operation == "duplicate" else "=false"))
                with self.subTest(name=name, operation=operation), self.assertRaisesRegex(
                        STAGE.GateError, "NATIVE_APPLICATION_FLAGS_MISMATCH"):
                    STAGE.verify_application_matrix(candidate)

    def test_existing_backend_feature_activation_and_package_gates_stay_closed(self):
        for value in ("TADAZZ_THEME_INSTALLER_ENABLED=true", "TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED=true"):
            candidate = self.matrix()
            candidate["checks"][2]["command"].append(value)
            with self.subTest(value=value), self.assertRaisesRegex(STAGE.GateError, "NATIVE_APPLICATION_FLAGS_MISMATCH"):
                STAGE.verify_application_matrix(candidate)
        candidate = self.matrix()
        candidate["checks"][0]["command"].remove("--verify-manifest")
        with self.assertRaisesRegex(STAGE.GateError, "NATIVE_APPLICATION_GENERATION_NOT_QUALIFICATION"):
            STAGE.verify_application_matrix(candidate)

    def test_release_catalogue_exactly_matches_owner_curated_source(self):
        source = (ROOT / "extensions/src/core/show-library/public-demo-catalogue.ts").read_text()
        match = re.search(r"export const publishedGameIds = (\[[\s\S]*?\]) as const", source)
        self.assertIsNotNone(match)
        published = json.loads(re.sub(r",\s*\]", "]", match.group(1)))
        self.assertEqual(list(STAGE.PUBLIC_CATALOGUE_IDS), published)
        self.assertEqual(list(DEPLOY.PUBLIC_CATALOGUE_IDS), published)
        self.assertEqual(len(published), len(set(published)))
        self.assertEqual(STAGE.ORIGINAL_THEME_IDS, DEPLOY.ORIGINAL_THEME_IDS)
        # The two approved 1.1.0 games reuse original family IDs. The other
        # six IDs remain historical only, never public catalogue entries.
        restored = {"royal-quiz", "mystery-noir"}
        historical_only = {"neon-arcade", "retro-tv", "magic-storybook",
                           "crystal-future", "carnival-pop", "sports-arena"}
        self.assertEqual(set(STAGE.ORIGINAL_THEME_IDS), historical_only | restored)
        self.assertEqual(set(STAGE.ORIGINAL_THEME_IDS) & set(published), restored)
        self.assertFalse(historical_only & set(published))

    def test_public_catalogue_private_extra_omission_and_reordering_still_rejected(self):
        self.assertTrue(STAGE.self_test_public_preview_gate())
        self.assertTrue(DEPLOY.public_preview_self_tests())

    def test_stage_image_and_build_base_are_independent_explicit_pins(self):
        args = argparse.Namespace(revision="c" * 40, image_sha256="sha256:" + "d" * 64,
                                  expected_image="sha256:" + "e" * 64,
                                  expected_build_base_image=BASE)
        manifest = {"sourceSha": args.revision, "baseImage": BASE, "format": "tadazz-mcp-stage",
                    "version": 2, "imageId": args.image_sha256}
        DEPLOY.validate_stage_identity(args, manifest)
        for value in (None, "", "tadazz:latest"):
            changed = copy.copy(args)
            changed.expected_build_base_image = value
            with self.subTest(value=value), self.assertRaisesRegex(DEPLOY.GateError, "BUILD_BASE_PIN_REQUIRED"):
                DEPLOY.validate_stage_identity(changed, manifest)
        for field, value in (("baseImage", args.expected_image), ("baseImage", "sha256:" + "f" * 64),
                             ("sourceSha", "f" * 40)):
            with self.subTest(field=field, value=value), self.assertRaisesRegex(
                    DEPLOY.GateError, "STAGE_SOURCE_BASE_MISMATCH"):
                DEPLOY.validate_stage_identity(args, {**manifest, field: value})
        for field, value in (("imageId", args.expected_image), ("format", "foreign"), ("version", 1)):
            with self.subTest(field=field), self.assertRaisesRegex(DEPLOY.GateError, "STAGE_CANDIDATE_IMAGE_MISMATCH"):
                DEPLOY.validate_stage_identity(args, {**manifest, field: value})


if __name__ == "__main__":
    unittest.main()
