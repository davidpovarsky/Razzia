"""Qualify a real Caddy/Nginx ingress handoff in an isolated GCP network namespace."""

import base64
import concurrent.futures
import hashlib
import http.client
import http.server
import importlib.util
import json
import os
import pathlib
import signal
import socket
import subprocess
import sys
import tempfile
import uuid
import threading
import time


host_namespace = os.readlink("/proc/1/ns/net")
if (socket.gethostname() != "development-server" or
        os.readlink("/proc/self/ns/net") == host_namespace or
        os.environ.get("TADAZZ_OUTER_NET") != host_namespace or not __debug__):
    raise SystemExit("Run with assertions enabled inside a new development-server network namespace")
source = pathlib.Path.cwd() / "deploy/continuous"
package = pathlib.Path(os.environ["TADAZZ_EDGE_PACKAGE"]).resolve(strict=True)
if (not package.is_dir() or package.name != "package" or package.parent.parent != pathlib.Path("/tmp")
        or not package.parent.name.startswith("tadazz-caddy-fixture-")):
    raise SystemExit("Expected the disposable package fixture under /tmp/tadazz-caddy-fixture-*")
subprocess.run(["ip", "link", "set", "lo", "up"], check=True)
fixture_nat = """table ip existing_docker {
chain output { type nat hook output priority -100; policy accept; }
chain postrouting { type nat hook postrouting priority 100; policy accept; }
}"""
subprocess.run(["nft", "-f", "-"], input=fixture_nat, text=True, check=True)

key = "synthetic-edge-operator-key-not-a-production-secret"
phone_key = "synthetic-edge-phone-key-not-a-production-secret"
gateway_uid = 23561
legacy_health = threading.Event()
legacy_health.set()
phone_routes = {
    "phone": ("/api/games/pilot-phone", {"gameId": "legacy-room", "callId": "known-caller"}),
    "phone-activity": ("/api/games/pilot-phone/activity", {"inviteCode": "121", "callId": "known-caller"}),
    "sip": ("/api/games/pilot-phone", {"inviteCode": "121", "callId": "first-dial"}),
}
admission_spec = importlib.util.spec_from_file_location("edge_admission", source / "edge-admission.py")
admission = importlib.util.module_from_spec(admission_spec)
admission_spec.loader.exec_module(admission)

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
        if self.path in ("/api/games/pilot-phone", "/api/games/pilot-phone/activity",
                         "/api/games/check", "/api/games/join", "/api/games"):
            if self.headers.get("X-Tada-Pilot-Secret") != phone_key:
                return self.send_json(401, {})
            slot = self.server.generation
            body = json.loads(data)
            target = body.get("inviteCode") or body.get("gameId")
            expected_room = {"legacy": ("121", "legacy-room"), "canary": ("222", "canary-room")}
            if self.path != "/api/games" and target not in expected_room[slot]:
                return self.send_json(404, {"slot": slot})
            return self.send_json(200, {"slot": slot, "body": body})
        assert self.path == "/hold" and self.server.generation == "legacy"
        held_posts.append(data)
        accepted.set()
        assert hold.wait(10)
        self.send_json(200, {"slot": "legacy", "body": data.decode()})

    def do_GET(self):
        slot = self.server.generation
        path = self.path.split("?", 1)[0]
        if path == "/api/health" and slot == "legacy" and not legacy_health.is_set():
            self.send_json(503, {"slot": slot, "status": "unavailable"})
        elif path == "/probe" or path == "/api/health":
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


# A synthetic bridge process owns a persistent socket under the same shared UID
# as an unlisted control. A cgroup match must distinguish them.
phone_driver = """
import http.client, json, sys
connection = http.client.HTTPConnection("127.0.0.1", 3000, timeout=4)
for line in sys.stdin:
    route, method, body, headers, fresh = json.loads(line)
    if fresh:
        connection.close()
    connection.request(method, route, None if body is None else json.dumps(body), headers)
    response = connection.getresponse()
    print(json.dumps([response.status, dict(response.getheaders()), json.loads(response.read())]), flush=True)
"""


