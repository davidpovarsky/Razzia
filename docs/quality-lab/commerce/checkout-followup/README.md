# Checkout identity and fair reconciliation follow-up

## Delivered result and boundary

Source commits **aaea2bef5e1af52b8a4a6bab46ce8e69ab456444** and **c37debde54ee2341cfda2123580d1f8beed3623e** correct two independently reproduced purchase-recovery defects and the subsequent scheduling-bound issue found during integration review. This lane changed only its isolated worktree. It made no real payment, provider configuration change, physical phone call or production migration.

Final focused verification is **87/87 provider and queue cases plus 48/48 HTTP and web-helper cases**. Extensions, socket and web TypeScript checks each exit 0; typed lint and formatting also exit 0. Four distinct fault families were deliberately introduced and detected by assertions. These results establish the named isolated layers, not authentic PSP acceptance or a real-browser purchase.

The user explicitly instructed: **“דלג על בדיקה זו ותעד בasana”** in response to the proposed real PSTN pilot. Physical PSTN acceptance is therefore **NOT_RUN — explicitly skipped by the user**, not successful and not waiting for another handset or cost approval. Authentic PSP acceptance remains a separate unresolved area.

## Reproduced defects

### Restricted browser storage changed the purchase identity

The original checkout identity helper read and wrote sessionStorage on each purchase attempt. When reads, writes or both threw, a later retry generated another UUID. The server could no longer recognize it as the same uncertain purchase.

The independent baseline has **5 failed and 2 passed cases**. Three failures compare successive IDs under read-only, write-only and combined access denial; others expose fallback identity isolation and missing capacity handling. The archived baseline test bytes and raw results are retained.

The correction retains at most **256 pending identities** in page memory, using the existing account, plan, currency, live-room and saved-quiz coordinates. It preserves normal sessionStorage behavior, never evicts a pending identity to make space, and fails before a checkout request when no safe identity can be retained. Working persistent storage remains usable beyond the fallback capacity. If storage later becomes unreadable for an uncached identity, the helper refuses to invent a replacement.

Successful clear operations remove only the matching identity. A late callback for an earlier request cannot clear a newer request for the same coordinates. All seven helper cases pass, including 270 normal persisted requests and the fallback capacity boundary.

**Limit:** page memory cannot survive a full reload. When persistent storage is unavailable, this patch does not establish recovery across reloads or browser process loss. That journey remains outside this helper-level acceptance; it is not represented as a completed real-browser test.

### A fixed latest-twenty selection starved valid payments

Stripe and Creem originally selected the newest twenty incomplete intents on every reconciliation. An older known paid checkout could remain excluded forever behind twenty newer unbound requests whose provider responses continued failing. Reversing the sort would only replace that problem with old failures starving new known payments.

The original service baseline has **4 failed and 2 passed cases** across the two providers. These execute the actual BillingService, SQLite schema, request recovery, provider clients, validation and fulfilment code with deterministic synthetic provider transport. The pre-existing “old failures versus newer known payments” controls prevent a superficially successful oldest-first replacement.

The corrected scheduler keeps a durable operational queue separate from intent and financial history. Each provider cycle selects at most twenty intents. When both pools have work, up to ten slots go to unseen intents and ten to prior retries; unused slots transfer to the other pool. Selected retries rotate to the back before network work. Failures, restarts and continuing new arrivals therefore leave both pools able to progress.

The original provider status, canonical settlement, ownership, amount, currency, frozen-request, credential and replay-window validation remain unchanged. The fixture verifies the exact saved-quiz entitlement, tenant isolation, original intent fields and an existing historical financial row across restart and later recovery.

### Integration review exposed unbounded preparation work

The first queue version, aaea2bef, limited provider processing but materialized and inserted every unseen scheduling row. The new 10,001-intent regression reproduced **10,001 metadata rows instead of the expected 20** in one cycle. This is an observed isolated scheduling defect, not a claim that production experienced an outage.

Corrective commit c37debde limits each returned candidate set to twenty and writes metadata only for selected intents. The first backlog cycle creates twenty scheduling rows; the second has thirty total because ten new intents and ten prior retries are selected. Actual SELECT result sizes are **[20, 0, 20, 20]** across the first two calls. Removing the SQL arrival limit causes the independent read-size assertion to fail.

The new intent index covers tenant, completion state, creation time and ID. The retry queue index covers tenant, provider and turn. Native Node SQLite EXPLAIN results confirm these indexes are used in the 10,000-row mixed-provider fixture. Query-only observations were approximately 0.16–1.28 ms; the separately instrumented full scheduler calls on 10,001 pending rows took 12.20 and 5.37 ms in this run. These are diagnostic observations under shared host load, not production latency promises.

