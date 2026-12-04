# Rich shared media picker acceptance

Tasks: 1219846804642358 and 1219846882835153.

The implementation keeps the existing MediaLibrary consumers and existing media association endpoint. One explicit audition owner handles uploaded and built-in recordings; opening/hovering does not play audio. Category, tag and mood facets use declared or author-entered metadata. Measured duration is distinct from unknown duration, and looping does not imply a seamless loop.

## Accepted evidence

See acceptance.json for source hashes, 43 passing unit/persistence tests (22 new, 21 existing), the full web TypeScript gate, 17 real Chromium checks, nine locale surfaces, visual review and precise limits. The four new persistence fixtures cover optional metadata round-trip, exact-row update without clobbering other extras, transport-field exclusion and invalid metadata rejection.

The browser fixture renders the actual shared React component in StrictMode with actual Tailwind output and native audio. Only editor/query fixtures, upload callback and association response are isolated. A generated WAV exercises actual decoding, progress, volume, pause and cleanup. Built-in playback/images are read from an immutable candidate site. The server accepts GET/HEAD only; the test never writes to a user account or game.

Initial failed browser receipts are preserved and explained in acceptance.json. The full server file has pre-existing lint findings outside our small association change; their locations and unchanged base proof are recorded separately. The 17 owned TypeScript files have zero lint warnings/errors.

## Reproduce

Run from a compatible checkout with its installed dependencies:

    python3 extensions/qa/rich-media-picker-20261203/run-final.py

Set PICKER_QA_SITE to an existing built site containing the declared /tadazz-show and /sounds assets, and PICKER_QA_CHROME to an installed Chromium executable when the recorded defaults do not apply. No package or browser installation is performed. The runner executes all 43 tests, the actual web app TypeScript project, then the browser fixture. Browser artifacts are generated under browser-output; source receipt paths are relative to this folder.

This checkpoint does not claim production deployment, private-room acceptance, WebKit, physical-device listening, or completion of the separate catalogue rights/curation tasks.
