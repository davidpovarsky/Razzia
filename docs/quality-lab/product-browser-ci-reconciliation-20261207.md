# Original browser CI reconciliation — 7 December 2026

## Recorded outcome

This report covers isolated tests using the original Tadazz UI, Hono server,
Socket.IO transport and native renderers. It does not establish production
acceptance or a physical Safari/iPad result.

| Run                                                 | Exact source                                                                          | Recorded result                                                              |
| --------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Original answers-only normal-speed suite            | fc8731a87d98613bca95a39ed62d09ed27c40af0                                              | 5 PASS / 2 FAIL out of 7                                                     |
| Focused answers-only follow-up                      | ee1fb6bf829569fa15550fec900706393e37c73e                                              | The two failed cases PASS                                                    |
| Original UI-fidelity suite                          | ee1fb6bf829569fa15550fec900706393e37c73e                                              | 19 PASS / 3 FAIL out of 22                                                   |
| Actual residual Reset to Center reproduction        | 6ed55fe56156e053c5d9d7b411e4169a82e3d644, prior compiled app                          | FAIL: real saved position changed from (.37, .62) to (.5, .5)                |
| Deliberately restored Reset-control source mutation | a33245dbb7f09a4bc3242d86ca22323f2facbe32 plus exact removed control; f762 case source | DETECTED: native browser oracle fails on the restored authoring control      |
| Fixed Chromium overlay                              | f762eb0109d4074e4e94620d27b9161f30560ff6                                              | PASS, 15.725 s                                                               |
| Fixed WebKit Classic operator                       | f762eb0109d4074e4e94620d27b9161f30560ff6                                              | PASS, 51.121 s                                                               |
| Fixed WebKit overlay                                | f762eb0109d4074e4e94620d27b9161f30560ff6                                              | PASS, 24.920 s                                                               |
| Original background preflight controls              | 6ed55fe56156e053c5d9d7b411e4169a82e3d644                                              | Four fixture tests PASS; actual missing source file correctly fails the gate |
| Focused renderer capability tests                   | a33245dbb7f09a4bc3242d86ca22323f2facbe32                                              | 3 PASS                                                                       |
| Cleanup/theme dedicated suite                       | Current repaired source                                                               | NOT_RUN in this evidence bundle                                              |
| Next-native dedicated pair                          | Current repaired source                                                               | NOT_RUN in this evidence bundle                                              |

These follow-ups are not new complete runs of the seven-case or 22-case suites.
Their historical final framework results are retained. No failed result is
replaced by a later count from another revision.

The final focused UI runs use one worker, real browsers, GAME_SPEED=1, the
original 90-second case limit and 15-second expectation limit. They contain no
skips or retries. The final framework reports record three successful executions.
The original discovery still contains 22 executions after the explicit approved
case-title migration described below.

The earlier compiled entry-point SHA256 is
28f87eb1c863d526fe09dc39f5d88011893b31adcc3549e885b393a70399f2ec.
The fixed ordinary application's entry-point SHA256 is
7ed51c11ec39196960ff0cc2e17ed9513a22f2024e5b5610bde0644e904bfcbb.
All final focused runs ended by 2026-12-07 01:16:04 UTC with the exact f762 source
still checked out and no tracked source differences.

## QA repairs grounded in the original UI

The host toolbar and the public lobby intentionally show separate room PINs.
The shared helper now identifies the PIN inside the original host toolbar and
requires exactly six digits. The Classic scenario also compares it with the
PIN actually issued by the API.

The two-second question phase was previously observed through sequential browser
calls. Original wire evidence measured the expected duration, while the final
text lookup started after that phase ended. The repaired observation atomically
requires exactly one round in the original question phase, exactly one heading
and the exact authored text. Existing heading-node continuity checks and the
1,950 ms lower bound remain mandatory.

The long-text reader now identifies the terminal descendant text node inside
StageFitText. It retains full-text equality, real overflow, wheel and keyboard
Home/PageDown/End behavior, terminal Range geometry, stable authoritative state,
accepted score and manager-only explanation checks. The earlier direct
firstChild assumption was incompatible with the original span.

The genuine legacy-manager session fixture originates in root commit
701098f6c3807a31ff3e25005e4176778dfd06bd. It performs one real login for each
isolated runtime. The scenario files reuse that verified token. The production
attempt limit and the actual UI authentication scenarios remain intact.

