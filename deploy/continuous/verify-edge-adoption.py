"""Qualify a real Caddy/Nginx ingress handoff in an isolated GCP network namespace."""

import base64
import concurrent.futures
import hashlib
import http.client
import http.server
import json
import os
import pathlib
import signal
import socket
import subprocess
import tempfile
import threading
import time


host_namespace = os.readlink("/proc/1/ns/net")
assert os.readlink("/proc/self/ns/net") != host_namespace == os.environ["TADAZZ_OUTER_NET"]
assert socket.gethostname() == "development-server"
source = pathlib.Path.cwd() / "deploy/continuous"
package = pathlib.Path(os.environ["TADAZZ_EDGE_PACKAGE"])
assert package.is_dir() and package.parent.name.startswith("tadazz-caddy-fixture-")
subprocess.run(["ip", "link", "set", "lo", "up"], check=True)
fixture_nat = """table ip existing_docker {
chain output { type nat hook output priority -100; policy accept; }
chain postrouting { type nat hook postrouting priority 100; policy accept; }
}"""
subprocess.run(["nft", "-f", "-"], input=fixture_nat, text=True, check=True)

key = "synthetic-edge-operator-key-not-a-production-secret"
revisions = {"legacy": "a" * 40, "canary": "b" * 40}
hold = threading.Event()
accepted = threading.Event()
held_posts = []


class Backend(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_args):
        pass

    def send_json(self, status, data):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        data = self.rfile.read(int(self.headers["Content-Length"]))
        assert self.path == "/hold" and self.server.generation == "legacy"
        held_posts.append(data)
        accepted.set()
        assert hold.wait(10)
        self.send_json(200, {"slot": "legacy", "body": data.decode()})

    def do_GET(self):
        slot = self.server.generation
        path = self.path.split("?", 1)[0]
        if path == "/probe" or path == "/api/health":
            self.send_json(200, {"slot": slot, "status": "ok"})
        elif path == "/api/internal/activity-release/rooms" and self.headers.get("X-Tadazz-Release-Key") == key:
            self.send_json(200, {"generation": slot, "revision": revisions[slot],
                "launchAffinity": True, "activeRooms": 1,
                "rooms": [{"gameId": slot + "-room", "inviteCode": "121" if slot == "legacy" else "222"}]})
        elif path == "/events":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            try:
                for sequence in range(1600):
                    data = f"data: {slot}/{sequence}/{time.monotonic_ns()}\n\n".encode()
                    self.wfile.write(f"{len(data):x}\r\n".encode() + data + b"\r\n")
                    self.wfile.flush()
                    time.sleep(0.03)
            except OSError:
                pass
        elif path == "/ws" and self.headers.get("Upgrade", "").lower() == "websocket":
            shared = self.headers["Sec-WebSocket-Key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
            response = base64.b64encode(hashlib.sha1(shared.encode()).digest()).decode()
            self.send_response(101)
            self.send_header("Upgrade", "websocket")
            self.send_header("Connection", "Upgrade")
            self.send_header("Sec-WebSocket-Accept", response)
            self.end_headers()
            try:
                for sequence in range(1600):
                    data = f"{slot}/{sequence}/{time.monotonic_ns()}".encode()
                    self.wfile.write(bytes([0x81, len(data)]) + data)
                    self.wfile.flush()
                    time.sleep(0.03)
            except OSError:
                pass
        else:
            self.send_json(404, {"slot": slot})


def serve(port, generation):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Backend)
    server.generation = generation
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def request(port, path, method="GET", data=None, headers=None):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        connection.request(method, path, data, headers or {})
        response = connection.getresponse()
        data = response.read()
        try:
            parsed = json.loads(data)
        except ValueError:
            parsed = {"body": data[:100].decode(errors="replace")}
        return response.status, dict(response.getheaders()), parsed
    finally:
        connection.close()


def until(check, description):
    deadline = time.monotonic() + 6
    last = None
    while time.monotonic() < deadline:
        try:
            value = check()
            if value:
                return value
        except (ConnectionRefusedError, ConnectionResetError, http.client.HTTPException) as error:
            last = error
        time.sleep(0.04)
    raise AssertionError(f"{description}: {last}")


def websocket(port, game_id, generation=None):
    client = socket.create_connection(("127.0.0.1", port), timeout=3)
    address = f"/ws?gameId={game_id}"
    if generation:
        address += f"&generation={generation}"
    nonce = base64.b64encode(os.urandom(16)).decode()
    client.sendall((f"GET {address} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
                    "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
                    f"Sec-WebSocket-Key: {nonce}\r\n\r\n").encode())
    def exactly(size):
        result = bytearray()
        while len(result) != size:
            chunk = client.recv(size - len(result))
            assert chunk
            result.extend(chunk)
        return bytes(result)
    header = bytearray()
    while not header.endswith(b"\r\n\r\n"):
        header.extend(exactly(1))
        assert len(header) < 8000
    assert header.startswith(b"HTTP/1.1 101"), header
    def tick():
        marker, amount = exactly(2)
        assert marker == 0x81 and amount < 126
        name, sequence, emitted = exactly(amount).decode().split("/")
        return name, int(sequence), int(emitted)
    return client, tick


