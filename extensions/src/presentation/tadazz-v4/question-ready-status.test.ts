import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"
import { resolveShowTheme } from "../../core/show-themes/index"
import { ShowThemeScope } from "../show-themes/context"
import { OriginalThemeScene } from "../original-themes/OriginalThemeScene"
import { previewNativeLabels } from "../show-library-preview/i18n"
import { StageSceneV4 } from "./components"

describe("Question-only stage status is accessible but not a visible focus label", () => {
  it.each(["en", "he"] as const)(
    "keeps accessible status in Classic and original theme (%s)",
    (locale) => {
      const native = previewNativeLabels(locale)
      const data = { question: "Example question", labels: native.v4Labels }
      const classic = renderToString(
        createElement(
          I18nextProvider,
          { i18n: native.i18n },
          createElement(StageSceneV4, {
            scene: "question",
            data,
            assetBase: "/tadazz-show/v4/",
          }),
        ),
      )
      expect(classic).toContain('class="hud-focus tzv4-sr-status"')
      expect(classic).toContain('role="status"')
      expect(classic).not.toMatch(/>FOCUS</u)
      const theme = resolveShowTheme({
        selection: { id: "royal-quiz", version: "1.0.0", overrides: {} },
        role: "manager",
      })
      const original = renderToString(
        createElement(
          I18nextProvider,
          { i18n: native.i18n },
          createElement(
            ShowThemeScope,
            { theme },
            createElement(OriginalThemeScene, {
              family: "royal-quiz",
              scene: "question",
              data,
            }),
          ),
        ),
      )
      expect(original).toContain('class="og-status og-status-announcement"')
      expect(original).not.toMatch(/>FOCUS</u)
    },
  )
})
