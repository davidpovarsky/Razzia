#!/usr/bin/python3
"""Async loopback FastAGI for the inbound Tadazz A&A DID."""

import argparse
import asyncio
import base64
import hashlib
import hmac
import json
import os
import random
import re
import runpy
import secrets
import signal
import sys
import tempfile
import time
import urllib.parse
from pathlib import Path

# The executable classic AGI owns the shared wire validation. Its main()
# executes only when Asterisk calls that executable directly.
CLASSIC = runpy.run_path(str(Path(__file__).with_name("tadazz-aa-sip.agi")), run_name="agi")
ChannelClosed = CLASSIC["ChannelClosed"]
GatewayError = CLASSIC["GatewayError"]
INPUT_DIGITS = CLASSIC["INPUT_DIGITS"]
MAX_RESPONSE_BYTES = CLASSIC["MAX_RESPONSE_BYTES"]
ADAPTER_ENDPOINT = (CLASSIC["ADAPTER_HOST"], CLASSIC["ADAPTER_PORT"])
ADAPTER_PATH = CLASSIC["ADAPTER_PATH"]
adapter_cues = CLASSIC["adapter_cues"]
call_event = CLASSIC["call_event"]
command_result = CLASSIC["command_result"]
keypad_digit = CLASSIC["keypad_digit"]
make_call = CLASSIC["make_call"]
read_token = CLASSIC["read_token"]

HOST = "127.0.0.1"
PORT = 3188
SCRIPT = "tadazz-aa-sip"
LINE_LIMIT = 4096
HTTP_HEADER_LIMIT = 8192
HANDSHAKE_TIMEOUT = 3
CHANNEL_COMMAND_TIMEOUT = 30
CODE_PROMPTS = frozenset(("000", "006"))
CODE_LENGTH = 6
CODE_DIGIT_TIMEOUT_MS = 4000
ADAPTER_EVENT_TIMEOUT = 5
ADAPTER_TIMEOUT_RETRY_SECONDS = 2
ADAPTER_TIMEOUT_RETRY_JITTER = (0.125, 0.375)
MAX_ADAPTER_TIMEOUT_RETRIES = 16

# Shared-line AI Support timing & protocol constants
SUPPORT_ELIGIBILITY_TIMEOUT = 0.4
SUPPORT_REQUEST_TIMEOUT = 15.0
SUPPORT_END_TIMEOUT = 5.0
SUPPORT_MAX_RESPONSE_BYTES = 65536
LANG_SELECT_TIMEOUT_MS = 5000
SUPPORT_IDLE_TIMEOUT_MS = 15000
INTER_DIGIT_TIMEOUT_MS = 5000
SUPPORT_RECORD_TIMEOUT_MS = 15000
SUPPORT_RECORD_SILENCE_S = 2
SUPPORT_MAX_WAV_BYTES = 200000
SUPPORT_MAX_TURNS = 30
SUPPORT_MAX_SESSION_SECONDS = 710
MAX_SHARED_REPLAYS = 3
MAX_CODE_RETRIES = 3

SUPPORT_TOPICS = frozenset((
    "phone",
    "join",
    "billing",
    "save",
    "audio",
    "launch",
    "editor",
    "clarify",
    "scope",
    "human",
    "denied",
    "limit",
    "linked",
    "lang_select",
    "shared_menu",
    "support_greeting",
    "extra_verify",
    "return_to_game",
))


async def _read_http_headers(reader):
    try:
        raw = await reader.readuntil(b"\r\n\r\n")
    except asyncio.LimitOverrunError as error:
        raise GatewayError("response headers too large") from error
    lines = raw[:-4].split(b"\r\n")
    if not re.fullmatch(rb"HTTP/1\.[01] 200(?: [^\r\n]*)?", lines[0]):
        raise GatewayError("upstream refused request")
    headers = {}
    for line in lines[1:]:
        field, separator, value = line.partition(b":")
        name = field.lower()
        if not separator or name in headers:
            raise GatewayError("invalid response headers")
        headers[name] = value.strip()
    content_type = headers.get(b"content-type", b"").partition(b";")[0].strip()
    if content_type.lower() != b"application/json":
        raise GatewayError("invalid response content type")
    return headers


