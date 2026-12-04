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

## Authored gallery soundtrack excerpts and scene offsets

Product commit `12ac63607e7d042bba63d9ea61cac23670ed793d` corrects two additional differences in the existing Try a Round audio transport. An authored soundtrack maximum duration was resolved but never applied by useCatalogueAudio, and the custom scene resolver replaced its saved start offset with zero. The hook now starts its duration limit after actual playback begins, cancels that limit on scope cleanup, and remembers completion on the current screen. The scene resolver passes through its authored offset. No new playback engine was introduced.

Both failures were reproduced with real approved recordings before changing the product: the 1,400 ms looping excerpt kept advancing at 3.90 seconds, and the custom scene began at 0.27 seconds instead of its saved 3.5-second offset. The original baseline receipts remain alongside the fixes.

There are 13 successful assertions in each browser across three fresh sessions: duration (five), custom offset and transition cleanup (four), and genuinely pending media loading (four). These counts include repeated setup/teardown assertions. They verify actual decoding and authored positions, duration cutoff, no restart of a completed excerpt on unmute, cancellation of a previous screen's duration timer, abandonment of a pending play promise, continued playback of the new scene, and release of all audio on close. The 26-case catalogue audio policy test file also passes.

The transport fixture renders the production useCatalogueAudio hook with controlled authored inputs and an explicit Start gesture. It does not claim another full UI sweep; the actual CatalogueGameDemo Start/Replay controls are covered by the separate 22-check-per-browser acceptance above. The delayed-load test uses an actual 900 ms HTTP delay on the unchanged approved media path. The old request rejects with AbortError, while the new scene advances past the abandoned deadline. Earlier pending-fixed and pending-ready receipts are retained as setup failures: a query string appended to a built-in recording was correctly rejected by the existing theme allowlist, so no playback request was made. Only the test server/fixture changed to resolve this; product allowlists were preserved.

Reproduce the three focused modes with AUDIO_QA_FIXTURE=catalogue-transport.tsx, then browser-check.mjs catalogue-transport-duration-fixed, catalogue-transport-offset-fixed, or catalogue-transport-pending-valid and a browser name. These are local source acceptance receipts, not a claim of production deployment or perceptual listening.

## Native entrance cue ownership in Try a Round

Product 7bb42b5bfefc9008b0ab2d2027708309aa218d2b moves old screen cleanup before native layout callbacks. The real TadazzV4Stage/useCatalogueAudio fixture baseline starts its new company-opening cue then aborts it at time zero. After the fix, three assertions pass in each browser: previous effect advances, new entrance advances, previous effect stops.

Actual Royal Quiz UI also reproduces the problem: Start, voting, Show results. Baseline reveal-bright play rejects AbortError without advancing; fixed playback advances at gain 0.9. Five actual UI checks pass per browser. Baseline source came directly from e09f4413 via a temporary Vite alias; product source was never reverted, and the temporary file was removed. The first WebKit attempt timed out at hover before playback; it is preserved, with a successful focused retry.

Eight assertions per browser combine native and actual UI acceptance. They do not claim production deployment, human listening or a full gallery sweep.

## Mute preserves the gallery music clock

Product c9a35bacef2775c9ced9acc9e3c471da588ce5f8 fixes a reproduced mid-excerpt rewind: Mute/Unmute changed media position from 2.3566 to 2.0322 seconds and created a fresh play request. Muting past the 1,400 ms duration then unmuting also restarted the completed excerpt. Both baseline failures are retained.

The existing hook now matches central-player mute semantics. Once background playback has started, mute keeps its existing element and deadline running at zero gain and cancels effects. Unmute restores gain without seeking or another play request. A never-activated mount/hover remains silent. The historical UI receipts above observed the former pause-on-mute implementation; silence remains required, while the new mute-clock receipts establish uninterrupted timing.

Nine authored-transport assertions pass per browser (five mid-excerpt, four expiry while muted). Eleven actual Royal Quiz UI assertions also pass per browser: silent mount/hover, explicit Start, mid-voting mute continuity, manual mute retained through Replay/Start, restored gain, audible Replay, and source release on Close. There are twenty successful assertions per browser, including setup/teardown. No page errors were recorded. They establish real decoded media time and gain, not perceptual listening or a production deployment.

## Catalogue now uses the shared audio player

Product commit: `e3df4c47da969fa8252d6ff81d2d20bcc5790b3a`.

The catalogue adapter now renders the existing shared `AudioCuePlayer`; it no longer owns an `Audio` element or playback timers. Authored stage and scene fades, offsets, maximum duration, pending-play cancellation, mute continuity and effect cleanup therefore use the same transport as the editor and live renderer. The adapter only forwards toolbar state and semantic events through its own local event target. Shared-player optional props preserve the existing default callers. Cue context is refreshed during render so a native layout-effect entrance cue sees the current controls and theme.

The preserved Chromium baselines show both authored 1200 ms fades starting at full gain. The corrected stage and scene probes observe low initial gain, rising gain and media time, calibrated final volume, and complete cleanup. All 39 existing transport and native-transition assertions pass on Chromium and WebKit. Actual catalogue UI sequences add 20 assertions per browser: Royal mute and replay (11), Royal result-cue transition (5), and fresh Family replay (4).

The isolated native supplement repeats seven transition assertions and adds one late-callback-after-close assertion. Its retained callback cannot create audio after unmount. Foreign window effects cannot leak into the isolated player, and the gallery timer-ending effect remains suppressed. There are therefore **60 distinct successful assertions per browser**, not 67; the index records the overlap explicitly. The 28 resolver unit tests also pass.

Receipts are listed under `sharedCataloguePlayer` in `acceptance.json`. They include real decoded media, advancing `currentTime`, nonzero gain, play promise results, and source hashes. This is controlled local browser acceptance, not a production release, physical Safari verification, or human listening approval.
