---
name: studio-authoring
description: Create and edit Tadazz Studio shows through the connected MCP service. Use for quiz or poll content, eleven screen kinds, timing, media, themes, saved-game changes, and moving between chat and the Simple or Advanced editor.
---

# Author a Tadazz Studio show

Use the connected service's advertised tools and schemas. Treat Simple and
Advanced as two interfaces to one saved game. Never add an editor-mode field to
a game, card, draft, export or mutation.

## Discover the active contract

Include the advertised contract version in every tool input. Studio V5 currently
uses `contractVersion: "0.1.0"`; the authored document separately uses version 1.

Read `get_studio_capabilities` when the connected service exposes it. Use its
eleven screen kinds, actual editable fields, theme properties, preview phases,
limits, `nativeLibrary` and `assetReferenceEdits`. The kinds are `quiz`,
`survey`, `opening`, `closing`, `media`, `animation`, `transition`,
`countdown`, `leaderboard`, `interimResults` and `answerRecap`.

A plugin update does not upgrade its separately hosted server. If the connection
still advertises the legacy tool set, use only its supported operations and
explain which requested V5 capability is unavailable. Do not invent missing
tools, asset references or capabilities.

Read the live `tadazz://authoring/v1/schema.json` resource for field details.
Its native schema can be broader than a deployment's admitted chat input;
follow tool schemas, capability flags and server validation together.

## Select the real object

For a private chat draft, read `get_game_draft`. Keep its `draftId`,
`revision`, ordered `cardRefs` and legacy `questionRefs`.

For an existing saved Studio game, read `get_studio_game` with its real
`quizId`. This returns the same native game used by both editors, including
its native revision, `baseDigest`, authored source and stable `cardRefs`.
Resolve a request such as “question 3” by the returned ordered question/card
references; distinguish question number from timeline position.

Use returned existing card keys and public IDs exactly. Do not hash, fabricate or
replace those identities. For `add-card.cardJson.key` or
`duplicate-card.newCardKey`, generate a fresh distinct caller-owned authoring key
that satisfies the advertised schema. This new key is an input, not a native or
public identity; read the server-returned native/public IDs after the mutation. Edit the existing game when that is the user's intent; creating
another draft and saving it would allocate a different native game.

## Apply one bounded change

Use `apply_game_edit` for a private draft or `apply_studio_game_edit` for a
saved game. Supply the exact `expectedRevision`, a stable `idempotencyKey`
and one semantic `patch`.

| Patch                 | Required information                                               |
| --------------------- | ------------------------------------------------------------------ |
| `add-card`            | Valid native `cardJson`; optional `afterCardKey`.                  |
| `update-card`         | Existing `cardKey` and supported `changesJson`.                    |
| `duplicate-card`      | Source `cardKey`, distinct `newCardKey`; optional insertion key.   |
| `delete-card`         | Existing `cardKey`; retain a question and valid recap references.  |
| `reorder-cards`       | Every existing `cardKey`, exactly once, in the new order.          |
| `set-theme-overrides` | Typed `overridesJson`; optional `cardKey` for a scoped override.   |
| `reset-card-style`    | Existing `cardKey` whose supported overrides should inherit again. |

Keep quiz `correctAnswers` 1-based. Omit quiz correctness from surveys.
When changing dependent answers/options, preserve their validity together.
Preserve all unrelated fields, cards, IDs and advanced overrides. Prefer a
semantic change to reconstructing the whole document.

Use the actual theme catalog and returned schema for global or card-scoped
overrides. Discover approved background, music and answer-picture references
with `list_editing_assets` when `assetReferenceEdits` is enabled. Existing
theme, volume, background, question-text, title and picture edits remain
available. Do not invent CSS, renderer properties, media URLs, hashes or IDs.
For native media, use an already authorized account upload or supported native
asset.

Reuse the same request key and identical arguments for an uncertain retry.
After `REVISION_CONFLICT`, reread the game and reconcile the user's intended
change with the newer content. Use a new key for the new request. Do not
overwrite concurrent edits or reuse a key for different content. Use a returned
draft undo operation only for the exact supported current draft revision.

## Preview, save and continue in either editor

Use the advertised `preview_show` or `preview_game` contract for the exact
draft revision and supported demo context. Do not claim renderer, asset or
export availability from metadata alone. Preview interactions do not start
live rooms or cast votes. If the host cannot render the preview, give the
returned bounded result and an available Studio link.

When the user asks to save a new private draft, call
`save_game(intent:"createNew")` at the exact revision and retain its returned
native `quizId` and Studio URL. Saving a draft does not overwrite an existing
game. An authorized save does not require a second conversational confirmation.

After the user saves edits in Simple or Advanced, reread that same `quizId`
through `get_studio_game` before making further changes. After an acknowledged
MCP native edit, reread it and have the editor refresh. State the saved revision
and actual changed content. Preserve both editor modes' untouched settings.
For an existing game, reuse a Studio URL already provided by the user or identify
the same game by its returned title and `quizId`. `get_studio_game` does not
return a Studio URL; do not invent one or claim that it does.

Respect normal OAuth scope and account checks. Native library reads/edits
require the service's existing library authorization. Handle a returned scope
challenge through the host's ordinary authorization flow. Do not request
credentials in chat, bypass permissions, or imply access to roster, teams,
live rooms, votes, participant messages, calls or billing.
