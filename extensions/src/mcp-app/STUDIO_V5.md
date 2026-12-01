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
