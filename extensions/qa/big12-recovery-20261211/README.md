# Big12 Star List recovery

Recovered the existing original-derived trophy/ribbon component onto the verified `2fa1fb9c` release. The original player list, names, scores, pagination, five-to-one reveal and final podium remain owned by the existing renderer. The decoration is limited to the populated interim Star List and withdraws for effective custom media/layout or failed images.

The two PNG assets are recovered byte-for-byte. They are previously generated derivatives of original Big12 references, not newly generated work or exact approved pixel crops. The retained provenance records this distinction. The heading and all player data remain editable native text.

## Shared hookup owned by the coordinator

In `tadazz-v4/components.tsx`, import `Big12StarListArt` from `../celebrations/Big12StarListArt` and render `<Big12StarListArt data={data} />` inside `LeaderboardV4`, immediately before `header.leader-head`. No shared file is included in this recovery commit. In particular, current image-answer badge contrast and spacing remain untouched.

## Checks

Run the retained resolver/authoring contract suite against the current source: `node node_modules/vitest/vitest.mjs run src/presentation/celebrations/big12-star-list.test.ts --maxWorkers=1 --no-file-parallelism`, from `extensions`. Actual result is recorded in the handoff.

Native before/after rendering, long English/Hebrew names, large scores, one through five players, projector/iPad/phone layouts, pause/resume/replay and independent visual acceptance are still required. A model test pass is not visual acceptance or deployment.

## Big12 heading typography

Current release source gives the native instructions/finale `.interlude-title` a `1000` weight, `-0.085em` letter spacing and inherited glow. The separate `big12-scene.css` keeps the existing typeface and ink, restores natural spacing at weight 800 with 1.12 line height, and removes text shadow only in Big12's native interlude panel. It does not change other game families or question/answer typography.

The coordinator imports `big12SceneCss` from `../celebrations/big12-scene.css?inline` into `TadazzV4Stage.tsx` and emits it beside the existing celebration stylesheet. This source correction still requires the actual before/after heading capture, including long EN/HE titles.
