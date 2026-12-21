# Number Quest original presentation package

This is the source for `number-quest-original@1.2.0`, a portable React theme using
the public `@tadazz/theme-sdk`. It does not register code in the host application.
The existing `number-quest@1.0.0` and poster-only `number-quest@1.1.0` definitions,
saved games, public catalogue, engine and translations are unchanged.

## Original design and live data

The eight layouts follow Goldy's original Number Quest HTML: opening, lobby,
round introduction, question, answer reveal, leaderboard, winner and closing.
`original-artwork.provenance.json` records all ten original SVG hashes and the
source HTML. The JSX adaptation keeps their geometry, colours, filters and
decorative numbers. The poster is the exact corrected v2 asset. The logo is the
existing native `tadazz-show/motion/logo.webp`, reused without conversion to fit
the package compiler's existing output budget.

Question data, joining details, timing, results, scoring and winner authority
come from the host's public snapshots. No demonstration room code, roster,
question, round number or score from the concept HTML is installed as content.
The package contains no game. Its intended private acceptance path applies the
theme to the existing Number Quest game in an isolated test account.

`RoomJoin`, `Timer`, answer components, percentage fill, `Leaderboard`, media
slots, shared entrances and Studio elements retain the native SDK behaviours.
The question component retains its identity across clock and reveal updates.
Private participant details are rendered only in the permitted manager view.
A trophy needs an explicit final result with a first-place entry; noncompetitive
closings never infer a winner. Tied first-place entries remain tied.

The theme includes copy for all nine current interface languages. Native control
labels use `themeControlLabels`; locale direction and pause/reduced motion use
`ThemeStage`. Phone numbers and the PIN remain isolated LTR content. The original
SVG artwork is not mirrored.

All 15 visual slots and 16 audio events retain the native descriptor contract.
The 11 package phases use the authored SDK layout. Other supported cards retain
their public content and native media slots. Explicitly silent variants remain
silent; non-silent audio inherits platform ownership. The theme never creates
its own clock, audio player, socket connection or score calculation.

## Build and install through the native package path

From the repository root, use the existing CLI with a fresh private output path:

```sh
node --import ./extensions/node_modules/tsx/dist/loader.mjs \
  extensions/qa/package-authoring.ts pack \
  extensions/theme-packages/number-quest-original/1.2.0 \
  /approved-private-evidence/number-quest-original-1.2.0.tadazz

node --import ./extensions/node_modules/tsx/dist/loader.mjs \
  extensions/qa/package-authoring.ts inspect \
  /approved-private-evidence/number-quest-original-1.2.0.tadazz
```

The packer reuses the original inventory/media/schema inspector and rejects
unexpected files, symlinks or mismatched descriptor references. Build that exact
archive in the existing pinned, unprivileged, networkless package worker. Upload,
build and install it through authenticated `/api/packages` or the native Packages
panel. Accept the server-owned runtime pin; never manufacture a build receipt.
Private install does not require optional human review, per the current native
contract. It does not authorize marketplace or platform publication.

## Acceptance state

Source implementation is prepared. Packaging, compiler qualification, actual
private installation, browser rendering and live gameplay acceptance are pending.
The earlier v2 poster review and 84 + 43 cover-contract tests do not cover this
package. The original v1 cover contrast failure remains preserved.

Required native acceptance uses the exact package, original React app and
Socket.IO server in an isolated test account: install/select/save/reopen,
Preview, all eight real scene layouts, host/player/display, real PIN and dial
numbers, actual answer submission and scoring, pause/resume/reload, all 2–5 answer
layouts, multi-choice/estimation/media, no early correctness, repeated reveals,
zero responses, ties and noncompetitive closing. Inspect screenshots at desktop,
iPad portrait/landscape, phone and projector sizes in English and Hebrew;
verify every remaining interface language and review motion using frame sequences.

Catalogue binding is intentionally separate. The portable installer reserves
built-in theme IDs and provides no marketplace endpoint. Any future global
catalogue integration must use the supported platform publication path and the
same public SDK; it cannot bypass the reserved-ID or runtime authority checks.
