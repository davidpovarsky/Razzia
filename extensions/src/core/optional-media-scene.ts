import type { SceneConfig } from "./studio-timeline-schema"

/**
 * A media slide nobody has filled in: no source, words, backdrop or own audio.
 * A slide with a source stays enabled even when that source fails to load.
 */
export function isUnconfiguredMediaScene(scene?: SceneConfig): boolean {
  return (
    scene?.kind === "media" &&
    !scene.mediaUrl.trim() &&
    !scene.title?.trim() &&
    !scene.subtitle?.trim() &&
    !scene.background &&
    scene.audio?.mode !== "custom"
  )
}