def replace_state(path, modern):
    state = {
        "schemaVersion": 1, "generation": 2 if modern else 1,
        "defaultSlot": "canary" if modern else "legacy",
        "legacySlot": "legacy", "previousSlot": "legacy" if modern else None,
        "slots": {"legacy": {"port": 3000, "revision": revisions["legacy"]}},
        "immutableAssets": {}, "immutableAssetDigests": {},
    }
    if modern:
        state["slots"]["canary"] = {"port": 3201, "revision": revisions["canary"]}
    draft = path.with_suffix(".tmp")
    draft.write_text(json.dumps(state))
    draft.replace(path)


def worker_for(headers):
    return headers["X-Legacy-Worker"]


def check_ticks(old_socket, prior_ws, old_sse, prior_sse, after=0):
    for _ in range(350):
        slot, ws, emitted = old_socket()
        assert slot == "legacy" and ws > prior_ws
        if emitted >= after:
            break
    else:
        raise AssertionError("legacy WebSocket missed the transition timestamp")
    for _ in range(350):
        line = old_sse.readline().decode()
        assert line.startswith("data: legacy/"), line
        _, sequence, emitted = line.strip().split("/")
        sse = int(sequence)
        assert sse > prior_sse and old_sse.readline() == b"\n"
        if int(emitted) >= after:
            return ws, sse
    raise AssertionError("legacy SSE missed the transition timestamp")


