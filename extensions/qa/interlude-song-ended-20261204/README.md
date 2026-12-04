# Authoritative interlude song completion

This change reuses `AudioCuePlayer`, `ExtensionGameSession`, `StudioShowCoordinator`,
and the legacy `RoundManager`. It adds custom uploaded songs to transition cards
without adding a second player or a second game progression engine.

Source baseline: `bd0f84bd4269637aba66b3eb14a151fba4a98d72`.
The exact changed source hashes and successful verification results are retained in
`source-manifest.json` and `acceptance.json`. `browser-results.json` identifies the
actual Chromium bundle and screenshots.

## Requirements covered

| Asana task | Implementation and evidence |
| --- | --- |
| 1219846882834820 | Legacy `interlude.song` and V2 custom scene audio; explicit once/loop; manual/fixed/on-media-end semantics; validated epoch, scene/attempt and source identity; stale/duplicate cancellation; bounded missing/autoplay fallback. Original coordinator and RoundManager tests plus actual decoded browser audio exercise progression. |
| 1219846804642683 | Existing protected library selection; once/loop label, decoded duration, fade and offset controls; shared-engine audition; V1→V2 retention and media reference/deletion protection; skip and pause cleanup. Authoring is typechecked and data round-tripped; the browser fixture exercises the shared player and live controls. |
| 1219846911638741 | Original host controls retain volume/mute/audio pause/curated selection; current-room associated uploads are available to the manager; Automatic restores authored settings; override expires on the next scene/attempt; no persistent quiz mutation. Player audio remains event-only and display completion has no authority. |

This source checkpoint does not close the broader audio, media, or authoring parent
tasks. Publication and integrated application acceptance remain release-owner gates.

## Behavior

- Existing fixed-duration and manual interludes keep their behavior. `onMediaEnd`
  is additive; it requires a non-looping authored recording and an authorized host.
- Foreground video/audio remains the completion owner when a card also has backing
  music. A title or image card can complete from its authored backing song.
- Natural ended requests carry room, epoch, step/scene or legacy attempt, and media
  identity. Both client and server validate the identity. Manual Next remains the
  existing manager command. A player, display, stale callback, duplicate event,
  pause, or unrelated temporary music choice cannot advance the game.
- A looping or absent completion source uses the authored fixed duration. An
  unknown uploaded song has a ten-minute safety cap; the editor exposes the bounded
  fallback. Missing assets and denied autoplay reach that server fallback.
- Pause and reconnect use the server's frozen elapsed position. Metadata arriving
  after Pause reads the current clock and active element. Returning to Automatic or
  reconnecting after a one-shot has elapsed cannot restart it. Elapsed wall time is
  not presented to the server as a fabricated natural-ended event.
- Live choices are local to the current host audio session and current scene. The
  host can choose assets already associated through the existing media picker;
  this change does not create a second upload path during the live show.
- An already-open older client that sends media-ended without the new identity is
  ignored; bounded server fallback remains. Reload the presenter after deployment
  to use the new completion protocol.

## Reproduce the checks

From `extensions`:

```bash
node node_modules/vitest/vitest.mjs run --config vitest.config.ts \
  src/core/interlude-song.test.ts \
  src/server/game/media-completion-authority.test.ts \
  src/server/gameplay-phase-a.test.ts \
  src/server/game/studio-show-coordinator.test.ts \
  src/gameplay/timeline-runner.test.ts \
  src/server/session.test.ts \
  src/presentation/audio-effect-ownership.test.ts \
  src/presentation/game-audio-effects.test.ts
```

From the repository root:

```bash
node node_modules/typescript/bin/tsc -p packages/web/tsconfig.app.json --noEmit
node node_modules/typescript/bin/tsc -p packages/socket/tsconfig.json --noEmit
node extensions/qa/interlude-song-ended-20261204/browser-check.mjs
```

The browser fixture bundles the production NativeAudioCuePlayer/NativeAudioControls
and production server Session/Coordinator. It serves synthetic WAV files with byte
range support over loopback, including an intentionally delayed file and a missing
file. Autoplay denial is simulated at the browser media boundary. Chromium is the
installed `/opt/credit-monitor/browser/chrome`; WebKit is not installed. This
fixture does not assert production Socket.IO transport, device speaker behavior,
or physical projector acceptance, and it never writes production data.

## Integration notes

Preserve the parallel background feature's optional `interlude.background`, its
two V1→V2 migration spreads, and the session's `cardBackground` assignment. The
song changes in those blocks are additive. Keep all currently deployed lobby,
Family, roster, security, preview, and account changes when integrating this
checkpoint; do not deploy this isolated historical-base worktree directly.

An independent bounded source review covered lifecycle, metadata, pause/reconnect,
EOF, role wiring, and the client command builder. The final verification records
remain the executable evidence. The release owner rebuilds the four final products
and uses a fresh live pin before any guarded deployment.
