# SEC-06: bound authenticated roster import requests

Base: `9d92aa5891af7fe9bcfc14009ee5b831d025aa22`. This checkpoint changes only the roster file-import boundary and shares the existing parser file-size contract. It performs no production or customer roster writes.

## Behavior

- `requireRoomHost` remains the first middleware, so missing, forged, player, wrong-host and missing-room requests are rejected before body access.
- The import request envelope is limited to 6,992,556 bytes: canonical Base64 for the existing 5 MiB (5,242,880-byte) file allowance plus 2,048 bytes for a maximum 255-character JSON-escaped filename, flags and metadata. This is a wire-size limit, not a participant/session limit.
- A declared oversized body is rejected before opening the stream. Every accepted declared size is still checked against actual streamed bytes, including omitted and false low Content-Length.
- Overflow is cancelled before the next chunk and before JSON parsing. Accepted small chunks are coalesced into at most 107 blocks, whose aggregate allocation never exceeds the envelope limit.
- After JSON validation, Buffer.byteLength provides a conservative allocation-free Base64 bound before Buffer.from. The existing structured 400 file-too-large result is reused. Noncanonical encodings remain subject to this conservative bound and the wire limit; ordinary JSON.stringify/Base64 CSV and XLSX are preserved.
- The XLSX inflation, workbook entry and 2,000-row parser limits are unchanged. The route retains its original Uint8Array parser input and preview/explicit-commit behavior.

## Evidence

21 focused HTTP-route tests pass: actual token/ownership middleware, no-body-read auth rejection, declared and streamed limits, false Content-Length, cancellation, exact envelope and decoded-size boundaries, both 2,000-row CSV/XLSX imports, template parsing, legacy file errors and malformed JSON. One test uses the installed Hono Node HTTP adapter over loopback and verifies a 413 response followed by a successful health request.

All 8 existing roster parser tests pass. Full socket TypeScript, changed-file lint (0 warnings / 0 errors) and formatter checks pass. Tests use synthetic in-memory rooms; commit calls are mocked and no real roster is written.

The baseline reproduced four envelope failures and a separate Base64 allocation before the file cap. The initial error expectation was corrected to preserve the parser's actual legacy reasonMessage/fatalError contract; baseline-decoder.log records the isolated allocation failure after that correction. Intermediate missing-constant and test-environment dependency failures were corrected; the final receipts and exact source hashes are in acceptance.json.

## Remaining SEC-06 scope

This does not close SEC-06 or either parent security task. Broader streaming limits across parsed roster/other APIs, account-wide and global fairness, upload/storage/media quotas, and production workload validation remain separate. Installed Hono bodyLimit 4.13.13 has a Content-Length fast path; its other call sites need a separate transport-aware assessment rather than inferring a production exploit from direct in-process Request fixtures. Password-work admission, player capacity, pricing, keys, phone protocol and production configuration are unchanged.

## Reproduce

From this worktree:

```sh
node node_modules/vitest/vitest.mjs run --project socket packages/socket/src/api/extensions/roster-import-security.test.ts
node node_modules/typescript/bin/tsc -p packages/socket/tsconfig.json --noEmit
```

From its extensions directory:

```sh
node ../node_modules/vitest/vitest.mjs run src/core/roster.test.ts
```
