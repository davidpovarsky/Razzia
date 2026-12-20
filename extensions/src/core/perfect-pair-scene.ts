import { z } from "zod"
import { safeMediaUrlSchema } from "./media"
import { isPerfectPairTheme } from "./show-themes/perfect-pair-theme"

export const perfectPairTransitionSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("round"),
    motion: z.enum(["album", "static", "none"]).default("album"),
  }),
  z.strictObject({
    kind: z.literal("tribute"),
    enabled: z.boolean().default(true),
    names: z.string().max(120).optional(),
    imageUrl: safeMediaUrlSchema.optional(),
  }),
])

export type PerfectPairTransition = z.infer<typeof perfectPairTransitionSchema>

type PerfectPairSceneConfig = {
  kind: string
  title?: string
  description?: string
  round?: number
  perfectPair?: PerfectPairTransition
}

export function isPerfectPairSceneEnabled(scene?: PerfectPairSceneConfig) {
  if (scene?.kind !== "transition" || !scene.perfectPair) {
    return true
  }

  if (scene.perfectPair.kind === "round") {
    return (
      scene.perfectPair.motion !== "none" &&
      !!(scene.title?.trim() || scene.description?.trim())
    )
  }

  return (
    scene.perfectPair.enabled &&
    !!(
      scene.title?.trim() ||
      scene.description?.trim() ||
      scene.perfectPair.names?.trim() ||
      scene.perfectPair.imageUrl
    )
  )
}

export function perfectPairClip(
  theme: { id: string; version: string } | null | undefined,
  scene: PerfectPairSceneConfig,
) {
  if (!isPerfectPairTheme(theme)) {
    return undefined
  }
  if (scene.kind === "opening") {
    return "opening"
  }
  if (scene.kind !== "transition" || !isPerfectPairSceneEnabled(scene)) {
    return undefined
  }
  if (scene.perfectPair?.kind === "tribute") {
    return "tribute"
  }
  return scene.round && scene.perfectPair?.motion !== "static"
    ? "round"
    : undefined
}

export function authoredPerfectPairRound(
  scenes: Iterable<Pick<PerfectPairSceneConfig, "kind" | "round"> | undefined>,
): number | undefined {
  let round: number | undefined
  for (const scene of scenes) {
    if (scene?.kind === "transition" && scene.round !== undefined) {
      round = scene.round
    }
  }
  return round
}
