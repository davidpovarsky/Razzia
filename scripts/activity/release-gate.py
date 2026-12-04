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
import shlex
import signal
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


# This bootstrap path targets the inspected legacy image. The dump was also
# measured from that exact image in an isolated no-network acceptance container.
# An unreviewed image/configuration pair must not receive even a graceful reload.
INSPECTED_NGINX_CONFIG_SHA256 = {
    "sha256:fb79fe1840fa71fd842505392216868dd6dd810d4e4e35b8bbf12bc0c492084e":
        "d030430a03077f5a4d9c6b1c5b1082810e7f57930ba61c8e5b5f7f8e711493d0",
}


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


def nginx_config_evidence(configuration):
    """Accept only a complete dump with no forced worker shutdown timeout."""
    sources = re.findall(r"^# configuration file (/[^\n]+):$", configuration, re.MULTILINE)
    require(bool(sources), "Nginx did not return a complete configuration dump")
    lexer = shlex.shlex(configuration, posix=True, punctuation_chars=";{}")
    lexer.whitespace_split = True
    tokens = list(lexer)
    for index, token in enumerate(tokens):
        if token in {"worker_shutdown_timeout", "keepalive_min_timeout"}:
            require(index + 2 < len(tokens) and tokens[index + 2] == ";" and
                    tokens[index + 1] in {"0", "0ms", "0s"},
                    "Nginx worker shutdown/keepalive minimum timeout must be absent or zero")
    return {"configurationSha256": hashlib.sha256(configuration.encode()).hexdigest(),
            "configurationBytes": len(configuration.encode()), "configurationSources": sources}


