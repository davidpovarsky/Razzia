import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { gamePosterUrlSchema } from "../game-poster"
import { tadaShowV1Schema } from "../show-authoring-schema"
import { getPublicDemo } from "../show-library/public-demo-catalogue"
import { gamePreviewCover } from "../../site/web/marketing/game-preview-covers"
import { numberQuestCoverArt as artwork } from "./number-quest-cover-art"
import { showThemeRegistry } from "./registry"

describe("original Number Quest cover identity", () => {
  it("uses the same real artwork in native catalogue, saved-game data and theme selection", () => {
    const demo = getPublicDemo("number-quest")!
    const show = tadaShowV1Schema.parse(demo.show)
    const theme = showThemeRegistry.get(artwork.id, artwork.version)!
    const poster = theme.assets.find(
      (asset) => asset.id === theme.posterAssetId,
    )!
    expect(gamePreviewCover(artwork.id)).toBe(artwork.url)
    expect(demo.metadata.coverUrl).toBe(artwork.url)
    expect(show.posterUrl).toBe(artwork.url)
    expect(show.defaults?.showTheme).toMatchObject({
      id: artwork.id,
      version: artwork.version,
    })
    expect(poster.url).toBe(artwork.url)
    expect(poster.sha256).toBe(artwork.sha256)
    expect(gamePosterUrlSchema.safeParse(artwork.url).success).toBe(true)
    expect(
      gamePosterUrlSchema.safeParse(artwork.url + "?bad=true").success,
    ).toBe(false)
    const png = readFileSync(
      join(import.meta.dirname, "../../../../packages/web/public", artwork.url),
    )
    expect(png.byteLength).toBe(artwork.bytes)
    expect(createHash("sha256").update(png).digest("hex")).toBe(artwork.sha256)
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 720])
    const questions = show.cards.filter((card) => card.kind === "quiz")
    expect(questions).toHaveLength(8)
    expect(JSON.stringify(questions)).toContain("What is 7 × 8?")
    expect(JSON.stringify(questions)).not.toContain("What is 15 × 4?")
  })

  it("retains the entire historical theme and gameplay behavior behind existing version pins", () => {
    const previous = showThemeRegistry.get(artwork.id, "1.0.0")!
    const current = showThemeRegistry.get(artwork.id, artwork.version)!
    expect(previous.posterAssetId).not.toBe(current.posterAssetId)
    expect(current.slots).toEqual(previous.slots)
    expect(current.tokens).toEqual(previous.tokens)
    expect(current.capabilities).toEqual(previous.capabilities)
    expect(current.adapterAssets).toEqual(previous.adapterAssets)
    expect(current.audioEvents).toEqual(previous.audioEvents)
    expect(current.choreographyCues).toEqual(previous.choreographyCues)
    expect(current.localizations).toEqual(previous.localizations)
    expect(current.assets.slice(0, previous.assets.length)).toEqual(
      previous.assets,
    )
    expect(
      showThemeRegistry.listLatest().find((theme) => theme.id === artwork.id)
        ?.version,
    ).toBe(artwork.version)
  })
})
