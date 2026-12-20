"""Produce reviewable, non-executing nft batches for the initial ingress adoption."""

import argparse
import ipaddress
import json
import os
import pathlib
import pwd
import re
import subprocess
import sys

TABLE = "ip tadazz_continuous_bootstrap"
CHAIN = f"{TABLE} admit"
ADOPTERS = ("caddy", "phone", "phone-activity", "sip")
ROLES = (*ADOPTERS, "gateway")
CGROUP_ROOT = pathlib.Path("/sys/fs/cgroup")
SAFE_COMPONENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,255}")


def socket_identity(pid):
    proc = pathlib.Path("/proc") / str(pid)
    if not (proc / "ns/net").samefile("/proc/self/ns/net"):
        raise ValueError(f"PID {pid} is not in the operator's network namespace")

    cgroup = (proc / "cgroup").read_text().splitlines()
    if len(cgroup) != 1 or not cgroup[0].startswith("0::/"):
        raise ValueError(f"PID {pid} does not have a unified cgroup")
    parts = cgroup[0].removeprefix("0::/").split("/")
    if len(parts) < 2 or len(parts) > 255 or not all(SAFE_COMPONENT.fullmatch(piece) for piece in parts):
        raise ValueError(f"PID {pid} needs a dedicated, named cgroup below the root")
    path = "/".join(parts)
    root = CGROUP_ROOT / path
    if not (root / "cgroup.procs").is_file():
        raise ValueError(f"PID {pid} has no measurable cgroup")

    # Read effective UID and boot-relative start ticks, never command lines or env.
    start_ticks = int((proc / "stat").read_text().rsplit(")", 1)[1].split()[19])
    uid_line = next(line for line in (proc / "status").read_text().splitlines() if line.startswith("Uid:"))
    uid = int(uid_line.split()[2])
    return {
        "pid": pid,
        "startTicks": start_ticks,
        "uid": uid,
        "cgroup": path,
        "cgroupInode": root.stat().st_ino,
    }


def inventory(pids, identify=socket_identity):
    if set(pids) != set(ROLES) or len(set(pids.values())) != len(ROLES):
        raise ValueError("Supply a unique PID for every ingress role and the gateway")
    result = {role: identify(pids[role]) for role in ROLES}
    paths = [result[role]["cgroup"].split("/") for role in ROLES]
    for index, path in enumerate(paths):
        if any(index != other and other_path[:len(path)] == path for other, other_path in enumerate(paths)):
            raise ValueError("Ingress and gateway cgroups must be disjoint")
    return result


def enabled_batch(saved, identify=socket_identity):
    if not isinstance(saved, dict) or set(saved) != set(ROLES):
        raise ValueError("Inventory must contain every ingress role and the gateway")
    pids = {role: saved[role]["pid"] for role in ROLES}
    if not all(type(pid) is int and pid > 1 for pid in pids.values()):
        raise ValueError("Inventory contains an invalid process ID")
    live = inventory(pids, identify=identify)
    if saved != live:
        raise ValueError("Ingress process or cgroup identity changed. Recapture and requalify before enabling.")

    commands = [f"flush chain {CHAIN}"]
    for role in ADOPTERS:
        cgroup = live[role]["cgroup"]
        level = cgroup.count("/") + 1
        commands.append(
            f'add rule {CHAIN} tcp dport 3000 socket cgroupv2 level {level} "{cgroup}" '
            f'counter redirect to :3100 comment "{role}"'
        )
    return "\n".join(commands) + "\n"


def listener(port):
    output = subprocess.check_output(["ss", "-H", "-ltnp", f"sport = :{port}"], text=True)
    lines = output.splitlines()
    if len(lines) != 1:
        raise ValueError(f"Expected exactly one TCP listener on port {port}")
    line = lines[0]
    parts = line.split(maxsplit=5)
    owners = re.findall(r'\("([^"]+)",pid=([0-9]+),fd=[0-9]+\)', parts[-1])
    if parts[3] != f"127.0.0.1:{port}" or len(owners) != 1:
        raise ValueError(f"Expected one verified loopback socket owner on port {port}")
    name, pid = owners[0]
    return name, int(pid)


def verify_legacy_destination():
    name, pid = listener(3000)
    if name != "docker-proxy":
        raise ValueError("127.0.0.1:3000 is not owned by the expected Docker proxy")
    format_fields = ('{{json .State.Running}}|{{json .NetworkSettings.Ports}}|'
                     '{{json .NetworkSettings.Networks}}|{{index .Config.Labels "org.opencontainers.image.revision"}}')
    output = subprocess.check_output(["docker", "inspect", "--format", format_fields, "tadazz"], text=True)
    running, ports, networks, revision = output.strip().split("|", 3)
    expected = {"3000/tcp": [{"HostIp": "127.0.0.1", "HostPort": "3000"}]}
    if json.loads(running) is not True or json.loads(ports) != expected or not re.fullmatch("[0-9a-f]{40}", revision):
        raise ValueError("The source-labeled running Tadazz container does not own exactly the legacy loopback mapping")
    allowed = {network["IPAddress"] for network in json.loads(networks).values() if network.get("IPAddress")}
    args = (pathlib.Path("/proc") / str(pid) / "cmdline").read_bytes().decode().split("\0")
    proxy = dict(zip(args[1::2], args[2::2]))
    address = ipaddress.ip_address(proxy.get("-container-ip", ""))
    if (pathlib.Path(args[0]).name != "docker-proxy" or proxy.get("-proto") != "tcp"
            or proxy.get("-host-ip") != "127.0.0.1" or proxy.get("-host-port") != "3000"
            or proxy.get("-container-port") != "3000" or str(address) not in allowed):
        raise ValueError("Docker listener and Tadazz container disagree on the proxy target")
    return revision


