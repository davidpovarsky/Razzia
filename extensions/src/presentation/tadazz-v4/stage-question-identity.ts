import type { TadazzV4Data, TadazzV4Scene } from "./types"

export interface StageQuestionIdentity {
  round: number | null
  number: number | null
  totalQuestions: number | null
}

const knownNumber = (value: number | undefined): number | null =>
  typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : null

/** A leaderboard can mount without a preceding question after a seek or reconnect. */
export function stageQuestionIdentity(
  data: TadazzV4Data,
  scene: TadazzV4Scene,
): StageQuestionIdentity | null {
  const round =
    scene === "leaderboard"
      ? knownNumber(data.round)
      : Math.max(1, data.round ?? 1)
  let number: number | null = null

  if (data.showQuestionNumber !== false) {
    number =
      scene === "leaderboard"
        ? knownNumber(data.number)
        : Math.max(1, data.number ?? 1)
  }

  if (round === null && number === null) {
    return null
  }

  return { round, number, totalQuestions: data.totalQuestions ?? null }
}