async def _read_http_body(reader, headers, max_bytes):
    transfer = headers.get(b"transfer-encoding", b"").lower()
    length = headers.get(b"content-length", b"")
    if not transfer and re.fullmatch(rb"[0-9]{1,6}", length):
        count = int(length)
        if count > max_bytes:
            raise GatewayError("response too large")
        return await reader.readexactly(count)
    if transfer != b"chunked" or length:
        raise GatewayError("invalid response framing")
    parts = bytearray()
    while True:
        size = await reader.readline()
        if not re.fullmatch(rb"[0-9a-fA-F]{1,6}\r\n", size):
            raise GatewayError("invalid chunk length")
        count = int(size, 16)
        if len(parts) + count > max_bytes:
            raise GatewayError("response too large")
        if count:
            parts.extend(await reader.readexactly(count))
        if await reader.readexactly(2) != b"\r\n":
            raise GatewayError("invalid chunk ending")
        if not count:
            return bytes(parts)


class SupportBridge:
    """Async loopback-only HMAC-signed bridge to tadazz-ai-support."""

    def __init__(
        self,
        base_url,
        gateway_key,
        tmp_dir=None,
        eligibility_timeout=SUPPORT_ELIGIBILITY_TIMEOUT,
    ):
        parsed = urllib.parse.urlsplit(str(base_url))
        if (
            parsed.scheme != "http"
            or parsed.hostname != "127.0.0.1"
            or parsed.port is None
            or not (1 <= parsed.port <= 65535)
            or parsed.username is not None
            or parsed.password is not None
            or parsed.query
            or parsed.fragment
            or parsed.path not in ("", "/")
        ):
            raise GatewayError("unsafe support bridge URL")
        if not isinstance(gateway_key, str) or len(gateway_key) < 32:
            raise GatewayError("invalid support bridge gateway key")
        self.endpoint = (parsed.hostname, parsed.port)
        self.gateway_key = gateway_key
        self.eligibility_timeout = eligibility_timeout
        if tmp_dir is not None:
            self.tmp_dir = str(tmp_dir)
        else:
            self.tmp_dir = "/dev/shm" if os.path.isdir("/dev/shm") else tempfile.gettempdir()

    @classmethod
    def from_env(cls, environ):
        if environ.get("TADA_AA_SUPPORT_FASTAGI_ENABLED") != "true":
            return None
        base_url = environ.get("TADA_AA_SUPPORT_URL", "").strip()
        key = environ.get("TADA_AA_SUPPORT_GATEWAY_KEY", "")
        key_file = environ.get("TADA_AA_SUPPORT_GATEWAY_KEY_FILE", "")
        if key_file and not key:
            key = Path(key_file).read_text(encoding="ascii").rstrip("\r\n")
        return cls(base_url, key)

    def _sign_headers(self, path, raw):
        ts = str(int(time.time() * 1000))
        nonce = secrets.token_hex(16)
        # Canonical wire frame matching services/tadazz-ai-support/protocol.mjs (role="gateway")
        frame = (
            f"tadazz-support-v1\ngateway\nPOST\n{path}\n{ts}\n{nonce}\n"
        ).encode("utf-8") + raw
        sig = hmac.new(
            self.gateway_key.encode("utf-8"), frame, hashlib.sha256
        ).hexdigest()
        return ts, nonce, sig

    async def _post(self, path, payload, timeout):
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        ts, nonce, sig = self._sign_headers(path, raw)
        writer = None
        try:
            async with asyncio.timeout(timeout):
                reader, writer = await asyncio.open_connection(
                    *self.endpoint, limit=HTTP_HEADER_LIMIT
                )
                req = (
                    f"POST {path} HTTP/1.1\r\n"
                    f"Host: {self.endpoint[0]}:{self.endpoint[1]}\r\n"
                    "Content-Type: application/json\r\n"
                    f"Content-Length: {len(raw)}\r\n"
                    "Connection: close\r\n"
                    f"X-Tas-Time: {ts}\r\n"
                    f"X-Tas-Nonce: {nonce}\r\n"
                    f"X-Tas-Signature: {sig}\r\n\r\n"
                ).encode("ascii") + raw
                writer.write(req)
                await writer.drain()
                headers = await _read_http_headers(reader)
                body = await _read_http_body(reader, headers, SUPPORT_MAX_RESPONSE_BYTES)
                data = json.loads(body.decode("utf-8"))
                if not isinstance(data, dict):
                    raise GatewayError("invalid support response")
                return data
        finally:
            if writer is not None:
                writer.close()

    async def check_eligible(self, caller, line_language="en"):
        if not caller:
            return {"eligible": False}
        lang = "he" if line_language == "he" else "en"
        try:
            data = await self._post(
                "/internal/voice/eligible",
                {"caller": caller, "lineLanguage": lang},
                timeout=self.eligibility_timeout,
            )
            return data if isinstance(data, dict) else {"eligible": False}
        except (TimeoutError, GatewayError, ValueError, OSError, EOFError):
            # Strict fail-open: never block or delay regular game players.
            return {"eligible": False}

    async def begin_caller(self, actor, caller, lang):
        safe_lang = "he" if lang == "he" else "en"
        return await self._post(
            "/internal/voice/begin-caller",
            {"actor": actor, "caller": caller, "lang": safe_lang},
            timeout=SUPPORT_REQUEST_TIMEOUT,
        )

    async def voice_turn(self, actor, event_id, wav_bytes, lang):
        safe_lang = "he" if lang == "he" else "en"
        return await self._post(
            "/internal/voice/turn",
            {
                "actor": actor,
                "eventId": str(event_id),
                "audio": base64.b64encode(wav_bytes).decode("ascii"),
                "lang": safe_lang,
            },
            timeout=SUPPORT_REQUEST_TIMEOUT,
        )

    async def end_voice(self, actor, seconds):
        bounded = min(720, max(0, int(seconds)))
        return await self._post(
            "/internal/voice/end",
            {"actor": actor, "seconds": bounded},
            timeout=SUPPORT_END_TIMEOUT,
        )