The bound applies to returned rows, scheduling writes and selected provider intents. SQLite search cost still depends on database cardinality and index contents; no constant-time or full production-load guarantee is claimed.

## Provider work and retained histories

Twenty selected intents is **not** a twenty-request HTTP budget. The recorded synthetic transport observes the real code's canonical reads and POSTs. For example:

| Selected work                                                 | Observed synthetic transport                                                       |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| One known Stripe payment and nineteen failing unbound intents | 19 POSTs, one session GET and one payment-intent GET: 21 calls                     |
| One known Creem payment and nineteen failing unbound intents  | 19 product GETs, 19 POSTs and one checkout GET: 39 calls                           |
| Twenty recovered unbound payments                             | Up to 60 calls in this fixture, including canonical confirmation                   |
| Simultaneous queues, first mixed cycle                        | 20 Stripe intents and 20 Creem intents; 40 transport calls in the recorded fixture |

The final receipt records **38 reconciliation cycles**, with no provider processing more than twenty selected intents per cycle. Existing inbox handling is unchanged: Stripe has up to three passes of thirty events; Creem has up to three passes of one hundred events. Canonical event handling is not relabelled invalid merely because a scheduling budget exists.

The new queue foreign key was reviewed against actual cleanup code. The source inspection read 2,195 available runtime and maintenance files and found no DELETE/DROP of billing_intents. Account/session, managed-client and Activity Intelligence cleanup delete their separate tables; billing's existing DELETE only cancels a fresh unadmitted phone reservation. The 779 unavailable sparse paths are documentation or end-to-end test files. A broader historical-blob grep timed out and is explicitly recorded as incomplete.

No financial cleanup was added or executed. Future intent-purge code must handle queue metadata, as it already must handle existing checkout/session foreign keys.

## Verification and deliberate failures

| Verification                                                     | Observed result              |
| ---------------------------------------------------------------- | ---------------------------- |
| Original restricted-storage baseline                             | 5 FAIL, 2 PASS               |
| Original service fairness baseline                               | 4 FAIL, 2 PASS               |
| First queue implementation with 10,001-intent backlog            | 1 FAIL, 9 cases not selected |
| Final existing Stripe and Creem suites                           | 77 PASS                      |
| Final independent fairness, backlog and continuing-arrival cases | 10 PASS                      |
| Final original HTTP checkout-recovery cases                      | 27 PASS                      |
| Final existing web checkout/continuation helpers                 | 14 PASS                      |
| Final independent storage helper cases                           | 7 PASS                       |
| Extensions, socket and web TypeScript                            | Each exit 0                  |
| Scoped typed lint and Prettier                                   | Each exit 0                  |

The following distinct fault families are detected. Memory-helper proof applies to the unchanged helper bytes in the final source; the three queue controls were rerun against the corrected bounded implementation.

| Deliberate fault                         | Detection                                                |
| ---------------------------------------- | -------------------------------------------------------- |
| Ignore retained memory identity          | Three sequential-retry assertions fail                   |
| Disable durable scheduling rotation      | Both provider fairness assertions fail                   |
| Permit twenty-one selected intents       | Actual observed count 21 fails the cap assertion         |
| Remove the SELECT limit for new arrivals | Actual 10,001 returned rows fail the read-size assertion |

Every mutation restores the exact original file bytes in a finally block. Before, intermediate, mutation and restored-final receipts remain available. Initial queue controls are historical evidence, not additional distinct fault families added to inflate the total.

## Evidence and remaining acceptance

The manifest hashes original JSON receipts, compressed raw logs, baseline test bytes, source hashes, command arrays, mutation restoration receipts, query plans and transport counters. Logs are compressed without changing their decoded bytes; decoded hashes are recorded. The final verification receipt captures the exact source-file hashes tested before the corrective commit.

The tests' synthetic transport rejects unexpected external hosts. The HTTP recovery suite uses the original loopback server; the storage cases execute the actual helper with restricted-storage fixtures. These are not physical calls, authenticated provider sandbox acceptance or a browser UI recording.

Remaining external acceptance includes authentic provider idempotency/settlement behavior, provider account configuration and real browser checkout/return journeys. Creem's published request-retry convention does not establish a 23-hour retention guarantee; the existing conservative application guard is not substituted for provider evidence. Account switching during an in-flight checkout, authentic Creem cancellation/expiry returns and blocked-storage reload recovery are not independently accepted here.

The parent reported a read-only production snapshot at 23:10 UTC with no observed unbound pending intents. This lane did not inspect that original production receipt or provider accounts and does not claim an affected production orphan cohort.

Physical PSTN tests remain explicitly skipped by the user. The archived pilot procedure is retained only as reference; it is not an active request for authorization.
