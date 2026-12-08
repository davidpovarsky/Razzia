import { describe, expect, it } from "vitest"
import { publicDemoCatalogue } from "../../core/show-library/public-demo-catalogue"
import { gameOccasions } from "../web/marketing/game-occasions"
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
    ])
      expect(published.has(id)).toBe(false)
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
    expect(ordered.slice(0, 6).map((x) => x.id)).toEqual([
      "great-guessoff",
      "perfect-pair",
      "birthday-spotlight",
      "through-the-years",
      "the-big-12",
      "family-mixup",
    ])
    expect(ordered.some((game) => game.id === "staff-party")).toBe(false)

    // Ordering an admitted future template does not publish it in the catalogue.
    const withStaff = [
      ...publicDemoCatalogue.map(({ id }) => ({ id })),
      { id: "staff-party" },
    ]
    const withStaffOrder = prioritiseCatalogue(withStaff, "")
    expect(withStaffOrder.slice(0, 2).map(({ id }) => id)).toEqual([
      "great-guessoff",
      "staff-party",
    ])
    expect(withStaffOrder.filter(({ id }) => id !== "staff-party")).toEqual(
      ordered.map(({ id }) => ({ id })),
    )
    expect(withStaff.at(-1)?.id).toBe("staff-party")
  })
})
