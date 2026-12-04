import { backgroundFillSchema } from "../../core/background-fill"

const MAX_SIDE = 512
const MAX_IMAGE_LENGTH = 1_500_000
const MAX_CACHE_LENGTH = 3_000_000
const MAX_CACHE_ENTRIES = 8
const PNG_PREFIX = "data:image/png;base64,"

export type PackageFillFailure =
  | "BACKGROUND_FILL_INVALID"
  | "BACKGROUND_FILL_GEOMETRY_INVALID"
  | "BACKGROUND_FILL_CANVAS_UNAVAILABLE"
  | "BACKGROUND_FILL_ENCODING_UNAVAILABLE"

export type PackageFillImage =
  | { status: "none" }
  | { status: "pending" }
  | { status: "unavailable"; reason: PackageFillFailure }
  | { status: "ready"; image: string; width: number; height: number }

interface RasterContext {
  fillStyle: CanvasRenderingContext2D["fillStyle"]
  fillRect: CanvasRenderingContext2D["fillRect"]
  createLinearGradient: CanvasRenderingContext2D["createLinearGradient"]
}

export interface PackageFillCanvas {
  width: number
  height: number
  getContext: (
    contextId: "2d",
    options?: { alpha: boolean },
  ) => RasterContext | null
  toDataURL: (mime: "image/png") => string
}

export interface PackageFillViewport {
  width: number
  height: number
}

function packageFillImageDimensions(
  value: unknown,
): PackageFillViewport | undefined {
  if (
    typeof value !== "string" ||
    value.length > MAX_IMAGE_LENGTH ||
    !value.startsWith(PNG_PREFIX)
  ) {
    return undefined
  }

  const encoded = value.slice(PNG_PREFIX.length)

  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded) || encoded.length % 4 !== 0) {
    return undefined
  }

  try {
    const header = atob(encoded.slice(0, 44))

    if (
      header.length < 24 ||
      [137, 80, 78, 71, 13, 10, 26, 10].some(
        (byte, index) => header.charCodeAt(index) !== byte,
      ) ||
      header.slice(12, 16) !== "IHDR"
    ) {
      return undefined
    }

    const integer = (offset: number) =>
      [0, 1, 2, 3].reduce(
        (sum, index) => sum * 256 + header.charCodeAt(offset + index),
        0,
      )
    const accepted =
      integer(8) === 13 &&
      integer(16) > 0 &&
      integer(20) > 0 &&
      integer(16) <= MAX_SIDE &&
      integer(20) <= MAX_SIDE

    return accepted ? { width: integer(16), height: integer(20) } : undefined
  } catch {
    return undefined
  }
}

/** Accept only a small PNG with a bounded IHDR, never CSS, SVG or network URLs. */
export function isPackageBackgroundFillImage(value: unknown): value is string {
  return packageFillImageDimensions(value) !== undefined
}

function fillIdentity(value: unknown) {
  const result = backgroundFillSchema.safeParse(value)

  if (!result.success) {
    return undefined
  }

  const fill = result.data

  return fill.kind === "solid"
    ? { ...fill, color: fill.color.toLowerCase() }
    : {
        ...fill,
        from: fill.from.toLowerCase(),
        to: fill.to.toLowerCase(),
        angle: fill.angle % 360,
      }
}

/** A primitive identity keeps equivalent frame snapshots out of the raster path. */
export function packageBackgroundFillKey(value: unknown): string {
  if (value === undefined || value === null) {
    return "none"
  }

  const fill = fillIdentity(value)

  return fill ? JSON.stringify(fill) : "invalid"
}

/** Instance-local LRU: no network, external images or player/account data. */
export function createPackageBackgroundFillRasterizer(
  createCanvas: () => PackageFillCanvas = () =>
    document.createElement("canvas"),
) {
  const cache = new Map<
    string,
    Extract<PackageFillImage, { status: "ready" }>
  >()
  let cacheLength = 0

  return {
    render(
      value: unknown,
      viewport: PackageFillViewport | null,
    ): PackageFillImage {
      if (value === undefined || value === null) {
        return { status: "none" }
      }

      const fill = fillIdentity(value)

      if (!fill) {
        return { status: "unavailable", reason: "BACKGROUND_FILL_INVALID" }
      }

      if (!viewport) {
        return { status: "pending" }
      }

      if (
        !Number.isSafeInteger(viewport.width) ||
        !Number.isSafeInteger(viewport.height) ||
        viewport.width < 0 ||
        viewport.height < 0
      ) {
        return {
          status: "unavailable",
          reason: "BACKGROUND_FILL_GEOMETRY_INVALID",
        }
      }

      if (viewport.width === 0 || viewport.height === 0) {
        return { status: "pending" }
      }

      const scale = Math.min(
        1,
        MAX_SIDE / Math.max(viewport.width, viewport.height),
      )
      const width = Math.max(1, Math.round(viewport.width * scale))
      const height = Math.max(1, Math.round(viewport.height * scale))
      const key = JSON.stringify([fill, width, height])
      const previous = cache.get(key)

      if (previous) {
        cache.delete(key)
        cache.set(key, previous)

        return previous
      }

      let canvas: PackageFillCanvas | undefined = undefined

      try {
        canvas = createCanvas()
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext("2d", { alpha: false })

        if (!context) {
          return {
            status: "unavailable",
            reason: "BACKGROUND_FILL_CANVAS_UNAVAILABLE",
          }
        }

        if (fill.kind === "solid") {
          context.fillStyle = fill.color
        } else {
          // CSS angle zero points up; the line spans the actual rectangle.
          const radians = (fill.angle * Math.PI) / 180
          const dx = Math.sin(radians)
          const dy = -Math.cos(radians)
          const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2
          const gradient = context.createLinearGradient(
            width / 2 - dx * half,
            height / 2 - dy * half,
            width / 2 + dx * half,
            height / 2 + dy * half,
          )
          gradient.addColorStop(0, fill.from)
          gradient.addColorStop(1, fill.to)
          context.fillStyle = gradient
        }

        context.fillRect(0, 0, width, height)
      } catch {
        return {
          status: "unavailable",
          reason: "BACKGROUND_FILL_CANVAS_UNAVAILABLE",
        }
      }

      let image = ""

      try {
        image = canvas.toDataURL("image/png")
      } catch {
        return {
          status: "unavailable",
          reason: "BACKGROUND_FILL_ENCODING_UNAVAILABLE",
        }
      }

      const encodedDimensions = packageFillImageDimensions(image)

      if (
        encodedDimensions?.width !== width ||
        encodedDimensions.height !== height
      ) {
        return {
          status: "unavailable",
          reason: "BACKGROUND_FILL_ENCODING_UNAVAILABLE",
        }
      }

      const result = { status: "ready" as const, image, width, height }
      cache.set(key, result)
      cacheLength += image.length

      while (cache.size > MAX_CACHE_ENTRIES || cacheLength > MAX_CACHE_LENGTH) {
        const oldest = cache.keys().next().value

        if (oldest === undefined) {
          break
        }

        cacheLength -= cache.get(oldest)?.image.length ?? 0
        cache.delete(oldest)
      }

      return result
    },
  }
}
