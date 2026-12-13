import type { ExtraFilters } from "./catalogue-filters"
import { getOccasion } from "./game-occasions"

/** A customizable package, separate from the ready-to-play public demo registry. */
export const staffPartyTemplate = Object.freeze({
  id: "staff-party",
  themeId: "staff-party-original",
  title: "Staff Party — Out of Office!",
  coverUrl: "/tadazz-show/templates/staff-party/1.0.0/cover-aa2c6b6b.webp",
  archiveUrl:
    "/tadazz-show/templates/staff-party/1.0.0/staff-party-template.tadazz",
  href: "/studio/create?template=staff-party",
  gradient: "#20282d",
  accent: "#ef4935",
  questionCount: 34,
  completeQuestions: 16,
  personalizationQuestions: 18,
  creatorImages: 4,
})

export function matchesStaffTemplateFilters(
  filters: ExtraFilters & { occasion: string },
) {
  return (
    (!filters.occasion ||
      getOccasion(filters.occasion)?.templates?.includes(
        staffPartyTemplate.id,
      ) === true) &&
    (!filters.duration || filters.duration === "medium") &&
    (!filters.audience ||
      ["Adults", "Schools", "Organisations"].includes(filters.audience)) &&
    (!filters.format || ["Trivia", "Survey"].includes(filters.format))
  )
}
