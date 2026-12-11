import { describe, expect, it } from "vitest"
import { themeAssetUrlSchema } from "../show-themes/selection"
import { showThemeRegistry } from "../show-themes/registry"
import {
  applicationPackagePreviewSchema,
  applicationThemePreviewContextSchema,
  applicationThemeSequenceContextSchema,
  previewRuntimeUrl,
} from "./application-package-preview"
import { normalizeApplicationPreviewDraft } from "./application-preview-input"
import { resolveApplicationPreviewPlan } from "./application-preview-resolve"
import { publishedPackagePreviewFixture } from "./published-package-preview.fixture"

const preferences = {
  role: "spectator",
  locale: "en",
  reducedMotion: false,
}

describe("published package application adapters", () => {
  it.each(["number-quest", "time-travellers"] as const)(
    "keeps the exact %s identity and version on the existing SDK renderer",
    (catalogueId) => {
      const input = publishedPackagePreviewFixture(catalogueId)
      const context = input.packageContext
      const definition = context.definitions[0]
      const draft = normalizeApplicationPreviewDraft(input, preferences)
      const plan = resolveApplicationPreviewPlan(draft)

      expect(applicationThemePreviewContextSchema.parse(context)).toEqual(
        context,
      )
      expect(applicationPackagePreviewSchema.safeParse(context).success).toBe(
        false,
      )
      expect(
        applicationThemeSequenceContextSchema.safeParse(context).success,
      ).toBe(false)
      expect(draft.source).toEqual(input.source)
      expect(draft.show.cards).toEqual(input.show.cards)
      expect(draft.packageContext).toEqual(context)
      expect(plan.resolution).toMatchObject({
        kind: "exact",
        effective: { id: definition.id, version: definition.version },
        pin: {
          renderer: { id: "tadazz-sandbox-stage" },
          rendererBuildSha256: context.publication.buildDigest,
        },
      })
      expect(previewRuntimeUrl(context, definition)).toBe(
        context.runtimeUrls[definition.id],
      )
      expect(
        previewRuntimeUrl(context, { ...definition, version: "9.9.9" }),
      ).toBeUndefined()
      expect(
        showThemeRegistry.get(definition.id, definition.version),
      ).toBeUndefined()
    },
  )

  it("keeps private role and note rejection on the published branch", () => {
    const input = publishedPackagePreviewFixture()

    expect(() =>
      normalizeApplicationPreviewDraft(input, {
        ...preferences,
        role: "manager",
      }),
    ).toThrow("Private fields")
    expect(() =>
      normalizeApplicationPreviewDraft(
        { ...input, show: { ...input.show, note: "private manager note" } },
        preferences,
      ),
    ).toThrow("Private fields")
    expect(() =>
      normalizeApplicationPreviewDraft(
        {
          ...input,
          show: {
            ...input.show,
            cards: input.show.cards.map((card) =>
              card.kind === "quiz"
                ? { ...card, note: "private question note" }
                : card,
            ),
          },
        },
        preferences,
      ),
    ).toThrow("Private fields")
  })

  it("binds the complete show and source to the publication", () => {
    const input = publishedPackagePreviewFixture()
    const variants = [
      {
        ...input,
        source: {
          kind: "account-owned",
          quizId: "owned-game",
          immutableRevision: input.source.immutableRevision,
        },
      },
      {
        ...input,
        source: { ...input.source, catalogueId: "time-travellers" },
      },
      {
        ...input,
        source: { ...input.source, immutableRevision: "f".repeat(64) },
      },
      {
        ...input,
        show: { ...input.show, title: "Changed authored title" },
      },
    ]

    for (const variant of variants) {
      expect(() =>
        normalizeApplicationPreviewDraft(variant, preferences),
      ).toThrow("PUBLIC_PACKAGE_SHOW_PIN")
    }
  })

  it("requires exactly the published asset inventory at the outer boundary", () => {
    const input = publishedPackagePreviewFixture()
    const variants = [
      { ...input, assets: input.assets.slice(1) },
      {
        ...input,
        assets: [
          ...input.assets,
          { url: "/media/private.png", bytes: 64, sha256: "f".repeat(64) },
        ],
      },
      {
        ...input,
        assets: input.assets.map((asset, index) =>
          index === 0 ? { ...asset, sha256: "f".repeat(64) } : asset,
        ),
      },
    ]

    for (const variant of variants) {
      expect(() =>
        normalizeApplicationPreviewDraft(variant, preferences),
      ).toThrow("Package preview media receipt changed")
    }
  })

  it("does not admit publication media as an ordinary account grant", () => {
    const input = publishedPackagePreviewFixture()

    expect(() =>
      normalizeApplicationPreviewDraft(
        {
          source: {
            kind: "account-owned",
            quizId: "owned-game",
            immutableRevision: "f".repeat(64),
          },
          show: input.show,
          assets: input.assets,
        },
        preferences,
      ),
    ).toThrow("Public package assets require a publication")
  })

  it("adds only the exact public media helper path to theme asset selection", () => {
    const url = publishedPackagePreviewFixture().assets[0].url

    expect(themeAssetUrlSchema.safeParse(url).success).toBe(true)
    expect(
      themeAssetUrlSchema.safeParse("/tadazz-show/classic/poster.png").success,
    ).toBe(true)

    for (const invalid of [
      `${url}?download=1`,
      `${url}#fragment`,
      url.replace("/number-quest/", "/other-game/"),
      url.replace("/number-quest/", "/number-quest/../"),
    ]) {
      expect(themeAssetUrlSchema.safeParse(invalid).success).toBe(false)
    }
  })
})
