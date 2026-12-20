import { z } from "zod"
import { numberQuestCoverArt } from "./show-themes/number-quest-cover-art"
import { celebrationCoverArt } from "./show-themes/celebration-cover-art"
import {
  APPROVED_THEME_IDS,
  APPROVED_THEME_VERSION,
} from "./show-themes/approved-theme-versions"

const posterPath =
  /^(?:\/media\/[A-Za-z0-9_-]+\.(?:png|jpg|jpeg|webp|gif)|\/tadazz-show\/(?:family-mixup\/poster\.webp|gallery\/[a-z0-9-]+-backdrop\.png|originals\/[a-z0-9-]+\/poster\.png|v4\/show-stage\.webp))$/u

export const GREAT_GUESS_OFF_COVER_URL =
  "/tadazz-show/great-guessoff/cover.webp"

const approvedPosterPaths = new Set([
  GREAT_GUESS_OFF_COVER_URL,
  numberQuestCoverArt.url,
  "/tadazz-show/office-plot-twist/poster.webp",
  "/tadazz-show/story-20261219/cover.jpg",
  "/tadazz-show/gallery/story-builder-original.png",
  "/tadazz-show/story-20261213/01-opening-cover.png",
  "/tadazz-show/gallery/around-the-world-original.png",
  "/tadazz-show/templates/staff-party/1.0.0/cover-aa2c6b6b.webp",
  "/tadazz-show/gallery/time-travellers-original.webp",
  "/tadazz-show/gallery/the-big-12-poster.webp",
  ...celebrationCoverArt.map((cover) => cover.url),
  "/tadazz-show/family-mixup/poster-jewish-20261203.webp",
  "/tadazz-show/school-files/poster.png",
  ...APPROVED_THEME_IDS.map(
    (id) =>
      `/tadazz-show/originals/${id}/${APPROVED_THEME_VERSION}/poster.webp`,
  ),
])

/** Game covers can use account media or the bundled catalogue artwork. */
export const gamePosterUrlSchema = z
  .string()
  .max(2048)
  .refine(
    (url) => posterPath.exec(url)?.[0] === url || approvedPosterPaths.has(url),
  )