Studio scenarios follow the original More menu, user-opened Advanced options
and native screen-type select. Save is checked through its real durable PUT 200,
persisted data and current editor route. The old redirect expectation is removed.

The host-button radius comes from the independently archived TDS 1.0 token:
999 px. The picture-quiz case checks authored correct/wrong verdicts, decoded
original images and captions; its former wrapper marker belonged to the survey
branch. The QR case explicitly enables web joining for its synthetic show and
verifies the API-issued PIN URL in both original QR sizes.

The fc873/ee1 QA repairs preserve their original case identities and time limits.
Typed lint, formatting and scoped diff checks passed. Initial errors and their
corrections remain in the evidence.

## Original normal-speed follow-up

Both authored questions completed in the enabled answers-only case. In the long
Classic case, the accepted correct answer produced 986 points and rank 1. Both
text regions reached their real ends using wheel and keyboard input. The
terminal text Range was fully inside each original visible region. The question
identity, sequence 17, epoch 1 and responses phase remained unchanged. Private
explanation text stayed absent from participant and public-display content and
wire observations.

The two resulting screenshots were viewed directly. They do not imply that all
long text fits simultaneously. The image-question fixture is deliberately a
one-pixel embedded PNG: this case verifies reader controls and privacy, not
photographic fidelity.

The original full run remains 5 PASS / 2 FAIL. Its two corrected follow-ups are
separately recorded as 2 PASS.

## UI-fidelity failures and original product authority

The original UI22 run ended with 19 PASS / 3 FAIL and no skipped or flaky cases.

Chromium's old overlay case matched both the actual editable overlay and a
disabled timeline thumbnail. The new locator scopes the original editing stage,
then the exact overlay, without selecting an arbitrary first match.

