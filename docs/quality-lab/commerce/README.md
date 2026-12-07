# Tadazz Quality Lab — commerce, saved-quiz licences and phone

**Latest follow-up:** [stable checkout identity and fair bounded reconciliation](checkout-followup/README.md), source `c37debde54ee2341cfda2123580d1f8beed3623e` after `aaea2bef5e1af52b8a4a6bab46ce8e69ab456444`: 87/87 provider/queue cases and 48/48 HTTP/web-helper cases; all three type checks, typed lint and formatting pass. Four distinct fault families are detected. The current matrix has 68 rows: 50 PASS at stated layers, 6 BLOCKED and 12 NOT_RUN. Real PSTN is explicitly skipped by the user, not successful.

**Previous checkout-recovery follow-up:** [unpaid checkout recovery](checkout-recovery/README.md), source `2c10704c129de5d826044da740d8de08135eaff4`: 27/27 new HTTP cases, 77/77 provider cases and 3/3 deliberate fault controls pass. That historical follow-up had 59 rows: 41 PASS, 11 BLOCKED and 7 NOT_RUN. The original delivery and verification below describe the earlier `a00fbcae` snapshot; authentic provider acceptance remains open; physical PSTN was subsequently skipped by the user.

**Native roster CI correction:** [reveal-clock acceptance](roster-reveal/README.md), source `e16e26836bc2f06a5f93699f16c262d0a38fefc2`, exercises real host commands for 100/85/100 callers, preserves exact scores, and detects deliberate visible-score loss. Final roster file 2/2 PASS.

## Outcome and acceptance boundary

The independent audit reproduced and corrected **TQL-04-RETRY**, a real native-engine recovery defect: a phone admission rejected before a participant joined was being marked as a completed phone call. A corrected retry on the same connected provider call was then rejected as replay. The fix releases only a fresh, unaccepted reservation. Real hangups, progressed calls, provider usage and financial history remain protected.

Code delivery: **a00fbcae086146710be7ff827a99dd5b469d0a0f**, based on **d062464226c000fcd6b114ed22d8ea0014643f0d**. The work was performed only in the dedicated quality worktree and did not change production.

**Original acceptance boundary:** the a00fbcae delivery established source and native-engine behavior, with no authentic payment or physical PSTN call. Its production observation concerned the then-current room-based remediation and is historical. Final browser/provider acceptance belongs to the integrated version. Physical PSTN was subsequently explicitly skipped by the user and is recorded as NOT_RUN.

