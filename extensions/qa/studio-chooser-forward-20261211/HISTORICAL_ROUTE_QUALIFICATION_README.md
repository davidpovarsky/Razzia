# Prepared chooser route qualification

Status: PREPARED ONLY. No compiler, server, test runner or browser has been launched.

Product source: `62cb2480a76817853f0a59dd11db0cc563e020ec`, based on immutable Engineering `872f97669a15c5b53248226137b67bca46412812`.

`fixture.tsx` imports the actual production `extensions/src/site/bootstrap.tsx`. It retains the real Studio router, native editor route tree, account session module, platform providers, fonts, styles, privacy UI and package APIs. It does not replace those with toolbar or component-only mocks.

The existing production-account fixture helpers are `extensions/qa/tds-site-fixture.ts::registerSynthetic` and `seedSynthetic`; use their ordinary local signup, intercepted example.invalid email verification, login and real isolated quiz API. Read test codes only from this job's own QA_ROOT mailtrap. No live customer account/data or outbound mail is part of this lane.

The retained root proxy and mailtrap are copied with provenance. Only the proxy's owned ports change to 45420/45421. Keep the root responsive harness and its historical receipts untouched. Reuse the prepared PID/start identity, pidfd and physical port closure contract; do not execute any copied historical outer wrapper.

Candidate frontend still needs compilation against the complete exact candidate and actual production CSS. The sealed 872 frontend cannot be used as the after image. If native/backend artifacts are reused from 872, first verify all retained artifact input hashes against the exact candidate and record their original source binding; no implicit substitution or relabeling is allowed.

Required initial journey: native design search and the official Class Files brand; genuine question thumbnails and full Preview; distinct installed Winner/Closing; exact Use-to-existing and Use-to-new links; existing editor confirmation/cancel and explicit Save; unchanged question/answer/custom override/round pin snapshots. The existing requested visual controls are English desktop, Hebrew phone and an iPad layout, plus loading/error/retry and keyboard close/focus return. Do not broaden to unrelated manager/game/telemetry tests.

Big12 acceptance remains the next admitted source/runtime lane. This preparation does not reserve another browser or compiler.
