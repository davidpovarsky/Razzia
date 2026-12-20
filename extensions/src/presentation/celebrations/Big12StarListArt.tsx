import { useState } from "react"
import { big12Art } from "../../core/big12-scene"
import { useNativeStageCapability } from "../tadazz-v4/native-stage-layout"
import {
  useOptionalShowTheme,
  useThemeVisualSlot,
} from "../show-themes/context"
import type { TadazzV4Data } from "../tadazz-v4/types"
import {
  usesBig12StarListArt,
} from "./big12-star-list"
import starListCss from "./big12-star-list.css?inline"

/** Original decorative prop around the existing live leaderboard rows. */
export function Big12StarListArt({ data }: { data: TadazzV4Data }) {
  const theme = useOptionalShowTheme()
  const visualSlot = useThemeVisualSlot() ?? "leaderboard"
  const [unavailable, setUnavailable] = useState(false)

  const enabled =
    !unavailable &&
    usesBig12StarListArt(theme, data, {
      visualSlot,
      assetBaseUrl:
        typeof document === "undefined" ? undefined : document.baseURI,
    })
  useNativeStageCapability("big12-star-list", enabled)

  if (!enabled) {
    return null
  }

  return (
    <>
      <style data-big12-star-list-styles>{starListCss}</style>
      <div
        className="big12-star-list-art"
        data-big12-star-list-art="1.2.0"
        data-native-capability="big12-star-list"
        aria-hidden="true"
      >
        <img
          src={big12Art.props.trophy}
          width={724}
          height={724}
          alt=""
          decoding="async"
          fetchPriority="high"
          draggable={false}
          onError={() => setUnavailable(true)}
        />
      </div>
    </>
  )
}
