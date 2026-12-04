#!/usr/bin/env python3
"""Exercise the real Nginx include with isolated loopback HTTP fixtures.

Set NGINX_BINARY to an existing binary; no package or service is installed.
"""
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


ROOT = Path(__file__).resolve().parents[2]
BINARY = os.environ.get("NGINX_BINARY") or shutil.which("nginx")
BASE_CSP = "object-src 'none'; base-uri 'self'"

# The isolated HTTP upstream emits the real MCP adapter's declared headers.
# This fixture does not replace the release owner's actual-image qualification.
MCP_HTTP_SOURCE = (ROOT / "extensions/src/mcp-app/server/http.ts").read_text()
MCP_HEADER_BLOCK = re.search(r"const responseHeaders = \{([^}]+)\}", MCP_HTTP_SOURCE)
if MCP_HEADER_BLOCK is None:
    raise RuntimeError("Current MCP response header contract was not found")
MCP_METADATA_HEADERS = dict(re.findall(r'"([^"]+)": "([^"]+)"', MCP_HEADER_BLOCK.group(1)))
if MCP_METADATA_HEADERS.get("x-content-type-options") != "nosniff":
    raise RuntimeError("Current MCP nosniff contract changed")



class Upstream(BaseHTTPRequestHandler):
    def do_GET(self):
        consent = self.path in ("/api/oauth/consent", "/api/oauth/multiple", "/api/oauth/permissive", "/studio/oauth-consent")
        self.send_response(503 if self.path == "/api/failure" else 401 if self.path == "/api/accounts/me" else 200)
        self.send_header("Content-Type", "text/html" if consent or self.path == "/api/mcp/ui" else "application/json")
        if self.path == "/.well-known/oauth-protected-resource":
            for key, value in MCP_METADATA_HEADERS.items():
                self.send_header(key, value)
        if self.path == "/api/duplicate-nosniff":
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Content-Type-Options", "invalid")
        if consent:
            if self.path == "/api/oauth/multiple":
                self.send_header("Content-Security-Policy", "default-src 'self'")
            policy = "frame-ancestors 'self'" if self.path == "/api/oauth/permissive" else "frame-ancestors 'none'"
            self.send_header("Content-Security-Policy", policy)
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(b"<script>window.inlineWidget=true</script>" if self.path == "/api/mcp/ui" else b'{"status":"ok"}')

    do_HEAD = do_GET

    def log_message(self, *_args):
        pass


