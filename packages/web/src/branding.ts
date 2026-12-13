import type { ReactEventHandler } from "react"
import { z } from "zod"

const brandingSchema = z.object({
  appName: z.string().optional(),
  colors: z.record(z.string(), z.string()).optional(),
  answerColors: z.array(z.string()).optional(),
  font: z.object({ family: z.string(), url: z.string().optional() }).optional(),
  logo: z.string().optional(),
  favicon: z.string().optional(),
  background: z.string().optional(),
})

export type BrandingTheme = z.infer<typeof brandingSchema>

let current: BrandingTheme | null = null

export const getBranding = (): BrandingTheme | null => current

export const loadBranding = async (): Promise<BrandingTheme | null> => {
  try {
    const response = await fetch("/branding/theme.json", {
      cache: "no-cache",
      signal: AbortSignal.timeout(2000),
    })

    if (!response.ok) {
      return null
    }

    const parsed = brandingSchema.safeParse(await response.json())
    current = parsed.success ? parsed.data : null

    return current
  } catch {
    return null
  }
}

// Pair configurable brand surfaces with readable text; an explicit foreground wins.
const readableForeground = (background: string): string | undefined => {
  if (!CSS.supports("color", background)) {
    return
  }

  const canvas = document.createElement("canvas")
  canvas.height = 1
  canvas.width = 1
  const context = canvas.getContext("2d", { willReadFrequently: true })

  if (!context) {
    return
  }

  context.fillStyle = background
  context.fillRect(0, 0, 1, 1)
  const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data
  const opacity = alpha / 255
  const linear = (channel: number) => {
    const value = (channel * opacity + 255 * (1 - opacity)) / 255

    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  // #21152d
  const inkLuminance = 0.010491254104434765

  if ((luminance + 0.05) / (inkLuminance + 0.05) >= 4.5) {
    return "#21152d"
  }

  return 1.05 / (luminance + 0.05) >= 4.5 ? "#fff" : "#000"
}

export const applyBranding = (theme: BrandingTheme | null): void => {
  if (!theme) {
    return
  }

  const root = document.documentElement

  if (theme.colors) {
    for (const [name, value] of Object.entries(theme.colors)) {
      root.style.setProperty(`--color-${name}`, value)
    }
    for (const name of [
      "primary",
      ...[1, 2, 3, 4, 5].map((index) => `answer-${index}`),
    ]) {
      const color = theme.colors[name]

      if (color && !theme.colors[`${name}-foreground`]) {
        const foreground = readableForeground(color)

        if (foreground) {
          root.style.setProperty(`--color-${name}-foreground`, foreground)
        }
      }
    }
  }

  theme.answerColors?.forEach((color, index) => {
    root.style.setProperty(`--color-answer-${index + 1}`, color)
    const foreground = readableForeground(color)

    if (foreground && !theme.colors?.[`answer-${index + 1}-foreground`]) {
      root.style.setProperty(
        `--color-answer-${index + 1}-foreground`,
        foreground,
      )
    }
  })

  if (theme.font) {
    if (theme.font.url) {
      const link = document.createElement("link")
      link.rel = "stylesheet"
      link.href = theme.font.url
      document.head.appendChild(link)
    }

    root.style.setProperty(
      "--font-display",
      `"${theme.font.family}", sans-serif`,
    )
  }

  if (theme.appName) {
    document.title = theme.appName
  }

  if (theme.favicon) {
    const favicon = document.querySelector<HTMLLinkElement>("link#favicon")

    if (favicon) {
      favicon.href = theme.favicon
    }
  }
}

export const imageFallback =
  (fallback: string): ReactEventHandler<HTMLImageElement> =>
  (event) => {
    event.currentTarget.onerror = null
    event.currentTarget.src = fallback
  }
