import { describe, expect, it } from "vitest"
import {
  authoredPerfectPairRound,
  isPerfectPairSceneEnabled,
  perfectPairClip,
  perfectPairTributeTitle,
} from "./perfect-pair-scene"
import {
  celebrationGame,
  celebrationShow,
} from "./show-library/celebration-games"
import { compileFullShowPreviewTimeline } from "./show-library/full-show-preview-timeline"
import { showThemeRegistry } from "./show-themes/registry"

const modern = { id: "perfect-pair", version: "1.2.0" }
const old = { ...modern, version: "1.1.0" }

describe("Perfect Pair native scenes", () => {
  it("preserves the existing cover and original saved pin", () => {
    const current = showThemeRegistry.get(modern.id, modern.version)!
    const prior = showThemeRegistry.get(old.id, old.version)!
    expect(current.posterAssetId).toBe(prior.posterAssetId)
    expect(current.slots.opening).toEqual(prior.slots.opening)
    expect(current.slots.lobby).not.toEqual(prior.slots.lobby)
    expect(perfectPairClip(old, { kind: "opening" })).toBeUndefined()
    expect(perfectPairClip(modern, { kind: "opening" })).toBe("opening")
  })

  it("keeps round numbers from authored sections across question and poll phases", () => {
    const show = celebrationShow(celebrationGame("perfect-pair")!)
    expect(show.defaults.showTheme).toMatchObject(modern)
    for (const [question, round] of [
      [1, 1],
      [7, 2],
      [11, 3],
      [20, 4],
    ]) {
      const index = show.cards.findIndex(
        (item) => item.key === `question-${question}`,
      )
      expect(authoredPerfectPairRound(show.cards.slice(0, index))).toBe(round)
    }
  })

  it("restores saved default round IDs while honoring hidden round motion", () => {
    const scene = { kind: "transition", key: "round-2", title: "An authored round" }
    expect(authoredPerfectPairRound([scene])).toBe(2)
    expect(perfectPairClip(modern, scene)).toBe("round")
    expect(perfectPairClip(modern, { ...scene, perfectPair: { kind: "round", motion: "none" } })).toBeUndefined()
  })

  it("replaces only the stock unused names and keeps edited tribute text", () => {
    expect(perfectPairTributeTitle("Mazel Tov, [Chosson] & [Kallah]!")).toBe("Mazal Tov!")
    expect(perfectPairTributeTitle("Mazal Tov, Sara and Yosef!")).toBe("Mazal Tov, Sara and Yosef!")
    expect(perfectPairTributeTitle(undefined)).toBeUndefined()
  })

  it("omits disabled album intros and empty tributes from preview", () => {
    const show = celebrationShow(celebrationGame("perfect-pair")!)
    show.cards = show.cards.map((card) => {
      if (card.kind !== "transition") {
        return card
      }
      if (card.key === "round-2") {
        return { ...card, perfectPair: { kind: "round", motion: "none" } }
      }
      if (card.key === "tribute") {
        return { ...card, title: "", description: "" }
      }
      return card
    })
    const chapters = compileFullShowPreviewTimeline(show)
    expect(chapters.some((chapter) => chapter.authoredKey === "round-2")).toBe(
      false,
    )
    expect(chapters.some((chapter) => chapter.authoredKey === "tribute")).toBe(
      false,
    )
    expect(chapters.at(-1)?.authoredKey).toBe("celebration-finale")
    expect(
      isPerfectPairSceneEnabled({
        kind: "transition",
        perfectPair: { kind: "tribute", enabled: false },
        title: "Mazal Tov!",
      }),
    ).toBe(false)
  })
})
