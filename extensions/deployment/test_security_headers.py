#!/usr/bin/env python3
"""Exercise the real Nginx include with isolated loopback HTTP fixtures.

Set NGINX_BINARY to an existing binary; no package or service is installed.
"""
import os
from pathlib import Path
import pwd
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


class Upstream(BaseHTTPRequestHandler):
    def do_GET(self):
        consent = self.path == "/api/oauth/consent"
        self.send_response(503 if self.path == "/api/failure" else 200)
        self.send_header("Content-Type", "text/html" if consent or self.path == "/api/mcp/ui" else "application/json")
        if consent:
            self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
            self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(b"<script>window.inlineWidget=true</script>" if self.path == "/api/mcp/ui" else b'{"status":"ok"}')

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
        cls.configuration = cls.prefix / "nginx.conf"
        cls.configuration.write_text(
            "user " + pwd.getpwuid(os.geteuid()).pw_name + ";\n"
            "worker_processes 1;\n"
            "daemon off;\n"
            "error_log stderr error;\n"
            "pid " + str(cls.prefix / "nginx.pid") + ";\n"
            "events { worker_connections 128; }\n"
            "http { access_log off; default_type text/plain;\n"
            "client_body_temp_path " + str(cls.prefix / "body") + ";\n"
            "proxy_temp_path " + str(cls.prefix / "proxy") + ";\n"
            "fastcgi_temp_path " + str(cls.prefix / "fastcgi") + ";\n"
            "uwsgi_temp_path " + str(cls.prefix / "uwsgi") + ";\n"
            "scgi_temp_path " + str(cls.prefix / "scgi") + ";\n"
            + server + "\n}\n"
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
    def fetch(cls, path, host="tadazz.com"):
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        request = urllib.request.Request("http://127.0.0.1:" + str(cls.port) + path, headers={"Host": host})
        try:
            response = opener.open(request, timeout=5)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            return response.status, response.headers, response.read()

    def assert_defaults(self, headers):
        self.assertEqual(headers["Strict-Transport-Security"], "max-age=31536000")
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(headers["Referrer-Policy"], "strict-origin-when-cross-origin")
        self.assertIn(BASE_CSP, headers.get_all("Content-Security-Policy", []))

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
        self.assert_defaults(headers)
        self.assertIn("frame-ancestors 'none'", headers.get_all("Content-Security-Policy", []))
        self.assertEqual(headers["X-Frame-Options"], "DENY")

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
                self.assertEqual(headers["X-Content-Type-Options"], "nosniff")

    def test_internal_media_aliases_remain_unavailable(self):
        for path in ["/__private_media/fixture", "/__legacy_media/fixture"]:
            with self.subTest(path=path):
                status, headers, _body = self.fetch(path)
                self.assertEqual(status, 404)
                self.assert_defaults(headers)


if __name__ == "__main__":
    unittest.main()
