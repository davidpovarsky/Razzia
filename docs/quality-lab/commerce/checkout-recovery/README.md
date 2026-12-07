# TQL-02 follow-up: unpaid checkout recovery

## Result and evidence boundary

An independent real-HTTP reproduction found a persistent recovery defect in both active checkout implementations. If the provider request timed out before returning a transaction identifier, the same browser request was left pending forever. The browser intentionally retained the request identifier to avoid duplicate purchases, while reconciliation excluded intents without a transaction identifier.

The source correction persists the exact original provider request before the first POST, then safely reuses that request and purchase identity during a user retry or reconciliation. It does not clear the browser intent to create another purchase and does not grant a licence from an unverified redirect.

**Source delivery: `2c10704c129de5d826044da740d8de08135eaff4`. Final verification: 27/27 independent HTTP cases, 77/77 existing provider tests, socket TypeScript exit 0, and seven-file typed lint with 0 warnings/errors. Three deliberate faults were detected; byte-exact source restoration was followed by 27/27 passing HTTP cases.** All provider failures and provider responses in this follow-up are explicitly synthetic. The original Hono HTTP app, authentication, saved-quiz ownership checks, SQLite billing service, provider clients, signature verification, reconciliation and licence/financial-ledger code execute unchanged apart from the described source corrections. No authentic provider sandbox checkout, live payment, physical PSTN call or browser UI interaction is claimed by these receipts.

