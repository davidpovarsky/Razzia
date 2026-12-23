import type { ThemeSDK } from "@tadazz/theme-sdk"

export type Snapshot = ThemeSDK["snapshot"]

export type StaffPartyScene =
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

export function staffPartyScene(snapshot: Snapshot): StaffPartyScene {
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
    snapshot.lobby?.playerDisplay === "hidden" ||
    hostShowsRoster(snapshot)
  ) {
    return undefined
  }

  return snapshot.roster
}

/** One readable size for a set of texts, as a percentage of the box width.
 * It walks down from the largest size until every text fits its lines and no
 * word is broken. The widths are the wide side of the heavy theme font: with
 * averages "cupboard" still broke before its last letter. */
export function fitText(
  texts: readonly string[],
  box: { width: number; height: number; max: number; min: number },
): number {
  const units = (word: string) =>
    Array.from(word).reduce(
      (sum, letter) =>
        sum +
        (/[\u3040-\u9fff\uf900-\ufaff]/u.test(letter)
          ? 1.02
          : /[A-Z@%&MWmw]/u.test(letter)
            ? 0.96
            : /[\s.,:;'’!|iljtfI1-]/u.test(letter)
              ? 0.4
              : 0.7),
      0,
    )

  for (let size = box.max; size > box.min; size -= 0.25) {
    const line = box.width / size
    const fits = texts.every((text) => {
      let lines = 1
      let used = 0

      for (const word of text.trim().split(/\s+/u)) {
        const width = units(word)

        if (width > line) {
          return false
        }

        if (used > 0 && used + 0.3 + width > line) {
          lines += 1
          used = width
        } else {
          used += (used > 0 ? 0.3 : 0) + width
        }
      }

      return lines * size * 1.1 <= box.height
    })

    if (fits) {
      return size
    }
  }

  return box.min
}

/** The host draws its own board of names when the organiser shows players. */
export function hostShowsRoster(snapshot: Snapshot): boolean {
  const display = snapshot.lobby?.playerDisplay

  return display === "connected" || display === "registered"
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

// Survey favourites appear only after the host completes the result reveal.
// Preserve ties, and never call a quiz option correct from vote popularity.
export function audienceFavoriteIds(snapshot: Snapshot): string[] {
  if (
    snapshot.phase !== "results" ||
    snapshot.revealStage !== "correct" ||
    snapshot.answers.length === 0 ||
    snapshot.answers.some(
      (answer) =>
        answer.correct !== undefined ||
        answer.votes === undefined ||
        !Number.isSafeInteger(answer.votes) ||
        answer.votes < 0,
    )
  ) {
    return []
  }

  const mostVotes = Math.max(
    ...snapshot.answers.map((answer) => answer.votes ?? 0),
  )

  return mostVotes > 0
    ? snapshot.answers
        .filter((answer) => answer.votes === mostVotes)
        .map((answer) => answer.id)
    : []
}
