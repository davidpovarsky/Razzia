#!/usr/bin/env python3
"""One original Service89 command on an admitted disposable hosted runner.

This is a new hosted adapter, not a claim that AWS inode/owner receipts apply.
No application is imported by the supervisor. Only --worker starts the unchanged
ten-file Node selection, after actual systemd isolation readback releases it.
All raw evidence remains private for the existing sealed-artifact action.
"""
import argparse
import datetime
import hashlib
import json
import os
import pathlib
import pwd
import re
import shutil
import stat
import struct
import subprocess
import sys
import time

NODE_SHA256 = "67ca5783febb8bf85736c79fcdd92c8d6d465a0eb2a082672bcdfa76a506751c"
NODE_BYTES = 126816376
LICENSE_SHA256 = "5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace"
LICENSE_BYTES = 157609
APPORT = b"enabled=0\n"
INPUT_LIMIT = 1048576
OUTPUT_LIMIT = 16777216
HOST_PATH = "/usr/local/bin:/usr/bin:/bin"
PYTHON_ROOTS = (
    "/usr/lib/python3.12",
    "/usr/lib/python3/dist-packages",
    "/usr/local/lib/python3.12/dist-packages",
)
PRODUCTION_MASKS = (
    "/etc/tadazz-ai-support",
    "/opt/tadazz-ai-support",
    "/var/lib/tadazz-ai-support",
)
CACHE_DIRS = ("cache", "data", "tmp", "node-cache", "home", "python-cache")
HELPER_NAMES = (
    "bash", "mkdir", "chmod", "rm", "mv", "sha256sum", "stat", "cp",
    "basename", "cat", "sqlite3", "python3",
)
OBSERVER_NAMES = (
    "git", "systemctl", "systemd-run", "journalctl", "ldconfig",
)
REPOSITORY_HELPER = "scripts/qa/ci_support_service.py"
REPOSITORY_WORKFLOW = ".github/workflows/tql-support-service.yml"
PROPS = [
    "MainPID", "InvocationID", "ControlGroup", "LoadState", "ActiveState",
    "SubState", "Result", "ExecMainCode", "ExecMainStatus", "ExecStart",
    "MemoryCurrent", "MemoryPeak", "TasksMax", "MemoryMax", "MemorySwapMax",
    "CPUQuotaPerSecUSec", "RuntimeMaxUSec", "TimeoutStopUSec", "PrivateNetwork",
    "PrivateMounts", "RestrictAddressFamilies", "ReadOnlyPaths", "ReadWritePaths",
    "ProtectSystem", "NoNewPrivileges", "KillMode", "User", "Group",
    "ProtectHome", "BindReadOnlyPaths", "InaccessiblePaths", "LimitFSIZE",
]
PLAN = None
BASE = None
SOURCE = None
OUT = None
INPUT = None
UNIT = None
OWNER_UID = None
OWNER_GID = None
HOST_TOOLCHAIN_SUBSTAGE = None


def require(value, message):
    if not value:
        raise RuntimeError(message)


def digest_bytes(data):
    return hashlib.sha256(data).hexdigest()


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode()


def file_identity(path):
    value = pathlib.Path(path).lstat()
    return {
        "device": value.st_dev, "inode": value.st_ino,
        "uid": value.st_uid, "gid": value.st_gid,
        "mode": stat.S_IMODE(value.st_mode), "nlink": value.st_nlink,
        "bytes": value.st_size, "mtimeNs": str(value.st_mtime_ns),
        "ctimeNs": str(value.st_ctime_ns),
    }


def ordinary(path, uid=None, mode=None):
    path = pathlib.Path(path)
    value = path.lstat()
    require(stat.S_ISREG(value.st_mode) and not path.is_symlink(), "Non-regular input")
    require(str(path.resolve()) == str(path), "Unadmitted ancestor alias")
    require(not value.st_mode & 0o022, "Writable shared input")
    if uid is not None:
        require(value.st_uid == uid, "Input owner mismatch")
    if mode is not None:
        require(stat.S_IMODE(value.st_mode) == mode, "Input mode mismatch")
    return value


def pin_file(path, uid=None):
    path = pathlib.Path(path)
    before = file_identity(path)
    ordinary(path, uid)
    value = sha(path)
    require(file_identity(path) == before, "Input changed while hashing")
    return {"path": str(path), "sha256": value, "bytes": before["bytes"], "identity": before}


def path_binding(path):
    path = pathlib.Path(path)
    if not os.path.lexists(path):
        return {"path": str(path), "exists": False}
    value = path.lstat()
    require(stat.S_ISDIR(value.st_mode) or stat.S_ISREG(value.st_mode) or stat.S_ISLNK(value.st_mode),
            "Nonordinary host dependency path")
    require(value.st_uid == 0 and (path.is_symlink() or not value.st_mode & 0o022), "Untrusted host path")
    return {
        "path": str(path), "exists": True, "canonical": str(path.resolve()),
        "symlink": os.readlink(path) if path.is_symlink() else None,
        "identity": file_identity(path),
    }


def exclusive(path, data, uid, gid, mode=0o600):
    path = pathlib.Path(path)
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    try:
        os.fchmod(descriptor, mode)
        os.fchown(descriptor, uid, gid)
        with os.fdopen(descriptor, "wb", closefd=False) as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
    finally:
        os.close(descriptor)
    value = ordinary(path, uid, mode)
    require(value.st_nlink == 1 and path.read_bytes() == data, "Exclusive write readback failed")
    return {"path": str(path), "bytes": len(data), "sha256": digest_bytes(data)}


def directory(path, uid, gid):
    path = pathlib.Path(path)
    require(not os.path.lexists(path), "Owned directory already exists")
    path.mkdir(mode=0o700)
    os.chmod(path, 0o700)
    os.chown(path, uid, gid)
    require(str(path.resolve()) == str(path), "Owned directory ancestor alias")
    value = path.lstat()
    require(stat.S_ISDIR(value.st_mode) and stat.S_IMODE(value.st_mode) == 0o700
            and value.st_uid == uid and value.st_gid == gid, "Owned directory readback failed")


def descendants(parent, path, uid, gid):
    parent, path = pathlib.Path(parent), pathlib.Path(path)
    current = parent
    for part in path.relative_to(parent).parts:
        require(part not in ("", ".", ".."), "Invalid owned component")
        current = current / part
        if not os.path.lexists(current):
            directory(current, uid, gid)
        value = current.lstat()
        require(stat.S_ISDIR(value.st_mode) and not current.is_symlink()
                and value.st_uid == uid and value.st_gid == gid
                and stat.S_IMODE(value.st_mode) == 0o700, "Owned ancestor mismatch")


def save(path, value):
    path = pathlib.Path(path)
    require(path.is_relative_to(OUT) or path.parent == BASE, "Receipt outside private controller")
    return exclusive(path, json_bytes(value), OWNER_UID, OWNER_GID)


def metadata_command(argv, timeout=5, maximum=1048576):
    completed = subprocess.run(argv, env={"PATH": HOST_PATH, "LANG": "C.UTF-8",
                                         "LC_ALL": "C.UTF-8", "PYTHONDONTWRITEBYTECODE": "1"},
                               capture_output=True, timeout=timeout)
    require(len(completed.stdout) + len(completed.stderr) <= maximum, "Metadata output bound")
    require(completed.returncode == 0, "Required host metadata command failed")
    return completed.stdout


def git_command(repo, uid, gid, argv):
    # The checked-out repository remains owned by the original runner.
    # No safe.directory/global config or Git index mutation is needed.
    completed = subprocess.run(
        ["/usr/bin/git", "-C", str(repo), *argv],
        user=uid, group=gid, extra_groups=[],
        env={"PATH": HOST_PATH, "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8",
             "GIT_NO_LAZY_FETCH": "1", "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0",
             "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null"},
        capture_output=True, timeout=5,
    )
    require(completed.returncode == 0 and len(completed.stdout) <= INPUT_LIMIT,
            "Exact source Git observation failed")
    return completed.stdout


def safe_component(value):
    require(re.fullmatch(r"[a-zA-Z0-9._-]+", value or "") is not None, "Invalid event component")
    return value

