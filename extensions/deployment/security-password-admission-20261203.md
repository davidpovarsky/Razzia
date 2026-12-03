# Owner password-work admission

Base: f87bfa2fda85bc10e4b345f6c6337001cbc3de19, following the account/runtime hardening and bounded request envelopes.

## Problem and change

Unknown-email login intentionally performs the same scrypt work as an existing-account login. Existing aggregate and account counters limit totals, but a burst could still submit many expensive operations to Node's work queue. The earlier 16 KiB request limit bounds each payload, not the number of pending password operations.

A process-local FIFO admission gate now allows four active owner password operations and 32 waiting operations. Four matches Node's default libuv pool size; withholding pending hashes from the native queue also allows unrelated native work to enter between batches. The queue allowance is eight further batches, a bounded retry buffer rather than a limit on registered accounts or audience size. The gate does not alter UV_THREADPOOL_SIZE.

Node reference: https://nodejs.org/api/cli.html#uv_threadpool_sizesize

The gate wraps only registerAccount, authenticate, verifyRegistrationPassword and resetPassword. It does not wrap player/JWT session creation, session refresh, Socket.IO, social OAuth, mail delivery or normal account reads. Both existing-account and unknown-email login take the same admission path; the dummy scrypt and constant-time credential comparison remain.

When full, the four password API routes return the existing too-many-requests JSON with HTTP 429, Retry-After: 1 and no-store. Other exceptions retain their existing error behavior. Capacity is released in finally for successful, failed and synchronously throwing jobs. Already queued work claims released capacity before newcomers. AsyncResource binding preserves each queued request's original AsyncLocalStorage account context.

All existing database counters and their values remain: registration 1,000/day, login 10,000/hour, per-account login 12/15 minutes and verification 40/hour. No forwarded header supplies a new identity or rate key. Aggregate route counters still run before service admission. An operation rejected before work starts does not consume a one-time reset code or its attempt; accepted operations retain the original revalidation, transaction, revocation and race checks.

## Verification

There are 37 distinct passing cases across the initial focused run and its bounded follow-up:

- Initial run: 35 passed; one existing mailbox-recovery test reached its 5-second harness timeout at 5.129 seconds while TypeScript and lint ran concurrently.
- No recovery assertion or production timeout was relaxed. The unchanged recovery assertion passed in 2.462 seconds on a serial rerun with a 15-second harness ceiling.
- The same final rerun passed the added two-owner asynchronous-context regression. The other 15 tests in those two files were intentionally skipped by the name filter; their prior results remain separately recorded.
- Seven new cases cover active/queued bounds and FIFO, synchronous/asynchronous failure release, zero-wait configuration, per-request context, consistent overload across all four routes/known and unknown accounts, reset-code preservation, and 1,000 player sessions while owner work and aggregate owner budgets are saturated.
- Existing account, credential-race, revocation, request-envelope and player-admission cases remain represented by the first run.
- Final socket TypeScript check passed. Final lint passed on all six changed TypeScript files with zero warnings/errors.

The new 1,000-session synthetic API case completed successfully, with 1,000 distinct player IDs, while password slots were held by controlled promises. It proves routing/admission separation, not production CPU, network, media or telephony load capacity.

The first lint errors were local class-layout/style/test-helper issues and were fixed. A request-context review added AsyncResource binding before handoff. Original failure and passing receipts are preserved in security-wave-evidence; their hashes are recorded in the accompanying JSON.

## Scope and release

This source checkpoint changes no live settings, secrets, schema, customer data or licensed room limits. Integration/build/deployment and actual-service smoke checks remain the release owner's responsibility. It is a narrow improvement to SEC06 and does not claim completion of independent media/import admission, browser-token storage, root-container migration or operational firewall gates.
