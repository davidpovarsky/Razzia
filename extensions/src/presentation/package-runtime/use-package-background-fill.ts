import { useLayoutEffect, useMemo, useState } from "react"
import type { BackgroundFill } from "../../core/background-fill"
import {
  createPackageBackgroundFillRasterizer,
  packageBackgroundFillKey,
  type PackageFillViewport,
} from "./background-fill-image"

/** Measure the actual sandbox box; a portrait stage never reuses a 16:9 image. */
export function usePackageBackgroundFill(
  fill: BackgroundFill | undefined,
  enabled: boolean,
) {
  const [element, observeViewport] = useState<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState<PackageFillViewport | null>(null)
  const [rasterizer] = useState(createPackageBackgroundFillRasterizer)
  const key = enabled ? packageBackgroundFillKey(fill) : "none"

  useLayoutEffect(() => {
    if (!element || !enabled) {
      return
    }

    const measure = () => {
      const width = element.clientWidth
      const height = element.clientHeight

      // Retain the last valid box while hidden; the observer refreshes on show.
      if (width > 0 && height > 0) {
        setViewport((current) =>
          current?.width === width && current.height === height
            ? current
            : { width, height },
        )
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)

    return () => observer.disconnect()
  }, [element, enabled])

  const result = useMemo(() => {
    if (key === "none") {
      return { status: "none" as const }
    }

    if (key === "invalid") {
      return {
        status: "unavailable" as const,
        reason: "BACKGROUND_FILL_INVALID" as const,
      }
    }

    return rasterizer.render(JSON.parse(key), viewport)
  }, [rasterizer, key, viewport])

  return { observeViewport, result }
}
