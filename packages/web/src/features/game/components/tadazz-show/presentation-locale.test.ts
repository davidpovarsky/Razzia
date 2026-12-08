import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createInstance } from "i18next"
import { I18nextProvider, useTranslation } from "react-i18next"
import { describe, expect, it } from "vitest"
import { PresentationLocale } from "./presentation-locale"

function Label() {
  const { t } = useTranslation()

  return createElement("span", null, t("waiting"))
}

describe("game presentation locale boundary", () => {
  it.each(["he", "he-IL", "HE_il", "iw-IL"])(
    "scopes saved Hebrew (%s) independently from the editor language",
    async (locale) => {
      const i18n = createInstance()
      await i18n.init({
        lng: "en",
        fallbackLng: false,
        initAsync: false,
        resources: {
          en: { translation: { waiting: "Waiting" } },
          he: { translation: { waiting: "ממתינים" } },
        },
      })
      const html = renderToStaticMarkup(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(
            "main",
            null,
            createElement(Label),
            createElement(PresentationLocale, { locale }, createElement(Label)),
          ),
        ),
      )
      expect(html).toContain("<span>Waiting</span>")
      expect(html).toContain('dir="rtl" lang="he"')
      expect(html).toContain("<span>ממתינים</span>")
      expect(i18n.language).toBe("en")
    },
  )
})