Authority and tracking: [TQL-02](https://app.asana.com/0/1219846276680200/1221203579997360), [saved-quiz business decision](https://app.asana.com/0/1219846276680200/1221203110143886). The isolated branch starts from commerce delivery `54869db2a45991d4c5ed76245006d6366bb0732c`. Before this follow-up, billing source, web source and billing routes were verified byte-equivalent to root candidate `518925cbb9165198918e9298c6b98d235093aca5`. Production and the parent worktree were not changed.

## Independently reproduced behavior

| Scenario                                                                       | Expected result                                              | Observed before correction                         |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------ | -------------------------------------------------- |
| Stripe timeout before provider accepts create                                  | Same browser request can recover one unpaid checkout         | Initial HTTP 502; retry HTTP 409 `checkoutPending` |
| Stripe creates checkout, response is lost                                      | Retry recovers the same checkout identity and original price | Initial HTTP 502; retry HTTP 409                   |
| Creem timeout before provider accepts create                                   | Same browser request can recover one unpaid checkout         | Initial HTTP 502; retry HTTP 409                   |
| Creem creates checkout, response is lost                                       | Retry recovers the same checkout identity and original price | Initial HTTP 502; retry HTTP 409                   |
| Browser loses the response after server stored the provider ID                 | Reuse known checkout without another POST                    | Passed for both providers                          |
| Provider later completes the purchase and sends duplicate signed notifications | Exactly one entitlement for the original saved quiz          | Passed for both providers                          |

The original eight-case receipt records **4 failures and 4 passing controls**. The refresh endpoint originally returned success while omitting these unbound intents. The initial reproduction used the actual `checkoutRequestId` function with isolated session storage to retain the same account/plan/currency/quiz request identity. It did not replace a failed request with a fresh ID.

The candidate was then challenged with adjacent cases before acceptance:

- A Stripe response referring to another valid checkout of the same tenant was accepted with HTTP 200 instead of being rejected. The correction now checks the requested intent explicitly before applying the existing session validation. Creem's existing explicit intent binding passed this control.
- A mutable Creem product price could change during a pre-create timeout. The first recovery candidate would still return a checkout URL; the focused test expected HTTP 503 before a second POST. This was a **regression risk in the new replay path**, caught and corrected before delivery. Recovery now checks the canonical product against the frozen original amount, currency, mode and one-time billing policy.

The adjacent receipt contains **2 failures, 1 passing control and 22 deliberately unselected cases**. Its compressed source diff is preserved with a decoded SHA-256, so the intermediate state is distinguishable from both the original branch and the final candidate.

## What changed

1. `billing_checkout_requests` is an additive table linked to the original billing intent. It records the provider request JSON, first-send time and provider scope. Scope includes provider/environment, Stripe account where applicable, and a credential fingerprint. No API key or customer payment data is stored.
2. The original billing intent, frozen plan, product/tax bindings and new request row commit in one local transaction before the first provider POST. Retries use exactly that request JSON. Stripe receives the original `Idempotency-Key`; Creem receives the original `request_id`.
3. Recovery requires the original provider scope and an age below 23 hours. This conservative application window stays inside Stripe's documented minimum 24-hour key retention. A negative clock age also fails closed. Creem's documentation describes request-ID idempotency but gives no retention SLA; the application cap does not establish an undocumented provider guarantee.
4. User retry and authenticated reconciliation now include unbound intents with a documented original request. After binding the returned ID, they read the canonical current checkout status. This detects a payment that completed while its webhook was delayed, even if a repeated POST returns a cached original unpaid response.
5. Reconciliation continues through independent checkouts when one cannot safely recover, then reports the unresolved error. It does not silently report success for an unbound legacy intent or prevent another valid paid purchase from reconciling.
6. Stripe checks that a submit response belongs to the exact requested intent. Creem revalidates its mutable product against the original frozen offer before a recovery POST. Existing owner, saved-quiz, product, mode, amount, tax, payment identity, URL, signature, refund and purchase-deduplication checks remain in force.

The two historical provider tests which asserted no replay now explicitly model a **legacy intent without a recorded original request**. They continue to assert the original safety behavior and signed-webhook recovery. New independent HTTP tests establish safe replay for documented new requests; the old assertions were not simply removed.

## Verification scope

The new HTTP suite covers both providers separately:

- Network failure before and after provider acceptance, with direct same-tab retry.
- Missing-ID recovery through authenticated sync.
- Browser-only response loss with no extra provider POST.
- Duplicate signed delayed settlement and correct saved-quiz entitlement.
- Process/service restart using the durable SQLite request, plus changes to the active catalog and Stripe tax policy.
- Three concurrent retries against an already-paid provider checkout before its webhook reaches the app; one provider checkout, one purchase and one correct licence.
- Rejection of changed plan or saved-quiz binding while a request is pending.
- Safe refusal at the 23-hour boundary, for undocumented legacy requests and changed credentials; later signed completion still recovers.
- Rejection of another valid checkout owned by the same tenant.
- Creem price drift before a retry can create a checkout.
- Partial reconciliation: an unsafe legacy request remains unresolved while another canonical paid checkout still grants its original quiz licence.

The focused failure fixture permits genuine loopback HTTP requests only. Every request to an external provider host is intercepted; all other external requests are rejected. Its provider idempotency model deliberately returns the **original cached creation response** for a repeated key. Canonical GET status can independently advance to paid. This matters because testing with a fresh paid POST response alone would miss the cached-response case.

The 27 HTTP cases focus on the `single-20` selected-quiz path. Existing Stripe/Creem tests preserve their broader four-tier and provider-validation scope. This follow-up does not replace the parent's complete integrated suites or the real-provider acceptance rows.

## Provider contract references

Primary documentation checked on 2026-12-06 UTC:

- [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests): same-key retries preserve the first started request's result and require matching parameters. Keys may be removed after at least 24 hours; reusing a pruned key can create a new operation. This is why an aged unknown intent is never blindly reposted.
- [Creem API reference: idempotency](https://docs.creem.io/skills/creem-api/REFERENCE): recommends the checkout request ID to avoid duplicate payment when retrying failed requests. The page does not specify retention or all concurrent/error cases.
- [Creem create checkout](https://docs.creem.io/api-reference/endpoint/create-checkout) and [get checkout](https://docs.creem.io/api-reference/endpoint/get-checkout): canonical retrieval requires a checkout ID. No undocumented request-ID lookup was added.

The synthetic tests prove the application behavior under these modeled contracts. Authentic sandbox acceptance of both providers, including repeated-key response semantics and Creem's actual retention behavior, remains a release gate.

## Remaining blockers and safe operation

**This is a bounded source correction, not unconditional recovery of every historical pending purchase.** An intent created before the request snapshot existed, a request at least 23 hours old, a changed provider credential/account/environment, a frozen product that no longer matches the provider, or a provider that keeps returning an error remains blocked. Its ledger is retained and signed settlement can still bind it safely. Do not delete the intent, change its request ID, reset completion, assign a synthetic licence, or repost it after a retention window just to obtain a green result.

For an unresolved legacy request, an authorized operator must use provider records to identify and validate the original checkout or confirm an appropriate terminal outcome. A read-only production aggregate of unbound intents is requested from the root owner to determine whether historical customer remediation is required. No customer IDs are needed in public evidence. This lane has not inspected or repaired live payment records.

The additive table requires no destructive migration. Rollback to the prior source leaves the table and original intent/financial history intact; older code simply ignores the additional table. Release remains conditional on the parent's backup, integrated gates and acceptance process. No deployment was performed by this agent.

## Original receipts and fault controls

The evidence directory preserves the original eight-case failure receipt, its exact compressed test/fixture sources, the intermediate adjacent-failure source diff, all candidate and final results, initial lint failures and their corrections, command timestamps, and the three deliberately failing mutation receipts. These are historical records; a failed intermediate check is not silently replaced with the final green result.

`run-negative-controls.py` requires an explicit environment flag and a separate `quality/*` worktree with clean committed mutation targets. It removes the requested-intent binding, frozen Creem price check, and replay-age limit one at a time. Each selected regression fails. A `finally` block restores the exact original bytes, checks their SHA-256 hashes, and runs the complete focused HTTP suite afterward. The parent owns broader integrated verification.

Mutation execution: `TQL_CHECKOUT_MUTATIONS=1 python3 docs/quality-lab/commerce/checkout-recovery/run-negative-controls.py`. Never run fault injection in production or a shared checkout.
