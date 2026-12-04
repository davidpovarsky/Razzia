import { describe, expect, it } from "vitest"
import {
  automaticBackgroundScrim,
  backgroundContrast,
  backgroundImageFilter,
  backgroundLuminance,
  backgroundTreatmentSchema,
  type BackgroundTreatment,
} from "./background-treatment"
import { cardBackgroundOverrideSchema } from "./card-appearance"
import { interludeSchema, validateBundleMedia } from "./media"
import {
  collectQuizMediaReferences,
  detachMediaFromShowData,
} from "./card-media-references"
import { createDefaultQuizExtras } from "./quiz-extras"
import { upgradeLegacyExtrasToV2 } from "./studio-migrate"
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
import { resolveTadazzStageBackground } from "./tadazz-appearance"
import {
  createDefaultShowTheme,
  resetThemeSection,
  SHOW_THEME_ROLES,
  SHOW_THEME_SLOTS,
  updateScopedTheme,
} from "./show-themes/selection"
import { resolveShowTheme, resolveThemeBackdrop } from "./show-themes/resolve"
import { showThemeRegistry } from "./show-themes/registry"

const treatment: BackgroundTreatment = {
  brightness: 0.7,
  blurPx: 6,
  autoContrast: true,
}
const background = cardBackgroundOverrideSchema.parse({
  url: "/media/fixture.png",
  treatment,
})

