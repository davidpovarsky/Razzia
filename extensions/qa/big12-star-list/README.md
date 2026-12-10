# The Big 12 — native Star List composition

Original task: https://app.asana.com/0/0/1221199798869966

The approved leaderboard places a gold trophy with a raspberry bow at physical left and five substantial live player plaques at right. The previous native implementation already owned the five-to-one reveal, scores and final podium; its interim composition had no trophy and used the shared full-width rows.

This change adds a decorative component to the existing `LeaderboardV4`. Its guarded stylesheet places those same native rows beside the original-design trophy. It does not create players, score data, rank logic, a replacement renderer, customer content, or a second podium. Long names retain the existing `StageFitText`; score animations and pause remain owned by the existing engine. The glint is decorative and respects both stage pause and reduced motion.

## Source and derived artwork

`source/04_How_to_play.png` is the complete approved 1672×941 source, preserved unchanged from the original collection. The selected transparent trophy/bow/plinth is a **derived imagegen extraction**, including completion of the small lower cylinder hidden by the source caption. It is not described as an exact pixel crop or as a newly approved final asset. The original small leaderboard panel establishes composition only and is never shipped or enlarged. Full hashes, Drive ID and the exact built-in imagegen prompt are in `provenance.json`.

## Preservation

The decorative component stays absent for other games, empty or ordinary paged leaderboards, the three-place podium, and authored background/variant/title/leaderboard overrides at show, role or card scope. An image-load failure removes the decoration and its stylesheet, preserving the previous native layout. Names, ranks and actual score spans remain in their original DOM and use the original animation hooks.

## Verification status

Six pure guard scenarios passed in the source-preparation Node runner. The committed test uses the existing Vitest convention. Formatting and exact integration-hunk checks are recorded separately. No application build, browser launch, full native journey, physical device test, independent visual acceptance or deployment is claimed.

The native acceptance pass must inspect the real Star List with actual player data, one through five players, long English/Hebrew names and large scores, portrait/landscape/projector sizes, the five-to-one reveal and pause, reduced motion, and separate final podium/winner. Verify the transparent prop on the real background and capture the exact source revision. Preserve all existing questions and custom games.
