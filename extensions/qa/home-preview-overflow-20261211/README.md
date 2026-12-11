# Home preview overflow correction — source candidate

**Product commit:** `4d79cf42d31ca98761aa9f3de29fb5503e487891`, direct child of `07386c78a91f8e6ba8f515de7fe7dba276dd7219`. Status: **source checked; rendering pending**. No after image, browser run or passing visual claim is attached to this candidate.

## Observed problem

The retained 073 Hebrew desktop question, leaderboard and winner images are visibly shifted right and clipped. The old e27 counterparts are centered and complete. Both full question viewports are 1363×936 and the preview box stays at x=44/y=123 with width 751.15625 and height 510.984375. The question’s children, including Play, shift 257px; the later phases shift 188px. Their widths, fonts and vertical positions remain unchanged. EN desktop and HE phone horizontal positions are unchanged.

[The e27 originals](https://github.com/davidpovarsky/Razzia/tree/20af991bb7bf8a7f210662504a06252efee53599/extensions/qa/home-preview-e27-20261211) and [the 073 originals](https://github.com/davidpovarsky/Razzia/tree/b9a76e129b937d7a239ded7b606123b959babb9e/extensions/qa/home-preview-073-20261211) remain intact. The latter driver’s raw FAIL and all 11 original finding strings remain; those strings did not catch this horizontal raster defect. Successful physical process closure is a separate result.

The complete frontend input comparison finds one changed input: the intended phone points-label CSS. After normalizing 24 source-directory strings and removing only that mobile CSS block, the new JavaScript is byte-for-byte the old e27 JavaScript. Their main compiled stylesheet is identical. This excludes another bundled-code change as the explanation; it does not prove the precise browser event that moved the content.

## Minimal change and reasoning

The sole product change is `overflow: hidden` → `overflow: clip` on `.homepage-show-preview`, with one intent comment. The original 073 phone 12px/1.25 points labels, fonts, translated copy, RTL layout, artwork, scene grids and animations are preserved.

The component is a fixed absolute viewport (`position:absolute; inset:0`) with no application scrolling commands. Its scenes, Play button and decorative beams are positioned children. The beams intentionally extend 25% beyond the viewport and rotate. `hidden` clips but still creates a programmatically scrollable container; `clip` clips without permitting scrolling. This matches the component’s non-scrolling purpose. The existing absolute positioning already provides an independent formatting context, so no `flow-root` or other layout declaration is added. The root has no border or padding; parent rounded-stage clipping and nested FitText overflow remain unchanged. See [CSS Overflow 3](https://www.w3.org/TR/css-overflow-3/#valdef-overflow-clip) and [CSS 2 block formatting](https://www.w3.org/TR/CSS2/visuren.html#block-formatting).

**Cause limit:** internal RTL scrolling is strongly consistent with the fixed root and uniform child offsets, but the old driver did not record `scrollLeft`. The source change is not represented as already visually proven.

## Integration boundary

Apply the narrow commit onto a composition that preserves e27→073. Exact named Engineering composition c6b2ec6 has e27 Home bytes; the later observed local working HEAD eaa842ab has older locale/RTL/glow code. This is a local source observation, not a deployment verdict. Keep newer Engineering changes and the full Home language/RTL/glow/phone work; do not overwrite an entire current stylesheet from this sparse checkout. The machine-readable evidence lists both exact component/CSS hashes.

## Reproduce acceptance through the existing Home route

Use the existing original Home compile → real external closure → unchanged binder → separately admitted capture route. The previously consumed 073 launch packet is referenced in EVIDENCE.json for its exact recipe; it cannot be reused under a new source label. Bind a fresh source/readset to this commit, retain every prior temp/output in the existing aggregate accounting, and use fresh attempt names under the same reviewed controls. This source commit grants no runtime.

Retain the original three journeys: EN 1363×936, HE 1363×936, HE 390×844. Each uses ordinary Play/Pause and the real 20-second question/answers→leaderboard→winner traversal. Preserve the original 12 PNGs (question crop, question viewport, leaderboard, winner for each case), assertions, 40-second case limit,150-second wall/140-second active limits, 1 GiB RSS, 80 MiB per-phase outputs, 128 MiB aggregate retained/current temp, one worker and zero retries. Keep fresh owner RAM 4,635,717,632 B / tmpfs 536,870,912 B and the existing closure/source/asset checks.

Open all 12 images. Specifically check the Hebrew desktop question, all four answers, ranks/names/scores, winner and Play remain inside the stage across the ordinary pause transitions; retain EN layout and phone 12px labels. If a future separately reviewed diagnostic records overflow/scroll offsets, report them independently without weakening or replacing old assertions. No new driver or case suite is created here.

## Source checks

`git diff --check` passed. Removing the one comment and restoring `hidden` reproduces the exact 073 CSS bytes. The sole product file is recorded in EVIDENCE.json. No Node, formatter, tests, compiler or browser ran for this successor. The initial new sparse checkout encountered the existing nested-alternates depth limit; only its own alternates metadata was flattened to the same seven pre-existing stores, with no source/object/dependency copy or predecessor mutation.
