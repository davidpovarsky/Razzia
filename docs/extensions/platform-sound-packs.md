# Platform sound packs

## Behavior

Tadazz Classic is the engine fallback and the default in a new game. A pack belongs to the platform, independent of a game's content or visual theme. A selected custom pack is stored as a snapshot with the game, so library edits do not silently change an existing show.

The current Advanced editor exposes Sound directly below Game settings. It contains a pack picker, expandable music/cue/effect controls, and Save as pack / Update this pack. The existing media library provides both uploaded audio and the platform's original recordings. The Answering and timer row owns the voting soundtrack and legacy answersMusic cue together.

Questions expose manual question, answering, and results audio. Every authored scene exposes its own audio selection. A recording, inheritance, or silence can be selected without choosing a different visual theme.

## Resolution and ownership

- A per-question or per-scene choice controls that screen's bed.
- Explicit per-game sound effects and cue choices override the corresponding pack defaults.
- Explicit per-game soundtrack settings override inherited beds.
- A selected pack supplies the remaining music, cues, and animation effects.
- Missing pack roles fall back to Classic. Intentional silence never triggers fallback.
- Existing explicit theme selections remain compatible unless the author replaces that audio choice in the Sound controls.
- Timed story narration and foreground media remain authored content. They are not global pack defaults.
- The existing AudioCuePlayer retains one background owner, effect deduplication, autoplay handling, pause/reconnect behavior, and foreground-media ducking.

Stable engine identifiers are declared in sound-events.ts and constants.ts. Scene/phase mapping is shared in tadazz-audio-policy.ts. The map covers nine soundtrack slots, nine cue IDs, and 32 effect IDs. Timer effects and lobby confirmations keep their distinct recordings and calibrated gains.

## Library and portability

Authenticated managers access the account-scoped /api/sound-packs API. Classic is immutable. Account packs use validated version-1 records and digest-checked replacement; stale writes receive 409 and leave the editor's unsaved choices available. Updating a library pack does not rewrite existing game snapshots.

Native saves, authored show conversion, and XLSX export/import retain the selected pack, full audio configuration, and manual overrides. Legacy cues-only imports remain supported.

Media reference tracking includes pack snapshots and per-game effects. Reusable library packs also protect their uploaded files even when no game currently selects them. Explicit detachment from a game silences affected game roles. A library pack must first remove its own reference before the underlying file can be deleted.

## Preview boundary

Native and application previews use the shared audio resolver. External full-show frames contain only the resolved current-phase mix, not the pack identity or future recordings. Custom URLs retain the host's existing public-asset authorization checks; private media is not promoted to public delivery. The existing external authoring admission policy is unchanged.

## Classic source audit

Eight platform recordings and 16 Classic manifest assets were verified against their exact bytes and SHA-256 pins. Seven platform recordings were additionally matched against original Git media blobs. The Tzila voting recording matches the historical platform manifest; its original tenant blob was not independently available in that audit. Game-specific story mixer/reveal narration remains separate.

## Validation

Focused checks cover core pack resolution and snapshots, editor mutation rules, authenticated account library persistence and optimistic concurrency, native/authored/XLSX roundtrips, reference-safe deletion, runtime phase/effect selection, current-frame privacy, and actual browser save/reload and audio playback.

The browser checks use an isolated authenticated backend with test-only data. They verify English and Hebrew layouts, a narrow viewport, media selection, mute/inherit behavior, preview cleanup, and real decoded audio advancement. Credentials and browser sessions are excluded from source control and release evidence.

Release evidence and the final source/artifact identifiers are recorded in the associated implementation-validation.json. This document alone does not claim a production deployment.
