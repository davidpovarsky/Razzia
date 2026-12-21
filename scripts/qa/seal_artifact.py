#!/usr/bin/env python3
"""Seal original CI evidence with OpenSSL CMS before any artifact upload."""

from __future__ import annotations

import argparse
import datetime
import glob
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile


class SealError(RuntimeError):
    """A fail-closed artifact preparation or validation failure."""


TIMEOUT_SECONDS = 300
PUBLIC_FILES = {"evidence.cms", "receipt.json"}
ALGORITHMS = {
    "container": "CMS AuthEnvelopedData",
    "contentCipher": "AES-256-GCM",
    "keyTransport": "RSA-OAEP",
    "oaepDigest": "SHA-256",
    "mgf1Digest": "SHA-256",
    "encoding": "BER streaming",
}


def digest(path: Path) -> str:
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def regular(path: Path) -> None:
    if not stat.S_ISREG(path.lstat().st_mode):
        raise SealError("a required regular file is missing or is a symlink")


def openssl(args: list[str]) -> bytes:
    result = subprocess.run(
        ["openssl", *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        timeout=TIMEOUT_SECONDS,
        check=False,
    )
    if result.returncode != 0:
        raise SealError("OpenSSL operation failed")
    return result.stdout


def validate_recipient(certificate: Path, expected_fingerprint: str) -> str:
    regular(certificate)
    if not re.fullmatch(r"[0-9a-f]{64}", expected_fingerprint):
        raise SealError("invalid pinned certificate fingerprint")
    actual = hashlib.sha256(
        openssl(["x509", "-in", str(certificate), "-outform", "DER"])
    ).hexdigest()
    if actual != expected_fingerprint:
        raise SealError("recipient certificate fingerprint mismatch")
    openssl(["x509", "-in", str(certificate), "-checkend", "0", "-noout"])
    return actual


def validate_envelope_header(path: Path) -> None:
    """Check the fixed OpenSSL streaming profile without loading its payload.

    This is a bounded format/algorithm guard, not a MAC verification or sender
    signature. OpenSSL's successful encryption is the producer contract; the
    exact ciphertext digest detects later changes. Only private decryption
    verifies the GCM authentication tag. OIDs follow RFC 5083/5084 and PKCS #1.
    """
    regular(path)
    size = path.stat().st_size
    if size < 512:
        raise SealError("encrypted envelope is truncated")
    with path.open("rb") as stream:
        header = stream.read(16384)
        stream.seek(-28, os.SEEK_END)
        trailer = stream.read(28)
    # The selected command emits streaming BER AuthEnvelopedData, version 0.
    prefix = bytes.fromhex("3080060b2a864886f70d0109100117a0803080020100")
    oaep = bytes.fromhex("06092a864886f70d010107")
    mgf1 = bytes.fromhex("06092a864886f70d010108")
    sha256 = bytes.fromhex("0609608648016503040201")
    aes256gcm = bytes.fromhex("060960864801650304012e")
    cipher_position = header.find(aes256gcm)
    oaep_position = header.find(oaep)
    if not header.startswith(prefix) or not 0 < oaep_position < cipher_position:
        raise SealError("output lacks the required CMS GCM and RSA-OAEP header")
    key_parameters = header[oaep_position:cipher_position]
    if mgf1 not in key_parameters or key_parameters.count(sha256) != 2:
        raise SealError("CMS RSA-OAEP digests differ from the required SHA-256")
    # End of encrypted-content containers, 16-byte MAC, then three BER EOCs.
    if not trailer.startswith(bytes.fromhex("000000000410")) or not trailer.endswith(b"\0" * 6):
        raise SealError("authenticated CMS trailer is absent or truncated")


def logical_path(path: Path, workspace: Path, runner_temp: Path) -> str:
    if path.resolve(strict=True) != path:
        raise SealError("artifact path contains a symlink")
    for label, base in (("workspace", workspace), ("runner-temp", runner_temp)):
        if path.is_relative_to(base):
            relative = path.relative_to(base)
            if not relative.parts:
                raise SealError("an artifact input may not be a whole root directory")
            return label + "/" + relative.as_posix()
    raise SealError("an artifact input is outside the workspace and runner temp")


def select_files(patterns: str, workspace: Path, runner_temp: Path) -> list[Path]:
    """Match the current workflow's path/glob inputs; never follow symlinks."""
    selected: set[Path] = set()
    for pattern in patterns.splitlines():
        pattern = pattern.strip()
        if not pattern:
            continue
        if pattern.startswith("!") or "\x00" in pattern:
            raise SealError("unsupported artifact path expression")
        expanded = pattern if os.path.isabs(pattern) else str(workspace / pattern)
        for match in sorted(glob.glob(expanded, recursive=True)):
            path = Path(os.path.abspath(match))
            logical_path(path, workspace, runner_temp)
            if path.is_symlink():
                raise SealError("artifact input contains a symlink")
            relative = path.relative_to(
                workspace if path.is_relative_to(workspace) else runner_temp
            )
            if any(part.startswith(".") for part in relative.parts):
                continue
            if path.is_file():
                selected.add(path)
            elif path.is_dir():
                def reject_unreadable(_error):
                    raise SealError("artifact directory could not be read")

                for directory, dirs, files in os.walk(
                    path, followlinks=False, onerror=reject_unreadable
                ):
                    dirs[:] = sorted(name for name in dirs if not name.startswith("."))
                    for name in dirs:
                        if (Path(directory) / name).is_symlink():
                            raise SealError("artifact input contains a symlink")
                    for name in sorted(files):
                        if name.startswith("."):
                            continue
                        file_path = Path(directory) / name
                        regular(file_path)
                        selected.add(file_path)
            else:
                raise SealError("artifact input is not a regular file or directory")
    return sorted(selected)


class HashingReader:
    def __init__(self, source: io.BufferedReader):
        self.source = source
        self.hash = hashlib.sha256()
        self.size = 0

    def read(self, size: int) -> bytes:
        data = self.source.read(size)
        self.hash.update(data)
        self.size += len(data)
        return data


def create_archive(
    archive: Path,
    files: list[Path],
    workspace: Path,
    runner_temp: Path,
    source_commit: str,
) -> list[dict]:
    entries = []
    with tarfile.open(archive, "w:gz", compresslevel=6) as target:
        for path in files:
            descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
            with os.fdopen(descriptor, "rb") as source:
                before = os.fstat(source.fileno())
                if not stat.S_ISREG(before.st_mode):
                    raise SealError("artifact changed file type during archive capture")
                name = logical_path(path, workspace, runner_temp)
                info = target.gettarinfo(arcname=name, fileobj=source)
                reader = HashingReader(source)
                target.addfile(info, reader)
                after = os.fstat(source.fileno())
                identity_before = (
                    before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns
                )
                identity_after = (
                    after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns
                )
                if identity_before != identity_after or reader.size != before.st_size:
                    raise SealError("artifact changed during archive capture")
                entries.append({
                    "path": name,
                    "bytes": reader.size,
                    "sha256": reader.hash.hexdigest(),
                    "mode": stat.S_IMODE(before.st_mode),
                    "mtimeNs": before.st_mtime_ns,
                })
        manifest = json.dumps(
            {"schemaVersion": 1, "sourceCommit": source_commit, "files": entries},
            indent=2, sort_keys=True,
        ).encode() + b"\n"
        info = tarfile.TarInfo("TQL-ORIGINAL-FILES.json")
        info.size = len(manifest)
        info.mode = 0o600
        target.addfile(info, io.BytesIO(manifest))
    os.chmod(archive, 0o600)
    return entries


def validate_upload(output: Path, certificate: Path, fingerprint: str) -> dict:
    if output.is_symlink() or not output.is_dir():
        raise SealError("upload directory is not a real directory")
    if {path.name for path in output.iterdir()} != PUBLIC_FILES:
        raise SealError("upload directory contains unsealed or unexpected files")
    for name in PUBLIC_FILES:
        regular(output / name)
    receipt = json.loads((output / "receipt.json").read_text())
    required_keys = {
        "schemaVersion", "sourceCommit", "createdAt", "encryption",
        "recipientCertificateSha256", "archiveSha256", "archiveBytes",
        "encryptedSha256", "encryptedBytes", "fileCount", "totalSourceBytes",
    }
    if set(receipt) != required_keys or receipt["schemaVersion"] != 1:
        raise SealError("public receipt does not match its restricted schema")
    if receipt["encryption"] != ALGORITHMS:
        raise SealError("public receipt does not name the required algorithms")
    if not re.fullmatch(r"[0-9a-f]{40}", receipt["sourceCommit"]):
        raise SealError("public receipt lacks a source commit")
    for key in ("archiveSha256", "encryptedSha256"):
        if not re.fullmatch(r"[0-9a-f]{64}", receipt[key]):
            raise SealError("public receipt has an invalid digest")
    for key in ("archiveBytes", "encryptedBytes", "fileCount", "totalSourceBytes"):
        if type(receipt[key]) is not int or receipt[key] < 0:
            raise SealError("public receipt has an invalid count")
    if receipt["fileCount"] == 0 or receipt["archiveBytes"] == 0:
        raise SealError("empty artifacts must not create an upload")
    actual_fingerprint = validate_recipient(certificate, fingerprint)
    if receipt["recipientCertificateSha256"] != actual_fingerprint:
        raise SealError("upload receipt has the wrong recipient")
    encrypted = output / "evidence.cms"
    if (
        encrypted.stat().st_size != receipt["encryptedBytes"]
        or digest(encrypted) != receipt["encryptedSha256"]
    ):
        raise SealError("encrypted artifact bytes no longer match the receipt")
    if receipt["encryptedBytes"] <= receipt["archiveBytes"]:
        raise SealError("CMS envelope is shorter than its original archive")
    validate_envelope_header(encrypted)
    return receipt


def seal(
    patterns: str,
    workspace: Path,
    runner_temp: Path,
    certificate: Path,
    fingerprint: str,
    source_commit: str,
    no_files: str = "warn",
) -> tuple[Path | None, dict | None]:
    workspace = workspace.resolve(strict=True)
    runner_temp = runner_temp.resolve(strict=True)
    if not re.fullmatch(r"[0-9a-f]{40}", source_commit):
        raise SealError("source commit must be an exact Git object ID")
    if no_files not in ("warn", "error", "ignore"):
        raise SealError("invalid no-files policy")
    validate_recipient(certificate, fingerprint)
    files = select_files(patterns, workspace, runner_temp)
    if not files:
        if no_files == "error":
            raise SealError("no original artifact files were found")
        return None, None
    base = runner_temp / "tql-sealed-artifacts"
    try:
        base.mkdir(mode=0o700)
    except FileExistsError:
        pass
    else:
        # A shared setgid parent can add that bit despite mkdir(0700).
        # Normalize only the directory just created; never repair an old one.
        base.chmod(0o700)
    base_stat = base.lstat()
    if (
        not stat.S_ISDIR(base_stat.st_mode)
        or stat.S_IMODE(base_stat.st_mode) != 0o700
        or base_stat.st_uid != os.getuid()
    ):
        raise SealError("sealed staging directory has unsafe custody")
    output = Path(tempfile.mkdtemp(prefix="upload-", dir=base))
    try:
        with tempfile.TemporaryDirectory(prefix="tql-original-archive-", dir=runner_temp) as temp:
            os.chmod(temp, 0o700)
            archive = Path(temp) / "original.tar.gz"
            entries = create_archive(archive, files, workspace, runner_temp, source_commit)
            encrypted = output / "evidence.cms"
            openssl([
                "cms", "-encrypt", "-binary", "-stream", "-aes-256-gcm",
                "-in", str(archive), "-out", str(encrypted), "-outform", "DER",
                "-recip", str(certificate), "-keyopt", "rsa_padding_mode:oaep",
                "-keyopt", "rsa_oaep_md:sha256", "-keyopt", "rsa_mgf1_md:sha256",
            ])
            os.chmod(encrypted, 0o600)
            receipt = {
                "schemaVersion": 1,
                "sourceCommit": source_commit,
                "createdAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                "encryption": ALGORITHMS,
                "recipientCertificateSha256": fingerprint,
                "archiveSha256": digest(archive),
                "archiveBytes": archive.stat().st_size,
                "encryptedSha256": digest(encrypted),
                "encryptedBytes": encrypted.stat().st_size,
                "fileCount": len(entries),
                "totalSourceBytes": sum(entry["bytes"] for entry in entries),
            }
            receipt_path = output / "receipt.json"
            with receipt_path.open("x") as stream:
                json.dump(receipt, stream, indent=2, sort_keys=True)
                stream.write("\n")
            os.chmod(receipt_path, 0o600)
            validate_upload(output, certificate, fingerprint)
        return output, receipt
    except BaseException:
        shutil.rmtree(output)
        raise


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("seal", "guard"))
    parser.add_argument("--certificate", type=Path, required=True)
    parser.add_argument("--fingerprint-file", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path)
    args = parser.parse_args()
    try:
        regular(args.fingerprint_file)
        fingerprint = args.fingerprint_file.read_text().strip()
        if args.operation == "guard":
            if args.output_dir is None:
                raise SealError("guard requires a sealed output directory")
            validate_upload(args.output_dir, args.certificate, fingerprint)
            print("CMS header, cipher digest and restricted upload directory validated.")
            return 0
        workspace = Path(os.environ["GITHUB_WORKSPACE"])
        runner_temp = Path(os.environ["RUNNER_TEMP"])
        result = subprocess.run(
            ["git", "rev-parse", "HEAD"], cwd=workspace,
            capture_output=True, text=True, check=True,
        )
        no_files = os.environ.get("TQL_ARTIFACT_NO_FILES", "warn")
        output, receipt = seal(
            os.environ["TQL_ARTIFACT_PATHS"], workspace, runner_temp,
            args.certificate, fingerprint, result.stdout.strip(), no_files,
        )
        github_output = Path(os.environ["GITHUB_OUTPUT"])
        with github_output.open("a") as stream:
            if output is None:
                stream.write("sealed=false\n")
            else:
                stream.write("sealed=true\n")
                stream.write("upload-dir=" + str(output) + "\n")
        if output is None:
            if no_files == "warn":
                print("::warning::No original artifact files found; nothing uploaded.")
            else:
                print("No original artifact files found; nothing uploaded.")
        else:
            print(json.dumps({
                "sealed": True, "fileCount": receipt["fileCount"],
                "archiveSha256": receipt["archiveSha256"],
                "encryptedSha256": receipt["encryptedSha256"],
                "recipientCertificateSha256": fingerprint,
            }, sort_keys=True))
        return 0
    except Exception as error:
        message = str(error) if isinstance(error, SealError) else type(error).__name__
        print("::error::Artifact sealing failed closed: " + message, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
