import { isBirthdaySceneEnabled } from "./birthday-scene"
import {
  isUnconfiguredMediaScene,
  type OptionalScene,
} from "./optional-media-scene"
import { isPerfectPairSceneEnabled } from "./perfect-pair-scene"
import { isAroundTheWorldSceneEnabled } from "./show-themes/around-the-world"
import { isThroughTheYearsSceneEnabled } from "./show-themes/through-the-years"

/** Optional stages without content are skipped live and in every preview. */
export function isSceneEnabled(scene?: OptionalScene): boolean {
  return (
    !isUnconfiguredMediaScene(scene) &&
    isBirthdaySceneEnabled(scene) &&
    isPerfectPairSceneEnabled(scene) &&
    isThroughTheYearsSceneEnabled(scene) &&
    isAroundTheWorldSceneEnabled(scene)
  )
}
