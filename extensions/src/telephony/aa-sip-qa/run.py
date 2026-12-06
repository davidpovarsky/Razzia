#!/usr/bin/env python3
"""Exercise inbound SIP and RFC 4733 over a loopback-only network namespace."""

import argparse
import audioop
from contextlib import ExitStack
import csv
import heapq
import json
import math
import os
from pathlib import Path
import re
import secrets
import selectors
import signal
import socket
import struct
import subprocess
from threading import Event, Thread
import time
from urllib.request import urlopen
import wave


HERE = Path(__file__).resolve().parent
GATEWAY_IP = "127.0.0.2"
CALLER_IP = "127.0.0.3"
DID = "+441234567890"
PORT = 30000
MODULES = (
    "res_pjproject", "res_timing_timerfd", "res_sorcery_config",
    "res_sorcery_memory", "res_sorcery_astdb", "res_sorcery_realtime",
    "res_pjsip", "res_pjsip_session", "res_pjsip_sdp_rtp",
    "res_pjsip_endpoint_identifier_ip", "res_pjsip_caller_id",
    "res_pjsip_nat", "res_pjsip_pubsub", "res_rtp_asterisk",
    "res_speech", "res_agi", "pbx_config", "format_wav", "codec_alaw", "func_timeout",
    "chan_pjsip",
)


def assert_isolated():
    if os.getuid() == 0:
        raise RuntimeError("Run the harness as the SSH user inside the network namespace")
    with open("/proc/net/dev", encoding="ascii") as devices:
        names = {line.split(":", 1)[0].strip() for line in devices if ":" in line}
    if names != {"lo"}:
        raise RuntimeError("A dedicated network namespace with only loopback is required")


def write_text(path, content):
    path.write_text(content, encoding="utf-8")


def configure_asterisk(args):
    lib = args.runtime / "usr/lib/x86_64-linux-gnu"
    config = args.output / "etc"
    render = [
        "python3", args.gateway / "render_config.py", "--did", DID,
        "--bind-ip", GATEWAY_IP, "--output-dir", config,
    ]
    if args.fastagi:
        render.append("--fastagi")
    subprocess.run(render, check=True)
    pjsip = config / "pjsip.conf"
    body = pjsip.read_text(encoding="ascii")
    body, count = re.subn(r"(?m)^match=.*$", "match=" + CALLER_IP, body)
    if count != 1:
        raise RuntimeError("Unexpected carrier match configuration")
    write_text(pjsip, body)
    if not args.fastagi:
        extensions = config / "extensions.conf"
        body = extensions.read_text(encoding="ascii")
        script = "/usr/share/asterisk/agi-bin/tadazz-aa-sip.agi"
        write_text(extensions, body.replace(script, str(args.gateway / "tadazz-aa-sip.agi")))
    ast_root = args.output / "var"
    for name in ("db", "keys", "run", "log", "spool", "cache"):
        (ast_root / name).mkdir(parents=True)
    assets = ast_root / "sounds/tadazz"
    assets.mkdir(parents=True)
    (assets / "aa").symlink_to(args.prompts, target_is_directory=True)
    (ast_root / "documentation").symlink_to(
        args.runtime / "usr/share/asterisk/documentation", target_is_directory=True,
    )
    directories = {
        "astetcdir": config,
        "astmoddir": lib / "asterisk/modules",
        "astvarlibdir": ast_root,
        "astdbdir": ast_root / "db",
        "astkeydir": ast_root / "keys",
        "astdatadir": ast_root,
        "astspooldir": ast_root / "spool",
        "astrundir": ast_root / "run",
        "astlogdir": ast_root / "log",
        "astcachedir": ast_root / "cache",
    }
    main = config / "asterisk.conf"
    main_config = "[directories]\n" + "\n".join(
        f"{key} => {value}" for key, value in directories.items()
    )
    write_text(main, main_config + "\n[options]\nverbose=0\nentityid=02:00:00:00:00:01\n[files]\nastctl = asterisk.ctl\n")
    if args.modules:
        modules = args.modules.read_text(encoding="ascii")
    else:
        modules = "[modules]\nautoload=no\n" + "\n".join(
            f"load => {module}.so" for module in MODULES
        ) + "\n"
    if args.fastagi and "func_env.so" not in modules:
        modules += "\nrequire => func_env.so\n"
    write_text(config / "modules.conf", modules)
    write_text(config / "logger.conf", "[logfiles]\nconsole => warning,error\n")
    write_text(config / "manager.conf", "[general]\nenabled=no\n")
    write_text(config / "http.conf", "[general]\nenabled=no\n")
    for name in ("stasis", "udptl", "acl", "indications", "features", "cel", "cdr", "ccss", "pjproject"):
        file = f"{name}.conf"
        (config / file).symlink_to(args.runtime / "etc/asterisk" / file)
    return main


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def start(stack, args, command, name, env, pass_fds=()):
    log = stack.enter_context((args.output / f"{name}.log").open("w"))
    process = subprocess.Popen(
        command, cwd=args.output, env=env, stdout=log, stderr=log, pass_fds=pass_fds,
    )
    stack.callback(stop, process)
    return process


