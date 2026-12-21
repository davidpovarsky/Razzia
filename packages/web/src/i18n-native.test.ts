import { beforeAll, describe, expect, it } from "vitest"
import i18n from "./i18n"

beforeAll(async () => {
  if (!i18n.isInitialized) {
    await new Promise<void>((resolve) => {
      i18n.once("initialized", () => resolve())
    })
  }
})

describe("ordinary native routes without the website entry", () => {
  it.each([
    ["en", "Join game", "Join a game"],
    ["de", "Spiel beitreten", "Spiel beitreten"],
    ["es", "Unirse al juego", "Unirse a un juego"],
    ["fr", "Rejoindre le jeu", "Rejoindre un jeu"],
    ["he", "הצטרפות למשחק", "הצטרפות למשחק"],
    ["it", "Partecipa al gioco", "Partecipa a un gioco"],
    ["ja", "ゲームに参加", "ゲームに参加"],
    ["tr", "Oyuna katıl", "Oyuna katıl"],
    ["vi", "Tham gia trò chơi", "Tham gia trò chơi"],
  ])(
    "loads the actual bootstrap labels for %s",
    (language, button, heading) => {
      expect(i18n.hasResourceBundle(language, "tadazzSite")).toBe(true)
      const text = i18n.getFixedT(language, "tadazzSite")
      expect(text("Join game", { keySeparator: false })).toBe(button)
      expect(text("Join a game", { keySeparator: false })).toBe(heading)
      expect(i18n.hasResourceBundle(language, "game")).toBe(true)
      expect(i18n.hasResourceBundle(language, "extensions")).toBe(true)
    },
  )

  it("preserves the original upstream French namespaces", () => {
    expect(i18n.getFixedT("fr", "game")("pinLabel")).toBe("Code PIN")
    expect(i18n.getFixedT("fr", "common")("submit")).toBe("Valider")
    expect(i18n.getFixedT("fr", "tadazzSite")("Home")).toBe("Accueil")
  })
})