@unittest.skipUnless(BINARY, "Nginx binary is required for real header integration tests")
class PublicHeaders(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(prefix="tadazz-header-test-")
        cls.addClassCleanup(cls.temporary.cleanup)
        cls.prefix = Path(cls.temporary.name)
        cls.web = cls.prefix / "web"
        (cls.web / "assets").mkdir(parents=True)
        (cls.web / "index.html").write_text("<!doctype html><title>Fixture SPA</title>")
        (cls.web / "assets/app-abcdefgh.js").write_text("window.fixture=true")
        cls.catalog_types = {"html": "text/html", "css": "text/css", "js": "text/javascript",
                             "json": "application/json", "webp": "image/webp", "mp3": "audio/mpeg",
                             "wav": "audio/wav", "txt": "text/plain", "md": "text/plain"}
        for extension in cls.catalog_types:
            file = cls.web / ("tadazz-show/library/20261204/fixture." + extension)
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(("catalog-fixture-" + extension).encode())
        legacy = cls.web / "tadazz-show/music/platform/tadazz-production-intro-20261106.wav"
        legacy.parent.mkdir(parents=True, exist_ok=True)
        legacy.write_bytes(b"existing-wav-fixture")
        (cls.web / "outside.js").write_bytes(b"outside-js")
        (cls.web / "outside.wav").write_bytes(b"outside-wav")
        (cls.prefix / "config/branding").mkdir(parents=True)
        (cls.prefix / "config/branding/fixture.svg").write_text("<svg/>")
        cls.upstream = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
        cls.addClassCleanup(cls.upstream.server_close)
        cls.thread = threading.Thread(target=cls.upstream.serve_forever, daemon=True)
        cls.thread.start()
        cls.addClassCleanup(cls.upstream.shutdown)
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            cls.port = listener.getsockname()[1]
        include = (ROOT / "extensions/deployment/nginx-server.conf").read_text()
        include = include.replace("/app/config/", str(cls.prefix / "config") + "/")
        include = include.replace("127.0.0.1:3001", "127.0.0.1:" + str(cls.upstream.server_port))
        cls.include_path = cls.prefix / "server-include.conf"
        cls.include_path.write_text(include)
        server = (ROOT / "docker/nginx.conf").read_text()
        server = server.replace("listen 3000;", "listen 127.0.0.1:" + str(cls.port) + ";")
        server = server.replace("/app/web", str(cls.web))
        server = server.replace("/app/config/", str(cls.prefix / "config") + "/")
        server = server.replace("/etc/nginx/tadazz/server.conf", str(cls.include_path))
        server = server.replace("127.0.0.1:3001", "127.0.0.1:" + str(cls.upstream.server_port))
        upstream = "http://127.0.0.1:" + str(cls.upstream.server_port)
        locations = "".join(
            "    location = " + path + " { proxy_pass " + upstream
            + "; proxy_set_header Host $host; }\n"
            for path in ("/studio/oauth-consent", "/.well-known/oauth-protected-resource")
        )
        server = server.replace("    location / {", locations + "    location / {", 1)
        cls.configuration = cls.prefix / "nginx.conf"
        cls.configuration.write_text(
            "user " + pwd.getpwuid(os.geteuid()).pw_name + ";\n"
            "worker_processes 1;\n"
            "daemon off;\n"
            "error_log stderr error;\n"
            "pid " + str(cls.prefix / "nginx.pid") + ";\n"
            "events { worker_connections 128; }\n"
            "http { access_log off; default_type text/plain; types { application/javascript js; }\n"
            "client_body_temp_path " + str(cls.prefix / "body") + ";\n"
            "proxy_temp_path " + str(cls.prefix / "proxy") + ";\n"
            "fastcgi_temp_path " + str(cls.prefix / "fastcgi") + ";\n"
            "uwsgi_temp_path " + str(cls.prefix / "uwsgi") + ";\n"
            "scgi_temp_path " + str(cls.prefix / "scgi") + ";\n"
            + (ROOT / "extensions/deployment/nginx-security-http.conf").read_text()
            + "\n" + server + "\n}\n"
        )
        command = [BINARY, "-e", "stderr", "-p", str(cls.prefix), "-c", str(cls.configuration)]
        syntax = subprocess.run(command + ["-t"], capture_output=True, text=True)
        if syntax.returncode:
            raise RuntimeError(syntax.stderr)
        cls.errors = (cls.prefix / "nginx.log").open("w")
        cls.addClassCleanup(cls.errors.close)
        cls.process = subprocess.Popen(command, stdout=cls.errors, stderr=cls.errors)
        cls.addClassCleanup(cls.stop_process)
        for _attempt in range(100):
            try:
                cls.fetch("/")
                break
            except OSError:
                if cls.process.poll() is not None:
                    raise RuntimeError((cls.prefix / "nginx.log").read_text())
                time.sleep(0.02)
        else:
            raise RuntimeError("Isolated Nginx did not become ready")

    @classmethod
    def stop_process(cls):
        if cls.process.poll() is None:
            cls.process.terminate()
            try:
                cls.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                cls.process.kill()
                cls.process.wait(timeout=5)

    @classmethod
    def fetch(cls, path, host="tadazz.com", method="GET"):
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        request = urllib.request.Request("http://127.0.0.1:" + str(cls.port) + path, headers={"Host": host}, method=method)
        try:
            response = opener.open(request, timeout=5)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            return response.status, response.headers, response.read()

    def assert_defaults(self, headers, referrer="strict-origin-when-cross-origin"):
        self.assertEqual(headers["Strict-Transport-Security"], "max-age=31536000")
        self.assertEqual(headers.get_all("X-Content-Type-Options"), ["nosniff"])
        self.assertEqual(headers.get_all("Referrer-Policy"), [referrer])
        self.assertEqual(len(headers.get_all("Content-Security-Policy", [])), 1)
        self.assertIn(BASE_CSP, headers["Content-Security-Policy"])

    def test_exact_release_header_routes(self):
        routes = [
            ("/", "GET", 200),
            ("/index.html", "GET", 200),
            ("/assets/app-abcdefgh.js", "GET", 200),
            ("/api/accounts/me", "GET", 401),
            ("/studio/oauth-consent", "GET", 200),
            ("/studio/oauth-consent", "HEAD", 200),
            ("/.well-known/oauth-protected-resource", "GET", 200),
        ]
        for path, method, expected in routes:
            with self.subTest(path=path, method=method):
                status, headers, body = self.fetch(path, method=method)
                self.assertEqual(status, expected)
                private = path in ("/studio/oauth-consent", "/.well-known/oauth-protected-resource")
                self.assert_defaults(headers, referrer="no-referrer" if private else "strict-origin-when-cross-origin")
                if path == "/studio/oauth-consent":
                    self.assertEqual(headers["X-Frame-Options"], "DENY")
                    self.assertEqual(headers["Cache-Control"], "no-store")
                    self.assert_consent_parser(headers, True)
                if method == "HEAD":
                    self.assertEqual(body, b"")

    def test_duplicate_or_weaker_upstream_mime_options_cannot_weaken_baseline(self):
        status, headers, _body = self.fetch("/api/duplicate-nosniff")
        self.assertEqual(status, 200)
        self.assert_defaults(headers)

    def test_spa_shell_and_deep_link_keep_security_and_revalidation(self):
        for path in ["/", "/index.html", "/studio/games"]:
            with self.subTest(path=path):
                status, headers, body = self.fetch(path)
                self.assertEqual(status, 200)
                self.assertIn(b"Fixture SPA", body)
                self.assert_defaults(headers)
                self.assertIn("no-store", headers["Cache-Control"])

    def test_asset_header_override_retains_security_defaults(self):
        status, headers, _body = self.fetch("/assets/app-abcdefgh.js")
        self.assertEqual(status, 200)
        self.assert_defaults(headers)
        self.assertIn("immutable", headers["Cache-Control"])

    def test_api_and_branding_inherit_server_headers(self):
        for path in ["/api/health", "/branding/fixture.svg", "/media/fixture"]:
            with self.subTest(path=path):
                status, headers, _body = self.fetch(path)
                self.assertEqual(status, 200)
                self.assert_defaults(headers)

    def test_api_errors_keep_security_headers(self):
        status, headers, _body = self.fetch("/api/failure")
        self.assertEqual(status, 503)
        self.assert_defaults(headers)

    def test_consent_keeps_its_existing_stronger_framing_policy(self):
        status, headers, _body = self.fetch("/api/oauth/consent")
        self.assertEqual(status, 200)
        self.assert_defaults(headers, referrer="no-referrer")
        self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])
        self.assertEqual(headers["X-Frame-Options"], "DENY")
        self.assert_consent_parser(headers, True)

    def assert_consent_parser(self, headers, accepted):
        module = (ROOT / "extensions/src/site/oauth-consent-headers.ts").as_uri()
        script = "import { hasFrameAncestorsNonePolicy } from " + json.dumps(module) + "; process.exit(hasFrameAncestorsNonePolicy(process.argv[1]) ? 0 : 1)"
        result = subprocess.run(["node", "--input-type=module", "-e", script,
                                 headers["Content-Security-Policy"]], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0 if accepted else 1, result.stderr)

    def test_consent_head_keeps_single_no_referrer_and_framing(self):
        status, headers, body = self.fetch("/api/oauth/consent", method="HEAD")
        self.assertEqual(status, 200)
        self.assertEqual(body, b"")
        self.assert_defaults(headers, referrer="no-referrer")
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assert_consent_parser(headers, True)

    def test_multiple_upstream_csp_policies_are_preserved(self):
        status, headers, _body = self.fetch("/api/oauth/multiple")
        self.assertEqual(status, 200)
        self.assert_defaults(headers, referrer="no-referrer")
        self.assertIn("default-src 'self'", headers["Content-Security-Policy"])
        self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])
        self.assert_consent_parser(headers, True)

    def test_baseline_does_not_fabricate_missing_consent_framing(self):
        status, headers, _body = self.fetch("/api/oauth/permissive")
        self.assertEqual(status, 200)
        self.assert_defaults(headers, referrer="no-referrer")
        self.assert_consent_parser(headers, False)

    def test_mcp_inline_widgets_and_third_party_frames_are_not_blanket_blocked(self):
        status, headers, body = self.fetch("/api/mcp/ui")
        self.assertEqual(status, 200)
        self.assert_defaults(headers)
        self.assertIn(b"<script>", body)
        policies = "; ".join(headers.get_all("Content-Security-Policy", []))
        for directive in ["default-src", "script-src", "style-src", "frame-src", "frame-ancestors"]:
            self.assertNotIn(directive, policies)
        self.assertNotIn("X-Frame-Options", headers)

    def test_hsts_is_not_extended_to_other_hosts_or_subdomains(self):
        for host in ["www.tadazz.com", "preview.example.invalid", "localhost", "tadazz.com.attacker.invalid"]:
            with self.subTest(host=host):
                status, headers, _body = self.fetch("/", host)
                self.assertEqual(status, 200)
                self.assertNotIn("Strict-Transport-Security", headers)
                self.assertEqual(headers.get_all("X-Content-Type-Options"), ["nosniff"])

    def test_catalog_content_types_and_headers_on_get_and_head(self):
        for extension, expected in self.catalog_types.items():
            for method in ("GET", "HEAD"):
                with self.subTest(extension=extension, method=method):
                    path = "/tadazz-show/library/20261204/fixture." + extension
                    status, headers, body = self.fetch(path, method=method)
                    self.assertEqual(status, 200)
                    self.assertEqual(headers.get_all("Content-Type"), [expected])
                    self.assert_defaults(headers)
                    self.assertEqual(body, b"" if method == "HEAD" else ("catalog-fixture-" + extension).encode())

    def test_missing_catalog_file_cannot_fall_back_to_spa(self):
        for path in ("/tadazz-show/library/20261204/missing.js",
                     "/tadazz-show/library/20261204/missing.wav",
                     "/tadazz-show/library/20261204/"):
            with self.subTest(path=path):
                status, headers, body = self.fetch(path)
                self.assertIn(status, (403, 404))
                self.assertNotIn(b"Fixture SPA", body)
                self.assert_defaults(headers)

    def test_preserved_platform_wav_has_its_exact_audio_type(self):
        status, headers, body = self.fetch("/tadazz-show/music/platform/tadazz-production-intro-20261106.wav")
        self.assertEqual(status, 200)
        self.assertEqual(headers.get_all("Content-Type"), ["audio/wav"])
        self.assertEqual(body, b"existing-wav-fixture")
        self.assert_defaults(headers)

    def test_catalog_mime_overrides_do_not_change_other_static_routes(self):
        for path, expected in (("/outside.js", "application/javascript"), ("/outside.wav", "text/plain")):
            with self.subTest(path=path):
                status, headers, _body = self.fetch(path)
                self.assertEqual(status, 200)
                self.assertEqual(headers.get_all("Content-Type"), [expected])
                self.assert_defaults(headers)

    def test_internal_media_aliases_remain_unavailable(self):
        for path in ["/__private_media/fixture", "/__legacy_media/fixture"]:
            with self.subTest(path=path):
                status, headers, _body = self.fetch(path)
                self.assertEqual(status, 404)
                self.assert_defaults(headers)


if __name__ == "__main__":
    unittest.main()
