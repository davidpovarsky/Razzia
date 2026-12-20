import type { PublicDemoMetadata } from "../../../core/show-library/public-demo-catalogue"

export const gameExperienceFilters = ["all", "quiz-party", "story"] as const

export type GameExperienceFilter = (typeof gameExperienceFilters)[number]

export const gameExperienceLabels = {
  all: "All games",
  "quiz-party": "Quiz & Party Games",
  story: "Story-Building Games",
} as const satisfies Record<GameExperienceFilter, string>

export function gameExperienceFilter(value: unknown): GameExperienceFilter {
  return gameExperienceFilters.find((filter) => filter === value) ?? "all"
}

/** Both experiences can use quizzes and polls. Use the published format metadata. */
export function gameExperience(
  game: Pick<PublicDemoMetadata, "category">,
): Exclude<GameExperienceFilter, "all"> {
  return game.category === "Story" ? "story" : "quiz-party"
}

export function matchesGameExperience(
  game: Pick<PublicDemoMetadata, "category">,
  filter: GameExperienceFilter,
) {
  return filter === "all" || gameExperience(game) === filter
}
