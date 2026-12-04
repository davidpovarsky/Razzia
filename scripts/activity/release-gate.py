#!/usr/bin/env python3
"""Bootstrap admission gate for an old Tadazz runtime without its drain API.

Import BootstrapReleaseGate from the reviewed release adapter, then call its
activation/rollback operation *inside* the context. This module never stops a
container. Its default CLI is read-only; --hold exercises a reviewed gate and
restores it without activating anything. Never force-disconnect a busy server.
"""
from __future__ import annotations

import argparse
import copy
import fcntl
import hashlib
import importlib.util
import ipaddress
import json
import os
from pathlib import Path
import re
import subprocess
import time
import urllib.request
import uuid


class GateError(RuntimeError):
    pass


class CommandFailure(GateError):
    def __init__(self, executable, code):
        super().__init__("Release gate command failed: " + Path(executable).name)
        self.code = code


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def require(condition, message):
    if not condition:
        raise GateError(message)


def maintenance_config(original):
    """Change only exact inspected application upstreams; preserve other sites."""
    value = copy.deepcopy(original)
    replaced = 0

    def visit(node):
        nonlocal replaced
        if isinstance(node, dict):
            upstreams = node.get("upstreams", [])
            if node.get("handler") == "reverse_proxy" and any(u.get("dial") == "127.0.0.1:3000" for u in upstreams):
                require(len(upstreams) == 1, "Mixed upstream pool requires a separately reviewed gate")
                node.clear()
                node.update(handler="static_response", status_code=503,
                            body="A brief update is in progress. Please retry shortly.\n",
                            headers={"Retry-After": ["30"], "Cache-Control": ["no-store"]})
                replaced += 1
                return
            for child in node.values():
                visit(child)
        elif isinstance(node, list):
            for child in node:
                visit(child)

    visit(value)
    require(replaced > 0, "No exact Tadazz application upstream found; no Caddy change")
    return value, replaced


def socket_rows(text, family):
    rows = []
    for line in text.splitlines()[1:]:
        columns = line.split()
        require(len(columns) >= 4, "Unrecognized kernel TCP table")
        address, port = columns[1].split(":")
        rows.append({"family": family, "address": address, "port": int(port, 16), "state": columns[3]})
    return rows


def classify_sockets(rows):
    listeners = {(r["family"], r["address"], r["port"]) for r in rows if r["state"] == "0A"}
    require(listeners == {("tcp", "00000000", 3000), ("tcp", "0100007F", 3001)},
            "Application listeners differ from inspected IPv4 nginx/native host layout")
    # Include half-open and half-closed requests. TIME_WAIT has no live socket.
    return sum(r["port"] in {3000, 3001} and r["state"] not in {"0A", "06"} for r in rows)


def admission_rules(transaction, expected_ip):
    return [["-i", interface, "-d", address, "-p", "tcp", "--dport", str(port),
             "--syn", "-m", "conntrack", "--ctstate", "NEW", "-m", "comment", "--comment",
             "tadazz-release-" + transaction, "-j", "REJECT", "--reject-with", "tcp-reset"]
            for interface, address, port in [("eth0", expected_ip + "/32", 3000),
                                              ("lo", "127.0.0.0/8", 3000),
                                              ("lo", expected_ip + "/32", 3000),
                                              ("lo", "127.0.0.1/32", 3001)]]


class System:
    def run(self, args, *, pass_fds=()):
        result = subprocess.run(args, capture_output=True, text=True, timeout=10, pass_fds=pass_fds)
        if result.returncode:
            # Raw command output can contain private service data. Keep it out
            # of exception/audit text; the caller may inspect it on the host.
            raise CommandFailure(args[0], result.returncode)
        return result.stdout

    def inspect(self):
        return json.loads(self.run(["docker", "inspect", "tadazz"]))[0]

    def caddy(self, value=None):
        request = urllib.request.Request("http://127.0.0.1:2019/config/")
        if value is not None:
            request = urllib.request.Request("http://127.0.0.1:2019/load", method="POST",
                                             headers={"Content-Type": "application/json"},
                                             data=json.dumps(value).encode())
        with urllib.request.urlopen(request, timeout=10) as response:
            raw = response.read()
        return json.loads(raw) if value is None else None

    def sockets(self, pid):
        return [r for family in ["tcp", "tcp6"] for r in socket_rows(Path(f"/proc/{pid}/net/{family}").read_text(), family)]


