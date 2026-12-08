# Studio V5: shared authoring and saved-game bridge

Studio V5 has two editor interfaces over the same native game and authored document.
`simple` and `advanced` are UI preferences, never a property of a game, card, save,
export or MCP mutation. The contract remains `0.1.0`; the additive capability
version is `studioVersion: 5`.

## Source of truth and discovery

`contracts/tools.ts` is the tool registry used by the server. It combines the
game tools below with `contracts/package-authoring.ts`; there are **28 tools**.
`contracts/studio-authoring.ts` defines the additive DTOs and seven commands.
`server/studio-authoring.ts` derives the screen registry and editable fields
directly from `core/show-authoring-schema.ts`, and theme properties, slots, audio
events and roles directly from `core/show-themes/selection.ts`.

Start with `get_studio_capabilities({contractVersion:"0.1.0"})`. It reports:

- All 11 actual kinds: quiz, survey, opening, closing, media, animation,
  transition, countdown, leaderboard, interimResults, answerRecap.
- Actual field names for each kind, stable card references, and the supported
  question/answers/results or scene preview phases.
- Typed element style properties, global and card overrides, theme slots, audio
  events and manager/player/spectator roles.
- Whether the saved native library adapter is attached and whether the host has
  a reviewed semantic asset resolver. A field's presence is not a claim that
  an arbitrary URL, renderer, theme package or export is authorized.
- Bounds: 50 draft cards, 25 draft questions, 128 native cards. Request bodies
  remain bounded to 64 KiB; native source/response budgets are bounded to
  256 KiB, including response serialization overhead.

The native schema includes the actual media playback, timing, reveal, background,
audio, animation, answer visual and theme override fields supported by each kind.
It does not admit free-form CSS, arbitrary React, invented layer properties, or a
generic JSON-patch escape hatch. Native renderer-specific scene values outside
the authored surface are preserved during edits. Audio soundtrack, team and
roster settings remain native-owned.

## Tool registry

| Family               | Tools                                                                                                                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Studio V5            | get_studio_capabilities, get_studio_game, apply_studio_game_edit                                                                                                                                                                |
| Drafts and discovery | list_game_templates, list_themes, create_game_draft, get_game_draft, get_game_draft_summary, update_game_draft, update_game_title                                                                                               |
| Semantic editing     | apply_game_edit, undo_game_edit, list_editing_assets                                                                                                                                                                            |
| Preview and delivery | preview_game, preview_show, save_game, export_game                                                                                                                                                                              |
| Packages             | get_authoring_capabilities, list_packages, begin_package_upload, write_package_upload_chunk, complete_package_upload, get_package_status, build_package, preview_package, delete_package_draft, install_package, export_package |

The new tools have explicit existing scopes. Capabilities requires
`tadazz.catalog.read`. Both native game tools require
`tadazz.drafts.read` and `tadazz.library.write`. The issuer verifies its genuine
principal capability, live account/grant, issuer, audience, subject, client and
scopes before and after invoking the native adapter. No production OAuth
permission policy is broadened. Native tools are model-only; the existing widget
allowlist is unchanged.

The isolated temporary launcher permits the `studio-review-local` client to
request four existing scopes for its validated **public-guest** and
**loopback-qa** targets: `tadazz.catalog.read`, `tadazz.drafts.read`,
`tadazz.drafts.write`, and `tadazz.library.write`. A permitted scope is not an
issued grant: the ordinary OAuth consent, PKCE exchange, live account/grant,
subject, audience, tenant ownership and per-tool checks still apply. A token
that has only draft-read/write cannot use the three Studio tools above;
discovery alone never grants permission. Existing legacy/private launcher
clients and production OAuth policy remain unchanged.

This four-scope configuration is limited to the authorized temporary review
integration. The connected production Tadazz Gameshow Manual continues to expose
its separately deployed legacy 25-tool metadata until a distinct production
release and connector refresh are authorized.

## Shared commands

`apply_game_edit` edits a private draft. `apply_studio_game_edit` edits an existing
saved game in the same account. Both take one `patch`, an exact
`expectedRevision`, and a stable 22–64 character `idempotencyKey`.

| Command             | Fields                                     | Result                                                                                      |
| ------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| add-card            | cardJson, optional afterCardKey            | Insert a validated native card; default is append.                                          |
| update-card         | cardKey, changesJson                       | Update supported fields of that exact kind. Key/kind/extraJson cannot be overwritten.       |
| delete-card         | cardKey                                    | Remove one card; reject broken references or removal of the final question.                 |
| duplicate-card      | cardKey, newCardKey, optional afterCardKey | Copy content and supported styles with a distinct identity; default is after the source.    |
| reorder-cards       | cardKeys                                   | Require the exact existing key set once each; validate recap dependencies.                  |
| set-theme-overrides | overridesJson, optional cardKey            | Set native typed global overrides or a scoped card override including themeId/themeVersion. |
| reset-card-style    | cardKey                                    | Remove the supported card presentation/audio overrides so inheritance applies.              |

