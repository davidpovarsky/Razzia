import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import {
  updateScopedTheme,
  type ShowThemeSlotId,
} from "../../core/show-themes/selection"
import { sceneConfigSchema } from "../../core/studio-timeline-schema"
import { NativeClassicScene } from "../show-library-preview/native-classic-scene"
import { InterludeV4 } from "../tadazz-v4/components"
import {
  TadazzMessageScreen,
  TadazzSceneTitleScreen,
} from "../tadazz-show/native-scene-screens"
import { ShowThemeScope, ThemeVisualSlotProvider } from "./context"
import {
  ThemeSceneBackdropProvider,
  usesThemeSceneText,
} from "./ThemeSceneText"

const render = (
  child: ReactElement,
  {
    id = "perfect-pair",
    version = "1.1.0",
    slot = "interlude",
    scope,
  }: {
    id?: string
    version?: string
    slot?: ShowThemeSlotId
    scope?: unknown
  } = {},
) => {
  const theme = resolveShowTheme({
    selection: { id, version, overrides: {} },
    role: "manager",
    scope,
  })
  expect(theme.diagnostics).toEqual([])

  return renderToStaticMarkup(
    createElement(
      ShowThemeScope,
      { theme },
      createElement(ThemeVisualSlotProvider, { value: slot }, child),
    ),
  )
}

