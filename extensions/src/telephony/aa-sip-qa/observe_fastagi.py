"""Collect anonymous aggregate diagnostics around the unmodified FastAGI."""

import asyncio
from collections import Counter
from functools import wraps
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
import sys
import time


BOUNDS_MS = (10, 50, 100, 250, 500, 1000, 1500, 3000, 5000, 30000)
EVENTS = {"start", "poll", "digit", "hangup"}
PROTOCOL_ERRORS = {
    "adapter refused request": "http_status",
    "invalid adapter response content type": "http_content_type",
    "invalid adapter response framing": "http_framing",
    "adapter response headers too large": "http_header_limit",
    "adapter response too large": "http_body_limit",
    "invalid AGI code response": "agi_code",
    "inconsistent AGI code timeout": "agi_code_timeout",
    "Asterisk did not answer": "agi_answer",
}


class Probe:
    def __init__(self, module, output):
        self.module = module
        self.output = output
        self.counts = Counter()
        self.histograms = {}
        self.worst_loop_lag_ms = 0

    def error_kind(self, error):
        if isinstance(error, asyncio.CancelledError):
            return "cancelled"
        if isinstance(error, TimeoutError):
            return "timeout"
        if isinstance(error, self.module.ChannelClosed):
            return "channel_closed"
        if isinstance(error, self.module.GatewayError):
            return PROTOCOL_ERRORS.get(str(error), "protocol_error")
        if isinstance(error, asyncio.IncompleteReadError):
            return "incomplete_read"
        if isinstance(error, OSError):
            return f"os_error_{error.errno}"
        return "other_error"

    def observe(self, owner, name, classify, succeeded, include=None):
        original = getattr(owner, name)

        @wraps(original)
        async def observed(*args, **kwargs):
            if include is not None and not include(*args, **kwargs):
                return await original(*args, **kwargs)
            kind = classify(*args, **kwargs)
            started = time.monotonic()
            try:
                result = await original(*args, **kwargs)
            except BaseException as error:
                self.counts[f"{kind}.{self.error_kind(error)}"] += 1
                raise
            else:
                self.counts[f"{kind}.{succeeded(result)}"] += 1
                return result
            finally:
                elapsed = (time.monotonic() - started) * 1000
                bucket = str(next((limit for limit in BOUNDS_MS if elapsed <= limit), "over"))
                self.histograms.setdefault(kind, Counter())[bucket] += 1

        setattr(owner, name, observed)

    def sample(self, gateway):
        row = {
            "unixSeconds": time.time(),
            "activeFastAgiSessions": len(gateway.sessions),
            "peakEventLoopLagMs": round(self.worst_loop_lag_ms, 2),
            "counters": self.counts,
            "latencyBucketsMs": self.histograms,
        }
        with self.output.open("a", encoding="ascii") as file:
            file.write(json.dumps(row, separators=(",", ":")) + "\n")

    async def measure_loop(self, gateway):
        last_sample = time.monotonic()
        while True:
            scheduled_for = time.monotonic() + 0.05
            await asyncio.sleep(0.05)
            now = time.monotonic()
            self.worst_loop_lag_ms = max(self.worst_loop_lag_ms, (now - scheduled_for) * 1000)
            if now - last_sample >= 5:
                self.sample(gateway)
                last_sample = now

    def attach(self):
        module = self.module
        self.observe(module.AsyncAdapter, "send", adapter_stage, adapter_directive)
        if hasattr(module.AsyncAdapter, "_send_attempts"):
            self.observe(
                module.AsyncAdapter, "_send_attempts",
                lambda _adapter, payload, _deadline, **_kwargs: adapter_stage(None, payload) + ".retry",
                adapter_directive,
                include=lambda _adapter, _payload, _deadline, attempts: attempts == 1,
            )
        self.observe(module.FastChannel, "exchange", channel_stage, lambda _: "response")
        self.observe(module.FastChannel, "environment", lambda *_: "agi.environment", lambda _: "received")
        self.observe(module.FastChannel, "monitor", lambda *_: "agi.monitor", lambda _: "eof_or_hangup")
        self.observe(module, "run_call", lambda *_: "fastagi.call", lambda _: "normal_return")
        original_serve = module.serve

        async def observed_serve(gateway):
            sampler = asyncio.create_task(self.measure_loop(gateway))
            try:
                await original_serve(gateway)
            finally:
                sampler.cancel()
                await asyncio.gather(sampler, return_exceptions=True)
                self.sample(gateway)

        module.serve = observed_serve


def adapter_stage(_adapter, payload, **_kwargs):
    event = payload.get("event")
    return "adapter." + (event if event in EVENTS else "other")


def adapter_directive(result):
    return "hangup" if result is None else "continue"


def channel_stage(_channel, command):
    for label, prefix in (
        ("answer", "ANSWER"), ("code", "GET DATA"),
        ("stream", "STREAM FILE"), ("wait_digit", "WAIT FOR DIGIT"),
    ):
        if command.startswith(prefix):
            return "agi." + label
    return "agi.other"


def main():
    sys.dont_write_bytecode = True
    source = Path(sys.argv[1]).resolve(strict=True)
    spec = spec_from_file_location("qa_fastagi_target", source)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    probe = Probe(module, Path("fastagi-probe.jsonl"))
    probe.attach()
    if phase := os.environ.get("TADAZZ_QA_STALL_PHASE"):
        from transport_stall import StallExchange
        stalled = StallExchange(phase, int(os.environ["TADAZZ_QA_STALL_CONTROL_FD"]))
        stalled.attach(module.AsyncAdapter)
    sys.argv = [str(source)]
    return module.main()


if __name__ == "__main__":
    raise SystemExit(main())
