#!/usr/bin/env python3
"""Validate a captured, nonempty SQLite WAL against its captured native index.

Pure bytes in, safe metadata out. This never opens a database or changes a file.
The caller must capture both files consistently and replay only the returned
committedWalBytes prefix in an isolated copy. No orphan data is inferred from
SQLite silently accepting or ignoring a WAL.

Formats: https://www.sqlite.org/fileformat2.html#walformat
         https://www.sqlite.org/walformat.html#walindex
"""
from __future__ import annotations

import hashlib
import struct

FORMAT_VERSION = 3007000
MAX_WAL_BYTES = 64 * 1024 * 1024
MAX_SHM_BYTES = 16 * 1024 * 1024
MAX_PAGE_NUMBER = 0xFFFFFFFE


def need(condition, message):
    if not condition:
        raise ValueError(message)


def checksum(data, byte_order, previous=(0, 0)):
    need(len(data) % 8 == 0, "SQLite checksum input is not aligned")
    a, b = previous
    for x, y in struct.iter_unpack(("<" if byte_order == "little" else ">") + "II", data):
        a = (a + x + b) & 0xFFFFFFFF
        b = (b + y + a) & 0xFFFFFFFF
    return a, b


def validate_wal_evidence(wal: bytes, shm: bytes) -> dict:
    need(type(wal) is bytes and type(shm) is bytes, "Captured SQLite evidence must be immutable bytes")
    need(32 <= len(wal) <= MAX_WAL_BYTES, "Captured WAL size is outside the evidence bound")
    need(32768 <= len(shm) <= MAX_SHM_BYTES and len(shm) % 32768 == 0,
         "Captured SHM size is outside the index layout")
    magic, version, page_size = struct.unpack_from(">III", wal)
    need(magic in (0x377F0682, 0x377F0683), "Unknown WAL magic")
    need(version == FORMAT_VERSION, "Unknown WAL format version")
    need(512 <= page_size <= 65536 and page_size & (page_size - 1) == 0, "Invalid WAL page size")
    wal_order = "big" if magic & 1 else "little"
    previous = checksum(wal[:24], wal_order)
    need(previous == struct.unpack_from(">II", wal, 24), "WAL header checksum differs")
    frame_size = 24 + page_size
    need((len(wal) - 32) % frame_size == 0, "Captured WAL has a partial frame")
    physical_frames = (len(wal) - 32) // frame_size

    first, second = shm[:48], shm[48:96]
    need(first == second, "Captured SHM header copies differ")
    orders = [order for order in ("little", "big") if int.from_bytes(first[:4], order) == FORMAT_VERSION]
    need(len(orders) == 1, "Unknown SHM format version or byte order")
    shm_order = orders[0]
    prefix = "<" if shm_order == "little" else ">"
    for header in (first, second):
        need(checksum(header[:40], shm_order) == struct.unpack_from(prefix + "II", header, 40),
             "SHM header checksum differs")
    need(first[4:8] == bytes(4) and first[12] == 1, "SHM header is not initialized or has unknown padding")
    need(first[13] in (0, 1) and first[13] == magic & 1, "SHM/WAL checksum byte orders differ")
    index_page_size = int.from_bytes(first[14:16], shm_order)
    index_page_size = 65536 if index_page_size == 1 else index_page_size
    need(index_page_size == page_size, "SHM/WAL page sizes differ")
    need(first[32:40] == wal[16:24], "SHM/WAL generation salts differ")
    committed_frames, database_pages = struct.unpack_from(prefix + "II", first, 16)
    expected_frame_checksum = struct.unpack_from(prefix + "II", first, 24)
    need(0 < committed_frames <= physical_frames, "SHM committed extent is absent or outside the captured WAL")
    need(0 < database_pages <= MAX_PAGE_NUMBER, "SHM database page count is invalid")
    backfilled = int.from_bytes(shm[96:100], shm_order)
    backfill_attempted = int.from_bytes(shm[128:132], shm_order)
    need(backfilled <= committed_frames and backfill_attempted <= committed_frames,
         "SHM checkpoint extent exceeds the committed WAL")

    validated_frames = 0
    uncommitted_tail = 0
    reset_tail = 0
    for index in range(1, physical_frames + 1):
        offset = 32 + (index - 1) * frame_size
        header = wal[offset:offset + 24]
        if header[8:16] != wal[16:24]:
            need(index > committed_frames, "WAL generation ended before the SHM committed extent")
            # Reset reuses the file without truncating its older-generation tail.
            # SQLite stops at the first salt mismatch; none of this tail is replayed.
            reset_tail = physical_frames - index + 1
            break
        page_number, commit_pages = struct.unpack_from(">II", header)
        need(0 < page_number <= MAX_PAGE_NUMBER, "WAL frame has an invalid page number")
        need(commit_pages <= MAX_PAGE_NUMBER, "WAL commit page count is invalid")
        previous = checksum(header[:8], wal_order, previous)
        previous = checksum(wal[offset + 24:offset + frame_size], wal_order, previous)
        need(previous == struct.unpack_from(">II", header, 16), "WAL frame checksum differs")
        validated_frames = index
        if index == committed_frames:
            need(commit_pages == database_pages, "SHM extent is not the matching WAL commit")
            need(previous == expected_frame_checksum, "SHM final frame checksum differs from the WAL")
        elif index > committed_frames:
            need(commit_pages == 0, "A later WAL commit is absent from the captured SHM")
            uncommitted_tail += 1

    need(validated_frames >= committed_frames, "Captured WAL committed prefix is incomplete")
    tail_kind = ("uncommitted_then_reset" if uncommitted_tail and reset_tail else
                 "uncommitted" if uncommitted_tail else "reset" if reset_tail else "none")
    return {
        "evidenceVersion": 1,
        "formatVersion": FORMAT_VERSION,
        "walBytes": len(wal), "shmBytes": len(shm),
        "walSha256": hashlib.sha256(wal).hexdigest(),
        "shmSha256": hashlib.sha256(shm).hexdigest(),
        "walChecksumByteOrder": wal_order, "shmByteOrder": shm_order,
        "pageSize": page_size, "committedFrames": committed_frames,
        "databasePages": database_pages,
        "committedWalBytes": 32 + committed_frames * frame_size,
        "physicalFrames": physical_frames, "validatedFrames": validated_frames,
        "uncommittedTailFrames": uncommitted_tail, "resetTailFrames": reset_tail,
        "tailKind": tail_kind, "backfilledFrames": backfilled,
        "backfillAttemptedFrames": backfill_attempted,
        "dualShmHeadersVerified": True, "committedExtentVerified": True,
    }