describe("shared native scene typography", () => {
  it.each([
    "perfect-pair",
    "birthday-spotlight",
    "through-the-years",
    "the-big-12",
  ])(
    "uses %s's pinned display font on the actual transition and message routes",
    (id) => {
      const title = "How to play"
      const subtitle = "Read the question, then choose your answer."
      for (const child of [
        createElement(InterludeV4, { data: { title, subtitle } }),
        createElement(TadazzMessageScreen, { headline: title, sub: subtitle }),
      ]) {
        const html = render(child, { id })
        expect(html).toContain(`data-theme-scene-text="${id}"`)
        expect(html).toContain('data-theme-scene-version="1.1.0"')
        expect(html).toContain("Georgia")
        expect(html).toContain("Rubik Variable")
        expect(html).toContain(title)
        expect(html).toContain(subtitle)
        expect(html).toContain('data-studio-element="title"')
        expect(html).toContain('data-studio-element="subtitle"')
        expect(html).not.toContain('class="interlude-ray"')
      }
    },
  )

  it("keeps original code-backed renderers on their existing path", () => {
    const classic = render(
      createElement(InterludeV4, { data: { title: "Original Classic" } }),
      { id: "tadazz-classic", version: "1.0.0" },
    )
    expect(classic).toContain('class="interlude-ray"')
    expect(classic).not.toContain("data-theme-scene-text")
    for (const id of ["family-mixup", "school-files"]) {
      const theme = resolveShowTheme({
        selection: { id, version: "1.1.0", overrides: {} },
        role: "manager",
      })
      expect(theme.diagnostics).toEqual([])
      expect(usesThemeSceneText(theme)).toBe(false)
    }
  })

  it("does not resolve newer cover typography for a saved older theme pin", () => {
    const html = render(
      createElement(InterludeV4, { data: { title: "Saved version" } }),
      { id: "perfect-pair", version: "1.0.0" },
    )
    expect(html).toContain('data-theme-scene-version="1.0.0"')
    expect(html).toContain("Rubik Variable")
    expect(html).not.toContain("Georgia")
  })

  it("keeps Hebrew names and long authored English instructions as independent editable text", () => {
    const title = "החגיגה של נועה ודוד — 12!"
    const subtitle =
      "Our family's own instructions. Please read every answer before making your choice. No words may be rewritten or removed."
    const data = { title, subtitle }
    const before = structuredClone(data)
    const html = render(createElement(InterludeV4, { data }))
    expect(html).toContain(title)
    expect(html).toContain("Our family&#x27;s own instructions.")
    expect(html).toContain("No words may be rewritten or removed.")
    expect(html.match(/dir="auto"/gu)?.length).toBeGreaterThanOrEqual(2)
    expect(data).toEqual(before)
  })

  it("preserves the previously qualified authored-opening fallback", () => {
    const html = render(
      createElement(TadazzMessageScreen, {
        headline: "My own opening",
        sub: "My own subtitle",
      }),
      { slot: "opening" },
    )
    expect(html).not.toContain("data-theme-scene-text")
    expect(html).toContain("My own opening")
    expect(html).toContain("My own subtitle")
  })

  it("does not apply an artwork offset to explicit authored backgrounds", () => {
    const html = render(
      createElement(InterludeV4, {
        data: {
          title: "My background",
          backgroundUrl: "/media/owned-background.png",
        },
      }),
    )
    expect(html).toContain("inset:14% 12%")
    expect(html).not.toContain("var(--theme-scene-text-inset")
  })

  it.each([
    { url: "/media/authored-scene.png" },
    { fill: { kind: "solid" as const, color: "#123456" } },
  ])(
    "centers the actual title fallback over its effective authored backdrop %j",
    (background) => {
      const scene = {
        kind: "transition",
        title: "Our own title",
        subtitle: "Our own background",
        background,
      }
      const before = structuredClone(scene)
      const html = render(createElement(TadazzSceneTitleScreen, { scene }))
      expect(html).toContain("data-theme-scene-text")
      expect(html).toContain("inset:14% 12%")
      expect(html).not.toContain("var(--theme-scene-text-inset")
      expect(scene).toEqual(before)
    },
  )

  it("retains the artwork safe area when explicit theme inheritance suppresses the card backdrop", () => {
    const selection = { id: "perfect-pair", version: "1.1.0", overrides: {} }
    const scope = updateScopedTheme(undefined, selection, {
      slots: { interlude: { inheritance: "inherited" } },
    })
    const html = render(
      createElement(TadazzSceneTitleScreen, {
        scene: {
          kind: "transition",
          title: "Inherited artwork",
          background: { url: "/media/dormant-card-background.png" },
        },
      }),
      {
        id: selection.id,
        version: selection.version,
        slot: "interlude",
        scope,
      },
    )
    expect(html).toContain("var(--theme-scene-text-inset")
  })

  it("uses the stage's final painted fill for empty-result text even without a per-card background", () => {
    const html = render(
      createElement(
        ThemeSceneBackdropProvider,
        { value: { url: null, hasFillOrTreatment: true } },
        createElement(TadazzMessageScreen, {
          headline: "Waiting for responses",
          element: "results",
        }),
      ),
      { slot: "resultsReveal" },
    )
    expect(html).toContain('data-studio-element="results"')
    expect(html).toContain("inset:14% 12%")
    expect(html).not.toContain("var(--theme-scene-text-inset")
  })

  it("preserves the actual cinematic video/title layer owner on authored closing scenes", () => {
    const scene = sceneConfigSchema.parse({
      id: "11111111-1111-4111-8111-111111111111",
      kind: "closing",
      title: "Our own closing",
      subtitle: "Our own credits",
      mediaUrl: "/media/owned-closing.mp4",
      mediaType: "video",
      muted: true,
      advance: "manual",
      durationMs: 5000,
    })
    const before = structuredClone(scene)
    const html = render(
      createElement(NativeClassicScene, {
        scene,
        elapsedMs: 0,
        paused: true,
        epoch: 0,
      }),
      { slot: "closing" },
    )
    expect(html).toContain('data-testid="cinematic-layer-stack-closing"')
    expect(html).toContain('data-testid="scene-video"')
    expect(html).toContain("/media/owned-closing.mp4")
    expect(html).toContain('data-testid="cinematic-layer-native-title"')
    expect(html).toContain("Our own closing")
    expect(html).toContain("Our own credits")
    expect(html).toContain("inset:14% 12%")
    expect(html).not.toContain("var(--theme-scene-text-inset")
    expect(scene).toEqual(before)
  })

  it("accepts the stage's nullable background without dropping the native transition", () => {
    const html = render(
      createElement(InterludeV4, {
        data: { title: "Theme background", backgroundUrl: null },
      }),
    )
    expect(html).toContain("Theme background")
    expect(html).toContain("var(--theme-scene-text-inset")
  })
})