class AsyncAdapter:
    def __init__(self, token, endpoint, retry_slots):
        self.token = token
        self.endpoint = endpoint
        self.retry_slots = retry_slots
        self.reader = None
        self.writer = None

    def close(self):
        if self.writer is not None:
            self.writer.close()
        self.reader = self.writer = None

    async def send(self, payload, deadline=5):
        return await self._send_attempts(payload, deadline, attempts=2)

    async def send_event(self, payload):
        try:
            return await self.send(payload, deadline=ADAPTER_EVENT_TIMEOUT)
        except TimeoutError:
            if payload["event"] not in ("start", "poll") or self.retry_slots.locked():
                raise
            # The adapter deduplicates START and the last POLL by event ID.
            # Reserve a slot before jittering so a timeout burst cannot queue up.
            async with self.retry_slots:
                await asyncio.sleep(random.uniform(*ADAPTER_TIMEOUT_RETRY_JITTER))
                return await self._send_attempts(
                    payload, ADAPTER_TIMEOUT_RETRY_SECONDS, attempts=1
                )

    async def _send_attempts(self, payload, deadline, attempts):
        try:
            async with asyncio.timeout(deadline):
                for attempt in range(attempts):
                    try:
                        return await self.exchange(payload)
                    except (
                        ConnectionResetError, BrokenPipeError, asyncio.IncompleteReadError,
                    ):
                        self.close()
                        if attempt + 1 == attempts:
                            raise
        except (GatewayError, ValueError, OSError, EOFError, asyncio.CancelledError):
            self.close()
            raise

    async def exchange(self, payload):
        if self.writer is None or self.reader.at_eof():
            self.close()
            self.reader, self.writer = await asyncio.open_connection(
                *self.endpoint, limit=HTTP_HEADER_LIMIT
            )
        body = json.dumps(payload, separators=(",", ":")).encode("ascii")
        headers = (
            f"POST {ADAPTER_PATH} HTTP/1.1\r\n"
            f"Host: {self.endpoint[0]}:{self.endpoint[1]}\r\n"
            f"Authorization: Bearer {self.token}\r\n"
            "Content-Type: application/json\r\n"
            f"Content-Length: {len(body)}\r\n\r\n"
        )
        self.writer.write(headers.encode("ascii") + body)
        await self.writer.drain()
        headers = await self.read_headers()
        result = adapter_cues(await self.read_body(headers))
        if headers.get(b"connection", b"").lower() == b"close":
            self.close()
        return result

    async def read_headers(self):
        return await _read_http_headers(self.reader)

    async def read_body(self, headers):
        return await _read_http_body(self.reader, headers, MAX_RESPONSE_BYTES)


