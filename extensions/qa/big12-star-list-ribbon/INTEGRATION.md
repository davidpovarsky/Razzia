# Big12 blank ribbon integration

Status: **source implementation; native gate not run**.

The asset-only commit 7445a395ee739dd1f798588781d20ba0bb2d521a preserves the original 380×270 storyboard at native resolution, the full original art lineage, both exact generation prompts, and the selected alpha-review proof. It does not claim that the reconstruction is pixel-identical to the original. The selected transparent ribbon is a faithful high-resolution derivative, never an upscaled storyboard crop. The asset-only README and provenance remain the unchanged historical receipt for that commit.

Product commit 1dd3480852fa3c341fc7d2a1934ae267151cb76d changes only the owned Big12StarListArt.tsx, big12-star-list.ts and big12-star-list.css files. The existing two-line integration in the shared Leaderboard and the actual registry/helper tests are unchanged from a4b56c79841fed41bcdc7e281f494e14dec019f9. Native player names, scores, rank/score animation, authoring, Stage, controller and shared theme logic are untouched.

## Original image geometry and live title

The selected image is 2163×727 PNG RGBA, 1,161,139 bytes, SHA-256 cb0d3108fa0ad25e291949d4a4b2987ce71cbb039bfc5188b3043f03cdd21b8b. At alpha threshold 8, its visible content is x=40, y=135, width=2079, height=436. The original PNG bytes remain unchanged.

The wrapper positions this visible rectangle, then clips the PNG's transparent margins. It preserves the image's original aspect ratio. The existing native heading is centered on the opaque broad face x=330, y=215, width=1500, height=215, measured in original image pixels. A source-only pixel read found minimum alpha 253 in all 322,500 pixels of that face. This proves the source rectangle is opaque; the actual glyph fit still requires the native gate.

On projector layouts the visible ribbon starts at logical x=480/y=0 and is 1300 pixels wide, ending around y=272.6 before the unchanged first plaque at y=276. At viewport width ≤900, it starts at x=700/y=0 with width 780; its visible height is about 163.6. The first plaque is moved to y=170, with five existing 150px rows and 5px gaps ending at y=940. The native 142px name slots, physical column direction, Hebrew text direction, real rank/score values and authored heading ink remain intact. These are intended source coordinates, not observed screenshots.

The blank ribbon is decorative (aria-hidden, empty alt); the live native h2 remains the title for assistive technology and supports authored values. The effective-state ownership guard is reused unchanged: typography and inherited native defaults preserve the original composition, whereas an authored backdrop, custom geometry, another theme or a final podium preserve their native alternate layouts. A missing ribbon image falls back to the prior trophy/header layout. A missing trophy retains the original whole-component fallback.

## Separate successor verification

The original a4b56c7 component gate and its binding remain immutable and unlaunched. The successor reuses every original matrix cell, actual native Stage/registry/controller, exact baseline components projection, source checks, real helper tests, native pause/resume/replay and runtime closure requirements.

Added checks require the pinned served ribbon identity, decoded image dimensions, decorative semantics, one editable heading, glyphs within the measured opaque face, an effective 12px title floor, no ribbon/plaque overlap, and real replay remount. Additional English and Hebrew edited-title phone cases preserve their actual text. They do not establish support for arbitrarily long headings.

Planned counts: 24 actual registry/helper tests; 12 before static cases; 34 candidate static cases; 2 motion cases; 52 PNGs; 2 videos. Native results, screenshot review, application acceptance with a fresh private game and real joined participants, physical devices and deployment remain pending. The frozen E17 app artifact does not contain this repair and cannot serve as adopted application evidence.

The bounded successor launcher uses its own binding, evidence directory and unique unit. Source-only preflight does not launch the unit, import a configuration, bundle application source or open a browser.
