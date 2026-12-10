# The Big 12 — native Star List composition

Original task: https://app.asana.com/0/0/1221199798869966

The approved leaderboard places a gold trophy with a raspberry bow at physical left and five substantial live player plaques at right. The previous native implementation already owned the five-to-one reveal, scores and final podium; its interim composition had no trophy and used the shared full-width rows.

This change adds a decorative component to the existing `LeaderboardV4`. Its guarded stylesheet places those same native rows beside the original-design trophy. It does not create players, score data, rank logic, a replacement renderer, customer content, or a second podium. Long names retain the existing `StageFitText`; score animations and pause remain owned by the existing engine. The glint is decorative and respects both stage pause and reduced motion.

## Source and derived artwork

`source/04_How_to_play.png` is the complete approved 1672×941 source, preserved unchanged from the original collection. The selected transparent trophy/bow/plinth is a **derived imagegen extraction**, including completion of the small lower cylinder hidden by the source caption. It is not described as an exact pixel crop or as a newly approved final asset. The original small leaderboard panel establishes composition only and is never shipped or enlarged. Full hashes, Drive ID and the exact built-in imagegen prompt are in `provenance.json`.

## Preservation

The decorative component stays absent for other games, empty or ordinary paged leaderboards, the three-place podium, and effective authored media/backgrounds or changed title/leaderboard placement at show, role or card scope. It reads actual resolved theme choices, so rejected stale selections and explicit inherited defaults cannot remove the original composition. Typography edits retain the native authoring CSS precedence and leave the trophy in place. Same-origin relative/absolute asset identity is resolved only with the renderer document.baseURI; a foreign origin or distinct query/fragment remains authored media. An image-load failure removes the decoration and its stylesheet, preserving the previous native layout. Names, ranks and actual score spans remain in their original DOM and use the original animation hooks.

## Verification status

An earlier six-case structural-fixture check passed at the initial source checkpoint, but it is superseded by the current test suite using the actual ShowThemeRegistry, resolveShowTheme, resolveThemeBackdrop, role/card inheritance, registered versions and native elementStyleCss. The current project Vitest suite is prepared and NOT_RUN. Formatting and exact integration-hunk checks are recorded separately. No application build, browser launch, full native journey, physical device test, independent visual acceptance or deployment is claimed.

The native acceptance pass must inspect the real Star List with actual player data, one through five players, long English/Hebrew names and large scores, portrait/landscape/projector sizes, the five-to-one reveal and pause, reduced motion, and separate final podium/winner. Verify the transparent prop on the real background and capture the exact source revision. Preserve all existing questions and custom games.

## Native motion source contract

The emitted stage attributes are real: TadazzV4Stage supplies data-reduced-motion and data-scene-paused. Its imperative pause also delegates to TadazzV4Motion.pause, which collects root.getAnimations({subtree:true}) and pauses the CSS pseudo-element animation; resume plays those captured paused animations. Replay calls start, advances the leaderboard contentRevision and remounts the scene root, restarting decorative CSS. This is a source-contract trace, not an executed animation/browser result. The native gate still must measure pause/resume, replay and reduced motion.

## Remaining source fidelity difference

The small original Star List panel includes a pink ribbon behind the heading. This bounded change retains the current native header with readable dark raspberry ink; it does not yet reproduce that ribbon. The tiny board is never enlarged into a runtime asset. This difference and the derived prop remain pending owner/native visual acceptance, and this work does not complete the entire Big12 design task.
