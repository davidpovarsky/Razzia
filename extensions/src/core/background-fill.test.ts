import { describe, expect, it } from "vitest"
import {
  backgroundFillImage,
  backgroundFillSamples,
  backgroundFillSchema,
  type BackgroundFill,
} from "./background-fill"
import {
  cardBackgroundOverrideSchema,
  resolveEffectiveCardBackground,
} from "./card-appearance"
import { interludeSchema } from "./media"
import { resolveTadazzStageBackground } from "./tadazz-appearance"
import {
  createDefaultShowTheme,
  resetThemeSection,
  SHOW_THEME_ROLES,
  SHOW_THEME_SLOTS,
  showThemeSelectionSchema,
  updateScopedTheme,
} from "./show-themes/selection"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
  themeSlotAsset,
} from "./show-themes/resolve"
import { showThemeRegistry } from "./show-themes/registry"
import {
  createDefaultQuizExtrasV2,
  quizExtrasV2Schema,
} from "./studio-timeline-schema"
import { computeCanonicalBaseDigest } from "./digest"
import { createEnhancedBundle, enhancedBundleSchema } from "./bundle"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "./show-authoring-convert"
import { exportTadaShowWorkbook, parseTadaShowWorkbook } from "./show-workbook"
import {
  collectQuizMediaReferences,
  detachMediaFromShowData,
} from "./card-media-references"

const solid: BackgroundFill = { kind: "solid", color: "#16335a" }
const gradient: BackgroundFill = {
  kind: "linear-gradient",
  from: "#16234c",
  to: "#713c8f",
  angle: 135,
}

