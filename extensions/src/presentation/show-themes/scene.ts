import type {
  ResolvedShowTheme,
  ShowThemeSlotId,
} from "../../core/show-themes/index"
import type { ShowScene } from "../tadazz-show/presentation-scene"

/** Shared by authoring controls and the live stage; legacy kinds keep their fallback. */
export function themeSlotForSceneKind(kind: string): ShowThemeSlotId {
  if (kind === "opening" || kind === "closing" || kind === "leaderboard") {
    return kind
  }

  if (kind === "interimResults" || kind === "answerRecap") {
    return "resultsReveal"
  }

  return "interlude"
}

export function themeSlotForScene(scene: ShowScene): ShowThemeSlotId {
  if (scene.kind === "connecting") {
    return "firstPaint"
  }

  if (scene.kind === "lobby") {
    return "lobby"
  }

  if (scene.kind === "voting") {
    return "voting"
  }

  if (scene.kind === "results") {
    return "resultsReveal"
  }

  if (scene.kind === "leaderboard") {
    return "leaderboard"
  }

  if (scene.kind === "scene") {
    return themeSlotForSceneKind(scene.scene.kind)
  }

  if (scene.kind === "interlude") {
    return "interlude"
  }

  if (scene.kind === "finale" || scene.kind === "summary") {
    return "closing"
  }

  return "question"
}

/** Resolve the stage effect without changing persisted legacy or theme-specific metadata. */
export function resolveThemeAnimationPreset(
  preset: string | undefined,
  theme: ResolvedShowTheme,
): string {
  const candidate = preset ?? ""

  return theme.definition.capabilities.animationPresets.includes(candidate)
    ? candidate
    : "interlude"
}

/** Old metadata survives storage, but unadopted legacy effects cannot enter Classic. */
export function reconcileThemeScene(
  scene: ShowScene,
  theme: ResolvedShowTheme,
): ShowScene {
  if (scene.kind !== "scene" || scene.scene.kind !== "animation") {
    return scene
  }

  const preset = resolveThemeAnimationPreset(scene.scene.preset, theme)

  if (preset === scene.scene.preset) {
    return scene
  }

  return { ...scene, scene: { ...scene.scene, preset } }
}

/** V4 playback has no authority to infer a visual variant from text. */
export function themeSlotForStageScene(scene: string): ShowThemeSlotId {
  switch (scene) {
    case "company-opening":

    case "grand-opening":
      return "opening"

    case "representative-directory":

    case "phone-instructions":

    case "connection-readiness":
      return "lobby"

    case "picture-answers":
      return "answerCards"

    case "countdown":

    case "voting-open":

    case "chosen":
      return "voting"

    case "vote-locked":
      return "voteLock"

    case "survey-results":

    case "round-recap":

    case "top-pick":
      return "resultsReveal"

    case "leaderboard":
      return "leaderboard"

    case "grand-finale":
      return "closing"

    case "z-wipe":
      return "zzTransition"

    case "question":

    case "question-image":
      return "question"

    default:
      return "interlude"
  }
}