SOURCE_PATHS = [
  "services/tadazz-ai-support/answers.mjs",
  "services/tadazz-ai-support/answers.test.mjs",
  "services/tadazz-ai-support/channel-store.mjs",
  "services/tadazz-ai-support/deployment/backup-restore.sh",
  "services/tadazz-ai-support/dynamic-runtime.test.mjs",
  "services/tadazz-ai-support/hardening.test.mjs",
  "services/tadazz-ai-support/http.test.mjs",
  "services/tadazz-ai-support/identity.mjs",
  "services/tadazz-ai-support/ingress.mjs",
  "services/tadazz-ai-support/knowledge.mjs",
  "services/tadazz-ai-support/main.mjs",
  "services/tadazz-ai-support/model-usage.test.mjs",
  "services/tadazz-ai-support/model.mjs",
  "services/tadazz-ai-support/native-chat.mjs",
  "services/tadazz-ai-support/native-chat.test.mjs",
  "services/tadazz-ai-support/native-http.test.mjs",
  "services/tadazz-ai-support/native-ui.mjs",
  "services/tadazz-ai-support/native-ui.test.mjs",
  "services/tadazz-ai-support/outbox.mjs",
  "services/tadazz-ai-support/policy.mjs",
  "services/tadazz-ai-support/protocol.mjs",
  "services/tadazz-ai-support/runtime.mjs",
  "services/tadazz-ai-support/runtime.test.mjs",
  "services/tadazz-ai-support/server.mjs",
  "services/tadazz-ai-support/support-catalog.json",
  "services/tadazz-ai-support/test-support.mjs",
  "services/tadazz-ai-support/transports.mjs",
  "services/tadazz-ai-support/voice-synthesis.mjs",
  "services/tadazz-ai-support/voice/prompts.json",
  "services/tadazz-ai-support/voice/render-prompts.mjs",
  "services/tadazz-ai-support/voice/support-audio.py",
  "services/tadazz-ai-support/voice/support-fastagi.py",
  "services/tadazz-ai-support/voice/support-fastagi.test.mjs"
]
SELECTED_TESTS = [
  "answers.test.mjs",
  "dynamic-runtime.test.mjs",
  "hardening.test.mjs",
  "http.test.mjs",
  "model-usage.test.mjs",
  "native-chat.test.mjs",
  "native-http.test.mjs",
  "native-ui.test.mjs",
  "runtime.test.mjs",
  "voice/support-fastagi.test.mjs"
]
EXPECTED_NAMES = [
  "knowledge retrieval uses original bilingual facts and excludes internal paths and routes",
  "generated answer uses current question and bounded evidence without a topic selector",
  "invalid citation, extra authority field, URL, or arbitrary navigation cannot reach a customer",
  "live snapshot citations require explicit uncertainty and verification",
  "empty knowledge, disabled provider, aborted request and insufficient reservation spend nothing",
  "provider request redacts identifiers and bounds conversation without account or game state",
  "provider failure never falls back to a prepared knowledge answer",
  "answer validation rejects only NUL among C0 controls and preserves other text guards",
  "answer validation preserves native string coercion at the existing text read",
  "dynamic runtime returns generated grounded text and keeps only bounded redacted session context",
  "new catalog areas can answer without bypassing the original explicit scope refusal",
  "unverified, caller-ID sensitive and expired entitlement requests never invoke response generation",
  "provider absence or invalid cited evidence produces human intake instead of a canned answer",
  "licence loss, human takeover or tenant rebind during generation suppresses stale output",
  "duplicate event performs one generation and settles the text reservation only once",
  "voice turn shares one deadline and keeps the single conservative ASR/model/TTS turn reservation",
  "invalid speech or takeover while synthesizing never returns generated playback",
  "voice return-to-game and caller-ID sensitive controls remain deterministic without generation or synthesis",
  "operator takeover or support-data erasure removes ephemeral conversation at the next existing worker tick",
  "aborted generation hands off only the still-owned session and never continues to speech",
  "shared cancellation prevents an already-expired signed authority request without changing its default cap",
  "stale generated reply cannot erase a replacement session's conversation or take it over",
  "rebind during initial voice authority or ASR cannot mutate the replacement conversation",
  "same-session continuations use previous context without admitting unrelated or explicit refused requests",
  "1. Channel decoupling: Crisp + Resend starts cleanly without Meta creds; partial Meta fails closed",
  "1b. Channel decoupling: Resend email delivers immediately while unconfigured WhatsApp is marked skipped_unconfigured",
  "2. Env-configurable pilot caps and strict validation",
  "2b. P0 emergencyIncidentId is wired in runtime so P0 reserve is reachable for affected scope only",
  "2c. Voice single-charge fix: voiceTurn reserves cost ONCE and settleUsage settles real cost",
  "2d. Budget 80% and 100% owner alerts are emitted and deduped",
  "3. Outbox receipt race: delivery webhook arriving while sending/in_flight settles immediately",
  "3b. Bounded P0 unacknowledged reminders: max 2 reminders at 10m intervals; ack stops them",
  "3c. Crisp bot-echo prevention (fingerprint & content) + non-text attachment localized replies",
  "3d. Crisp tier plugin default and website fallback",
  "5. Model slug validation, ASR model override & language hint",
  "5b. Zombie voice slot reaper unblocks account after grace window without losing reservation",
  "6. Schema migrations (PRAGMA user_version), full retention maintain() & operator GDPR export/delete",
  "6b. deployment/backup-restore.sh online backup, 0600 permissions, verify & restore roundtrip",
  "7. ChannelStore tier column migration, idempotency, upgrade & downgrade protection",
  "7b. Knowledge guards: isSensitiveRequest & isReturnToGame (EN + HE)",
  "7c. WhatsApp auto-recognition, sensitive guard, pairing upgrade, and unrecognized/expired rejections",
  "7d. Voice /internal/voice/eligible, /internal/voice/begin-caller, return_to_game & extra_verify over signed HTTP",
  "7e. resolveSupportConfig derives phoneLookupUrl from authorityUrl and honors TAS_PHONE_LOOKUP_URL",
  "real loopback HTTP: signed issue, Crisp pairing, verified incident, four deliveries, signed Resend receipt",
  "incomplete or invalid provider usage keeps the conservative reservation",
  "complete integer usage settles once at the unchanged estimate",
  "unknown usage reaches the local budget cap before another model call",
  "native authenticated conversation uses the existing web quota while Crisp remains disabled",
  "native context resumes for the authenticated game and is empty for another account or game",
  "native disabled flag and expired entitlement never reserve or call the provider",
  "native explicit human handoff blocks subsequent generation and clears remembered context",
  "native pending turn cannot publish after human takeover, and concurrent turn cannot charge twice",
  "native unavailable navigation never reaches the provider projection and prompt controls remain deterministic",
  "native cancellation and failed generation preserve the conservative budget and never leak an answer",
  "native end closes only its own session, cancels pending work and preserves a human takeover",
  "native client cancellation during authority preserves AI custody for a later drawer reopen",
  "native client cancellation during generation keeps prior bounded context without human takeover",
  "native End after client abort cannot be converted into human custody by the finishing old turn",
  "native human handoff before the first message or after binding expiry persists without admitting AI spend",
  "native actual response deadline still hands over while benign drawer cancellation does not",
  "signed native local HTTP streams real milestones and a grounded answer, resumes state and hands off",
  "native UI admits the original declarative components and only supplied target and fact IDs",
  "native UI rejects malformed, cyclic, oversized and nonregistered structures",
  "native responder generates a grounded JSON answer plus optional actual OpenUI Lang within the original reservation",
  "invalid optional UI keeps the valid grounded text instead of making a second model call",
  "native UI rejects every raw C0 code point inside quoted tokens",
  "native UI preserves JSON-escaped controls and supplied opaque IDs",
  "signed bridge rejects tampering, wrong route, replay, stale signature",
  "unlinked public chat remains human, no model",
  "signed channel pairing followed by paid support, replay protected",
  "off-topic never reaches model and closes after two",
  "active licence rechecked at each turn",
  "verified live failure immediately generates four durable alerts without model",
  "mere question about phone does not trigger old error incident",
  "authority outage retains suspected urgent live issue",
  "cross-channel same account cannot use two model sessions",
  "human takeover silences bot",
  "voice pre-auth, bounded ASR, signed hangup slot release",
  "durable encrypted inbox, dedup and erase payload",
  "uncertain in-flight job not replayed",
  "Crisp signed inbound excludes bot and other workspace",
  "Meta signed message and receipt, rejects wrong number",
  "provider reply APIs bounded and fake fetch only",
  "model only allowed enum, never arbitrary generated answer",
  "unresolved repeated blocking report produces clearly labelled incident",
  "bridge signature keeps the documented wire frame independently of verify",
  "support-fastagi.py: loopback call tracks elapsed seconds internally and plays localized fallback on HTTP outage",
  "support-fastagi.py: verify_manifest validates all 40 prompts and caller mode supports begin-caller and * return-to-game",
  "support-fastagi.py: generated signed voice audio plays privately and star returns to game after cleanup"
]
REVIEWED_STARTUP_CONTENT = {
  "/etc/python3.12/sitecustomize.py": "43d81125d92376b1a69d53a71126a041cc9a18d8080e92dea0a2ae23be138b1e",
  "/usr/lib/python3/dist-packages/apport_python_hook.py": "2aac4de740babcc6038483cccc7fa71f7f06405da9b9d102aafe8ac55f509c4b",
  "/usr/lib/python3/dist-packages/_distutils_hack/__init__.py": "46849a60a7cc85189cf6b5ac62b3f135004862ce6a96540a81c95ef6fbc4dc3e",
  "/usr/lib/python3/dist-packages/distutils-precedence.pth": "2638ce9e2500e572a5e0de7faed6661eb569d1b696fcba07b0dd223da5f5d224",
  "/usr/lib/python3/dist-packages/zope.interface-6.1-nspkg.pth": "4961151fe8c45ac298acbd2aa02e86049692b71fe22b11a8018f4f432705542e"
}

def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()

def sha(p):
 h=hashlib.sha256()
 with pathlib.Path(p).open("rb") as f:
  for b in iter(lambda:f.read(1048576),b""):h.update(b)
 return h.hexdigest()

def loopback_network_check(pid,supervisor_namespace=None):
 p=pathlib.Path("/proc")/str(pid);namespace=os.readlink(p/"ns/net")
 if supervisor_namespace is not None:assert namespace!=supervisor_namespace,"Network namespace is not private"
 text=(p/"net/dev").read_text();assert len(text.encode())<=65536
 interfaces=sorted(line.split(":",1)[0].strip() for line in text.splitlines()[2:] if ":" in line)
 assert interfaces==["lo"],("Non-loopback network interface",interfaces)
 v4=(p/"net/route").read_text();v6=(p/"net/ipv6_route").read_text()
 assert len(v4.encode())+len(v6.encode())<=65536,"Route observation bound"
 ipv4=[];ipv6=[]
 for line in v4.splitlines()[1:]:
  if not line.strip():continue
  row=line.split();assert len(row)>=11 and row[0]=="lo",("Non-loopback IPv4 route",row)
  dest=int(row[1],16);flags=int(row[3],16);gateway=int(row[2],16)
  assert gateway==0 and (flags&0x200 or (dest&255)==127),("External/default IPv4 route",row)
  ipv4.append(row)
 for line in v6.splitlines():
  if not line.strip():continue
  row=line.split();assert len(row)==10 and row[-1]=="lo",("Non-loopback IPv6 route",row)
  dest=int(row[0],16);prefix=int(row[1],16);next_hop=int(row[4],16);flags=int(row[8],16)
  assert next_hop==0 and (flags&0x200 or (dest==1 and prefix==128)),("External/default IPv6 route",row)
  ipv6.append(row)
 return {"at":now(),"pid":pid,"networkNamespace":namespace,"interfaces":interfaces,"ipv4Routes":ipv4,"ipv6Routes":ipv6,"privateComparedWithSupervisor":supervisor_namespace is not None,"noExternalInterfaceOrRoute":True}

def process(pid):
 p=pathlib.Path("/proc")/str(pid)
 try:
  data=(p/"stat").read_text();tail=data[data.rfind(")")+2:].split()
  status={line.split(":",1)[0]:line.split(":",1)[1].split() for line in (p/"status").read_text().splitlines() if line.startswith(("Uid:","Gid:"))}
  return {"pid":pid,"startTicks":int(tail[19]),"cgroup":(p/"cgroup").read_text().strip(),"mountNamespace":os.readlink(p/"ns/mnt"),"networkNamespace":os.readlink(p/"ns/net"),"uids":[int(v) for v in status["Uid"]],"gids":[int(v) for v in status["Gid"]]}
 except (FileNotFoundError,ProcessLookupError):return None

def namespace_holders(namespace,network_namespace=None):
    if not namespace or not network_namespace:return {"complete":False,"processes":[],"handles":[],"error":"Original mount/network namespace identity missing","closed":False}
    processes=[];mount_processes=[];network_processes=[];handles=[];errors=[];examined=0
    for p in pathlib.Path("/proc").iterdir():
        if not p.name.isdigit():continue
        for kind,wanted,found in (("mnt",namespace,mount_processes),("net",network_namespace,network_processes)):
            try:
                if os.readlink(p/"ns"/kind)==wanted:found.append(int(p.name))
            except (FileNotFoundError,ProcessLookupError):pass
            except PermissionError:errors.append({"pid":int(p.name),"kind":kind+" namespace unreadable"})
        try:
            for fd in (p/"fd").iterdir():
                examined+=1
                if examined>100000:return {"complete":False,"processes":sorted(set(mount_processes+network_processes)),"handles":handles,"errors":errors+["Bounded namespace handle inspection exhausted"],"examinedHandles":examined,"closed":False}
                try:
                    value=os.readlink(fd)
                    if value in (namespace,network_namespace):handles.append({"pid":int(p.name),"fd":fd.name,"namespace":value})
                except (FileNotFoundError,ProcessLookupError):pass
                except PermissionError:errors.append({"pid":int(p.name),"kind":"fd unreadable"})
        except (FileNotFoundError,ProcessLookupError):pass
        except PermissionError:errors.append({"pid":int(p.name),"kind":"fd directory unreadable"})
    processes=sorted(set(mount_processes+network_processes))
    return {"complete":not errors,"processes":processes,"mountProcesses":mount_processes,"networkProcesses":network_processes,"handles":handles,"errors":errors,"examinedHandles":examined,"closed":not errors and not processes and not handles}

def report_summary(log):
 size=log.stat().st_size
 assert size<=16777216,"Original log output bound exceeded"
 text=log.read_bytes().decode("utf-8")
 totals={};rows=[];formats=set();duplicates=[]
 for line in text.splitlines():
  total=re.fullmatch(r"(?:#|\u2139) (tests|suites|pass|fail|cancelled|skipped|todo) ([0-9]+)",line)
  if total:
   key=total.group(1)
   if key in totals:duplicates.append(key)
   totals[key]=int(total.group(2))
  tap=re.fullmatch(r"(ok|not ok) ([0-9]+) - (.+)",line)
  if tap:
   formats.add("tap");rows.append({"title":tap.group(3),"passed":tap.group(1)=="ok","number":int(tap.group(2))})
   continue
  spec=re.fullmatch(r"([\u2714\u2716\u2718]) (.+) \([^()\r\n]*\)",line)
  if spec:
   formats.add("spec");rows.append({"title":spec.group(2),"passed":spec.group(1)=="\u2714"})
 names=[r["title"] for r in rows];expected=PLAN["expectedTestNames"]
 exact=(len(formats)==1 and not duplicates and len(rows)==89 and len(set(names))==89 and set(names)==set(expected)
        and all(r["passed"] for r in rows)
        and totals=={"tests":89,"suites":0,"pass":89,"fail":0,"cancelled":0,"skipped":0,"todo":0})
 return {"formats":sorted(formats),"totals":totals,"duplicateSummaryKeys":duplicates,"caseRows":rows,"exactEightyNinePassed":exact,
         "unrecognizedOrIncompleteRemainsFailure":not exact,"logSha256":sha(log),"logBytes":size}