def process_identity(pid):
    """Read only a Docker-listed process; pin start time, executable and namespaces."""
    root = Path(f"/proc/{pid}")
    before = (root / "stat").read_text()
    fields = before[before.rfind(")") + 2:].split()
    require(len(fields) >= 20, "Unrecognized process identity")
    info = (root / "exe").stat()
    value = {"pid": pid, "parentPid": int(fields[1]), "startTicks": int(fields[19]),
             "argv": [part.decode() for part in (root / "cmdline").read_bytes().split(b"\0") if part],
             "executable": os.readlink(root / "exe"),
             "executableIdentity": [info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns],
             "networkNamespace": (root / "ns/net").stat().st_ino,
             "pidNamespace": (root / "ns/pid").stat().st_ino}
    after = (root / "stat").read_text()
    require(after[after.rfind(")") + 2:].split()[19] == fields[19], "Process identity changed while inspecting")
    return value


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

    def nginx_state(self, current):
        lines = self.run(["docker", "top", current["Id"], "-eo", "pid,ppid,comm"]).splitlines()
        require(bool(lines) and lines[0].split()[:2] == ["PID", "PPID"], "Unrecognized Docker process table")
        processes = []
        for line in lines[1:]:
            fields = line.split(None, 2)
            require(len(fields) == 3 and fields[0].isdigit() and fields[1].isdigit(), "Unrecognized Docker process row")
            if fields[2] in {"nginx", "node", "MainThread"}:
                item = process_identity(int(fields[0]))
                require(item["parentPid"] == int(fields[1]), "Docker/process parent identity differs")
                processes.append(item)
        master_title = "nginx: master process nginx -g daemon off;"
        masters = [p for p in processes if p["argv"] == [master_title] and p["parentPid"] == current["State"]["Pid"]]
        native = [p for p in processes if p["argv"] == ["node", "/app/socket/index.cjs"]]
        require(len(masters) == len(native) == 1, "Nginx/native process layout differs from the inspected image")
        master, node = masters[0], native[0]
        require(master["parentPid"] == node["parentPid"] == current["State"]["Pid"] and
                master["executable"] == "/usr/sbin/nginx" and node["executable"] == "/usr/bin/node",
                "Nginx/native executable or supervisor parent differs")
        network = Path(f"/proc/{current['State']['Pid']}/ns/net").stat().st_ino
        pid_namespace = Path(f"/proc/{current['State']['Pid']}/ns/pid").stat().st_ino
        require(all(p["networkNamespace"] == network and p["pidNamespace"] == pid_namespace for p in processes),
                "Nginx/native process is outside the inspected container namespaces")
        workers = [p for p in processes if p not in (master, node)]
        require(bool(workers) and all(p["parentPid"] == master["pid"] and p["executable"] == master["executable"] and
                p["executableIdentity"] == master["executableIdentity"] and len(p["argv"]) == 1 and
                p["argv"][0] in {"nginx: worker process", "nginx: worker process is shutting down", master_title} for p in workers),
                "Unexpected nginx worker or additional native process")
        return {"master": master, "native": node,
                "workers": sorted((p["pid"], p["startTicks"]) for p in workers),
                "readyWorkers": sorted((p["pid"], p["startTicks"]) for p in workers if p["argv"] == ["nginx: worker process"]),
                "retiringWorkers": sorted(p["pid"] for p in workers if p["argv"] == ["nginx: worker process is shutting down"]),
                "startingWorkers": sorted(p["pid"] for p in workers if p["argv"] == [master_title])}

    def nginx_test(self, current):
        self.run(["docker", "exec", current["Id"], "/usr/sbin/nginx", "-t", "-g", "daemon off;"])

    def nginx_configuration(self, current):
        return self.run(["docker", "exec", current["Id"], "/usr/sbin/nginx", "-T", "-g", "daemon off;"])

    def nginx_sources(self, state):
        master, node = state["master"]["pid"], state["native"]["pid"]
        return {"nginxExecutableSha256": hashlib.sha256(Path(f"/proc/{master}/exe").read_bytes()).hexdigest(),
                "nativeScriptSha256": hashlib.sha256(Path(f"/proc/{node}/root/app/socket/index.cjs").read_bytes()).hexdigest()}

    def nginx_immutable_evidence(self, current, configuration):
        expected = INSPECTED_NGINX_CONFIG_SHA256.get(current["Image"])
        require(expected is not None and configuration["configurationSha256"] == expected,
                "Nginx configuration does not match the independently inspected immutable image")
        source_paths = configuration["configurationSources"]
        require(all(path.startswith("/etc/nginx/") and str(Path(path)) == path and ".." not in Path(path).parts
                    for path in source_paths), "Nginx configuration sources differ from the inspected image layout")
        paths = [*source_paths, "/usr/sbin/nginx", "/app/socket/index.cjs"]
        # Resolve symlinks inside the container's own mount namespace. Host-side
        # Path.resolve on /proc/PID/root can misinterpret absolute link targets.
        canonical = json.loads(self.run(["docker", "exec", current["Id"], "/usr/bin/node", "-e",
            "process.stdout.write(JSON.stringify(process.argv.slice(1).map(p=>require('node:fs').realpathSync(p))))", *paths]))
        require(isinstance(canonical, list) and len(canonical) == len(paths) and
                all(isinstance(path, str) and path.startswith("/") and str(Path(path)) == path and
                    ".." not in Path(path).parts for path in canonical), "Canonical runtime source paths are unknown")
        require(all(path.startswith("/etc/nginx/") for path in canonical[:len(source_paths)]) and
                canonical[-2:] == paths[-2:], "Runtime/configuration source symlinks leave the inspected image layout")
        protected = sorted(set(["/etc/nginx", *paths, *canonical]))

        def overlaps(left, right):
            return left == right or left.startswith(right.rstrip("/") + "/") or right.startswith(left.rstrip("/") + "/")

        mounts = current.get("Mounts")
        require(isinstance(mounts, list), "Container mount inventory is unavailable")
        require(all(isinstance(mount.get("Destination"), str) and mount["Destination"].startswith("/") and
                    not any(overlaps(mount["Destination"], path) for path in protected) for mount in mounts),
                "A mount overrides an inspected nginx/native image source")
        for line in self.run(["docker", "diff", current["Id"]]).splitlines():
            match = re.fullmatch(r"([ACD]) (/[^\r\n]*)", line)
            require(match is not None, "Unrecognized container filesystem difference")
            operation, path = match.groups()
            # C on a parent directory can reflect an unrelated child change.
            # Protect every source subtree and reject A/D of its ancestors too.
            require(not any(path == source or path.startswith(source + "/") or
                            (operation in {"A", "D"} and source.startswith(path.rstrip("/") + "/"))
                            for source in protected), "Inspected nginx/native image sources were modified")
        return {"image": current["Image"], "configurationSha256": expected,
                "canonicalSources": canonical, "unmodifiedImageSources": True}

    def open_pidfd(self, pid):
        require(hasattr(os, "pidfd_open") and hasattr(signal, "pidfd_send_signal"), "Race-safe process signaling is unavailable")
        return os.pidfd_open(pid)

    def nginx_hup(self, pidfd):
        signal.pidfd_send_signal(pidfd, signal.SIGHUP)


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
        self.nginx_validation = None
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

    def reload_nginx_gracefully(self):
        """Retire idle HTTP reuse only; active old workers keep their connections."""
        current = self.current()
        require(current["State"]["Pid"] == self.receipt["pid"], "Application process changed before nginx inspection")
        before = self.system.nginx_state(current)
        require(before["master"]["networkNamespace"] == self.receipt["networkNamespace"], "Nginx namespace differs from the pinned barrier")
        require(not before["retiringWorkers"] and not before["startingWorkers"], "Another nginx worker transition is already in progress")
        self.system.nginx_test(current)
        configuration = nginx_config_evidence(self.system.nginx_configuration(current))
        sources = self.system.nginx_sources(before)
        immutable = self.system.nginx_immutable_evidence(current, configuration)
        pidfd = self.system.open_pidfd(before["master"]["pid"])
        try:
            self.zero_rooms()
            require(self.current()["State"]["Pid"] == self.receipt["pid"], "Application process changed before nginx reload")
            require(self.system.nginx_state(current) == before, "Nginx/native processes changed before signaling")
            require(nginx_config_evidence(self.system.nginx_configuration(current)) == configuration and
                    self.system.nginx_sources(before) == sources, "Nginx configuration or runtime source changed before signaling")
            require(self.system.nginx_immutable_evidence(self.current(), configuration) == immutable,
                    "Nginx image source provenance changed before signaling")
            self.private_write("nginx-reload-plan.private.json", {"master": before["master"], "native": before["native"],
                "workersBefore": before["workers"], **configuration, **sources, "immutableImageSources": immutable,
                "signal": "SIGHUP", "forcedShutdown": False})
            self.receipt["nginxReloadAttempted"] = True
            ambiguous = False
            try:
                self.system.nginx_hup(pidfd)
            except Exception:
                # Never resend an uncertain signal. Inspect the worker generation.
                ambiguous = True
            deadline = time.monotonic() + 5
            while True:
                self.zero_rooms()
                require(self.current()["State"]["Pid"] == self.receipt["pid"], "Application process changed during nginx reload")
                after = self.system.nginx_state(current)
                require(after["master"] == before["master"] and after["native"] == before["native"],
                        "Nginx master or native server changed during graceful reload")
                if set(map(tuple, after["readyWorkers"])) - set(map(tuple, before["workers"])):
                    break
                require(time.monotonic() < deadline, "Nginx graceful reload was not acknowledged; no second signal")
                time.sleep(.1)
            require(nginx_config_evidence(self.system.nginx_configuration(current)) == configuration and
                    self.system.nginx_sources(after) == sources, "Nginx configuration or runtime source changed after signaling")
            require(self.system.nginx_immutable_evidence(self.current(), configuration) == immutable,
                    "Nginx image source provenance changed after signaling")
            evidence = {**configuration, **sources, "masterPid": before["master"]["pid"],
                "nativePid": before["native"]["pid"], "workersBefore": before["workers"], "workersAfter": after["workers"],
                "configurationUnchanged": True, "nativeProcessUnchanged": True, "signalResponseAmbiguous": ambiguous,
                "immutableImageSources": immutable}
            self.nginx_validation = {"state": before, "configuration": configuration, "sources": sources, "immutable": immutable}
            self.receipt["nginxGracefulReload"] = evidence
            self.private_write("nginx-reload-verified.json", evidence)
        finally:
            os.close(pidfd)

    def verify_nginx_unchanged(self):
        require(self.nginx_validation is not None, "Graceful nginx reload is not verified")
        current = self.current()
        require(current["State"]["Pid"] == self.receipt["pid"], "Application process changed after nginx reload")
        observed = self.system.nginx_state(current)
        expected = self.nginx_validation
        require(observed["master"] == expected["state"]["master"] and observed["native"] == expected["state"]["native"],
                "Nginx master or native server changed during connection drain")
        require(nginx_config_evidence(self.system.nginx_configuration(current)) == expected["configuration"] and
                self.system.nginx_sources(observed) == expected["sources"],
                "Nginx configuration or runtime source changed during connection drain")
        require(self.system.nginx_immutable_evidence(current, expected["configuration"]) == expected["immutable"],
                "Nginx image source provenance changed during connection drain")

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
        self.reload_nginx_gracefully()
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
        self.verify_nginx_unchanged()
        self.receipt["nginxGracefulReload"]["verifiedBeforeCaddy"] = True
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
        self.verify_nginx_unchanged()
        self.receipt["nginxGracefulReload"]["verifiedBeforeReady"] = True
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
