#!/usr/bin/env python3
"""Exercise the reviewed NEW-TCP barrier in a disposable network namespace.

Runs only synthetic loopback clients and listeners. Does not access Docker,
Caddy, the host firewall, customer files, or a production network namespace.
Requires root/CAP_SYS_ADMIN, iproute2, iptables and unshare on the runner.
"""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import sys

CHILD = r'''
import json, os, socket, subprocess, threading, time
from pathlib import Path
module = {"__name__": "qualified_gate"}
exec(__import__("base64").b64decode(os.environ["TADAZZ_SYNTHETIC_GATE_SOURCE"]), module)
require = module["require"]
host_namespace = int(os.environ["TADAZZ_SYNTHETIC_HOST_NAMESPACE"])
require(os.stat("/proc/self/ns/net").st_ino != host_namespace, "Synthetic namespace isolation failed")
run = lambda args: subprocess.run(args, check=True, capture_output=True, timeout=5)
run(["ip", "link", "set", "lo", "up"])
run(["ip", "link", "add", "eth0", "type", "dummy"])
run(["ip", "address", "add", "172.31.255.2/32", "dev", "eth0"])
run(["ip", "link", "set", "eth0", "up"])
servers = []
def serve(connection):
    try:
        while True:
            value = connection.recv(1024)
            if not value: break
            connection.sendall(value)
    finally: connection.close()
def accept(server):
    while True:
        try: connection, _ = server.accept()
        except OSError: return
        threading.Thread(target=serve, args=(connection,), daemon=True).start()
for address, port in [("0.0.0.0", 3000), ("127.0.0.1", 3001)]:
    server = socket.socket(); server.bind((address, port)); server.listen()
    servers.append(server)
    threading.Thread(target=accept, args=(server,), daemon=True).start()
client = socket.create_connection(("127.0.0.1", 3000), timeout=2)
rules = module["admission_rules"]("qualification-only", "172.31.255.2")
installed = []
def count():
    rows = [row for family in ["tcp", "tcp6"] for row in module["socket_rows"](Path("/proc/self/net/"+family).read_text(), family)]
    return module["classify_sockets"](rows)
try:
    require(count() >= 1, "Existing synthetic connection was not observed")
    for rule in rules:
        installed.append(rule)
        run(["iptables", "-w", "2", "-I", "INPUT", "1", *rule])
        run(["iptables", "-w", "2", "-C", "INPUT", *rule])
    rejected = 0
    for address, port in [("127.0.0.1", 3000), ("172.31.255.2", 3000), ("127.0.0.1", 3001)]:
        try:
            new = socket.create_connection((address, port), timeout=1)
        except ConnectionRefusedError: rejected += 1
        else:
            new.close(); raise RuntimeError("Synthetic NEW connection bypassed the barrier")
    client.sendall(b"retained-existing-connection")
    require(client.recv(1024) == b"retained-existing-connection", "An established connection was interrupted")
    require(count() >= 1, "Established connection falsely appeared drained")
    client.close()
    deadline = time.monotonic() + 3
    while count() and time.monotonic() < deadline: time.sleep(.02)
    require(count() == 0, "Synthetic connection did not drain naturally")
finally:
    client.close()
    for rule in reversed(installed):
        run(["iptables", "-w", "2", "-D", "INPUT", *rule])
with socket.create_connection(("127.0.0.1", 3000), timeout=2) as resumed:
    resumed.sendall(b"admission-restored")
    require(resumed.recv(1024) == b"admission-restored", "Synthetic admission restoration failed")
for server in servers: server.close()
print(json.dumps({"qualified":True,"isolatedNetworkNamespace":True,"newConnectionsRejected":rejected,"establishedConnectionPreserved":True,"naturalDrainVerified":True,"ownedRulesRemoved":True,"admissionRestored":True,"productionChanged":False}), flush=True)
'''

def qualify(gate_source):
    environment = {**os.environ,
                   "TADAZZ_SYNTHETIC_HOST_NAMESPACE": str(os.stat("/proc/self/ns/net").st_ino),
                   "TADAZZ_SYNTHETIC_GATE_SOURCE": base64.b64encode(gate_source).decode()}
    result = subprocess.run(["unshare", "--net", sys.executable, "-u", "-c", CHILD],
                            env=environment, capture_output=True, timeout=20)
    if result.returncode:
        raise RuntimeError("Isolated namespace qualification failed: " + result.stderr.decode(errors="replace")[-1500:])
    return json.loads(result.stdout)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gate-path", default=str(Path(__file__).with_name("release-gate.py")))
    args = parser.parse_args()
    print(json.dumps(qualify(Path(args.gate_path).read_bytes())))
