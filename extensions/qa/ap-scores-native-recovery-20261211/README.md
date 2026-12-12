# Approved family scores — native visual handoff

Product head: `45dbbadda66f394edccdc1a7b8ce010b8cc7bedb`
Base: `2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7`
Branch: `design/tadazz-ap-scores-recovery-20261211-a98c060f`

## What this wave fixes

Long scores left the authored leaderboard rows in Royal Quiz, Magic Storybook, Sports Arena and Retro TV. Long team names also escaped the Royal bottom score strip, and Sports names and scores escaped the top panels. These were opened in actual Chromium captures of complete current source, with the existing approved artwork and production fonts.

The two source commits are `27164a09eab9b9a1bfbac44a1f7b9e463d8c6af3` and `45dbbadda66f394edccdc1a7b8ce010b8cc7bedb`. They change only:

- `extensions/src/presentation/original-themes/ApprovedThemeScene.tsx`
- `extensions/src/presentation/original-themes/approved-theme.css`

The approved release now reserves measured name and score slots with the existing StageFitText component. Point labels have a separate line. Rows with more than six score digits receive a wider score column, with symmetric inline padding. Long score strips use separate name and score rows. Sports keeps its existing materials and receives an explicit gap between those rows.

All names and numbers remain complete. Source paging, ordering, team identity, labels, Studio element hooks and all game data remain authoritative. This wave does not write customer data. The shared School and legacy OriginalLeaderboard source is unchanged. The Royal `067a` text numeral remains its original `#041025`; no palette, font, artwork or timer logic was changed.

## Actual visual verification

Open `index.html` for three before/after pairs. The gallery copies the original PNG bytes without resizing, recompression or editing. Every gallery “after” image was captured at the exact final product head above.

The full evidence directory on the development host is:

`/mnt/development/projects/agent-evidence/tadazz-design-recovery-a98c060f/apv4-original-audit-v1`

| Pass | Source | Scope | Result |
| --- | --- | --- | --- |
| native-current-01 | 2fa1fb9c | 10 current-source cases | Actual score/name overflow confirmed; old QA oracle mistakes retained in the raw report |
| native-candidate-01 | 27164a09 | 12 focused cases | Overflow removed; visual review requested larger long scores, RTL gutters and an explicit Sports gap |
| native-candidate-02 | 45dbbadd | 7 focused cases | No runtime errors, failures or geometry findings; all final PNGs opened |
| native-final-sealed-01 | 45dbbadd | 1 Royal bottom strip still | No compiler calls; 2,517 final input hashes verified; PNG opened and byte-identical to the earlier corrected strip |

Final projector measurements are 34–36 px for leaderboard names, 53 px for Royal/Magic scores, 40.7–53 px for Sports scores and 49.9–53 px for Retro scores. Royal capsule names stay 23 px and scores 36 px. The Sports long-name panels use approximately 22.2 px names and 47 px scores. These are actual logical pixels at 1920×1080, not a claim about phone readability.

Current School 1.1.0 was identified by the native Stage marker and produced identical PNG bytes before/after: `dc4635ec97a7b02dd4b24c9a1ebf0b059951776ec011f32c841df74eaf147bb4`. The legacy Royal 1.0.0 control was also byte-identical in the first candidate pass, and the final follow-up only changes approved 1.1 selectors. Royal five-image result output remained byte-identical to the current baseline in the first candidate pass.

The native harness uses real TadazzV4Stage, ShowThemeScope, resolveShowTheme, the production i18n provider and label hook, production CSS/Tailwind and the original public asset bytes. Input text and scoring are deterministic QA fixtures; image-result controls use an explicitly synthetic image. Nonlocal and write requests are denied.

## Corrections to QA assumptions

Raw earlier reports are preserved; no failed report was rewritten to a pass.

- Royal's exact numeral navy is `#041025`, not the panel navy `#081731`. The first oracle used the latter incorrectly.
- Native countdown initialization uses `seconds`. The first Neon “three seconds” input supplied only remainingSeconds and therefore rendered 00:25. The corrected input supplies seconds:3 and its actual 00:03 PNG was opened.
- Historical School 1.0 is a Classic-based gallery renderer. Its byte preservation did not establish current School acceptance. The final comparison explicitly uses School 1.1 and verifies the native marker.
- Nested span box ranges initially overstated a Sports text collision. Final observation additionally records leaf text ranges, and the product now reserves a visible 8 px row gap.

## Independent acceptance instructions

Use the exact product head or a composition containing both source commits. Preserve the independent Crown winner hunks added at the end of approved-theme.css; this patch modifies separate existing sections. The real six confirmed defect states are four long-score leaderboards plus Royal and Sports long-name score strips, with English and Hebrew inputs and scores from 999,999 through 1,234,567,890.

The retained `harness-candidate-02` and `harness-final-sealed-01` directories contain the exact runner, fixture and syntax receipts. Native ports 45420 and 45430 must be coordinated with current owners. Dependency resolution uses the existing phone-recovery extensions/package.json; no package compiler or dependency installation is needed for this wave. Every original approved asset remains unchanged.

This is bounded native renderer evidence. Physical devices, WebKit, authenticated host/preparation flows, animation timing, persistence, independent QA acceptance, merge and production deployment are not asserted by this wave.
