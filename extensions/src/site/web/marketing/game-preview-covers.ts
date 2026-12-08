// Native game-frame previews and approved theme artwork.
const covers = new Set<string>([
  "around-the-world",
  "birthday-quiz",
  "birthday-spotlight",
  "couple-quiz",
  "family-files",
  "family-generations",
  "family-mixup",
  "great-guessoff",
  "magic-storybook",
  "mystery-noir",
  "neon-arcade",
  "number-quest",
  "perfect-pair",
  "royal-quiz",
  "sports-arena",
  "story",
  "team-challenge",
  "the-big-12",
  "through-the-years",
  "time-travellers",
  "torah-quiz",
  "work-quiz",
])

export function gamePreviewCover(id: string): string | undefined {
  if (id === "classroom") {
    return "/tadazz-show/school-files/poster.png"
  }

  return covers.has(id)
    ? "/tadazz-show/catalogue-previews/" + id + ".webp"
    : undefined
}