class FastChannel:
    def __init__(self, reader, writer):
        self.reader = reader
        self.writer = writer
        self.replies = asyncio.Queue(maxsize=1)

    async def environment(self):
        environment = {}
        async with asyncio.timeout(HANDSHAKE_TIMEOUT):
            for _ in range(64):
                line = await self.reader.readline()
                if not line or len(line) > LINE_LIMIT:
                    raise ChannelClosed
                if line in (b"\n", b"\r\n"):
                    return environment
                key, separator, value = line.decode("utf-8", errors="replace").rstrip(
                    "\r\n"
                ).partition(": ")
                if separator and key.startswith("agi_"):
                    if key in environment:
                        raise GatewayError("duplicate AGI environment field")
                    environment[key] = value
        raise GatewayError("invalid AGI environment")

    async def authenticate(self, metadata, expected):
        # Older dialplans remain valid while the gateway is upgraded first.
        # An explicitly supplied bad argument never falls back to another path.
        if "agi_arg_1" in metadata:
            return hmac.compare_digest(metadata["agi_arg_1"].encode("utf-8"), expected)

        # Fetch the same existing process credential before opening the adapter.
        # The dialplan/channel application arguments no longer contain a secret.
        # AGI wire debugging must still be disabled because it records replies.
        async with asyncio.timeout(HANDSHAKE_TIMEOUT):
            self.writer.write(b"GET FULL VARIABLE ${ENV(TADA_AA_FASTAGI_TOKEN)}\n")
            await self.writer.drain()
            reply = await self.reader.readline()
        if not reply or len(reply) > LINE_LIMIT:
            return False
        match = re.fullmatch(
            rb"200 result=1 \((" + CLASSIC["TOKEN_PATTERN"].encode("ascii") + rb")\)\r?\n",
            reply,
        )
        return match is not None and hmac.compare_digest(match[1], expected)

    async def monitor(self):
        # Asterisk can report HANGUP or close TCP while a backend request is
        # pending. This task reads continuously so that the call can cancel it.
        while True:
            line = await self.reader.readline()
            if not line or line.startswith((b"HANGUP", b"511 ")):
                return
            if len(line) > LINE_LIMIT:
                raise GatewayError("oversized AGI response")
            self.replies.put_nowait(line.decode("ascii"))

    async def exchange(self, command):
        async with asyncio.timeout(CHANNEL_COMMAND_TIMEOUT):
            self.writer.write((command + "\n").encode("ascii"))
            await self.writer.drain()
            return await self.replies.get()

    async def command(self, command):
        return command_result(await self.exchange(command))

    async def receive_code(self, cue, remaining):
        filename = f"tadazz/aa/{cue}" if cue else '""'
        reply = await self.exchange(f"GET DATA {filename} {CODE_DIGIT_TIMEOUT_MS} {remaining}")
        if reply.rstrip("\r\n") == "200 result=-1":
            raise ChannelClosed
        match = re.fullmatch(r"200 result=([0-9*ABCD]*)( \(timeout\))?\r?\n", reply)
        if not match or len(match[1]) > remaining:
            raise GatewayError("invalid AGI code response")
        digits, timed_out = match[1], match[2] is not None
        if timed_out and len(digits) == remaining:
            raise GatewayError("inconsistent AGI code timeout")
        return digits, timed_out

    async def receive_digit(self, cues, timeout_ms):
        digit = None
        for cue in cues:
            escape_digits = INPUT_DIGITS if digit is None else ""
            result = await self.command(f'STREAM FILE tadazz/aa/{cue} "{escape_digits}"')
            if result:
                digit = keypad_digit(result)
        if digit is not None:
            return digit
        return keypad_digit(await self.command(f"WAIT FOR DIGIT {timeout_ms}"))

    async def play_support(self, lang, topic, escape_digits=""):
        safe_lang = "he" if lang == "he" else "en"
        safe_topic = topic if topic in SUPPORT_TOPICS else "human"
        result = await self.command(
            f'STREAM FILE tadazz/support/{safe_lang}/{safe_topic} "{escape_digits}"'
        )
        return keypad_digit(result)

    async def play_aa(self, cue, escape_digits=INPUT_DIGITS):
        result = await self.command(f'STREAM FILE tadazz/aa/{cue} "{escape_digits}"')
        return keypad_digit(result)

    async def wait_digit(self, timeout_ms):
        return keypad_digit(await self.command(f"WAIT FOR DIGIT {timeout_ms}"))

    async def record_turn(self, stem):
        reply = await self.exchange(
            f'RECORD FILE {stem} wav "#*" {SUPPORT_RECORD_TIMEOUT_MS} 0 BEEP s={SUPPORT_RECORD_SILENCE_S}'
        )
        if "(hangup)" in reply:
            raise ChannelClosed
        return keypad_digit(command_result(reply))


