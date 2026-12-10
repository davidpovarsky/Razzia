# Big12 native Star List component gate

Status: **prepared, not run**. This gate must receive the Design/Quality runtime reservation before launch. It does not install a theme, create a game, join a participant, change customer content, publish, merge, or deploy.

## Evidence boundary

The fixture imports the actual repository `TadazzV4Stage`, its controller, registered theme resolver, theme provider, native backdrop, native leaderboard rows, native text fitting, and native score/rank animation. The five names and large scores are explicitly synthetic component inputs. Every screenshot carries that label; the report records `joinedParticipants: false` and `independentVisualAcceptance: false`.

The baseline projects only the exact base `components.tsx` blob from `bfa3bdc455727255f8340335de5131045bb0ce4b` into the real native source graph. The candidate uses the current file. The source preflight proves that removing the one new import and one decorative insertion byte-restores that baseline. No Stage, motion, row, score, authoring, socket, or viewer implementation is duplicated in the fixture.

The independent full application gate remains separate. It needs Engineering's next adopted app artifact containing this product source, a fresh private QA game, and actual joined participants. The old E17 app artifact does not contain this repair. Historical Dec7 public-preview screenshots used native Sample player data and cannot establish joined-player acceptance.

## Prepared coverage

| Phase     | Scope                                                                                                                                                                   |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Models    | 24 assertions through the actual registered theme resolver, slot/backdrop resolution, scoped authoring helpers, and effective-state ownership guard.                    |
| Before    | Chromium and WebKit, English/LTR and Hebrew/RTL, projector, tablet, and phone: 12 native captures.                                                                      |
| Candidate | The same 12 cells; 7 authored/default/theme guards per engine; one-entry and separate final-podium guards per engine.                                                   |
| Motion    | Both engines: real fifth-to-first rank and score animation, CSS glint, native pause/clock hold/resume, actual replay remount and clock reset, terminal rows, and video. |

The static matrix uses 1920×1080, 820×1180, and 390×844 browser viewports. Its Stage surfaces are 1920×1080, 806×453.375, and 376×211.5. This is viewport emulation of the native 16:9 component, not physical hardware testing or proof of the complete application's mobile layout.

The geometry checks retain exact names, ranks and final scores; examine rendered text ranges and row bounds; require a 12 CSS-pixel primary-text floor and 10-pixel secondary-points floor with subpixel tolerance; detect row/text/trophy overlaps; and verify English/Hebrew direction and glow removal. The visible trophy bounds use decoded alpha pixels, not transparent image margins. The guard cases exercise typography, explicit inherited defaults, same-origin absolute default artwork, authored fill, authored media, custom geometry, and another theme.

The original-derived prop is served only at its pinned source bytes: 1180×1333 PNG, SHA-256 `eff7814d4dcd4fe7c1de4ca7da2d4d12b6083a5122977bb5f1907a724ee4714b`. It was extracted with imagegen from the full original reference and is a labelled derivative, not an exact crop. The original full PNG remains in `source/04_How_to_play.png`; its hash and the original ZIP are recorded in `provenance.json`. The tiny 380×270 Star List storyboard is a layout reference only and is never shipped or upscaled.

## Required visual review

Open the actual PNGs and both motion videos after execution. Check the original physical-left trophy against the five native plaques, the lower-right flower and frame, long names, large scores, rank prominence, Hebrew ordering, and the original art's apparent scale. Assertions do not substitute for this review.

Remaining source fidelity gap: the tiny original Star List reference shows a pink ribbon behind its heading. This bounded candidate retains the existing native heading with dark raspberry ink and no glow. The ribbon is not recreated and the whole Asana task must not be marked complete. Desktop plaque placement against the original lower frame remains a visual unknown until the native gate is opened.

## Exact-source execution contract

`SOURCE_BINDING.json` lives outside the repository in the owned evidence directory. It freezes product/QA commits, the two-line shared integration, fixture import resolutions, source and public-asset hashes, direct dependency aliases, module entries, browser executables, the own-tree Vitest config, the baseline projection, and the authorized source delta.

The existing pnpm dependency store is read-only. The fixture resolves from a real existing QA directory. Its public asset server permits only pinned local assets and its browser contexts reject external requests. No installation, fallback browser download, copied application engine, fake server, or customer fixture is used.

Pure source/hash/resolution preflight is permitted while waiting:

```bash
python3 extensions/qa/big12-star-list/run-native.py preflight --binding /mnt/development/projects/tadazz-quality-private-20261207/big12-star-list-design-494bee86-20261210/harness-prep-v1/SOURCE_BINDING.json
python3 extensions/qa/big12-star-list/owned-runtime.py plan
```

After a specific runtime reservation only, the one-attempt owned launcher is `owned-runtime.py launch`. It runs the models, before and candidate phases serially under a unique systemd unit: 110 seconds work, 115 seconds runtime plus 5 seconds stop, 2 GiB RAM, no swap, 100% CPU, and 512 tasks. These are caps, not measured consumption. A failure is preserved without an automatic retry.

After termination, `owned-runtime.py capture` records the exact invocation, PID/start ticks, cgroup, configured caps, observed descendants and loopback ports. It requires all observed process identities gone, the exact cgroup absent and ports closed. Browser or test exit alone is not physical-closure proof.

Reports, source input hashes, built bundle inputs, screenshots and videos stay in the owned evidence run directory. Even a passing component run leaves independent visual review, adopted-app host/display/player acceptance, physical devices and deployment pending.
