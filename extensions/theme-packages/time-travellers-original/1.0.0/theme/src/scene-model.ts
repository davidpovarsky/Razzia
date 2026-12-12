import type { ThemeSDK } from "@tadazz/theme-sdk"

export type Snapshot = ThemeSDK["snapshot"]

export type OriginalScene =
  | "opening"
  | "lobby"
  | "round"
  | "question"
  | "results"
  | "leaderboard"
  | "winner"
  | "closing"
  | "content"

/** Presentation choices only. The host supplies phases, rankings and scores. */
export function confirmedWinners(snapshot: Snapshot) {
  const confirmed =
    snapshot.cardKind === "finale" || snapshot.finalLeaderboard === true

  return confirmed ? snapshot.leaders.filter((leader) => leader.rank === 1) : []
}

export function originalScene(snapshot: Snapshot): OriginalScene {
  switch (snapshot.phase) {
    case "opening":

    case "lobby":
      return snapshot.phase

    case "question":

    case "answerCards":

    case "voting":

    case "voteLocked":
      return "question"

    case "results":
      return snapshot.answerRecap ? "content" : "results"

    case "leaderboard":
      return "leaderboard"

    case "closing":
      return confirmedWinners(snapshot).length ? "winner" : "closing"

    case "interlude":
      return snapshot.cardKind === "transition" ||
        /^(round-one|round-two|round-three|round-four)$/u.test(
          snapshot.scene?.preset ?? "",
        )
        ? "round"
        : "content"

    default:
      return "content"
  }
}

export function authoredRound(snapshot: Snapshot): number | undefined {
  return snapshot.scene?.roundNumber ?? snapshot.scene?.round
}

/** Never infer unique respondents by summing answer votes in a multi-choice poll. */
export function responseCount(snapshot: Snapshot): number | undefined {
  return (
    snapshot.interimResults?.totalResponders ?? snapshot.fullShow?.voteCount
  )
}

export function displayRoster(snapshot: Snapshot) {
  if (
    snapshot.role !== "manager" ||
    snapshot.lobby?.playerDisplay === "hidden"
  ) {
    return undefined
  }

  return snapshot.roster
}

export function secondaryJoinNumbers(snapshot: Snapshot): string[] {
  if (snapshot.lobby?.joinMode === "web-only") {
    return []
  }

  return [...new Set(Object.values(snapshot.lobby?.dialNumbers ?? {}))].filter(
    (number): number is string =>
      Boolean(number) && number !== snapshot.joinPhoneNumber,
  )
}

export function formatNumber(locale: string, value: number) {
  try {
    return new Intl.NumberFormat(locale).format(value)
  } catch {
    return new Intl.NumberFormat("en").format(value)
  }
}

export function formatPercent(locale: string, percentage: number) {
  try {
    return new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: 0,
    }).format(percentage / 100)
  } catch {
    return `${Math.round(percentage)}%`
  }
}

/** Only the supplied concept default title is split into its original two lines. */
export function openingTitleLines(title: string): string[] {
  const normalized = title.trim().toLowerCase()

  if (normalized === "time travellers") {
    return ["Time", "Travellers"]
  }

  if (normalized === "נוסעים בזמן") {
    return ["נוסעים", "בזמן"]
  }

  return [title]
}

/** The public SDK has no event date. Use its authoritative server timestamp's year. */
export function currentShowYear(
  snapshot: Snapshot,
  fallbackNow = Date.now(),
): number {
  const timestamp =
    Number.isFinite(snapshot.serverTime) && snapshot.serverTime > 0
      ? snapshot.serverTime
      : fallbackNow
  const year = new Date(timestamp).getUTCFullYear()

  return Number.isInteger(year) && year >= 1000 && year <= 9999
    ? year
    : new Date(fallbackNow).getUTCFullYear()
}

/** Opening movement follows host elapsed time, so pause and reduced motion stay native. */
export function openingDisplayYear(
  snapshot: Snapshot,
  fallbackNow = Date.now(),
): number {
  const current = currentShowYear(snapshot, fallbackNow)
  const elapsed = snapshot.phaseElapsedMs ?? 0

  if (snapshot.reducedMotion || elapsed < 600 || elapsed >= 2400) {
    return current
  }

  if (elapsed < 1200) {
    return current - 10
  }

  if (elapsed < 1800) {
    return current - 25
  }

  // Original task explicitly allows 1979 as an intermediate historical stop.
  return Math.min(1979, current - 1)
}

/** Survey favourites use actual votes, preserve ties and never relabel a quiz answer. */
export function audienceFavorites(snapshot: Snapshot): string[] {
  if (
    snapshot.phase !== "results" ||
    snapshot.revealStage !== "correct" ||
    snapshot.answers.some((answer) => answer.correct !== undefined)
  ) {
    return []
  }

  const highest = Math.max(
    0,
    ...snapshot.answers.map((answer) => answer.votes ?? 0),
  )

  return highest > 0
    ? snapshot.answers
        .filter((answer) => answer.votes === highest)
        .map((answer) => answer.id)
    : []
}
