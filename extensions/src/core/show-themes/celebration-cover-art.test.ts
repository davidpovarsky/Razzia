import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { gamePosterUrlSchema } from "../game-poster"
import { tadaShowV1Schema } from "../show-authoring-schema"
import {
  celebrationGames,
  celebrationShow,
} from "../show-library/celebration-games"
import { getPublicDemo } from "../show-library/public-demo-catalogue"
import { gamePreviewCover } from "../../site/web/marketing/game-preview-covers"
import {
  CELEBRATION_COVER_VERSION,
  celebrationCover,
} from "./celebration-cover-art"
import { showThemeRegistry } from "./registry"
import { PERFECT_PAIR_CHAPTER_VERSION } from "./perfect-pair-chapter-art"

describe("original celebration cover identity", () => {
  it("retains the owner-approved full-resolution Big 12 cover from the current catalogue", () => {
    const artwork = celebrationCover("the-big-12")!
    const original = readFileSync(
      join(
        import.meta.dirname,
        "../../../../packages/web/public/tadazz-show/catalogue-previews/the-big-12.webp",
      ),
    )
    expect(artwork.width).toBe(1600)
    expect(artwork.height).toBe(900)
    expect(artwork.sha256).toBe(
      createHash("sha256").update(original).digest("hex"),
    )
    expect(artwork.bytes).toBe(original.byteLength)
  })

  it.each(celebrationGames)(
    "binds $id to the same original artwork across catalogue and editable selection",
    (game) => {
      const artwork = celebrationCover(game.id)!
      const definition = showThemeRegistry.get(
        game.id,
        CELEBRATION_COVER_VERSION,
      )!
      const legacy = showThemeRegistry.get(game.id, "1.0.0")!
      const cover = definition.assets.find(
        (item) => item.id === definition.posterAssetId,
      )!
      expect(cover.url).toBe(artwork.url)
      expect(legacy.posterAssetId).not.toBe(definition.posterAssetId)
      for (const [slot, spec] of Object.entries(definition.slots)) {
        if (slot !== "opening") {
          expect(spec).toEqual(legacy.slots[slot as keyof typeof legacy.slots])
        }
      }
      for (const variant of definition.slots.opening.variants) {
        expect(variant.openingCover).toEqual(artwork.opening.layout)
        const opening = definition.assets.find(
          (item) => item.id === variant.backgroundAssetId,
        )!
        expect(opening.url).toBe(artwork.opening.url)
        const bytes = readFileSync(
          join(
            import.meta.dirname,
            "../../../../packages/web/public",
            opening.url,
          ),
        )
        expect(bytes.byteLength).toBe(opening.bytes)
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(
          opening.sha256,
        )
      }
      expect(definition.audioEvents).toEqual(legacy.audioEvents)
      expect(getPublicDemo(game.id)?.metadata.coverUrl).toBe(cover.url)
      expect(getPublicDemo(game.id)?.show.posterUrl).toBe(cover.url)
      expect(gamePreviewCover(game.id)).toBe(cover.url)
      const editable = tadaShowV1Schema.parse(
        celebrationShow(game, { editable: true }),
      )
      expect(editable.posterUrl).toBe(cover.url)
      expect(editable.defaults?.showTheme).toMatchObject({
        id: game.id,
        version:
          game.id === "perfect-pair"
            ? PERFECT_PAIR_CHAPTER_VERSION
            : CELEBRATION_COVER_VERSION,
      })
      expect(
        editable.cards.filter(
          (item) => item.kind === "quiz" || item.kind === "survey",
        ),
      ).toHaveLength(20)
      expect(gamePosterUrlSchema.safeParse(cover.url).success).toBe(true)
      expect(
        gamePosterUrlSchema.safeParse(`${cover.url}?bad=true`).success,
      ).toBe(false)
      const bytes = readFileSync(
        join(import.meta.dirname, "../../../../packages/web/public", cover.url),
      )
      expect(bytes.byteLength).toBe(cover.bytes)
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(
        cover.sha256,
      )
    },
  )
})
