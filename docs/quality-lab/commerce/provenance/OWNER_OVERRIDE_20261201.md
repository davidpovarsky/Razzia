# Owner instruction — 1 December 2026

In the same pricing chat, the owner explicitly approved proceeding, changed the
100-participant GBP price from £85 to £100 and the 250-participant price from
£130 to £200, and instructed immediate activation without waiting for general
release tests. Prices for 20 and 50 participants remain £50 and £70.

This is a task-specific owner override of the previously blocking general
operator/release gate. Existing failed results remain recorded; no passing
status is fabricated and no test assertion or CI requirement is modified.
The unrelated proposed E2E harness patch is unnecessary for this activation.

Run focused changed-price and payment-security checks, preserve Creem/Paddle,
existing data/credentials/orders/refunds, pin the actual deployed image, retain
rollback and verify the live public GBP catalog and unpaid hosted checkout.
Automatic tax collection remains disabled under the prior owner instruction.
No real-money charge is authorized.