def wait_ready(process, probe):
    until = time.monotonic() + 60
    while time.monotonic() < until:
        if process.poll() is not None:
            raise RuntimeError(f"Service exited with status {process.returncode}")
        try:
            if probe():
                return
        except OSError:
            pass
        time.sleep(0.10)
    raise RuntimeError("Service did not become ready")


def get_json(port, path):
    with urlopen(f"http://127.0.0.1:{port}{path}", timeout=2) as response:
        return json.load(response)


def backend_receipt():
    summary = get_json(3019, "/qa/receipt")
    for room in summary["rooms"]:
        room.pop("code", None)
    return summary


def process_stats(pid):
    proc = Path("/proc") / str(pid)
    try:
        rss_pages = int((proc / "statm").read_text(encoding="ascii").split()[1])
        return len(list((proc / "fd").iterdir())), rss_pages * os.sysconf("SC_PAGESIZE") // 1024
    except (OSError, IndexError, ValueError):
        return 0, 0


def agi_children(pid):
    children = set()
    for task in (Path("/proc") / str(pid) / "task").glob("*"):
        try:
            children.update(int(value) for value in (task / "children").read_text().split())
        except FileNotFoundError:
            continue
    return children


def cpu_time():
    with open("/proc/stat", encoding="ascii") as source:
        times = [int(value) for value in next(source).split()[1:9]]
    return sum(times), sum(times[3:5])


def sample_resources(path, ast_command, env, values):
    frame = {"unixSeconds": time.time(), **values}
    for name in ("cpu", "memory", "io"):
        with open(f"/proc/pressure/{name}", encoding="ascii") as stream:
            frame[name + "Pressure"] = stream.read().splitlines()
    try:
        backend = backend_receipt()
        frame["joinedNow"] = sum(room["active"] for room in backend["rooms"])
        frame["fixturePolls"] = backend["polls"]
    except (OSError, ValueError):
        frame["fixtureUnavailable"] = True
    try:
        result = subprocess.run(ast_command, env=env, capture_output=True, text=True, timeout=2)
        depths = []
        for line in result.stdout.splitlines():
            fields = line.split()
            if len(fields) >= 6 and all(field.isdecimal() for field in fields[-5:]):
                _, queued, peak, _, _ = map(int, fields[-5:])
                depths.append((queued, peak))
        if result.returncode == 0 and depths:
            frame["taskprocessors"] = {
                "maxQueued": max(now for now, _ in depths),
                "maxRecordedDepth": max(peak for _, peak in depths),
                "queuedProcessors": sum(now > 0 for now, _ in depths),
            }
        else:
            frame["taskprocessorsUnavailable"] = True
    except (OSError, subprocess.TimeoutExpired):
        frame["taskprocessorsUnavailable"] = True
    with path.open("a", encoding="ascii") as output:
        output.write(json.dumps(frame, separators=(",", ":")) + "\n")


def load_samples(stop_event, asterisk, adapter, fastagi, peaks, diagnostic=None):
    last_total, last_idle = cpu_time()
    while not stop_event.is_set():
        children = agi_children(asterisk.pid)
        ast_fd, ast_rss = process_stats(asterisk.pid)
        adapter_fd, adapter_rss = process_stats(adapter.pid)
        values = {
            "asteriskFds": ast_fd,
            "asteriskRssKiB": ast_rss,
            "adapterFds": adapter_fd,
            "adapterRssKiB": adapter_rss,
            "agiChildren": len(children),
            # This sum counts shared mapped pages in each child.
            "aggregateAgiRssKiB": sum(process_stats(child)[1] for child in children),
        }
        if fastagi:
            fds, rss = process_stats(fastagi.pid)
            values.update(fastAgiFds=fds, fastAgiRssKiB=rss)
        total, idle = cpu_time()
        if total > last_total:
            values["hostCpuBusyPercent"] = round(100 - 100 * (idle - last_idle) / (total - last_total), 1)
        last_total, last_idle = total, idle
        for name, number in values.items():
            peaks[name] = max(peaks.get(name, 0), number)
        if diagnostic:
            sample_resources(*diagnostic, values)
        stop_event.wait(5 if diagnostic else 2)


