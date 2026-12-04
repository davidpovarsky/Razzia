import { z } from "zod"

/** Optional image presentation only; absent values preserve every existing theme. */
export const backgroundTreatmentSchema = z.strictObject({
  brightness: z.number().min(0.25).max(1.5).optional(),
  blurPx: z.number().min(0).max(20).optional(),
  autoContrast: z.boolean().optional(),
})

export type BackgroundTreatment = z.infer<typeof backgroundTreatmentSchema>

export type BackgroundSample = readonly [number, number, number]

const bound = (value: number, low: number, high: number) =>
  Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : low

export function backgroundImageFilter(
  value?: BackgroundTreatment,
): string | undefined {
  if (!value) {
    return undefined
  }

  const brightness = bound(value.brightness ?? 1, 0.25, 1.5)
  const blur = bound(value.blurPx ?? 0, 0, 20)

  return brightness === 1 && blur === 0
    ? undefined
    : `brightness(${brightness}) blur(${blur}px)`
}

/** W3C sRGB relative luminance; source: WCAG22 Understanding 1.4.3. */
export function backgroundLuminance(rgb: BackgroundSample): number {
  const linear = rgb.map((value) => {
    const channel = bound(value, 0, 255) / 255

    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4
  })

  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

export function backgroundContrast(first: number, second: number): number {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

function foregroundRgba(value: string): {
  rgb: BackgroundSample
  alpha: number
} {
  const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(
    value,
  )
    ? value.slice(1)
    : "ffffff"
  const expanded =
    hex.length < 6
      ? hex.replace(/[0-9a-f]/giu, (digit) => digit.repeat(2))
      : hex

  return {
    rgb: [
      Number.parseInt(expanded.slice(0, 2), 16),
      Number.parseInt(expanded.slice(2, 4), 16),
      Number.parseInt(expanded.slice(4, 6), 16),
    ],
    alpha:
      expanded.length === 8
        ? Number.parseInt(expanded.slice(6, 8), 16) / 255
        : 1,
  }
}

/**
 * Select a black or white scrim after the image filter. Sampling is a visual
 * aid, not a claim about physical projectors or all differently colored text.
 * Unknown/tainted images and transitions use both luminance extremes.
 * https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html
 */
export function automaticBackgroundScrim(input: {
  samples?: readonly BackgroundSample[]
  foreground?: string
  brightness?: number
  minimumOpacity?: number
}) {
  const foreground = foregroundRgba(input.foreground ?? "#ffffff")
  const contrastWith = (background: BackgroundSample) => {
    const blend = (channel: number, index: number) =>
      foreground.rgb[index] * foreground.alpha +
      channel * (1 - foreground.alpha)
    const visibleForeground: BackgroundSample = [
      blend(background[0], 0),
      blend(background[1], 1),
      blend(background[2], 2),
    ]

    return backgroundContrast(
      backgroundLuminance(visibleForeground),
      backgroundLuminance(background),
    )
  }
  const white = contrastWith([255, 255, 255]) > contrastWith([0, 0, 0])
  const ink = white ? 255 : 0
  const color = white ? "#ffffff" : "#000000"
  const brightness = bound(input.brightness ?? 1, 0.25, 1.5)
  const samples: readonly BackgroundSample[] = input.samples?.length
    ? input.samples
    : [
        [0, 0, 0],
        [255, 255, 255],
      ]
  const minimum = bound(input.minimumOpacity ?? 0, 0, 0.95)
  const contrastAt = (opacity: number) => {
    let lowest = Number.POSITIVE_INFINITY
    for (const sample of samples) {
      const blend = (channel: number) =>
        bound(channel * brightness, 0, 255) * (1 - opacity) + ink * opacity
      const pixel: BackgroundSample = [
        blend(sample[0]),
        blend(sample[1]),
        blend(sample[2]),
      ]
      lowest = Math.min(lowest, contrastWith(pixel))
    }

    return lowest
  }
  let low = minimum
  let high = 1

  if (contrastAt(1) < 4.5) {
    low = 1
  } else if (contrastAt(low) < 4.5) {
    for (let i = 0; i < 24; i += 1) {
      const middle = (low + high) / 2

      if (contrastAt(middle) >= 4.5) {
        high = middle
      } else {
        low = middle
      }
    }
    low = high
  }

  return {
    color,
    opacity: low,
    sampledContrast: contrastAt(low),
    targetReached: contrastAt(low) >= 4.5,
    sampled: Boolean(input.samples?.length),
  }
}
