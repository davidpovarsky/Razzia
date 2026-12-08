# Scoped braces repair: 19 runtime and UI modules

## Outcome

Source commit `7234f87846cd17cf32faa0742bbc3c546d1dc045`, based on `c3f96a548cab17daa47d6186ab2651ea4178a1f4`, adds braces to 72 existing statement bodies across the approved 19 files. Every file passes the independent AST, control-flow and exact expected JavaScript checks. Both actual project type checks pass after restoration of one omitted original source file.

The configured scoped lint still **fails**: 120 diagnostics became 48, comprising the same 48 unrelated diagnostic identities and multiplicities. All 72 `eslint(curly)` findings are removed; no padding finding is introduced. This is a bounded source repair, not global lint or release acceptance.

The two library files `public-demo-catalogue.ts` and `family-mixup.ts` remain byte-identical because another lane owns the live preview investigation. No application build, browser, load, provider or production operation was performed.

## Executed gates

| Gate | Actual result | Evidence boundary |
| --- | --- | --- |
| Original configured lint before changes | FAIL: 120 diagnostics, 72 curly and 48 other | 19 files; all 233 repository rules retained |
| Braces insertion and semantic verification | PASS: 19 files / 72 bodies | No skipped target; unsafe lexical declarations rejected |
| Deliberate semantic controls | Rejected all three faults | Real edited-file token, wrong else association and unsafe declaration |
| Original configured lint after changes | FAIL: 48 unchanged other diagnostics | Curly 72→0; padding remains 0; no added or removed other identity |
| Original Prettier on all 19 | PASS | Existing format configuration |
| Initial actual extensions type check | FAIL: TS2307 | Original source missing from isolated materialization |
| Exact source recovery | 509 original bytes restored | Existing tracked blob, matching Root bytes |
| Actual extensions type follow-up | PASS | extensions/tsconfig.json; TypeScript 7.0.2 |
| Actual web app type follow-up | PASS | packages/web/tsconfig.app.json; TypeScript 7.0.2 |
| Source commit custody | PASS | Exactly 19 approved files and exact c3 parent |

Baseline ended at 13:10:04.643688 UTC on 7 December 2026. The first pipeline ended at 13:12:31.198533 UTC with its actual type failure. The separate type-only recovery ended at 13:16:03.668424 UTC; source commit custody ended at 13:18:15.774614 UTC. No earlier failure was rewritten as a pass.

## Independent behavior-preservation proof

The reused verifier matches fresh lint spans to exact statement bodies in the original TypeScript AST. It rejects function declarations, class declarations and block-scoped declarations where a new block could alter scope or Annex B behavior. Only approved body boundaries receive braces, then the original formatter runs.

For each file, an independent transformation builds the original AST with precisely those permitted wrapper blocks. Nonbrace, nonwhitespace source content must remain identical; actual AST token structure and emitted JavaScript must equal that expected wrapped tree. This preserves else attachment and the original branches and loop bodies.

**Raw unwrapped original JavaScript and edited JavaScript are not claimed to be byte-identical.** The exact equality oracle is the original AST with only approved wrappers versus the actual edit. TypeScript 5.9.3 provides this per-file AST/transpile guard; actual project checks separately use TypeScript 7.0.2.

The original helper's proof logic is unchanged. Its only adaptation adds `maintenance.auto=false` and `GIT_NO_LAZY_FETCH=1` to Git reads, alongside `gc.auto=0`. Both helper hashes, exact commands, source hashes and per-file expected/actual output hashes are retained.

The controls demonstrate that the guard rejects meaningful faults:

- A boolean return token in the real edited `EditableElementsPanel.tsx` is flipped in memory. AST and JavaScript equality both fail.
- Wrong else attachment preserves all nonbrace/nonwhitespace characters but fails both guards. Original and good-braces truth tables are `[3, 3, 2, 1]`; the faulty table is `[2, 2, 3, 1]`.
- A function declaration beneath an unbraced if is rejected before editing.

These are transformation controls, not native browser, game, financial or production acceptance.

## Preserved failures and recovery

A first branch checkout exceeded a five-second setup bound before code changes or lint ran. HEAD and the previous branch remained intact, but the checkout materialized 4,745 original tracked files totaling 611,780,091 bytes from resident objects. Those copies and the original index are retained. Shared sparse configuration was not changed.

The isolated branch was prepared using its own ref/index against exact c3, verifying all 19 files, both held files, configuration and seven known parent differences. A full status command exceeded a separate ten-second setup bound; a completed full status is not claimed. The exact index/tree check and explicit hashes passed, and commit custody confirms only the 19 approved paths. Empty interrupted locks were recovered only after owner-process absence was verified.

The first actual extensions type check failed because `packages/web/vite/private-media.ts` was absent. Exact resident tracked 509-byte source was restored, SHA256 `bc1d6dde4bf4cd6954e7fbae6395daae8894bd63947ac312f2336acca766bf76`. The first failure stays in its original receipt. Only the two actual project type gates were then run; both passed with the source patch, held files, configuration and project files unchanged. No lint, proof, runtime or whole-suite repetition replaced the failed receipt.

## Authenticated original global lint census

The reviewed original failure is source `de42bf14be539c91be343fdeb8ac9dd1f2ef8907`, run `47813150724`, job `146608487211`. Root-check artifact `16057315766` was recovered once through the unchanged approved helper: GitHub digest, sealed archive integrity and all six original file hashes verified. Only the original 1,684,277-byte lint log was extracted. There was no second download or decryption.

The raw log contains **6,506 errors and 49 warnings across 349 paths and 76 exact rule IDs**. The census includes every rule/path count. Largest original groups: padding 1,863; curly 926; prefer-template 699; unsafe-member-access 595; unsafe-assignment 354. These are de42 counts, not an invented current total obtained by subtraction.

An initial full-message cross-check failed and is retained. Exactly one rendered GitHub diagnostic was truncated: the TS2353 message in `extensions/qa/approved-themes/renderer-fixture.tsx` has 10,648 original characters and 4,037 rendered characters, an exact strict prefix. All other 6,554 full messages and all 6,555 location/severity identities match. The safe census includes counts and hashes for this difference, not the raw diagnostic payload.

## Evidence and limits

`result.json` contains commands, source hashes, proof outputs, controls, type receipts and the exact 48 remaining findings by rule and path. `original-lint-rule-path-census.json` projects the authenticated global census. `private-evidence-manifest.json` records original paths, sizes and hashes without publishing raw logs or Git indices.

The disk reserve was 768 MiB before new writes; source commit completion recorded 1,397,882,880 free bytes. Earlier external disk changes remain unattributed. All owned gate/compiler groups were absent at release. No server was started.

Overall lint remains open. The 48 scoped residual findings and the preserved original global failure require their own reviewed corrections. No production, payment, telephony, browser, capacity or broad regression conclusion follows from this batch.