def stop_samples(stop_event, sampler):
    stop_event.set()
    sampler.join(4)


def distribution(values):
    if not values:
        return {"samples": 0}
    values.sort()
    return {
        "samples": len(values),
        "p50": round(values[math.ceil(len(values) * 0.50) - 1], 2),
        "p95": round(values[math.ceil(len(values) * 0.95) - 1], 2),
        "max": round(values[-1], 2),
    }


def sipp_stat(rows):
    if not rows:
        return {"sipSuccessful": 0, "sipFailed": 0, "peakConcurrentSampled": 0}
    last = rows[-1]
    histogram = {
        key.split("_", 1)[1]: max(int(row.get(key, "0") or 0) for row in rows)
        for key, value in last.items()
        if key and key.startswith("ResponseTimeRepartition1_")
    }
    return {
        "sipSuccessful": int(last["SuccessfulCall(C)"]),
        "sipFailed": int(last["FailedCall(C)"]),
        "peakConcurrentSampled": max(int(row["CurrentCall"]) for row in rows),
        "inviteTo200HistogramMs": histogram,
    }


def signaling_stages(directory, scenario, suffix, rows):
    counts = {}
    prefixes = {
        "0": "inviteSent", "4": "invite200", "6": "holdStarted",
        "7": "plannedByeSent", "8": "plannedBye200",
    }
    for line in (directory / f"sipp{suffix}.log").read_text(encoding="utf-8").splitlines():
        match = re.match(r"^([04678]) : .*?(?:-+>|<-+|\])\s+(?:[BE]-RTD\d+\s+)?(\d+)", line)
        if match:
            counts[prefixes[match[1]]] = int(match[2])
            if match[1] == "6":
                counts["unexpectedDuringHold"] = int(line.split()[-1])
    codes = {}
    for trace in directory.glob(scenario.stem + "_*_error_codes.csv"):
        for line in trace.read_text(encoding="ascii").splitlines():
            parts = line.split(";")
            if len(parts) >= 3:
                for code in parts[2].split(","):
                    if re.fullmatch(r"[3-6]\d\d", code):
                        codes[code] = codes.get(code, 0) + 1
    counts["unexpectedSipResponseCodes"] = codes
    errors = directory / f"sipp-errors{suffix}.log"
    if errors.is_file():
        trace = errors.read_text(encoding="utf-8", errors="replace")
        counts["unexpectedPeerBye"] = len(re.findall(r"Aborting call on an unexpected BYE", trace))
    if rows:
        for counter in ("FailedUnexpectedMessage", "FailedTimeoutOnRecv", "FailedMaxUDPRetrans"):
            counts[counter] = int(rows[-1].get(f"{counter}(C)", 0))
    return counts


class Call:
    def __init__(self, index, local, code, answer, verdict):
        self.index = index
        self.local = local
        self.code = code
        self.answer = answer
        self.verdict = verdict
        self.seq = secrets.randbits(16)
        self.ssrc = secrets.randbits(32)
        self.timestamp = secrets.randbits(32)
        self.last_seq = None
        self.last_timestamp = None
        self.last_arrival = None
        self.jitter = 0
        self.jitter_samples = 0
        self.max_jitter = 0
        self.audio = 0
        self.gaps = 0
        self.dtmf = 0
        self.remote = None
        self.cues = {}
        self.cue_packets = {}
        self.cue_times = {}
        self.exercises = 0
        self.last_exercise_observed = 0
        self.exercise_replies = 0
        self.last_exercise_at = None
        self.exercise_cutoff = None
        self.first_answer_at = None
        self.same_call_duplicates_sent = 0

    def send(self, payload_type, body, timestamp, marker=False):
        payload = struct.pack(
            "!BBHII", 0x80, payload_type | (0x80 if marker else 0),
            self.seq, timestamp & 0xFFFFFFFF, self.ssrc,
        ) + body
        self.local.sendto(payload, self.remote)
        self.seq = (self.seq + 1) & 0xFFFF

    def silence(self):
        self.send(8, b"\xd5" * 160, self.timestamp)
        self.timestamp += 160

    def event(self, digit, flags, duration, marker):
        self.send(101, struct.pack("!BBH", int(digit), flags, duration), self.timestamp, marker)