class BootstrapReleaseGate:
    def __init__(self, *, expected_container, expected_image, release_dir, room_evidence,
                 timeout_seconds=90, system=None, lock_path="/var/lock/tadazz-release.lock"):
        require(re.fullmatch(r"[a-f0-9]{64}", expected_container), "Invalid expected container")
        require(re.fullmatch(r"sha256:[a-f0-9]{64}", expected_image), "Invalid expected image")
        require(1 <= timeout_seconds <= 120, "Drain wait must be bounded to at most 120 seconds")
        self.expected_container, self.expected_image = expected_container, expected_image
        self.release_dir = Path(release_dir)
        self.room_evidence = room_evidence
        self.timeout = timeout_seconds
        self.system = system or System()
        self.lock_path = lock_path
        self.transaction = uuid.uuid4().hex
        self.rules = []
        self.installed = []
        self.net_fd = None
        self.lock = None
        self.original = None
        self.gated = None
        self.exposed = None
        self.restore_target = None
        self.caddy_attempted = False
        self.receipt = {"transaction": self.transaction, "ready": False, "containerStopped": False}

    def current(self):
        value = self.system.inspect()
        require(value["Id"] == self.expected_container and value["Image"] == self.expected_image
                and value["State"]["Running"], "Production identity changed; no cutover")
        return value

    def zero_rooms(self):
        evidence = self.room_evidence(self.current())
        require(type(evidence.get("count")) is int and evidence["count"] == 0,
                "A room exists or evidence is unknown; restore admission and do not stop the application")
        self.receipt["roomEvidence"] = evidence

    def private_write(self, name, value):
        path = self.release_dir / name
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "w") as handle:
            json.dump(value, handle, sort_keys=True)
            handle.flush()
            os.fsync(handle.fileno())

    def namespace_command(self, operation, rule):
        require(self.net_fd is not None, "Namespace is not pinned")
        suffix = ["1"] if operation == "-I" else []
        return ["nsenter", f"--net=/proc/self/fd/{self.net_fd}", "--", "iptables", "-w", "2",
                operation, "INPUT", *suffix, *rule]

    def rule_present(self, rule):
        try:
            self.system.run(self.namespace_command("-C", rule), pass_fds=(self.net_fd,))
            return True
        except CommandFailure as error:
            if error.code != 1:
                raise
            # Distinguish an absent owned rule from an inaccessible namespace,
            # table or permission failure; never call failed cleanup success.
            self.system.run(self.namespace_command("-S", []), pass_fds=(self.net_fd,))
            return False

    def configure_rules(self, current):
        require(current["HostConfig"]["NetworkMode"] == "bridge", "Host/shared networking is not permitted")
        pid = current["State"]["Pid"]
        require(isinstance(pid, int) and pid > 1, "Invalid application process")
        classify_sockets(self.system.sockets(pid))
        self.net_fd = os.open(f"/proc/{pid}/ns/net", os.O_RDONLY)
        require(os.fstat(self.net_fd).st_ino != os.stat("/proc/self/ns/net").st_ino,
                "Refusing to add a rule to the host network namespace")
        interfaces = json.loads(self.system.run(["nsenter", f"--net=/proc/self/fd/{self.net_fd}", "--", "ip", "-j", "address", "show"], pass_fds=(self.net_fd,)))
        addresses = {i["ifname"]: [a["local"] for a in i["addr_info"] if a["family"] == "inet"] for i in interfaces}
        expected_ip = current["NetworkSettings"]["Networks"]["bridge"]["IPAddress"]
        require(set(addresses) == {"eth0", "lo"} and addresses.get("eth0") == [expected_ip] and addresses.get("lo") == ["127.0.0.1"],
                "Application interface addresses differ from Docker inspection")
        require(ipaddress.ip_address(expected_ip).is_private, "Unexpected application bridge address")
        self.rules = admission_rules(self.transaction, expected_ip)
        self.receipt.update(networkNamespace=os.fstat(self.net_fd).st_ino, pid=pid,
                            expectedImage=self.expected_image, expectedContainer=self.expected_container)

    def enter(self):
        self.zero_rooms()
        current = self.current()
        self.original = self.system.caddy()
        self.restore_target = self.original
        self.gated, count = maintenance_config(self.original)
        self.configure_rules(current)
        self.private_write("gate-original-caddy.private.json", self.original)
        self.private_write("gate-plan.private.json", {**self.receipt, "rules": self.rules,
            "originalCaddyDigest": digest(self.original), "gatedCaddyDigest": digest(self.gated)})
        for rule in self.rules:
            # Journal ownership before the command: an uncertain tool response
            # must still trigger a targeted existence check and cleanup.
            self.installed.append(rule)
            self.system.run(self.namespace_command("-I", rule), pass_fds=(self.net_fd,))
            self.system.run(self.namespace_command("-C", rule), pass_fds=(self.net_fd,))
        deadline = time.monotonic() + self.timeout
        while True:
            self.zero_rooms()
            current = self.current()
            require(current["State"]["Pid"] == self.receipt["pid"], "Application process changed during admission hold")
            connections = classify_sockets(self.system.sockets(current["State"]["Pid"]))
            self.receipt["remainingConnections"] = connections
            if connections == 0:
                break
            require(time.monotonic() < deadline, "Existing connections did not drain naturally; no cutover")
            time.sleep(.2)
        self.zero_rooms()
        require(digest(self.system.caddy()) == digest(self.original), "Caddy changed concurrently; no replacement")
        self.caddy_attempted = True
        try:
            self.system.caddy(self.gated)
        except Exception:
            # A lost API response is not evidence that the reload did not occur.
            require(digest(self.system.caddy()) == digest(self.gated), "Caddy gate was not acknowledged")
        require(digest(self.system.caddy()) == digest(self.gated), "Caddy gate differs from the submitted configuration")
        self.zero_rooms()
        require(classify_sockets(self.system.sockets(self.receipt["pid"])) == 0,
                "A pre-gate request remains; no cutover")
        self.receipt.update(ready=True, caddyHandlers=count, caddyGateDigest=digest(self.gated),
                            checkedAt=time.time(), initialAdmissionRaceEliminated=True)
        self.private_write("gate-ready.json", self.receipt)
        return self

    def expose(self, configuration):
        """Expose a validated final config while the adapter holds room admission.

        The adapter must keep its owned shared drain flag present until this
        context exits. Failure still restores original Caddy unless committed.
        """
        require(self.receipt.get("ready") is True, "Gate is not ready")
        require(digest(self.system.caddy()) == digest(self.gated), "Foreign Caddy change before final exposure")
        self.exposed = copy.deepcopy(configuration)
        self.private_write("gate-exposed-caddy.private.json", self.exposed)
        try:
            self.system.caddy(self.exposed)
        except Exception:
            require(digest(self.system.caddy()) == digest(self.exposed), "Final Caddy configuration was not acknowledged")
        require(digest(self.system.caddy()) == digest(self.exposed), "Final Caddy exposure differs")

    def close_public(self):
        """Reapply the owned maintenance response before an admission-held rollback."""
        current = self.system.caddy()
        require(digest(current) in {digest(self.gated), digest(self.exposed or self.original)},
                "Foreign Caddy change; rollback maintenance response refused")
        if digest(current) != digest(self.gated):
            try:
                self.system.caddy(self.gated)
            except Exception:
                require(digest(self.system.caddy()) == digest(self.gated), "Rollback Caddy gate was not acknowledged")
        require(digest(self.system.caddy()) == digest(self.gated), "Rollback Caddy gate differs")

    def commit_exposed(self):
        require(self.exposed is not None and digest(self.system.caddy()) == digest(self.exposed),
                "Final Caddy configuration cannot be committed")
        self.restore_target = self.exposed
        self.receipt["finalCaddyDigest"] = digest(self.exposed)

    def remove_rules(self):
        errors = []
        # Remove only this transaction's exact rules in the pinned old namespace.
        # Preserve the public maintenance response until the backend is reachable.
        for rule in reversed(self.installed):
            try:
                present = self.rule_present(rule)
            except Exception:
                errors.append("owned-admission-rule-status-unverified")
                continue
            if not present:
                continue
            try:
                self.system.run(self.namespace_command("-D", rule), pass_fds=(self.net_fd,))
                require(not self.rule_present(rule), "Owned rule remained after deletion")
            except Exception:
                errors.append("owned-admission-rule-cleanup-failed")
        if errors:
            raise GateError("; ".join(errors))
        self.installed.clear()

    def restore(self):
        errors = []
        try:
            self.remove_rules()
        except Exception as error:
            errors.append(str(error))
        if self.caddy_attempted:
            try:
                current = self.system.caddy()
                target = self.restore_target or self.original
                if digest(current) in {digest(self.gated), digest(self.exposed or self.gated)}:
                    if digest(current) != digest(target):
                        self.system.caddy(target)
                    require(digest(self.system.caddy()) == digest(target), "Caddy restoration not verified")
                else:
                    require(digest(current) == digest(target), "Foreign Caddy change; automatic restoration refused")
            except Exception:
                errors.append("caddy-restoration-failed-or-conflicted")
        if self.net_fd is not None:
            os.close(self.net_fd)
            self.net_fd = None
        self.receipt.update(restored=not errors, restorationErrors=errors)
        if self.release_dir.exists():
            try:
                self.private_write("gate-final.json", self.receipt)
            except FileExistsError:
                errors.append("existing-final-receipt")
        if errors:
            raise GateError("; ".join(errors) + "; inspect private gate plan before recovery")

    def __enter__(self):
        require(self.release_dir.is_dir() and not self.release_dir.is_symlink(), "Use an existing private release directory")
        require(self.release_dir.stat().st_mode & 0o077 == 0, "Release directory must be private (0700)")
        self.lock = open(self.lock_path, "a")
        try:
            fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return self.enter()
        except BaseException:
            try:
                self.restore()
            finally:
                self.lock.close()
                self.lock = None
            raise

    def __exit__(self, *_):
        try:
            self.restore()
        finally:
            self.lock.close()
            self.lock = None


def load_room_reader(path):
    # Import the already-reviewed release helper without producing pycache files.
    import sys
    sys.dont_write_bytecode = True
    spec = importlib.util.spec_from_file_location("tadazz_existing_release_ops", path)
    require(spec is not None and spec.loader is not None, "Cannot load existing room-evidence helper")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module._registry_count_evidence


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-container", required=True)
    parser.add_argument("--expected-image", required=True)
    parser.add_argument("--release-dir", required=True)
    parser.add_argument("--room-helper", required=True)
    parser.add_argument("--hold", action="store_true", help="Apply the reviewed bootstrap gate, then immediately restore; never deploy")
    args = parser.parse_args()
    gate = BootstrapReleaseGate(expected_container=args.expected_container, expected_image=args.expected_image,
                               release_dir=args.release_dir, room_evidence=load_room_reader(args.room_helper))
    if args.hold:
        with gate:
            print(json.dumps(gate.receipt))
    else:
        live = gate.current()
        gate.zero_rooms()
        print(json.dumps({"readOnly": True, "container": live["Id"], "roomEvidence": gate.receipt["roomEvidence"],
                          "connections": classify_sockets(gate.system.sockets(live["State"]["Pid"]))}))
