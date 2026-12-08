import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"
import type { ExtensionStateEnvelope } from "../../core/state"
import { FamilyBrand } from "../family-mixup/FamilyMixupScene"
import { previewNativeLabels } from "../show-library-preview/i18n"
import { NativeCompositionBoundary } from "./native-composition"

function renderTitle(title: string | undefined, unavailable = false) {
  const { i18n } = previewNativeLabels("he")
  const envelope: ExtensionStateEnvelope = {
    v: 1,
    gameId: "family-saved-title-regression",
    seq: 1,
    epoch: 0,
    phase: "lobby",
    startedAt: 1,
    extras: {
      applicationCompositionTitle: title,
      applicationCompositionUnavailable: unavailable,
    },
  }

  return renderToString(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(NativeCompositionBoundary, {
        envelope,
        role: "spectator",
        children: createElement(FamilyBrand),
      }),
    ),
  )
}

describe("live Family saved game title", () => {
  it.each(["Stern Family Evening", "ערב משפחת שטרן"])(
    "uses the server title %s through the real live boundary",
    (title) => {
      const html = renderTitle(title)
      expect(html).toContain(title)
      expect(html).not.toContain("Family Mix-Up!")
    },
  )

  it("retains the saved title when the optional composition is unavailable", () => {
    const html = renderTitle("Saved Family Evening", true)
    expect(html).toContain("Saved Family Evening")
    expect(html).toContain("composition-unavailable")
    expect(html).not.toContain("Family Mix-Up!")
  })

  it("keeps the theme fallback when the server supplied no game title", () => {
    expect(renderTitle(undefined)).toContain("Family Mix-Up!")
  })

  it("renders an authored title as text", () => {
    const html = renderTitle("<script>not markup</script>")
    expect(html).toContain("&lt;script&gt;not markup&lt;/script&gt;")
    expect(html).not.toContain("<script>not markup</script>")
  })
})
