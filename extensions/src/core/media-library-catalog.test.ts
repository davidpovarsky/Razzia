import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  BUILT_IN_MEDIA_CATALOG,
  builtinMediaCatalogSchema,
  resolveSoundPack,
  showThemeRegistry,
  collectQuizMediaReferences,
} from "./index"
import { buildBuiltinMedia } from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary/media-library-model"

const publicRoot = new URL("../../../packages/web/public/", import.meta.url)
const catalog = BUILT_IN_MEDIA_CATALOG
const theme = showThemeRegistry
  .listLatest()
  .find((item) => item.id === "retro-tv")!

describe("optional source-qualified library catalogue", () => {
  it("contains the exact licensed music/SFX/background selection without implying listening or seamless loops", () => {
    expect(
      catalog.items.filter((item) => item.category === "music"),
    ).toHaveLength(15)
    expect(
      catalog.items.filter((item) => item.category === "sfx"),
    ).toHaveLength(36)
    expect(
      catalog.items.filter((item) => item.category === "background"),
    ).toHaveLength(11)
    expect(
      catalog.items
        .filter((item) => item.type === "audio")
        .every((item) => item.license === "CC0-1.0"),
    ).toBe(true)
    expect(catalog.items.every((item) => item.seamlessLoop === undefined)).toBe(
      true,
    )
    expect(
      catalog.items
        .filter((item) => item.category === "music")
        .every((item) => item.moodIds.length === 0),
    ).toBe(true)
    expect(
      catalog.items
        .filter((item) => item.category === "background")
        .every((item) => item.moodIds.length > 0),
    ).toBe(true)
  })

  it("binds every served asset to its actual bytes, SHA256 and declared container", () => {
    for (const item of catalog.items) {
      const bytes = readFileSync(
        fileURLToPath(new URL(item.url.slice(1), publicRoot)),
      )
      expect(bytes.length, item.id).toBe(item.bytes)
      expect(createHash("sha256").update(bytes).digest("hex"), item.id).toBe(
        item.sha256,
      )

      if (item.format === "image/webp") {
        expect(bytes.subarray(0, 4).toString()).toBe("RIFF")
        expect(bytes.subarray(8, 12).toString()).toBe("WEBP")
      } else if (item.format === "audio/wav") {
        expect(bytes.subarray(0, 4).toString()).toBe("RIFF")
        expect(bytes.subarray(8, 12).toString()).toBe("WAVE")
      } else {
        expect(
          bytes.subarray(0, 3).toString() === "ID3" ||
            (bytes[0] === 255 && (bytes[1] & 224) === 224),
        ).toBe(true)
      }
    }
    const served: unknown = JSON.parse(
      readFileSync(
        new URL("tadazz-show/library/20261204/catalog.json", publicRoot),
        "utf8",
      ),
    )
    expect(served).toEqual(catalog)
  })

  it("rejects duplicate IDs/URLs, external playback references and format/role mismatches", () => {
    const original = structuredClone(catalog)
    original.items.push(original.items[0])
    expect(builtinMediaCatalogSchema.safeParse(original).success).toBe(false)
    for (const changes of [
      { url: "https://example.test/music.mp3" },
      { url: "/tadazz-show/../private/file.wav" },
      { category: "background" },
      { durationSeconds: Infinity },
      { license: "unspecified" },
    ]) {
      const altered = structuredClone(catalog)
      Object.assign(altered.items[0], changes)
      expect(builtinMediaCatalogSchema.safeParse(altered).success).toBe(false)
    }
  })

  it("enriches current role labels with measurements while retaining existing defaults and loop policy", () => {
    const pack = resolveSoundPack(undefined)
    const before = structuredClone(pack)
    const base = buildBuiltinMedia({
      theme,
      pack,
      catalog: [],
      translate: (key) => key,
    })
    const result = buildBuiltinMedia({ theme, pack, translate: (key) => key })
    expect(pack).toEqual(before)
    expect(new Set(result.map((item) => item.url)).size).toBe(result.length)
    for (const original of base) {
      const item = result.find((value) => value.url === original.url)!
      expect(item.categories).toEqual(original.categories)
      expect(item.library.loop).toBe(original.library.loop)
    }
    for (const original of catalog.items) {
      const item = result.find((value) => value.url === original.url)!
      expect(item).toBeDefined()
      expect(item.library.durationSeconds).toBe(original.durationSeconds)
      expect(item.library.seamlessLoop).toBeUndefined()
    }
  })

  it("uses translated authored visual moods and retains catalogue URLs in the existing reference collector", () => {
    const result = buildBuiltinMedia({
      theme,
      pack: resolveSoundPack(undefined),
      translate: (key) => `localized:${key}`,
    })
    const backgrounds = result.filter((item) =>
      item.url.includes("/library/20261204/backgrounds/"),
    )
    expect(
      backgrounds.every((item) =>
        item.library.mood?.startsWith(
          "localized:extensions:mediaLibrary.moodNames.",
        ),
      ),
    ).toBe(true)
    const refs = collectQuizMediaReferences({
      id: "catalogue-fixture",
      quizz: { subject: "Catalogue fixture", questions: [] },
      extras: {
        mediaCatalog: catalog.items.map((item) => ({
          name: item.id,
          url: item.url,
          type: item.type,
        })),
      },
    })
    expect(
      new Set(
        refs
          .filter((ref) => ref.field === "show.mediaCatalog")
          .map((ref) => ref.url),
      ),
    ).toEqual(new Set(catalog.items.map((item) => item.url)))
  })
})