SYSTEMD_LIBDIR = "/usr/lib/x86_64-linux-gnu/systemd"
SYSTEMD_HELPERS = {"/usr/bin/systemctl", "/usr/bin/systemd-run", "/usr/bin/journalctl"}
SYSTEMD_PRIVATE = {"libsystemd-shared-255.so", "libsystemd-core-255.so"}


def check_runpath(path, tags, paths):
    if paths:
        require(str(path) in SYSTEMD_HELPERS and tags == [29] and paths == [SYSTEMD_LIBDIR],
                "ELF RPATH/RUNPATH requires a separately reviewed resolver")


def systemd_directory():
    directory = pathlib.Path(SYSTEMD_LIBDIR)
    require(directory.resolve(strict=True) == directory and directory.is_dir(),
            "Unexpected systemd resolver directory")
    binding = path_binding(directory)
    # No hwcaps subtrees, aliases, or extra providers ahead of the cache.
    names = sorted(entry.name for entry in directory.iterdir())
    require(set(names) == SYSTEMD_PRIVATE, "Unexpected systemd provider set")
    for name in names:
        ordinary(directory / name, 0)
    return {"binding": binding, "members": names}


def elf_metadata(path):
    """Read ELF64/x86-64 metadata only; never invoke a loader or ldd."""
    path = pathlib.Path(path)
    with path.open("rb") as stream:
        def read_at(offset, length):
            require(0 <= length <= OUTPUT_LIMIT and 0 <= offset
                    and offset + length <= path.stat().st_size, "ELF metadata bound")
            stream.seek(offset)
            data = stream.read(length)
            require(len(data) == length, "Incomplete ELF metadata")
            return data
        header = struct.unpack("<16sHHIQQQIHHHHHH", read_at(0, 64))
        require(header[0][:7] == b"\x7fELF\x02\x01\x01" and header[2] == 62,
                "Unsupported ELF architecture")
        phoff, shoff, phsize, phcount, shsize, shcount = (
            header[5], header[6], header[9], header[10], header[11], header[12])
        require(phsize == 56 and shsize == 64 and phcount < 4096 and 0 < shcount < 65536,
                "Unsupported ELF table")
        sections = [struct.unpack("<IIQQQQIIQQ", read_at(shoff + i * shsize, shsize))
                    for i in range(shcount)]
        interpreter = None
        for i in range(phcount):
            row = struct.unpack("<IIQQQQQQ", read_at(phoff + i * phsize, phsize))
            if row[0] == 3:
                require(interpreter is None, "Duplicate ELF interpreter")
                interpreter = read_at(row[2], row[5]).rstrip(b"\0").decode("ascii")
        needed, soname, search_paths, requirements, definitions = [], None, [], {}, set()
        path_tags = []
        for section in sections:
            kind, offset, size, link = section[1], section[4], section[5], section[6]
            if kind not in (6, 0x6FFFFFFD, 0x6FFFFFFE):
                continue
            require(link < len(sections), "ELF string table outside sections")
            table = sections[link]
            strings = read_at(table[4], table[5])
            data = read_at(offset, size)
            def word(index):
                require(0 <= index < len(strings), "ELF string outside table")
                end = strings.find(b"\0", index)
                require(end >= index, "Unterminated ELF string")
                return strings[index:end].decode("ascii")
            if kind == 6:
                require(len(data) % 16 == 0, "Invalid dynamic entry length")
                for index in range(0, len(data), 16):
                    tag, value = struct.unpack_from("<QQ", data, index)
                    if tag == 1:
                        needed.append(word(value))
                    elif tag == 14:
                        soname = word(value)
                    elif tag in (15, 29):
                        path_tags.append(tag)
                        search_paths.append(word(value))
            elif kind == 0x6FFFFFFE:
                index, seen = 0, set()
                while index < len(data):
                    require(index not in seen and index + 16 <= len(data), "Invalid version need chain")
                    seen.add(index)
                    version, count, filename, aux, following = struct.unpack_from("<HHIII", data, index)
                    require(version == 1 and count < 4096, "Unsupported version need")
                    library = word(filename)
                    cursor = index + aux
                    names = requirements.setdefault(library, set())
                    for _ in range(count):
                        require(cursor + 16 <= len(data), "Invalid version need auxiliary")
                        _, _, _, name, next_aux = struct.unpack_from("<IHHII", data, cursor)
                        names.add(word(name))
                        cursor += next_aux
                    if following == 0:
                        break
                    index += following
            else:
                index, seen = 0, set()
                while index < len(data):
                    require(index not in seen and index + 20 <= len(data), "Invalid version definition chain")
                    seen.add(index)
                    version, _, _, count, _, aux, following = struct.unpack_from("<HHHHIII", data, index)
                    require(version == 1 and count > 0 and index + aux + 8 <= len(data),
                            "Unsupported version definition")
                    name, _ = struct.unpack_from("<II", data, index + aux)
                    definitions.add(word(name))
                    if following == 0:
                        break
                    index += following
    check_runpath(path, path_tags, search_paths)
    require(all("/" not in name for name in needed), "Path-dependent ELF library requirement")
    return {"path": str(path), "interpreter": interpreter, "needed": needed, "soname": soname,
            "versionRequirements": {key: sorted(value) for key, value in requirements.items()},
            "versionDefinitions": sorted(definitions), "rpathRunpath": search_paths}


def private_python_symlink_rejection(error, root, binding, canonical):
    """Bound a rejected binding for the sealed export; never admit its target."""
    if public_python_namespace_failure_code(error) != "PYTHON_SYMLINK_OUTSIDE_ROOTS":
        return None
    if type(root) is not str or root not in PYTHON_ROOTS or type(binding) is not dict:
        return None
    if binding.get("exists") is not True:
        return None
    texts = {
        "root": root, "lexicalPath": binding.get("path"),
        "linkText": binding.get("symlink"), "canonicalAtBinding": binding.get("canonical"),
        "canonicalAtGuard": canonical,
    }
    for value in texts.values():
        if type(value) is not str or not 0 < len(value) <= 4096 or "\0" in value:
            return None
        try:
            if len(value.encode("utf-8")) > 4096:
                return None
        except UnicodeError:
            return None
    if not texts["lexicalPath"].startswith(root + "/"):
        return None
    for key in ("lexicalPath", "canonicalAtBinding", "canonicalAtGuard"):
        path = pathlib.PurePosixPath(texts[key])
        if not path.is_absolute() or ".." in path.parts:
            return None
    identity = binding.get("identity")
    numeric = ("device", "inode", "uid", "gid", "mode", "nlink", "bytes")
    if type(identity) is not dict:
        return None
    for key in numeric:
        value = identity.get(key)
        if type(value) is not int or not 0 <= value <= 18446744073709551615:
            return None
    if identity["uid"] != 0 or identity["mode"] > 0o7777:
        return None
    for key in ("mtimeNs", "ctimeNs"):
        value = identity.get(key)
        if type(value) is not str or re.fullmatch(r"-?(?:0|[1-9][0-9]{0,23})", value) is None:
            return None
    record = {
        "schema": "hosted-python-symlink-rejection-private-v1",
        "guardCode": "PYTHON_SYMLINK_OUTSIDE_ROOTS",
        **texts,
        "lexicalType": "SYMLINK",
        "lexicalIdentity": {key: identity[key] for key in (*numeric, "mtimeNs", "ctimeNs")},
        "targetType": "UNAVAILABLE", "targetObservation": "POST_REJECTION_LSTAT",
        "targetMetadataOnly": True, "admitted": False,
    }
    if len(json_bytes(record)) > 32768:
        return None
    try:
        mode = os.lstat(canonical).st_mode
        record["targetType"] = (
            "REGULAR" if stat.S_ISREG(mode) else
            "DIRECTORY" if stat.S_ISDIR(mode) else
            "SYMLINK" if stat.S_ISLNK(mode) else "OTHER"
        )
    except FileNotFoundError:
        record["targetType"] = "MISSING"
    except OSError:
        pass
    return record


def python_membership(failure_context=None):
    """Bound the fresh host's full Python namespaces, not an inferred import trace."""
    members, directories, files, total = [], [], {}, 0
    for root_text in PYTHON_ROOTS:
        root = pathlib.Path(root_text)
        if not os.path.lexists(root):
            members.append({"path": root_text, "exists": False})
            continue
        require(root.is_dir() and not root.is_symlink(), "Python root is not an ordinary directory")
        for parent, dirs, names in os.walk(root, followlinks=False):
            parent_path = pathlib.Path(parent)
            value = parent_path.lstat()
            require(value.st_uid == 0 and not value.st_mode & 0o022, "Python directory owner/mode")
            directories.append({"path": str(parent_path), "identity": file_identity(parent_path),
                                "members": sorted(dirs + names)})
            for name in sorted(dirs + names):
                path = parent_path / name
                binding = path_binding(path)
                members.append(binding)
                if path.is_symlink():
                    target = path.resolve()
                    try:
                        require(any(target.is_relative_to(pathlib.Path(r)) for r in PYTHON_ROOTS)
                                or target == pathlib.Path("/etc/python3.12/sitecustomize.py"),
                                "Python symlink leaves the admitted roots")
                    except RuntimeError as error:
                        # Diagnostic collection must never replace the original guard failure.
                        try:
                            if type(failure_context) is dict and not failure_context:
                                detail = private_python_symlink_rejection(error, root_text, binding, str(target))
                                if detail is not None:
                                    failure_context.update(detail)
                        except BaseException:
                            pass
                        raise
                    require(not target.is_dir(), "Python directory alias requires review")
                if path.is_file():
                    canonical = str(path.resolve())
                    if canonical not in files:
                        row = pin_file(canonical, 0)
                        files[canonical] = row
                        total += row["bytes"]
            require(len(members) <= 12000 and len(files) <= 10000 and total <= 268435456,
                    "Fresh Python metadata collection bound exceeded")
    # Startup code is permitted only when absent or byte-identical to a previously
    # reviewed startup file. New .pth or customization code is a pre-application blocker.
    startup = []
    for root_text in (*PYTHON_ROOTS, "/usr/lib/python3.12/lib-dynload", "/etc/python3.12"):
        root = pathlib.Path(root_text)
        candidates = sorted(root.glob("*.pth")) if root.is_dir() else []
        candidates += [root / "sitecustomize.py", root / "usercustomize.py"]
        for path in candidates:
            binding = path_binding(path)
            startup.append(binding)
            if binding["exists"]:
                canonical = pathlib.Path(binding["canonical"])
                expected = REVIEWED_STARTUP_CONTENT.get(str(path), REVIEWED_STARTUP_CONTENT.get(str(canonical)))
                require(expected is not None and sha(canonical) == expected,
                        "Unreviewed Python startup code")
                files.setdefault(str(canonical), pin_file(canonical, 0))
    for path_text in ("/usr/lib/python3/dist-packages/apport_python_hook.py",
                      "/usr/lib/python3/dist-packages/_distutils_hack/__init__.py"):
        if pathlib.Path(path_text).exists():
            require(sha(path_text) == REVIEWED_STARTUP_CONTENT[path_text],
                    "Unreviewed Python startup helper")
    # These would precede the admitted standard/system roots under Python 3.12.
    absent = ["/usr/lib/python312.zip", "/usr/local/lib/python3.12/site-packages"]
    for path in absent:
        require(not os.path.lexists(path), "Additional Python resolution root requires review")
    return {"members": members, "directories": directories, "files": list(files.values()),
            "startup": startup, "requiredAbsent": absent,
            "collectionKind": "BOUNDED_COMPLETE_HOST_PYTHON_NAMESPACES_NOT_RUNTIME_IMPORT_TRACE",
            "totalBytes": total}


