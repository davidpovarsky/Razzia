import { describe, expect, it } from "vitest"
import { publicDemoCatalogue } from "../../core/show-library/public-demo-catalogue"
import { gameOccasions } from "../web/marketing/game-occasions"
import { gamePreviewCover } from "../web/marketing/game-preview-covers"
import {
  featuredOccasions,
  occasionCoverGame,
  prioritiseCatalogue,
} from "../web/marketing/occasion-cover"

describe("occasion-first website", () => {
  it("keeps exactly three distinct homepage choices", () => {
    expect(featuredOccasions.map((x) => x.id)).toEqual([
      "family",
      "staff",
      "school",
    ])
    const images = featuredOccasions.map(
      (x) => occasionCoverGame(x, publicDemoCatalogue)?.id,
    )
    expect(images).toEqual(["family-mixup", "great-guessoff", "classroom"])
    expect(new Set(images).size).toBe(3)
  })
  it("uses the approved Family opening artwork on shared catalogue surfaces", () => {
    const family = featuredOccasions.find(
      (occasion) => occasion.id === "family",
    )!
    const game = occasionCoverGame(family, publicDemoCatalogue)!

    expect(gamePreviewCover(game.id)).toBe(game.coverUrl)
    expect(game.coverUrl).toBe(
      "/tadazz-show/family-mixup/poster-jewish-20261203.webp",
    )
    expect(gamePreviewCover(game.id)).not.toContain("/catalogue-previews/")
  })
  it("exposes no retired games or empty occasion categories", () => {
    const published = new Set(publicDemoCatalogue.map((game) => game.id))
    for (const occasion of gameOccasions) {
      expect(occasion.games.length).toBeGreaterThan(0)
      expect(occasion.games.every((id) => published.has(id))).toBe(true)
    }
    for (const id of [
      "family-files",
      "family-generations",
      "couple-quiz",
      "birthday-quiz",
      "work-quiz",
      "team-challenge",
      "torah-quiz",
      "retro-tv",
    ]) {
      expect(published.has(id)).toBe(false)
    }
  })
  it("keeps approved celebration titles and prioritises their actual templates", () => {
    const expected = [
      ["sheva-brachos", "perfect-pair", "The Perfect Pair"],
      ["birthday", "birthday-spotlight", "Birthday Spotlight"],
      ["anniversary", "through-the-years", "Through the Years"],
      ["bas-mitzvah", "the-big-12", "The Big 12!"],
    ]
    for (const [occasion, id, title] of expected) {
      const entry = gameOccasions.find((x) => x.id === occasion)!
      const game = occasionCoverGame(entry, publicDemoCatalogue)
      expect(game?.id).toBe(id)
      expect(game?.title).toBe(title)
      expect(prioritiseCatalogue(publicDemoCatalogue, occasion)[0].id).toBe(id)
    }
  })
  it("does not remove or mutate any existing game when ordering the catalogue", () => {
    const ordered = prioritiseCatalogue(publicDemoCatalogue, "")
    expect(ordered.length).toBe(publicDemoCatalogue.length)
    expect(new Set(ordered.map((x) => x.id))).toEqual(
      new Set(publicDemoCatalogue.map((x) => x.id)),
    )
    expect(ordered.slice(0, 5).map((x) => x.id)).toEqual([
      "great-guessoff",
      "perfect-pair",
      "birthday-spotlight",
      "through-the-years",
      "the-big-12",
    ])
  })
})
