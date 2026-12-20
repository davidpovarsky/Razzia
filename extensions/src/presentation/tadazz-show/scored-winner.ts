import type { RuntimeSnapshot } from "../../core/packages/protocol"

type WinnerSnapshot = Pick<
  RuntimeSnapshot,
  "phase" | "cardKind" | "scene" | "media" | "finalLeaderboard" | "leaders"
>

export function scoredWinnerFromSnapshot(snapshot: WinnerSnapshot) {
  const scoreFinale =
    snapshot.phase === "closing" &&
    (snapshot.cardKind === "finale" ||
      (snapshot.cardKind === "closing" &&
        (!snapshot.media || snapshot.media.type === "image")))
  const scoredAnimation =
    snapshot.phase === "interlude" &&
    snapshot.cardKind === "animation" &&
    snapshot.scene?.preset === "grand-finale" &&
    snapshot.finalLeaderboard === true

  if (!scoreFinale && !scoredAnimation) {
    return null
  }

  const first = snapshot.leaders.find(
    (leader) =>
      leader.rank === 1 && Number.isFinite(leader.score) && leader.score > 0,
  )
  if (!first) {
    return null
  }

  return {
    names: snapshot.leaders
      .filter((leader) => leader.score === first.score)
      .map((leader) => leader.label),
    score: first.score,
  }
}