async def select_support_language(channel):
    digit = await channel.play_support("en", "lang_select", escape_digits="12")
    if digit is None:
        digit = await channel.wait_digit(LANG_SELECT_TIMEOUT_MS)
    return "he" if digit == "2" else "en"


async def collect_code_or_support(channel, lang):
    """Shared-line room-code or AI-support collector for recognized licensed callers.

    IDLE PHASE (0 digits):
      - Plays shared_menu and waits up to SUPPORT_IDLE_TIMEOUT_MS (15s).
      - 0 digits after 15s -> ("support", None).
      - '*' -> replays shared_menu and stays in join.
    ACTIVE TYPING PHASE (>=1 digit):
      - Cancels the 15s idle timer immediately.
      - Collects digits one-by-one with INTER_DIGIT_TIMEOUT_MS (5s) per digit.
      - '1' followed by '#' -> ("support", None) immediately.
      - Any 6 digits (including '123456', even typed slowly) -> ("code", code).
      - Partial non-'1' + '#', '*', or mid-code timeout -> replays normal room-code
        retry ('006') without ever hijacking into support.
    """
    in_retry = False
    retry_attempts = 0
    idle_replays = 0

    while True:
        if not in_retry:
            first_digit = await channel.play_support(lang, "shared_menu", escape_digits=INPUT_DIGITS)
            if first_digit is None:
                first_digit = await channel.wait_digit(SUPPORT_IDLE_TIMEOUT_MS)
            if first_digit is None:
                return ("support", None)
            if first_digit in ("*", "#"):
                idle_replays += 1
                if idle_replays >= MAX_SHARED_REPLAYS:
                    in_retry = True
                continue
        else:
            first_digit = await channel.play_aa("006", escape_digits=INPUT_DIGITS)
            if first_digit is None:
                first_digit = await channel.wait_digit(INTER_DIGIT_TIMEOUT_MS)
            if first_digit is None or first_digit in ("*", "#"):
                retry_attempts += 1
                if retry_attempts >= MAX_CODE_RETRIES:
                    await channel.command('STREAM FILE tadazz/aa/008 ""')
                    return ("hangup", None)
                continue

        # ACTIVE TYPING PHASE: first digit is 0-9; 15s support idle timer is cancelled.
        code = first_digit
        aborted = False
        while len(code) < CODE_LENGTH:
            digit = await channel.wait_digit(INTER_DIGIT_TIMEOUT_MS)
            if not in_retry and digit == "#" and code == "1":
                return ("support", None)
            if digit is None or not digit.isdigit():
                # Mid-room-code timeout, partial non-'1' '#', or '*':
                # NEVER transfer to support; replay normal room-code retry (006).
                aborted = True
                break
            code += digit

        if not aborted and len(code) == CODE_LENGTH:
            return ("code", code)

        retry_attempts += 1
        in_retry = True
        if retry_attempts >= MAX_CODE_RETRIES:
            await channel.command('STREAM FILE tadazz/aa/008 ""')
            return ("hangup", None)