def host_toolchain(node, setup_uid, failure_context=None):
    global HOST_TOOLCHAIN_SUBSTAGE
    HOST_TOOLCHAIN_SUBSTAGE = "platform_admission"
    require(os.uname().machine == "x86_64" and sys.version_info[:2] == (3, 12),
            "This reviewed hosted adapter requires Linux x86-64/system Python 3.12")
    require(pathlib.Path("/sys/fs/cgroup/cgroup.controllers").is_file(), "cgroup v2 unavailable")
    require(not os.path.lexists("/etc/ld.so.preload"), "Unreviewed loader preload")
    root_files, bindings, resolved = {}, [], {}
    HOST_TOOLCHAIN_SUBSTAGE = "node_binary_admission"
    node = pathlib.Path(node).resolve()
    require(node.is_relative_to(pathlib.Path("/opt/hostedtoolcache")),
            "Node must come from the selected hosted toolcache, outside protected home")
    node_pin = pin_file(node)
    require(node_pin["identity"]["uid"] in (0, setup_uid), "Unexpected setup-node owner")
    require((node_pin["bytes"], node_pin["sha256"]) == (NODE_BYTES, NODE_SHA256),
            "Exact original Node 24.22.0 executable required")
    HOST_TOOLCHAIN_SUBSTAGE = "node_license_admission"
    license_path = node.parent.parent / "LICENSE"
    license_pin = pin_file(license_path)
    require(license_pin["identity"]["uid"] in (0, setup_uid), "Unexpected Node license owner")
    require((license_pin["bytes"], license_pin["sha256"]) == (LICENSE_BYTES, LICENSE_SHA256),
            "Original Node license pin mismatch")
    root_files[str(node)] = node_pin
    root_files[str(license_path)] = license_pin
    HOST_TOOLCHAIN_SUBSTAGE = "helper_resolution"
    for name in (*HELPER_NAMES, *OBSERVER_NAMES):
        search = HOST_PATH if name in HELPER_NAMES else HOST_PATH + ":/usr/sbin:/sbin"
        # Preserve the original PATH order, including the absence of every earlier candidate.
        selected = None
        for folder in search.split(":"):
            candidate = pathlib.Path(folder) / name
            binding = path_binding(candidate)
            bindings.append(binding)
            if candidate.is_file() and os.access(candidate, os.X_OK):
                selected = candidate.resolve()
                break
        require(selected is not None, "Required original host helper is absent: " + name)
        resolved[name] = str(selected)
        root_files[str(selected)] = pin_file(selected, 0)
    require(resolved["python3"] == "/usr/bin/python3.12",
            "Original PATH-selected Python must be system Python 3.12")
    require(resolved["sqlite3"] == "/usr/bin/sqlite3",
            "Original sqlite3-first backup branch is required; no fallback installation")
    HOST_TOOLCHAIN_SUBSTAGE = "python_namespace_admission"
    python = python_membership(failure_context)
    for row in python["files"]:
        root_files[row["path"]] = row
    HOST_TOOLCHAIN_SUBSTAGE = "system_file_admission"
    cache_before = pin_file("/etc/ld.so.cache", 0)
    root_files[cache_before["path"]] = cache_before
    root_files["/etc/os-release"] = pin_file(pathlib.Path("/etc/os-release").resolve(), 0)
    apport = pin_file("/etc/default/apport", 0)
    HOST_TOOLCHAIN_SUBSTAGE = "loader_provider_index"
    # Ubuntu ships a dpkg trigger shell wrapper. Pin both files and use the
    # canonical ELF directly for the read-only cache query.
    ldconfig = resolved["ldconfig"]
    if ldconfig == "/usr/sbin/ldconfig" and root_files[ldconfig]["sha256"] == (
            "bfd5df90c7f070feab584435f106f254ffffaa268a04de5b5c3bd61d59c092f3"):
        ldconfig = "/usr/sbin/ldconfig.real"
        bindings.append(path_binding(ldconfig))
        root_files[ldconfig] = pin_file(ldconfig, 0)
    else:
        elf_metadata(ldconfig)
    cache_text = metadata_command([ldconfig, "-p"]).decode()
    providers = {}
    for line in cache_text.splitlines():
        match = re.fullmatch(r"\s*(\S+) \(([^()]*)\) => (\S+)", line)
        if match and "x86-64" in match.group(2):
            providers.setdefault(match.group(1), set()).add(str(pathlib.Path(match.group(3)).resolve()))
    require(pin_file("/etc/ld.so.cache", 0) == cache_before, "Loader cache changed during collection")
    HOST_TOOLCHAIN_SUBSTAGE = "elf_dependency_closure"
    systemd = systemd_directory()
    queue = [str(node), ldconfig, *(v for k, v in resolved.items() if k != "ldconfig")]
    queue += [row["path"] for row in python["files"] if row["path"].endswith(".so")]
    elf_rows, requirements = {}, []
    while queue:
        current = queue.pop(0)
        if current in elf_rows:
            continue
        require(len(elf_rows) < 256, "Host ELF closure bound")
        row = elf_metadata(current)
        elf_rows[current] = row
        if current not in root_files:
            root_files[current] = pin_file(current, 0)
        if row["interpreter"]:
            interp = pathlib.Path(row["interpreter"])
            bindings.append(path_binding(interp))
            require(interp.resolve() == pathlib.Path("/usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2"),
                    "Unexpected x86-64 ELF interpreter")
            root_files[str(interp.resolve())] = pin_file(interp.resolve(), 0)
            queue.append(str(interp.resolve()))
        for library in row["needed"]:
            candidates = providers.get(library, set())
            if row["rpathRunpath"] and library in SYSTEMD_PRIVATE:
                private_path = str(pathlib.Path(SYSTEMD_LIBDIR) / library)
                bindings.append(path_binding(private_path))
                candidates = candidates | {private_path}
            require(len(candidates) == 1, "Missing or ambiguous default ELF provider: " + library)
            provider = next(iter(candidates))
            require(pathlib.Path(provider).is_relative_to(pathlib.Path("/usr/lib")),
                    "Host ELF provider outside system library root")
            queue.append(provider)
            required = row["versionRequirements"].get(library, [])
            requirements.append({"consumer": current, "soname": library, "provider": provider,
                                 "versions": required})
    HOST_TOOLCHAIN_SUBSTAGE = "elf_version_requirements"
    for row in requirements:
        require(set(row["versions"]) <= set(elf_rows[row["provider"]]["versionDefinitions"]),
                "Required GNU symbol version unavailable")
    HOST_TOOLCHAIN_SUBSTAGE = "resolver_binding_bookend"
    # The same default-cache resolution paths and all canonical files remain pinned.
    for row in requirements:
        for candidate_line in cache_text.splitlines():
            match = re.fullmatch(r"\s*(\S+) \(([^()]*)\) => (\S+)", candidate_line)
            if match and match.group(1) == row["soname"] and "x86-64" in match.group(2):
                bindings.append(path_binding(match.group(3)))
    # Deduplicate only identical path observations; a changed duplicate is an error.
    unique = {}
    for row in bindings:
        previous = unique.setdefault(row["path"], row)
        require(previous == row, "Host path changed during collection")
    HOST_TOOLCHAIN_SUBSTAGE = "metadata_bound"
    result = {
        "schema": "fresh-hosted-service89-toolchain-v1", "observedAt": now(),
        "machine": os.uname().machine, "hostname": os.uname().nodename,
        "pythonVersion": list(sys.version_info[:3]), "resolvedHelpers": resolved,
        "files": sorted(root_files.values(), key=lambda row: row["path"]),
        "pathBindings": sorted(unique.values(), key=lambda row: row["path"]),
        "pythonMembership": {key: value for key, value in python.items() if key != "files"},
        "systemdDirectory": systemd,
        "originalApportConfig": apport, "node": node_pin, "license": license_pin,
        "staticElf": {"files": list(elf_rows.values()), "requirements": requirements,
                      "allRequirementsSatisfied": True, "loaderWasNotExecuted": True},
        "sqliteSelection": "ORIGINAL_SQLITE3_FIRST_BRANCH",
        "awsIdentityOrRuntimeAcceptanceReused": False,
    }
    require(len(json_bytes(result)) <= 8 * 1048576, "Hosted toolchain metadata bound")
    HOST_TOOLCHAIN_SUBSTAGE = "toolchain_bookend"
    check_host_toolchain(result, private=False)
    HOST_TOOLCHAIN_SUBSTAGE = "complete"
    return result


def check_host_toolchain(toolchain, private):
    require(not os.path.lexists("/etc/ld.so.preload"), "Loader preload appeared")
    for row in toolchain["files"]:
        require(pin_file(row["path"], row["identity"]["uid"]) == row, "Host dependency changed")
    for row in toolchain["pathBindings"]:
        require(path_binding(row["path"]) == row, "Host resolver binding changed")
    require(systemd_directory() == toolchain["systemdDirectory"], "Systemd provider directory changed")
    membership = toolchain["pythonMembership"]
    for row in membership["directories"]:
        path = pathlib.Path(row["path"])
        require(file_identity(path) == row["identity"]
                and sorted(item.name for item in path.iterdir()) == row["members"],
                "Python directory membership changed")
    for row in membership["members"] + membership["startup"]:
        require(path_binding(row["path"]) == row, "Python resolver binding changed")
    for path in membership["requiredAbsent"]:
        require(not os.path.lexists(path), "Python resolution root appeared")
    if private:
        path = pathlib.Path("/etc/default/apport")
        require(sha(path) == digest_bytes(APPORT) and os.statvfs(path).f_flag & os.ST_RDONLY,
                "Private read-only Apport context mismatch")
    else:
        row = toolchain["originalApportConfig"]
        require(pin_file(row["path"], 0) == row, "Original host Apport configuration changed")
    return {"matches": True, "filePins": len(toolchain["files"]),
            "pathBindings": len(toolchain["pathBindings"]),
            "pythonNamespaceMembers": len(membership["members"]),
            "staticElfFiles": len(toolchain["staticElf"]["files"]),
            "hostedFreshIdentity": True, "awsIdentityReused": False}


def initialize(plan_path):
    global PLAN, BASE, SOURCE, OUT, INPUT, UNIT, OWNER_UID, OWNER_GID
    plan_path = pathlib.Path(plan_path)
    PLAN = json.loads(plan_path.read_bytes())
    BASE = plan_path.parent
    SOURCE = pathlib.Path(PLAN["receiverRoot"])
    OUT = BASE / "run01"
    INPUT = pathlib.Path(PLAN["admittedInputRoot"])
    UNIT = PLAN["unit"]
    OWNER_UID, OWNER_GID = PLAN["ownerUid"], PLAN["ownerGid"]


def owned(path, directory=False):
    path = pathlib.Path(path)
    value = path.lstat()
    require(value.st_uid == OWNER_UID and value.st_gid == OWNER_GID
            and str(path.resolve()) == str(path)
            and path.is_relative_to(pathlib.Path(PLAN["namespace"]["path"])),
            "Owned path identity mismatch")
    if directory:
        require(stat.S_ISDIR(value.st_mode) and stat.S_IMODE(value.st_mode) == 0o700,
                "Owned directory mode/type mismatch")
    else:
        require(stat.S_ISREG(value.st_mode) and value.st_nlink == 1
                and stat.S_IMODE(value.st_mode) == 0o600, "Owned file mode/type mismatch")
    return value


def namespace_check():
    root = pathlib.Path(PLAN["namespace"]["path"])
    value = owned(root, directory=True)
    require((value.st_dev, value.st_ino) ==
            (PLAN["namespace"]["device"], PLAN["namespace"]["inode"]), "Namespace replaced")
    owner = root / "OWNER.json"
    owned(owner)
    require(sha(owner) == PLAN["namespace"]["ownerSha256"], "Namespace owner receipt changed")
    for path in (BASE, INPUT):
        owned(path, directory=True)
    owned(BASE / "ci_support_service.py")
    owned(BASE / "PLAN.json")
    owned(BASE / "TOOLCHAIN.json")
    require(sha(BASE / "ci_support_service.py") == PLAN["controllerSha256"],
            "Hosted controller changed")
    require(sha(BASE / "TOOLCHAIN.json") == PLAN["toolchainSha256"],
            "Hosted dependency binding changed")
    return {"matches": True, "ownerUid": OWNER_UID, "ownerGid": OWNER_GID,
            "namespace": str(root), "ownerSha256": PLAN["namespace"]["ownerSha256"]}


