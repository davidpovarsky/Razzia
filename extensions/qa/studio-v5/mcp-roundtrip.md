# Real MCP and both-editor roundtrip

These explicit integration verifiers run against the isolated HTTPS loopback
review runtime. They are not part of automatic unit-test discovery. They use the
normal temporary guest, OAuth consent and S256 PKCE exchange, the official MCP
SDK, actual Playwright fields and Save buttons, and native GET calls for
independent readback. Browser writes are made through the UI.

## Configuration

Use the same reviewed source and compiled artifact for the complete chain.
Set these environment variables before starting:

| Variable                      | Value                                                                              |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| `STUDIO_SOURCE_ROOT`          | Absolute checkout containing the built product and installed MCP/e2e dependencies. |
| `STUDIO_REVIEW_ORIGIN`        | Exact HTTPS loopback origin, without a trailing slash.                             |
| `STUDIO_REVIEW_CANDIDATE_SHA` | Expected 40-character source commit.                                               |
| `STUDIO_REVIEW_INDEX_SHA256`  | Expected SHA256 of the compiled `/studio/games` index.                             |
| `NODE_EXTRA_CA_CERTS`         | Absolute path to the runtime's trusted local CA certificate.                       |
| `STUDIO_ROUNDTRIP_SESSION`    | Absolute, private fixture path. The create phase refuses to overwrite it.          |
| `STUDIO_ROUNDTRIP_OUT`        | Absolute output directory for the current helper.                                  |

The runtime's `studio-review-local` OAuth client must permit the existing
catalog-read, draft-read/write and library-write scopes. Normal consent still
grants them to the current isolated guest. The callback is the same origin's
`/oauth/callback`. Production clients and grants are never used.

The fixture includes a legitimate native guest token and active cookies. It is
written with mode0600 and must remain on the approved development host. Exclude
it from every archive, chat message and public report. Reports and screenshots
contain synthetic content, IDs, revisions, digests and verifier hashes.

## Five ordered phases

Run the scripts with the checkout's Node runtime. Use one browser job at a time
and coordinate with the release matrix owner.

1. Set `STUDIO_ROUNDTRIP_PHASE=create` and run
   `node extensions/qa/studio-v5/mcp-roundtrip.mjs`.
   It creates and saves one eleven-kind game through real MCP, adds an explicit
   advanced title override and records the native/public identity baseline.
   Keep its output directory as the MCP evidence directory.

2. Set `STUDIO_UI_ROUNDTRIP_PHASE=ui-save-ack`, change
   `STUDIO_ROUNDTRIP_OUT` to a dedicated browser evidence subdirectory and run
   `node extensions/qa/studio-v5/mcp-ui-roundtrip.mjs`.
   On this fresh game, the script changes the timer20 to21, holds the real
   successful autosave response, and requires the editor to remain interactive.
   It then observes a real input23 before releasing the older response, checks
   the next normal save/revision and independently reads back23. It does not
   remove `inert`, alter styles or bypass a field handler. The following editor
   phase still makes a distinct Advanced timer change from23 to29.
   This explicit network scheduling is a regression for edits made while a
   previous save is awaiting acknowledgement. It writes `ui-save-ack.json`.

3. Set `STUDIO_UI_ROUNDTRIP_PHASE=ui-edit`, change
   `STUDIO_ROUNDTRIP_OUT` to a dedicated browser evidence subdirectory and run
   `node extensions/qa/studio-v5/mcp-ui-roundtrip.mjs`.
   The script opens the exact saved game, edits the question/first answer in
   Simple, saves, switches to Advanced, changes the second answer/timer, saves
   and reads the resulting revision/digest. It writes `ui-edit.json`.
   The exceptional `ui-advanced` phase resumes an already successful Simple
   save and verifies that saved content before the Advanced edit; it preserves
   the original partial report.

4. Restore the MCP evidence output directory. Set
   `STUDIO_ROUNDTRIP_PHASE=mcp-return` and `STUDIO_UI_RECEIPT` to the absolute
   successful UI receipt, then run `mcp-roundtrip.mjs`.
   Real MCP reads both UI edits, compares all native/public identities and full
   advanced defaults with the original baseline, and patches the same card
   using the returned native revision. It checks an exact single revision
   advance and writes `mcp-ui-roundtrip-mcp-return.json`.

5. Restore the browser output directory. Set
   `STUDIO_UI_ROUNDTRIP_PHASE=ui-refresh` and
   `STUDIO_MCP_RETURN_RECEIPT` to the absolute successful MCP return receipt,
   then run `mcp-ui-roundtrip.mjs`.
   A fresh browser loads Simple and Advanced, verifies the MCP-returned prompt,
   both UI-authored answers and timer31, and captures both views. Read-only
   refresh must preserve the acknowledged native revision and digest.

Both helpers pin the compiled `/studio/games` response before and after their
work. The root route is a dynamic guest shell and is not that artifact.
Playwright trusts only the explicit local review certificate's SPKI exception;
it does not globally disable certificate verification. It stores no tracing or
storage-state export. Each browser closes in its finalizer.

If a phase fails after a real save, retain its report and inspect the persisted
game before deciding how to resume. Do not recreate the fixture, replay an
uncertain mutation with a new key or label the entire chain successful because
some assertions passed. The standalone HTTPS transport verifier separately
exercises lost-acknowledgement retries, exact CAS failures and scope denial.

## Retained initial evidence

Candidate `cfe71dc4de34434beac779fd8690d7384f500ec3` completed the chain on
2026-12-01. Four completed phase reports contain 72 successful assertions.
The original partial browser report also proves the real Simple save and
retains the hidden-versus-visible timer locator failure; the corrected
`:visible` selector resumed that same saved game. The initial creation
reporter's empty-cookie redaction defect and deterministic report repair are
also retained, separately from product behavior. New candidates require their
own pinned receipts; this historical evidence does not imply a later build ran.
