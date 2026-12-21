# Sealed CI evidence

Every upload stage in CI uses this composite action. It preserves the original
artifact name, selected paths/globs, retention, and no-files policy. It runs after
failed tests as well as successful tests. It does not change a test result, retry,
identity, deadline, or job dependency.

## Storage and cryptography

The helper captures the selected original file bytes in a gzip tar archive.
TQL-ORIGINAL-FILES.json inside that archive records each captured file's SHA-256,
size, mode, and modification time. Hashes are calculated over the bytes actually
written to the archive; a changed size, identity, or timestamp fails capture.
Original input files are never modified. Hidden files keep upload-artifact's
existing default exclusion; symlinks and paths outside the workspace/runner temp
are rejected.

OpenSSL encrypts the archive as CMS AuthEnvelopedData using AES-256-GCM and
RSA-OAEP with explicit SHA-256 for both OAEP and MGF1. The command uses -binary
and -stream. Tar, hashing, and encryption process file contents incrementally.
The guard reads only the fixed streaming profile's bounded header/trailer and
hashes the ciphertext incrementally. It does not pretty-print or load the full
CMS into memory.

The upload directory contains exactly evidence.cms and receipt.json. Its public
receipt has only the source commit, time, counts, algorithms, recipient
certificate fingerprint, and original-archive/ciphertext hashes and sizes. Raw
filenames, original content, and the per-file manifest stay inside encryption.
The private temporary tar is outside that upload directory and is removed after
sealing. Failed encryption or a failed guard exposes no upload output and prevents
the upload step; there is no plaintext fallback.

The committed self-signed public certificate is a dedicated recipient, pinned by
its SHA-256 DER fingerprint in recipient.sha256. The private RSA-4096 key is kept
only in the separately recorded GCP operator custody, with a 0700 directory and
0600 key. It is not a GitHub secret, repository file, or runner input.

## Verification boundaries

A public-only guard cannot verify the GCM tag without the private key. Its claim
is the exact OpenSSL encryption command's successful exit, expected bounded CMS
header/trailer, restricted staging, and unchanged ciphertext bytes. The local
synthetic tests separately prove real private-key roundtrip, wrong-key rejection,
GCM rejection after a ciphertext bit change, wrong algorithms, truncation, and a
known fault that copies plaintext while falsely reporting encryption success.

Authenticated encryption provides ciphertext integrity for the recipient; this
is not a signing key or proof of sender identity. GitHub run/source provenance and
the exact receipt hashes remain separate evidence. Repository/runner compromise,
console-log publication, and other workflows are outside this action's boundary.
It does not retroactively protect or delete earlier public artifacts/history.
A single protected GCP key location is not an off-host backup. Losing that key
makes these encrypted artifacts unrecoverable; retain old recipient keys through
the required archive lifetime and review certificate rotation before expiry.

## Private recovery

Download evidence.cms and receipt.json into a protected operator directory.
With the separately held private key, run OpenSSL CMS decryption to a temporary
0600 output in that protected directory. Require exit code zero, then compare the
restored tar's SHA-256 and byte count to receipt.json before using its content.
OpenSSL may write partial unauthenticated plaintext before returning a failure;
never open or extract that temporary output on a nonzero exit. Then validate
every archived file against TQL-ORIGINAL-FILES.json before treating it as evidence.

The CI sealing path is streaming. Recovery memory behavior depends on the
operator's OpenSSL decoder and is not claimed to be streaming by this action.

## Primary references

- https://docs.openssl.org/3.0/man1/openssl-cms/
- https://docs.openssl.org/3.0/man3/CMS_encrypt/
- https://docs.openssl.org/3.0/man1/openssl-pkeyutl/
- https://www.rfc-editor.org/rfc/rfc5083
- https://www.rfc-editor.org/rfc/rfc5084
