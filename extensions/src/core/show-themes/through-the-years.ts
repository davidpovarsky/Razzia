import celebrationContent from "../show-library/celebration-game-content.json" with { type: "json" }
import { z } from "zod"

export const THROUGH_THE_YEARS_THEME_VERSION = "1.1.0"
export const THROUGH_THE_YEARS_ART_ROOT =
  "/tadazz-show/celebrations/through-the-years/1.2.0"
/** The supplied leaderboard art without its five painted rows and idle watch. */
export const THROUGH_THE_YEARS_REGISTER_ART =
  "/tadazz-show/celebrations/through-the-years/1.3.0/art/leaderboard-register.jpg"

const vintageAnswerPhotos = [
  "vintage-sewing-machine",
  "vintage-rotary-telephone",
  "vintage-radio",
  "vintage-washing-machine",
] as const

export const throughTheYearsVintageAnswerPhotos = vintageAnswerPhotos.map(
  (name) => `${THROUGH_THE_YEARS_ART_ROOT}/art/${name}.webp`,
)

/** Upgrade only the exact original stock art, never an organizer's photo. */
export function throughTheYearsAnswerPhoto(url: string | undefined) {
  const stock = /^\/tadazz-show\/gallery\/through-the-years-example-q4-([1-4])\.webp$/u
    .exec(url ?? "")
  return stock
    ? throughTheYearsVintageAnswerPhotos[Number(stock[1]) - 1]
    : url
}

export const throughTheYearsTransitionRoleSchema = z.enum(["round", "tribute"])
export type ThroughTheYearsTransitionRole = z.infer<
  typeof throughTheYearsTransitionRoleSchema
>

export function isThroughTheYearsTheme(
  theme?: { id: string; version: string } | null,
): boolean {
  return (
    theme?.id === "through-the-years" &&
    theme.version === THROUGH_THE_YEARS_THEME_VERSION
  )
}

const catalogue = celebrationContent.find(
  ({ id }) => id === "through-the-years",
)

interface ThroughTheYearsAuthoredScene {
  id?: string
  kind: string
  title?: string
  subtitle?: string
  description?: string
  throughTheYears?: ThroughTheYearsTransitionRole
  throughTheYearsPhoto?: string
  mediaUrl?: string
  lottieUrl?: string
  overlayAnimations?: unknown[]
  background?: unknown
}

export function throughTheYearsSceneCopy(scene: ThroughTheYearsAuthoredScene) {
  const title = scene.title?.trim()
  const subtitle = (scene.subtitle ?? scene.description)?.trim()

  return {
    title: title === catalogue?.tribute ? "Mazel Tov!" : title,
    subtitle:
      subtitle === catalogue?.wish
        ? "Countless memories. Generations of nachas."
        : subtitle === `${catalogue?.subtitle} · ${catalogue?.headline}`
          ? "The Anniversary Edition"
          : subtitle,
  }
}

export function isThroughTheYearsSceneEnabled(
  scene?: ThroughTheYearsAuthoredScene,
): boolean {
  if (
    scene?.kind !== "transition" ||
    !scene.throughTheYears ||
    scene.background
  ) {
    return true
  }

  if (scene.throughTheYears === "round") {
    return Boolean(scene.title?.trim())
  }

  return Boolean(
    scene.title?.trim() ||
    scene.subtitle?.trim() ||
    scene.description?.trim() ||
    scene.throughTheYearsPhoto,
  )
}

export function throughTheYearsClip(
  theme: { id: string; version: string } | undefined,
  scene: ThroughTheYearsAuthoredScene,
): "opening" | "round" | "results" | "tribute" | undefined {
  if (
    !isThroughTheYearsTheme(theme) ||
    scene.mediaUrl ||
    scene.lottieUrl ||
    scene.overlayAnimations?.length ||
    scene.background
  ) {
    return
  }

  if (scene.kind === "opening") {
    return "opening"
  }

  if (scene.kind !== "transition") {
    return
  }

  // The built-in title remains recognizable after a catalogue copy gets a UUID.
  if (
    scene.id === "results-are-in" ||
    scene.title?.trim() === "The Results Are In…"
  ) {
    return "results"
  }

  // Installed copies have generated UUIDs. Recognize the original catalogue
  // copy as well as the explicit role used for new and edited games.
  const legacyTribute =
    scene.id === "tribute" ||
    Boolean(scene.title && scene.title === catalogue?.tribute) ||
    Boolean(scene.description && scene.description === catalogue?.wish)
  const legacyRound =
    /^round-[1-9]\d*$/u.test(scene.id ?? "") ||
    catalogue?.rounds.some(
      ([title, description]) =>
        scene.title === title || scene.description === description,
    )
  const role =
    scene.throughTheYears ??
    (legacyTribute ? "tribute" : legacyRound ? "round" : undefined)

  if (
    role === "tribute" &&
    (scene.title?.trim() ||
      scene.subtitle?.trim() ||
      scene.description?.trim() ||
      scene.throughTheYearsPhoto)
  ) {
    return role
  }

  if (role === "round" && scene.title?.trim()) {
    return role
  }
}
