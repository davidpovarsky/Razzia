import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { usesAuthoredNativeInterim } from "../../core/show-themes/native-interim"
import type {
  ThemeEditableElement,
  ThemeOverrides,
} from "../../core/show-themes/selection"
import { ShowThemeScope } from "../show-themes/context"
import { TadazzSceneTitleScreen } from "./native-scene-screens"

// Existing tracked original artwork exercises the authored-image route.
// It is a fixture, not a replacement for the approved Stern album artwork.
const foreground = "/tadazz-show/family-mixup/interims/refined/archives.webp"
const nativeThemes = ["family-mixup", "through-the-years", "tadazz-classic"]

function renderScene(
  themeId: string,
  {
    withArt = true,
    kind = "transition",
    title = "סיבוב 7 | הכוכבים של המשפחה",
    subtitle = "תיאור שנשמר בנפרד מהאיור",
    elements,
    editableElements,
  }: {
    withArt?: boolean
    kind?: string
    title?: string
    subtitle?: string
    elements?: ThemeOverrides["elements"]
    editableElements?: ThemeEditableElement[]
  } = {},
) {
  const version = themeId === "family-mixup" ? "1.1.0" : "1.0.0"
  const theme = resolveShowTheme({
    selection: { id: themeId, version },
    role: "spectator",
    ...(editableElements ? { editableElements } : {}),
    scope: {
      themeId,
      themeVersion: version,
      overrides: {
        elements: {
          ...(withArt
            ? {
                "theme:interim-art": {
                  imageUrl: foreground,
                  effect: "float",
                  effectDurationMs: 5000,
                },
              }
            : {}),
          ...elements,
        },
      },
    },
  })

  return {
    theme,
    html: renderToString(
      createElement(
        ShowThemeScope,
        { theme },
        createElement(TadazzSceneTitleScreen, {
          scene: {
            kind,
            title,
            description: subtitle,
            durationMs: 5000,
            advance: "manual",
          },
        }),
      ),
    ),
  }
}

describe("Shared authored native interim foreground", () => {
  it.each(nativeThemes)(
    "renders explicit %s art with native editable text and existing motion controls",
    (themeId) => {
      const { theme, html } = renderScene(themeId)
      const original = renderScene(themeId, { withArt: false }).theme

      expect(theme.diagnostics).toEqual([])
      expect(usesAuthoredNativeInterim(theme, "transition")).toBe(true)
      expect(usesAuthoredNativeInterim(theme, "opening")).toBe(false)
      expect(usesAuthoredNativeInterim(theme, "interlude")).toBe(false)
      expect(usesAuthoredNativeInterim(original, "transition")).toBe(false)
      expect(theme.definition).toBe(original.definition)
      expect(theme.slots).toEqual(original.slots)
      expect(theme.audio).toEqual(original.audio)
      expect(theme.elements?.["theme:interim-art"]?.imageUrl).toBe(foreground)
      expect(html).toContain('data-testid="tadazz-illustrated-interim"')
      expect(html).toContain('data-studio-element="title"')
      expect(html).toContain('data-studio-element="subtitle"')
      expect(html).toContain('data-theme-element="theme:interim-art"')
      expect(html).toContain('src="' + foreground + '"')
      expect(html).toContain("סיבוב 7")
      expect(html).toContain("הכוכבים של המשפחה")
      expect(html).toContain("תיאור שנשמר בנפרד מהאיור")
      expect(html).not.toContain("fm-stars-illustration")
      expect(html).not.toContain("fm-emblem-hero")
      expect(html).toContain("tadazz-editable-float 5000ms")
      expect(html).toContain('data-scene-paused="true"')
      expect(html).toContain("prefers-reduced-motion:reduce")
    },
  )

  it.each(nativeThemes)(
    "preserves the full-frame %s foreground independently of editable copy",
    (themeId) => {
      const { theme, html } = renderScene(themeId, {
        title: "Round 1 | The family stars",
        elements: {
          "theme:interim-layer": {
            imageUrl: foreground,
            effect: "float",
            effectDurationMs: 5000,
          },
        },
      })
      expect(theme.diagnostics).toEqual([])
      expect(html).toContain('data-art-layout="full-frame"')
      expect(html).toContain('data-theme-element="theme:interim-layer"')
      expect(html).not.toMatch(/<[^>]*data-theme-element="theme:interim-art"/u)
      expect(html).toContain('data-studio-element="title"')
      expect(html).toContain('data-studio-element="subtitle"')
      expect(html).toContain("The family stars")
      expect(html).toContain("tadazz-editable-float 5000ms")
    },
  )

  it("retains bounded art when no full-frame image is authored", () => {
    const { html } = renderScene("family-mixup", {
      elements: { "theme:interim-layer": { effect: "float" } },
    })
    expect(html).not.toContain('data-art-layout="full-frame"')
    expect(html).toContain('data-theme-element="theme:interim-art"')
  })

  it("keeps English copy live and honors authored text formatting", () => {
    const { html } = renderScene("through-the-years", {
      title: "Round 3 | Family memories",
      subtitle: "Open the family album",
      elements: {
        title: { fontSize: 100, color: "#ffeed0" },
        subtitle: { textAlign: "start" },
      },
    })
    expect(html).toContain("Round 3")
    expect(html).toContain("Family memories")
    expect(html).toContain("Open the family album")
    expect(html).toContain('dir="auto"')
    expect(html).toContain("font-size:100px!important")
    expect(html).toContain("color:#ffeed0!important")
    expect(html).toContain("text-align:start!important")
  })

  it.each(nativeThemes)(
    "retains the existing %s transition when no image is configured",
    (themeId) => {
      const { html } = renderScene(themeId, {
        withArt: false,
        elements: { "theme:interim-art": { effect: "float" } },
      })
      expect(html).not.toContain('data-testid="tadazz-illustrated-interim"')
      expect(html).toContain("הכוכבים של המשפחה")
      if (themeId === "family-mixup") {
        expect(html).toContain("fm-round-interim")
        expect(html).toContain("fm-stars-illustration")
      } else {
        expect(html).toContain('data-testid="tadazz-screen-message"')
      }
    },
  )

  it.each(
    nativeThemes.flatMap((id) =>
      ["opening", "closing"].map((kind) => [id, kind]),
    ),
  )(
    "retains the existing %s %s renderer even when interim art is configured",
    (themeId, kind) => {
      const { html } = renderScene(themeId, { kind })
      expect(html).not.toContain('data-testid="tadazz-illustrated-interim"')
      expect(html).not.toContain('src="' + foreground + '"')
    },
  )

  it.each(nativeThemes)(
    "respects an explicit empty %s editable policy",
    (themeId) => {
      const { theme, html } = renderScene(themeId, { editableElements: [] })
      expect(theme.editableElements).toEqual([])
      expect(usesAuthoredNativeInterim(theme, "transition")).toBe(false)
      expect(theme.elements?.["theme:interim-art"]).toBeUndefined()
      expect(html).not.toContain('data-testid="tadazz-illustrated-interim"')
    },
  )

  it("does not add the native foreground capability to the Razzia renderer", () => {
    const { theme, html } = renderScene("razzia-original")
    expect(theme.definition.rendererId).toBe("razzia-native-stage")
    expect(theme.elements?.["theme:interim-art"]).toBeUndefined()
    expect(html).not.toContain('data-testid="tadazz-illustrated-interim"')
  })
})
