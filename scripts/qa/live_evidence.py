"""Bounded size observations for an actively written, owned evidence tree.

The caller supplies a strict no-follow scanner rooted at the given directory.
Only a disappearing descendant during that scan may cause a fresh read. Final
immutable inventories must continue to use the strict scanner directly.
"""
from __future__ import annotations

import errno
import os
from pathlib import Path
import stat
import time
from typing import Callable

MAX_SCAN_ATTEMPTS = 3
MAX_OBSERVATION_SECONDS = 2.0


class LiveEvidenceUnstable(RuntimeError):
    """A complete bounded observation could not be obtained."""


def _root_identity(root: Path) -> tuple[int, int, int, int, int]:
    value = root.lstat()
    if (
        not root.is_absolute()
        or not stat.S_ISDIR(value.st_mode)
        or root.resolve(strict=True) != root
        or value.st_uid != os.getuid()
    ):
        raise LiveEvidenceUnstable("Live evidence root is not a canonical owned directory")
    return (
        value.st_dev,
        value.st_ino,
        value.st_uid,
        value.st_gid,
        stat.S_IMODE(value.st_mode),
    )


def observe_live_tree_size(root: Path, strict_scan: Callable[[Path], int]) -> dict:
    """Return one complete size sample, with explicit bounded rescan evidence.

    The strict scanner must traverse only this root using no-follow directory
    descriptors and propagate errors. A dir-fd ENOENT names one child component.
    Root loss/replacement, aliases, permission errors and other I/O failures are
    never converted to zero bytes. Each retry is a new complete scan.

    The two-second bound is checked around calls; it is not a hard interrupt for
    a blocked filesystem syscall. The caller's independent outer deadline and
    output cap remain required.
    """
    root = Path(root)
    started = time.monotonic()
    expected_root = _root_identity(root)
    vanished = []
    for attempt in range(1, MAX_SCAN_ATTEMPTS + 1):
        if time.monotonic() - started > MAX_OBSERVATION_SECONDS:
            raise LiveEvidenceUnstable("Live evidence observation time bound exceeded")
        if _root_identity(root) != expected_root:
            raise LiveEvidenceUnstable("Live evidence root identity changed")
        try:
            total = strict_scan(root)
        except FileNotFoundError as error:
            child = error.filename
            if (
                error.errno != errno.ENOENT
                or not isinstance(child, str)
                or not child
                or child in (".", "..")
                or "/" in child
                or len(child) > 255
                or error.filename2 is not None
            ):
                raise
            if _root_identity(root) != expected_root:
                raise LiveEvidenceUnstable("Live evidence root changed during child removal") from error
            vanished.append({"attempt": attempt, "child": child, "errno": error.errno})
            if attempt == MAX_SCAN_ATTEMPTS:
                raise LiveEvidenceUnstable(
                    "Live evidence remained unstable after three complete-scan attempts"
                ) from error
            continue
        if type(total) is not int or total < 0:
            raise LiveEvidenceUnstable("Strict live evidence scanner returned an invalid size")
        if _root_identity(root) != expected_root:
            raise LiveEvidenceUnstable("Live evidence root identity changed after scan")
        elapsed = time.monotonic() - started
        if elapsed > MAX_OBSERVATION_SECONDS:
            raise LiveEvidenceUnstable("Live evidence observation time bound exceeded")
        return {
            "bytes": total,
            "complete": True,
            "attempts": attempt,
            "disappearedDescendants": vanished,
            "rootIdentityUnchanged": True,
            "elapsedSeconds": elapsed,
            "scope": "Live size observation only; no immutable inventory or content-integrity claim",
        }
    raise LiveEvidenceUnstable("No complete live evidence observation")