Authority: [master task](https://app.asana.com/0/1219846276680200/1221203579710515), [latest business decision](https://app.asana.com/0/1219846276680200/1221203110143886), [TQL-02](https://app.asana.com/0/1219846276680200/1221203579997360), [TQL-03](https://app.asana.com/0/1219846276680200/1221203427928783), [TQL-04](https://app.asana.com/0/1219846276680200/1221203671097887).

## What was verified

| Evidence layer                                                | Result                                           | What it establishes                                                                                                                                     |
| ------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Complete billing directory                                    | 137/137 passed                                   | 129 existing cases plus 8 independently authored reservation and four-tier historical-migration cases; synthetic provider responses and isolated SQLite |
| Existing billing API, new native suite and managed-client API | 35/35 passed                                     | 6 existing billing cases, 6 new native cases and 23 managed-client cases                                                                                |
| Socket TypeScript                                             | Exit 0                                           | Candidate socket types compile                                                                                                                          |
| Scoped typed lint                                             | 0 errors, 0 warnings on six changed/new files    | New implementation and fixtures meet the configured rules                                                                                               |
| Deliberately inserted faults                                  | 4/4 detected                                     | Zero-minute gating, cross-quiz licensing, cap off-by-one and rejected-call replay failures actually cause red tests                                     |
| Restored committed native suite                               | 6/6 passed                                       | After fault insertion, exact source files were restored and normal native behavior passed                                                               |
| Standalone gateway/adapter protocol                           | 11/11 passed                                     | Original gateway and A&A adapter over loopback HTTP with simulated backend/provider callbacks; no physical media                                        |
| Live public catalog                                           | HTTP 200, verified by the parent                 | The advertised four-tier policy and amounts; this is not a settlement or call test                                                                      |
| Live phone configuration                                      | Three public DIDs, global PIN routing configured | Configuration/source coherence; this is not PSTN audibility or DTMF proof                                                                               |

The new native fixture starts the original Hono app on a real loopback HTTP port, creates the original Socket.IO server, uses actual socket clients, and drives the original game and host start stages. It uses synthetic paid-ledger fixtures and direct original-engine phone admissions. It contains neither a substitute game engine nor a physical telephone connection. The two web participants are protocol clients, not a browser UI run.

Test timings in raw Vitest receipts describe this isolated execution under shared host load. They are not production latency or load-service objectives.

The 137/35 checks ran on the worktree changes subsequently committed as a00fbcae. The post-restoration six-case native run executed against that exact committed source. The parent owns exact integrated-commit checks and release gates.

## Reproduced defect and correction

### TQL-04-RETRY — corrected admission is rejected as an ended-call replay

1. Create an owned saved quiz and a synthetic confirmed 20-seat licence in an isolated test tenant.
2. Create a native room through the real HTTP listener.
3. Attempt phone admission with a valid provider call ID and an empty display name.
4. Observe rejection and zero occupied participants.
5. Retry the same still-connected provider call with a valid corrected name.

Before the fix, step 5 returned a billing invalid-request error. The rejected attempt had called the genuine hangup function, leaving an ended call row. The ended-call replay check therefore blocked a legitimate admission retry.

The correction introduces a separate cancellation operation for a newly created reservation whose native admission failed. It can delete only an open call with no progressed heartbeat and no provider usage. It is invoked only when the preceding begin-call operation created the reservation. The genuine hangup operation is unchanged.

Adjacent tests cover accepted duration after retry; immutable ended-call replay protection; a progressed heartbeat; provider duration; unrelated ended calls; wrong-room cancellation; preserved purchase history; native hangup; and a new call reconnecting the same roster participant without consuming another seat.

Raw reproduction: evidence/independent-native-corrected-before.json. Final native evidence: evidence/native-managed-final.json. Lower-level protections: evidence/billing-expanded-final.json.

The initial exploratory harness also failed because it tried to start a second room with no participants. That is an original-engine precondition, not a product defect. The fixture was corrected by admitting a participant before host start; four tier cases then passed and only the genuine retry defect remained. Both the initial and corrected raw receipts are preserved. An initial hypothesis that two saved fixtures overwrote each other was disproved by the original tests and the filename's random suffix; no fixture-collision defect is claimed.

## Saved-quiz licence acceptance

For each of 20, 50, 100 and 250 participants, the independent native suite verifies:

- A shared cap with two actual Socket.IO players and the remaining native simulated phone participants; the next participant is denied.
- Successful original host start through standby, opening and lobby.
- A fresh native room UUID for the same owned saved quiz, another accepted start and only one purchase.
- Server-side expiry denial for a new room and retained continuity for the already-started room.

Separate actual HTTP requests verify copied-quiz denial, foreign-tenant concealment, unassigned credit ownership, no duplicate licence binding to an already licensed quiz, simultaneous assignment to two owned quizzes, exactly one winning assignment, idempotent retry, transfer denial and the losing quiz's launch denial. The native accepted room retains the expected source quiz.

The existing managed-client test was strengthened from an outdated two-argument reservation expectation to asserting content owner, new room UUID and exact sourceQuizId, plus the native room's sourceQuizId. This repairs an obsolete expectation without weakening ownership or identity requirements.

### Reconciliation of live c926b82a

The concurrently deployed c926b82aa6415461307daa4ed15ee3177390e97c exempts pre-incident failed starts from the old finite game-consumption model. It still expects a later second start to be denied. That expectation conflicts with the latest saved-quiz policy and must not be copied into the new implementation.

The d062 saved-quiz implementation supersedes this mechanism: an affected unbound grant remains one explicitly assignable credit, after which that saved quiz can create fresh rooms repeatedly throughout its fixed validity period. Historical start rows do not consume the licence.

Four new durable tests recreate a pre-additive-column database with a paid zero-minute licence and a failed start at 2026-12-06T20:46:09Z, before the old 21:00Z incident baseline. They verify a full 30-day window from first migration activation, unassigned status, denial before explicit assignment, five repeated fresh room starts after assignment, unlimited call metering, denial for a different quiz, preserved purchases/financial facts/prior start, restart persistence, no extension after changing the duration setting, and exact expiry-boundary denial.

This preserves the customer-recovery intent of c926 without reintroducing the obsolete one-room rule. The historical commit remains available in Git; no history was rewritten. Actual customer-row reconciliation remains a distinct private production gate.

## Payment-provider assessment

The current implemented provider paths are Stripe, Creem and Paddle compatibility. The full billing suite was read against the stated business requirements and executed. It covers exact totals, currencies, product/mode drift, signed notifications, duplicate/out-of-order events, failed/expired checkouts, partial/full refunds, disputes, period compatibility, ownership, immutable financial facts and pending order bindings.

Stripe's four GBP tiers and selected-quiz intent binding have executed synthetic regressions. Creem's existing fixture verifies one configured USD product; it does not independently prove all four live product objects. The live public catalog advertises GBP 50/70/100/200 and USD 60.13/83.51/106.89/167.02, but an API response cannot prove a provider checkout settles those amounts.

The original unpaid lost-create-response investigation subsequently reproduced real recovery failures and was corrected in 2c10704c; see the checkout-recovery follow-up. The later storage and reconciliation starvation findings, plus bounded preparation work, are corrected in aaea2bef/c37debde and documented in checkout-followup. Their original failures remain in the evidence history. Authentic provider/browser acceptance remains separate.

### Open Stripe PR 19 provenance

PR head 2c291d46b51f4094027bdb61d0cebf2747637d71 is not an ancestor of d062. Its only non-ancestor commits are the merge itself and 11c4240bb75d351dd257a66262edda5adcb9d409, a pricing update.

The Stripe client, Stripe config and pricing-display tests are byte-identical to d062. Equivalent current price implementation is present through 7992ddfa and a8a0833d. The latest PR head already contains GBP 50/70/100/200; GBP 85/130 is older context. Current Stripe service code adds later Activity Intelligence and saved-quiz intent/fulfillment work.

The complete PR is not patch-identical because it contains a unique historical owner note. That note is preserved byte-for-byte in provenance/OWNER_OVERRIDE_20261201.md, with hashes and comparisons in provenance/stripe-pr19-comparison.json. It is historical evidence, not present authority to waive this task's stricter release gates. It explicitly authorizes no real-money charge. No blind merge, provider activation or price/config change was made.

## Physical phone acceptance

Read-only live inspection verified:

| Line          | Public DID       | Source                                      |
| ------------- | ---------------- | ------------------------------------------- |
| UK shared     | +44 330 613 1984 | Shared-line configuration and Yemot gateway |
| Israel shared | +972 77 226 3533 | Shared-line configuration and Yemot gateway |
| UK A&A        | +44 333 112 4923 | Live A&A SIP adapter DID                    |

The source shared-line language mapping is English for the UK shared number and Hebrew for the Israel number. The A&A audible language still needs observation/configuration-specific confirmation.

Legacy dial-target configuration remains restricted to one existing owner and two existing saved quizzes. In global PIN mode, the gateway deliberately sends the entered invite code, then the confirmed room ID, without the dialed-number routing selector. Root readback at 22:30:14Z verified global join enabled and no active-game or invite override in backend, gateway, adapter or proxy. Thus no configuration evidence currently establishes legacy pinning as a defect. This configuration readback cannot establish real-call acceptance; those physical-call tests were subsequently explicitly skipped by the user.

The user explicitly instructed “דלג על בדיקה זו ותעד בasana” in response to the proposed six-call pilot. Physical PSTN rows are NOT_RUN — skipped by the user. The former pilot remains an inactive reference in pstn-acceptance-runbook.md. No physical call, checkout charge or customer audio was generated, and no further PSTN authorization is requested.

## Coverage and release handling

scenarios.json contains 68 individually stated scenarios, currently 50 PASS at their named evidence layer, 6 BLOCKED and 12 NOT_RUN. This denominator counts scenario rows, not tests, assertions, provider products or calls. A source PASS never silently satisfies a production row.

Final acceptance is tracked against the integrated SHA, image and configuration. User-deferred PSTN remains an explicit scope exception with no success evidence; other open critical provider/browser gates remain distinct. Existing source simulation, even with successful mutation checks, cannot replace a real browser purchase journey, actual signed provider settlement, or physical PSTN audio/DTMF evidence.

The parent integrates a00fbcae, preserves concurrent development, runs the shared gates and controls any safe deployment. This lane has performed no deployment, migration against customer data, payment or call.
