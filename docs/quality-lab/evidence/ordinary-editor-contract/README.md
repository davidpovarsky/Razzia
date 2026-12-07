# Ordinary editor contract repair

Source review base: `05767166d471227ed00993e3cfde6569fb25a22b`. This lane changes only the editor test utility and its two assigned ordinary specs. The reviewed Studio V5 requirement is Asana task `1221110857236226`: advanced-only editing, preserved saved data and geometry, exact field focus, and the approved authoring controls.

## Why the old expectations fail

The historical c22 CI run reported 5 passed, 92 failed and 7 skipped across the ordinary suite. Its Scenario 2 reached the successful composite PUT and then failed the obsolete `/manager/config` navigation expectation. The attached raw excerpt retains that failure; `source-review.json` identifies the complete original log by path, byte count and SHA-256. These counts are historical suite outcomes, not 92 established product defects.

| Previous expectation                                    | Current original application contract                                               | Retained acceptance evidence                                                                             |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Save navigates to manager configuration                 | `use-composite-quizz-save.ts` updates the editor baseline and remains in the editor | Real POST200/201 or PUT200; success status; saved JSON content; explicit reopen or reload where required |
| Settings is a permanently mounted header tab            | `header-controls.tsx` mounts it under the native More menu                          | Original settings edits and exact two-session 409, Reload and Force Overwrite behavior                   |
| Advanced/Simple mode buttons select the editor          | Approved Studio V5 opens its advanced workspace directly                            | Timeline and Edit controls visible; both retired mode buttons absent                                     |
| Header toggle groups select card kinds                  | Embedded native `studio-card-type-select` owns the same 11 kinds                    | Exact option inventory plus actual keyboard selection and focus                                          |
| Separate media/settings panels expose question controls | The Edit panel uses native Advanced options and Add media details                   | Same timer, scoring, answer type, note, media upload and disk assertions                                 |
| Settings uses the old extension locale label            | Header uses the authored `tadazzSite` Game settings key                             | All eight original locale cases compare with the existing authored locale JSON                           |
| Exit returns to the old manager tabs                    | Original Exit opens `/studio/games`                                                 | Assert Exit route, then explicitly reopen the original manager library                                   |

## Scope and verification

All 11 editor tests and 7 browser scenarios retain their exact original identities. Test timeouts, skips and execution counts are unchanged. No application source, authentication fixture, global configuration, production data or live service is modified. Save does not receive a response stub. Existing delayed-sidecar setup, exact disk revision values, conflict choices, media associations and gameplay assertions are retained. Scenario 2 gains a real composite GET200/reload check of the same edited question and associated image.

At this commit only source formatting, diff validation and identity comparisons have completed. The attempted optional TypeScript transpile loader was unavailable in the installed native TypeScript package; this is not recorded as a typecheck pass. Browser execution is pending the shared host window. The planned four English cases are Scenario 2, Scenario 3, saves every question type and setting, and uses original Studio controls for every card kind, keyboard navigation and media. They must use the original `packages/e2e/playwright.config.ts`, one Chromium worker, zero retries, an isolated checkout/configuration, and the canonical PNG preflight.

The eight-locale runtime case also depends on the root-owned native `tadazzSite` resource registration fix. Product-owned geometry reset and opacity investigations remain separate. This evidence does not establish full ordinary-suite, release, production, restore, PSP or PSTN acceptance.
