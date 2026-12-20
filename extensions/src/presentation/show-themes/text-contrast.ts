const darkInk = "#21122f"
const lightInk = "#fff8ec"

function luminance(hex: string) {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255

    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }

  return channel(1) * 0.2126 + channel(3) * 0.7152 + channel(5) * 0.0722
}

export function textContrast(foreground: string, background: string): number {
  const fg = luminance(foreground)
  const bg = luminance(background)

  return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)
}

export function contrastingTextColor(surface: string): string {
  return (
    [darkInk, lightInk, "#000000", "#ffffff"].find(
      (ink) => textContrast(ink, surface) >= 4.5,
    ) ?? lightInk
  )
}

export function readableTextColor(
  color: string | undefined,
  background: string,
): string {
  return color && textContrast(color, background) >= 4.5
    ? color
    : contrastingTextColor(background)
}
