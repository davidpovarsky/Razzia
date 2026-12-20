#!/usr/bin/env python3
"""Regression test for the ARM64 runner's media proxy spill files."""

import argparse
import hashlib
import http.server
import os
from pathlib import Path
import signal
import socket
import subprocess
import tempfile
import threading
import time
import urllib.request

BODY = bytes(range(256)) * (64 * 1024)
STATE = "var/lib/nginx"
PATH = "/api/nginx-buffer-fixture.mp3"
HELPER = Path(__file__).resolve().parents[2] / "docker/nginx-buffer-permissions.sh"


class Fixture(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_GET(self):
        if self.path != PATH:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", "audio/mpeg")
        self.send_header("Content-Length", str(len(BODY)))
        self.end_headers()
        try:
            self.wfile.write(BODY)
        except (BrokenPipeError, ConnectionResetError):
            pass


def wait_for_nginx(proc):
    for _ in range(100):
        if proc.poll() is not None:
            raise RuntimeError("The ARM64 nginx master stopped")
        try:
            with urllib.request.urlopen("http://127.0.0.1:3000/", timeout=0.5) as response:
                if response.status == 200:
                    return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError("Nginx did not start")


def download():
    with socket.create_connection(("127.0.0.1", 3000), timeout=20) as client:
        # An established client that temporarily stops reading forces a spill.
        client.sendall(f"GET {PATH} HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n".encode())
        time.sleep(0.5)
        buf = bytearray()
        try:
            while chunk := client.recv(128 * 1024):
                buf.extend(chunk)
        except ConnectionResetError:
            pass
    headers, _, body = buf.partition(b"\r\n\r\n")
    return headers, body


def probe(root, log, fixed):
    command = ["chroot", str(root), "/tmp/nginx-test-qemu", "/usr/sbin/nginx", "-g", "daemon off;"]
    with log.open("wb") as output:
        proc = subprocess.Popen(command, stdout=output, stderr=output, start_new_session=True)
        try:
            wait_for_nginx(proc)
            headers, body = download()
            log_text = log.read_text(errors="replace")
            app_log = root / "var/log/nginx/error.log"
            if app_log.is_file():
                log_text += app_log.read_text(errors="replace")
            if fixed:
                assert headers.startswith(b"HTTP/1.1 200") and b"Content-Type: audio/mpeg" in headers
                assert hashlib.sha256(body).digest() == hashlib.sha256(BODY).digest(), len(body)
                assert "buffered to a temporary file" in log_text and "/tmp/proxy/" in log_text, log_text[-2000:]
                assert "Permission denied" not in log_text, log_text[-2000:]
                print("Fixed runner delivered 16 MiB of buffered audio with a matching SHA-256")
            else:
                assert len(body) < len(BODY)
                assert "Permission denied" in log_text and "/tmp/proxy/" in log_text, log_text[-2000:]
                print("Original permissions reproduced the truncated audio response and worker EACCES")
        finally:
            if proc.poll() is None:
                os.killpg(proc.pid, signal.SIGTERM)
                try:
                    proc.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    os.killpg(proc.pid, signal.SIGKILL)
                    proc.wait(timeout=4)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rootfs", type=Path, required=True)
    parser.add_argument("--qemu", type=Path, required=True)
    parser.add_argument("--evidence", type=Path, required=True)
    args = parser.parse_args()
    if (not __debug__ or socket.gethostname() != "development-server" or os.geteuid() != 0
            or any(os.readlink(f"/proc/self/ns/{ns}") == os.readlink(f"/proc/1/ns/{ns}") for ns in ("net", "mnt"))):
        raise SystemExit("Run as root in new mount and network namespaces on development-server with assertions enabled")
    subprocess.run(["mount", "--make-rprivate", "/"], check=True)
    subprocess.run(["ip", "link", "set", "lo", "up"], check=True)
    args.evidence.mkdir(parents=True, exist_ok=True)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 3001), Fixture)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(prefix="nginx-buffer-fixture-", dir=args.evidence) as paths:
        scratch = Path(paths)
        for name in ("upper", "work", "root"):
            (scratch / name).mkdir()
        root = scratch / "root"
        options = f"lowerdir={args.rootfs.resolve(strict=True)},upperdir={scratch / 'upper'},workdir={scratch / 'work'}"
        subprocess.run(["mount", "-t", "overlay", "overlay", "-o", options, str(root)], check=True)
        try:
            qemu = root / "tmp/nginx-test-qemu"
            qemu.write_bytes(args.qemu.read_bytes())
            qemu.chmod(0o755)
            for name, mode in ((STATE, 0o750), (STATE + "/tmp", 0o700)):
                os.chown(root / name, 0, 0)
                (root / name).chmod(mode)
            probe(root, args.evidence / "before.log", False)
            app_log = root / "var/log/nginx/error.log"
            if app_log.exists():
                app_log.write_text("")
            subprocess.run(["sh", str(HELPER), str(root)], check=True)
            probe(root, args.evidence / "after.log", True)
        finally:
            subprocess.run(["umount", str(root)], check=True)
            server.shutdown()


if __name__ == "__main__":
    main()
