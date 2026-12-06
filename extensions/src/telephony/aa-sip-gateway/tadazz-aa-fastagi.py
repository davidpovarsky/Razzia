#!/usr/bin/python3
"""Async loopback FastAGI for the inbound Tadazz A&A DID."""

import argparse
import asyncio
import hmac
import json
import os
import random
import re
import runpy
import signal
import sys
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
        try:
            raw = await self.reader.readuntil(b"\r\n\r\n")
        except asyncio.LimitOverrunError as error:
            raise GatewayError("adapter response headers too large") from error
        lines = raw[:-4].split(b"\r\n")
        if not re.fullmatch(rb"HTTP/1\.[01] 200(?: [^\r\n]*)?", lines[0]):
            raise GatewayError("adapter refused request")
        headers = {}
        for line in lines[1:]:
            field, separator, value = line.partition(b":")
            name = field.lower()
            if not separator or name in headers:
                raise GatewayError("invalid adapter response headers")
            headers[name] = value.strip()
        content_type = headers.get(b"content-type", b"").partition(b";")[0].strip()
        if content_type.lower() != b"application/json":
            raise GatewayError("invalid adapter response content type")
        return headers

    async def read_body(self, headers):
        transfer = headers.get(b"transfer-encoding", b"").lower()
        length = headers.get(b"content-length", b"")
        if not transfer and re.fullmatch(rb"[0-9]{1,5}", length):
            count = int(length)
            if count > MAX_RESPONSE_BYTES:
                raise GatewayError("adapter response too large")
            return await self.reader.readexactly(count)
        if transfer != b"chunked" or length:
            raise GatewayError("invalid adapter response framing")
        parts = bytearray()
        while True:
            size = await self.reader.readline()
            if not re.fullmatch(rb"[0-9a-fA-F]{1,6}\r\n", size):
                raise GatewayError("invalid adapter chunk length")
            count = int(size, 16)
            if len(parts) + count > MAX_RESPONSE_BYTES:
                raise GatewayError("adapter response too large")
            if count:
                parts.extend(await self.reader.readexactly(count))
            if await self.reader.readexactly(2) != b"\r\n":
                raise GatewayError("invalid adapter chunk ending")
            if not count:
                return parts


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


async def run_call(channel, adapter, call, timeout_ms):
    try:
        cues = await adapter.send_event(call_event(call, "start"))
        if cues is None:
            return
        if await channel.command("ANSWER") != 0:
            raise GatewayError("Asterisk did not answer")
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
    def __init__(self, did, fastagi_token, adapter_token, max_calls, endpoint=ADAPTER_ENDPOINT):
        self.did = did
        self.fastagi_token = fastagi_token.encode("ascii")
        self.adapter_token = adapter_token
        self.endpoint = endpoint
        self.max_calls = max_calls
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
            call_task = asyncio.create_task(run_call(channel, adapter, *info))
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
        asyncio.run(serve(FastGateway(did, fastagi_token, adapter_token, args.max_connections)))
    except (GatewayError, ValueError, OSError):
        print("Tadazz SIP FastAGI could not start.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
