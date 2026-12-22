import type { tadaShowV1Schema } from "./show-authoring-schema"
import type { SceneConfig } from "./studio-timeline-schema"

export type OptionalScene =
  | SceneConfig
  | ReturnType<typeof tadaShowV1Schema.parse>["cards"][number]

/**
 * A media slide nobody has filled in: no source, words, backdrop, overlay or own audio.
 * A slide with a source stays enabled even when that source fails to load.
 */
export function isUnconfiguredMediaScene(scene?: OptionalScene): boolean {
  return (
    scene?.kind === "media" &&
    !scene.mediaUrl?.trim() &&
    !scene.title?.trim() &&
    !scene.subtitle?.trim() &&
    !scene.background &&
    !scene.overlayAnimations?.length &&
    scene.audio?.mode !== "custom"
  )
}
