import { readFileSync } from "node:fs"
import i18n from "i18next"
import { describe, expect, it } from "vitest"
import { siteLanguages, siteText } from "../locales"
import {
  audienceChoices,
  formatChoices,
} from "../web/marketing/catalogue-filters"
import { gameExperienceLabels } from "../web/marketing/game-experience"
import { gameOccasions } from "../web/marketing/game-occasions"

// Independent UI requirement: public catalogue controls must resolve in the
// selected language, including labels added outside the original dictionaries.
const heading = "Find the perfect game for your occasion"
const literalFilterKeys = [
  "Occasion",
  "Filters",
  "Duration",
  "Any duration",
  "Up to 15 minutes",
  "16–30 minutes",
  "Over 30 minutes",
  "Who is playing?",
  "Everyone",
  "Game format",
  "All formats",
  "Search games",
  "Clear filters",
  "No games found",
] as const
const renderedKeys = [
  heading,
  ...literalFilterKeys,
  ...Object.values(gameExperienceLabels),
  ...gameOccasions.map(({ title }) => title),
  ...audienceChoices.filter(Boolean),
  ...formatChoices.filter(Boolean),
]
const expectedVisibleHeading = {
  en: heading,
  fr: "Trouvez le jeu idéal pour votre occasion",
  de: "Findet das passende Spiel für euren Anlass",
  es: "Encuentra el juego perfecto para tu ocasión",
  it: "Trova il gioco perfetto per la tua occasione",
  ja: "イベントにぴったりのゲームを見つけましょう",
  tr: "Etkinliğiniz için mükemmel oyunu bulun",
  vi: "Tìm trò chơi phù hợp cho sự kiện của bạn",
  he: "מצאו את המשחק המתאים לאירוע שלכם",
} as const

describe("public catalogue rendered locale resolution", () => {
  it("covers the heading and literal filter keys used by the original components", () => {
    const marketing = readFileSync(
      new URL("../web/marketing/MarketingSite.tsx", import.meta.url),
      "utf8",
    )
    const filters = readFileSync(
      new URL("../web/marketing/ReadyMadeGames.tsx", import.meta.url),
      "utf8",
    )
    expect(marketing).toContain(`t("${heading}")`)
    for (const key of literalFilterKeys) {
      expect(filters, key).toContain(JSON.stringify(key))
    }
    expect(filters).toContain("gameExperienceLabels[")
    expect(Object.values(gameExperienceLabels)).toEqual([
      "All games",
      "Quiz & Party Games",
      "Story-Building Games",
    ])
    expect([...siteLanguages]).toEqual(Object.keys(expectedVisibleHeading))
  })

  for (const language of siteLanguages) {
    it(`${language} resolves the actual catalogue controls without another language's fallback`, async () => {
      await i18n.changeLanguage(language)
      for (const key of renderedKeys) {
        const resource: unknown = i18n.getResource(language, "tadazzSite", key)
        expect(typeof resource, `${language}: ${key}`).toBe("string")
        expect(resource, `${language}: ${key}`).not.toBe("")
        expect(siteText(key), `${language}: ${key}`).toBe(resource)
      }
      expect(siteText(heading)).toBe(expectedVisibleHeading[language])
    })
  }
})
