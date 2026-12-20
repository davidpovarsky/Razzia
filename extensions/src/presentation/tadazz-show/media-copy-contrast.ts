import type { CSSProperties } from "react"
import type { ThemeElementStyle } from "../../core/show-themes/selection"

import { contrastingTextColor, readableTextColor } from "../show-themes/text-contrast"

export function mediaCopyContrastStyle(
  authored?: ThemeElementStyle,
): CSSProperties {
  const background =
    authored?.backgroundColor ??
    contrastingTextColor(authored?.color ?? "#fff8ec")
  const color = readableTextColor(authored?.color, background)

  return {
    "--media-copy-background": background,
    "--media-copy-color": color,
  } as CSSProperties
}
