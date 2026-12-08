# Overlay opacity: valid zero preserved

## Outcome

The original inspector converted a requested 0% opacity to 100%, then persisted
opacity 1 in the actual saved game. An isolated original-browser reproduction
on compiled f762 established this through native input, real Save and
authenticated GET. The original failed assertion, screenshot and private trace
are retained; customer data and production were not used.

Source fix 8f722d506229a0f3cc774ea119f0439de54dd135 uses the numeric input's
valueAsNumber, treats nonfinite input as the existing 100% default, bounds valid
values to 0–100, and retains the prior two-decimal opacity precision. Zero is
therefore valid rather than a missing-value signal. A bounded search of analogous
number-input fallback patterns found eight remaining matches: the valid-zero
fields already fall back to 0; the other fields have positive minimums. This is
not a claim to have inventoried every numeric control in the platform.

## Verification

Nine boundary tests PASS, covering zero, ordinary/max values, both range bounds,
fractional precision, NaN/empty-number semantics and both infinities. Restoring
the old falsy fallback in an isolated helper produced 7 PASS / 2 FAIL, including the
actual zero defect (expected 0, received 1). Exact source restoration returned the
same nine tests to PASS. Typed lint 233 rules, formatting, source diff check and
the actual web app TypeScript leaf all PASS. The TypeScript command was
`node node_modules/typescript/bin/tsc --noEmit -p packages/web/tsconfig.app.json`;
no claim is made from the empty root web tsconfig wrapper.

The first expanded native browser run on 8f had 2 FAIL, preserved. It incorrectly
expected a selected hidden editor layer to have CSS opacity 0. The original editor
intentionally shows selected hidden layers as a 35% ghost so they can be edited.
QA-only follow-up bd8b3867f081068ed699036e653825db0665d270 uses a genuine canvas
background click to deselect before checking transparency, both before Save and
after reload. No renderer behavior or timeout was changed to satisfy that check.

The final two executions both PASS: Chromium 17.0 s and WebKit 34.3 s, original 90 s
case limit, one worker, GAME_SPEED=1, no skips/retries. Each exercises empty input
returning the existing 100% default,0%→real Save/GET→full reload→unselected opacity 0,
then70%→Save/GET→reload. The original(.37,.62) position, rotation15 and width42
remain intact, and the earlier no-reposition controls continue to be checked.
Runtime build 8f, case source bd8; index SHA256
886d8f30ebf07b4d1375f7c71247dd06015a52f5c17c2cbbda28d58b877871c6. The source
remained unchanged and tracked diff empty at completion 01:31:28 UTC.

## Evidence boundary

This is a two-engine focused follow-up of the existing overlay case; case
identity/count and original 22-case UI-fidelity history are unchanged. It is not
a new complete UI22 run, physical Safari/iPad result or production acceptance.
The preceding ed71 evidence bundle remains immutable. Original raw traces stay
private under /mnt/development/qa-evidence/tadazz-product-20261207; the committed
receipts contain their paths and hashes, not session credentials.
