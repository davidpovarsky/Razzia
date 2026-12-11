# Perfect Pair native instructions

The original How to Play reference has three emerald panels, a gold microphone,
a phone and a trophy. This component restores that composition with separate
artwork and live localized text. The phone depicts the existing physical-keypad
interaction, including all twelve keys, in the original emerald/gold palette.

The built-in Perfect Pair template uses the existing `phone-instructions`
animation preset. Its semantic identity survives authoring save/reopen. An
optional authored title remains native and editable. No title-string or random
scene-ID recognition is used, and no stored customer game is migrated.

The three panels use the existing `full-step` native animation targets, so the
existing stage controller owns their timing, pause, replay and reduced-motion
behavior. Background artwork is static. Typography consumes the stage's actual
`--show-theme-font` and keeps the approved opening-cover serif choice; theme and
text-style changes remeasure the native fitted heading. The native generic phone instructions
remain unchanged for other selected themes.

The cream decorative backdrop applies only to the original declared theme
background. Effective custom media, fill, treatment, alternate background and
background-element styling stay under the native stage. The actual visual-slot
context is respected, including authored interludes, and same-origin URL
normalization uses the current document base rather than guessing its origin.

The artwork is derived from the approved original `05_How_to_play.png` by the
built-in image generator: background extraction and foreground removal only.
It is not described as pixel-identical to the flattened reference. The original
source ZIP and PNG are retained in the source evidence. `artwork-provenance.json` records
the source and generated/runtime hashes. Runtime WebP encoding preserves every
alpha byte; it makes no geometric edits or resizes.

This work has not yet passed native browser visual acceptance. Verify the actual
component in Chromium and WebKit, English/Hebrew, all twelve phone keys, authored
long titles, actual caption contrast/overlap, and native pause/replay. The public
phone preview's shared landscape-only stage contract is a separately owned
responsive issue; this component does not borrow School's private height variable.
