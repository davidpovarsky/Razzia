import asyncio
import hashlib
import hmac
import json
import runpy
import struct
import sys
import tempfile
import unittest
from collections import deque
from pathlib import Path
from unittest import mock
from unittest.mock import patch

DIRECTORY = Path(__file__).resolve().parent
if str(DIRECTORY) not in sys.path:
    sys.path.insert(0, str(DIRECTORY))

from test_gateway import CALLER, CONTINUE, DID, HANGUP, TOKEN

FASTAGI_TOKEN = "test-fastagi-token-" * 2
SUPPORT_KEY = "test-support-gateway-hmac-secret-0123456789"
FASTAGI = runpy.run_path(str(DIRECTORY / "tadazz-aa-fastagi.py"))


def make_sample_wav():
    pcm = b"\x00\x00" * 800
    header = (
        b"RIFF"
        + struct.pack("<I", 36 + len(pcm))
        + b"WAVEfmt "
        + struct.pack("<IHHIIHH", 16, 1, 1, 8000, 16000, 2, 16)
        + b"data"
        + struct.pack("<I", len(pcm))
    )
    return header + pcm


class FastAgiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.events = []
        self.adapter_connections = 0
        self.responses = deque()
        self.hangup_received = asyncio.Event()
        self.request_received = asyncio.Event()
        self.resume_adapter = asyncio.Event()
        self.backend_tasks = set()
        self.backend = await asyncio.start_server(self.backend_connection, "127.0.0.1", 0)
        self.endpoint = self.backend.sockets[0].getsockname()
        self.gateway = FASTAGI["FastGateway"](DID, FASTAGI_TOKEN, TOKEN, 32, self.endpoint)
        self.fastagi = await asyncio.start_server(self.gateway.accept, "127.0.0.1", 0)
        self.address = self.fastagi.sockets[0].getsockname()
        self.open_clients = []

    async def asyncTearDown(self):
        self.fastagi.close()
        await self.fastagi.wait_closed()
        await self.gateway.stop()
        for writer in self.open_clients:
            writer.close()
            await writer.wait_closed()
        self.resume_adapter.set()
        self.backend.close()
        await self.backend.wait_closed()
        await asyncio.gather(*self.backend_tasks)

    async def backend_connection(self, reader, writer):
        task = asyncio.current_task()
        self.backend_tasks.add(task)
        self.adapter_connections += 1
        try:
            while True:
                raw = await reader.readuntil(b"\r\n\r\n")
                request, *headers = raw[:-4].decode().split("\r\n")
                self.assertEqual(request, "POST /v1/aa-sip/call HTTP/1.1")
                headers = dict(field.split(": ", 1) for field in headers)
                self.assertEqual(headers["Authorization"], f"Bearer {TOKEN}")
                event = json.loads(await reader.readexactly(int(headers["Content-Length"])))
                self.events.append(event)
                self.request_received.set()
                if event["event"] == "hangup":
                    self.hangup_received.set()
                directive = self.responses.popleft() if self.responses else HANGUP
                if directive == "close":
                    return
                if directive == "stall":
                    await self.resume_adapter.wait()
                    return
                if directive == "bad_chunk":
                    writer.write(
                        b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
                        b"Transfer-Encoding: chunked\r\n\r\n"
                        b"999999\r\n"
                    )
                    await writer.drain()
                    continue
                raw = json.dumps(directive).encode()
                # Exercise the Node adapter's actual response framing, splitting
                # the body across two chunks to also check message assembly.
                chunks = (raw[:5], raw[5:])
                writer.write(
                    b"HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\n"
                    b"Transfer-Encoding: chunked\r\nConnection: keep-alive\r\n\r\n"
                    + b"".join(f"{len(part):x}\r\n".encode() + part + b"\r\n" for part in chunks)
                    + b"0\r\n\r\n"
                )
                await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionError):
            pass
        finally:
            writer.close()
            self.backend_tasks.discard(task)

    async def client(self, token=FASTAGI_TOKEN, did=DID, presentation=0,
                     legacy=False, reply=None, send_auth=True):
        reader, writer = await asyncio.open_connection(*self.address)
        self.open_clients.append(writer)
        legacy_argument = f"agi_arg_1: {token}\n" if legacy else ""
        writer.write(
            (
                "agi_network: yes\n"
                "agi_network_script: tadazz-aa-sip\n"
                f"agi_request: agi://127.0.0.1:{self.address[1]}/tadazz-aa-sip\n"
                "agi_channel: PJSIP/tadazz-aa-inbound-00000001\n"
                "agi_context: tadazz-aa-inbound\n"
                f"agi_extension: {did}\n"
                f"agi_callerid: {CALLER}\n"
                f"agi_callingpres: {presentation}\n"
                + legacy_argument + "\n"
            ).encode()
        )
        await writer.drain()
        if not legacy and did == DID:
            await self.command(reader, "GET FULL VARIABLE ${ENV(TADA_AA_FASTAGI_TOKEN)}")
            if send_auth:
                writer.write(reply if reply is not None else f"200 result=1 ({token})\n".encode())
                await writer.drain()
        return reader, writer

    async def command(self, reader, expected):
        observed = (await asyncio.wait_for(reader.readline(), 3)).decode().rstrip("\r\n")
        if expected == "WAIT FOR DIGIT":
            self.assertRegex(observed, r"^WAIT FOR DIGIT (9[0-9]{2}|10[0-9]{2}|1100)$")
        else:
            self.assertEqual(observed, expected)

    async def hangup(self):
        await asyncio.wait_for(self.hangup_received.wait(), 3)

    def short_adapter_deadlines(self, jitter=0.01):
        self.enterContext(patch.dict(FASTAGI["AsyncAdapter"].send_event.__globals__, {
            "ADAPTER_EVENT_TIMEOUT": 0.15,
            "ADAPTER_TIMEOUT_RETRY_SECONDS": 0.15,
            "ADAPTER_TIMEOUT_RETRY_JITTER": (jitter, jitter),
        }))

    async def test_start_timeout_retries_same_event_before_answer(self):
        self.short_adapter_deadlines()
        self.responses.extend(["stall", CONTINUE, HANGUP])
        reader, writer = await self.client()
        await self.command(reader, "ANSWER")
        self.assertEqual(self.events[0], self.events[1])
        self.assertEqual(self.events[1]["event"], "start")
        writer.write(b"HANGUP\n")
        await self.hangup()
        self.assertEqual([event["event"] for event in self.events], ["start", "start", "hangup"])

    async def test_second_start_timeout_ends_call_without_another_attempt(self):
        self.short_adapter_deadlines()
        self.responses.extend(["stall", "stall", HANGUP])
        reader, _ = await self.client()
        await self.command(reader, "")
        await self.hangup()
        self.assertEqual(self.events[0], self.events[1])
        self.assertEqual([event["event"] for event in self.events], ["start", "start", "hangup"])

    async def test_poll_timeout_retries_same_event_but_digit_timeout_hangs_up(self):
        self.short_adapter_deadlines()
        self.responses.extend([CONTINUE, "stall", CONTINUE, "stall", HANGUP])
        reader, writer = await self.client()
        await self.command(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.command(reader, "WAIT FOR DIGIT")
        writer.write(b"200 result=0\n")
        await self.command(reader, "WAIT FOR DIGIT")
        self.assertEqual(self.events[1], self.events[2])
        writer.write(b"200 result=51\n")
        await self.command(reader, "")
        await self.hangup()
        self.assertEqual(
            [event["event"] for event in self.events],
            ["start", "poll", "poll", "digit", "hangup"],
        )

    async def test_retry_cap_fails_without_queue_and_hangup_cancels_jitter(self):
        self.short_adapter_deadlines(jitter=10)
        self.gateway.retry_slots = asyncio.BoundedSemaphore(1)
        self.responses.extend(["stall", "stall", HANGUP, HANGUP])
        first_reader, first_writer = await self.client()
        async with asyncio.timeout(3):
            while not self.gateway.retry_slots.locked():
                await asyncio.sleep(0.01)
        second_reader, _ = await self.client()
        await self.command(second_reader, "")
        self.assertTrue(self.gateway.retry_slots.locked())
        first_writer.write(b"HANGUP\n")
        await self.command(first_reader, "")
        async with asyncio.timeout(3):
            while len(self.events) < 4:
                await asyncio.sleep(0.01)
        self.assertFalse(self.gateway.retry_slots.locked())
        self.assertNotEqual(self.events[0]["callId"], self.events[1]["callId"])
        self.assertEqual([event["event"] for event in self.events], ["start", "start", "hangup", "hangup"])

    async def test_asterisk_session_fastagi_prompt_digits_verdict_and_keepalive(self):
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            *([CONTINUE] * 5),
            {"action": "continue", "cues": ["001"]},
            {"action": "continue", "cues": ["007", "002"]},
            HANGUP,
            HANGUP,
        ])
        reader, writer = await self.client()
        await self.command(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.command(reader, "GET DATA tadazz/aa/000 4000 6")
        self.assertEqual([item["event"] for item in self.events], ["start"])
        writer.write(b"200 result=001234\n")
        await self.command(reader, 'STREAM FILE tadazz/aa/001 "0123456789*#"')
        writer.write(b"200 result=0 endpos=320\n")
        await self.command(reader, "WAIT FOR DIGIT")
        writer.write(b"200 result=50\n")
        await self.command(reader, 'STREAM FILE tadazz/aa/007 "0123456789*#"')
        writer.write(b"200 result=51 endpos=320\n")
        await self.command(reader, 'STREAM FILE tadazz/aa/002 ""')
        writer.write(b"200 result=0 endpos=800\n")
        await self.command(reader, "")
        await self.hangup()
        self.assertEqual(self.adapter_connections, 1)
        self.assertEqual([item["event"] for item in self.events],
                         ["start", *(["digit"] * 8), "hangup"])
        self.assertEqual("".join(item["digit"] for item in self.events if "digit" in item),
                         "00123423")
        self.assertTrue(all(item["caller"] == CALLER for item in self.events))

    async def test_timed_out_code_chunks_stay_local_and_keep_leading_zeros(self):
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            CONTINUE,
            CONTINUE,
            *([CONTINUE] * 5),
            HANGUP,
        ])
        reader, writer = await self.client()
        await self.command(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.command(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result=00 (timeout)\n")
        await self.command(reader, 'GET DATA "" 4000 4')
        writer.write(b"200 result= (timeout)\n")
        await self.command(reader, 'GET DATA "" 4000 4')
        self.assertEqual([item["event"] for item in self.events], ["start", "poll", "poll"])
        writer.write(b"200 result=1234\n")
        await self.hangup()
        self.assertEqual("".join(item["digit"] for item in self.events if "digit" in item),
                         "001234")
        self.assertEqual(len({item["eventId"] for item in self.events}), len(self.events))

    async def test_termination_and_nondigits_reset_the_whole_unsubmitted_code(self):
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            {"action": "continue", "cues": ["006"]},
            {"action": "continue", "cues": ["000"]},
            {"action": "continue", "cues": ["006"]},
            *([CONTINUE] * 5),
            HANGUP,
        ])
        reader, writer = await self.client()
        await self.command(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.command(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result=12\n")  # Asterisk consumed a terminating #.
        await self.command(reader, "GET DATA tadazz/aa/006 4000 6")
        writer.write(b"200 result=34*567\n")
        await self.command(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result=12A345\n")
        await self.command(reader, "GET DATA tadazz/aa/006 4000 6")
        writer.write(b"200 result=098765\n")
        await self.hangup()
        self.assertEqual("".join(item["digit"] for item in self.events if "digit" in item),
                         "#*#098765")

    async def test_partial_code_hangup_discards_digits_and_cleans_up(self):
        self.responses.extend([{"action": "continue", "cues": ["000"]}, CONTINUE, HANGUP])
        reader, writer = await self.client()
        await self.command(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.command(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result=00 (timeout)\n")
        await self.command(reader, 'GET DATA "" 4000 4')
        writer.write(b"200 result=-1\nHANGUP\n")
        await self.hangup()
        self.assertEqual([item["event"] for item in self.events], ["start", "poll", "hangup"])

    async def test_terminal_error_plays_to_completion_without_collecting_a_key(self):
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            {"action": "continue", "cues": ["008"]},
            HANGUP,
        ])
        reader, writer = await self.client()
        await self.command(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await writer.drain()
        await self.command(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result= (timeout)\n")
        await writer.drain()
        await self.command(reader, 'STREAM FILE tadazz/aa/008 ""')
        writer.write(b"200 result=0\n")
        await writer.drain()
        await self.hangup()

    async def test_poll_expiry_ends_code_collection(self):
        self.responses.extend([{"action": "continue", "cues": ["000"]}, HANGUP, HANGUP])
        reader, writer = await self.client()
        await self.command(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.command(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result=00 (timeout)\n")
        await self.command(reader, "")
        await self.hangup()
        self.assertEqual([item["event"] for item in self.events], ["start", "poll", "hangup"])

    async def test_new_handshake_does_not_reach_adapter_before_authentication(self):
        reader, writer = await self.client(send_auth=False)
        self.assertEqual(self.adapter_connections, 0)
        writer.write(f"200 result=1 ({FASTAGI_TOKEN})\n".encode())
        await writer.drain()
        await self.command(reader, "")
        await self.hangup()
        self.assertEqual([item["event"] for item in self.events], ["start", "hangup"])

    async def test_legacy_dialplan_remains_compatible_during_rollout(self):
        reader, _ = await self.client(legacy=True)
        await self.command(reader, "")
        await self.hangup()
        self.assertEqual([item["event"] for item in self.events], ["start", "hangup"])

    async def test_bad_legacy_argument_does_not_fall_back_to_environment_query(self):
        for token in ["wrong", ""]:
            with self.subTest(token=bool(token)):
                reader, _ = await self.client(token=token, legacy=True)
                await self.command(reader, "")
        self.assertEqual(self.adapter_connections, 0)

    async def test_rejects_missing_malformed_and_oversized_environment_credentials(self):
        responses = [
            b"200 result=0\n",
            b"200 result=1 ()\n",
            b"200 result=1 (" + FASTAGI_TOKEN.encode() + b"\n",
            b"200 result=1 (" + b"a" * 513 + b")\n",
            b"200 result=1 (" + b"a" * 4097 + b")\n",
            b"HANGUP\n",
        ]
        for reply in responses:
            with self.subTest(reply_size=len(reply)):
                reader, _ = await self.client(reply=reply)
                await self.command(reader, "")
        self.assertEqual(self.adapter_connections, 0)

    async def test_authentication_peer_eof_does_not_reach_adapter(self):
        reader, writer = await self.client(send_auth=False)
        writer.close()
        await writer.wait_closed()
        await self.command(reader, "")
        self.assertEqual(self.adapter_connections, 0)

    async def test_environment_authentication_has_a_bounded_deadline(self):
        namespace = FASTAGI["FastChannel"].authenticate.__globals__
        with mock.patch.dict(namespace, {"HANDSHAKE_TIMEOUT": 0.05}):
            reader, _ = await self.client(send_auth=False)
            self.assertEqual(await asyncio.wait_for(reader.readline(), 1), b"")
        self.assertEqual(self.adapter_connections, 0)

    async def test_rejects_bad_credential_and_wrong_did_before_adapter_request(self):
        for arguments in ({"token": "wrong"}, {"did": "+442079460003"}):
            reader, _ = await self.client(**arguments)
            await self.command(reader, "")
        self.assertEqual(self.adapter_connections, 0)

    async def test_hangup_while_waiting_for_start_receipt_cancels_and_cleans_up(self):
        self.responses.extend(["stall", HANGUP])
        reader, writer = await self.client()
        await asyncio.wait_for(self.request_received.wait(), 3)
        writer.write(b"HANGUP\n")
        await self.command(reader, "")
        await self.hangup()
        self.assertEqual([item["event"] for item in self.events], ["start", "hangup"])
        self.assertEqual(self.events[0]["callId"], self.events[1]["callId"])

    async def test_retries_http_with_same_event_and_treats_peer_eof_as_hangup(self):
        self.responses.extend(["close", CONTINUE, HANGUP])
        reader, writer = await self.client(presentation=35)
        await self.command(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.command(reader, "WAIT FOR DIGIT")
        writer.close()
        await self.hangup()
        self.assertEqual(self.events[0], self.events[1])
        self.assertIsNone(self.events[0]["caller"])
        self.assertEqual(self.events[2]["event"], "hangup")
        self.assertNotEqual(self.events[0]["eventId"], self.events[2]["eventId"])

    async def test_finishes_inflight_hangup_cleanup_after_peer_disconnect(self):
        self.responses.extend([HANGUP, "stall", HANGUP])
        reader, writer = await self.client()
        await self.hangup()
        writer.close()
        async with asyncio.timeout(3):
            while len(self.events) < 3:
                await asyncio.sleep(0.01)
        await self.command(reader, "")
        self.assertEqual(self.events[1], self.events[2])

    async def test_rejects_oversize_chunk_before_answering(self):
        self.responses.extend(["bad_chunk", HANGUP])
        reader, _ = await self.client()
        await self.command(reader, "")
        await self.hangup()
        self.assertEqual([item["event"] for item in self.events], ["start", "hangup"])


class SharedLineSupportFastAgiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.events = []
        self.support_requests = []
        self.support_handler = None
        self.responses = deque()
        self.hangup_received = asyncio.Event()
        self.support_end_received = asyncio.Event()
        self.backend_tasks = set()
        self.support_tasks = set()

        self.backend = await asyncio.start_server(self.backend_connection, "127.0.0.1", 0)
        self.endpoint = self.backend.sockets[0].getsockname()

        self.support_server = await asyncio.start_server(self.support_connection, "127.0.0.1", 0)
        self.support_port = self.support_server.sockets[0].getsockname()[1]

        self.support = FASTAGI["SupportBridge"](
            f"http://127.0.0.1:{self.support_port}",
            SUPPORT_KEY,
            tmp_dir=self.tmp_dir.name,
            eligibility_timeout=0.4,
        )
        self.gateway = FASTAGI["FastGateway"](
            DID, FASTAGI_TOKEN, TOKEN, 32, self.endpoint, support=self.support
        )
        self.fastagi = await asyncio.start_server(self.gateway.accept, "127.0.0.1", 0)
        self.address = self.fastagi.sockets[0].getsockname()
        self.open_clients = []

    async def asyncTearDown(self):
        self.fastagi.close()
        await self.fastagi.wait_closed()
        await self.gateway.stop()
        for writer in self.open_clients:
            writer.close()
            await writer.wait_closed()
        self.backend.close()
        await self.backend.wait_closed()
        self.support_server.close()
        await self.support_server.wait_closed()
        await asyncio.gather(*self.backend_tasks, *self.support_tasks, return_exceptions=True)
        self.tmp_dir.cleanup()

    async def backend_connection(self, reader, writer):
        task = asyncio.current_task()
        self.backend_tasks.add(task)
        try:
            while True:
                raw = await reader.readuntil(b"\r\n\r\n")
                request, *header_lines = raw[:-4].decode().split("\r\n")
                self.assertEqual(request, "POST /v1/aa-sip/call HTTP/1.1")
                headers = dict(field.split(": ", 1) for field in header_lines)
                event = json.loads(await reader.readexactly(int(headers["Content-Length"])))
                self.events.append(event)
                if event["event"] == "hangup":
                    self.hangup_received.set()
                directive = self.responses.popleft() if self.responses else HANGUP
                body = json.dumps(directive).encode()
                writer.write(
                    b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
                    + f"Content-Length: {len(body)}\r\nConnection: keep-alive\r\n\r\n".encode()
                    + body
                )
                await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionError):
            pass
        finally:
            writer.close()
            self.backend_tasks.discard(task)

    async def support_connection(self, reader, writer):
        task = asyncio.current_task()
        self.support_tasks.add(task)
        try:
            raw_hdr = await reader.readuntil(b"\r\n\r\n")
            request, *header_lines = raw_hdr[:-4].decode().split("\r\n")
            method, path, _ = request.split(" ", 2)
            self.assertEqual(method, "POST")
            headers = {k.lower(): v for k, v in (line.split(": ", 1) for line in header_lines)}
            raw_body = await reader.readexactly(int(headers["content-length"]))

            # Verify exact protocol.mjs HMAC-SHA256 gateway signature
            ts = headers["x-tas-time"]
            nonce = headers["x-tas-nonce"]
            sig = headers["x-tas-signature"]
            expected_sig = hmac.new(
                SUPPORT_KEY.encode("utf-8"),
                f"tadazz-support-v1\ngateway\nPOST\n{path}\n{ts}\n{nonce}\n".encode("utf-8") + raw_body,
                hashlib.sha256,
            ).hexdigest()
            self.assertTrue(hmac.compare_digest(sig, expected_sig))

            body = json.loads(raw_body.decode("utf-8"))
            self.support_requests.append((path, body))
            if path == "/internal/voice/end":
                self.support_end_received.set()

            if self.support_handler is not None:
                resp = await self.support_handler(path, body)
            else:
                resp = self.default_support_response(path, body)

            if resp == "stall":
                await asyncio.sleep(2.0)
                return

            payload = json.dumps(resp).encode("utf-8")
            writer.write(
                b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
                + f"Content-Length: {len(payload)}\r\nConnection: close\r\n\r\n".encode()
                + payload
            )
            await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionError, asyncio.CancelledError):
            pass
        finally:
            writer.close()
            self.support_tasks.discard(task)

    def default_support_response(self, path, body):
        if path == "/internal/voice/eligible":
            return {"eligible": True}
        if path == "/internal/voice/begin-caller":
            return {"ok": True, "deadline": int(asyncio.get_event_loop().time() * 1000) + 600_000}
        if path == "/internal/voice/turn":
            return {"topic": "phone", "handoff": True}
        if path == "/internal/voice/end":
            return {"ok": True}
        return {"ok": False}

    async def client(self, presentation=0, caller=CALLER):
        reader, writer = await asyncio.open_connection(*self.address)
        self.open_clients.append(writer)
        writer.write(
            (
                "agi_network: yes\n"
                "agi_network_script: tadazz-aa-sip\n"
                f"agi_request: agi://127.0.0.1:{self.address[1]}/tadazz-aa-sip\n"
                "agi_channel: PJSIP/tadazz-aa-inbound-00000001\n"
                "agi_context: tadazz-aa-inbound\n"
                f"agi_extension: {DID}\n"
                f"agi_callerid: {caller}\n"
                f"agi_callingpres: {presentation}\n\n"
            ).encode()
        )
        await writer.drain()
        await self.expect_cmd(reader, "GET FULL VARIABLE ${ENV(TADA_AA_FASTAGI_TOKEN)}")
        writer.write(f"200 result=1 ({FASTAGI_TOKEN})\n".encode())
        await writer.drain()
        return reader, writer

    async def next_cmd(self, reader):
        return (await asyncio.wait_for(reader.readline(), 3)).decode().rstrip("\r\n")

    async def expect_cmd(self, reader, expected):
        observed = await self.next_cmd(reader)
        self.assertEqual(observed, expected)

    def test_support_bridge_rejects_non_loopback_urls_and_short_keys(self):
        SupportBridge = FASTAGI["SupportBridge"]
        GatewayError = FASTAGI["GatewayError"]
        for bad_url in (
            "https://127.0.0.1:4000",
            "http://example.com:4000",
            "http://127.0.0.1:4000/prefix",
            "http://user:pass@127.0.0.1:4000",
            "http://127.0.0.1:4000?a=1",
        ):
            with self.assertRaises(GatewayError):
                SupportBridge(bad_url, SUPPORT_KEY)
        with self.assertRaises(GatewayError):
            SupportBridge("http://127.0.0.1:4000", "too-short")

    async def test_1_idle_15s_timeout_transfers_licensed_caller_to_ai_support(self):
        reader, writer = await self.client()
        await self.expect_cmd(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/lang_select "12"')
        writer.write(b"200 result=50\n")  # '2' -> Hebrew
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/he/shared_menu "0123456789*#"')
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, "WAIT FOR DIGIT 15000")
        writer.write(b"200 result=0\n")  # 15s idle timeout -> AI support!
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/he/support_greeting "*"')
        writer.write(b"200 result=0\n")

        rec_cmd = await self.next_cmd(reader)
        self.assertRegex(rec_cmd, r'^RECORD FILE .+ wav "#\*" 15000 0 BEEP s=2$')
        stem = rec_cmd.split(" ")[2]
        Path(f"{stem}.wav").write_bytes(make_sample_wav())
        writer.write(b"200 result=35 (dtmf) endpos=16000\n")

        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/he/phone "*"')
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, "")
        await asyncio.wait_for(self.support_end_received.wait(), 3)

        paths = [p for p, _ in self.support_requests]
        self.assertEqual(
            paths,
            [
                "/internal/voice/eligible",
                "/internal/voice/begin-caller",
                "/internal/voice/turn",
                "/internal/voice/end",
            ],
        )
        self.assertEqual(self.support_requests[1][1]["caller"], CALLER)
        self.assertEqual(self.support_requests[1][1]["lang"], "he")
        self.assertEqual(self.events, [])  # Never touched game adapter!

    async def test_2_one_pound_immediately_transfers_licensed_caller_to_ai_support(self):
        reader, writer = await self.client()
        await self.expect_cmd(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/lang_select "12"')
        writer.write(b"200 result=49\n")  # '1' -> English
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/shared_menu "0123456789*#"')
        writer.write(b"200 result=49\n")  # '1' barge-in
        await self.expect_cmd(reader, "WAIT FOR DIGIT 5000")
        writer.write(b"200 result=35\n")  # '#' -> immediate 1# shortcut!
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/support_greeting "*"')
        writer.write(b"200 result=0\n")
        rec_cmd = await self.next_cmd(reader)
        self.assertRegex(rec_cmd, r'^RECORD FILE .+ wav "#\*" 15000 0 BEEP s=2$')
        writer.write(b"200 result=0 (hangup)\n")
        await self.expect_cmd(reader, "")
        await asyncio.wait_for(self.support_end_received.wait(), 3)

        self.assertEqual(
            [p for p, _ in self.support_requests],
            ["/internal/voice/eligible", "/internal/voice/begin-caller", "/internal/voice/end"],
        )
        self.assertEqual(self.events, [])

    async def test_3_room_code_123456_starting_with_1_joins_game_without_colliding_with_1_pound(self):
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            *([CONTINUE] * 5),
            {"action": "continue", "cues": ["001"]},
            HANGUP,
            HANGUP,
        ])
        reader, writer = await self.client()
        await self.expect_cmd(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/lang_select "12"')
        writer.write(b"200 result=49\n")
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/shared_menu "0123456789*#"')
        writer.write(b"200 result=49\n")  # '1'
        for d in "23456":
            await self.expect_cmd(reader, "WAIT FOR DIGIT 5000")
            writer.write(f"200 result={ord(d)}\n".encode())
        # Seamlessly enters game join without re-answering or asking code again
        await self.expect_cmd(reader, 'STREAM FILE tadazz/aa/001 "0123456789*#"')
        writer.write(b"200 result=0\n")
        cmd = await self.next_cmd(reader)
        self.assertRegex(cmd, r"^WAIT FOR DIGIT ")
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, "")
        await asyncio.wait_for(self.hangup_received.wait(), 3)

        self.assertEqual([p for p, _ in self.support_requests], ["/internal/voice/eligible"])
        self.assertEqual(
            "".join(e["digit"] for e in self.events if "digit" in e),
            "123456",
        )

    async def test_4_slow_room_code_typing_completes_game_join_and_never_transfers_to_support(self):
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            *([CONTINUE] * 5),
            {"action": "continue", "cues": ["001"]},
            HANGUP,
            HANGUP,
        ])
        reader, writer = await self.client()
        await self.expect_cmd(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/lang_select "12"')
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, "WAIT FOR DIGIT 5000")
        writer.write(b"200 result=0\n")  # timeout -> defaults to English
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/shared_menu "0123456789*#"')
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, "WAIT FOR DIGIT 15000")
        writer.write(b"200 result=49\n")  # '1' -> cancels 15s idle timer!

        for d in "23456":
            await self.expect_cmd(reader, "WAIT FOR DIGIT 5000")
            await asyncio.sleep(0.03)  # deliberate pause between digits
            writer.write(f"200 result={ord(d)}\n".encode())

        await self.expect_cmd(reader, 'STREAM FILE tadazz/aa/001 "0123456789*#"')
        writer.write(b"HANGUP\n")
        await asyncio.wait_for(self.hangup_received.wait(), 3)

        self.assertEqual([p for p, _ in self.support_requests], ["/internal/voice/eligible"])
        self.assertEqual("".join(e["digit"] for e in self.events if "digit" in e), "123456")

    async def test_5_partial_digits_then_timeout_retries_room_code_and_does_not_transfer_to_support(self):
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            *([CONTINUE] * 5),
            {"action": "continue", "cues": ["001"]},
            HANGUP,
            HANGUP,
        ])
        reader, writer = await self.client()
        await self.expect_cmd(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/lang_select "12"')
        writer.write(b"200 result=49\n")
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/shared_menu "0123456789*#"')
        writer.write(b"200 result=52\n")  # '4'
        await self.expect_cmd(reader, "WAIT FOR DIGIT 5000")
        writer.write(b"200 result=53\n")  # '5'
        await self.expect_cmd(reader, "WAIT FOR DIGIT 5000")
        writer.write(b"200 result=0\n")  # mid-code timeout!
        # Must replay normal room code retry 006 and NEVER transfer to support
        await self.expect_cmd(reader, 'STREAM FILE tadazz/aa/006 "0123456789*#"')
        writer.write(b"200 result=54\n")  # '6'
        for d in "54321":
            await self.expect_cmd(reader, "WAIT FOR DIGIT 5000")
            writer.write(f"200 result={ord(d)}\n".encode())
        await self.expect_cmd(reader, 'STREAM FILE tadazz/aa/001 "0123456789*#"')
        writer.write(b"HANGUP\n")
        await asyncio.wait_for(self.hangup_received.wait(), 3)

        self.assertEqual([p for p, _ in self.support_requests], ["/internal/voice/eligible"])
        self.assertEqual("".join(e["digit"] for e in self.events if "digit" in e), "654321")

    async def test_6_withheld_caller_gets_normal_game_join_with_no_support_prompt(self):
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            *([CONTINUE] * 5),
            HANGUP,
            HANGUP,
        ])
        reader, writer = await self.client(presentation=32)  # withheld/prohibited
        await self.expect_cmd(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result=123456\n")
        await self.expect_cmd(reader, "")
        await asyncio.wait_for(self.hangup_received.wait(), 3)

        self.assertEqual(self.support_requests, [])  # Never even queried eligibility!
        self.assertIsNone(self.events[0]["caller"])

    async def test_7_unrecognized_caller_gets_normal_game_join_with_no_support_prompt(self):
        async def unrecognized(path, body):
            return {"eligible": False}

        self.support_handler = unrecognized
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            *([CONTINUE] * 5),
            HANGUP,
            HANGUP,
        ])
        reader, writer = await self.client()
        await self.expect_cmd(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result=654321\n")
        await self.expect_cmd(reader, "")
        await asyncio.wait_for(self.hangup_received.wait(), 3)

        self.assertEqual([p for p, _ in self.support_requests], ["/internal/voice/eligible"])
        self.assertEqual("".join(e["digit"] for e in self.events if "digit" in e), "654321")

    async def test_8_expired_licence_caller_gets_normal_game_join_with_no_support_prompt(self):
        async def expired(path, body):
            return {"eligible": False, "reason": "no_active_paid_licence"}

        self.support_handler = expired
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            *([CONTINUE] * 5),
            HANGUP,
            HANGUP,
        ])
        reader, writer = await self.client()
        await self.expect_cmd(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result=111222\n")
        await self.expect_cmd(reader, "")
        await asyncio.wait_for(self.hangup_received.wait(), 3)

        self.assertEqual([p for p, _ in self.support_requests], ["/internal/voice/eligible"])
        self.assertEqual("".join(e["digit"] for e in self.events if "digit" in e), "111222")

    async def test_9_support_timeout_or_down_fails_open_to_normal_game_join(self):
        async def slow_support(path, body):
            return "stall"

        self.support_handler = slow_support
        self.support.eligibility_timeout = 0.15
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            *([CONTINUE] * 5),
            HANGUP,
            HANGUP,
        ])
        t0 = asyncio.get_running_loop().time()
        reader, writer = await self.client()
        await self.expect_cmd(reader, "ANSWER")
        elapsed = asyncio.get_running_loop().time() - t0
        self.assertLess(elapsed, 0.8)  # Strictly bounded fail-open
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result=999888\n")
        await self.expect_cmd(reader, "")
        await asyncio.wait_for(self.hangup_received.wait(), 3)
        self.assertEqual("".join(e["digit"] for e in self.events if "digit" in e), "999888")

    async def test_10_return_from_ai_support_via_star_cleanly_enters_game_join_flow(self):
        self.responses.extend([
            {"action": "continue", "cues": ["000"]},
            *([CONTINUE] * 5),
            {"action": "continue", "cues": ["001"]},
            HANGUP,
            HANGUP,
        ])
        reader, writer = await self.client()
        await self.expect_cmd(reader, "ANSWER")
        writer.write(b"200 result=0\n")
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/en/lang_select "12"')
        writer.write(b"200 result=50\n")  # '2' -> Hebrew
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/he/shared_menu "0123456789*#"')
        writer.write(b"200 result=49\n")  # '1'
        await self.expect_cmd(reader, "WAIT FOR DIGIT 5000")
        writer.write(b"200 result=35\n")  # '#' -> AI support
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/he/support_greeting "*"')
        writer.write(b"200 result=42\n")  # '*' pressed -> return to game!

        await asyncio.wait_for(self.support_end_received.wait(), 3)
        await self.expect_cmd(reader, 'STREAM FILE tadazz/support/he/return_to_game ""')
        writer.write(b"200 result=0\n")

        # Cleanly enters game join room-code flow without re-sending ANSWER
        await self.expect_cmd(reader, "GET DATA tadazz/aa/000 4000 6")
        writer.write(b"200 result=777888\n")
        await self.expect_cmd(reader, 'STREAM FILE tadazz/aa/001 "0123456789*#"')
        writer.write(b"HANGUP\n")
        await asyncio.wait_for(self.hangup_received.wait(), 3)

        self.assertEqual(
            [p for p, _ in self.support_requests],
            ["/internal/voice/eligible", "/internal/voice/begin-caller", "/internal/voice/end"],
        )
        self.assertEqual("".join(e["digit"] for e in self.events if "digit" in e), "777888")


if __name__ == "__main__":
    unittest.main()

