# Tadazz Quality Lab — product, editor, library, themes and locale handoff

## Result and scope

The product lane supplies source repairs, reusable real-browser tests and original evidence on branch `quality/tql-product-20261207`, based on `d062464226c000fcd6b114ed22d8ea0014643f0d`. This is a partial, bounded acceptance report for TQL-01, TQL-05, TQL-06, TQL-09 and TQL-10. The five tasks remain open. No production release or final acceptance is claimed.

The scenario registry contains **49 rows: 43 PASS, 2 FAIL, 2 BLOCKED and 2 NOT_RUN**. These counts describe the listed scenarios only. They do not represent complete platform coverage. The root registry separately records the untested theme-by-scene combinations and other platform areas.

| Area                    | Independently observed                                                                                                                                                                       | Remaining limit                                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts                | Real signup, verification through an isolated email trap and login to Studio                                                                                                                 | Password reset, OAuth, revocation, tenant isolation, deletion and invitations were not exercised                                             |
| Editor                  | The selected second question appears in the edit panel and native canvas; editing question and answer saves with HTTP 200; reload preserves the edit and leaves the first question unchanged | Other question types, import/export, undo/redo, stale saves and network recovery were not covered                                            |
| Public library          | All 11 published sources open the original native renderer and reach their first authored question in Chromium; visible images decode; Close works                                           | Complete rounds, template installation, account copy and full playback were not accepted                                                     |
| Filters and locales     | 26 of 27 locale/viewport combinations passed the documented layout and keyboard assertions                                                                                                   | Spanish at 1440 pixels failed the 5-second gallery readiness wait twice; final mobile navigation patch still needs integrated browser retest |
| Browser compatibility   | WebKit eventually displayed the real Big 12 native preview at 20.423 seconds                                                                                                                 | Earlier 15-second waits failed; this is Linux WebKit, not physical Safari or iOS                                                             |
| Known-fault sensitivity | Blocking both native-CSS delivery paths causes the normal native-ready assertion to fail and exposes the error/retry UI                                                                      | Removing the fault and pressing Try again did not meet the 15-second native-ready assertion                                                  |
| Original approved art   | Existing source and original product requirements were inspected                                                                                                                             | Exact School Files artwork and four requested Creating Worlds images were not recovered or approved                                          |

## Source repairs and ownership

### Existing celebration repair reused with provenance

The existing repair `afb206923b546701d3c4798f03c1fc2a9106f523` was transferred from the final-polish worktree using its exact binary patch. It repairs celebration preview rendering, restores editable photo-dependent questions and adds the associated example media. Its original generated application-preview manifest was deliberately excluded. This is preserved work by the prior owner; it is not newly authored in this audit.

The original native preview was built for testing in this isolated tree. The generated source manifest was then restored to the base version so the integrator can build and pin the final combined source exactly once. The manifest that actually supplied the browser test is archived in `product-evidence-20261207/candidate-preview-manifest-tested.json`.

### Existing filter and responsive-navigation patch preserved

Three dirty files were copied only after confirming their source preimages: `ReadyMadeGames.tsx`, `catalogue.css` and `marketing-layout.css`. A separate exact two-line patch adds the mobile login/signup classes in `MarketingSite.tsx`; whole-file copying was refused because the current integration file differs from the source owner's HEAD.

These changes retain the source owner's pill-shaped filters, equal-height controls, in-flow expanded fields, aria relationships, Escape handling and responsive navigation. The original dirty design worktree was not modified. Raw patch, hashes and transfer mode are recorded in `product-provenance.json` and `product-evidence-20261207/reused-owner-dirty.patch`.

### Independent owner-copy repair

The acceptance oracle is the latest library requirement in Asana task **1221203291260953**, rather than the implementation's previous text. The Birthday Spotlight catalogue description now uses:

> Celebrate someone special with childhood photos, funny memories and a personalised birthday tribute.

The library item with stable ID `classroom` now uses the approved title **School Files** and description:

> An interactive classroom quiz covering maths, English and science.

