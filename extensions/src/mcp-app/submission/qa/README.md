# Directory acceptance evidence and runners

These are bounded, opt-in owner acceptance scripts for the 2026-11-29 release.
They use the isolated directory-reviewer tenant, the real Tadazz login and consent
UI, S256 PKCE, the configured confidential client and the MCP SDK. They are not
ChatGPT or Claude conversations.

## Recorded work

- `production-acceptance.mjs` created the one original five-question draft, edited
  its title, undid that edit and saved draft revision 3 once. Do not replay this
  sequence against the existing reviewer fixture. The original execution receipt
  retains its harness assertion failure; the durable save outcome and native
  readback independently establish native revision 1. The corrected script
  compares the returned draft `revision` with the reviewed draft and treats
  `savedRevision` as the native game's separate version.
- `production-readback.mjs` pins the original receipt and bounded durable save
  projection. It reads the existing native game, renders actual MCP responses in
  an SDK AppBridge host, selects only server-returned chapter IDs, captures three
  settled states, and verifies the draft was not changed. The successful capture
  receipt is pinned in the evidence manifest.
- `production-coverage.mjs` is the guarded continuation for previously uncovered
  tools. It reuses the already executed capability/list receipts. It paraphrases
  one question through `apply_game_edit`, immediately restores the original
  authored content through `update_game_draft`, and keeps the saved native game
  unchanged. Package tests use only original synthetic fixtures and select only
  a theme for installation. A second uninstalled fixture provides the independent
  delete case, since this tool refuses deletion of an installed package.
- `production-package-delete.mjs` records the single bounded continuation after
  the second fixture's begin-upload hit the normal request limit. It retains the
  same rejected begin key, checks elapsed time and verifies draft/native-game
  preservation after deleting its own uninstalled package.
- `generate-package-fixtures.mts` uses the repository's existing synthetic QA
  generator. Its files have explicit owner-authorized provenance. It makes no
  customer-content or platform-publication assertion.

The completed runs are historical evidence, not permission to rerun mutations.
A new attempt must first reconcile the recorded state, revisions and stable
idempotency keys. Never run the create/save sequence merely to repair a receipt.

## Execution and scope

The release owner must first confirm actual cutover and the exact deployed
revision. Use the authorized Windows worktree with its installed Playwright,
esbuild, tsx and MCP SDK dependencies. Chrome runs headless in a new isolated
context and does not reuse publisher or owner browser sessions.

All runners require `TADAZZ_REVIEW_CUTOVER_CONFIRMED=true`,
`TADAZZ_REVIEW_RELEASE_SHA` (40 hex characters), and a new absolute
`TADAZZ_REVIEW_EVIDENCE_DIRECTORY` outside Git. An exclusive `RUN-STARTED`
marker prevents accidental reuse. The readback runner additionally requires
`TADAZZ_REVIEW_PRIOR_RECEIPT` and `TADAZZ_REVIEW_RECOVERED_SAVE_FILE`.
The coverage runner requires `TADAZZ_REVIEW_CAPTURE_RECEIPT`,
`TADAZZ_REVIEW_CAPABILITY_RECEIPT` and
`TADAZZ_REVIEW_PACKAGE_FIXTURE_DIRECTORY`; it verifies the exact receipt hashes.
Fixture generation uses the last directory variable. Do not change a hash guard
merely to bypass an unresolved state difference.

Credentials are obtained only through the existing pinned SSH route and remain
in private process memory. Exact reviewer account, email, client ID, callback
and authentication method are checked before use. No password UI recording,
network trace or raw token envelope is collected. The registered Claude callback
is intercepted within the isolated acceptance browser, which is explicitly
recorded; it does not establish a Claude session.

## Evidence boundaries

Only the actual app response is cropped for PNGs. A local SDK host recording is
not an AI-host walkthrough, and an unplayed WebM remains playback-unverified.
The three settled PNGs show question, answer-card and voting phases of the first
original question at draft revision 3. Historical raw filenames containing
question numbers 1/2/3 are mapped to accurate phase labels in the screenshot
manifest; they do not claim three different questions.

Commit only bounded status, ID, revision, count, format and digest projections.
Do not commit raw upload/export/preview tickets, signed URLs, account credentials,
private auth envelopes, or native database records. Private raw artifacts remain
outside Git. Native saved-game preservation is checked after all authorized
operations. OAuth revocation and native logout must both be confirmed.

No receipt marks intended-host prompts, policy attestations, publisher identity,
directory review, approval or publication as completed.