Existing set-title, set-question-text, select-theme, set-voting-volume,
set-background, set-voting-music and set-answer-pictures remain available.
Asset-reference commands require the deployment's reviewed semantic asset
resolver; inspect `assetReferenceEdits`. Native update-card can refer to a file
already in that account's media library or a registered native theme asset.
Unknown/foreign URLs are rejected before writing.

Correct answers remain 1-based in authored quiz cards. Surveys omit quiz
correctness. Use the registry's fields and the full current card when changing
dependent answer/options fields. Full raw draft replacement preserves approved
advanced settings and unchanged approved answer images; supported presentation
changes use semantic commands.

## Stable IDs and native storage

`get_game_draft` now returns ordered `cardRefs` as well as legacy `questionRefs`.
Native `get_studio_game` returns:

```ts
{
  quizId: string,
  revision: number,
  baseDigest: string,
  authoredShowJson: string,
  cardRefs: [{
    cardNumber: number,
    cardKey: string,
    kind: string,
    publicCardId: string,
    publicQuestionId?: string
  }]
}
```

Always use returned keys and public IDs. Native card keys are derived from
existing timeline IDs, and editing/reordering preserves the native question,
scene and timeline IDs. New identities are deterministic for the exact operation,
so retrying a failed insert cannot create a different duplicate.

The bridge uses the same owner-scoped native config and CompositeStorageService
as Studio. It validates the native schema and base digest, performs native
revision CAS, retains native-only settings, and verifies the exact committed
bytes before acknowledging success. Invalid sidecars fail closed. Reading a
legacy game without extras does not create a sidecar; explicit CAS against its
virtual revision 1 advances to 2. The separate original null-revision first
enhancement still begins at revision 1.

Account-local operation receipts distinguish pending and completed operations.
A completed retry returns the original acknowledgement even if later edits
advanced the game. Reusing the key for a different request is rejected. Pending
operations reconcile the exact target digest; uncertain later revisions are
never overwritten. Per-game locks use process start identity on Linux, allowing
recovery of a dead/replaced process without deleting a live writer's lock.
The existing composite-save journal remains the native recovery mechanism.

Roster and team data are omitted from chat source, retained on disk verbatim,
and are not editable through this bridge. No tool starts a live room, changes
votes, sends participant messages, initiates calls or affects billing.

## Demonstration: draft to Studio, then Studio to MCP to either editor

1. Create a draft with `create_game_draft`. The minimal format is:

   ```json
   {
     "format": "tada-show",
     "version": 1,
     "title": "Studio V5 demonstration",
     "cards": [
       { "key": "welcome", "kind": "opening", "title": "Welcome" },
       {
         "key": "q1",
         "kind": "quiz",
         "question": "Choose A",
         "answers": [{ "text": "A" }, { "text": "B" }],
         "correctAnswers": [1],
         "timeSeconds": 20
       },
       {
         "key": "poll",
         "kind": "survey",
         "question": "Your preference?",
         "answers": [{ "text": "Red" }, { "text": "Blue" }],
         "timeSeconds": 25
       },
       { "key": "end", "kind": "closing", "title": "Thank you" }
     ],
     "settings": []
   }
   ```

2. Read `get_game_draft`; use its exact draft revision and returned card key
   with `apply_game_edit`:

   ```json
   {
     "kind": "update-card",
     "cardKey": "q1",
     "changesJson": "{\"question\":\"Choose the first answer\",\"timeSeconds\":27}"
   }
   ```

3. For a card style, use `set-theme-overrides` with a real theme ID/version
   returned by the theme catalog and typed `elements.title` properties such as
   `color`, `fontSize` or `offsetX`. Native theme and permission checks still apply.

4. `preview_show` renders the exact private draft revision through the accepted
   native preview adapter. `save_game(intent:"createNew")` saves that revision as
   a new private library game and returns its real `quizId` and Studio URL.

5. Edit and save the game in either Studio interface. Read
   `get_studio_game({contractVersion:"0.1.0",quizId})`. Send the returned native
   revision and card key to `apply_studio_game_edit`, then reload Studio.
   Both interfaces load the same native game and see the edit. Card IDs,
   untouched overrides and other native settings remain intact.

The authenticated native review API calls the same bridge:

- GET `/api/extensions/studio-capabilities`
- GET `/api/extensions/studio-games/:quizId`, optionally `?expectedRevision=N`
- POST `/api/extensions/studio-games/:quizId/edit` with
  `{expectedRevision,idempotencyKey,patch}`

These routes run after the existing manager middleware and account scope; they
do not introduce an authentication bypass. The temporary review launcher may
issue its ordinary isolated guest context. The route itself still uses that
context. A native mutation acknowledgement contains revision, cardRefs and
baseDigest; use GET to reread the source.

