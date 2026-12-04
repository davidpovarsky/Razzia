# Tadazz audio runtime acceptance — 4 December 2026

## Delivered corrections

Product commits: `82d7d667fa672d4ba2105e6732b7c19ddd62dc0c`, followed by `ba210deb936e1489edebe905ba35a31d64f5dfe3`.
Base: `2e5b37d8cfebc28b1e0384f36192471a4133c6b1`.

1. Scope one-shot effects to the screen, question, replay epoch, game, authored completion scope and playback context that created them. Leaving that scope cancels active effects, pending unlock attempts and ducking protection. Background continuity remains owned by the existing two-slot player.
2. Forward the playback context into installed-package/Theme Builder previews, so the existing gallery policy suppresses timer completion without suppressing voting music or unrelated effects.
3. Honor an explicitly authored voting soundtrack maximum duration, matching the other eight soundtrack roles.
4. Correct an obsolete regression assertion that forced looping even when the saved soundtrack explicitly selected `loop: false`. The expanded test covers both loop choices and maximum duration across all nine roles.

The screen boundary uses layout cleanup. The first implementation used passive cleanup; a review identified the possibility of canceling a new native entrance cue. The actual NativeAudioCuePlayer and TadazzV4Stage reproduced that race. The final implementation was verified in both browser engines before delivery.

## Evidence and exact scope

`acceptance.json` maps every successful assertion to its receipt. There are **72 distinct audio assertions per browser**, assembled from retained, compatible focused runs, plus **three native component transition assertions per browser**. This is not a claim that every retained run completed successfully.

- Chromium: `matrix-chromium.json` (62 successful checks), then `matrix-supplement-chromium.json` (14 successful checks, including nine additional legacy cues and the new voting-duration cutoff). Four setup/teardown assertions overlap.
- WebKit: the first 12 semantic events are covered by the 15 successful checks before the timeout in `matrix-ready-webkit.json`; the remaining 20 are covered by `matrix-observed-deps-webkit.json`. `matrix-controls-webkit.json` completes the music, cue, lifecycle, control and duration acceptance with 40 successful checks.
- Both engines: `native-transition-layout-*.json` verifies an old audible one-shot, a newly audible entrance cue emitted synchronously by the real native stage, and cancellation of the old one-shot.
- All **32 semantic sound events** are covered. **29 have audible default assets** and have measured media advancement; `answer-selected`, `personal-incorrect` and `personal-survey` are intentionally silent defaults.
- All **nine music roles** and **nine legacy cues** are decoded and advance. Settled background transitions have one audible background owner.
- Browser checks include five cancellation boundaries, foreground ducking and restoration, host pause/resume/mute/volume, temporary manual track selection and return to automatic selection, gallery timer suppression, gameplay timer playback, and actual cutoff of a looping authored voting track.
- Focused regression evidence: 41 effect-policy tests and 11 ownership tests passed in `focused-tests.log`; that run also exposed the pre-existing stale loop assertion. The corrected policy file passes all 16 tests in `authored-settings-final.log`. Thus the relevant 68 tests have successful coverage, without representing the first combined run as green.

The fixture renders the production shared player. The native fixture renders the production NativeAudioCuePlayer and TadazzV4Stage and drives the real motion callback. No audio element is mocked: the probe wraps the browser constructors/play method only to record actual elements and events. Approved repository audio assets are served by a temporary loopback server with range support.

Successful playback requires positive volume and measured currentTime advancement, with decoded current data. WebKit may continue advancing while reporting readyState 2 (HAVE_CURRENT_DATA); requiring readyState 3 incorrectly rejected those replays. The probe records playing/timeupdate/ended events tied to each play attempt, making subsecond repeated effects observable. Chromium's catalog runs explicitly allow autoplay to isolate decoding and runtime behavior; they do not establish natural autoplay permission.

## Reproduced failures retained

- `baseline-ready-chromium.json`: on the exact source baseline, the old custom one-shot advanced after a screen change.
- `baseline-loop-contract.log`: the old forced-loop assertion fails on the exact source baseline, independently of these product changes.
- `voting-duration-baseline.log`: the expanded authored-settings test fails specifically because the baseline voting branch drops the configured maximum duration.
- `native-transition-passive-chromium.json`: the intermediate passive-cleanup implementation starts the new native entrance recording, then pauses it at media time zero. The layout-cleanup follow-up resolves this in Chromium and WebKit.
- Other early receipts/logs are retained as diagnostic attempts. The initial Chromium setup did not wait for decoding; early WebKit fixture commits were asynchronous. A subsequent WebKit retry was blocked by a missing shared common-package zod link; the runner uses the existing extensions dependency explicitly. None of those attempts is counted as full acceptance.