async def _end_support_safe(support, actor, elapsed):
    try:
        await support.end_voice(actor, elapsed)
    except (TimeoutError, GatewayError, ValueError, OSError, EOFError):
        pass


async def run_support_session(channel, support, call, lang):
    """Run an interactive AI Voice Support session on the shared line.

    Returns True when the caller chooses to return to game join ('*' or returnToGame),
    False otherwise.
    """
    actor = call["callId"]
    began_session = False
    reported_end = False
    return_to_game = False
    start_mono = time.monotonic()

    async def report_end_once():
        nonlocal reported_end
        if not began_session or reported_end:
            return
        reported_end = True
        elapsed = min(720, max(0, int(round(time.monotonic() - start_mono))))
        cleanup = asyncio.create_task(_end_support_safe(support, actor, elapsed))
        try:
            await asyncio.shield(cleanup)
        except asyncio.CancelledError:
            await cleanup
            raise

    try:
        try:
            resp = await support.begin_caller(actor, call["caller"], lang)
        except (TimeoutError, GatewayError, ValueError, OSError, EOFError):
            digit = await channel.play_support(lang, "human", escape_digits="*")
            if digit == "*":
                return_to_game = True
            return return_to_game

        if not resp.get("ok"):
            digit = await channel.play_support(lang, "denied", escape_digits="*")
            if digit == "*":
                return_to_game = True
            return return_to_game

        began_session = True
        start_mono = time.monotonic()
        deadline_ms = resp.get("deadline")
        max_duration = SUPPORT_MAX_SESSION_SECONDS
        if isinstance(deadline_ms, (int, float)):
            rem = int((deadline_ms - time.time() * 1000) / 1000)
            if rem > 0:
                max_duration = min(SUPPORT_MAX_SESSION_SECONDS, rem)

        greet_digit = await channel.play_support(lang, "support_greeting", escape_digits="*")
        if greet_digit == "*":
            return_to_game = True
        else:
            with tempfile.TemporaryDirectory(prefix="tas-", dir=support.tmp_dir) as tmpdir:
                for turn_idx in range(SUPPORT_MAX_TURNS):
                    if time.monotonic() - start_mono > max_duration:
                        break
                    turn_stem = Path(tmpdir) / f"turn-{turn_idx}"
                    rec_digit = await channel.record_turn(turn_stem)
                    wav_path = turn_stem.with_suffix(".wav")
                    if rec_digit == "*":
                        if wav_path.is_file():
                            wav_path.unlink(missing_ok=True)
                        return_to_game = True
                        break
                    if not wav_path.is_file():
                        break
                    wav_size = wav_path.stat().st_size
                    if wav_size == 0 or wav_size > SUPPORT_MAX_WAV_BYTES:
                        wav_path.unlink(missing_ok=True)
                        break
                    wav_bytes = wav_path.read_bytes()
                    wav_path.unlink(missing_ok=True)
                    try:
                        answer = await support.voice_turn(actor, str(turn_idx), wav_bytes, lang)
                    except (TimeoutError, GatewayError, ValueError, OSError, EOFError):
                        digit = await channel.play_support(lang, "human", escape_digits="*")
                        if digit == "*":
                            return_to_game = True
                        break

                    if answer.get("returnToGame"):
                        return_to_game = True
                        break

                    topic = answer.get("topic", "human")
                    play_digit = await channel.play_support(
                        lang,
                        topic if topic in SUPPORT_TOPICS else "human",
                        escape_digits="*",
                    )
                    if play_digit == "*":
                        return_to_game = True
                        break
                    if answer.get("handoff"):
                        break
    finally:
        await report_end_once()

    if return_to_game:
        await channel.play_support(lang, "return_to_game", escape_digits="")
        return True
    return False


