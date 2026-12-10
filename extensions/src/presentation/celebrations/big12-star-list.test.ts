import assert from "node:assert/strict"
import { test } from "vitest"
import type { ResolvedShowTheme } from "../../core/show-themes/resolve"
import type { TadazzV4Data } from "../tadazz-v4/types"
import { usesBig12StarListArt } from "./big12-star-list"

const backdrop = {
  id: "gallery-the-big-12-backdrop",
  url: "/tadazz-show/gallery/the-big-12-backdrop.png",
}

function theme(): ResolvedShowTheme {
  // The real default identifiers come from bundled-gallery-themes.ts. This
  // boundary fixture contains no game, account, player name or server state.
  return {
    role: "spectator",
    definition: {
      id: "the-big-12",
      kind: "declarative",
      rendererId: "tadazz-classic-stage",
      assets: [backdrop],
      adapterAssets: { showBackdrop: backdrop.id },
    },
    requested: { overrides: {} },
    scopeOverrides: {},
    slots: {
      leaderboard: {
        backgroundAssetId: backdrop.id,
        inheritance: "inherited",
      },
    },
  } as unknown as ResolvedShowTheme
}

function data(): TadazzV4Data {
  return {
    revealFromRank: 5,
    teams: [{ name: "", score: 0 }],
    backgroundUrl: backdrop.url,
  }
}

test("only the populated native Big12 five-place Star List gets the prop", () => {
  assert.equal(usesBig12StarListArt(theme(), data()), true)
  assert.equal(usesBig12StarListArt(theme(), { ...data(), teams: [] }), false)
  assert.equal(usesBig12StarListArt(theme(), { revealFromRank: 5 }), false)
  assert.equal(
    usesBig12StarListArt(theme(), { ...data(), revealFromRank: 3 }),
    false,
  )
  assert.equal(
    usesBig12StarListArt(theme(), { ...data(), revealFromRank: undefined }),
    false,
  )
  assert.equal(usesBig12StarListArt(null, data()), false)
})

test("other celebration themes keep their existing composition", () => {
  for (const id of [
    "perfect-pair",
    "birthday-spotlight",
    "through-the-years",
  ]) {
    const value = theme()
    value.definition.id = id
    assert.equal(usesBig12StarListArt(value, data()), false)
  }
})

test("authored scene media, fills, treatments and independent inheritance win", () => {
  assert.equal(
    usesBig12StarListArt(theme(), {
      ...data(),
      backgroundUrl: "/media/authored-background.webp",
    }),
    false,
  )
  const authoredBackgrounds: Partial<TadazzV4Data>[] = [
    { backgroundFill: { kind: "solid", color: "#fff5e8" } },
    { backgroundTreatment: { brightness: 0.8 } },
  ]
  for (const override of authoredBackgrounds) {
    assert.equal(
      usesBig12StarListArt(theme(), { ...data(), ...override }),
      false,
    )
  }
  for (const override of [
    { mediaUrl: "/media/authored-background.webp" },
    { fill: { kind: "solid", color: "#fff5e8" } },
    { treatment: { brightness: 0.8 } },
  ]) {
    const value = theme()
    Object.assign(value.slots.leaderboard, override)
    assert.equal(usesBig12StarListArt(value, data()), false)
  }
  const independent = theme()
  independent.slots.leaderboard.inheritance = "independent"
  assert.equal(usesBig12StarListArt(independent, data()), false)
})

test("show, role and card leaderboard selections stay untouched", () => {
  for (const scoped of [false, true]) {
    for (const byRole of [false, true]) {
      const value = theme()
      const selection = { slots: { leaderboard: { variantId: "custom" } } }
      const overrides = byRole ? { roles: { spectator: selection } } : selection
      if (scoped) value.scopeOverrides = overrides
      else value.requested.overrides = overrides
      assert.equal(usesBig12StarListArt(value, data()), false)
    }
  }
})

test("authored title and leaderboard styles retain their existing placement", () => {
  for (const element of ["title", "leaderboard"]) {
    const value = theme()
    value.scopeOverrides = { elements: { [element]: { fontSize: 48 } } }
    assert.equal(usesBig12StarListArt(value, data()), false)
  }
})

test("a different declared backdrop never receives a new trophy over it", () => {
  const value = theme()
  value.slots.leaderboard.backgroundAssetId = "other-background"
  assert.equal(usesBig12StarListArt(value, data()), false)
  assert.equal(
    usesBig12StarListArt(theme(), { ...data(), backgroundUrl: undefined }),
    true,
  )
})
