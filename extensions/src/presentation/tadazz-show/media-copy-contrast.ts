import type { CSSProperties } from "react"
import type { ThemeElementStyle } from "../../core/show-themes/selection"

const darkSurface = "#21122f"
const lightSurface = "#fff8ec"

function luminance(hex: string) {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255

    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }

  return channel(1) * 0.2126 + channel(3) * 0.7152 + channel(5) * 0.0722
}

function contrastingSurface(ink: string) {
  const inkLight = luminance(ink)
  const candidates = [darkSurface, lightSurface, "#000000", "#ffffff"]

  return (
    candidates.find((candidate) => {
      const surfaceLight = luminance(candidate)

      return (
        (Math.max(inkLight, surfaceLight) + 0.05) /
          (Math.min(inkLight, surfaceLight) + 0.05) >=
        4.5
      )
    }) ?? lightSurface
  )
}

/** Resolved authoring colors stay authoritative; only missing colors get defaults. */
export function mediaCopyContrastStyle(
  authored?: ThemeElementStyle,
): CSSProperties {
  const background =
    authored?.backgroundColor ??
    contrastingSurface(authored?.color ?? lightSurface)
  const color = authored?.color ?? contrastingSurface(background)

  return {
    "--media-copy-background": background,
    "--media-copy-color": color,
  } as CSSProperties
}