function fixture() {
  const quizz = {
    gameMode: "quiz" as const,
    subject: "Background continuity",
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
  const id = crypto.randomUUID()
  const extras = createDefaultQuizExtrasV2(
    "fixture",
    [id],
    computeCanonicalBaseDigest(quizz),
  )
  const theme = createDefaultShowTheme()
  theme.overrides = {
    slots: { question: { treatment } },
    roles: {
      player: { slots: { question: { treatment: { brightness: 1.2 } } } },
    },
  }
  extras.defaults.showTheme = theme
  extras.perQuestion[id] = {
    background,
    themeOverrides: updateScopedTheme(undefined, theme, {
      slots: {
        question: { treatment: { blurPx: 3 }, inheritance: "extended" },
      },
    }),
  }
  const sceneId = crypto.randomUUID()
  extras.scenes[sceneId] = {
    id: sceneId,
    kind: "transition",
    title: "Break",
    durationMs: 2000,
    advance: "manual",
    background,
    themeOverrides: updateScopedTheme(undefined, theme, {
      slots: { interlude: { treatment } },
    }),
  }
  extras.timeline.unshift({
    id: crypto.randomUUID(),
    kind: "transition",
    sceneId,
  })

  return { quizz, extras }
}

describe("optional background adjustments", () => {
  it("retains all existing theme/role/slot defaults without creating an adjustment", () => {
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
          expect(resolveThemeBackdrop(theme, slot)).not.toHaveProperty(
            "treatment",
          )
        }
      }
    }
    expect(backgroundImageFilter()).toBeUndefined()
    expect(backgroundImageFilter({ brightness: 1, blurPx: 0 })).toBeUndefined()
  })

  it("bounds image-only controls and rejects nonfinite or unknown values", () => {
    expect(backgroundTreatmentSchema.parse(treatment)).toEqual(treatment)
    for (const invalid of [
      { brightness: 0.24 },
      { brightness: 1.51 },
      { brightness: Number.NaN },
      { blurPx: -1 },
      { blurPx: 21 },
      { autoContrast: "true" },
      { opacity: 0.4 },
    ]) {
      expect(backgroundTreatmentSchema.safeParse(invalid).success).toBe(false)
    }
    expect(backgroundImageFilter(treatment)).toBe("brightness(0.7) blur(6px)")
  })

  it("uses the same safe URL and treatment validation for cards and legacy interludes", () => {
    const interlude = {
      kind: "title" as const,
      durationMs: 2000,
      advance: "manual" as const,
      background,
    }
    expect(interludeSchema.parse(interlude).background).toEqual(background)
    for (const invalid of [
      { ...background, url: "javascript:alert(1)" },
      { ...background, treatment: { blurPx: 21 } },
    ]) {
      expect(cardBackgroundOverrideSchema.safeParse(invalid).success).toBe(
        false,
      )
      expect(
        interludeSchema.safeParse({ ...interlude, background: invalid })
          .success,
      ).toBe(false)
    }
  })

  it("computes known sRGB luminance/contrast endpoints", () => {
    expect(backgroundLuminance([0, 0, 0])).toBe(0)
    expect(backgroundLuminance([255, 255, 255])).toBe(1)
    expect(backgroundContrast(0, 1)).toBe(21)
    expect(backgroundLuminance([255, 0, 0])).toBeCloseTo(0.2126)
  })

  it("adapts to bright, dark and mixed images and the actual foreground color", () => {
    const light = automaticBackgroundScrim({
      samples: [[255, 255, 255]],
      foreground: "#ffffff",
    })
    const dark = automaticBackgroundScrim({
      samples: [[0, 0, 0]],
      foreground: "#ffffff",
    })
    expect(light.color).toBe("#000000")
    expect(light.opacity).toBeGreaterThan(0.5)
    expect(dark.opacity).toBe(0)
    const darkText = automaticBackgroundScrim({
      samples: [[0, 0, 0]],
      foreground: "#111111",
    })
    expect(darkText.color).toBe("#ffffff")
    expect(darkText.opacity).toBeGreaterThan(0)
    for (const foreground of ["#ffffff", "#111111", "#6e6e6e", "#477766"]) {
      const result = automaticBackgroundScrim({
        samples: [
          [255, 255, 255],
          [0, 0, 0],
          [255, 180, 80],
        ],
        foreground,
      })
      expect(result.sampledContrast).toBeGreaterThanOrEqual(4.5)
      expect(result.opacity).toBeLessThanOrEqual(1)
      expect(result.sampled).toBe(true)
    }
  })

  it("supports all authored hex color lengths and reports when transparent text cannot reach the target", () => {
    expect(automaticBackgroundScrim({ foreground: "#fff" })).toEqual(
      automaticBackgroundScrim({ foreground: "#ffffff" }),
    )
    expect(automaticBackgroundScrim({ foreground: "#111" }).color).toBe(
      "#ffffff",
    )
    expect(automaticBackgroundScrim({ foreground: "#1118" })).toEqual(
      automaticBackgroundScrim({ foreground: "#11111188" }),
    )
    const transparent = automaticBackgroundScrim({ foreground: "#ffffff33" })
    expect(transparent.opacity).toBe(1)
    expect(transparent.sampledContrast).toBeLessThan(4.5)
    expect(transparent.targetReached).toBe(false)
  })

  it("keeps the manual minimum and uses a conservative scrim when pixels are unavailable", () => {
    const unavailable = automaticBackgroundScrim({
      foreground: "#ffffff",
      minimumOpacity: 0.2,
    })
    expect(unavailable.sampled).toBe(false)
    expect(unavailable.sampledContrast).toBeGreaterThanOrEqual(4.5)
    const minimum = automaticBackgroundScrim({
      samples: [[0, 0, 0]],
      foreground: "#ffffff",
      minimumOpacity: 0.65,
    })
    expect(minimum.opacity).toBe(0.65)
    const brightened = automaticBackgroundScrim({
      samples: [[180, 180, 180]],
      brightness: 1.5,
    })
    const dimmed = automaticBackgroundScrim({
      samples: [[180, 180, 180]],
      brightness: 0.5,
    })
    expect(brightened.opacity).toBeGreaterThan(dimmed.opacity)
  })

  it("resolves show, scoped and role adjustments while explicit inherited mode suppresses local treatment", () => {
    const selection = {
      ...createDefaultShowTheme(),
      overrides: { slots: { question: { treatment } } },
    }
    const scope = updateScopedTheme(undefined, selection, {
      slots: {
        question: { treatment: { blurPx: 2 }, inheritance: "extended" },
      },
      roles: { player: { slots: { question: { inheritance: "inherited" } } } },
    })
    const host = resolveShowTheme({ selection, scope, role: "manager" })
    expect(resolveThemeBackdrop(host, "question").treatment).toEqual({
      blurPx: 2,
    })
    const player = resolveShowTheme({ selection, scope, role: "player" })
    expect(resolveThemeBackdrop(player, "question")).not.toHaveProperty(
      "treatment",
    )
    expect(resolveThemeBackdrop(host, "closing")).not.toHaveProperty(
      "treatment",
    )
    const foreign = { ...scope, themeId: "unknown-theme" }
    expect(
      resolveThemeBackdrop(
        resolveShowTheme({ selection, scope: foreign, role: "manager" }),
        "question",
      ).treatment,
    ).toEqual(treatment)
  })

  it("preserves independent image ownership and supports authored treatments", () => {
    const selection = createDefaultShowTheme()
    const scope = updateScopedTheme(undefined, selection, {
      slots: { question: { inheritance: "independent", treatment } },
    })
    const theme = resolveShowTheme({ selection, scope, role: "manager" })
    expect(resolveThemeBackdrop(theme, "question").url).toBeUndefined()
    expect(resolveThemeBackdrop(theme, "question", background)).toMatchObject({
      url: background.url,
      treatment,
    })
    expect(
      resolveThemeBackdrop(
        resolveShowTheme({ selection, role: "manager" }),
        "question",
        background,
      ).treatment,
    ).toEqual(treatment)
  })

  it("resets the background section while preserving unrelated audio and motion selections", () => {
    const overrides = {
      slots: {
        question: {
          treatment,
          mediaUrl: "/media/photo.png",
          inheritance: "extended" as const,
        },
      },
      audio: { answersMusic: { muted: true } },
    }
    const reset = resetThemeSection(overrides, {
      section: "background",
      slots: ["question"],
      events: [],
    })
    expect(reset.slots?.question?.treatment).toBeUndefined()
    expect(reset.slots?.question?.mediaUrl).toBeUndefined()
    expect(reset.audio).toEqual(overrides.audio)
    expect(overrides.slots.question.treatment).toEqual(treatment)
  })

  it("never applies a background image treatment over full-screen video", () => {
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
    ).not.toHaveProperty("treatment")
    expect(
      resolveTadazzStageBackground({ cardBackground: background }).treatment,
    ).toEqual(treatment)
  })

  it.each(["title", "image"] as const)(
    "migrates a legacy %s interlude without changing source, timing or question identities",
    (kind) => {
      const ids = [crypto.randomUUID(), crypto.randomUUID()]
      const legacy = createDefaultQuizExtras("fixture", ids, "digest")
      legacy.perQuestion[ids[0]] = {
        interlude: {
          kind,
          ...(kind === "image" ? { url: "/media/interlude.png" } : {}),
          durationMs: 4000,
          advance: "manual",
          background,
          song: { url: "/media/interlude-song.mp3", volume: 0.6, loop: false },
          mediaEndFallbackMs: 18000,
        },
      }
      const before = JSON.stringify(legacy)
      const migrated = upgradeLegacyExtrasToV2(
        { questions: [{}, {}] },
        legacy,
        { quizId: "fixture", baseDigest: "digest" },
      )
      const [scene] = Object.values(migrated.scenes)
      expect(scene.background).toEqual(background)
      expect(scene.audio).toEqual({
        mode: "custom",
        url: "/media/interlude-song.mp3",
        volume: 0.6,
        loop: false,
      })
      expect(scene.mediaEndFallbackMs).toBe(18000)

      if (scene.kind !== "transition" && scene.kind !== "media") {
        throw new Error("Unexpected migrated scene")
      }

      expect(scene.durationMs).toBe(4000)
      expect(scene.advance).toBe("manual")
      expect(migrated.questionIds).toEqual(ids)
      expect(JSON.stringify(legacy)).toBe(before)
    },
  )

  it.each(["json", "xlsx"] as const)(
    "preserves treatments through real %s authored export/import, including per-card and per-scene data",
    (format) => {
      const { quizz, extras } = fixture()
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
      expect(Object.values(next.perQuestion)[0].themeOverrides).toEqual(
        Object.values(extras.perQuestion)[0].themeOverrides,
      )
      expect(Object.values(next.scenes)[0].background).toEqual(background)
      expect(Object.values(next.scenes)[0].themeOverrides).toEqual(
        Object.values(extras.scenes)[0].themeOverrides,
      )
    },
  )
})

