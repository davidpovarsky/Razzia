"""Bounded dynamic answer playback for the existing dedicated support gateways.

Only a signed service response can reach this helper. No response-provided path
or URL is opened. PCM is held in the current call's private temporary directory
and removed even when Asterisk hangs up during playback.
"""
import base64
import os
import struct
import tempfile
from pathlib import Path

MAX_WAV_BYTES = 640044  # 40 seconds of mono 8kHz signed 16-bit PCM + header
MAX_RESPONSE_BYTES = 900000
CONTROL_TOPICS = {"scope", "human", "denied", "limit", "linked",
                  "extra_verify", "return_to_game"}


def decode_reply_audio(answer: dict) -> bytes:
    if not isinstance(answer, dict):
        raise ValueError("Invalid support response")
    audio = answer.get("audio")
    if answer.get("generated") is not True or not isinstance(audio, dict):
        raise ValueError("Missing generated reply audio")
    if set(audio) != {"mimeType", "data"} or audio.get("mimeType") != "audio/wav":
        raise ValueError("Invalid reply audio envelope")
    value = audio.get("data")
    if not isinstance(value, str) or len(value) > 853392:
        raise ValueError("Reply audio exceeds bound")
    try:
        wav = base64.b64decode(value, validate=True)
    except (ValueError, TypeError) as exc:
        raise ValueError("Invalid reply audio encoding") from exc
    if len(wav) < 46 or len(wav) > MAX_WAV_BYTES:
        raise ValueError("Invalid reply audio size")
    if (wav[:4] != b"RIFF" or wav[8:16] != b"WAVEfmt " or wav[36:40] != b"data" or
        struct.unpack_from("<I", wav, 4)[0] + 8 != len(wav) or
        struct.unpack_from("<IHHIIHH", wav, 16) != (16, 1, 1, 8000, 16000, 2, 16) or
        struct.unpack_from("<I", wav, 40)[0] != len(wav) - 44 or (len(wav) - 44) % 2):
        raise ValueError("Invalid reply PCM format")
    return wav


def play_response(agi, lang: str, answer: dict, tmpdir, escape_digits: str = ""):
    if not isinstance(answer, dict):
        raise ValueError("Invalid support response")
    if escape_digits not in ("", "*"):
        raise ValueError("Invalid playback escape key")
    if answer.get("generated") is True and not answer.get("handoff"):
        wav = decode_reply_audio(answer)
        fd, name = tempfile.mkstemp(prefix="answer-", suffix=".wav", dir=tmpdir)
        try:
            with os.fdopen(fd, "wb") as stream:
                os.fchmod(stream.fileno(), 0o600)
                stream.write(wav)
            response = agi.cmd('STREAM FILE ' + str(Path(name).with_suffix("")) +
                               ' "' + escape_digits + '"')
            return response, False
        finally:
            Path(name).unlink(missing_ok=True)
    topic = answer.get("topic")
    # A legacy knowledge topic may never select a prepared answer WAV.
    if topic not in CONTROL_TOPICS:
        topic = "human"
    stop = bool(answer.get("handoff")) or topic in {"human", "denied", "limit"}
    return agi.prompt(lang, topic, escape_digits=escape_digits), stop
