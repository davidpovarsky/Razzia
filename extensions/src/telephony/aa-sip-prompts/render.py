#!/usr/bin/env python3
"""Render reproducible 8 kHz, signed 16-bit mono Asterisk prompt WAVs."""

import argparse
from array import array
from pathlib import Path
import subprocess
import sys
import tempfile
import wave


RATE = 8000
PROMPTS = {
    "he": (
        "ברוכים הבאים לטאדאז. הקישו את שש הספרות של קוד המשחק.",
        None,  # The original pilot join cue is copied byte for byte.
        "תשובה נכונה.",
        "תשובה שגויה.",
        "אפשר להמשיך במשחק.",
        None,
        "הקוד שגוי או שחדר המשחק אינו פעיל. הקישו שוב את שש הספרות של קוד המשחק.",
        "התשובה התקבלה.",
        "הקוד שגוי או שחדר המשחק אינו פעיל.",
    ),
    "en-gb": (
        "Welcome to Tadazz. Enter the six digits of your game code.",
        None,  # The original pilot join cue is copied byte for byte.
        "Correct.",
        "Incorrect.",
        "You can continue with the game.",
        None,
        "That code is incorrect or the game room is inactive. Enter the six digits of your game code again.",
        "Your answer was received.",
        "That code is incorrect or the game room is inactive.",
    ),
}


def downsample(source: Path) -> array:
    with wave.open(str(source), "rb") as original:
        rate = original.getframerate()
        if rate < RATE or original.getsampwidth() != 2 or original.getnchannels() != 1:
            raise ValueError("eSpeak NG returned an unexpected PCM format")
        samples = array("h")
        samples.frombytes(original.readframes(original.getnframes()))
    if sys.byteorder == "big":
        samples.byteswap()

    # Average the source samples in each output interval before decimation.
    output = array("h")
    for index in range(len(samples) * RATE // rate):
        start = index * rate // RATE
        end = (index + 1) * rate // RATE
        output.append(sum(samples[start:end]) // (end - start))
    return output


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="New directory for the rendered WAVs")
    parser.add_argument("--language", default="he", choices=PROMPTS)
    parser.add_argument("--espeak", default="espeak-ng")
    parser.add_argument("--espeak-data-parent", type=Path)
    args = parser.parse_args()

    renderer = [args.espeak, "-v", args.language, "-s", "150", "--stdin"]
    if args.espeak_data_parent:
        renderer.append(f"--path={args.espeak_data_parent}")

    with tempfile.TemporaryDirectory(dir=args.destination.parent) as temp:
        scratch = Path(temp)
        completed = scratch / "prompts"
        completed.mkdir()
        for index, sentence in enumerate(PROMPTS[args.language]):
            if index == 1:
                (completed / "001.wav").write_bytes(Path(__file__).with_name("join.wav").read_bytes())
                continue
            if sentence is None:
                samples = array("h", [0]) * (RATE // 5)
            else:
                speech = scratch / "speech.wav"
                subprocess.run([*renderer, "-w", str(speech)], input=sentence.encode("utf-8"), check=True)
                samples = downsample(speech)
                if not samples or max(abs(sample) for sample in samples) < 100:
                    raise ValueError(f"Prompt {index:03} contains no speech signal")
            if sys.byteorder == "big":
                samples.byteswap()
            with wave.open(str(completed / f"{index:03}.wav"), "wb") as target:
                target.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
                target.writeframes(samples.tobytes())

        if args.destination.exists():
            raise FileExistsError(args.destination)
        completed.rename(args.destination)


if __name__ == "__main__":
    main()