async def collect_code(channel, adapter, call, cue):
    code = ""
    while len(code) < CODE_LENGTH:
        remaining = CODE_LENGTH - len(code)
        digits, timed_out = await channel.receive_code(cue, remaining)
        cue = None
        # Asterisk consumes the # terminator and returns immediately. A short
        # response without a timeout therefore means the caller ended entry.
        if not timed_out and len(digits) < remaining:
            return await adapter.send(call_event(call, "digit", "#"))
        if "*" in digits:
            return await adapter.send(call_event(call, "digit", "*"))
        if digits and not digits.isdigit():
            return await adapter.send(call_event(call, "digit", "#"))
        code += digits
        if timed_out:
            # Keep partial input local and let the adapter enforce expiry.
            cues = await adapter.send_event(call_event(call, "poll"))
            if cues is None or cues:
                return cues

    # Asterisk captured the full code before any digit crosses the API. Its
    # existing per-digit contract owns code validation and room admission.
    for digit in code:
        cues = await adapter.send(call_event(call, "digit", digit))
        if cues is None or cues:
            return cues
    raise GatewayError("adapter omitted code result")


async def _submit_prefetched_code(adapter, call, code):
    for digit in code:
        cues = await adapter.send(call_event(call, "digit", digit))
        if cues is None or cues:
            return cues
    raise GatewayError("adapter omitted code result")


async def run_call(channel, adapter, call, timeout_ms, support=None, line_language="en"):
    already_answered = False
    prefetched_code = None
    adapter_started = False

    if support is not None and call["caller"] is not None:
        elig = await support.check_eligible(call["caller"], line_language=line_language)
        if elig.get("eligible") is True:
            if await channel.command("ANSWER") != 0:
                raise GatewayError("Asterisk did not answer")
            already_answered = True
            lang = await select_support_language(channel)
            action, value = await collect_code_or_support(channel, lang)
            if action == "hangup":
                return
            if action == "support":
                returned_to_game = await run_support_session(channel, support, call, lang)
                if not returned_to_game:
                    return
                # Returned cleanly from support -> fall through to game join flow.
            elif action == "code":
                prefetched_code = value

    try:
        adapter_started = True
        cues = await adapter.send_event(call_event(call, "start"))
        if cues is None:
            return
        if not already_answered:
            if await channel.command("ANSWER") != 0:
                raise GatewayError("Asterisk did not answer")
        if prefetched_code is not None and len(cues) == 1 and cues[0] in CODE_PROMPTS:
            cues = await _submit_prefetched_code(adapter, call, prefetched_code)
            prefetched_code = None
        while cues is not None:
            if cues == ["008"]:
                await channel.command('STREAM FILE tadazz/aa/008 ""')
                break
            if len(cues) == 1 and cues[0] in CODE_PROMPTS:
                cues = await collect_code(channel, adapter, call, cues[0])
                continue
            digit = await channel.receive_digit(cues, timeout_ms)
            cues = await adapter.send_event(
                call_event(call, "digit" if digit is not None else "poll", digit)
            )
    finally:
        if adapter_started:
            cleanup = asyncio.create_task(clean_up(adapter, call_event(call, "hangup")))
            try:
                await asyncio.shield(cleanup)
            except asyncio.CancelledError:
                await cleanup
                raise


