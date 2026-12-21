import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { beforeAll, describe, expect, it } from "vitest"
import { sceneConfigSchema } from "../../core/studio-timeline-schema"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { APPROVED_THEME_IDS } from "../original-themes/approved-theme-contract"
import { OriginalThemeScene } from "../original-themes/OriginalThemeScene"
import { ShowThemeScope } from "../show-themes/context"
import { NativeClassicScene } from "../show-library-preview/native-classic-scene"
import { TopPickV4, LeaderboardV4 } from "../tadazz-v4/components"
import type { TadazzV4Data } from "../tadazz-v4/types"
import type { ShowScene } from "./presentation-scene"
import type { TadazzStageHandle } from "./TadazzStage"
import { planTransition, runSteps } from "./show-director"
import { StageSceneCaption, type StageSceneText } from "./stage-scene-caption"

const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({ lng: "he", fallbackLng: "en", resources: {} })
})
const render = (node: ReactNode) =>
  renderToStaticMarkup(createElement(I18nextProvider, { i18n }, node))
const idle = { mode: "idle" as const, questionKey: null }
const title = "הכותרת שכתבנו במופע"
const subtitle = "התיאור המקורי של המסך"

describe("authored native scene text", () => {
  it.each(["opening", "closing"] as const)(
    "%s keeps authored copy through director dispatch into the native caption",
    async (kind) => {
      const scene: ShowScene = {
        kind: "scene",
        key: kind,
        scene: { kind, title, subtitle },
      }
      let html = ""
      let receivedWinner: unknown = "not-called"
      const paint = (
        text: StageSceneText | undefined,
        variant: "intro" | "finale",
      ) => {
        html = render(
          createElement(StageSceneCaption, {
            text,
            variant,
            fallbackTitle: "Native default caption",
          }),
        )
      }
      const handle = {
        showIntro: (text?: StageSceneText) =>
          new Promise<void>((resolve) => {
            paint(text, "intro")
            resolve()
          }),
        showFinale: (winner: unknown, text?: StageSceneText) =>
          new Promise<void>((resolve) => {
            receivedWinner = winner
            paint(text, "finale")
            resolve()
          }),
      } as unknown as TadazzStageHandle
      expect(
        await runSteps(handle, planTransition(null, scene, idle), () => true),
      ).toBe(true)
      expect(html).toContain('data-studio-element="title"')
      expect(html).toContain('data-studio-element="subtitle"')
      expect(html).toContain(title)
      expect(html).toContain(subtitle)
      expect(html).not.toContain("Native default caption")

      if (kind === "closing") {
        expect(receivedWinner).toBeNull()
      }
    },
  )

  it("shows tied real winners on the authored celebration finale", () => {
    const finale: ShowScene = {
      kind: "scene",
      key: "celebration-finale",
      scene: { kind: "animation", preset: "grand-finale" },
      activeSceneData: {
        leaderboard: {
          isFinal: true,
          entries: [
            { rank: 1, displayName: "Ada", points: 90 },
            { rank: 2, displayName: "Grace", points: 90 },
            { rank: 3, displayName: "Edsger", points: 60 },
          ],
        },
      },
    }
    expect(planTransition(null, finale, idle)).toEqual([
      { op: "showFinale", winner: { name: "Ada & Grace", score: 90 } },
    ])
  })

  it.each(["intro", "finale"] as const)(
    "%s preserves the native default caption and omits an unauthored subtitle",
    (variant) => {
      const html = render(
        createElement(StageSceneCaption, {
          variant,
          fallbackTitle: "Native default caption",
        }),
      )
      expect(html).toContain("Native default caption")
      expect(html).not.toContain('data-studio-element="subtitle"')
      expect(html).not.toContain("font-size:")
    },
  )

  it("retains the native title when only a subtitle is authored", () => {
    const html = render(
      createElement(StageSceneCaption, {
        variant: "intro",
        fallbackTitle: "Native default caption",
        text: { subtitle },
      }),
    )
    expect(html).toContain("Native default caption")
    expect(html).toContain(subtitle)
    expect(html).toContain('data-studio-element="subtitle"')
  })

  it("keeps cinematic cards on their established media owner", () => {
    const scene: ShowScene = {
      kind: "scene",
      key: "media-opening",
      scene: {
        kind: "opening",
        title,
        subtitle,
        mediaUrl: "/media/opening.mp4",
        mediaType: "video",
      },
    }
    expect(planTransition(null, scene, idle)).toEqual([{ op: "custom" }])
  })

  it("propagates spotlight's authored title without inventing a winning answer", async () => {
    const scene: ShowScene = {
      kind: "scene",
      key: "spotlight",
      scene: { kind: "animation", preset: "spotlight", title, subtitle },
    }
    let html = ""
    const handle = {
      showTopPick: (input: {
        title?: string
        subtitle?: string
        emptyMessage?: string
      }) =>
        new Promise<void>((resolve) => {
          html = render(
            createElement(TopPickV4, {
              data: {
                title: input.title,
                subtitle: input.subtitle,
                emptyMessage: input.emptyMessage,
                answers: [],
              },
            }),
          )
          resolve()
        }),
    } as unknown as TadazzStageHandle
    expect(
      await runSteps(handle, planTransition(null, scene, idle), () => true),
    ).toBe(true)
    expect(html).toContain('data-studio-element="title"')
    expect(html).toContain('data-studio-element="results"')
    expect(html).toContain(title)
    expect(html.split(subtitle)).toHaveLength(2)
    expect(html).not.toContain('data-studio-element="answer:')
  })

  it.each(APPROVED_THEME_IDS)(
    "renders actual authored spotlight text and read-only results in %s",
    (family) => {
      const theme = resolveShowTheme({
        selection: { id: family, version: "1.1.0", overrides: {} },
        role: "manager",
      })
      const data: TadazzV4Data = {
        title,
        subtitle,
        emptyMessage: subtitle,
        answers: [{ title: "Actual winning response" }],
        counts: [3],
        topIndex: 0,
      }
      const html = render(
        createElement(
          ShowThemeScope,
          { theme },
          createElement(OriginalThemeScene, {
            family,
            scene: "top-pick",
            data,
          }),
        ),
      )
      expect(html).toContain('data-studio-element="title"')
      expect(html).toContain('data-studio-element="subtitle"')
      expect(html).toContain('data-studio-element="results"')
      expect(html).toContain(title)
      expect(html.split(subtitle)).toHaveLength(2)
      expect(html).toContain("Actual winning response")
      expect(html).not.toContain('data-studio-element="answer:')
    },
  )

  it.each(["interimResults", "leaderboard"] as const)(
    "%s empty state retains native content and a selectable results surface",
    (kind) => {
      const scene = sceneConfigSchema.parse({
        id: "11111111-1111-4111-8111-111111111111",
        kind,
        title,
        advance: "manual",
        durationMs: 5000,
      })
      const html = render(
        createElement(NativeClassicScene, {
          scene,
          elapsedMs: 0,
          paused: true,
          epoch: 0,
        }),
      )
      expect(html).toContain('data-testid="tadazz-screen-message"')
      expect(html).toContain(
        `data-studio-element="${
          kind === "interimResults" ? "results" : "leaderboard"
        }"`,
      )
      expect(html).toContain('data-studio-element="title"')
      expect(html).toContain(title)
      expect(html).not.toContain('data-studio-element="answer:')
    },
  )

  it("keeps Classic leaderboard text and computed scores on their native roles", () => {
    const html = render(
      createElement(LeaderboardV4, {
        data: {
          title,
          teams: [{ id: "one", name: "A real score row", score: 42 }],
        },
      }),
    )
    expect(html).toContain('data-studio-element="leaderboard"')
    expect(html).toContain('data-studio-element="title"')
    expect(html).toContain(title)
    expect(html).toContain("A real score row")
    expect(html).toContain("42")
    expect(html).not.toContain('data-studio-element="answer:')
  })
})