def verify_authenticated_gateway(revision):
    # The bounded release probe connects directly to the fixed loopback port.
    import release

    key = os.environ.get("TADAZZ_RELEASE_KEY")
    if not key:
        raise ValueError("TADAZZ_RELEASE_KEY is required to verify the legacy relay")
    try:
        health = release.probe(3100, "/_tadazz_deploy/legacy-health", key)
    except release.ReleaseError as error:
        raise ValueError("The gateway did not verify the live legacy listener") from error
    if health.get("status") != "ok" or health.get("revision") != revision or health.get("port") != 3000:
        raise ValueError("Gateway legacy routing does not match the verified Docker listener")


def verify_gateway_socket(gateway_pid, user):
    if os.geteuid() != 0:
        raise ValueError("Root inspection is required for stable listener ownership")
    account = pwd.getpwnam(user)
    if (account.pw_uid == 0 or account.pw_shell not in ("/usr/sbin/nologin", "/sbin/nologin", "/bin/false")
            or sum(item.pw_uid == account.pw_uid for item in pwd.getpwall()) != 1):
        raise ValueError("The gateway requires an exclusive non-login, non-root service UID")
    _, owner = listener(3100)
    identity = socket_identity(gateway_pid)
    if owner != gateway_pid or identity["uid"] != account.pw_uid:
        raise ValueError("The verified gateway PID and service account must own 127.0.0.1:3100")
    for status in pathlib.Path("/proc").glob("[0-9]*/status"):
        try:
            uid_line = next(line for line in status.read_text().splitlines() if line.startswith("Uid:"))
            if int(uid_line.split()[2]) != account.pw_uid:
                continue
            peer = socket_identity(int(status.parent.name))
            if peer["cgroup"] != identity["cgroup"]:
                raise ValueError("An unrelated process uses the gateway UID")
        except (FileNotFoundError, ProcessLookupError):
            continue
    return account.pw_uid


def destination_batch(gateway_uid):
    if type(gateway_uid) is not int or not 0 < gateway_uid < 2**32 - 1:
        raise ValueError("Expected a dedicated non-root gateway UID")
    return "\n".join((
        f"flush chain {CHAIN}",
        f'add rule {CHAIN} meta skuid {gateway_uid} return comment "gateway-backend-only"',
        f'add rule {CHAIN} ip daddr 127.0.0.1 tcp dport 3000 counter redirect to :3100 comment "dedicated-tadazz-listener"',
        "",
    ))


def disabled_batch(state):
    if not isinstance(state, dict) or state.get("schemaVersion") != 1:
        raise ValueError("Ingress withdrawal requires a valid routing state")
    legacy = state.get("legacySlot")
    slots = state.get("slots")
    if not (isinstance(legacy, str) and state.get("defaultSlot") == legacy
            and isinstance(slots, dict) and set(slots) == {legacy}):
        raise ValueError("Ingress withdrawal requires a legacy-only route table. Use gateway rollback with retained slots.")
    return f"flush chain {CHAIN}\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="operation", required=True)
    capture = commands.add_parser("inventory")
    for role in ROLES:
        capture.add_argument(f"--{role}-pid", type=int, required=True)
    commands.add_parser("enable").add_argument("--inventory", type=pathlib.Path, required=True)
    stable = commands.add_parser("enable-dedicated-listener")
    stable.add_argument("--gateway-pid", type=int, required=True)
    stable.add_argument("--gateway-user", required=True)
    commands.add_parser("disable").add_argument("--state", type=pathlib.Path, required=True)
    args = parser.parse_args()

    try:
        if args.operation == "inventory":
            pids = {role: getattr(args, role.replace("-", "_") + "_pid") for role in ROLES}
            if any(pid <= 1 for pid in pids.values()):
                raise ValueError("Ingress PIDs must be greater than 1")
            json.dump(inventory(pids), sys.stdout, indent=2)
            print()
        elif args.operation == "enable":
            print(enabled_batch(json.loads(args.inventory.read_text())), end="")
        elif args.operation == "enable-dedicated-listener":
            uid = verify_gateway_socket(args.gateway_pid, args.gateway_user)
            revision = verify_legacy_destination()
            verify_authenticated_gateway(revision)
            print(destination_batch(uid), end="")
        else:
            print(disabled_batch(json.loads(args.state.read_text())), end="")
    except (OSError, ValueError, KeyError, TypeError, StopIteration, subprocess.CalledProcessError) as error:
        parser.exit(1, f"edge admission: {error}\n")


if __name__ == "__main__":
    main()