describe("typed background colors and gradients", () => {
  it("accepts bounded hex colors and angles without accepting CSS or remote resources", () => {
    for (const fill of [
      solid,
      gradient,
      { ...gradient, angle: 0 },
      { ...gradient, angle: 360 },
    ]) {
      expect(backgroundFillSchema.safeParse(fill).success).toBe(true)
      expect(backgroundFillImage(fill)).toMatch(/^linear-gradient\(/u)
    }
    for (const fill of [
      { kind: "solid", color: "red" },
      { kind: "solid", color: "#fff" },
      { kind: "solid", color: "#ffffff; background:url(https://example.com)" },
      { ...solid, url: "https://example.com/image" },
      { ...gradient, angle: -1 },
      { ...gradient, angle: 361 },
      { ...gradient, angle: Number.NaN },
      { ...gradient, angle: 90.5 },
      { ...gradient, to: "url(javascript:alert(1))" },
      { kind: "radial-gradient", color: "#ffffff" },
    ]) {
      expect(backgroundFillSchema.safeParse(fill).success).toBe(false)
      expect(backgroundFillImage(fill)).toBeUndefined()
    }
  })

  it("samples solids exactly and keeps gradients on the conservative contrast path", () => {
    expect(backgroundFillSamples(solid)).toEqual([[22, 51, 90]])
    expect(backgroundFillSamples(gradient)).toBeUndefined()
  })

  it("requires exactly one authored image or fill, preserving old image defaults", () => {
    expect(
      cardBackgroundOverrideSchema.parse({ url: "/media/photo.png" }),
    ).toEqual({
      url: "/media/photo.png",
      fit: "cover",
      position: "center",
      overlayOpacity: 0.35,
    })
    expect(cardBackgroundOverrideSchema.parse({ fill: solid }).fill).toEqual(
      solid,
    )
    expect(cardBackgroundOverrideSchema.safeParse({}).success).toBe(false)
    expect(
      cardBackgroundOverrideSchema.safeParse({
        url: "/media/photo.png",
        fill: solid,
      }).success,
    ).toBe(false)
    expect(
      showThemeSelectionSchema.safeParse({
        ...createDefaultShowTheme(),
        overrides: {
          slots: { question: { mediaUrl: "/media/photo.png", fill: solid } },
        },
      }).success,
    ).toBe(false)
  })

  it("leaves every existing theme, role and slot unchanged when no fill is authored", () => {
    for (const definition of showThemeRegistry.list()) {
      for (const role of SHOW_THEME_ROLES) {
        const theme = resolveShowTheme({
          role,
          selection: {
            id: definition.id,
            version: definition.version,
            overrides: {},
          },
        })
        for (const slot of SHOW_THEME_SLOTS) {
          expect(resolveThemeBackdrop(theme, slot)).not.toHaveProperty("fill")
        }
      }
    }
  })

  it("uses a card fill without a media URL and preserves full-screen video precedence", () => {
    const background = cardBackgroundOverrideSchema.parse({
      fill: gradient,
      treatment: { brightness: 0.7 },
    })
    expect(
      resolveEffectiveCardBackground(background, "/media/show.png"),
    ).toMatchObject({
      mode: "card",
      fill: gradient,
      treatment: { brightness: 0.7 },
    })
    expect(resolveEffectiveCardBackground(background)).not.toHaveProperty("url")
    expect(
      resolveTadazzStageBackground({ cardBackground: background }),
    ).toMatchObject({ source: "card", fill: gradient })
    expect(
      resolveTadazzStageBackground({
        cardBackground: background,
        fullScreenVideo: true,
      }),
    ).toMatchObject({ source: "cinema", url: undefined })
    expect(
      resolveTadazzStageBackground({
        cardBackground: background,
        fullScreenVideo: true,
      }),
    ).not.toHaveProperty("fill")
  })

  it("resolves global, question and role sources and gives explicit inherited mode control", () => {
    const selection = {
      ...createDefaultShowTheme(),
      overrides: {
        slots: { question: { fill: solid, inheritance: "extended" as const } },
      },
    }
    const scope = updateScopedTheme(undefined, selection, {
      slots: { question: { fill: gradient } },
      roles: { player: { slots: { question: { inheritance: "inherited" } } } },
    })
    const manager = resolveShowTheme({ selection, scope, role: "manager" })
    expect(resolveThemeBackdrop(manager, "question").fill).toEqual(gradient)
    expect(
      themeSlotAsset(manager, "question", "backgroundAssetId"),
    ).toBeUndefined()
    expect(
      resolveThemeBackdrop(
        resolveShowTheme({ selection, scope, role: "player" }),
        "question",
      ),
    ).not.toHaveProperty("fill")
    expect(
      resolveThemeBackdrop(
        resolveShowTheme({ selection, role: "manager" }),
        "question",
      ).fill,
    ).toEqual(solid)
    expect(resolveThemeBackdrop(manager, "closing")).not.toHaveProperty("fill")
  })

  it("replaces earlier fill with an explicit image and earlier image with a fill", () => {
    const base = createDefaultShowTheme()
    const selection = {
      ...base,
      overrides: {
        slots: { question: { fill: solid, inheritance: "extended" as const } },
      },
    }
    const scope = updateScopedTheme(undefined, selection, {
      slots: { question: { mediaUrl: "/media/local.png" } },
    })
    const replaced = resolveThemeBackdrop(
      resolveShowTheme({ selection, scope, role: "manager" }),
      "question",
    )
    expect(replaced.url).toBe("/media/local.png")
    expect(replaced).not.toHaveProperty("fill")
    const photo = {
      ...base,
      overrides: {
        slots: {
          question: {
            mediaUrl: "/media/show.png",
            inheritance: "extended" as const,
          },
        },
      },
    }
    const color = updateScopedTheme(undefined, photo, {
      slots: { question: { fill: gradient } },
    })
    const result = resolveThemeBackdrop(
      resolveShowTheme({ selection: photo, scope: color, role: "manager" }),
      "question",
    )
    expect(result.fill).toEqual(gradient)
    expect(result.url).toBeUndefined()
  })

  it("keeps authored card precedence over show fill, and local scoped fill over legacy card media", () => {
    const selection = {
      ...createDefaultShowTheme(),
      overrides: { slots: { question: { fill: solid } } },
    }
    const card = cardBackgroundOverrideSchema.parse({ url: "/media/card.png" })
    const show = resolveShowTheme({ selection, role: "manager" })
    expect(resolveThemeBackdrop(show, "question", card).url).toBe(card.url)
    const scope = updateScopedTheme(undefined, selection, {
      slots: { question: { fill: gradient } },
    })
    const local = resolveShowTheme({ selection, scope, role: "manager" })
    expect(resolveThemeBackdrop(local, "question", card).fill).toEqual(gradient)
    expect(resolveThemeBackdrop(local, "question", card).url).toBeUndefined()
  })

  it("resets only background choices across roles while retaining audio and motion", () => {
    const overrides = {
      slots: {
        question: {
          fill: gradient,
          variantId: "still",
          treatment: { blurPx: 2 },
        },
      },
      audio: { answersMusic: { muted: true } },
      roles: { player: { slots: { question: { fill: solid } } } },
    }
    const reset = resetThemeSection(overrides, {
      section: "background",
      slots: ["question"],
      events: [],
    })
    expect(reset.slots?.question?.fill).toBeUndefined()
    expect(reset.roles?.player?.slots?.question?.fill).toBeUndefined()
    expect(reset.slots?.question?.variantId).toBe("still")
    expect(reset.audio).toEqual(overrides.audio)
    expect(overrides.slots.question.fill).toEqual(gradient)
  })

  it("keeps interlude song and timing alongside a fill", () => {
    const interlude = interludeSchema.parse({
      kind: "title",
      durationMs: 2000,
      advance: "manual",
      background: { fill: gradient },
      song: { url: "/media/song.mp3", volume: 0.5, loop: false },
      mediaEndFallbackMs: 12000,
    })
    expect(interlude.background?.fill).toEqual(gradient)
    expect(interlude.song?.url).toBe("/media/song.mp3")
    expect(interlude.durationMs).toBe(2000)
    expect(interlude.mediaEndFallbackMs).toBe(12000)
  })

  it.each(["json", "xlsx"] as const)(
    "preserves fills through real %s export/import without inventing media references",
    (format) => {
      const quizz = {
        gameMode: "quiz" as const,
        subject: "Color continuity",
        questions: [
          {
            type: "single" as const,
            question: "Which one?",
            answers: ["First", "Second"],
            solutions: [0],
            time: 20,
            cooldown: 3,
            media: undefined,
          },
        ],
      }
      const id = crypto.randomUUID(),
        sceneId = crypto.randomUUID()
      const extras = createDefaultQuizExtrasV2(
        "fill-fixture",
        [id],
        computeCanonicalBaseDigest(quizz),
      )
      const background = cardBackgroundOverrideSchema.parse({
        fill: gradient,
        treatment: { autoContrast: true },
      })
      extras.defaults.showTheme = {
        ...createDefaultShowTheme(),
        overrides: { slots: { question: { fill: solid } } },
      }
      extras.perQuestion[id] = { background }
      extras.scenes[sceneId] = {
        id: sceneId,
        kind: "transition",
        title: "Break",
        durationMs: 2000,
        advance: "manual",
        background,
      }
      extras.timeline.unshift({
        id: crypto.randomUUID(),
        kind: "transition",
        sceneId,
      })
      const bundle = enhancedBundleSchema.parse(
        JSON.parse(
          JSON.stringify(
            createEnhancedBundle(quizz, quizExtrasV2Schema.parse(extras)),
          ),
        ),
      )
      const authored: unknown =
        format === "json"
          ? JSON.parse(JSON.stringify(nativeBundleToAuthoredShow(bundle)))
          : parseTadaShowWorkbook(exportTadaShowWorkbook(bundle))
      const restored = authoredShowToNativeBundleDraft(authored)
      expect(restored.ok, JSON.stringify(restored.diagnostics)).toBe(true)
      const next = restored.bundleDraft!.extras
      expect(next.defaults.showTheme).toEqual(extras.defaults.showTheme)
      expect(Object.values(next.perQuestion)[0].background).toEqual(background)
      expect(Object.values(next.scenes)[0].background).toEqual(background)
      expect(
        collectQuizMediaReferences({ id: "fill-fixture", quizz, extras }),
      ).toEqual([])
      expect(
        detachMediaFromShowData("unrelated.png", quizz, extras).modified,
      ).toBe(false)
    },
  )
})
