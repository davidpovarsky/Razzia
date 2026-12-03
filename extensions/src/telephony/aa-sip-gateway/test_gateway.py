import json
import os
import select
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from uuid import UUID

DIRECTORY = Path(__file__).resolve().parent
DID = "+442079460001"  # Ofcom drama-purpose number, used only as test data.
CALLER = "+442079460002"
TOKEN = "1234567890abcdef" * 2
CONTEXT = "tadazz-aa-inbound"
CONTINUE = {"action": "continue", "cues": []}
HANGUP = {"action": "hangup"}


class AdapterHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def handle(self):
        try:
            super().handle()
        except ConnectionResetError:
            # Closing a rejected response can reset the mock connection.
            pass

    def log_message(self, _format, *_arguments):
        pass

    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.events.append((self.path, self.headers.get("Authorization"), payload))
        self.server.request_received.set()
        response = self.server.responses.popleft() if self.server.responses else HANGUP
        if response == "disconnect":
            self.close_connection = True
            self.connection.shutdown(socket.SHUT_RDWR)
            return
        if response == "stall":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", "100")
            self.end_headers()
            self.wfile.write(b"{")
            self.wfile.flush()
            self.server.finish_stall.wait(10)
            self.close_connection = True
            return
        status, response = response if isinstance(response, tuple) else (200, response)
        data = json.dumps(response).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class GatewayTest(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), AdapterHandler)
        self.server.events = []
        self.server.responses = deque()
        self.server.finish_stall = threading.Event()
        self.server.request_received = threading.Event()
        self.server_thread = threading.Thread(
            target=self.server.serve_forever, kwargs={"poll_interval": 0.05}
        )
        self.server_thread.start()
        self.addCleanup(self.close_server)

    def close_server(self):
        self.server.finish_stall.set()
        self.server.shutdown()
        self.server.server_close()
        self.server_thread.join()

    def start_gateway(self, extension=DID, presentation=0, did=DID, extra_env=None):
        # Override only the in-process test endpoint to avoid colliding with a
        # real adapter. The actual AGI script has a fixed loopback destination.
        python = (
            "import runpy, sys; script=runpy.run_path(sys.argv[1]);"
            "main=script['main']; main.__globals__['ADAPTER_PORT']=int(sys.argv[2]);"
            "sys.exit(main())"
        )
        env = os.environ.copy()
        env.pop("TADA_AA_SIP_TOKEN_FILE", None)
        env.update(TADA_AA_SIP_DID=did, TADA_AA_SIP_TOKEN=TOKEN)
        env.update(extra_env or {})
        self.gateway = subprocess.Popen(
            [sys.executable, "-B", "-c", python, str(DIRECTORY / "tadazz-aa-sip.agi"),
             str(self.server.server_port)],
            env=env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        self.addCleanup(self.close_gateway)
        self.write(
            f"agi_channel: PJSIP/{CONTEXT}-00000001\n"
            f"agi_context: {CONTEXT}\nagi_extension: {extension}\n"
            f"agi_callerid: {CALLER}\nagi_callingpres: {presentation}\n\n"
        )

    def close_gateway(self):
        if self.gateway.poll() is None:
            self.gateway.kill()
            self.gateway.wait(timeout=2)
        for stream in (self.gateway.stdin, self.gateway.stdout, self.gateway.stderr):
            stream.close()

    def write(self, message):
        self.gateway.stdin.write(message.encode())
        self.gateway.stdin.flush()

    def command(self, expected):
        available, _, _ = select.select([self.gateway.stdout], [], [], 2)
        self.assertTrue(available, f"AGI did not emit {expected}")
        observed = self.gateway.stdout.readline().decode().strip()
        if expected == "WAIT":
            self.assertRegex(observed, r"^WAIT FOR DIGIT (9[0-9]{2}|10[0-9]{2}|1100)$")
        else:
            self.assertEqual(observed, expected)

    def events(self):
        payloads = []
        for path, authorization, payload in self.server.events:
            self.assertEqual(path, "/v1/aa-sip/call")
            self.assertEqual(authorization, f"Bearer {TOKEN}")
            self.assertEqual(payload["did"], DID)
            self.assertEqual(UUID(payload["eventId"]).version, 4)
            self.assertEqual(UUID(payload["callId"]).version, 4)
            payloads.append(payload)
        return payloads

    def assert_exit(self, code=0):
        self.assertEqual(self.gateway.wait(timeout=7), code)
        self.assertEqual(self.gateway.stdout.read(), b"")
        self.assertNotIn(TOKEN, self.gateway.stderr.read().decode())

    def test_first_digit_during_welcome_and_prompt_result(self):
        self.server.responses.extend([
            {"action": "continue", "cues": ["000", "005"]},
            {"action": "continue", "cues": ["006", "007"]},
            {"action": "continue", "cues": ["002"]},
            HANGUP,
            HANGUP,
        ])
        self.start_gateway()
        self.command("ANSWER")
        self.write("200 result=0\n")
        self.command('STREAM FILE tadazz/aa/000 "0123456789*#"')
        self.write("200 result=52 endpos=320\n")  # 4 interrupts the welcome.
        self.command('STREAM FILE tadazz/aa/006 "0123456789*#"')
        self.write("200 result=0 endpos=1600\n")
        self.command('STREAM FILE tadazz/aa/007 "0123456789*#"')
        self.write("200 result=0 endpos=1600\n")
        self.command("WAIT")
        self.write("200 result=49\n")
        self.command('STREAM FILE tadazz/aa/002 "0123456789*#"')
        self.write("200 result=0 endpos=1600\n")
        self.command("WAIT")
        self.write("200 result=0\n")
        self.assert_exit()
        events = self.events()
        self.assertEqual([item["event"] for item in events],
                         ["start", "digit", "digit", "poll", "hangup"])
        self.assertEqual([item["digit"] for item in events if "digit" in item], ["4", "1"])
        self.assertEqual(len({item["eventId"] for item in events}), len(events))
        self.assertEqual(len({item["callId"] for item in events}), 1)
        self.assertTrue(all(item["caller"] == CALLER for item in events))

    def test_digit_during_acknowledgement_preserves_following_verdict(self):
        self.server.responses.extend([
            {"action": "continue", "cues": ["007", "002"]},
            HANGUP,
            HANGUP,
        ])
        self.start_gateway()
        self.command("ANSWER")
        self.write("200 result=0\n")
        self.command('STREAM FILE tadazz/aa/007 "0123456789*#"')
        self.write("200 result=53 endpos=320\n")
        self.command('STREAM FILE tadazz/aa/002 ""')
        self.write("200 result=0 endpos=1600\n")
        self.assert_exit()
        events = self.events()
        self.assertEqual([item["event"] for item in events], ["start", "digit", "hangup"])
        self.assertEqual(events[1]["digit"], "5")

    def test_wrong_did_never_answers_or_reaches_adapter(self):
        self.start_gateway(extension="+442079460003")
        self.assert_exit()
        self.assertEqual(self.events(), [])

    def test_malformed_did_or_missing_secret_never_reaches_adapter(self):
        for configuration in ({"did": "unconfigured"}, {"extra_env": {"TADA_AA_SIP_TOKEN": ""}}):
            with self.subTest(configuration=configuration):
                self.start_gateway(**configuration)
                self.assert_exit(1 if "extra_env" in configuration else 0)
                self.assertEqual(self.events(), [])
                self.close_gateway()

    def test_adapter_refusal_does_not_answer_and_discards_private_cli(self):
        self.server.responses.extend([HANGUP, HANGUP])
        self.start_gateway(presentation=35)
        self.assert_exit()
        events = self.events()
        self.assertEqual([item["event"] for item in events], ["start", "hangup"])
        self.assertTrue(all(item["caller"] is None for item in events))

    def test_token_can_be_loaded_from_local_file(self):
        with tempfile.TemporaryDirectory() as directory:
            token_path = Path(directory) / "token"
            token_path.write_text(TOKEN + "\n", encoding="ascii")
            self.start_gateway(extra_env={
                "TADA_AA_SIP_TOKEN_FILE": str(token_path), "TADA_AA_SIP_TOKEN": ""
            })
            self.assert_exit()
        self.assertEqual([item["event"] for item in self.events()], ["start", "hangup"])

    def test_local_hangup_signal_closes_call_without_more_input(self):
        self.server.responses.extend([CONTINUE, HANGUP])
        self.start_gateway()
        self.command("ANSWER")
        self.write("200 result=0\n")
        self.command("WAIT")
        self.gateway.send_signal(signal.SIGHUP)
        self.assert_exit()
        self.assertEqual([item["event"] for item in self.events()], ["start", "hangup"])

    def test_hangup_during_uncertain_start_cleans_up_without_answer(self):
        self.server.responses.extend(["stall", HANGUP])
        self.start_gateway()
        self.assertTrue(self.server.request_received.wait(2))
        self.gateway.send_signal(signal.SIGHUP)
        self.assert_exit()
        self.assertEqual([item["event"] for item in self.events()], ["start", "hangup"])

    def test_http_reconnect_and_hangup_retries_keep_event_ids(self):
        self.server.responses.extend(["disconnect", CONTINUE, (503, HANGUP), HANGUP])
        self.start_gateway()
        self.command("ANSWER")
        self.write("200 result=0\n")
        self.command("WAIT")
        self.write("200 result=-1\n")
        self.assert_exit()
        first, second, third, fourth = self.events()
        self.assertEqual(first, second)
        self.assertEqual(first["event"], "start")
        self.assertEqual(third, fourth)
        self.assertEqual(third["event"], "hangup")
        self.assertNotEqual(first["eventId"], third["eventId"])

    def test_invalid_cues_and_http_failure_end_before_answer(self):
        for response in ({"action": "continue", "cues": ["../../../../x"]}, (403, CONTINUE)):
            with self.subTest(response=response):
                self.server.events.clear()
                self.server.responses.extend([response, HANGUP])
                self.start_gateway()
                self.assert_exit(1)
                self.assertEqual([item["event"] for item in self.events()], ["start", "hangup"])
                self.close_gateway()

    def test_partial_adapter_response_has_absolute_deadline(self):
        self.server.responses.extend(["stall", HANGUP])
        self.start_gateway()
        self.assert_exit(1)
        self.assertEqual([item["event"] for item in self.events()], ["start", "hangup"])


class ConfigTest(unittest.TestCase):
    def render(self, output, *extra_args, did=DID):
        return subprocess.run(
            [sys.executable, "-B", str(DIRECTORY / "render_config.py"), "--did", did,
             "--bind-ip", "10.0.0.2", "--output-dir", str(output), *extra_args],
            text=True,
            capture_output=True,
            timeout=3,
        )

    def test_natted_config_has_exact_route_and_carrier_allowlist(self):
        with tempfile.TemporaryDirectory() as scratch:
            output = Path(scratch) / "config"
            result = self.render(output, "--external-ip", "192.0.2.5", "--local-net", "10.0.0.0/24")
            self.assertEqual(result.returncode, 0, result.stderr)
            pjsip = (output / "pjsip.conf").read_text()
            self.assertIn("bind=10.0.0.2:5060\n", pjsip)
            self.assertIn("local_net=10.0.0.0/24\n", pjsip)
            self.assertIn("external_media_address=192.0.2.5\n", pjsip)
            self.assertIn("external_signaling_address=192.0.2.5\n", pjsip)
            self.assertIn("match=81.187.30.110/31,81.187.30.112/29,90.155.3.0/24,90.155.103.0/24\n", pjsip)
            self.assertIn("dtmf_mode=rfc4733\n", pjsip)
            self.assertIn("allow=alaw\n", pjsip)
            self.assertNotIn("type=registration", pjsip)
            dialplan = (output / "extensions.conf").read_text()
            self.assertEqual(dialplan.count("exten =>"), 1)
            self.assertIn(f"exten => {DID},1,", dialplan)
            self.assertNotIn("Dial(", dialplan)
            self.assertIn("rtpstart=18000\nrtpend=22001\nstrictrtp=yes\n", (output / "rtp.conf").read_text())

    def test_fastagi_mode_preserves_route_and_channel_timeout(self):
        with tempfile.TemporaryDirectory() as scratch:
            output = Path(scratch) / "fastagi"
            result = self.render(output, "--fastagi")
            self.assertEqual(result.returncode, 0, result.stderr)
            dialplan = (output / "extensions.conf").read_text()
            self.assertIn(f"exten => {DID},1,", dialplan)
            self.assertIn("TIMEOUT(absolute)=5400", dialplan)
            self.assertIn(
                "AGI(agi://127.0.0.1:3188/tadazz-aa-sip)",
                dialplan,
            )
            self.assertNotIn("TADA_AA_FASTAGI_TOKEN", dialplan)

    def test_rejects_ipv6_listener_and_nat_addresses(self):
        with tempfile.TemporaryDirectory() as scratch:
            for index, arguments in enumerate([
                ("--bind-ip", "::1"),
                ("--external-ip", "2001:db8::5", "--local-net", "10.0.0.0/24"),
                ("--external-ip", "192.0.2.5", "--local-net", "2001:db8::/64"),
            ]):
                with self.subTest(arguments=arguments):
                    output = Path(scratch) / str(index)
                    self.assertNotEqual(self.render(output, *arguments).returncode, 0)
                    self.assertFalse(output.exists())

    def test_direct_render_and_invalid_input(self):
        with tempfile.TemporaryDirectory() as scratch:
            direct_output = Path(scratch) / "direct"
            result = self.render(direct_output)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertNotIn("external_signaling_address", (direct_output / "pjsip.conf").read_text())
            invalid_output = Path(scratch) / "invalid"
            self.assertNotEqual(self.render(invalid_output, did=f"{DID}\n[sneak]").returncode, 0)
            self.assertNotEqual(self.render(invalid_output, "--external-ip", "192.0.2.5").returncode, 0)
            self.assertNotEqual(self.render(
                invalid_output, "--external-ip", "10.0.0.3", "--local-net", "10.0.0.0/24"
            ).returncode, 0)
            self.assertFalse(invalid_output.exists())


if __name__ == "__main__":
    unittest.main()