def controlled():
    caddy = package / "usr/bin/caddy"
    nginx = package / "usr/sbin/nginx"
    print(subprocess.check_output([caddy, "version"], text=True).strip())
    print(subprocess.check_output([nginx, "-v"], text=True, stderr=subprocess.STDOUT).strip())
    serve(3200, "legacy")
    serve(3201, "canary")
    with tempfile.TemporaryDirectory(prefix="edge-runtime-", dir=package.parent) as files:
        root = pathlib.Path(files)
        root.chmod(0o755)
        state = root / "routes.json"
        replace_state(state, False)
        caddyfile = root / "Caddyfile"
        caddyfile.write_text("""{
admin off
auto_https off
}
http://127.0.0.1:8080 {
    reverse_proxy 127.0.0.1:3000
}
""")
        nginxfile = root / "nginx.conf"
        nginxfile.write_text(f"""daemon off;
pid {root}/nginx.pid;
error_log {root}/nginx-error.log notice;
worker_processes 1;
events {{}}
http {{
  access_log off;
  client_body_temp_path {root}/client;
  proxy_temp_path {root}/proxy;
  fastcgi_temp_path {root}/fastcgi;
  uwsgi_temp_path {root}/uwsgi;
  scgi_temp_path {root}/scgi;
  map $http_upgrade $upstream_connection {{ default upgrade; '' ''; }}
  server {{
    listen 127.0.0.1:3000;
    keepalive_timeout 65s;
    add_header X-Legacy-Connection $connection always;
    add_header X-Legacy-Worker $pid always;
    location / {{
      proxy_pass http://127.0.0.1:3200;
      proxy_http_version 1.1;
      proxy_set_header Connection $upstream_connection;
      proxy_set_header Upgrade $http_upgrade;
      proxy_buffering off;
    }}
  }}
}}
""")
        for subdir in ("client", "proxy", "fastcgi", "uwsgi", "scgi", "caddy-runtime"):
            subpath = root / subdir
            subpath.mkdir()
            os.chown(subpath, 65534, 65534)
        processes = []
        logs = []
        clients = []
        sampler_done = threading.Event()
        samples = []
        def launch(command, logfile, env=None):
            log = (root / logfile).open("wb")
            logs.append(log)
            process = subprocess.Popen(command, stdout=log, stderr=log, env=env, start_new_session=True)
            processes.append(process)
            return process
        try:
            subprocess.run([nginx, "-p", str(root), "-c", str(nginxfile), "-t"], check=True, capture_output=True)
            legacy = launch([nginx, "-p", str(root), "-c", str(nginxfile)], "nginx.out")
            until(lambda: request(3000, "/probe")[0] == 200, "legacy Nginx setup")
            gateway = launch(["node", str(source / "gateway.mjs"), "--state", str(state), "--port", "3100"],
                             "gateway.out", {**os.environ, "TADAZZ_RELEASE_KEY": key})
            until(lambda: request(3100, "/_tadazz_deploy/status", headers={"X-Tadazz-Release-Key": key})[0] == 200,
                  "gateway listener and authenticated status")
            ingress = launch(["runuser", "-u", "nobody", "--", "env",
                              f"XDG_CONFIG_HOME={root}/caddy-runtime", f"XDG_DATA_HOME={root}/caddy-runtime",
                              str(caddy), "run", "--config", str(caddyfile), "--adapter", "caddyfile"], "caddy.out")
            until(lambda: request(8080, "/probe")[0] == 200, "Caddy ingress setup")
            old_connection, old_tick = websocket(8080, "legacy-room")
            clients.append(old_connection)
            sse = http.client.HTTPConnection("127.0.0.1", 8080, timeout=3)
            clients.append(sse)
            sse.request("GET", "/events")
            old_sse = sse.getresponse()
            assert old_sse.status == 200
            ws, event = check_ticks(old_tick, -1, old_sse, -1)
            before = request(8080, "/probe")
            original_http = before[1]["X-Legacy-Connection"]
            original_worker = worker_for(before[1])
            assert request(8080, "/probe")[1]["X-Legacy-Connection"] == original_http
            nft = (source / "bootstrap.nft.example").read_text()
            assert nft.count("elements = { 990 }") == 1
            subprocess.run(["nft", "-f", "-"], input=nft.replace("elements = { 990 }", "elements = { 65534 }"),
                           text=True, check=True)
            adopted_at = time.monotonic_ns()
            still_pooled = request(8080, "/probe")
            assert still_pooled[0] == 200 and still_pooled[1]["X-Legacy-Connection"] == original_http
            print("Confirmed old Caddy HTTP pool bypasses the newly enabled connection selector")
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
                pending_body = b'{"draft":"in flight before Nginx worker rotation"}'
                pending = executor.submit(request, 8080, "/hold", "POST", pending_body, {"Content-Type": "application/json"})
                assert accepted.wait(4)
                status = request(8080, "/_tadazz_deploy/status", headers={"X-Tadazz-Release-Key": key})
                assert status[0] == 200 and status[2]["defaultSlot"] == "legacy", status
                ws, event = check_ticks(old_tick, ws, old_sse, event, adopted_at)
                print("Confirmed new Caddy upstream connection reaches the real gateway while legacy WebSocket, SSE and POST stay live")

                def sample():
                    while not sampler_done.is_set():
                        started = time.monotonic()
                        try:
                            response = request(8080, "/probe")
                            samples.append((started, response[0], response[2]["slot"]))
                        except (OSError, http.client.HTTPException) as error:
                            samples.append((started, 0, type(error).__name__))
                        time.sleep(0.008)
                sampler = threading.Thread(target=sample, daemon=True)
                sampler.start()
                os.kill(legacy.pid, signal.SIGHUP)
                until(lambda: worker_for(request(3000, "/probe")[1]) != original_worker, "Nginx replacement worker")
                rotated_at = time.monotonic_ns()
                for _ in range(8):
                    gateway_status = request(8080, "/_tadazz_deploy/status", headers={"X-Tadazz-Release-Key": key})
                    assert gateway_status[0] == 200 and gateway_status[2]["defaultSlot"] == "legacy"
                assert not pending.done()
                hold.set()
                finished = pending.result(timeout=4)
                assert (finished[0], finished[2]) == (200, {"slot": "legacy", "body": pending_body.decode()})
                # The retiring Nginx worker must close its now-idle upstream HTTP connection.
                for _ in range(8):
                    assert request(8080, "/_tadazz_deploy/status", headers={"X-Tadazz-Release-Key": key})[0] == 200
                assert held_posts == [pending_body]
                ws, event = check_ticks(old_tick, ws, old_sse, event, rotated_at)
                replace_state(state, True)
                promoted_at = time.monotonic()
                promoted_at_ns = time.monotonic_ns()
                latest = websocket(8080, "canary-room", "canary")
                clients.append(latest[0])
                assert latest[1]()[0] == "canary"
                until(lambda: sum(1 for sample in samples if sample[0] > promoted_at) >= 50, "50 new Caddy HTTP samples")
                sampler_done.set()
                sampler.join(timeout=2)
                ws, event = check_ticks(old_tick, ws, old_sse, event, promoted_at_ns)
                later = [sample for sample in samples if sample[0] > promoted_at]
                assert all(item[1] == 200 for item in samples), samples
                assert all(item[2] == "canary" for item in later), later
                assert legacy.poll() is None and gateway.poll() is None and ingress.poll() is None
                print(f"Graceful HTTP pool handoff passed: {len(samples)} sampled HTTP 200 responses, "
                      f"including {len(later)} on the new default, and existing POST, WebSocket, SSE preserved")
        except BaseException:
            for name in ("caddy.out", "nginx.out", "nginx-error.log", "gateway.out"):
                file = root / name
                if file.is_file():
                    print(name, file.read_text(errors="replace")[-1600:])
            raise
        finally:
            sampler_done.set()
            hold.set()
            for client in clients:
                client.close()
            for process in reversed(processes):
                if process.poll() is None:
                    os.killpg(process.pid, signal.SIGTERM)
            for process in processes:
                try:
                    process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait(timeout=2)
            for log in logs:
                log.close()


controlled()