Explicit translations were added across the nine site languages. The duplicate Hebrew refinement entry was removed when its key was promoted into the complete dictionaries. The new `product-release-copy.test.ts` failed all 11 expectations before the fix and passed afterward. This repairs catalogue metadata and translations; it does not claim to repair or approve embedded artwork. The native school's opening still contains the historical `Class Files` special case and should be reconciled against the approved original in the remaining fidelity work.

### Native error locale repair and durable catalogue invariant

The baseline locale checks identified two actual missing error keys: `errors.extensions.fileTooLarge` and `errors.extensions.duplicatePhoneInRoster`. Both messages existed under the roster namespace but were missing where the API/UI request them. The additive host locale map now supplies the existing translated meanings for all nine site languages. No upstream locale file or API schema was changed.

The demo catalogue tests assumed an obsolete fixed list of 19 registered themes although the current registry contains 36 versions. They now independently snapshot the complete registry before exercising the API and assert the registry remains unchanged after reads, version resolution and denied mutation. Authentication, not-found, cache-policy and exact-version assertions remain intact. This preserves the actual contract without freezing an obsolete registry size.

## Revision and environment boundaries

The browser candidate uses base `d062464226c000fcd6b114ed22d8ea0014643f0d` plus the reused celebration repair and the initial three filter/CSS files. Later source-only copy, error-locale and two-line navigation changes were checked by source tests and type/style checks, and require the integrator's final build and focused browser retest.

Tested renderer:

| Asset        |     Bytes | SHA-256                                                            |
| ------------ | --------: | ------------------------------------------------------------------ |
| renderer.mjs | 3,365,114 | `21c01f2250ce9356935af55818c18808664fab9b3ca6349c8592ad7034f4127e` |
| renderer.css |   501,728 | `fc6ea8fb3e46b18242a94034dbf6d510b620bff153b889bb111d8b2cf9a318d6` |

The tests use the real repository application, API and native renderer, served on isolated loopback ports 39521 and 39522. Account data resides only in this worktree's `extensions/.site-test-config`. The existing QA server traps outbound verification email locally and blocks other outbound fetches. No real customer record, payment or telephone call was created.

The earlier public-production Big 12 failure was observed against live revision `5de760457d11306f061e50bdb063552e6d3a01ab`. A parallel billing deployment later moved production to `c926b82aa6415461307daa4ed15ee3177390e97c`; this report does not relabel the older observation as a new live test. Production still requires independent acceptance after integration.

## Evidence and failed attempts

The canonical browser result files are:

- `public-preview-v2/public-preview-results.json`: 11 first-question native preview PASS results with payload hashes, revisions and screenshots.
- `editor-results.json`: 4 PASS checks; no page errors; isolated API save HTTP 200 and persisted payload verification.
- `library-layout/results.json`: 26 PASS and 1 FAIL; repeat failure preserved in `library-layout-es1440-repeat/results.json`.
- `webkit-diagnostic.json`: measured native-ready latency of 20.423 seconds and real network timing; earlier timeouts retained in `public-preview-webkit/`.
- `preview-mutation-results.json`: successful known-missing-CSS detection, followed by failed 15-second retry recovery.

The first editor and preview runs contained stale test selectors and fixture assumptions. Their raw logs and screenshots are retained under `initial-`, `second-`, `third-`, `fourth-` and `fifth-` prefixes. Those harness failures are not presented as application defects. The mutation's first draft intercepted only the static fallback; the corrected test intercepts both the API and static CSS routes and records exactly two intercepted requests.

The final mutation recovery and Spanish-gallery timeouts remain FAIL. Shared-host instability and eventual rendering are observations; they are not proof of a product root cause, a recovery guarantee or an approved performance target. The 5-second and 15-second waits are test harness bounds, not invented business SLAs.

The optional `/branding/theme.json` 404 and isolated `/api/review-environment` 404 responses are retained in their logs. They were not treated as explanations for the native-renderer issue without evidence.

## Verification results

