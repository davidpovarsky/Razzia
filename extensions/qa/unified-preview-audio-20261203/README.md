# Unified gallery audio verification — 3 December 2026

Source: `62f5a4a059e05924109606a28970ef07c1ac2a28`, based on the production candidate `0136fadbadd1f9788335f1d2a1f0450516143418`.

## Changed behavior

Published gallery preview frames carry an explicit gallery audio context. The existing shared effect resolver rejects timer-expiry and vote-lock buzzer events before resolving any pack, theme, per-screen override or fallback URL. Theme audition aliases use the same policy. Account-owned editor rehearsals and live play retain their previous timer cue behavior. Music, countdown ticks, reveal effects, player confirmations, timer state and visuals are unchanged by this suppression.

Public solo previews now receive the authored game's sound configuration, scoped theme and per-screen music/effect choices. They resolve effects through the shared game resolver instead of a separate theme-only lookup. Explicit music mute/custom/inherit choices use the same priority as the main player, and outgoing effects stop when the screen changes.

The existing editor visibility-resume call is normalized with Promise.resolve to support the declared void-or-Promise playback port.

## Executed checks

- 41 shared effect tests passed, including custom/fallback gallery buzzer suppression and unchanged gameplay expiry.
- 23 catalogue music tests passed: all nine custom pack slots, all nine ordinary Classic default recordings, manual question/voting/results/scene overrides, explicit mute and inheritance.
- 11 existing audio ownership tests passed.
- 8 application session tests passed, including silent initial mount, persistent context through sound/replay, account-role restrictions, and hidden-tab rehearsal continuation.
- The five new/extended policy and test files passed the configured 233-rule lint check. Existing unrelated style findings remain in older portions of CatalogueGameDemo, application-session and game-audio-effects.
- Real Chromium 148 playback passed 13 checks with decoded synthetic WAV recordings. These cover custom reveal/music, negative gallery timer/lock playback, positive live/editor timer playback, submission effects, mute, screen changes, and disposal. Browser runtime errors: none.

The first new session fixture incorrectly attempted a role switch prohibited in public previews. The corrected fixture explicitly verifies that the switch is rejected, then tests the same gallery context. The first browser fixture used a legacy unbound theme mix; the existing URL admission correctly muted its test track. The final browser fixture uses an explicitly selected Classic pack, matching current authoring. No access restriction was relaxed.

## Reproduce the browser checks

The fixture renders the real AudioCuePlayer and real catalogue audio hook. The runner bundles source into a fresh temporary directory, serves a generated three-second WAV over a loopback-only HTTP server, and inspects actual HTMLAudioElement playback progress. It does not modify production games or account data.

```bash
TADAZZ_QA_CHROMIUM=/opt/credit-monitor/browser/chrome \
PLAYWRIGHT_BROWSERS_PATH=/mnt/development/tooling/tadazz/ms-playwright \
node extensions/qa/unified-preview-audio-20261203/browser-check.mjs
```

Use TADAZZ_QA_CHROMIUM only when this existing Chromium executable is available. Otherwise the runner uses Playwright's configured Chromium. WebKit is also attempted; at this checkpoint its executable was absent, so the runner records that failure and returns a nonzero aggregate exit code. Chromium's thirteen passing checks remain separately recorded in browser-results.json.

## Remaining acceptance

The coordinator owns the rebuilt native preview pin, combined site/widget/host builds, deployment and production validation. WebKit execution, representative checks of the eight actual public gallery games, live authenticated editor acceptance, and human listening are separate outstanding checks; this fixture is not evidence that those were completed.
