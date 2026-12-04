# Native journey acceptance: v7

This evidence belongs to isolated synthetic acceptance of application revision
6af32610a0d2f2e8c183defdbc6a4d184caff270. It does not represent a production game
or a production acceptance of the corrective release.

The rerun completed all 8 business and UI groups at 2026-12-04T06:50:59.631Z.
The bounded worker exited successfully at 2026-12-04T06:51:03Z with no page
errors, no timeout, and no remaining owned processes. It reused the already
built v7 native host, created a new isolated fixture, and used the official
Playwright Chromium headless shell 156.0.8078.4 (revision 1248), matching
Playwright 1.64.0.

The result.json records the actual native API, browser, Socket.IO and durable
Activity event assertions. The journey created, edited, saved and assigned a
quiz; opened the client entry without inferring redemption; redeemed the code;
activated the owned preview; launched one room; admitted one authenticated
participant; started, answered, progressed and ended that room; and verified
the authorized client directory and timeline. Its business facts are classified
as automated tests and excluded from default customer totals.

The unchanged first-attempt receipt is preserved as
original-chromium158-failure.json. That attempt failed during the owned-preview
screenshot after only 3 completed check groups. Later launch, participation and
completion groups did not execute in that attempt. Its failure has not been
rewritten or counted as a pass. The rerun is a separate complete acceptance.

Both original PNGs were visually reviewed. The owned preview shows the marked
synthetic question in the original Tadazz renderer. The client timeline shows
the marked synthetic client, Automated tests filter and actor labels, and the
actual Room ended, Room started and Participant joined rows with server-confirmed
successful outcomes. These are viewport captures, not full-document screenshots.

Only synthetic fixture names, identifiers and the reserved example.test emails
appear. JSON credential/JWT checks and PNG metadata checks passed. No tokens,
cookies, private fixture files, production account data or raw server logs are
included. The worker receipt is copied exactly; it contains only safe process,
timing, checksum and exit-status metadata.

The manifest.json binds the runner, application revision, browser and evidence
checksums. SHA256SUMS covers the files and the manifest. Application source was
not changed by this evidence capture. Production recovery and subsequent
production acceptance remain separately controlled.
