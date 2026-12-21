import type { PublicDemoMetadata } from "../../../core/show-library/public-demo-catalogue"

export const durationChoices = ["", "short", "medium", "long"] as const

export const formatChoices = ["", "Trivia", "Survey", "Story"] as const

export const audienceChoices = [
  "",
  "Children",
  "Adults",
  "Families",
  "Schools",
  "Organisations",
] as const

export interface ExtraFilters {
  duration: (typeof durationChoices)[number]
  format: (typeof formatChoices)[number]
  audience: (typeof audienceChoices)[number]
}

export const defaultExtraFilters: ExtraFilters = {
  duration: "",
  format: "",
  audience: "",
}

export function restoreExtraFilters(
  value: Partial<ExtraFilters> | null | undefined,
): ExtraFilters {
  return {
    duration: durationChoices.includes(value?.duration ?? "")
      ? (value?.duration ?? "")
      : "",
    format: formatChoices.includes(value?.format ?? "")
      ? (value?.format ?? "")
      : "",
    audience: audienceChoices.includes(value?.audience ?? "")
      ? (value?.audience ?? "")
      : "",
  }
}

export function matchesExtraFilters(
  game: PublicDemoMetadata,
  filters: ExtraFilters,
) {
  const duration = Math.max(...(game.time.match(/\d+/gu) ?? []).map(Number))

  return (
    (!filters.format || game.category === filters.format) &&
    (!filters.audience || game.audience.includes(filters.audience)) &&
    (!filters.duration ||
      (Number.isFinite(duration) &&
        (() => {
          if (filters.duration === "short") {
            return duration <= 15
          }

          if (filters.duration === "medium") {
            return duration > 15 && duration <= 30
          }

          return duration > 30
        })()))
  )
}
