import type { PublicDemoMetadata } from "../../../core/show-library/public-demo-catalogue"
import { gameOccasions } from "./game-occasions"
import { staffPartyTemplate } from "./staff-party-template"

/** Display three occasions, not six competing cards. Other occasions remain discoverable. */
export const featuredOccasionIds = ["family", "staff", "school"] as const

export const featuredOccasions = featuredOccasionIds.map((id) => {
  const occasion = gameOccasions.find((item) => item.id === id)

  if (!occasion) {
    throw new Error(`Missing featured occasion: ${id}`)
  }

  return occasion
})

const preferred: Record<string, string> = {
  family: "family-mixup",
  school: "classroom",
  "sheva-brachos": "perfect-pair",
  birthday: "birthday-spotlight",
  anniversary: "through-the-years",
  "bas-mitzvah": "the-big-12",
}

/** Match by the occasion's priority, never the arbitrary catalogue array order. */
export function occasionCoverGame(
  occasion: (typeof gameOccasions)[number],
  games: readonly PublicDemoMetadata[],
) {
  const ids = [preferred[occasion.id], ...occasion.games].filter(Boolean)

  return ids.map((id) => games.find((game) => game.id === id)).find(Boolean)
}

/** Templates use their own approved art without impersonating a published demo. */
export function occasionCover(
  occasion: (typeof gameOccasions)[number],
  games: readonly PublicDemoMetadata[],
) {
  return occasion.templates?.includes(staffPartyTemplate.id)
    ? staffPartyTemplate
    : occasionCoverGame(occasion, games)
}

/** Prioritise the event-specific, approved games without renaming published games. */
const approvedOrder = [
  "great-guessoff",
  "staff-party",
  "perfect-pair",
  "birthday-spotlight",
  "through-the-years",
  "office-plot-twist",
  "the-big-12",
  "family-mixup",
] as const

export function prioritiseCatalogue<T extends { id: string }>(
  games: readonly T[],
  occasionId: string,
): T[] {
  const occasion = gameOccasions.find((item) => item.id === occasionId)
  const order: readonly string[] = occasion ? occasion.games : approvedOrder
  const rank = (id: string) => {
    const i = order.indexOf(id)

    return i < 0 ? order.length : i
  }

  return [...games].sort((a, b) => rank(a.id) - rank(b.id))
}
