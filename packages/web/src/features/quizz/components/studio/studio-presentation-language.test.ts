import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"
import { PRESENTATION_LOCALES } from "@razzia/extensions/core"
import { StudioPresentationLanguage } from "./studio-presentation-language"
import type { StudioSelectItem } from "./studio-select"

const select = vi.hoisted(() => ({
  props: null as null | {
    value: string
    onChange: (value: string) => void
    items: StudioSelectItem[]
  },
}))
vi.mock("./studio-select", () => ({
  StudioSelect: (props: NonNullable<typeof select.props>) => {
    select.props = props

    return createElement(
      "div",
      null,
      props.items.map((item) => item.label).join(", "),
    )
  },
}))

describe("Studio game language selector", () => {
  it("offers all nine languages and changes only the saved locale", async () => {
    const i18n = createInstance()
    await i18n.init({
      lng: "he",
      fallbackLng: false,
      initAsync: false,
      resources: {
        he: {
          extensions: {
            studio: {
              settings: {
                presentationLanguage: "שפת המשחק",
                presentationLanguageAutomatic: "לפי שפת הממשק",
                presentationLanguageDescription: "השאלות נשארות ללא שינוי",
              },
            },
          },
          common: {
            language: Object.fromEntries(
              PRESENTATION_LOCALES.map((locale) => [locale, locale]),
            ),
          },
        },
      },
    })
    const onChange = vi.fn()
    const html = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(StudioPresentationLanguage, { value: "he", onChange }),
      ),
    )
    expect(html).toContain("שפת המשחק")
    expect(select.props?.value).toBe("he")
    expect(select.props?.items.map((item) => item.value)).toEqual([
      "automatic",
      ...PRESENTATION_LOCALES,
    ])
    select.props?.onChange("en")
    select.props?.onChange("automatic")
    select.props?.onChange("invalid")
    expect(onChange.mock.calls).toEqual([["en"], [undefined]])
    expect(i18n.language).toBe("he")
  })
})
