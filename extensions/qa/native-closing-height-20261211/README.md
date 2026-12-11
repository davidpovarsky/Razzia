# Original NQ / Time Closing frame: before evidence

Product candidate: [`fa9e39d7140f205ec03445aaa6a3dc2a20cd8450`](https://github.com/davidpovarsky/Razzia/commit/fa9e39d7140f205ec03445aaa6a3dc2a20cd8450), parent `8d9b8223425807246995f18b2cf64843ffbd6398`. This child contains QA evidence only.

These are exactly two original **before** PNGs from source `8940ee97283bfc0b1c91a162f3f46b2d47a54b0e`, hosted run `48781811245`, authenticated native package inspection. Both were opened for visual review. The Closing source was unchanged by the intervening leaderboard-only repair.

| Existing case | PNG / viewport | Recorded document | Observed limit |
| --- | --- | --- | --- |
| Number Quest, EN desktop Closing | 1365 × 768 | 1365 × 806 | Bottom outer frame/gutter extends below the viewport. |
| Time Travellers, EN desktop Closing | 1365 × 768 | 1365 × 806 | Bottom outer frame/gutter extends below the viewport. |

Title, subtitle, artwork and logos are visible and readable in these frames. This is **not a missing-text finding**. The recorded native snapshots use `cardKind: closing`, `finalLeaderboard: false`; they do not establish native Winner or public Closing acceptance.

## Exact source repair

The shared outer scene adds `clamp(24px, 5vh, 60px)` bottom padding around a Closing child whose minimum height is already `100dvh`. At 768px this adds 38.4px, consistent with the recorded 806px document. The candidate adds only `padding-bottom: 0` to each unique Closing scene selector and updates the two style manifest pins. It preserves original fonts/art/text, natural long-content growth and scrolling, Winner, and the earlier leaderboard fix.

Static diff, exact inverse and manifest-pin checks passed. **Candidate runtime is NOT RUN; after screenshots: 0.**

## Before images

![Number Quest original EN desktop Closing before](number-quest-en-desktop-closing-before.png)

![Time Travellers original EN desktop Closing before](time-travellers-en-desktop-closing-before.png)

## Pending bounded acceptance

Rebuild the two canonical packages at the exact candidate and rerun only these two existing EN 1365 × 768 Closing snapshots: “QA — Thanks for playing” / “Until our next game together”, paused and reduced motion. Open both after PNGs, inspect the complete bottom frame, and confirm document fit for these fixed strings without changing content or font metrics. Longer authored content must retain natural growth; no global fixed-height assertion is intended.

This gallery establishes no public-provider, authenticated transport, install/save/reopen or production acceptance. `EVIDENCE.json` contains source/image hashes, original report and review paths, copied snapshots and durable Inbox handoff `msg-f672572ca6654513a828e1048d80fdfb`.
