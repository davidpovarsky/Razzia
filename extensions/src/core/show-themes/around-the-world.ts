import { z } from "zod"
import type { showThemeDefinitionSchema } from "./definition"
import expeditionAssets from "./around-the-world-assets.json" with { type: "json" }

export const AROUND_THE_WORLD_THEME_VERSION = "1.2.0"
export const AROUND_THE_WORLD_ART_ROOT =
  "/tadazz-show/celebrations/around-the-world/1.2.0"

/** Built-in closing title; it only makes sense beside a winning name. */
export const AROUND_THE_WORLD_WINNER_TITLE = "Top explorer"

/** Drops the built-in winner heading when nobody scored. */
export function aroundTheWorldClosingTitle(
  title: string | undefined,
  hasWinner: boolean,
): string | undefined {
  return !hasWinner && title === AROUND_THE_WORLD_WINNER_TITLE
    ? undefined
    : title
}

/** The expedition design sets its captions in sentence case. */
export function sentenceCase(label: string): string {
  return label.charAt(0) + label.slice(1).toLocaleLowerCase()
}

/** Marks the built-in halfway chapter, so clearing its title skips it. */
export const aroundTheWorldTransitionRoleSchema = z.literal("midpoint")
export type AroundTheWorldTransitionRole = z.infer<
  typeof aroundTheWorldTransitionRoleSchema
>

export function isAroundTheWorldTheme(
  theme?: { id: string; version: string } | null,
): boolean {
  return (
    theme?.id === "around-the-world" &&
    theme.version === AROUND_THE_WORLD_THEME_VERSION
  )
}

interface AroundTheWorldAuthoredScene {
  kind: string
  title?: string
  aroundTheWorld?: AroundTheWorldTransitionRole
  mediaUrl?: string
  lottieUrl?: string
  overlayAnimations?: unknown[]
  background?: unknown
}

export function isAroundTheWorldSceneEnabled(
  scene?: AroundTheWorldAuthoredScene,
): boolean {
  return (
    scene?.kind !== "transition" ||
    !scene.aroundTheWorld ||
    Boolean(scene.background) ||
    Boolean(scene.title?.trim())
  )
}

/** The supplied film for a scene, unless the organizer chose their own media. */
export function aroundTheWorldClip(
  theme: { id: string; version: string } | null | undefined,
  scene: AroundTheWorldAuthoredScene,
): "opening" | "midpoint" | undefined {
  if (
    !isAroundTheWorldTheme(theme) ||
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

  if (scene.kind === "transition" && scene.title?.trim()) {
    return "midpoint"
  }
}

type ThemeDefinition = z.infer<typeof showThemeDefinitionSchema>

const slotArt: Partial<Record<keyof ThemeDefinition["slots"], string>> = {
  lobby: "join",
  question: "gameplay",
  answerCards: "gameplay",
  voting: "gameplay",
  voteLock: "gameplay",
  resultsReveal: "gameplay",
  leaderboard: "leaderboard",
  rankUpdate: "leaderboard",
  interlude: "instructions",
}

/** Adds the supplied expedition artwork as a new version of the same design. */
export function aroundTheWorldExpedition(
  previous: ThemeDefinition,
): ThemeDefinition {
  const theme = structuredClone(previous)
  theme.version = AROUND_THE_WORLD_THEME_VERSION
  theme.tokens = {
    ...theme.tokens,
    background: "#102d46",
    foreground: "#fff1d7",
    accent: "#d5ad67",
  }
  theme.assets.push(
    ...expeditionAssets.map(
      ({ id, url, kind, sha256, bytes, source, sourceSha256 }) => ({
        id,
        url,
        kind: kind === "video" ? ("video" as const) : ("image" as const),
        sha256,
        bytes,
        rights: "owner-authorized" as const,
        provenance: `Goldy's Around the World handover, December 20 2026: ${source} (SHA-256 ${sourceSha256})`,
        preload: "slot" as const,
      }),
    ),
  )

  for (const [slot, art] of Object.entries(slotArt)) {
    const definition = theme.slots[slot as keyof ThemeDefinition["slots"]]
    for (const variant of definition?.variants ?? []) {
      variant.backgroundAssetId = `around-the-world.expedition.${art}`
    }
  }

  return theme
}