Console logs have ANSI color codes and trailing whitespace normalized; substantive output and failures are preserved. Each JSON receipt records the player source hash and timestamps. Broad catalog receipts predate the final layout-only follow-up; the native transition receipts test that final source directly. The voting-duration supplement tests the new duration behavior. Formatting-only changes between receipts and commits do not change playback behavior.

## Reproduction

Run from the repository with existing installed dependencies. Supply the installed browser cache when WebKit is not in Playwright's default location.

```sh
node extensions/qa/presentation-audio-20261204/browser-check.mjs matrix chromium
PLAYWRIGHT_BROWSERS_PATH=/path/to/existing/browser-cache node extensions/qa/presentation-audio-20261204/browser-check.mjs matrix webkit
AUDIO_QA_SECTIONS=cues,duration node extensions/qa/presentation-audio-20261204/browser-check.mjs matrix-supplement chromium
AUDIO_QA_FIXTURE=native-transition.tsx node extensions/qa/presentation-audio-20261204/browser-check.mjs native-transition-layout chromium
AUDIO_QA_FIXTURE=native-transition.tsx PLAYWRIGHT_BROWSERS_PATH=/path/to/existing/browser-cache node extensions/qa/presentation-audio-20261204/browser-check.mjs native-transition-layout webkit
```

`TADAZZ_QA_CHROMIUM` can specify an existing Chromium executable. The fixture bundle is generated locally and is intentionally excluded from version control. The scripts do not deploy, access accounts, place telephone calls, or mutate production/client games.

## Limits and integration

These receipts prove actual browser decoding, position, gain and lifecycle behavior using controlled inputs. They do not substitute for listening on a physical device, approval of Sound Lab audition material, full private-account persistence acceptance, or final production deployment verification. The new package preview prop is covered by source integration plus the shared engine's actual context-policy checks; this lane does not claim a fresh end-to-end installed-package upload test.

Existing accepted server persistence, sound-pack selection and native game receipts from Asana tasks 1221142572155411 and 1221149368900232 were read and reused, not re-run against private client data. The root coordinator owns combined integration, the full gallery, accounts, deployment and production acceptance.

## Additional autoplay and pending-play acceptance

The final player also passes seven checks in each of three fresh Chromium sessions: screen, epoch and playback-context changes (21 executions). The first effect originates naturally in a React mount effect, before any automation evaluation, under the browser's user-gesture-required policy. Its real play promise rejects with NotAllowedError. After a scope change, clicking the real Unlock control does not resurrect that old recording; a new requested effect decodes and advances. Silent paused previews create no playback requests.

A second recording uses an actual local HTTP response delayed by 900 ms. The browser's pending play promise aborts when the scope changes; completion of the delayed response neither restarts audio nor shows a false blocked state. Unmount pauses and clears all eight media sources. Receipts: autoplay-scope-natural-{screen,epoch,context}-chromium.json. Earlier autoplay-scope-{screen,epoch,context} attempts are retained as harness failures: triggering playback through Playwright evaluate supplied activation, so those attempts did not establish a blocked-autoplay case. No player code change was necessary after ba210deb.

Editor persistence evidence is reused deliberately: the core sound-pack resolver, authenticated API route and library service are byte-identical to accepted source 4813cb917bbf73f3aac8a4dee332234028f7bc26. The existing authenticated 37-case browser acceptance includes save/reload, upload, manual question overrides and nine authored scene kinds. Current SoundPackSettings matches the Dec4 mood/UI acceptance hash 903e3a23e1d8a04c6f27628e6dee4a7d285f93215e6480605393575557fe3e98. The current 16-case editor model acceptance explicitly covers recording names and current pack names after switching; the UI uses pack.name or the localized mood name. This reuse does not claim a new private-account run.

## Explicit Try a Round playback

Product commit 6b88d4256673abe0feeb49d7a48d353bd4580f89 fixes a separately observed public UI gap: every new CatalogueGameDemo started with sound=false and Start/Replay never enabled it. The retained baseline uses the real Family UI and reaches voting with Enable sound still visible and zero audio elements.

Start and Replay now enable sound synchronously inside the user's gesture, unless the user deliberately muted the current game. Mount and hover remain silent. Actual CatalogueGameDemo + original stage/public authored data passed 22 UI/audio checks in each browser: nine Family Start/Mute/Replay/Close checks, four fresh Family Replay checks, and nine Royal Quiz Start/Mute/Replay/Close checks. These are representative controls/lifecycle cases, not a new sweep of all questions. A Vite loopback harness serves real approved recordings, uses an isolated cache, and does not replace the renderer or mock Audio. The actual player Close button releases its audio elements.