describe("legacy interlude background ownership", () => {
  it("retains referenced images and detaches only the selected background after explicit removal", () => {
    const ids = [crypto.randomUUID(), crypto.randomUUID()]
    const extras = createDefaultQuizExtras("legacy-references", ids, "digest")
    for (const id of ids) {
      extras.perQuestion[id] = {
        interlude: {
          kind: "image",
          url: "/media/content.png",
          durationMs: 2000,
          advance: "manual",
          background,
        },
      }
    }
    const quizz = {
      subject: "Interlude background",
      questions: [
        { question: "First", answers: ["One", "Two"], media: undefined },
      ],
    }
    const before = JSON.stringify(extras)
    const references = collectQuizMediaReferences({
      id: "legacy-references",
      quizz,
      extras,
    })
    expect(
      references
        .filter((ref) => ref.field === "question.interlude.background")
        .map((ref) => ref.cardId)
        .sort(),
    ).toEqual([...ids].sort())
    const detached = detachMediaFromShowData("fixture.png", quizz, extras)
    expect(detached.modified).toBe(true)
    for (const item of Object.values(detached.extras!.perQuestion)) {
      expect(item.interlude?.background).toBeUndefined()
      expect(item.interlude?.url).toBe("/media/content.png")
    }
    expect(JSON.stringify(extras)).toBe(before)
    expect(validateBundleMedia({ quizz, extras }).ok).toBe(true)
    const poisoned = structuredClone(extras)
    poisoned.perQuestion[ids[0]].interlude!.background!.url =
      "javascript:alert(1)"
    expect(validateBundleMedia({ quizz, extras: poisoned })).toEqual({
      ok: false,
      path: `extras.perQuestion[${ids[0]}].interlude.background.url`,
    })
  })
})