def input_check():
    expected = set()
    for row in PLAN["inputs"]:
        path = INPUT / row["path"]
        value = owned(path)
        require(value.st_size == row["bytes"] and sha(path) == row["sha256"],
                "Original immutable input changed")
        expected.add(str(path))
    actual = set()
    for path in INPUT.rglob("*"):
        if path.is_dir():
            owned(path, directory=True)
        else:
            owned(path)
            actual.add(str(path))
    require(actual == expected and len(expected) == 35, "Original 35-input membership mismatch")
    require(sum(row["bytes"] for row in PLAN["inputs"]) <= INPUT_LIMIT, "Original 1 MiB input bound")
    return {"matches": True, "gitInputs": 34, "privateContexts": 1, "inputFiles": 35}


def source_check():
    for row in PLAN["inputs"]:
        path = SOURCE / row["path"]
        value = owned(path)
        require(value.st_size == row["bytes"] and sha(path) == row["sha256"],
                "Executed source changed")
    return {"matches": True, "sourceFiles": 33, "configurationFiles": 2}


def tool_check():
    namespace_check()
    toolchain = json.loads((BASE / "TOOLCHAIN.json").read_bytes())
    return check_host_toolchain(toolchain, private=os.geteuid() == OWNER_UID)


def output_bytes():
    total = 0
    # Preserve the original SOURCE + run01 accounting. Fixed control metadata is
    # independently capped at admission; it is never an alternative writable area.
    for root in (SOURCE, OUT):
        if not root.exists():
            continue
        for parent, dirs, files in os.walk(root, followlinks=False):
            dirs[:] = [name for name in dirs if not pathlib.Path(parent, name).is_symlink()]
            for name in files:
                path = pathlib.Path(parent, name)
                if not path.is_symlink():
                    total += path.stat().st_size
    return total


def namespace_bytes():
    root = pathlib.Path(PLAN["namespace"]["path"])
    total = 0
    for parent, dirs, files in os.walk(root, followlinks=False):
        dirs[:] = [name for name in dirs if not pathlib.Path(parent, name).is_symlink()]
        for name in files:
            path = pathlib.Path(parent, name)
            if not path.is_symlink():
                total += path.stat().st_size
    return total


def guard(phase, allow_unit=False):
    mem = {line.split(":", 1)[0]: int(line.split(":", 1)[1].split()[0]) * 1024
           for line in pathlib.Path("/proc/meminfo").read_text().splitlines()
           if line.startswith(("MemAvailable:", "MemTotal:"))}
    result = subprocess.run(
        [PLAN["helpers"]["systemctl"], "list-units", "--state=running", "--no-legend", "--plain"],
        env={"PATH": HOST_PATH, "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8"},
        capture_output=True, text=True, timeout=5)
    require(result.returncode == 0 and len(result.stdout.encode()) <= 1048576,
            "Fresh unit inventory unavailable")
    active = [line.split()[0] for line in result.stdout.splitlines()
              if line.strip() and line.split()[0].startswith("tadazz-")]
    conflicts = [unit for unit in active if not (allow_unit and unit == UNIT)]
    disk = shutil.disk_usage(BASE).free
    size = output_bytes()
    value = {"at": now(), "phase": phase, "memAvailableBytes": mem.get("MemAvailable", 0),
             "diskAvailableBytes": disk, "ownedOutputBytes": size, "activeTadazzUnits": active,
             "conflicts": conflicts, "completeOwnedNamespaceBytes": namespace_bytes()}
    value["admitted"] = mem.get("MemAvailable", 0) >= 4294967296 and disk >= 67108864 and size <= OUTPUT_LIMIT and value["completeOwnedNamespaceBytes"] <= OUTPUT_LIMIT and not conflicts
    require(value["admitted"], "Original fresh resource/admission floor failed")
    return value


def show():
    result = subprocess.run(
        [PLAN["helpers"]["systemctl"], "show", UNIT, *["--property=" + value for value in PROPS]],
        env={"PATH": HOST_PATH, "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8"},
        capture_output=True, text=True, timeout=5)
    require(len(result.stdout.encode()) + len(result.stderr.encode()) <= 1048576,
            "Unit observation output bound")
    state = {line.split("=", 1)[0]: line.split("=", 1)[1]
             for line in result.stdout.splitlines() if "=" in line}
    require(state.get("LoadState") and (result.returncode == 0 or state["LoadState"] == "not-found"),
            "Unit observation failed")
    return state


def binding_check():
    require(PLAN["sourceProjectionKind"] == "EXACT_CHECKED_OUT_HOSTED_COMMIT",
            "Hosted source is not an exact current commit")
    require(PLAN["qualificationBindingsComplete"] is True and not PLAN["pendingBindings"],
            "Hosted input binding incomplete")
    require(PLAN["staticReadsetPaths"] == SOURCE_PATHS and PLAN["selectedTestFiles"] == SELECTED_TESTS
            and PLAN["expectedTestNames"] == EXPECTED_NAMES
            and PLAN["testCwdRelative"] == "services/tadazz-ai-support"
            and PLAN["testArgv"] == [PLAN["nodePath"], "--test", *SELECTED_TESTS],
            "Original source selection/command or 89 identities changed")
    require(len(EXPECTED_NAMES) == len(set(EXPECTED_NAMES)) == 89 and len(SOURCE_PATHS) == 33,
            "Original case/source inventory mismatch")
    require({row["path"] for row in PLAN["inputs"]} ==
            {*SOURCE_PATHS, "package.json", "qualification-context/apport-disabled.conf"},
            "Input scope changed")
    require(PLAN["nodeSha256"] == NODE_SHA256 and PLAN["noAutomaticRetry"] is True,
            "Original Node/no-retry binding changed")
    return {"complete": True, "gitInputs": 34, "privateContextBytes": len(APPORT),
            "declaredCases": 89, "source": PLAN["source"], "sourceTree": PLAN["sourceTree"],
            "priorAwsResultReusedAsCurrent": False}


def stage_source():
    require(not os.path.lexists(SOURCE), "Writable source tree already exists")
    directory(SOURCE, OWNER_UID, OWNER_GID)
    for row in PLAN["inputs"]:
        path = SOURCE / row["path"]
        descendants(SOURCE, path.parent, OWNER_UID, OWNER_GID)
        data = (INPUT / row["path"]).read_bytes()
        require(len(data) == row["bytes"] and digest_bytes(data) == row["sha256"],
                "Original input changed before source copy")
        exclusive(path, data, OWNER_UID, OWNER_GID)
    for name in CACHE_DIRS:
        directory(SOURCE / name, OWNER_UID, OWNER_GID)
    return source_check()


