"""Single-process fault fixture for a synthetic FastAGI transport exchange."""

import asyncio
from functools import wraps
import json
from pathlib import Path
import signal
import socket
from threading import Event, Thread
import time


PAUSE_SECONDS = 5.7
ATTEMPT_REPORT = "transport-attempts.json"


class OwnedAdapterStall:
    def __init__(self, adapter):
        self.adapter = adapter
        self.controller, self.observer = socket.socketpair()
        self.controller.settimeout(0.2)
        self.finished = Event()
        self.cancelled = Event()
        self.thread = Thread(target=self.wait_for_request, daemon=True)
        self.receipt = {"triggered": False}
        self.thread.start()

    def wait_for_request(self):
        while not self.cancelled.is_set():
            try:
                message = self.controller.recv(1)
            except TimeoutError:
                continue
            except OSError:
                return
            if message == b"!":
                self.pause()
            return

    def pause(self):
        started = None
        try:
            self.adapter.send_signal(signal.SIGSTOP)
            proc = Path("/proc") / str(self.adapter.pid) / "stat"
            until = time.monotonic() + 0.3
            while time.monotonic() < until:
                state = proc.read_text(encoding="ascii").rsplit(")", 1)[1].split()[0]
                if state == "T":
                    break
                time.sleep(0.01)
            else:
                raise RuntimeError("Adapter process did not stop")
            started = time.monotonic()
            self.receipt["triggered"] = True
            self.controller.sendall(b"+")
            self.cancelled.wait(PAUSE_SECONDS)
        except (OSError, RuntimeError):
            self.receipt["controlFailed"] = True
        finally:
            self.adapter.send_signal(signal.SIGCONT)
            if started is not None:
                self.receipt["adapterPausedMs"] = round((time.monotonic() - started) * 1000, 2)
            self.finished.set()

    def close(self):
        self.cancelled.set()
        self.observer.close()
        self.controller.close()
        self.thread.join(1)


class StallExchange:
    def __init__(self, phase, control_fd):
        self.phase = phase
        self.control = socket.socket(fileno=control_fd)
        self.control.setblocking(False)
        self.answered = False
        self.event_id = None
        self.started = None
        self.recovered = False
        self.attempts = []

    async def request_pause(self):
        loop = asyncio.get_running_loop()
        async with asyncio.timeout(1):
            await loop.sock_sendall(self.control, b"!")
            if await loop.sock_recv(self.control, 1) != b"+":
                raise RuntimeError("Synthetic adapter pause was not confirmed")

    def write_report(self):
        body = {
            "phase": self.phase,
            "attempts": self.attempts,
            "recovered": self.recovered,
        }
        staging = Path(ATTEMPT_REPORT + ".tmp")
        staging.write_text(json.dumps(body, indent=2) + "\n", encoding="ascii")
        staging.replace(ATTEMPT_REPORT)

    def attach(self, adapter_type):
        original = adapter_type.exchange

        @wraps(original)
        async def exchange(adapter, payload):
            event = payload["event"]
            observed = (
                event == self.phase and not self.recovered
                and (self.phase == "start" or self.answered)
            )
            attempt = None
            if observed:
                now = time.monotonic()
                if self.event_id is None:
                    self.event_id = payload["eventId"]
                    self.started = now
                    await self.request_pause()
                attempt = {
                    "sameEventId": payload["eventId"] == self.event_id,
                    "startedMs": round((now - self.started) * 1000, 2),
                }
                self.attempts.append(attempt)
            try:
                result = await original(adapter, payload)
            except (asyncio.CancelledError, Exception) as error:
                if attempt is not None:
                    attempt["outcome"] = (
                        "cancelled" if isinstance(error, asyncio.CancelledError) else "transport_error"
                    )
                raise
            else:
                if result and "007" in result:
                    self.answered = True
                if attempt is not None:
                    self.recovered = result is not None
                    attempt["outcome"] = "continued" if self.recovered else "hangup"
                return result
            finally:
                if attempt is not None:
                    attempt["endedMs"] = round((time.monotonic() - self.started) * 1000, 2)
                    self.write_report()

        adapter_type.exchange = exchange
