#!/usr/bin/env python3
"""Emit, but never execute, a SentinelX command for the verified Tadazz route.

Route: Personal-torah-social / host_299cf75f6b338ecd -> existing Ubuntu
`david-win` SSH alias -> Windows user's existing Tadazz key -> production.
Both SSH hops retain strict host-key verification. No key bytes are read/copied.

Usage:
  python production_bridge.py --script /absolute/read-only-probe.py
  python production_bridge.py --script /absolute/authorized-operator.py --as-root --timeout 900

Pass stdout verbatim as sentinel_exec.command, using the same link/host above.
For a long operation use SentinelX background execution and a suitable timeout.
The emitted outer command always returns a JSON transport receipt; inspect its
`returncode`, `timedOut`, and `bridgeError`, not just SentinelX's outer exit code.
A timeout or lost response leaves a remote mutation ambiguous: inspect the
operation's receipt/current state before retrying. This helper does not retry.

The supplied production script controls what it prints. Never print environment
values, Docker Config.Env, customer payloads, credentials, or private key bytes.
"""

import argparse
import base64
import gzip
import hashlib
import json
from pathlib import Path


def build_command(script: str, *, as_root: bool = False, timeout: int = 45, request: dict | None = None) -> str:
    if not isinstance(script, str) or not script.strip():
        raise ValueError("A fixed, nonempty Python script is required")
    if not 5 <= timeout <= 3500:
        raise ValueError("Timeout must be between 5 and 3500 seconds")
    # Compress and base64 the fixed script. Invoke Windows OpenSSH directly;
    # UTF-16 EncodedCommand would more than double the command-line length.
    # Standard base64 contains no shell quotes or expansion characters.
    if request is not None:
        if not isinstance(request, dict):
            raise ValueError("Request must be a JSON object")
        script = "TADAZZ_RELEASE_REQUEST = " + repr(request) + "\n" + script
    payload = script.encode("utf-8")
    encoded_script = base64.b64encode(gzip.compress(payload, compresslevel=9, mtime=0)).decode("ascii")
    remote_command = "echo " + encoded_script + " | base64 -d | gzip -dc | " + ("sudo -n " if as_root else "") + "python3 -B -"
    windows_command = (
        "ssh.exe -i C:/Users/DAVID/.ssh/tadazz_oracle_2026 "
        "-o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 "
        'ubuntu@132.145.25.168 "' + remote_command + '"'
    )
    if len(windows_command) > 8000:
        raise ValueError("Windows command-line limit: stage the larger script and invoke a small fixed entrypoint")
    argv = [
        "sudo", "-n", "-u", "ubuntu", "ssh", "-o", "BatchMode=yes",
        "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10",
        "david-win",
        windows_command,
    ]
    receipt = {
        "bridge": "oracle-ubuntu-to-david-win-to-tadazz-production",
        "scriptSha256": hashlib.sha256(payload).hexdigest(),
        "asRoot": as_root,
    }
    wrapper = ("import json, subprocess\nreceipt = " + repr(receipt)
               + "\nargv = " + repr(argv)
               + "\noperation_timeout = " + str(timeout) + "\n") + """
def bounded(value):
    if value is None:
        return '', 0, False
    if isinstance(value, bytes):
        value = value.decode('utf-8', errors='replace')
    return value[:131072], len(value), len(value) > 131072
try:
    result = subprocess.run(argv, capture_output=True, text=True, timeout=operation_timeout)
    out, out_size, out_cut = bounded(result.stdout)
    err, err_size, err_cut = bounded(result.stderr)
    receipt.update(returncode=result.returncode, timedOut=False, stdout=out, stderr=err,
                   stdoutChars=out_size, stderrChars=err_size,
                   stdoutTruncated=out_cut, stderrTruncated=err_cut)
except subprocess.TimeoutExpired as error:
    out, out_size, out_cut = bounded(error.stdout)
    err, err_size, err_cut = bounded(error.stderr)
    receipt.update(returncode=None, timedOut=True, stdout=out, stderr=err,
                   stdoutChars=out_size, stderrChars=err_size,
                   stdoutTruncated=out_cut, stderrTruncated=err_cut,
                   outcome='unknown; inspect remote state before any retry')
except Exception as error:
    receipt.update(returncode=None, timedOut=False, bridgeError=type(error).__name__)
print(json.dumps(receipt))
"""
    return "python3 - <<'TADAZZ_PRODUCTION_BRIDGE'\n" + wrapper + "TADAZZ_PRODUCTION_BRIDGE\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--script", required=True, type=Path)
    parser.add_argument("--as-root", action="store_true")
    parser.add_argument("--timeout", type=int, default=45)
    parser.add_argument("--request", type=Path, help="Private JSON data bound into the fixed production script")
    args = parser.parse_args()
    print(build_command(args.script.read_text(encoding="utf-8"),
                        as_root=args.as_root, timeout=args.timeout,
                        request=json.loads(args.request.read_text()) if args.request else None), end="")


if __name__ == "__main__":
    main()