def worker():
    require(os.geteuid() == OWNER_UID and sys.dont_write_bytecode and sys.flags.optimize == 0,
            "Unprivileged non-optimized Python -B worker required")
    started = time.monotonic()
    receipt = {
        "classification": "ORIGINAL_SERVICE89_EXACT_HOSTED_COMMIT_PRIVATE_LOOPBACK",
        "startedAt": now(), "source": PLAN["source"], "sourceTree": PLAN["sourceTree"],
        "stages": [], "declaredCases": 89, "observedNodeCases": None,
        "browserCasesExecuted": 0, "sourceAccepted": False, "allStagesPassed": False,
        "noAutomaticRetry": True,
    }
    try:
        receipt["inputBinding"] = binding_check()
        identity = process(os.getpid())
        save(OUT / "RUNNER_IDENTITY.json", {"at": now(), "process": identity,
                                          "planSha256": sha(BASE / "PLAN.json")})
        deadline = time.monotonic() + 5
        while not (OUT / "RELEASE.json").exists() and time.monotonic() < deadline:
            time.sleep(0.05)
        release = json.loads((OUT / "RELEASE.json").read_bytes())
        require(release["planSha256"] == sha(BASE / "PLAN.json")
                and release["runnerPid"] == os.getpid(), "Actual supervisor release is missing")
        receipt["toolBefore"] = tool_check()
        receipt["sourceBefore"] = source_check()
        receipt["admissionBefore"] = guard("runner-before", True)
        receipt["networkBefore"] = loopback_network_check(os.getpid())
        name = "original-service89"
        source_check()
        stage = {"name": name, "command": PLAN["testArgv"],
                 "cwd": str(SOURCE / PLAN["testCwdRelative"]), "startedAt": now(),
                 "boundSeconds": 20, "admission": guard(name, True), "naturalExit": False}
        receipt["stages"].append(stage)
        log = OUT / (name + ".log")
        started_command = time.monotonic()
        descriptor = os.open(log, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(descriptor, "wb") as stream:
            try:
                completed = subprocess.run(
                    PLAN["testArgv"], cwd=SOURCE / PLAN["testCwdRelative"],
                    env=dict(PLAN["childEnvironment"]), stdout=stream,
                    stderr=subprocess.STDOUT, timeout=20)
                stage.update({"state": "TERMINAL", "returncode": completed.returncode,
                              "naturalExit": completed.returncode >= 0})
            except subprocess.TimeoutExpired:
                stage.update({"state": "COMMAND_TIMEOUT", "returncode": None})
        stage.update({"finishedAt": now(), "elapsedSeconds": round(time.monotonic() - started_command, 4),
                      "log": {"path": str(log), "sha256": sha(log), "bytes": log.stat().st_size}})
        try:
            stage["nativeReport"] = report_summary(log)
            receipt["observedNodeCases"] = stage["nativeReport"]["totals"].get("tests")
        except Exception as error:
            stage["reportUnavailable"] = {"type": type(error).__name__, "message": str(error)}
        save(OUT / (name + "-RESULT.json"), stage)
        require(output_bytes() <= OUTPUT_LIMIT and namespace_bytes() <= OUTPUT_LIMIT, "Owned output budget exceeded")
        require(stage.get("returncode") == 0, "Original selected Node test command failed")
        require(stage.get("nativeReport", {}).get("exactEightyNinePassed") is True,
                "Original report did not prove all exact 89 cases passed")
        receipt["sourceAfter"] = source_check()
        receipt["networkAfter"] = loopback_network_check(os.getpid())
    except BaseException as error:
        receipt["failure"] = {"type": type(error).__name__, "message": str(error)}
    finally:
        try:
            receipt["toolAfter"] = tool_check()
            receipt["inputAfter"] = input_check()
            receipt["sourceFinal"] = source_check()
        except BaseException as error:
            receipt["custodyAfterFailure"] = {"type": type(error).__name__, "message": str(error)}
        group = pathlib.Path("/sys/fs/cgroup/system.slice") / UNIT
        receipt["cgroupMetricsBeforeExit"] = {
            name: (group / name).read_text().strip()
            for name in ("memory.peak", "memory.events", "cpu.stat", "pids.current", "pids.peak", "pids.events")
            if (group / name).exists()
        }
        receipt["finishedAt"] = now()
        receipt["elapsedSeconds"] = round(time.monotonic() - started, 4)
        receipt["ownedOutputBytes"] = output_bytes()
        receipt["allStagesPassed"] = (
            not any(key in receipt for key in ("failure", "custodyAfterFailure"))
            and len(receipt["stages"]) == 1
            and all(stage.get("returncode") == 0 and stage.get("naturalExit")
                    and stage.get("nativeReport", {}).get("exactEightyNinePassed")
                    for stage in receipt["stages"])
            and receipt["ownedOutputBytes"] <= OUTPUT_LIMIT and namespace_bytes() <= OUTPUT_LIMIT
        )
        save(OUT / "RESULT.json", receipt)
    return 0 if receipt["allStagesPassed"] else 1


def markers():
    found, errors = [], []
    needles = {str(BASE / "ci_support_service.py").encode(),
               *[str(SOURCE / PLAN["testCwdRelative"] / name).encode() for name in SELECTED_TESTS]}
    for path in pathlib.Path("/proc").iterdir():
        if not path.name.isdigit():
            continue
        try:
            argv = (path / "cmdline").read_bytes().split(b"\0")
            match = bool(needles.intersection(argv))
            if not match and {name.encode() for name in SELECTED_TESTS}.intersection(argv):
                match = os.readlink(path / "cwd") == str(SOURCE / PLAN["testCwdRelative"])
            if match:
                found.append(int(path.name))
        except (FileNotFoundError, ProcessLookupError):
            pass
        except PermissionError:
            errors.append(int(path.name))
    return {"pids": found, "unreadablePids": errors, "complete": not errors}


def probe(identity, never_launched=False):
    state = show()
    current = process(identity["pid"]) if identity else None
    same = bool(current and identity and current["startTicks"] == identity["startTicks"])
    group = pathlib.Path("/sys/fs/cgroup/system.slice") / UNIT
    pids = []
    if group.exists():
        for path in group.rglob("cgroup.procs"):
            try:
                pids.extend(int(value) for value in path.read_text().split())
            except FileNotFoundError:
                pass
    mark = markers()
    namespace = namespace_holders(identity.get("mountNamespace") if identity else None,
                                  identity.get("networkNamespace") if identity else None)
    closed = (state.get("MainPID") == "0" and state.get("ActiveState") in ("inactive", "failed")
              and not same and not group.exists() and not pids
              and not mark["pids"] and mark["complete"] and (namespace.get("closed", False) or never_launched))
    return {"at": now(), "state": state, "originalProcess": current,
            "originalPidIdentityPresent": same, "cgroupPresent": group.exists(),
            "cgroupPids": sorted(set(pids)), "ownedMarkers": mark, "ownedNamespace": namespace,
            "closed": closed}


def launch_original():
    binding = binding_check()
    before = show()
    require(before.get("MainPID") == "0" and before.get("LoadState") == "not-found"
            and before.get("ActiveState") not in ("active", "activating", "deactivating"),
            "Fresh unit identity already exists")
    require(not os.path.lexists(SOURCE) and not os.path.lexists(OUT), "Attempt paths already exist")
    before_namespace = namespace_check()
    before_inputs, before_tools = input_check(), tool_check()
    fresh = guard("pre-stage")
    directory(OUT, OWNER_UID, OWNER_GID)
    save(OUT / "HOSTED_ADMISSION.json", {"at": now(), "binding": binding, "event": PLAN["hostedEvent"],
                                      "planSha256": sha(BASE / "PLAN.json"), "oneAttempt": True})
    identity = invocation = launched = None
    stop_sent, errors, samples, effective = False, [], [], False
    mismatch = {}
    checkpoint = "STAGING"
    try:
        staged = stage_source()
        save(OUT / "STAGING.json", {"at": now(), "source": staged, "originalInput": before_inputs,
                                  "tools": before_tools, "namespace": before_namespace, "initialAdmission": fresh})
        save(OUT / "ADMISSION.json", guard("pre-launch"))
        properties = [
            "Type=exec", "MemoryMax=1073741824", "MemorySwapMax=0", "CPUQuota=100%", "TasksMax=64",
            "RuntimeMaxSec=90", "TimeoutStopSec=5", "PrivateNetwork=yes", "PrivateMounts=yes",
            "RestrictAddressFamilies=AF_UNIX AF_INET", "ProtectHome=yes",
            "BindReadOnlyPaths=" + str(SOURCE / "qualification-context/apport-disabled.conf") + ":/etc/default/apport",
            "InaccessiblePaths=" + " ".join("-" + value for value in PRODUCTION_MASKS),
            "NoNewPrivileges=yes", "ProtectSystem=strict",
            "ReadOnlyPaths=" + " ".join(PLAN["readOnlyPaths"]),
            "ReadWritePaths=" + str(SOURCE) + " " + str(OUT),
            "WorkingDirectory=" + str(SOURCE), "KillMode=control-group", "LimitFSIZE=16777216",
            "User=" + str(OWNER_UID), "Group=" + str(OWNER_GID),
            "Environment=LANG=C.UTF-8 LC_ALL=C.UTF-8 PYTHONDONTWRITEBYTECODE=1 PYTHONNOUSERSITE=1",
            "UnsetEnvironment=PYTHONPATH PYTHONHOME LD_PRELOAD LD_LIBRARY_PATH LD_AUDIT NODE_OPTIONS",
        ]
        command = [PLAN["helpers"]["systemd-run"], "--quiet", "--collect", "--unit=" + UNIT,
                   *["--property=" + value for value in properties],
                   "/usr/bin/python3", "-B", str(BASE / "ci_support_service.py"),
                   "--worker", "--plan", str(BASE / "PLAN.json")]
        launched = time.monotonic()
        checkpoint = "LAUNCH"
        completed = subprocess.run(command, env={"PATH": HOST_PATH, "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8"},
                                   capture_output=True, text=True, timeout=10)
        save(OUT / "SYSTEMD_LAUNCH.json", {"at": now(), "command": command, "returncode": completed.returncode,
                                         "stdout": completed.stdout, "stderr": completed.stderr})
        require(completed.returncode == 0, "Original bounded unit launch failed")
        checkpoint = "IDENTITY"
        state = show()
        identity, invocation = process(int(state.get("MainPID", "0"))), state.get("InvocationID")
        require(identity and invocation and str(BASE / "ci_support_service.py") in state.get("ExecStart", ""),
                "Missing actual owned process/invocation")
        checkpoint = "READBACK"
        expected = {
            "MemoryMax": "1073741824", "MemorySwapMax": "0", "TasksMax": "64", "CPUQuotaPerSecUSec": "1s",
            "TimeoutStopUSec": "5s", "PrivateNetwork": "yes", "PrivateMounts": "yes",
            "ProtectSystem": "strict", "NoNewPrivileges": "yes", "KillMode": "control-group",
            "User": str(OWNER_UID), "Group": str(OWNER_GID), "ProtectHome": "yes", "LimitFSIZE": "16777216",
        }
        mismatch = {key: {"expected": value, "actual": state.get(key)}
                    for key, value in expected.items() if state.get(key) != value}
        if state.get("RuntimeMaxUSec") not in ("1min 30s", "90s"):
            mismatch["RuntimeMaxUSec"] = state.get("RuntimeMaxUSec")
        for key, values in (
            ("RestrictAddressFamilies", {"AF_UNIX", "AF_INET"}),
            ("ReadOnlyPaths", set(PLAN["readOnlyPaths"])),
            ("ReadWritePaths", {str(SOURCE), str(OUT)}),
            ("InaccessiblePaths", {"-" + value for value in PRODUCTION_MASKS}),
        ):
            if set(state.get(key, "").split()) != values:
                mismatch[key] = state.get(key)
        if identity["uids"] != [OWNER_UID] * 4 or identity["gids"] != [OWNER_GID] * 4:
            mismatch["workerIdentity"] = identity
        status = (pathlib.Path("/proc") / str(identity["pid"]) / "status").read_text()
        status_rows = dict(line.split(":", 1) for line in status.splitlines() if ":" in line)
        require(set(map(int, status_rows["Groups"].split())) <= {OWNER_GID}
                and int(status_rows["CapEff"].strip(), 16) == 0, "Worker has supplementary privilege")
        if identity["mountNamespace"] == os.readlink("/proc/self/ns/mnt"):
            mismatch["mountNamespace"] = "not private"
        expected_bind = str(SOURCE / "qualification-context/apport-disabled.conf") + ":/etc/default/apport"
        if state.get("BindReadOnlyPaths") not in (expected_bind, expected_bind + ":rbind"):
            mismatch["BindReadOnlyPaths"] = state.get("BindReadOnlyPaths")
        checkpoint = "NETWORK"
        network = loopback_network_check(identity["pid"], os.readlink("/proc/self/ns/net"))
        checkpoint = "APPORT"
        private_apport = pathlib.Path("/proc") / str(identity["pid"]) / "root/etc/default/apport"
        original_apport = SOURCE / "qualification-context/apport-disabled.conf"
        require(sha(private_apport) == digest_bytes(APPORT)
                and os.statvfs(private_apport).f_flag & os.ST_RDONLY
                and (private_apport.stat().st_dev, private_apport.stat().st_ino) ==
                    (original_apport.stat().st_dev, original_apport.stat().st_ino),
                "Original private Apport bind is not exact/read-only")
        save(OUT / "START.json", {"at": now(), "unit": UNIT, "state": state, "process": identity,
                                 "invocationId": invocation, "readbackMismatches": mismatch,
                                 "networkIsolation": network})
        checkpoint = "PROPERTIES"
        require(not mismatch, "Effective original resource/isolation readback mismatch")
        checkpoint = "WORKER"
        effective = True
        save(OUT / "RELEASE.json", {"at": now(), "runnerPid": identity["pid"], "invocationId": invocation,
                                   "planSha256": sha(BASE / "PLAN.json")})
        while time.monotonic() - launched < 100:
            state = show()
            samples.append({"at": now(), "state": state})
            if state.get("MainPID") == "0" and state.get("ActiveState") in ("inactive", "failed"):
                break
            require(state.get("InvocationID") == invocation, "Owned unit invocation changed")
            require(output_bytes() <= OUTPUT_LIMIT, "Owned output budget exceeded")
            time.sleep(0.5)
        else:
            raise RuntimeError("Original 100-second observer bound reached")
    except BaseException as error:
        errors.append({"stage": "main", "type": type(error).__name__, "message": str(error)})
    finally:
        try:
            state = show()
            if state.get("MainPID") != "0" or state.get("ActiveState") in ("active", "activating", "deactivating"):
                if not invocation and str(BASE / "ci_support_service.py") in state.get("ExecStart", ""):
                    invocation = state.get("InvocationID")
                    identity = identity or process(int(state.get("MainPID", "0")))
                current = process(identity["pid"]) if identity else None
                same = bool(current and current["startTicks"] == identity["startTicks"])
                if (invocation and same and state.get("InvocationID") == invocation
                        and str(BASE / "ci_support_service.py") in state.get("ExecStart", "")):
                    stop_sent = True
                    result = subprocess.run([PLAN["helpers"]["systemctl"], "stop", "--no-block", UNIT],
                                            capture_output=True, text=True, timeout=5)
                    save(OUT / "OWNED_STOP.json", {"at": now(), "invocationId": invocation,
                                                 "returncode": result.returncode,
                                                 "stdout": result.stdout, "stderr": result.stderr})
                else:
                    errors.append({"stage": "cleanup", "message": "Owned identity unproven; no signal sent"})
        except BaseException as error:
            errors.append({"stage": "cleanup-observation", "type": type(error).__name__, "message": str(error)})
        if stop_sent:
            time.sleep(1)
        if identity is None and (OUT / "RUNNER_IDENTITY.json").is_file():
            try:
                identity = json.loads((OUT / "RUNNER_IDENTITY.json").read_bytes())["process"]
            except BaseException as error:
                errors.append({"stage": "recover-identity", "type": type(error).__name__, "message": str(error)})
        probes = []
        for index in range(2):
            try:
                probes.append(probe(identity, launched is None))
            except BaseException as error:
                probes.append({"at": now(), "closed": False,
                               "observationError": {"type": type(error).__name__, "message": str(error)}})
            if index == 0:
                time.sleep(0.75)
        terminal, journal = [], None
        try:
            completed = subprocess.run(
                [PLAN["helpers"]["journalctl"], "--unit=" + UNIT, "--no-pager", "--output=json", "--lines=80"],
                capture_output=True, timeout=5)
            require(completed.returncode == 0 and len(completed.stdout) <= 1048576,
                    "Original journal evidence unavailable")
            journal_path = OUT / "journal.log"
            journal = exclusive(journal_path, completed.stdout, OWNER_UID, OWNER_GID)
            for line in completed.stdout.decode().splitlines():
                row = json.loads(line)
                if str(row.get("_PID")) == "1" and row.get("UNIT") == UNIT and row.get("INVOCATION_ID") == invocation:
                    terminal.append({key: row[key] for key in
                                     ("MESSAGE", "MESSAGE_ID", "UNIT", "INVOCATION_ID", "EXIT_CODE", "EXIT_STATUS")
                                     if key in row})
        except BaseException as error:
            errors.append({"stage": "journal", "type": type(error).__name__, "message": str(error)})
        result = None
        try:
            if (OUT / "RESULT.json").is_file():
                result = json.loads((OUT / "RESULT.json").read_bytes())
            tool_check()
            input_check()
            if SOURCE.exists():
                source_check()
        except BaseException as error:
            errors.append({"stage": "after-pins", "type": type(error).__name__, "message": str(error)})
        natural = any(row.get("MESSAGE_ID") == "7ad2d189f7e94e70a38c781354912448"
                      and row.get("MESSAGE") == UNIT + ": Deactivated successfully." for row in terminal)
        closure = {
            "at": now(), "unit": UNIT, "invocationId": invocation, "originalProcess": identity,
            "probes": probes, "physicallyClosed": len(probes) == 2 and all(row.get("closed") for row in probes),
            "checkpoint": checkpoint, "propertyNames": sorted(set(mismatch) & set(PROPS)),
            "errors": errors, "supervisorStopSent": stop_sent, "effectiveReadbackPassed": effective,
            "naturalSuccessfulDeactivation": natural, "systemdTerminalEvents": terminal, "journal": journal,
            "stages": result.get("stages", []) if result else [],
            "resultSha256": sha(OUT / "RESULT.json") if result else None,
            "allStagesPassed": bool(result and result.get("allStagesPassed")),
            "sourceAccepted": False, "noSourceMutationExpected": True,
            "browserCasesExecuted": 0, "observedNodeCases": result.get("observedNodeCases") if result else None,
            "noAutomaticRetry": True, "elapsedSeconds": round(time.monotonic() - launched, 3) if launched else None,
        }
        closure["service89PassedWithCustody"] = bool(
            closure["physicallyClosed"] and natural and effective and not errors
            and not stop_sent and closure["allStagesPassed"])
        save(OUT / "LIFECYCLE_OBSERVATIONS.json", samples)
        save(OUT / "CLOSURE.json", closure)
    return closure


def hosted_event(args):
    require(os.geteuid() == 0 and sys.dont_write_bytecode and sys.flags.optimize == 0,
            "Privileged non-optimized Python -B supervisor required")
    require(re.fullmatch(r"[0-9a-f]{40}", args.revision) is not None, "Exact revision required")
    require(args.run_id.isdigit() and args.run_attempt.isdigit() and int(args.run_attempt) > 0,
            "Invalid hosted run identity")
    require(re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", args.repository) is not None,
            "Invalid hosted repository identity")
    require(args.event_name in ("pull_request", "push"), "Unadmitted hosted event")
    require(args.export_uid > 0 and args.export_gid >= 0, "Non-root checkout owner required")
    require(not any(key in os.environ for key in
                    ("LD_PRELOAD", "LD_LIBRARY_PATH", "LD_AUDIT", "PYTHONPATH", "PYTHONHOME", "NODE_OPTIONS")),
            "Unadmitted supervisor startup environment")
    event_path = pathlib.Path(args.event_path).resolve()
    value = ordinary(event_path)
    require(value.st_uid == args.export_uid and value.st_size <= 4 * 1048576, "Hosted event file owner/bound")
    data = event_path.read_bytes()
    event = json.loads(data)
    require(event.get("repository", {}).get("full_name") == args.repository,
            "Hosted repository/event mismatch")
    if args.event_name == "pull_request":
        require(event.get("pull_request", {}).get("head", {}).get("sha") == args.revision,
                "Pull-request exact head mismatch")
        event_identity = {"eventName": args.event_name, "number": event["number"],
                          "headSha": args.revision, "repository": args.repository}
    else:
        require(event.get("after") == args.revision, "Push exact head mismatch")
        event_identity = {"eventName": args.event_name, "headSha": args.revision,
                          "repository": args.repository, "ref": event.get("ref")}
    event_identity.update({"runId": args.run_id, "runAttempt": args.run_attempt,
                           "eventSha256": digest_bytes(data),
                           "authority": "NORMAL_COMMITTED_HOSTED_WORKFLOW_NO_AWS_GRANT_REUSE"})
    return event_identity


def source_graph(repo, args):
    require(repo.is_dir() and str(repo.resolve()) == str(repo), "Canonical checkout required")
    require(git_command(repo, args.export_uid, args.export_gid, ["rev-parse", "HEAD"]).decode().strip()
            == args.revision, "Checkout does not match the admitted head")
    tree = git_command(repo, args.export_uid, args.export_gid,
                       ["rev-parse", args.revision + "^{tree}"]).decode().strip()
    rows = []
    for path_text in [*SOURCE_PATHS, "package.json", REPOSITORY_HELPER, REPOSITORY_WORKFLOW]:
        path = repo / path_text
        before = ordinary(path, args.export_uid)
        require(before.st_nlink == 1, "Checkout source is not an ordinary independent file")
        data = path.read_bytes()
        git_data = git_command(repo, args.export_uid, args.export_gid, ["show", args.revision + ":" + path_text])
        require(data == git_data, "Checkout bytes differ from the committed input")
        tuple_data = git_command(repo, args.export_uid, args.export_gid,
                                 ["ls-tree", "-z", args.revision, "--", path_text])
        entries = tuple_data.split(b"\0")
        require(len(entries) == 2 and not entries[1], "Source tree tuple is not unique")
        prefix, returned = entries[0].split(b"\t", 1)
        mode, kind, blob = prefix.decode().split()
        require(returned.decode() == path_text and kind == "blob" and mode in ("100644", "100755"),
                "Unadmitted source tree type")
        rows.append({"path": path_text, "bytes": len(data), "sha256": digest_bytes(data),
                     "gitBlob": blob, "gitMode": mode})
    for relative in ("services/package.json", "services/tadazz-ai-support/package.json",
                     "services/tadazz-ai-support/voice/package.json"):
        require(not git_command(repo, args.export_uid, args.export_gid,
                                ["ls-tree", "-z", args.revision, "--", relative]),
                "New nearer package context requires source review")
    require(sum(row["bytes"] for row in rows if row["path"] in {*SOURCE_PATHS, "package.json"})
            + len(APPORT) <= INPUT_LIMIT, "Original source/configuration input budget")
    return {"head": args.revision, "tree": tree, "rows": rows}


def create_hosted_plan(args, event, graph, toolchain):
    root = pathlib.Path("/var/tmp") / ("tadazz-service89-" + args.run_id + "-" + args.run_attempt + "-" + args.revision[:12])
    account = pwd.getpwnam("nobody")
    require(account.pw_uid != 0 and account.pw_gid != 0
            and set(os.getgrouplist(account.pw_name, account.pw_gid)) == {account.pw_gid},
            "A nonprivileged existing account without supplementary groups is required")
    for entry in pathlib.Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            status = (entry / "status").read_text()
        except (FileNotFoundError, ProcessLookupError):
            continue
        except PermissionError:
            raise RuntimeError("Worker account occupancy cannot be established")
        for line in status.splitlines():
            if line.startswith("Uid:"):
                require(account.pw_uid not in map(int, line.split()[1:]),
                        "The selected unprivileged account already has a process")
    uid, gid = account.pw_uid, account.pw_gid
    require(not os.path.lexists(root), "One-attempt hosted namespace already exists")
    directory(root, uid, gid)
    controller, admitted = root / "controller", root / "admitted-inputs"
    directory(controller, uid, gid)
    directory(admitted, uid, gid)
    owner = {"schema": "hosted-original-service89-owner-v1", "at": now(), "hostedEvent": event,
             "workerUid": uid, "workerGid": gid, "exportUid": args.export_uid,
             "source": graph["head"], "sourceTree": graph["tree"], "oneAttempt": True}
    owner_pin = exclusive(root / "OWNER.json", json_bytes(owner), uid, gid)
    controller_data = pathlib.Path(__file__).read_bytes()
    controller_row = next(row for row in graph["rows"] if row["path"] == REPOSITORY_HELPER)
    require(digest_bytes(controller_data) == controller_row["sha256"], "Executing helper is not committed")
    exclusive(controller / "ci_support_service.py", controller_data, uid, gid)
    tool_pin = exclusive(controller / "TOOLCHAIN.json", json_bytes(toolchain), uid, gid)
    inputs = []
    for row in graph["rows"]:
        if row["path"] not in {*SOURCE_PATHS, "package.json"}:
            continue
        data = (pathlib.Path(args.repository_path).resolve() / row["path"]).read_bytes()
        require(digest_bytes(data) == row["sha256"] and len(data) == row["bytes"], "Source changed before staging")
        destination = admitted / row["path"]
        descendants(admitted, destination.parent, uid, gid)
        exclusive(destination, data, uid, gid)
        inputs.append(row)
    context = "qualification-context/apport-disabled.conf"
    descendants(admitted, (admitted / context).parent, uid, gid)
    exclusive(admitted / context, APPORT, uid, gid)
    inputs.append({"path": context, "bytes": len(APPORT), "sha256": digest_bytes(APPORT),
                   "role": "OWNED_PRIVATE_READ_ONLY_APPORT_CONTEXT"})
    source = root / "source"
    for ancestor in [root, *root.parents]:
        require(not os.path.lexists(ancestor / "node_modules"), "Unadmitted ancestor module directory")
    environment = {
        "PATH": HOST_PATH, "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8", "NO_COLOR": "1",
        "XDG_CACHE_HOME": str(source / "cache"), "XDG_DATA_HOME": str(source / "data"),
        "TMPDIR": str(source / "tmp"), "NODE_COMPILE_CACHE": str(source / "node-cache"),
        "NODE_DISABLE_COMPILE_CACHE": "1", "HOME": str(source / "home"),
        "PYTHONPYCACHEPREFIX": str(source / "python-cache"), "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONNOUSERSITE": "1",
    }
    readonly = {str(root), toolchain["node"]["path"], toolchain["license"]["path"], "/etc/ld.so.cache"}
    readonly.update(str(pathlib.Path(path).resolve()) for path in PYTHON_ROOTS if pathlib.Path(path).exists())
    readonly.update(toolchain["resolvedHelpers"].values())
    readonly.update(row["path"] for row in toolchain["staticElf"]["files"])
    if pathlib.Path("/etc/python3.12").exists():
        readonly.add("/etc/python3.12")
    value = root.lstat()
    plan = {
        "schema": "hosted-original-service89-plan-v1", "source": graph["head"], "sourceTree": graph["tree"],
        "sourceProjectionKind": "EXACT_CHECKED_OUT_HOSTED_COMMIT", "hostedEvent": event,
        "qualificationBindingsComplete": True, "pendingBindings": [], "sourceAccepted": False,
        "namespace": {"path": str(root), "device": value.st_dev, "inode": value.st_ino,
                      "ownerSha256": owner_pin["sha256"]},
        "ownerUid": uid, "ownerGid": gid, "controllerSha256": controller_row["sha256"],
        "toolchainSha256": tool_pin["sha256"], "helpers": toolchain["resolvedHelpers"],
        "receiverRoot": str(source), "admittedInputRoot": str(admitted),
        "unit": "tadazz-service89-" + args.run_id + "-" + args.run_attempt + "-" + args.revision[:12] + ".service",
        "inputs": inputs, "staticReadsetPaths": SOURCE_PATHS, "selectedTestFiles": SELECTED_TESTS,
        "expectedTestNames": EXPECTED_NAMES, "declaredCaseCount": 89,
        "testCwdRelative": "services/tadazz-ai-support",
        "testArgv": [toolchain["node"]["path"], "--test", *SELECTED_TESTS],
        "nodePath": toolchain["node"]["path"], "nodeSha256": NODE_SHA256,
        "nodeVersionFromExactOriginalBinaryIdentity": "24.22.0",
        "childEnvironment": environment, "readOnlyPaths": sorted(readonly), "noAutomaticRetry": True,
        "limits": {"memoryMaxBytes": 1073741824, "swapMaxBytes": 0, "cpuQuota": "100%", "tasksMax": 64,
                   "privateNetwork": True, "restrictAddressFamilies": ["AF_UNIX", "AF_INET"],
                   "runtimeMaxSeconds": 90, "stopMaxSeconds": 5, "controllerObserverMaxSeconds": 100,
                   "perCommandSeconds": 20, "freshMemAvailableFloorBytes": 4294967296,
                   "freshDiskFloorBytes": 67108864, "sourceAndConfigurationCopiesUpperBoundBytes": INPUT_LIMIT,
                   "estimatedIncrementalOutputAllowanceBytes": OUTPUT_LIMIT},
        "portableDifferences": {
            "grant": "NORMAL_HOSTED_WORKFLOW_EVENT_AND_COMMITTED_HEAD",
            "workerIdentity": "EXISTING_UNPRIVILEGED_HOST_ACCOUNT_FRESHLY_ADMITTED",
            "hostBindings": "FRESH_HELPER_PYTHON_LOADER_NODE_CONTENT_AND_PHYSICAL_IDENTITIES",
            "pythonScope": "BOUNDED_COMPLETE_HOST_NAMESPACES_WITH_REVIEWED_STARTUP_CONTENT",
            "awsReadsetCountsAndInodesAreNotReused": True,
        },
    }
    require(len(json_bytes(plan)) <= INPUT_LIMIT, "Hosted plan size bound")
    exclusive(controller / "PLAN.json", json_bytes(plan), uid, gid)
    # Fixed metadata is not writable to the test process. Its separate bound
    # prevents an unbounded hosted collector from consuming the output reserve.
    require(sum(path.stat().st_size for path in root.rglob("*") if path.is_file()) <= 10 * 1048576,
            "Fixed hosted admission allocation bound")
    return controller / "PLAN.json"


def export_private_evidence(repo, args, failure=None, python_namespace_failure_context=None):
    root = pathlib.Path(repo)
    for component in ("work", "quality-lab"):
        root /= component
        if not os.path.lexists(root):
            directory(root, args.export_uid, args.export_gid)
        value = root.lstat()
        require(stat.S_ISDIR(value.st_mode) and not root.is_symlink()
                and value.st_uid == args.export_uid and not value.st_mode & 0o022,
                "Evidence parent is not an owned ordinary directory")
    destination = root / "support-service"
    directory(destination, args.export_uid, args.export_gid)
    paths = []
    if BASE is not None:
        paths = [path for path in BASE.iterdir() if path.is_file() and not path.is_symlink()]
        if OUT.exists():
            for path in OUT.rglob("*"):
                if path.is_symlink():
                    raise RuntimeError("Evidence alias is not admitted")
                if path.is_file():
                    paths.append(path)
        require(sum(path.stat().st_size for path in paths) <= OUTPUT_LIMIT, "Complete evidence export bound")
    copied = []
    for path in sorted(paths):
        before = pin_file(path, OWNER_UID)
        data = path.read_bytes()
        require(len(data) == before["bytes"] and digest_bytes(data) == before["sha256"],
                "Raw evidence changed during export")
        relative = path.relative_to(BASE)
        target = destination / relative
        descendants(destination, target.parent, args.export_uid, args.export_gid)
        after = exclusive(target, data, args.export_uid, args.export_gid)
        require(pin_file(path, OWNER_UID) == before, "Raw evidence source bookend changed")
        copied.append({"source": before, "copy": after})
    receipt = {"at": now(), "source": args.revision, "runId": args.run_id, "runAttempt": args.run_attempt,
               "files": copied, "failure": failure, "sourceAccepted": False, "plaintextPublic": False}
    if type(python_namespace_failure_context) is dict and python_namespace_failure_context:
        receipt["pythonNamespaceFailureContext"] = python_namespace_failure_context
    exclusive(destination / "EXPORT.json", json_bytes(receipt), args.export_uid, args.export_gid)
    require(sum(path.stat().st_size for path in destination.rglob("*") if path.is_file()) <= OUTPUT_LIMIT,
            "Final private evidence bound")
    return destination


def public_python_namespace_failure_code(error):
    """Classify only exact built-in guard errors without rendering their arguments."""
    if type(error) is not RuntimeError:
        return "UNCLASSIFIED"
    arguments = error.args
    if type(arguments) is not tuple or len(arguments) != 1 or type(arguments[0]) is not str:
        return "UNCLASSIFIED"
    return {
        "Python root is not an ordinary directory": "PYTHON_ROOT_NOT_ORDINARY",
        "Python directory owner/mode": "PYTHON_DIRECTORY_OWNER_OR_MODE",
        "Python symlink leaves the admitted roots": "PYTHON_SYMLINK_OUTSIDE_ROOTS",
        "Python directory alias requires review": "PYTHON_DIRECTORY_ALIAS",
        "Fresh Python metadata collection bound exceeded": "PYTHON_NAMESPACE_BOUND",
        "Unreviewed Python startup code": "PYTHON_STARTUP_CODE_UNREVIEWED",
        "Unreviewed Python startup helper": "PYTHON_STARTUP_HELPER_UNREVIEWED",
        "Additional Python resolution root requires review": "PYTHON_ADDITIONAL_RESOLUTION_ROOT",
        "Nonordinary host dependency path": "HOST_DEPENDENCY_NONORDINARY",
        "Untrusted host path": "HOST_PATH_UNTRUSTED",
        "Non-regular input": "INPUT_NONREGULAR",
        "Unadmitted ancestor alias": "INPUT_ANCESTOR_ALIAS",
        "Writable shared input": "INPUT_SHARED_WRITABLE",
        "Input owner mismatch": "INPUT_OWNER_MISMATCH",
        "Input changed while hashing": "INPUT_CHANGED_DURING_HASH",
    }.get(arguments[0], "UNCLASSIFIED")


def public_python_namespace_projection(outcome, context):
    """Project fixed labels from existing private custody; do not observe the host."""
    if type(outcome) is not dict:
        return outcome
    for key, expected in (
        ("phase", "host_toolchain"),
        ("hostToolchainSubstage", "python_namespace_admission"),
        ("pythonNamespaceFailureCode", "PYTHON_SYMLINK_OUTSIDE_ROOTS"),
    ):
        value = outcome.get(key)
        if type(value) is not str or value != expected:
            return outcome
    unavailable = {**outcome, "pythonSymlinkRejection": None}
    if type(context) is not dict:
        return unavailable
    if any(type(key) is not str for key in context):
        return unavailable
    for key, expected in (
        ("schema", "hosted-python-symlink-rejection-private-v1"),
        ("guardCode", "PYTHON_SYMLINK_OUTSIDE_ROOTS"),
        ("lexicalType", "SYMLINK"),
        ("targetObservation", "POST_REJECTION_LSTAT"),
    ):
        value = context.get(key)
        if type(value) is not str or value != expected:
            return unavailable
    if context.get("targetMetadataOnly") is not True or context.get("admitted") is not False:
        return unavailable
    root, target_type = context.get("root"), context.get("targetType")
    if type(root) is not str or len(root) > 128 or type(target_type) is not str or len(target_type) > 16:
        return unavailable
    root_classes = {
        "/usr/lib/python3.12": "SYSTEM_STDLIB",
        "/usr/lib/python3/dist-packages": "SYSTEM_DIST_PACKAGES",
        "/usr/local/lib/python3.12/dist-packages": "LOCAL_DIST_PACKAGES",
    }
    root_class = root_classes.get(root)
    if root_class is None or target_type not in (
        "REGULAR", "DIRECTORY", "SYMLINK", "OTHER", "MISSING", "UNAVAILABLE",
    ):
        return unavailable
    return {
        **outcome,
        "pythonSymlinkRejection": {"rootClass": root_class, "targetType": target_type},
    }


def hosted_main(args):
    global BASE
    repo = pathlib.Path(args.repository_path).resolve()
    failure, closure, exit_code = None, None, 1
    private_evidence_exported = False
    python_namespace_failure_code = "UNCLASSIFIED"
    python_namespace_failure_context = {}
    public_phase = "event_admission"
    try:
        event = hosted_event(args)
        public_phase = "resource_admission"
        require(sys.platform == "linux", "Linux is required")
        available = next(int(line.split()[1]) * 1024 for line in pathlib.Path("/proc/meminfo").read_text().splitlines()
                         if line.startswith("MemAvailable:"))
        require(available >= 4294967296 and shutil.disk_usage("/var/tmp").free >= 67108864,
                "Original fresh preparation floors are not met")
        public_phase = "source_binding"
        graph = source_graph(repo, args)
        public_phase = "host_toolchain"
        toolchain = host_toolchain(args.node, args.export_uid, python_namespace_failure_context)
        public_phase = "namespace_preparation"
        plan_path = create_hosted_plan(args, event, graph, toolchain)
        public_phase = "initialization"
        initialize(plan_path)
        # A cancelled hosted step must still enter the same owned closure path.
        import signal
        def interrupted(signum, _frame):
            raise InterruptedError("Hosted supervisor interrupted: " + str(signum))
        signal.signal(signal.SIGTERM, interrupted)
        signal.signal(signal.SIGINT, interrupted)
        public_phase = "original_qualification"
        closure = launch_original()
        public_phase = "final_bookend"
        final_graph = source_graph(repo, args)
        require(final_graph == graph, "Checked-out source graph changed during qualification")
        save(BASE / "SOURCE_BOOKEND.json", {"at": now(), "before": graph, "after": final_graph, "matches": True})
        exit_code = 0 if closure["service89PassedWithCustody"] else 1
        public_phase = "completion"
    except BaseException as error:
        if public_phase == "host_toolchain" and HOST_TOOLCHAIN_SUBSTAGE == "python_namespace_admission":
            python_namespace_failure_code = public_python_namespace_failure_code(error)
        failure = {"type": type(error).__name__, "message": str(error)}
        if BASE is not None and not (BASE / "OUTER_FAILURE.json").exists():
            save(BASE / "OUTER_FAILURE.json", {"at": now(), "failure": failure, "sourceAccepted": False})
    finally:
        try:
            export_private_evidence(repo, args, failure, python_namespace_failure_context)
            private_evidence_exported = True
        except BaseException as error:
            exit_code = 1
            failure = {"type": type(error).__name__, "message": "Private evidence export failed"}
        # Do not print source paths, raw errors, keys, generated text, or test logs.
        print(json.dumps(public_python_namespace_projection({
            "schema": "hosted-service89-public-v1", "source": args.revision,
            "runId": args.run_id, "runAttempt": args.run_attempt,
            "declaredCases": 89, "observedCases": closure.get("observedNodeCases") if closure else None,
            "all89Passed": bool(closure and closure.get("allStagesPassed")),
            "physicallyClosed": bool(closure and closure.get("physicallyClosed")),
            "qualified": bool(exit_code == 0 and failure is None),
            "phase": public_phase,
            **({"checkpoint": closure["checkpoint"],
                "propertyNames": closure["propertyNames"],
                "effectiveReadbackPassed": bool(closure["effectiveReadbackPassed"]),
                "workerReceiptPresent": closure["resultSha256"] is not None,
                "naturalDeactivation": bool(closure["naturalSuccessfulDeactivation"])}
               if closure and exit_code and closure.get("checkpoint") in
               ("STAGING", "LAUNCH", "IDENTITY", "READBACK", "NETWORK", "APPORT", "PROPERTIES", "WORKER") else {}),
            "hostToolchainSubstage": HOST_TOOLCHAIN_SUBSTAGE if public_phase == "host_toolchain" else None,
            "sourceAccepted": False, "privateEvidenceExported": private_evidence_exported,
            **({"pythonNamespaceFailureCode": python_namespace_failure_code}
               if public_phase == "host_toolchain" and HOST_TOOLCHAIN_SUBSTAGE == "python_namespace_admission"
               else {}),
        }, python_namespace_failure_context)), flush=True)
    return exit_code


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--worker", action="store_true")
    parser.add_argument("--plan")
    parser.add_argument("--revision")
    parser.add_argument("--repository")
    parser.add_argument("--repository-path")
    parser.add_argument("--event-name")
    parser.add_argument("--event-path")
    parser.add_argument("--run-id")
    parser.add_argument("--run-attempt")
    parser.add_argument("--node")
    parser.add_argument("--export-uid", type=int)
    parser.add_argument("--export-gid", type=int)
    args = parser.parse_args()
    if args.worker:
        require(args.plan is not None and args.revision is None, "Invalid worker-only arguments")
        initialize(pathlib.Path(args.plan).resolve())
        return worker()
    require(args.plan is None and all(value is not None for value in
            (args.revision, args.repository, args.repository_path, args.event_name, args.event_path,
             args.run_id, args.run_attempt, args.node, args.export_uid, args.export_gid)),
            "Complete hosted admission identity is required")
    return hosted_main(args)


if __name__ == "__main__":
    sys.exit(main())