WebKit's old overlay case expected X/Y inputs and keyboard movement. The actual
user approval in [Asana task 1221110857236226](https://app.asana.com/0/1219846276680200/1221110857236226),
item 7, dated 2 December 2026 at 22:42 Israel time, explicitly removes stage
repositioning through drag, arrow keys, inspector position controls and hidden
shortcuts. It preserves existing saved geometry, selection, text/style edits and
timeline ordering. The linked implementation is
f1880b090ce73c616f505fc50a9be09562b78531. Complete retrieved notes and comments
are frozen in studio-v5-geometry-authority.json; its hash and the old/new title
mapping are recorded in overlay-repair/case-identity-migration.json.

The WebKit Classic operator case exhausted its overall 90-second budget. Its
final voting poll began only about 10 ms before the deadline. That failure does
not prove incorrect voting state, nor does the sampled shared-host load prove
causation. The final framework failure, trace and load samples are preserved.
On the fixed candidate it completed in 51.121 seconds under the unchanged limit.

The full original UI22 output was archived privately before any rerun: 37 files,
with exact hashes. A resource-context correction also records that our two
earlier runners did not overlap: the focused answers-only run ended at 00:39:05
UTC and UI22 began at 00:39:18 UTC. Other observed host activity is separately
documented without a causal performance claim.

## Reproduced product defect: residual Reset to Center

The approved no-movement contract exposed a genuine remaining authoring path.
The original editor still offered Reset to Center. In a real browser, a synthetic
overlay initially rendered at 37%/62% with rotation 15 degrees. Clicking that
control moved it to 50%/50% and rotation 0. Real Save returned 200, and an
independent authenticated GET returned the altered saved position.

The screenshot was inspected directly. An earlier diagnostic fixture incorrectly
expected POST 200 when the native creation API correctly returned 201; that
attempt did not reach the editor and is retained as a fixture failure.

Source repair a33245dbb7f09a4bc3242d86ca22323f2facbe32 removes the residual
position-changing control. Optional movement callbacks and the source affordance
now depend on the renderer's explicit position-editing capability. Native Studio
does not supply that capability. Existing saved geometry and compatible renderer
callers remain supported. Layer ordering, timeline ordering and background-style
controls were reviewed separately and retained.

The selected browser cursor in the baseline was already pointer; the stale
cursor-move source class is not presented as an independently reproduced visible
cursor defect.

Three focused renderer tests pass, covering both overlay planes without a
position capability and the retained explicit compatibility capability. Web and
extensions TypeScript checks pass. Typed lint reports zero errors and warnings.
An initial SSR assertion assumed unpadded percentage serialization; its precise
numeric meaning is now checked without depending on decimal padding. The initial
unit output and style diagnostics are preserved.

## Maintained browser regression and deliberate source fault

The former movement case is explicitly migrated to:

> native overlays preserve saved geometry while allowing selection, style edits and saving

It remains one logical case in each of the same two engines. The old requirement
is not retroactively declared successful. Root owns the corresponding central
identity-ledger migration.

The fixture starts at (.37, .62), width 28 and rotation 15. The scenario checks
that arrow keys and a pointer drag do not alter geometry; then selects the native
overlay using Enter, edits its label, width to 42 and opacity to 70%, checks the
removed position controls are absent, performs real Save/GET, and reloads the
editor. Position and rotation remain unchanged. Three isolated serialized
position mutations reject movement, silent recentering and missing geometry.

Pointer release on the canvas background intentionally clears selection in the
original component. QA follow-up f762eb0109d4074e4e94620d27b9161f30560ff6
therefore selects the original overlay again with Enter before requiring its
selection/style controls. It retains the unchanged-position assertion immediately
after the drag. No timeout or position assertion is weakened.

For the stronger negative control, the exact removed Reset button and its actual
position/rotation handler were restored in isolated native source, then built.
The source was restored byte-for-byte immediately afterward. The maintained
Chromium case failed specifically on the restored Reset control: expected zero
matching controls, observed one. This is an actual native-app source mutation,
not a fabricated page or a simulated success.

Two earlier mutation attempts remain unaccepted: the first selected zero tests
because a short title was incorrectly anchored against Playwright's full title;
the second stopped at the selection precondition. Only the final targeted failure
is recorded as detection.

The fixed ordinary build then passed all three focused executions. The two
overlay screenshots and the WebKit Classic projector screenshot were viewed
directly. The projector capture shows an intermediate animated percentage; it
is not used as a final tally oracle. The noncentral overlay deliberately retains
its stored geometry after a size change; these screenshots do not establish
all-artwork clipping or every theme's visual parity.

## Original background preflight

The inherited sparse checkout omitted the tracked
extensions/assets/tadazz-question-background.png. Vite completed with a warning
and retained a runtime URL fallback. This was checkout incompleteness, not a
repository deletion. Earlier functional receipts therefore do not establish
complete legacy-backdrop or authentication-art parity.

Commit 6ed55fe56156e053c5d9d7b411e4169a82e3d644 adds a narrow preflight.
The actual missing-file execution exits 1. Four isolated fixture tests verify
canonical bytes pass, missing bytes fail, same-length corruption fails by hash,
and truncation fails.

The canonical file has 1,610,338 bytes, SHA256
fb3dba4bc8587abf8e10165f02191c649610923f4c6bc8625218065965c3a31c and git blob
de0b2f73f4af797c4d3a0a6bca5170cd6c4206fc. Exact HEAD bytes were materialized;
the owned sparse patterns now retain this one file across checkout operations.
The fixed built artifact assets/tadazz-question-background-BnsH8I8M.png has those
exact bytes and hash.

This guard covers one registered asset. Its reports explicitly decline a complete
platform asset inventory, visual parity or production acceptance claim. Root's
historical checkout also lacked the PNG before its later materialization; its
current presence cannot expand the prior 18-template browser evidence. Those
18 journeys retain only their recorded oracles, not an added full-backdrop claim.

## Evidence and remaining coverage

Raw final Playwright reports, logs, original source preimages, API observations,
screenshots, source verification and hashes are in
product-pin-helper-evidence-20261207. Credentials and full traces remain in
the private /mnt/development/qa-evidence/tadazz-product-20261207 archive; public
receipts identify their hashes and paths without copying private session data.

The central machine-readable result is result-summary.json and the public
artifact inventory is artifact-manifest.json. All five owned Asana tasks remain
open. Cleanup/theme and next-native follow-ups are not claimed by this bundle.
Physical Safari/iPad, full theme/scene coverage, School Files/Story Builder original
asset recovery, payment/PSTN acceptance and production acceptance retain their
separate outstanding statuses.
