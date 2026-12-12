#!/usr/bin/env python3
"""Loopback FastAGI server for Tadazz dedicated support DID.

Matches tadazz-prod's strict TADA_AA_SIP_OUT firewall (127.0.0.1 loopback only)
and ProtectSystem=strict (ephemeral WAV turns in tmpfs /dev/shm only).
Tracks elapsed call seconds internally without relying on unloaded func_cdr.so,
and plays a localized (en/he) fallback announcement on HTTP outage.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import signal
import socketserver
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from importlib.util import module_from_spec, spec_from_file_location

_audio_spec = spec_from_file_location("tadazz_support_audio", Path(__file__).with_name("support-audio.py"))
_audio = module_from_spec(_audio_spec)
_audio_spec.loader.exec_module(_audio)

DEFAULT_CONFIG = Path("/etc/tadazz-ai-support/voice.json")
DEFAULT_PROMPTS = Path("/opt/tadazz-ai-support/prompts")
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 4574
TOPICS = {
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
}
ALLOWED_PROMPT_TOPICS = TOPICS | {"welcome", "code"}
SAFE_ACTOR_CHARS = set(
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-"
)
CALLER_PATTERN = re.compile(r"^(?:\+[1-9][0-9]{6,14}|[0-9]{7,15})$")


def valid_actor(actor: str) -> bool:
    return bool(actor) and len(actor) <= 128 and all(
        c in SAFE_ACTOR_CHARS for c in actor
    )


def allowed_caller(env: dict) -> str | None:
    if env.get("agi_callingpres") not in ("0", "1", "2", "3"):
        return None
    caller = env.get("agi_callerid", "").strip()
    if CALLER_PATTERN.fullmatch(caller):
        return caller
    return None


def verify_manifest(prompts_dir: Path) -> bool:
    manifest_path = prompts_dir / "review-manifest.json"
    if not manifest_path.is_file():
        return False
    manifest = json.loads(manifest_path.read_text("utf-8"))
    if manifest.get("approved") is not True:
        return False
    files = manifest.get("files", [])
    if len(files) != 2 * len(ALLOWED_PROMPT_TOPICS):
        return False
    seen = set()
    for item in files:
        lang = item.get("lang")
        topic = item.get("topic")
        if lang not in ("he", "en") or topic not in ALLOWED_PROMPT_TOPICS:
            return False
        if (lang, topic) in seen:
            return False
        seen.add((lang, topic))
        fpath = prompts_dir / lang / f"{topic}.wav"
        if not fpath.is_file():
            return False
        if hashlib.sha256(fpath.read_bytes()).hexdigest() != item.get("sha256"):
            return False
    return len(seen) == 2 * len(ALLOWED_PROMPT_TOPICS)


def post_signed(conf: dict, path: str, body: dict, timeout: float = 15.0) -> dict:
    base_url = conf["base_url"].rstrip("/")
    if not (
        base_url.startswith("https://")
        or base_url.startswith("http://127.0.0.1:")
    ):
        raise ValueError("Unsafe gateway URL")
    raw = json.dumps(body, separators=(",", ":")).encode("utf-8")
    ts = str(int(time.time() * 1000))
    nonce = secrets.token_hex(16)
    # Canonical wire frame matching protocol.mjs
    signed = (
        "\n".join(["tadazz-support-v1", "gateway", "POST", path, ts, nonce])
        + "\n"
    ).encode("utf-8") + raw
    sig = hmac.new(
        conf["gateway_key"].encode("utf-8"), signed, hashlib.sha256
    ).hexdigest()
    req = urllib.request.Request(
        base_url + path,
        data=raw,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-Tas-Time": ts,
            "X-Tas-Nonce": nonce,
            "X-Tas-Signature": sig,
        },
    )

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    with urllib.request.build_opener(NoRedirect()).open(
        req, timeout=timeout
    ) as resp:
        limit = _audio.MAX_RESPONSE_BYTES if path == "/internal/voice/turn" else 65536
        payload = resp.read(limit + 1)
        if len(payload) > limit:
            raise ValueError("Support response exceeds bound")
        return json.loads(payload.decode("utf-8"))


class CallTracker:
    """Thread-safe internal call duration tracker (no func_cdr.so required)."""

    def __init__(self, clock=time.monotonic):
        self._lock = threading.Lock()
        self._clock = clock
        self._calls = {}

    def start(self, actor: str) -> float:
        now = self._clock()
        with self._lock:
            self._prune(now)
            self._calls[actor] = {"started": now, "reported": False}
        return now

    def elapsed_and_mark_reported(self, actor: str) -> tuple[int, bool]:
        now = self._clock()
        with self._lock:
            self._prune(now)
            entry = self._calls.get(actor)
            if not entry:
                return (0, False)
            if entry["reported"]:
                return (0, False)
            entry["reported"] = True
            elapsed = min(720, max(0, int(round(now - entry["started"]))))
            return (elapsed, True)

    def forget(self, actor: str):
        with self._lock:
            self._calls.pop(actor, None)

    def _prune(self, now: float):
        stale = [k for k, v in self._calls.items() if now - v["started"] > 1800]
        for k in stale:
            self._calls.pop(k, None)


def _agi_result_int(resp: str) -> int:
    raw = resp.partition("result=")[2].split(" ", 1)[0].strip()
    try:
        return int(raw)
    except ValueError:
        return 0


class FastAGIConnection:
    def __init__(self, rfile, wfile, prompts_dir: Path):
        self.rfile = rfile
        self.wfile = wfile
        self.prompts_dir = prompts_dir
        self.env = {}
        for _ in range(128):
            raw = self.rfile.readline(4096)
            if not raw:
                break
            line = raw.decode("utf-8", errors="replace").strip()
            if not line:
                break
            key, _, value = line.partition(":")
            self.env[key.strip()] = value.strip()

    def cmd(self, command: str) -> str:
        self.wfile.write((command + "\n").encode("utf-8"))
        self.wfile.flush()
        raw = self.rfile.readline(4096)
        if not raw:
            raise EOFError("hangup")
        line = raw.decode("utf-8", errors="replace").strip()
        if line.startswith("511"):
            raise EOFError("hangup")
        return line

    def prompt(self, lang: str, topic: str, escape_digits: str = "") -> str:
        safe_lang = "he" if lang == "he" else "en"
        safe_topic = topic if topic in ALLOWED_PROMPT_TOPICS else "human"
        path = self.prompts_dir / safe_lang / safe_topic
        return self.cmd(f'STREAM FILE {path} "{escape_digits}"')

    def digits(self, lang: str, topic: str, count: int) -> str:
        safe_lang = "he" if lang == "he" else "en"
        path = self.prompts_dir / safe_lang / topic
        resp = self.cmd(f"GET DATA {path} 12000 {count}")
        return resp.partition("result=")[2].split(" ", 1)[0].strip()


class SupportFastAGIServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(
        self,
        server_address,
        conf: dict,
        prompts_dir: Path,
        tmp_dir: str = "/dev/shm",
        skip_manifest_check: bool = False,
    ):
        self.conf = conf
        self.prompts_dir = prompts_dir
        self.tmp_dir = tmp_dir if os.path.isdir(tmp_dir) else tempfile.gettempdir()
        self.skip_manifest_check = skip_manifest_check
        self.tracker = CallTracker()
        self._sem = threading.Semaphore(16)
        super().__init__(server_address, SupportFastAGIHandler)


class SupportFastAGIHandler(socketserver.StreamRequestHandler):
    def handle(self):
        srv: SupportFastAGIServer = self.server  # type: ignore[assignment]
        if not srv._sem.acquire(blocking=False):
            return
        try:
            self._handle_call(srv)
        finally:
            srv._sem.release()

    def _report_end(self, srv: SupportFastAGIServer, actor: str, fallback_seconds=None):
        elapsed, should_report = srv.tracker.elapsed_and_mark_reported(actor)
        if not should_report:
            if fallback_seconds is None:
                return
            elapsed = min(720, max(0, int(fallback_seconds)))
        try:
            post_signed(
                srv.conf,
                "/internal/voice/end",
                {"actor": actor, "seconds": elapsed},
                timeout=8.0,
            )
        except Exception:
            pass

    def _handle_call(self, srv: SupportFastAGIServer):
        agi = FastAGIConnection(self.rfile, self.wfile, srv.prompts_dir)
        actor = agi.env.get("agi_uniqueid", "")
        if not valid_actor(actor):
            return

        script_path = agi.env.get("agi_network_script", "").strip("/")
        arg1 = agi.env.get("agi_arg_1", "").strip()
        if script_path == "end" or arg1 == "end":
            self._report_end(srv, actor)
            srv.tracker.forget(actor)
            return

        if not srv.skip_manifest_check and not verify_manifest(srv.prompts_dir):
            return

        caller_mode = script_path in ("caller", "shared") or arg1 in ("caller", "begin-caller")
        lang = "en"
        began_session = False
        returned_to_game = False
        start_mono = srv.tracker.start(actor)

        try:
            agi.cmd("ANSWER")
            agi.cmd("SET AUTOHANGUP 90")
            if caller_mode:
                caller = allowed_caller(agi.env)
                if not caller:
                    agi.prompt(lang, "denied")
                    return
                arg_lang = agi.env.get("agi_arg_2", "").strip()
                if arg_lang in ("he", "en"):
                    lang = arg_lang
                else:
                    lang = "he" if agi.digits("en", "lang_select", 1) == "2" else "en"
                try:
                    resp = post_signed(
                        srv.conf,
                        "/internal/voice/begin-caller",
                        {"actor": actor, "caller": caller, "lang": lang},
                    )
                except (urllib.error.URLError, TimeoutError, OSError, ValueError):
                    agi.prompt(lang, "human")
                    return
            else:
                lang = "he" if agi.digits("en", "welcome", 1) == "2" else "en"
                code = agi.digits(lang, "code", 10)
                try:
                    resp = post_signed(
                        srv.conf,
                        "/internal/voice/begin",
                        {"actor": actor, "code": code},
                    )
                except (urllib.error.URLError, TimeoutError, OSError, ValueError):
                    # Localized fallback announcement on HTTP outage (no dead air).
                    agi.prompt(lang, "human")
                    return

            if not resp.get("ok"):
                agi.prompt(lang, "denied")
                return

            began_session = True
            remaining = min(
                720,
                max(1, int((resp["deadline"] - time.time() * 1000) / 1000)),
            )
            agi.cmd(f"SET AUTOHANGUP {remaining}")
            if caller_mode:
                greet_res = agi.prompt(lang, "support_greeting", escape_digits="*")
                if _agi_result_int(greet_res) == ord("*"):
                    returned_to_game = True
            else:
                agi.prompt(lang, "linked")

            if not returned_to_game:
                with tempfile.TemporaryDirectory(
                    prefix="tas-", dir=srv.tmp_dir
                ) as tmpdir:
                    for i in range(30):
                        if time.monotonic() - start_mono > 710:
                            break
                        turn_stem = Path(tmpdir) / "turn"
                        rec_escape = "#*" if caller_mode else "#"
                        rec_resp = agi.cmd(
                            f'RECORD FILE {turn_stem} wav "{rec_escape}" 15000 0 BEEP s=2'
                            if caller_mode
                            else f'RECORD FILE {turn_stem} wav "#" 12000 0 BEEP s=3'
                        )
                        if caller_mode and _agi_result_int(rec_resp) == ord("*"):
                            returned_to_game = True
                            break
                        wav_path = turn_stem.with_suffix(".wav")
                        if not wav_path.is_file() or wav_path.stat().st_size > 200000:
                            break
                        data = wav_path.read_bytes()
                        wav_path.unlink()
                        try:
                            answer = post_signed(
                                srv.conf,
                                "/internal/voice/turn",
                                {
                                    "actor": actor,
                                    "eventId": str(i),
                                    "audio": base64.b64encode(data).decode("ascii"),
                                    "lang": lang,
                                },
                            )
                        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
                            agi.prompt(lang, "human")
                            break

                        if answer.get("returnToGame"):
                            returned_to_game = True
                            break

                        try:
                            play_res, stop = _audio.play_response(
                                agi, lang, answer, tmpdir,
                                escape_digits="*" if caller_mode else "",
                            )
                        except ValueError:
                            agi.prompt(lang, "human")
                            break
                        if caller_mode and _agi_result_int(play_res) == ord("*"):
                            returned_to_game = True
                            break
                        if stop:
                            break

            if returned_to_game:
                self._report_end(srv, actor)
                agi.prompt(lang, "return_to_game")
                agi.cmd("SET VARIABLE TAS_RETURN_TO_GAME 1")
        except (EOFError, OSError, ValueError):
            pass
        finally:
            if began_session:
                self._report_end(srv, actor)


def main():
    config_path = Path(os.environ.get("TAS_VOICE_CONFIG", str(DEFAULT_CONFIG)))
    prompts_dir = Path(os.environ.get("TAS_PROMPTS_DIR", str(DEFAULT_PROMPTS)))
    conf = json.loads(config_path.read_text("utf-8"))
    port = int(conf.get("fastagi_port", os.environ.get("TAS_FASTAGI_PORT", DEFAULT_PORT)))
    if not (1024 <= port <= 65535):
        raise ValueError("Invalid FastAGI port")

    server = SupportFastAGIServer(
        (DEFAULT_HOST, port),
        conf=conf,
        prompts_dir=prompts_dir,
    )

    def shutdown(_signum, _frame):
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
