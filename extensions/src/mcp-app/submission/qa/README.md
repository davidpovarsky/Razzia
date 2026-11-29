# Production acceptance runner

`production-acceptance.mjs` is an opt-in, bounded owner acceptance run for the
2026-11-29 public-connector release. It is not a ChatGPT or Claude conversation
test and must not be represented as one.

The release owner must first confirm the actual production cutover and give the
exact deployed source revision. Run only from the authorized Windows worktree,
using its installed Playwright, esbuild and MCP SDK dependencies. Chrome runs in
a new isolated headless browser context; existing browser sessions are untouched.

Set `TADAZZ_REVIEW_CUTOVER_CONFIRMED=true`, `TADAZZ_REVIEW_RELEASE_SHA` to that
40-character Git revision, and `TADAZZ_REVIEW_EVIDENCE_DIRECTORY` to a new absolute
directory outside Git. Then run `node` with this script's path. The script refuses
to reuse a directory containing `RUN-STARTED`. Inspect any interrupted attempt
and its stable idempotency keys before deciding whether to resume or run again.

It obtains only the release owner's dedicated reviewer and Claude client
credentials through the established pinned SSH route. Credentials remain in
private process memory; do not print them, collect browser/network traces, or
add them to a report. The script independently verifies the exact account UUID,
email, client ID, callback and token-authentication method before use.

The run checks anonymous public support, integration and legal routes. It then
uses the real Tadazz password form and trusted consent-button click, intercepts
the exact registered callback within the isolated browser, and performs the
real PKCE code exchange with confidential client authentication. This local
callback interception is explicitly recorded and does not prove Claude login.

Actual MCP calls discover the catalog, create the original five-question fixture,
read it, edit and undo the title, preview each exact revision, and save a new
private game in the dedicated reviewer account. The saved game is read back
through the native account API. No other tenant, purchase or live-room operation
is in scope. The created fixture remains available for review.

The real returned widget and tool payloads are displayed in a local SDK AppBridge
host. Its UI proxy allows only the named read tools for the single review draft;
all writes originate in the bounded Node sequence. PNG captures are cropped from
the real app response at least 1000 pixels wide. The WebM records this explicitly
labeled SDK host, without the password or token exchange. A generated video file
is not playback-verified until somebody watches it; that status stays false in
the receipt until separate review.

The runner records sanitized outcomes and hashes in `acceptance.json`, revokes
its OAuth refresh grant and logs out its own native session. Cleanup failure is
reported as a failed run. The receipt does not mark AI-host prompts, policy
attestations, directory submission, or publication as complete.
