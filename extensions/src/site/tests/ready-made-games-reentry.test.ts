import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { galleryCatalogue } from "../web/marketing/Catalogue"
import { ReadyMadeGames } from "../web/marketing/ReadyMadeGames"
import { matchesOccasion } from "../web/marketing/game-occasions"

const testLocale = vi.hoisted(() => ({ language: "en" as "en" | "he" }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: {
      language: testLocale.language,
      dir: () => (testLocale.language === "he" ? "rtl" : "ltr"),
    },
  }),
}))
vi.mock("../locales", async () => {
  const { getSiteResources } = await import("../../locales/site-resources")
  const resources = getSiteResources()
  const translate = (
    key: string,
    values: Record<string, string | number> = {},
  ) =>
    Object.entries(values).reduce(
      (text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)),
      resources[testLocale.language].tadazzSite[key] ?? key,
    )

  return {
    siteLanguages: ["en", "he"],
    siteText: translate,
    useSiteText: () => translate,
  }
})
vi.mock("../components/HoverDevTiltCard", () => ({
  HoverDevTiltCard: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("../components/game-preview/game-preview-surface", () => ({
  GamePreviewSurface: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("../web/shared/SiteButton", () => ({
  SiteButton: (props: Record<string, unknown>) =>
    createElement("button", props),
}))

const filterKey = "tadazz-gallery-filters-v1"
const storage = new Map<string, string>()

function enterGallery(occasion?: string | null, search = "") {
  // MarketingSite unmounts the gallery outside view=store and supplies null
  // for a normal entry. Studio mounts the same component without occasion.
  return renderToStaticMarkup(
    createElement(ReadyMadeGames, {
      occasion,
      search,
      open: vi.fn(),
      preview: vi.fn(),
      useGame: vi.fn(),
    }),
  )
}

const visibleIds = (html: string) =>
  [...html.matchAll(/data-catalogue-card="([^"]+)"/gu)]
    .map((match) => match[1])
    .sort()
const fullCatalogueIds = [
  ...galleryCatalogue.map((game) => game.id),
  "staff-party",
].sort()
const searchValue = (html: string) =>
  /<input\b[^>]*type="search"[^>]*value="([^"]*)"/u.exec(html)?.[1]

beforeEach(() => {
  testLocale.language = "en"
  storage.clear()
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe("ready-made gallery re-entry", () => {
  it("shows the full catalogue after a previous visit searched for School", () => {
    storage.set(
      filterKey,
      JSON.stringify({ query: "School", occasion: "school" }),
    )

    const html = enterGallery(null)

    expect(visibleIds(html)).toEqual(fullCatalogueIds)
    expect(searchValue(html)).toBe("")
    expect(html).toContain('<option value="" selected="">All games</option>')
  })

  it.each([{ duration: "long" }, { audience: "Schools" }, { format: "Story" }])(
    "does not restore an extra filter from a previous visit: %j",
    (saved) => {
      storage.set(filterKey, JSON.stringify(saved))

      const html = enterGallery(null)

      expect(visibleIds(html)).toEqual(fullCatalogueIds)
      expect(html).not.toContain('class="filter-count"')
    },
  )

  it("starts a new Studio gallery visit with the full catalogue", () => {
    storage.set(
      filterKey,
      JSON.stringify({ occasion: "school", query: "School" }),
    )

    expect(visibleIds(enterGallery())).toEqual(fullCatalogueIds)
  })

  it("honours an explicit occasion link without restoring another visit's search", () => {
    storage.set(
      filterKey,
      JSON.stringify({
        occasion: "birthday",
        query: "birthday",
        format: "Story",
      }),
    )

    const html = enterGallery("school")

    expect(visibleIds(html)).toEqual(
      galleryCatalogue
        .filter((game) => matchesOccasion(game.id, "school"))
        .map((game) => game.id)
        .sort(),
    )
    expect(searchValue(html)).toBe("")
    expect(html).toContain('<option value="school" selected="">')
  })

  it("falls back to all games for an unknown occasion link", () => {
    storage.set(filterKey, JSON.stringify({ query: "School" }))

    expect(visibleIds(enterGallery("not-an-occasion"))).toEqual(
      fullCatalogueIds,
    )
  })

  it("still applies the current search supplied by the Studio parent", () => {
    const html = enterGallery(undefined, "School")

    expect(visibleIds(html)).toEqual([
      "around-the-world",
      "classroom",
      "number-quest",
      "staff-party",
      "story",
      "time-travellers",
    ])
    expect(searchValue(html)).toBe("")
  })
})

// The catalogue name is School Files; Class Files is the approved cover/opening
// brand for the same classroom game (owner directive Asana 1221245192670259).
describe("ready-made gallery branded search", () => {
  it.each([
    "Class Files",
    "School Files",
    "cLaSs FiLeS",
    "  CLASS\t\nFILES  ",
    " SCHOOL  FILES ",
  ])("finds one canonical game and Preview target for %j", (query) => {
    const html = enterGallery(null, query)

    expect(visibleIds(html)).toEqual(["classroom"])
    expect(html).toContain(">School Files</button>")
    expect(html).toContain('data-catalogue-cover="classroom"')
    expect(html.match(/data-catalogue-preview="classroom"/gu)).toHaveLength(1)
  })

  it.each(["Class Files", "  cLaSs\tFILES ", "תיקי בית הספר"])(
    "finds the same game in the Hebrew catalogue for %j",
    (query) => {
      testLocale.language = "he"
      const html = enterGallery(null, query)

      expect(visibleIds(html)).toEqual(["classroom"])
      expect(html).toContain('dir="rtl"')
      expect(html).toContain(">תיקי בית הספר</button>")
      expect(html.match(/data-catalogue-preview="classroom"/gu)).toHaveLength(1)
    },
  )

  it.each(["en", "he"] as const)(
    "%s keeps the brand alias inside the selected occasion",
    (language) => {
      testLocale.language = language

      expect(visibleIds(enterGallery("school", "Class Files"))).toEqual([
        "classroom",
      ])
      expect(visibleIds(enterGallery("birthday", "Class Files"))).toEqual([])
    },
  )
})
