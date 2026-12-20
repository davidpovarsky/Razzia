// Native game-frame previews and approved theme artwork.
import { GREAT_GUESS_OFF_COVER_URL } from "../../../core/game-poster"
import { numberQuestCoverArt } from "../../../core/show-themes/number-quest-cover-art"
import { celebrationCover } from "../../../core/show-themes/celebration-cover-art"
import { staffPartyTemplate } from "./staff-party-template"
const covers = new Set<string>([
  "around-the-world",
  "birthday-quiz",
  "birthday-spotlight",
  "couple-quiz",
  "family-files",
  "family-generations",
  "family-mixup",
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
  if (id === "great-guessoff") {
    return GREAT_GUESS_OFF_COVER_URL
  }

  if (id === "office-plot-twist")
    return "/tadazz-show/office-plot-twist/poster.webp"
  if (id === "story") {
    return "/tadazz-show/story-20261219/cover.jpg"
  }

  if (id === "around-the-world") {
    return "/tadazz-show/gallery/around-the-world-original.png"
  }

  if (id === "time-travellers") {
    return "/tadazz-show/gallery/time-travellers-original.webp"
  }

  if (id === staffPartyTemplate.id) {
    return staffPartyTemplate.coverUrl
  }

  if (id === numberQuestCoverArt.id) {
    return numberQuestCoverArt.url
  }

  const celebrationArtwork = celebrationCover(id)

  if (celebrationArtwork) {
    return celebrationArtwork.url
  }

  if (id === "royal-quiz" || id === "mystery-noir") {
    return `/tadazz-show/originals/${id}/1.1.0/poster.webp`
  }

  if (id === "family-mixup") {
    return "/tadazz-show/family-mixup/poster-jewish-20261203.webp"
  }

  if (id === "classroom") {
    return "/tadazz-show/school-files/poster.png"
  }

  return covers.has(id)
    ? `/tadazz-show/catalogue-previews/${id}.webp`
    : undefined
}
