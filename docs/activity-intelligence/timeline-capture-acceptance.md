# Retained journey timeline capture

This is a separate visual acceptance phase for an already completed synthetic journey whose screenshot failed. It neither repeats gameplay nor changes the original failure receipt into a passed journey.

The release owner first starts the existing local API fixture with `NODE_ENV=test`, `ACTIVITY_FIXTURE_REUSE=1`, `CONFIG_PATH` pointing to the exact retained `activity-acceptance-fixture-*` directory, and `SOCKET_PORT=49581`. Use the existing `scripts/activity/serve-test-fixture.ts` launcher. Reuse validates `fixture.json` mode, exact synthetic emails, matching database IDs and verified active accounts. It skips account registration, verification updates, configuration initialization and fixture-manifest rewriting. It preserves the completed game's existing activity data.

Start the original Vite application on port `49582`, with `SOCKET_PORT=49581` so its API proxy reaches the retained fixture. Then execute only the targeted runner:

```sh
ACTIVITY_TIMELINE_BASE=http://127.0.0.1:49582 \
ACTIVITY_TIMELINE_FIXTURE=/exact/retained/activity-acceptance-fixture-ID/fixture.json \
ACTIVITY_TIMELINE_PRIOR=/exact/journey-final/failure.json \
ACTIVITY_TIMELINE_OUTPUT=/private/timeline-capture \
ACTIVITY_BROWSER_MODULE=/exact/runtime/node_modules/@sparticuz/chromium/build/index.js \
node scripts/activity/timeline-capture-acceptance.mjs
```

The prior receipt must report `captureFailed: true`, seven completed checks, no browser page errors and the exact client/room/quiz identifiers. The runner accepts only a loopback HTTP origin. It uses one fresh browser, context and page, logs in through the real form, opts for essential-only measurement, verifies the test fixture identity, searches the prior client ID, and verifies the matching persisted server-confirmed `room.ended` plus its rendered timeline. It brings the page to the front before a bounded viewport screenshot. The only injected content is an explicit synthetic evidence label.

`progress.json` is written before capture and includes viewport/document dimensions and browser version. Success requires an actual PNG file and produces `result.json` with its hash and dimensions. Failure writes `failure.json` immediately and remains exit code 1; no screenshot retry occurs. The receipt links the exact prior failure receipt by SHA-256 and explicitly reports timeline capture separately from prior gameplay checks.

If this fresh-browser capture still fails, do not repeat the whole game or assume capture passed. Preserve both receipts, move the same retained synthetic fixture to the known working local runtime and rerun this targeted phase there. Production data and production accounts are outside this runner's scope.
