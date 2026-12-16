import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"
import { getPublicDemo } from "../../core/show-library/public-demo-catalogue"
import {
  celebrationGame,
  celebrationShow,
} from "../../core/show-library/celebration-games"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { previewNativeLabels } from "../show-library-preview/i18n"
import { ShowThemeScope } from "../show-themes/context"
import { planTransition } from "../tadazz-show/show-director"
import {
  FullShowSceneView,
  type FullShowInput,
} from "../tadazz-v4/FullShowScenes"

function render(
  id: string,
  data: FullShowInput = {},
  locale: "en" | "he" = "en",
) {
  const { show } = getPublicDemo(id)!
  const theme = resolveShowTheme({
    selection: show.defaults.showTheme,
    role: "spectator",
  })
  const { i18n } = previewNativeLabels(locale)

  return renderToStaticMarkup(
    React.createElement(
      I18nextProvider,
      { i18n },
      React.createElement(
        ShowThemeScope,
        { theme },
        React.createElement(FullShowSceneView, {
          scene: "phone-instructions",
          data,
        }),
      ),
    ),
  )
}

describe("Native catalogue instruction cards", () => {
  it("uses the existing text-free Big 12 trophy at its original aspect ratio", () => {
    const html = render("the-big-12")
    expect(html).toContain("the-big-12/1.2.0/star-list-trophy.png")
    expect(html).toContain('alt="" width="1180" height="1333"')
    expect(render("birthday-spotlight")).not.toContain("star-list-trophy")
  })

  it.each([
    "perfect-pair",
    "the-big-12",
    "birthday-spotlight",
    "through-the-years",
    "number-quest",
  ])("uses web voting in an explicitly web-only %s room", (id) => {
    const scene = {
      id: "instructions",
      kind: "animation" as const,
      preset: "phone-instructions",
      dialNumber: "STALE",
    }
    const [step] = planTransition(
      null,
      {
        kind: "scene",
        key: "instructions",
        scene,
        activeSceneData: { fullShow: { joinMode: "web-only", isLive: true } },
      },
      { mode: "idle", questionKey: null },
    )

    if (step.op !== "showFullShowScene") {
      throw new Error("Expected native instructions")
    }

    expect(step.data.joinMode).toBe("web-only")
    expect(step.data.dialNumber).toBeUndefined()
    const html = render(id, step.data)
    expect(html).toContain("Choose your answer on your device")
    expect(html).not.toMatch(
      /STALE|guide-phone|pp-instructions__phone|phone keypad/u,
    )
    expect(render(id, step.data, "he")).toContain("בחרו את התשובה במכשיר שלכם")
  })

  it.each(["both", "phone-only", undefined] as const)(
    "retains keypad guidance even without a dial number in %s mode",
    (joinMode) => {
      const html = render("birthday-spotlight", { joinMode })
      expect(html).toContain("Press the number of your answer on your phone")
      expect(html).toContain("guide-phone")
    },
  )

  it("keeps the existing Perfect Pair instructions translated in public preview", () => {
    const html = render("perfect-pair", {}, "he")
    expect(html).toContain("איך משחקים?")
    expect(html).not.toContain("perfectPairInstructions.")
  })

  it.each([
    "the-big-12",
    "birthday-spotlight",
    "through-the-years",
    "number-quest",
  ])(
    "routes %s to its own native scene and respects a custom heading",
    (id) => {
      const { show } = getPublicDemo(id)!
      expect(show.cards[1]).toMatchObject({
        key: "how-to-play",
        kind: "animation",
        preset: "phone-instructions",
        advance: "manual",
      })
      const html = render(id, { title: "My own heading" })
      expect(html).toContain(`data-game="${id}"`)
      expect(html).toContain("My own heading")
      expect(html.match(/data-object=/gu)).toHaveLength(3)
      expect(html).not.toContain("full-phone-device")
      expect(render(id, {}, "he")).toContain('dir="rtl"')
    },
  )

  it.each(["the-big-12", "birthday-spotlight", "through-the-years"])(
    "includes physical dialing and a separate poll note in %s",
    (id) => {
      const editable = celebrationShow(celebrationGame(id)!, { editable: true })
      expect(editable.cards[1]).toEqual(getPublicDemo(id)!.show.cards[1])
      const html = render(id)
      expect(html).toContain(
        id === "the-big-12"
          ? "Press your answer number"
          : "Press the number of your answer on your phone",
      )
      expect(html).toContain("Opinion polls are just for fun.")
      expect(html).toContain("<span>*</span><span>0</span><span>#</span>")
    },
  )

  it("distinguishes Number Quest team, phone and device-free guidance", () => {
    const html = render("number-quest")
    expect(html).toContain("Read the challenge carefully")
    expect(html).toContain("Work out your answer")
    expect(html).toContain("Submit your answer and collect points")
    expect(html).toContain("Without devices")
    expect(render("number-quest", { teamMode: true })).toContain(
      "one team member",
    )
    const phone = render("number-quest", { dialNumber: "123" })
    expect(phone).toContain("phone keypad")
    expect(phone).toContain('<bdi dir="ltr">123</bdi>')
    expect(render("number-quest", {}, "he")).toContain("חושבים")
  })
})
