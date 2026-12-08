/** Public authoring guidance served through the existing MCP resource. */
export const AUTHORING_GUIDE = `# Tadazz authored-show v1

Use format tada-show/version 1, unique stable card keys, 1-based answer indices
and empty settings. Existing schema refinements and preflight remain authoritative.
Use apply_game_edit for bounded theme/audio/background/picture changes and
list_editing_assets for exact authorized asset references. Raw authored JSON does
not admit arbitrary media URLs or raw theme/audio overrides. Existing account,
revision and media-rights checks apply to every operation. Preview is a demo with
no live room. Discover current capabilities before relying on save, export,
preview or package infrastructure.

## Create a portable theme or complete game

A .tadazz package can contain an executable React theme, declarative theme, games
and inventoried assets. It uses the same native importer, game engine, Studio
editor and runtime content as built-in themes/games. A complete pack can carry
its custom theme dependency and demo games together. Use get_authoring_capabilities
and the package tools to upload exact bytes, complete validation, build in the
isolated worker, inspect the preview and install the selected contents into the
current private account. Installation requires a successful build and the
existing library-write scope; an additional human reviewer is not required for
private installation. No package code executes in the MCP server.

The archive manifest, sandbox.runtimeApi and bridge envelope remain version 1.
The current trusted SDK negotiates snapshot metadata version 4. Existing installed
source/build pins are immutable. To adopt new SDK behavior, build and install a
new package version; never replace an already installed build under its digest.

## Reuse the presentation engine in the theme's own design

Import from @tadazz/theme-sdk. The default component receives ThemeSDK with
snapshot, asset(id), submitAnswer(optionIds), submitEstimation(value),
openJoinLink(), resolveStoryTie(candidateIndex) and requestAudioCue(cueId). These are bounded presentation/input
ports. The host owns clocks, scoring, answer authority, game progression,
joining destinations and media playback.

Use ThemeStage for the resolved background, locale and motion context, with
ordinary theme CSS for layout and artwork. QuestionTitle, AnswerCard,
AnswerBadge and AnswerContent carry shared animation and Studio markers.
AnswerButton and SubmitButton share single/multiple choice state.
EstimationInput uses the authored numeric range; submit its controlled value
with submitEstimation. Timer reads host time. ResultMeter and ResultFill render
revealed percentages; Leaderboard and RoomJoin render public standings and
joining details. StoryTieChoices reuses the permitted live-manager tie resolver;
player and preview frames have no tie-write authority. ThemeMedia places an admitted image/video/audio/Lottie player
inside a sized slot in your layout while playback stays with the host.
ThemeQuestionDecoration and ThemeDecorations apply authored decorations.

For custom markup use useThemeSDK, useThemeSnapshot, useAnswerSelection,
useThemeElement and useThemeAnimation. ThemeMotion accepts a shared stage preset,
duration/delay and optional host identity/time. themeControlLabels(locale)
provides the native localized control labels. themePresentationLabels(snapshot)
provides the shared static presentation text; optional semantic overrides such as
tadazzShow.v4.questionLabel come from the exact active language in the theme
descriptor. The v4 host sends only allowlisted static text; v0-v3 builds retain
the old snapshot shape. Use the SDK controls for actions and numeric counters.
A custom visual component does not
need to reimplement voting, clocks, result timing or animation lifecycle.

Shared answer entrances are cascade-drop, magnetic-flip and snap-build; native
uses the theme's usual motion. Select defaultAnswerEntrance in the descriptor or
an answerEntrance override in Studio/Theme Builder. Semantic cards animate
successively in their existing layout. Pause/resume, reduced motion, late
admission and replay use the host clock. Display entrances never delay player
controls. Existing markup can opt in with data-tadazz-answer, badge/content
markers and the corresponding data-studio-element IDs.

The v3 snapshot includes single/multiple/numeric question content, public answer
artwork/display/alt fields, estimation settings/results, media and mediaSlots,
scene timing/text/layout, answerRecap, fullShow public scene state, teams,
lobby/joining/roster fields and personal/final summaries when applicable.
Presentation contains resolved tokens, background treatment, slot variants,
shared motion, bounded element styles and editable-element declarations.
Private account data and unrevealed solutions are never presentation inputs.
A phase marked classic in sandbox.slots explicitly chooses the compiled stage;
implemented numeric or media scenes can retain the external theme's design.

## Edit an installed external theme

list_themes includes exact theme versions installed for the current account.
Use select-theme through apply_game_edit for a draft or apply_studio_game_edit
for a saved game. Editing, undo, replacement, preview and export retain that
same version. list_editing_assets returns admitted built-in or private package
references; private /media/ paths remain account protected and grant no public
access. Games may reuse their own package media even when it is not listed as a
theme asset. Request video or lottie assets with their matching purpose; set
media.type or scene mediaType for video/audio, and use lottieUrl or
overlayAnimations[].assetUrl for Lottie. Background and answer-image choices
contain only images. Do not copy another account's media or invent asset digests.

Choose its exact id/version in Studio or /studio/theme-builder. Installed external
themes use the same shared entrances, visual/audio slots, global/card/role
overrides, history, save, publish and restore. Builder documents retain the exact
installed definition snapshot and publication binds the account-installed runtime
build digest. Metadata cannot install code or grant cross-account access.

Declare custom editable elements with stable theme: IDs, localized labels and
explicit allowed properties. Render ThemeElement or spread useThemeElement(id)
attributes onto custom markup. The Studio canvas then supports the same semantic
selection, outline, hover, inline content edit and local design reset. Editing
messages are enabled only in the authoring context; the parent editor owns
validated writes and history. Use only admitted assets and the authorized
catalogue returned by the current operation; do not invent public asset URLs.
`