async def clean_up(adapter, event):
    try:
        for _ in range(2):
            try:
                await adapter.send(event, deadline=1.5)
                break
            except (GatewayError, ValueError, OSError, EOFError):
                continue
    finally:
        adapter.close()


class FastGateway:
    def __init__(
        self,
        did,
        fastagi_token,
        adapter_token,
        max_calls,
        endpoint=ADAPTER_ENDPOINT,
        support=None,
        line_language="en",
    ):
        self.did = did
        self.fastagi_token = fastagi_token.encode("ascii")
        self.adapter_token = adapter_token
        self.endpoint = endpoint
        self.max_calls = max_calls
        self.support = support
        self.line_language = "he" if line_language == "he" else "en"
        self.sessions = set()
        self.closing = False
        self.retry_slots = asyncio.BoundedSemaphore(MAX_ADAPTER_TIMEOUT_RETRIES)

    def accept(self, reader, writer):
        if self.closing or len(self.sessions) >= self.max_calls:
            writer.close()
            return
        task = asyncio.create_task(self.handle(reader, writer))
        self.sessions.add(task)
        task.add_done_callback(self.sessions.discard)

    async def handle(self, reader, writer):
        call_task = monitor = None
        try:
            channel = FastChannel(reader, writer)
            metadata = await channel.environment()
            if (
                metadata.get("agi_network") != "yes"
                or metadata.get("agi_network_script") != SCRIPT
            ):
                return
            info = make_call(metadata, self.did)
            if info is None or not await channel.authenticate(metadata, self.fastagi_token):
                return
            adapter = AsyncAdapter(self.adapter_token, self.endpoint, self.retry_slots)
            call_task = asyncio.create_task(
                run_call(
                    channel,
                    adapter,
                    *info,
                    support=self.support,
                    line_language=self.line_language,
                )
            )
            monitor = asyncio.create_task(channel.monitor())
            done, _ = await asyncio.wait(
                (call_task, monitor), return_when=asyncio.FIRST_COMPLETED
            )
            for task in done:
                task.result()
        except (
            ChannelClosed, GatewayError, OSError, EOFError, ValueError, asyncio.QueueFull,
        ):
            # Route and I/O errors close the dedicated dialplan channel. Avoid
            # logging caller data, DTMF, credentials or upstream bodies.
            pass
        finally:
            if call_task is not None:
                for task in (call_task, monitor):
                    if not task.done():
                        task.cancel()
                writer.close()
                await asyncio.gather(call_task, monitor, return_exceptions=True)
            else:
                writer.close()

    async def stop(self):
        self.closing = True
        tasks = list(self.sessions)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


async def serve(gateway):
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for shutdown_signal in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(shutdown_signal, stop.set)
    server = await asyncio.start_server(
        gateway.accept, HOST, PORT, backlog=256, limit=LINE_LIMIT
    )
    async with server:
        await stop.wait()
    await gateway.stop()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--max-connections", type=int, default=2048)
    args = parser.parse_args()
    if args.max_connections < 1:
        parser.error("--max-connections must be positive")
    try:
        did = os.environ.get("TADA_AA_SIP_DID", "")
        fastagi_token = os.environ.get("TADA_AA_FASTAGI_TOKEN", "")
        adapter_token = read_token(os.environ)
        if (
            not re.fullmatch(CLASSIC["DID_PATTERN"], did)
            or not re.fullmatch(CLASSIC["TOKEN_PATTERN"], fastagi_token)
            or hmac.compare_digest(fastagi_token, adapter_token)
        ):
            raise GatewayError("invalid FastAGI configuration")
        support = SupportBridge.from_env(os.environ)
        line_language = os.environ.get("TADAZZ_ACTIVITY_SIP_LANGUAGE", "en")
        asyncio.run(
            serve(
                FastGateway(
                    did,
                    fastagi_token,
                    adapter_token,
                    args.max_connections,
                    support=support,
                    line_language=line_language,
                )
            )
        )
    except (GatewayError, ValueError, OSError):
        print("Tadazz SIP FastAGI could not start.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