def prompt_samples(directory):
    fingerprints = {}
    for name in ("000", "001", "002", "003", "004", "006", "007"):
        with wave.open(str(directory / f"{name}.wav"), "rb") as prompt:
            if (prompt.getframerate(), prompt.getsampwidth(), prompt.getnchannels()) != (8000, 2, 1):
                raise ValueError(f"Invalid format for cue {name}")
            data = audioop.lin2alaw(prompt.readframes(prompt.getnframes()), 2)
            # Audible blocks within the first 500ms, ES captures align at 20ms.
            for offset in range(0, min(len(data) - 159, 4000), 160):
                block = data[offset : offset + 160]
                if len(set(block)) >= 25:
                    fingerprints.setdefault(block, set()).add(name)
    return {block: next(iter(cues)) for block, cues in fingerprints.items() if len(cues) == 1}


class Media:
    def __init__(self, selector, prompts, calls, wait_for_window, exercise_every, duplicate, hold, duplicate_ack_delay):
        self.selector = selector
        self.prompts = prompts
        self.calls = calls
        self.queue = []
        self.order = 0
        self.wait_for_window = wait_for_window
        self.exercise_every = exercise_every
        self.hold = hold
        self.duplicate = duplicate
        self.duplicate_ack_delay = duplicate_ack_delay
        self.answer_ready = not wait_for_window
        self.worst_rtp_schedule_lag = 0

    def schedule(self, at, operation, *args):
        self.order += 1
        heapq.heappush(self.queue, (at, self.order, operation, args))

    def digit(self, call, digit, at):
        for n in range(1, 7):
            self.schedule(at + (n - 1) * 0.02, call.event, digit, 0x0A, n * 160, n == 1)
        for n in range(3):
            self.schedule(at + (6 + n) * 0.02, call.event, digit, 0x8A, 960, False)
        self.schedule(at + 0.17, self.digit_sent, call)

    @staticmethod
    def digit_sent(call):
        call.dtmf += 1
        call.timestamp += 1600

    def read(self, call, now):
        try:
            packet, sender = call.local.recvfrom(2048)
        except BlockingIOError:
            return
        if sender[0] != GATEWAY_IP or not 18000 <= sender[1] <= 22001:
            raise RuntimeError(f"Unexpected RTP source {sender}")
        if len(packet) < 12 or packet[0] >> 6 != 2 or packet[1] & 0x7F != 8:
            return
        seq, timestamp = struct.unpack_from("!HI", packet, 2)
        if call.last_seq is not None:
            delta = (seq - call.last_seq) & 0xFFFF
            if 1 < delta < 0x8000:
                call.gaps += delta - 1
            if delta == 1 and (timestamp - call.last_timestamp) & 0xFFFFFFFF == 160:
                # RFC 3550 smoothing across consecutive 20ms samples. Receiver
                # timestamps include userspace scheduling on the load generator.
                variation = abs((now - call.last_arrival) * 1000 - 20)
                call.jitter += (variation - call.jitter) / 16
                call.max_jitter = max(call.max_jitter, call.jitter)
                call.jitter_samples += 1
        call.last_seq = seq
        call.last_timestamp = timestamp
        call.last_arrival = now
        call.audio += 1
        if call.remote is None:
            call.remote = sender
            for n in range(8):
                self.schedule(now + n * 0.02, call.silence)
            for n, digit in enumerate(call.code):
                self.digit(call, digit, now + 0.55 + n * 0.30)
            # Let the joined prompt finish without DTMF interrupting the cue.
            self.schedule(now + 5.0, self.answer, call)
            if self.exercise_every:
                call.exercise_cutoff = now + self.hold - 2
                self.schedule_exercise(call, now)
        cue = self.prompts.get(packet[12:])
        if cue is not None:
            if cue == "007" and cue not in call.cues and self.duplicate_ack_delay is not None:
                self.schedule(now + self.duplicate_ack_delay, self.repeat, call)
            call.cues.setdefault(cue, call.audio)
            call.cue_times.setdefault(cue, now)
            call.cue_packets[cue] = call.cue_packets.get(cue, 0) + 1
            if cue == "004" and call.exercises > call.last_exercise_observed:
                call.last_exercise_observed = call.exercises
                call.exercise_replies += 1
                call.last_exercise_at = now

    def answer(self, call):
        now = time.monotonic()
        if not self.answer_ready:
            self.schedule(now + 0.20, self.answer, call)
        else:
            call.first_answer_at = now
            self.digit(call, call.answer, now)
            if self.duplicate and self.duplicate_ack_delay is None:
                self.schedule(now + 2.5, self.repeat, call)

    def repeat(self, call):
        call.same_call_duplicates_sent += 1
        self.digit(call, call.answer, time.monotonic())

    def schedule_exercise(self, call, now):
        target = now + self.exercise_every
        if target < call.exercise_cutoff:
            self.schedule(target, self.exercise, call)

    def exercise(self, call):
        now = time.monotonic()
        if now >= call.exercise_cutoff:
            return
        call.exercises += 1
        self.digit(call, call.answer, now)
        self.schedule_exercise(call, now)

    def run(self, process):
        next_backend_check = time.monotonic()
        while process.poll() is None:
            now = time.monotonic()
            if not self.answer_ready and now >= next_backend_check:
                test_rooms = get_json(3019, "/qa/receipt")["rooms"]
                self.answer_ready = all(room["open"] for room in test_rooms if room["expected"])
                next_backend_check = now + 0.20
            while self.queue and self.queue[0][0] <= now:
                at, _, operation, args = heapq.heappop(self.queue)
                if isinstance(getattr(operation, "__self__", None), Call):
                    self.worst_rtp_schedule_lag = max(self.worst_rtp_schedule_lag, now - at)
                operation(*args)
            timeout = min(0.05, max(0, self.queue[0][0] - now)) if self.queue else 0.05
            for ready, _ in self.selector.select(timeout):
                self.read(ready.data, time.monotonic())

    def summary(self):
        def count_cue(cue):
            return sum(cue in call.cues for call in self.calls)

        return {
            "callsWithAudio": sum(call.audio > 0 for call in self.calls),
            "packetsReceived": sum(call.audio for call in self.calls),
            "packetsMissingFromSequence": sum(call.gaps for call in self.calls),
            "digitsSent": sum(call.dtmf for call in self.calls),
            "worstRtpScheduleLagMs": round(self.worst_rtp_schedule_lag * 1000, 1),
            "callsWithExpectedVerdict": sum(call.verdict in call.cues for call in self.calls),
            "callsWithUnexpectedVerdict": sum(
                any(other != call.verdict and other in call.cues for other in ("002", "003"))
                for call in self.calls
            ),
            "callsWithCue": {cue: count_cue(cue) for cue in ("000", "001", "002", "003", "004", "006", "007")},
            "callsWithOrderedResult": sum(
                call.cues.get("001", 999_999) < call.cues.get("007", -1)
                < call.cues.get(call.verdict, -1)
                for call in self.calls
            ),
            "postJoinExerciseDigits": sum(call.exercises for call in self.calls),
            "postJoinExerciseReplies": sum(call.exercise_replies for call in self.calls),
            "callsWithExerciseReply": sum(call.exercise_replies > 0 for call in self.calls),
            "latestExerciseReplySecondsFromIntro": max(
                (round(call.last_exercise_at - call.cue_times["000"], 2)
                 for call in self.calls if call.last_exercise_at is not None and "000" in call.cue_times),
                default=None,
            ),
            "neutralCueFingerprintPackets": sum(call.cue_packets.get("004", 0) for call in self.calls),
            "sameCallDuplicateDigits": sum(call.same_call_duplicates_sent for call in self.calls),
            "answerDigitToAckFingerprintMs": distribution([
                (call.cue_times["007"] - call.first_answer_at) * 1000
                for call in self.calls
                if "007" in call.cue_times and call.first_answer_at is not None
            ]),
            "perCallPeakReceiveJitterMs": distribution([
                call.max_jitter for call in self.calls if call.jitter_samples
            ]),
        }