## Validation and release boundary

Focused tests live in
`tests/server/studio-v5.nodecheck.ts` and the existing
`qa/phase3-full-show/semantic-edit.nodecheck.ts`.
They cover all eleven kinds, actual SQLite OAuth/draft CAS and undo, native
identity/advanced-setting retention, authorized and foreign media, tenant/scope
denial, 100 cards, missing-sidecar revision CAS, failed-write retries and
lost-acknowledgement/process-lock recovery. The existing semantic negative test
now explicitly accepts a reviewed card background in stored semantic state while
continuing to reject the same presentation in raw model admission.

Run from the repository root:

```sh
corepack pnpm --dir extensions/src/mcp-app exec tsx --tsconfig tsconfig.json --test --test-concurrency=1 tests/server/studio-v5.nodecheck.ts ../../qa/phase3-full-show/semantic-edit.nodecheck.ts
```

The server registry and this document are the source for separately hosted MCP
metadata. No live production connector URL, deployment or plugin account is
changed by this commit. A connected plugin with cached legacy metadata must be
refreshed only after its authorized endpoint serves the new registry. Review
deployment and UI/HTTP browser acceptance are separate integration gates.

## Packaged plugin instructions and protocol resources

The owned plugin package is `extensions/plugins/tadazz`. Its V5 source metadata
is version `0.3.0`, with the packaged `skills/studio-authoring/SKILL.md` workflow
for discovering capabilities, selecting private drafts versus existing native
games, preserving stable IDs and advanced overrides, handling CAS/idempotency,
and continuing through either editor. Its existing name, display name,
default prompt, icon, endpoint, OAuth client and scope configuration remain
unchanged. This source update is not a publication or a live connector refresh.

The protocol still exposes the existing authoring resources:

- `tadazz://authoring/v1/schema.json` is generated from the actual native
  `tadaShowV1Schema`, so its card schema already covers the eleven kinds.
  Native schema breadth does not bypass narrower MCP admission policy.
- `tadazz://authoring/v1/guide.md` includes the shared package presentation SDK,
  snapshot v3 content, semantic animation/Studio components, trusted media slots
  and exact installed-theme authoring. It retains the format, semantic-edit,
  media-rights and demo-preview requirements. Native and external game creation
  use the same engine; each operation still requires its current account authority.
  SDK upgrades require a new immutable package source/build version. V5 workflow
  detail remains in tool descriptions, capabilities, this document and the
  packaged skill.
- Preview App resources remain controlled by their actual configured renderer
  adapters. No MCP prompts are registered or added by Studio V5.

The installed production connection named Tadazz Gameshow Manual was observed
with its legacy 25-tool metadata during this review. The isolated V5 review
server exposed all 28 tools through real authenticated MCP discovery.
Production deployment and refreshing that installed connection are separate
release actions; neither is performed by this documentation/package update.

## Reproduce the actual HTTPS transport proof

`tests/server/studio-v5-transport.ts` is an explicit client-only verifier. It
uses an ordinary isolated guest, authenticated first-party consent and S256
PKCE, the official MCP client for discovery/authoring, shared output schemas,
native API readback and direct JSON-RPC scope-denial assertions. It retains no
credentials. Configure the normal loopback review client with the existing
catalog-read, draft-read/write and library-write scopes.

Set `NODE_EXTRA_CA_CERTS` to the review runtime's CA certificate and provide
`STUDIO_REVIEW_ORIGIN`, `STUDIO_REVIEW_CANDIDATE_SHA`,
`STUDIO_REVIEW_INDEX_SHA256` and an absolute `STUDIO_REVIEW_REPORT` path.
Then run from `extensions/src/mcp-app`:

```sh
corepack pnpm exec tsx --tsconfig tsconfig.json tests/server/studio-v5-transport.ts
```

The verifier is restricted to HTTPS loopback. It verifies the compiled
`/studio/games` index bytes before and after the calls; `/` is intentionally
the dynamic guest entry shell with a changing CSP nonce. The report records
the product commit, verifier hash, artifact hash, timestamps and actual checks.
A valid MCP scope denial is a tool-error envelope with `SCOPE_REQUIRED` and
`mcp/www_authenticate`; do not mistake it for a required HTTP 403.

The recorded review candidate `cfe71dc4de34434beac779fd8690d7384f500ec3`
passed **67 transport assertions** on 2026-12-01. Its compiled index SHA256 was
`8929bbf6e7660308ef2468b9f1430d21becd167372113eaee208631841fd0633`.
The complete secretless report SHA256 was
`25e947b63db66b46b59bac97b3e32cf5f618a10d6cfef596c551e2383ea5ac33`.
Earlier SDK challenge-handling and guest-shell pin failures were retained as
diagnostics. These transport assertions supplement the independent browser
chain through both editors on the same native game; they do not substitute for it.
