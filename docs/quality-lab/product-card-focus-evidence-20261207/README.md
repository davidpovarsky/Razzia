# Original editor focus and one-step history acceptance

## Result and exact candidate

Two reproduced editor defects are repaired in the owned product branch:

- 18c22fabb7790eaf3ec5ef828eaadff3bfa0ed0a preserves the original native card selector during a same-question Quiz/Poll change.
- 28e87f6b319c8b64cacb1a802f7373b104abcf89 prevents equivalent object-property ordering from creating an empty Undo transaction.

The final original application build is **28e87f6b**, with packages/web/dist/index.html SHA-256 f6a97982061ea158b25eef5c24c52b985a555db3d5fecb9aa03d5c5730a7e921. The full served HTML/JS/CSS hash list is served-build-sha256.json; it does not claim an exhaustive media inventory.

Actual Chromium and WebKit tablet-emulation executions both **PASS**: 8.2s and 16.2s respectively, completed **2026-12-07 02:01:07.744 UTC**. There were no retries, skipped cases or flaky outcomes. The original 90-second case limit and 20-second keyboard-focus assertion remained unchanged. The detailed commands, source and artifact identity, timestamps and source-clean check are in resolved-run.json.

These are two focused component executions. They do not replace the historical UI-fidelity 19 PASS / 3 FAIL result, the standard case ledger, final integrated-release acceptance or production verification. WebKit emulation is not a physical Safari/iPad test.

## First defect: native keyboard selection unmounted its own control

The independent ordinary editor test failed after focusing the original Screen type SELECT and pressing ArrowDown. A separate actual-browser probe on runtime build 8f722d5 reproduced the failure. Before the key, the original element was connected and focused. After the key changed Quiz to Poll, the old element had isConnected=false, the current selector was a different node, and document.activeElement was BODY. The unchanged 20-second focus assertion failed. See baseline-dom-identity.json, the original framework report and screenshots.

The source cause was the common mutation path calling replaceQuestions, which intentionally unmounts indexed controllers before paths shift. That is appropriate for structural operations, but Quiz/Poll conversion preserves both question IDs and array indexes. The temporary removal also removed the inspector and its native selector.

The repair uses the existing updateQuestion API only for that same-question conversion. The common extras/history transaction is retained. The other ten mutation call sites keep their array-replacement behavior. The caller review is mutation-callers-source-review.json; no global controller-unmount safeguard was removed and no programmatic refocus was added.

The maintained ordinary case is independently owned by the release-evidence lane. Commit 60991279c8f1506cc60f05c50a872cd276dd869d strengthens the same existing case with original-element connected/active assertions after both original ArrowDown/ArrowUp checks. Its identity, count and timeout are unchanged. This bundle's temporary diagnostic files were removed after execution and do not add cases to the standard ledger.

## Second defect: one Undo consumed an empty history entry

Acceptance continued beyond focus. On the first fixed build, native keyboard changes, real Save, both original GET endpoints, authored answers/IDs and full reload passed in Chromium. One-click Undo after changing the reloaded Poll back to Quiz then failed: the card remained Quiz. This failure is preserved in final-run.json and history-first-chromium-fixed-observation.json.

A bounded isolated diagnostic build logged only synthetic history snapshots. It recorded a real survey-to-quiz transaction, followed by a quiz-to-quiz transaction with identical semantic content and **zero differing value paths**. The difference was the insertion order of extras object fields. studioContent used ordinary JSON serialization while syncToExtras reconstructed the same fields in another order. Undo consumed that empty second entry. history-diagnostic-analysis.json retains this causal comparison. The diagnostic source was restored byte-for-byte before any accepted build; its artifact is explicitly diagnostic-only.

studio-snapshot.ts now compares object keys in stable order while retaining array order. The same comparison is used for content equality and changed-field restoration. This changes neither stored question data nor package/digest schemas. Its consumers are editor history and draft comparison, listed in history-content-consumers.txt.

Two independent semantic regressions require property-only permutations to remain no-ops and exactly one Undo to reverse one mode change after equivalent extras synchronization, with Redo and authored data preserved. Original code: **19 PASS / 2 FAIL**. Fixed code: **21 PASS**. Deliberately restoring the exact old codec in the isolated checkout again produced **19 PASS / 2 FAIL**; byte-exact restoration returned **21 PASS**. The failed assertions require semantic equality and one transaction, not implementation shape.

## Actual acceptance oracle

scenario-results.json records seven expectations separately for each engine. The original UI and server were used throughout, with one genuine isolated manager login and synthetic saved games:

1. Native ArrowDown, ArrowUp, ArrowDown retain focus without a corrective focus call.
2. The exact original SELECT remains connected and active through all three changes.
3. The authored correct second answer, answer strings, timing and neighboring multi-select question remain unchanged except the chosen mode.
4. Both saved question IDs and timeline identities are preserved.
5. Original Save returns HTTP 200; original base and extras GETs independently return HTTP 200; full reload restores Poll.
6. After the reloaded Poll becomes Quiz, one original More → Undo restores Poll and More → Redo restores Quiz.
7. A second original Save and both GETs preserve the Quiz and authored data; another full reload restores Quiz.

The observations are chromium-resolved-observation.json and webkit-ipad-resolved-observation.json. Browser reports and original logs remain available. The real responsive Edit drawer was opened before keyboard actions and after reload, and closed through its own control before header actions.

## Failed setup and verification attempts remain visible

The first expanded acceptance helper incorrectly expected base questions inside the extras-only endpoint. Both engines failed before navigation. It was corrected to fetch the actual /api/quizz/:id base separately; assertions were not weakened. The initial WebKit attempt also tried to focus a control inside its closed Edit drawer. Its original snapshot proves the missing precondition; subsequent execution uses the real drawer toggle. Both failures are retained separately from product failures.

Scoped typed lint exposed twenty pre-existing diagnostics in the touched context file, reproduced on the exact preimage. Mechanical braces, padding and destructuring repairs resolved them without disabling rules. The intermediate five remaining padding failures and the later one test-destructuring diagnostic are preserved. A Python runner syntax failure occurred before execution and is recorded rather than represented as a test result.

Final actual tsc --noEmit -p packages/web/tsconfig.app.json, 233-rule typed lint, formatting, owned-source diff check, original asset preflight and original Vite build all pass. The TypeScript result is for the app leaf, not the empty umbrella configuration. The asset gate covers the one identified canonical PNG only. Original Vite configuration warnings remain in the logs.

## Evidence handling and limits

The baseline screenshot, final Chromium focus screenshot and final WebKit reload screenshot were opened and visually reviewed. Chromium shows the original Poll selector focus ring. WebKit shows the original Edit drawer, Quiz selection and the authored second correct answer after reload.

The WebKit screenshot taken immediately after reload has a dark stage behind the open Edit drawer. This test did not await or assert native-preview readiness; it supplies no stage-visual-parity acceptance. That observation is retained explicitly rather than inferred away.

Original failure traces remain in private archives with SHA-256 manifests. Successful executions use the original retain-on-failure trace policy, so this bundle does not claim successful full traces or recordings. Public receipts were scanned for actual JWTs; no credentials are published. cleanup-receipt.json records closed owned ports, removed temporary specs and a clean tracked source tree. No production, customer, payment or PSTN changes occurred.

All results are bound to the source and artifacts recorded here. Final combined integration, the independently maintained ordinary editor case, the complete platform matrix and production release gates remain separate responsibilities.