def run_calls(stack, args, env, reconnect=False):
    selector = stack.enter_context(selectors.DefaultSelector())
    calls = []
    code_by_room = [room["code"] for room in get_json(3019, "/qa/receipt")["rooms"]]
    suffix = "-reconnect" if reconnect else ""
    data = args.output / f"calls{suffix}.csv"
    with data.open("w", encoding="ascii") as ids:
        ids.write("SEQUENTIAL\n")
        for i in range(args.calls):
            local = stack.enter_context(socket.socket(socket.AF_INET, socket.SOCK_DGRAM))
            local.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 262144)
            local.setblocking(False)
            port = PORT + 2 * i
            local.bind((CALLER_IP, port))
            code = code_by_room[i % 2]
            answer = "3" if i % 2 else "5"
            wrong = i % 4 >= 2
            target = Call(i, local, code, "1" if wrong else answer, "003" if wrong else "002")
            calls.append(target)
            selector.register(local, selectors.EVENT_READ, target)
            identities = "+44770090" + str(i).zfill(4)
            ids.write(f"{identities};{port}\n")
    hold = 12 if reconnect else args.hold
    duplicate_ack_delay = None
    if args.duplicate_after_ack and not reconnect:
        with wave.open(str(args.prompts / "007.wav"), "rb") as prompt:
            # Allow the full cue duration after its first recognized packet.
            duplicate_ack_delay = prompt.getnframes() / prompt.getframerate()
    media = Media(
        selector, prompt_samples(args.prompts), calls,
        wait_for_window=args.actual and not reconnect,
        exercise_every=args.exercise_every,
        duplicate=args.same_call_duplicate and not reconnect,
        hold=hold,
        duplicate_ack_delay=duplicate_ack_delay,
    )
    scenario = args.output / f"inbound{suffix}.xml"
    write_text(scenario, (HERE / "inbound.xml").read_text(encoding="ascii").replace(
        "__HOLD_MS__", str(hold * 1000),
    ))
    sipp = start(stack, args, [
        args.runtime / "usr/bin/sipp", f"{GATEWAY_IP}:5060", "-s", DID,
        "-i", CALLER_IP, "-p", "5070", "-mi", CALLER_IP,
        "-sf", scenario, "-inf", data,
        "-m", str(args.calls), "-l", str(args.calls), "-r", str(args.rate),
        "-trace_stat", "-stf", f"sipp-stats{suffix}.csv", "-fd", "1",
        "-trace_error_codes",
        *(["-trace_err", "-error_file", f"sipp-errors{suffix}.log"] if args.diagnostics else []),
        "-nostdin", "-timeout", f"{hold + args.calls // args.rate + 25}s",
        "-timeout_error",
    ], f"sipp{suffix}", env)
    media.run(sipp)
    rows = []
    stats_file = args.output / f"sipp-stats{suffix}.csv"
    if stats_file.is_file():
        with stats_file.open(encoding="ascii") as stats:
            rows = list(csv.DictReader(stats, delimiter=";"))
    summary = {
        "exit": sipp.returncode,
        **sipp_stat(rows),
        **media.summary(),
    }
    if args.diagnostics:
        summary["signalingStages"] = signaling_stages(args.output, scenario, suffix, rows)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ("runtime", "gateway", "adapter", "prompts", "output"):
        parser.add_argument("--" + option, required=True, type=Path)
    parser.add_argument("--modules", type=Path)
    parser.add_argument("--fastagi", type=Path)
    parser.add_argument("--diagnostics", action="store_true")
    parser.add_argument("--transport-stall", choices=("start", "poll"))
    parser.add_argument("--calls", default=1, type=int, choices=range(1, 1001), metavar="1–1000")
    parser.add_argument("--hold", default=12, type=int)
    parser.add_argument("--rate", default=100, type=int)
    parser.add_argument("--actual", action="store_true")
    parser.add_argument("--leading-zero", action="store_true")
    parser.add_argument("--reconnect", action="store_true")
    parser.add_argument("--same-call-duplicate", action="store_true")
    parser.add_argument("--duplicate-after-ack", action="store_true")
    parser.add_argument("--exercise-every", default=0, type=int, metavar="SECONDS")
    args = parser.parse_args()
    if not 10 <= args.hold <= 5300 or not 1 <= args.rate <= 250:
        parser.error("hold must be 10–5300 seconds and rate 1–250 calls/s")
    if (args.reconnect or args.same_call_duplicate) and not args.actual:
        parser.error("--reconnect and --same-call-duplicate require the actual backend")
    if args.leading_zero and args.actual:
        parser.error("--leading-zero selects a synthetic fixture invite code")
    if args.diagnostics and (not args.fastagi or args.actual):
        parser.error("--diagnostics requires a synthetic FastAGI run")
    if args.transport_stall and (not args.diagnostics or args.calls != 1):
        parser.error("--transport-stall requires one synthetic diagnostic call")
    if args.duplicate_after_ack and not args.same_call_duplicate:
        parser.error("--duplicate-after-ack requires --same-call-duplicate")
    if args.exercise_every and args.exercise_every < 10:
        parser.error("--exercise-every must be at least 10 seconds")
    assert_isolated()
    for name in ("runtime", "gateway", "adapter", "prompts", "output"):
        setattr(args, name, getattr(args, name).resolve())
    if args.modules:
        args.modules = args.modules.resolve(strict=True)
    if args.fastagi:
        args.fastagi = args.fastagi.resolve(strict=True)
    args.output.mkdir(mode=0o700)
    env = {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": str(args.output),
        "LD_LIBRARY_PATH": ":".join(str(args.runtime / path) for path in (
            "usr/lib/x86_64-linux-gnu", "lib/x86_64-linux-gnu"
        )),
        "TADA_AA_SIP_ENABLED": "1",
        "TADA_AA_SIP_DID": DID,
        "TADA_AA_SIP_TOKEN": secrets.token_hex(32),
        "TADA_PILOT_SECRET": secrets.token_hex(32),
        "TADA_RAZZIA_API_URL": "http://127.0.0.1:3019/api/games/pilot-phone",
        "TADAZZ_QA_FIXTURE": str(args.output / "game-fixture"),
        "TADAZZ_QA_FIXTURE_CODE": "012345" if args.leading_zero else "123456",
        "TADAZZ_QA_CALLERS": str(args.calls),
    }
    if args.fastagi:
        env["TADA_AA_FASTAGI_TOKEN"] = secrets.token_hex(32)
    os.umask(0o077)
    config = configure_asterisk(args)
    asterisk_bin = args.runtime / "usr/sbin/asterisk"
    receipt = {
        "backendType": "actual" if args.actual else "synthetic",
        "gatewayType": "FastAGI" if args.fastagi else "local AGI",
        "scheduledCalls": args.calls,
        "holdSeconds": args.hold,
        "rampCallsPerSecond": args.rate,
        "usedLeadingZeroCode": args.leading_zero,
        "peakResourcesSampled": {},
    }
    if args.same_call_duplicate:
        receipt["duplicateTiming"] = "detected acknowledgement" if args.duplicate_after_ack else "fixed delay from answer"
    try:
        with ExitStack() as stack:
            if args.actual:
                extensions = HERE.parents[2]
                backend_command = [
                    extensions / "node_modules/.bin/tsx", "--tsconfig",
                    extensions.parent / "tsconfig.json", HERE / "backend-actual.ts",
                ]
            else:
                backend_command = ["node", HERE / "backend-fixture.cjs"]
            adapter_command = ["node", args.adapter]
            adapter_env = fixture_env = env
            if args.diagnostics:
                preload = ["node", "--require", HERE / "observe_node.cjs"]
                backend_command = [*preload, HERE / "backend-fixture.cjs"]
                adapter_command = [*preload, args.adapter]
                fixture_env = {**env, "TADAZZ_QA_PROBE_ROLE": "fixture"}
                adapter_env = {**env, "TADAZZ_QA_PROBE_ROLE": "adapter"}
            backend = start(stack, args, backend_command, "backend", fixture_env)
            wait_ready(backend, lambda: len(get_json(3019, "/qa/receipt")["rooms"]) == 2)
            adapter = start(stack, args, adapter_command, "adapter", adapter_env)
            wait_ready(adapter, lambda: get_json(3187, "/health"))
            stall = None
            fastagi_env = env
            pass_fds = ()
            if args.transport_stall:
                from transport_stall import ATTEMPT_REPORT, OwnedAdapterStall
                stall = OwnedAdapterStall(adapter)
                stack.callback(stall.close)
                fd = stall.observer.fileno()
                fastagi_env = {
                    **env,
                    "TADAZZ_QA_STALL_PHASE": args.transport_stall,
                    "TADAZZ_QA_STALL_CONTROL_FD": str(fd),
                }
                pass_fds = (fd,)
            fastagi = None
            if args.fastagi:
                wrapper = [HERE / "observe_fastagi.py"] if args.diagnostics else []
                fastagi = start(
                    stack, args, ["python3", *wrapper, args.fastagi],
                    "fastagi", fastagi_env, pass_fds=pass_fds,
                )
                if stall:
                    stall.observer.close()
                def fastagi_ready():
                    with socket.create_connection(("127.0.0.1", 3188), timeout=1):
                        return True
                wait_ready(fastagi, fastagi_ready)
            asterisk = start(stack, args, [asterisk_bin, "-C", config, "-f", "-n"], "asterisk", env)
            def asterisk_ready():
                result = subprocess.run(
                    [asterisk_bin, "-C", config, "-rx", "pjsip show endpoint tadazz-aa-inbound"],
                    env=env, capture_output=True, timeout=3,
                )
                return b"tadazz-aa-inbound" in result.stdout and b"Unable to find object" not in result.stdout
            wait_ready(asterisk, asterisk_ready)
            diagnostic = None
            if args.diagnostics:
                diagnostic = (
                    args.output / "resource-probe.jsonl",
                    [asterisk_bin, "-C", config, "-rx", "core show taskprocessors"],
                    env,
                )
            stop_event = Event()
            sampler = Thread(
                target=load_samples,
                args=(stop_event, asterisk, adapter, fastagi, receipt["peakResourcesSampled"], diagnostic),
                daemon=True,
            )
            sampler.start()
            stack.callback(stop_samples, stop_event, sampler)
            with ExitStack() as calls:
                receipt.update(run_calls(calls, args, env))
            if stall:
                stall.finished.wait(7)
                details = args.output / ATTEMPT_REPORT
                receipt["transportStall"] = {**stall.receipt, "phase": args.transport_stall}
                if details.is_file():
                    receipt["transportStall"].update(json.loads(details.read_text(encoding="ascii")))
            time.sleep(0.35)
            receipt["backendAfterFirstBatch"] = backend_receipt()
            if args.reconnect:
                with ExitStack() as calls:
                    receipt["reconnect"] = run_calls(calls, args, env, reconnect=True)
                time.sleep(0.35)
            receipt["backend"] = backend_receipt()
            if args.diagnostics:
                adapter.send_signal(signal.SIGUSR2)
                backend.send_signal(signal.SIGUSR2)
                time.sleep(0.35)
    except Exception as error:
        receipt["harnessError"] = str(error)
        write_text(args.output / "receipt.json", json.dumps(receipt, indent=2) + "\n")
        print(json.dumps(receipt), flush=True)
        raise
    passed = (
        receipt["exit"] == receipt["sipFailed"] == 0
        and receipt["sipSuccessful"] == receipt["callsWithOrderedResult"] == args.calls
        and receipt["callsWithUnexpectedVerdict"] == 0
        and receipt["backend"]["joins"] == receipt["backend"]["accepted"] == args.calls
        and receipt["backend"]["hangups"] == args.calls * (2 if args.reconnect else 1)
        and receipt["backend"]["duplicateAnswers"] == receipt["backend"]["bindingErrors"] == 0
    )
    if args.actual:
        backend = receipt["backend"]
        correct = sum(1 for index in range(args.calls) if index % 4 < 2)
        passed = (
            passed
            and backend["wrongRoom"] == backend["changedRoster"] == backend["failures"] == 0
            and sum(room["correctVerdicts"] for room in backend["rooms"]) == correct
            and sum(room["wrongVerdicts"] for room in backend["rooms"]) == args.calls - correct
            and all(room["roster"] == room["expected"] and room["active"] == 0 for room in backend["rooms"])
            and all(room["scored"] == room["correctVerdicts"] for room in backend["rooms"])
            and sum(room["points"] for room in backend["rooms"]) > 0
        )
    else:
        backend = receipt["backend"]
        passed = (
            passed
            and backend["peakActive"] == args.calls
            and backend["failures"] == 0
            and all(
                room["roster"] == room["answered"] == (args.calls + 1 - index) // 2
                and room["active"] == 0
                for index, room in enumerate(backend["rooms"])
            )
        )
    if args.reconnect:
        reconnect = receipt["reconnect"]
        passed = (
            passed
            and receipt["backend"]["reconnects"] == args.calls
            and reconnect["sipSuccessful"] == reconnect["callsWithCue"]["001"] == args.calls
            and reconnect["callsWithCue"]["007"] == 0
            and [r["points"] for r in receipt["backendAfterFirstBatch"]["rooms"]]
            == [r["points"] for r in receipt["backend"]["rooms"]]
        )
    if args.same_call_duplicate:
        passed = (
            passed
            and receipt["sameCallDuplicateDigits"] == receipt["callsWithCue"]["004"] == args.calls
            and receipt["backend"]["answerRequests"] == args.calls
        )
    if args.exercise_every:
        passed = (
            passed
            and receipt["callsWithExerciseReply"] == args.calls
            and receipt["postJoinExerciseDigits"] == receipt["postJoinExerciseReplies"]
        )
    if args.transport_stall:
        stall = receipt["transportStall"]
        attempts = stall.get("attempts", [])
        passed = (
            passed
            and stall["triggered"]
            and 5000 < stall.get("adapterPausedMs", 0) < 6300
            and stall.get("recovered", False)
            and len(attempts) == 2
            and all(attempt["sameEventId"] for attempt in attempts)
            and attempts[0]["outcome"] == "cancelled"
            and attempts[1]["outcome"] == "continued"
            and attempts[1]["endedMs"] <= 12000
        )
    receipt["passed"] = passed
    if args.diagnostics:
        receipt["diagnosticFiles"] = [
            "adapter-probe.jsonl", "fastagi-probe.jsonl", "fixture-probe.jsonl", "resource-probe.jsonl",
        ]
    write_text(args.output / "receipt.json", json.dumps(receipt, indent=2) + "\n")
    print(json.dumps(receipt), flush=True)
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
