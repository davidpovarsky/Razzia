import { isBirthdaySceneEnabled } from "./birthday-scene"
import { isPerfectPairSceneEnabled } from "./perfect-pair-scene"
import type { TadaShowV1 } from "./show-authoring-schema"
import { isThroughTheYearsSceneEnabled } from "./show-themes/through-the-years"
import type { SceneConfig } from "./studio-timeline-schema"

type Scene = SceneConfig | TadaShowV1["cards"][number]

/** An added film or picture stage that was never given anything to show. */
function isEmptyMediaScene(scene?: Scene): boolean {
  return (
    scene?.kind === "media" &&
    !scene.mediaUrl &&
    !scene.title?.trim() &&
    !scene.subtitle?.trim() &&
    !scene.background &&
    !scene.audio &&
    !scene.overlayAnimations?.length
  )
}

/** Optional stages without content are skipped live and in every preview. */
export function isSceneEnabled(scene?: Scene): boolean {
  return (
    !isEmptyMediaScene(scene) &&
    isBirthdaySceneEnabled(scene) &&
    isPerfectPairSceneEnabled(scene) &&
    isThroughTheYearsSceneEnabled(scene)
  )
}