def bridge_request(client, pathname, body=None, fresh=False):
    headers = (
        {"Content-Type": "application/json", "X-Tada-Pilot-Secret": phone_key}
        if body is not None else {"X-Tadazz-Release-Key": key}
    )
    client.stdin.write(json.dumps([pathname, "POST" if body is not None else "GET", body, headers, fresh]) + "\n")
    client.stdin.flush()
    return json.loads(client.stdout.readline())


def in_cgroup(command, cgroup):
    return ["bash", "-c", 'printf "%s\n" "$$" > "$1/cgroup.procs"; shift; exec "$@"', "assign", str(cgroup), *command]


def start_bridge(cgroup, uid):
    return subprocess.Popen(
        in_cgroup(
            ["setpriv", f"--reuid={uid}", f"--regid={uid}", "--clear-groups",
             sys.executable, "-u", "-c", phone_driver], cgroup,
        ),
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, start_new_session=True,
    )


def apply_admission_commands(commands):
    subprocess.run(["nft", "--check", "-f", "-"], input=commands, text=True, check=True)
    subprocess.run(["nft", "-f", "-"], input=commands, text=True, check=True)


def controlled():
    caddy = package / "usr/bin/caddy"
    nginx = package / "usr/sbin/nginx"
    print(subprocess.check_output([caddy, "version"], text=True).strip())
    print(subprocess.check_output([nginx, "-v"], text=True, stderr=subprocess.STDOUT).strip())
    serve(3200, "legacy")
    serve(3201, "canary")
    with tempfile.TemporaryDirectory(prefix="edge-runtime-", dir=package.parent) as files:
        root = pathlib.Path(files)
        os.chown(root, -1, gateway_uid)
        root.chmod(0o2755)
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
        cgroup_parent = pathlib.Path("/sys/fs/cgroup") / f"tadazz-edge-fixture-{uuid.uuid4().hex}"
        cgroup_parent.mkdir()
        roles = (*admission.ROLES, "unlisted")
        cgroups = {role: cgroup_parent / role for role in roles}
        for cgroup in cgroups.values():
            cgroup.mkdir()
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
            gateway = launch(in_cgroup([
                "setpriv", f"--reuid={gateway_uid}", f"--regid={gateway_uid}", "--clear-groups", "node",
                str(source / "gateway.mjs"), "--state", str(state), "--port", "3100",
            ], cgroups["gateway"]), "gateway.out", {**os.environ, "TADAZZ_RELEASE_KEY": key})
            until(lambda: request(3100, "/_tadazz_deploy/status", headers={"X-Tadazz-Release-Key": key})[0] == 200,
                  "gateway listener and authenticated status")
            ingress = launch(in_cgroup([
                "setpriv", "--reuid=65534", "--regid=65534", "--clear-groups", "env",
                f"XDG_CONFIG_HOME={root}/caddy-runtime", f"XDG_DATA_HOME={root}/caddy-runtime",
                str(caddy), "run", "--config", str(caddyfile), "--adapter", "caddyfile",
            ], cgroups["caddy"]), "caddy.out")
            until(lambda: request(8080, "/probe")[0] == 200, "Caddy ingress setup")
            bridges = {}
            for role, uid in (("phone", 0), ("phone-activity", 1000), ("sip", 994), ("unlisted", 1000)):
                bridge = start_bridge(cgroups[role], uid)
                processes.append(bridge)
                bridges[role] = bridge
                assert bridge_request(bridge, "/probe")[2]["slot"] == "legacy"
            direct_pool = {
                role: bridge_request(bridges[role], "/probe")[1]["X-Legacy-Connection"]
                for role in phone_routes
            }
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
            apply_admission_commands((source / "bootstrap.nft.example").read_text())
            identities = admission.inventory({
                "caddy": ingress.pid,
                "gateway": gateway.pid,
                **{role: bridges[role].pid for role in phone_routes},
            })
            apply_admission_commands(admission.enabled_batch(identities))
            adopted_at = time.monotonic_ns()
            for role in phone_routes:
                status, headers, body = bridge_request(bridges[role], "/probe")
                assert (status, headers["X-Legacy-Connection"], body["slot"]) == (200, direct_pool[role], "legacy")
                assert bridge_request(bridges[role], "/_tadazz_deploy/status", fresh=True)[2]["defaultSlot"] == "legacy"
            assert bridge_request(bridges["unlisted"], "/_tadazz_deploy/status", fresh=True)[0] == 404
            apply_admission_commands(admission.disabled_batch(json.loads(state.read_text())))
            for role in phone_routes:
                # Retain the established redirect while withdrawing only new admissions.
                assert bridge_request(bridges[role], "/_tadazz_deploy/status")[2]["defaultSlot"] == "legacy"
                assert bridge_request(bridges[role], "/_tadazz_deploy/status", fresh=True)[0] == 404
            ws, event = check_ticks(old_tick, ws, old_sse, event, adopted_at)
            apply_admission_commands(admission.enabled_batch(identities))
            print("Adoption and withdrawal preserved existing phone TCP flows and excluded the shared-UID control")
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
                # The response can reach the client before the retiring worker
                # closes the formerly busy connection. Admit promotion only
                # after the HTTP pool reaches the gateway consistently.
                gateway_streak = 0
                def pool_migrated():
                    nonlocal gateway_streak
                    status, _, body = request(8080, "/_tadazz_deploy/status", headers={"X-Tadazz-Release-Key": key})
                    if (status, body.get("defaultSlot")) == (200, "legacy"):
                        gateway_streak += 1
                    else:
                        gateway_streak = 0
                    return gateway_streak >= 8
                until(pool_migrated, "8 consecutive HTTP requests through the gateway")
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
                for role, (route, fields) in phone_routes.items():
                    bridge = bridges[role]
                    assert bridge_request(bridge, route, fields, fresh=True)[2] == {"slot": "legacy", "body": fields}
                    modern = {**fields, **({"gameId": "canary-room"} if "gameId" in fields else {"inviteCode": "222"})}
                    assert bridge_request(bridge, route, modern)[2] == {"slot": "canary", "body": modern}
                for route, fields in (
                    ("/api/games/check", {"inviteCode": "121"}),
                    ("/api/games/join", {"inviteCode": "222"}),
                    ("/api/games", {"action": "create"}),
                ):
                    result = bridge_request(bridges["phone"], route, fields)
                    assert result[0] == 200
                    assert result[2]["slot"] == ("legacy" if fields.get("inviteCode") == "121" else "canary")
                try:
                    admission.disabled_batch(json.loads(state.read_text()))
                except ValueError:
                    pass
                else:
                    raise AssertionError("Withdrew ingress while the candidate still owns a room")
                apply_admission_commands(admission.destination_batch(gateway_uid))
                assert bridge_request(bridges["unlisted"], "/_tadazz_deploy/status", fresh=True)[2]["defaultSlot"] == "canary"
                assert request(3200, "/_tadazz_deploy/status")[0] == 404
                assert request(3100, "/_tadazz_deploy/legacy-health")[0] == 404
                assert request(3100, "/_tadazz_deploy/legacy-health", method="POST", data=b"{}", headers={
                    "X-Tadazz-Release-Key": key,
                })[0] == 404
                info = request(3100, "/_tadazz_deploy/legacy-health", headers={"X-Tadazz-Release-Key": key})
                assert info[0] == 200 and info[2]["revision"] == revisions["legacy"]
                command = [sys.executable, str(source / "release.py"), "rollback", "--state", str(state)]
                operator_env = {**os.environ, "TADAZZ_RELEASE_KEY": key}
                before = state.read_bytes()
                legacy_health.clear()
                assert request(3000, "/api/health")[2]["slot"] == "canary"
                failed = subprocess.run(command, env=operator_env, capture_output=True, text=True)
                assert failed.returncode != 0 and state.read_bytes() == before
                legacy_health.set()
                subprocess.run(command, env=operator_env, check=True, capture_output=True)
                until(lambda: request(3100, "/_tadazz_deploy/status", headers={
                    "X-Tadazz-Release-Key": key,
                })[2]["defaultSlot"] == "legacy", "gateway applied the rollback route")
                for role, (route, fields) in phone_routes.items():
                    modern = {**fields, **({"gameId": "canary-room"} if "gameId" in fields else {"inviteCode": "222"})}
                    assert bridge_request(bridges[role], route, modern, fresh=True)[2]["slot"] == "canary"
                    assert bridge_request(bridges[role], "/api/games", {"action": "create"})[2]["slot"] == "legacy"
                ws, event = check_ticks(old_tick, ws, old_sse, event, promoted_at_ns)
                assert legacy.poll() is None and gateway.poll() is None and ingress.poll() is None
                print("Private create/join/lookup and three phone actors reached their correct generations after promotion and rollback")

                # A new process at an identical cgroup pathname is a different
                # selector. Verify the Linux failure mode and the receipt guard.
                bridges["sip"].terminate()
                bridges["sip"].wait(timeout=2)
                cgroups["sip"].rmdir()
                cgroups["sip"].mkdir()
                replacement = start_bridge(cgroups["sip"], 994)
                processes.append(replacement)
                assert bridge_request(replacement, "/api/games/pilot-phone", {"inviteCode": "222"})[2]["slot"] == "canary"
                apply_admission_commands(admission.enabled_batch({
                    **identities,
                    "sip": admission.socket_identity(replacement.pid),
                }))
                # Reproduce the old mode's stale-selector gap on a second restart.
                replacement.terminate()
                replacement.wait(timeout=2)
                cgroups["sip"].rmdir()
                cgroups["sip"].mkdir()
                replacement = start_bridge(cgroups["sip"], 994)
                processes.append(replacement)
                assert bridge_request(replacement, "/_tadazz_deploy/status")[0] == 404
                try:
                    admission.enabled_batch(identities)
                except (ValueError, OSError):
                    pass
                else:
                    raise AssertionError("Accepted stale process and cgroup receipts")
                identities = admission.inventory({
                    **{role: identity["pid"] for role, identity in identities.items()},
                    "sip": replacement.pid,
                })
                apply_admission_commands(admission.destination_batch(gateway_uid))
                assert bridge_request(replacement, "/_tadazz_deploy/status", fresh=True)[2]["defaultSlot"] == "legacy"
                assert bridge_request(replacement, "/api/games/pilot-phone", {"inviteCode": "222"})[2]["slot"] == "canary"
                print("Dedicated listener admission survived a SIP restart and genuine rollback refused an unhealthy legacy backend")
                print("Restarted SIP again under stale cgroup selectors, confirmed bypass, and recovered by returning to dedicated listener admission")
                print(f"Graceful HTTP pool handoff passed: {len(samples)} sampled HTTP 200 responses, "
                      f"including {len(later)} on the new default, and existing POST, WebSocket, SSE preserved")
                gateway.terminate()
                gateway.wait(timeout=2)
                try:
                    request(3000, "/api/health")
                except ConnectionRefusedError:
                    pass
                else:
                    raise AssertionError("New ingress bypassed a stopped gateway")
                assert request(3200, "/api/health")[2]["slot"] == "legacy"
                print("New connections failed closed with gateway stopped; independent port remained reachable")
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
            for cgroup in cgroups.values():
                cgroup.rmdir()
            cgroup_parent.rmdir()


controlled()
