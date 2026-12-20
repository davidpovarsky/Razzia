import type { Interlude } from "./media"
import type { SceneConfig } from "./studio-timeline-schema"

export interface MediaCompletionSource {
  kind: "foreground" | "soundtrack"
  url: string
  loop: boolean
  startOffsetSeconds: number
  mediaId: string
}

/** A source identity, not an authorization token. The server also checks its epoch and scene. */
function source(
  kind: MediaCompletionSource["kind"],
  url: string,
  options: { loop?: boolean; startOffsetSeconds?: number } = {},
): MediaCompletionSource {
  const { loop = false, startOffsetSeconds = 0 } = options

  return {
    kind,
    url,
    loop,
    startOffsetSeconds,
    mediaId: JSON.stringify([kind, url, loop, startOffsetSeconds]),
  }
}

export function sceneAdvancesOnMediaEnd(scene: {
  advance?: string
  endBehavior?: string
}): boolean {
  return (
    scene.advance === "onMediaEnd" ||
    (scene.advance !== "manual" && scene.endBehavior === "advanceNext")
  )
}

/** Foreground video/audio owns completion; a separate backing song cannot finish it early. */
export function sceneMediaCompletionSource(
  scene: SceneConfig | undefined,
  advancesOnMediaEnd?: boolean,
): MediaCompletionSource | null {
  if (!scene) {
    return null
  }

  if (
    "mediaUrl" in scene &&
    scene.mediaUrl &&
    (("mediaType" in scene &&
      (scene.mediaType === "audio" || scene.mediaType === "video")) ||
      (!("mediaType" in scene) &&
        /\.(mp4|webm|mov|m4v|mp3|wav|ogg|m4a)$/iu.test(scene.mediaUrl)))
  ) {
    return source("foreground", scene.mediaUrl, {
      loop:
        "loop" in scene &&
        scene.loop === true &&
        !(
          ("mediaType" in scene
            ? scene.mediaType === "video"
            : /\.(mp4|webm|mov|m4v)$/iu.test(scene.mediaUrl)) &&
          (advancesOnMediaEnd ??
            sceneAdvancesOnMediaEnd({
              advance: "advance" in scene ? scene.advance : undefined,
              endBehavior: "endBehavior" in scene ? scene.endBehavior : undefined,
            }))
        ),
    })
  }

  if (scene.audio?.mode === "custom" && scene.audio.url) {
    return source("soundtrack", scene.audio.url, {
      loop: scene.audio.loop,
      startOffsetSeconds: scene.audio.startOffsetSeconds,
    })
  }

  return null
}

export function interludeMediaCompletionSource(
  interlude: Interlude | undefined,
): MediaCompletionSource | null {
  if (interlude?.kind === "video" && interlude.url) {
    return source("foreground", interlude.url)
  }

  if (interlude?.song) {
    return source("soundtrack", interlude.song.url, {
      loop: interlude.song.loop,
      startOffsetSeconds: interlude.song.startOffsetSeconds,
    })
  }

  return null
}

/** Fixed and manual slides keep their old semantics. An unknown uploaded song has a ten-minute cap. */
export function interludeSafetyTimeoutMs(interlude: Interlude): number {
  if (interlude.advance !== "onMediaEnd") {
    return interlude.durationMs
  }

  const media = interludeMediaCompletionSource(interlude)

  if (!media || media.loop) {
    return interlude.durationMs
  }

  return Math.min(
    600000,
    Math.max(interlude.durationMs, interlude.mediaEndFallbackMs ?? 600000),
  )
}
