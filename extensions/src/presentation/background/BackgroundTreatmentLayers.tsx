import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import {
  automaticBackgroundScrim,
  backgroundImageFilter,
  type BackgroundSample,
  type BackgroundTreatment,
} from "../../core/background-treatment"
import {
  backgroundFillImage,
  backgroundFillSamples,
  type BackgroundFill,
} from "../../core/background-fill"
import "./background-treatment.css"

interface PaintedSource {
  url?: string
  fillImage?: string
  fillKind?: BackgroundFill["kind"]
}

interface PaintedImage extends PaintedSource {
  previous?: PaintedSource
  samples?: BackgroundSample[]
}

const sourceKey = (source: PaintedSource) =>
  source.fillImage ?? source.url ?? "__none"

function sampleImage(image: HTMLImageElement): BackgroundSample[] | undefined {
  try {
    const canvas = document.createElement("canvas")
    canvas.width = 48
    canvas.height = 27
    const context = canvas.getContext("2d", { willReadFrequently: true })

    if (!context) {
      return undefined
    }

    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    const samples: BackgroundSample[] = []
    for (let i = 0; i < data.length; i += 4) {
      // Transparent pixels can reveal an unknown layer underneath.
      if (data[i + 3] < 255) {
        return undefined
      }

      samples.push([data[i], data[i + 1], data[i + 2]])
    }

    return samples
  } catch {
    // Cross-origin images without CORS retain a conservative scrim.
    return undefined
  }
}

/** Shared by live, editor and gallery backdrops; never filters foreground UI. */
export function BackgroundTreatmentLayers({
  url,
  fill,
  fallbackUrl,
  fit = "cover",
  position = "center",
  overlayOpacity = 0,
  treatment,
  foreground = "#ffffff",
  reducedMotion = false,
  onUnavailable,
}: {
  url?: string
  fill?: BackgroundFill
  fallbackUrl?: string
  fit?: "cover" | "contain"
  position?: "center" | "top" | "bottom" | "left" | "right"
  overlayOpacity?: number
  treatment?: BackgroundTreatment
  foreground?: string
  reducedMotion?: boolean
  onUnavailable?: (url: string) => void
}) {
  const fillImage = backgroundFillImage(fill)
  const fillKind = fillImage ? fill?.kind : undefined
  const solidColor =
    fillImage && fill?.kind === "solid" ? fill.color : undefined
  const [painted, setPainted] = useState<PaintedImage>({
    url: fillImage ? undefined : url,
    fillImage,
    fillKind,
  })
  const [systemReducedMotion, setSystemReducedMotion] = useState(false)
  const animate = !reducedMotion && !systemReducedMotion
  const automatic = treatment?.autoContrast === true
  const unavailableRef = useRef(onUnavailable)
  useEffect(() => {
    unavailableRef.current = onUnavailable
  }, [onUnavailable])

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setSystemReducedMotion(media.matches)
    update()
    media.addEventListener("change", update)

    return () => media.removeEventListener("change", update)
  }, [])

  useEffect(() => {
    let active = true
    const requests: HTMLImageElement[] = []

    const commitSource = (
      next: PaintedSource,
      samples?: BackgroundSample[],
    ) => {
      if (!active) {
        return
      }

      setPainted((previous) => ({
        ...next,
        ...(animate &&
        (previous.url || previous.fillImage) &&
        sourceKey(previous) !== sourceKey(next)
          ? {
              previous: {
                url: previous.url,
                fillImage: previous.fillImage,
                fillKind: previous.fillKind,
              },
            }
          : {}),
        ...(samples ? { samples } : {}),
      }))
    }

    if (fillImage) {
      commitSource(
        { fillImage, fillKind },
        automatic && solidColor
          ? backgroundFillSamples({ kind: "solid", color: solidColor })
          : undefined,
      )

      return () => {
        active = false
      }
    }

    if (!url) {
      commitSource({ url: fallbackUrl })

      return () => {
        active = false
      }
    }

    const source = url
    const commit = (image: HTMLImageElement, canSample: boolean) => {
      if (!active) {
        return
      }

      const samples = automatic && canSample ? sampleImage(image) : undefined
      commitSource({ url: source }, samples)
    }
    const unavailable = () => {
      if (!active) {
        return
      }

      setPainted({ url: fallbackUrl })
      unavailableRef.current?.(source)
    }
    const request = (cors: boolean, canSample: boolean) => {
      if (!active) {
        return
      }

      const image = new Image()
      requests.push(image)

      if (cors) {
        image.crossOrigin = "anonymous"
      }

      image.onload = () => commit(image, canSample)
      image.onerror = () => {
        if (!active) {
          return
        }

        // A blocked pixel read must not discard an otherwise renderable image.
        if (cors) {
          request(false, false)
        } else {
          unavailable()
        }
      }
      image.src = source
    }

    try {
      const foreign =
        new URL(source, window.location.href).origin !== window.location.origin
      request(foreign, true)
    } catch {
      unavailable()
    }

    return () => {
      active = false
      for (const image of requests) {
        image.onload = null
        image.onerror = null
        image.src = ""
      }
    }
  }, [url, fillImage, fillKind, solidColor, fallbackUrl, automatic, animate])

  useEffect(() => {
    if (!painted.previous) {
      return
    }

    if (!animate) {
      setPainted((current) => ({ ...current, previous: undefined }))

      return
    }

    const timer = window.setTimeout(() => {
      setPainted((current) => ({ ...current, previous: undefined }))
    }, 200)

    return () => window.clearTimeout(timer)
  }, [painted.url, painted.fillImage, painted.previous, animate])

  const scrim = useMemo(
    () =>
      automatic
        ? automaticBackgroundScrim({
            samples: painted.previous ? undefined : painted.samples,
            foreground,
            brightness: treatment.brightness,
            minimumOpacity: overlayOpacity,
          })
        : {
            color: "#000000",
            opacity: overlayOpacity,
            sampled: false,
            targetReached: false,
          },
    [
      automatic,
      painted.previous,
      painted.samples,
      foreground,
      treatment?.brightness,
      overlayOpacity,
    ],
  )
  const imageStyle = (source: PaintedSource): CSSProperties => ({
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    backgroundImage:
      source.fillImage ??
      ([...new Set([source.url, fallbackUrl])]
        .filter((item): item is string => Boolean(item))
        .map((item) => `url(${JSON.stringify(item)})`)
        .join(", ") ||
        "none"),
    backgroundSize: fit,
    backgroundPosition: position,
    backgroundRepeat: "no-repeat",
    filter: backgroundImageFilter(treatment),
  })

  return (
    <>
      {painted.previous && (
        <div
          aria-hidden="true"
          data-backdrop-previous
          style={imageStyle(painted.previous)}
        />
      )}
      <div
        key={sourceKey(painted)}
        aria-hidden="true"
        data-backdrop-image
        data-backdrop-fill={painted.fillKind}
        data-backdrop-fade={painted.previous && animate ? "true" : undefined}
        style={imageStyle(painted)}
      />
      <div
        aria-hidden="true"
        data-backdrop-scrim
        data-backdrop-auto={automatic || undefined}
        data-backdrop-sampled={automatic ? scrim.sampled : undefined}
        data-backdrop-contrast-met={automatic ? scrim.targetReached : undefined}
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: scrim.color,
          opacity: Math.max(0, Math.min(1, scrim.opacity)),
          pointerEvents: "none",
        }}
      />
    </>
  )
}
