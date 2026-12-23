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

/** The names this theme writes in its own register. Never on a player's phone. */
export function displayRoster(snapshot: Snapshot) {
  const display = snapshot.lobby?.playerDisplay

  if (
    snapshot.role === "player" ||
    (display !== "connected" && display !== "registered")
  ) {
    return undefined
  }

  const people = new Map<string, NonNullable<Snapshot["roster"]>[number]>()

  for (const person of snapshot.roster ?? []) {
    if (person.label.trim() && !people.get(person.id)?.connected) {
      people.set(person.id, person)
    }
  }

  return [...people.values()]
}

export const REGISTER_PAGE = 30

/** Thirty names to a page, as on every join screen. */
export function registerPage<Row>(rows: readonly Row[], index: number) {
  const pages = Math.max(1, Math.ceil(rows.length / REGISTER_PAGE))
  const page = Math.min(pages - 1, Math.max(0, index))
  const start = page * REGISTER_PAGE

  return { page, pages, start, rows: rows.slice(start, start + REGISTER_PAGE) }
}

/** Only a change to connected is an arrival; the first list stays still. */
export function registerArrivals(
  before: NonNullable<Snapshot["roster"]>,
  now: NonNullable<Snapshot["roster"]>,
): string[] {
  const known = new Map(before.map((person) => [person.id, person.connected]))

  return now
    .filter((person) => person.connected && known.get(person.id) !== true)
    .map((person) => person.id)
}

/** Width of a text in the wide heavy theme font, in units of its size. */
export function textUnits(text: string): number {
  return Array.from(text).reduce(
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
}

/** Units of the widest line when a name stands on one or on two lines. */
export function nameUnits(name: string): { one: number; two: number } {
  // A double name may also break after its hyphen or maqaf.
  const words = name.trim().split(/\s+|(?<=[-־])/u)
  const one = Math.max(1, textUnits(words.join(" ")))
  const two = words
    .slice(1)
    .map((_, cut) =>
      Math.max(
        textUnits(words.slice(0, cut + 1).join(" ")),
        textUnits(words.slice(cut + 1).join(" ")),
      ),
    )

  return { one, two: Math.min(one, ...two) }
}

/** One readable size for a set of texts, as a percentage of the box width.
 * It walks down from the largest size until every text fits its lines and no
 * word is broken. The widths are the wide side of the heavy theme font: with
 * averages "cupboard" still broke before its last letter. */
export function fitText(
  texts: readonly string[],
  box: { width: number; height: number; max: number; min: number },
): number {
  for (let size = box.max; size > box.min; size -= 0.25) {
    const line = box.width / size
    const fits = texts.every((text) => {
      let lines = 1
      let used = 0

      for (const word of text.trim().split(/\s+/u)) {
        const width = textUnits(word)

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
