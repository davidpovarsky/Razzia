import { useState } from "react"
import {
  useOptionalShowTheme,
  useThemeVisualSlot,
} from "../show-themes/context"
import type { TadazzV4Data } from "../tadazz-v4/types"
import { BIG12_STAR_LIST_ART, usesBig12StarListArt } from "./big12-star-list"
import starListCss from "./big12-star-list.css?inline"

/** Original decorative prop around the existing live leaderboard rows. */
export function Big12StarListArt({ data }: { data: TadazzV4Data }) {
  const theme = useOptionalShowTheme()
  const visualSlot = useThemeVisualSlot() ?? "leaderboard"
  const [unavailable, setUnavailable] = useState(false)

  if (
    unavailable ||
    !usesBig12StarListArt(theme, data, {
      visualSlot,
      assetBaseUrl:
        typeof document === "undefined" ? undefined : document.baseURI,
    })
  ) {
    return null
  }

  return (
    <>
      <style data-big12-star-list-styles>{starListCss}</style>
      <div
        className="big12-star-list-art"
        data-big12-star-list-art="1.2.0"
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
