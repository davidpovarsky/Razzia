import { describe, expect, it } from "vitest"
import {
  mediaLibraryMetadataSchema,
  showMediaCatalogItemSchema,
  showThemeRegistry,
  resolveSoundPack,
  BUILT_IN_SOUNDS_LIST,
} from "./index"
import measuredAudio from "./show-themes/original-audio-assets.json" with { type: "json" }
import {
  buildBuiltinMedia,
  filterLibraryItems,
  libraryItemDisabled,
  uploadedLibraryItems,
} from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary/media-library-model"

const theme = showThemeRegistry
  .listLatest()
  .find((value) => value.id === "retro-tv")!
const builtin = () =>
  buildBuiltinMedia({
    theme,
    catalog: [],
    pack: resolveSoundPack(undefined),
    translate: (key) => key,
  })
describe("bounded shared MediaLibrary metadata and taxonomy", () => {
  it("accepts existing catalogue rows without manufacturing metadata", () => {
    const row = showMediaCatalogItemSchema.parse({
      name: "old.wav",
      url: "/media/old.wav",
      type: "audio",
    })
    expect(row.library).toBeUndefined()
    const [item] = uploadedLibraryItems([
      { name: row.name, url: row.url, type: "audio" },
    ])
    expect(item.library).toEqual({})
    expect(item.categories).toEqual(["other"])
  })
  it("bounds metadata and keeps author declarations optional and independent", () => {
    expect(mediaLibraryMetadataSchema.parse({ loop: true })).toEqual({
      loop: true,
    })
    expect(
      mediaLibraryMetadataSchema.parse({
        seamlessLoop: true,
        durationSeconds: 1.125,
        tags: [" calm "],
      }),
    ).toEqual({ seamlessLoop: true, durationSeconds: 1.125, tags: ["calm"] })
    for (const bad of [
      { durationSeconds: 0 },
      { durationSeconds: Infinity },
      { durationSeconds: 86401 },
      { tags: Array.from({ length: 13 }, () => "x") },
      { tags: ["x".repeat(49)] },
      { mood: "x".repeat(49) },
      { category: "invented" },
      { extra: true },
    ]) {
      expect(mediaLibraryMetadataSchema.safeParse(bad).success).toBe(false)
    }
  })
  it("classifies actual built-in roles and deduplicates exact URLs", () => {
    const items = builtin()
    expect(new Set(items.map((item) => item.url)).size).toBe(items.length)
    const music = BUILT_IN_SOUNDS_LIST.find(
      (item) => item.cueId === "answersMusic",
    )!
    expect(items.find((item) => item.url === music.url)?.categories).toContain(
      "music",
    )
    const effect = BUILT_IN_SOUNDS_LIST.find(
      (item) => item.cueId === "answerPressed",
    )!
    expect(items.find((item) => item.url === effect.url)?.categories).toContain(
      "sfx",
    )
    expect(
      items.some(
        (item) =>
          item.categories.includes("background") && item.type === "image",
      ),
    ).toBe(true)
    expect(
      items.every(
        (item) =>
          item.library.mood === undefined &&
          item.library.seamlessLoop === undefined,
      ),
    ).toBe(true)
  })
  it("keeps declared Classic effects while excluding uploaded pack URLs from built-ins", () => {
    const pack = resolveSoundPack(undefined)
    const original = buildBuiltinMedia({
      theme,
      pack,
      catalog: [],
      translate: (key) => key,
    })
    expect(
      original.some(
        (item) =>
          item.url === "/sounds/tadazz-timer-tick-20261108.mp3" &&
          item.categories.includes("sfx"),
      ),
    ).toBe(true)
    pack.effects["timer-tick"].url = "/media/customer-tick.wav"
    const customized = buildBuiltinMedia({
      theme,
      catalog: [],
      pack,
      translate: (key) => key,
    })
    expect(
      customized.some((item) => item.url === "/media/customer-tick.wav"),
    ).toBe(false)
  })
  it("uses hash-bound measured duration and only declared backgrounds", () => {
    const items = builtin()
    const measured = items.filter(
      (item) => item.library.durationSeconds !== undefined,
    )
    expect(measured.length).toBeGreaterThan(0)
    for (const item of measured) {
      const asset = theme.assets.find(
        (candidate) => candidate.url === item.url,
      )!
      const original = measuredAudio.find(
        (entry) => entry.url === item.url && entry.sha256 === asset.sha256,
      )!
      expect(item.library.durationSeconds).toBe(original.durationSeconds)
    }
    const backgroundIds = new Set(
      Object.values(theme.slots).flatMap((slot) =>
        slot.variants.map((value) => value.backgroundAssetId),
      ),
    )
    for (const item of items.filter((candidate) =>
      candidate.categories.includes("background"),
    )) {
      expect(backgroundIds.has(item.name)).toBe(true)
    }
    const altered = structuredClone(theme)
    for (const asset of altered.assets) {
      if (asset.kind === "audio") {
        asset.sha256 = "0".repeat(64)
      }
    }
    const unverified = buildBuiltinMedia({
      theme: altered,
      catalog: [],
      pack: resolveSoundPack(undefined),
      translate: (key) => key,
    })
    expect(
      unverified.every((item) => item.library.durationSeconds === undefined),
    ).toBe(true)
  })
  it("searches authored tags/mood and combines category, type and exact facets", () => {
    const uploads = [
      { name: "custom.wav", url: "/media/custom.wav", type: "audio" as const },
      { name: "other.wav", url: "/media/other.wav", type: "audio" as const },
    ]
    const items = uploadedLibraryItems(uploads, [
      {
        ...uploads[0],
        library: {
          category: "music",
          tags: ["Finale", "Gentle"],
          mood: "Calm",
          loop: true,
        },
      },
    ])
    const filters = {
      query: "genTLe",
      type: "audio" as const,
      category: "music" as const,
      mood: "Calm",
      tag: "Finale",
    }
    expect(filterLibraryItems(items, filters).map((item) => item.url)).toEqual([
      "/media/custom.wav",
    ])
    expect(filterLibraryItems(items, { ...filters, mood: "Urgent" })).toEqual(
      [],
    )
    expect(filterLibraryItems(items, { ...filters, category: "sfx" })).toEqual(
      [],
    )
    expect(items[0].library.seamlessLoop).toBeUndefined()
  })
  it("retains field type constraints and builtin URL permissions without banning uploads", () => {
    const item = builtin().find((candidate) => candidate.type === "audio")!
    expect(libraryItemDisabled(item, "audio", [])).toBe(true)
    expect(libraryItemDisabled(item, "audio", [item.url])).toBe(false)
    expect(libraryItemDisabled(item, "image", [item.url])).toBe(true)
    expect(libraryItemDisabled({ ...item, builtIn: false }, "audio", [])).toBe(
      false,
    )
  })
})
