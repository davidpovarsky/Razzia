import { useState } from "react"
import { useNativeStageCapability } from "../tadazz-v4/native-stage-layout"
import {
  useOptionalShowTheme,
  useThemeVisualSlot,
} from "../show-themes/context"
import type { TadazzV4Data } from "../tadazz-v4/types"
import {
  BIG12_STAR_LIST_ART,
  BIG12_STAR_LIST_RIBBON,
  usesBig12StarListArt,
} from "./big12-star-list"
import starListCss from "./big12-star-list.css?inline"

/** Original decorative prop around the existing live leaderboard rows. */
export function Big12StarListArt({ data }: { data: TadazzV4Data }) {
  const theme = useOptionalShowTheme()
  const visualSlot = useThemeVisualSlot() ?? "leaderboard"
  const [unavailable, setUnavailable] = useState(false)
  const [ribbonUnavailable, setRibbonUnavailable] = useState(false)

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
      {!ribbonUnavailable && (
        <div
          className="big12-star-list-ribbon"
          data-big12-star-list-ribbon="1.3.0"
          aria-hidden="true"
        >
          <img
            src={BIG12_STAR_LIST_RIBBON.url}
            width={BIG12_STAR_LIST_RIBBON.width}
            height={BIG12_STAR_LIST_RIBBON.height}
            alt=""
            decoding="async"
            fetchPriority="high"
            draggable={false}
            onError={() => setRibbonUnavailable(true)}
          />
        </div>
      )}
      <div
        className="big12-star-list-art"
        data-big12-star-list-art="1.2.0"
        data-native-capability="big12-star-list"
        aria-hidden="true"
      >
        <img
          src={BIG12_STAR_LIST_ART.url}
          width={BIG12_STAR_LIST_ART.width}
          height={BIG12_STAR_LIST_ART.height}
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