| Check                                        | Outcome                             | Receipt                                       |
| -------------------------------------------- | ----------------------------------- | --------------------------------------------- |
| Owner-copy regression before repair          | 11 FAIL, expected negative baseline | `copy-before.log`                             |
| Focused source suite after repair            | 62 PASS                             | `focused-tests-fixed.log`                     |
| Native locale and catalogue suite            | 31 PASS                             | `native-locales-and-catalog-fixed.log`        |
| Extensions TypeScript                        | exit 0, 33.176 seconds              | `typecheck-final.json`, `typecheck-final.log` |
| Scoped UI design, token and catalogue guards | all three PASS                      | `ui-checks.json` and corresponding logs       |
| Final source/harness formatting              | exit 0                              | `format.log`, `format-harness.log`            |
| Known missing-CSS mutation                   | detection PASS; recovery FAIL       | `preview-mutation-results.json`               |

The earlier duplicate Hebrew-key failure and native missing-key failures remain available in `focused-tests.log` and `native-locales-before.log`. Test counts are not substituted for product acceptance.

## Remaining fidelity and coverage gaps

The latest requirement demands the original School Files design and four original Creating Worlds images for Story Builder. No attachments were returned by the three queried requirement/source tasks. The checked repository file `extensions/src/presentation/tadazz-v4/reference-story/assets.ts` declares a background, logo and two music tracks. Its README explicitly states that five sample choice images are not shipped. This cannot establish the identity or approval of the four requested images. No invented substitute was generated.

The historical Creating Worlds owner task **1220324252422339** was confirmed complete after earlier review; it was not reopened. The current public Story Builder factory still introduces story-assembly and story-live scenes, whereas that original game requirement removed those scene groups. This is an unresolved public-template fidelity gap and should not be represented as evidence that the already approved original game engine is broken.

Some public covers still need review against the approved static 16:9 artwork requirement, including Birthday Spotlight. Family Mix-Up, Classic, Royal and Sports descriptions, personalisation labelling, all native scenes and audio listening were not fully accepted by this lane. Source privacy tests remain useful, but they do not replace a complete independent multi-tenant library/installation journey.

Current inventory is preserved in `theme-inventory.json`: 36 registered theme versions, 29 theme families, 15 presentation slots and 16 audio event names. All 540 theme-version/slot combinations belong in the root coverage registry; the opening/first-question smoke is not full coverage. The published library IDs are great-guessoff, story, family-mixup, perfect-pair, birthday-spotlight, through-the-years, the-big-12, classroom, number-quest, time-travellers and around-the-world. The site language list in `extensions/src/site/locales/index.ts` is en, fr, de, es, it, ja, tr, vi and he.

## Preservation of open PR 4

PR 4 head `2fe1bc99eedd740652b1d40083229df90103b2f5` is not an ancestor of the base. The native V4 implementation `f498612f`, balanced-layout merge `0c0846f06b1249d9ac2b51df4a21f9c614b211ce`, later reveal repair `3d81fb60` and pin update `ad807363` are ancestors. The original native component remains wired into MarketingSite.

The head's two touched files evolve in the base: the smoke script has 12 additions and 10 deletions, consisting of formatting and equivalent syntax changes, while the CSS has 23 additions and 429 deletions after successor work. The exact comparison is preserved in `pr4-successor-provenance.json` and `pr4-smoke-successor.diff`. This supports classification as preserved successor work, not justification to blindly merge the stale branch. It is not fresh acceptance of every historical CTA and result-layout assertion. PR 4 remains untouched.

## Handoff and release gates

Merge only the scoped source/evidence commit and preserve other owners' worktrees. Rebuild the application-preview manifest from the final integrated source and run a focused acceptance check against that exact build. Retain the two FAIL results until they are independently resolved or precisely classified. Recover and establish provenance for the approved original art before claiming fidelity acceptance. Continue the root lifecycle, commerce, telephony, load and deployment gates independently.

No production deployment is authorized by this report alone, and none was performed by this lane.
