import { z } from "zod"
import { openingCoverLayoutSchema } from "./opening-cover-schema"
import { answerEntrancePresetSchema } from "../answer-entrances"
import {
  familyMixupEditableElements,
  nativeInterimEditableElements,
} from "./family-mixup-editable-elements"
import { isCompiledOriginalThemeVersion } from "./approved-theme-versions"
import { runtimePinSchema, sandboxDefinitionSchema } from "../packages/protocol"
import {
  isOriginalThemeId,
  ORIGINAL_SLOT_RENDERERS,
} from "./original-theme-families"
import {
  SHOW_THEME_AUDIO_EVENTS,
  SHOW_THEME_ROLES,
  SHOW_THEME_SLOTS,
  themeAssetUrlSchema,
  themeEditableElementsSchema,
  type ThemeEditableElement,
  themeInheritanceSchema,
  themeIdSchema,
  themeVersionSchema,
} from "./selection"

export const TRUSTED_THEME_RENDERERS = [
  "tadazz-classic-stage",
  "razzia-native-stage",
  "tadazz-sandbox-stage",
  "tadazz-original-stage",
] as const

export const TRUSTED_SLOT_RENDERERS = [
  "classic-shell",
  "classic-opening",
  "classic-lobby",
  "classic-question",
  "classic-cards",
  "classic-voting",
  "classic-timer",
  "classic-lock",
  "classic-results",
  "classic-leaderboard",
  "classic-rank",
  "classic-zz",
  "classic-interlude",
  "classic-closing",
  "classic-personal-result",
] as const

const id = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9._-]+$/u)
const variant = z.strictObject({
  id,
  labelKey: z.string().min(1).max(160),
  rendererId: z.enum([...TRUSTED_SLOT_RENDERERS, ...ORIGINAL_SLOT_RENDERERS]),
  inheritance: themeInheritanceSchema.optional(),
  /** A declared visual variant can choose a tone without inspecting authored text. */
  surfaceTone: z.enum(["light", "dark"]).optional(),
  backgroundAssetId: id.optional(),
  logoAssetId: id.optional(),
  mediaAssetId: id.optional(),
  overlayAssetId: id.optional(),
  animationId: id.optional(),
  openingCover: openingCoverLayoutSchema.optional(),
})
const slot = z.strictObject({
  defaultVariantId: id,
  variants: z.array(variant).min(1).max(32),
  customMedia: z.enum(["none", "background", "foreground"]).default("none"),
})
const audioVariant = z.strictObject({
  id,
  labelKey: z.string().min(1).max(160),
  assetId: id.optional(),
  inheritPlatform: z.boolean().optional(),
  silent: z.boolean(),
  volume: z.number().min(0).max(1),
  loop: z.boolean(),
  priority: z.number().int().min(0).max(100),
  fadeMs: z.number().int().min(0).max(5000),
  restart: z.enum(["epoch", "event", "continuous"]),
  roles: z.array(z.enum(SHOW_THEME_ROLES)).min(1).max(3),
})
const audioEvent = z.strictObject({
  defaultVariantId: id,
  variants: z.array(audioVariant).min(1).max(32),
  customMedia: z.boolean(),
})
const assetSchema = z.strictObject({
  id,
  url: themeAssetUrlSchema,
  kind: z.enum(["image", "video", "lottie", "audio"]),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  bytes: z.number().int().positive().max(100_000_000),
  provenance: z.string().min(1).max(1000),
  rights: z.enum(["repository-existing", "licensed", "owner-authorized"]),
  preload: z.enum(["critical", "slot"]),
})
const color = z
  .string()
  .regex(/^#(?:[a-fA-F0-9]{3}|[a-fA-F0-9]{4}|[a-fA-F0-9]{6}|[a-fA-F0-9]{8})$/u)

export const SHOW_THEME_LOCALES = [
  "en",
  "fr",
  "de",
  "es",
  "it",
  "ja",
  "tr",
  "vi",
  "he",
] as const

const localizedLabels = z
  .record(
    z
      .string()
      .min(1)
      .max(160)
      .regex(/^[a-zA-Z0-9_.:-]+$/u),
    z.string().min(1).max(1000),
  )
  .refine((value) => Object.keys(value).length <= 1200)

// Existing installed themes retain their eight-language contract. Hebrew is
// additive, so an old valid manifest remains valid and falls back to English.
const localizations = z.strictObject({
  en: localizedLabels,
  fr: localizedLabels,
  de: localizedLabels,
  es: localizedLabels,
  it: localizedLabels,
  ja: localizedLabels,
  tr: localizedLabels,
  vi: localizedLabels,
  he: localizedLabels.optional(),
})

export const showThemeDefinitionSchema = z
  .strictObject({
    manifestVersion: z.literal(1),
    id: themeIdSchema,
    version: themeVersionSchema,
    nameKey: z.string().min(1).max(160),
    descriptionKey: z.string().min(1).max(160),
    localizations: localizations.optional(),
    category: z.literal("show"),
    kind: z.enum(["declarative", "code-backed", "sandboxed-react"]),
    sandbox: sandboxDefinitionSchema.optional(),
    runtime: runtimePinSchema.optional(),
    rendererApiVersion: z.literal(1),
    rendererId: z.enum(TRUSTED_THEME_RENDERERS),
    posterAssetId: id,
    provenance: z.string().min(1).max(1000),
    adapterAssets: z.strictObject({
      questionBackdrop: id,
      showBackdrop: id,
      brandLogo: id,
    }),
    capabilities: z.strictObject({
      playModes: z.array(z.enum(["quiz", "survey"])).min(1),
      questionTypes: z.array(z.enum(["single", "multi", "estimation"])).min(1),
      roles: z.array(z.enum(SHOW_THEME_ROLES)).min(1).max(3),
      minAnswers: z.number().int().min(2),
      maxAnswers: z.number().int().min(5).max(64),
      reducedMotion: z.literal("same-theme-static"),
      animationPresets: z.array(id).min(1).max(32),
    }),
    tokens: z.strictObject({
      background: color,
      foreground: color,
      accent: color,
      fontId: z.enum(["rubik", "goldy-canonical"]),
      stageAspect: z.literal("16:9"),
      imageSizing: z.enum(["square-contain", "square-cover"]),
      palette: z.strictObject({
        night: color,
        purple: color,
        violet: color,
        pink: color,
        blue: color,
        royal: color,
        lime: color,
        gold: color,
        cream: color,
        ink: color,
      }),
      effects: z.enum(["goldy-canonical-v4", "original-theme-v1"]),
      contrast: z.enum([
        "light-on-dark-with-selected-outline",
        "dark-on-light-with-selected-outline",
      ]),
    }),
    defaultAnswerEntrance: answerEntrancePresetSchema.optional(),
    editableElements: themeEditableElementsSchema.optional(),
    slots: z.record(z.enum(SHOW_THEME_SLOTS), slot),
    audioEvents: z.record(z.enum(SHOW_THEME_AUDIO_EVENTS), audioEvent),
    choreographyCues: z
      .record(
        id,
        z.strictObject({
          event: z.enum(SHOW_THEME_AUDIO_EVENTS),
          variantId: id,
        }),
      )
      .refine((value) => Object.keys(value).length <= 64),
    assets: z.array(assetSchema).min(1).max(256),
  })
  .superRefine((theme, ctx) => {
    if (
      theme.rendererId === "tadazz-original-stage" &&
      (!isOriginalThemeId(theme.id) ||
        !isCompiledOriginalThemeVersion(theme.id, theme.version) ||
        theme.kind !== "code-backed")
    ) {
      ctx.addIssue({
        code: "custom",
        message:
          "Original Tadazz renderers are finite compiled first-party families",
        path: ["rendererId"],
      })
    }

    if (
      (theme.kind === "sandboxed-react") !==
        (theme.rendererId === "tadazz-sandbox-stage") ||
      (theme.kind === "sandboxed-react") !== Boolean(theme.sandbox) ||
      (theme.runtime && !theme.sandbox)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Sandbox descriptor/renderer mismatch",
        path: ["sandbox"],
      })
    }

    if (
      theme.rendererId === "razzia-native-stage" &&
      (theme.id !== "razzia-original" ||
        theme.version !== "1.0.0" ||
        theme.kind !== "code-backed")
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Native Razzia renderer is a compiled bundled family",
        path: ["rendererId"],
      })
    }

    if (new TextEncoder().encode(JSON.stringify(theme)).byteLength > 100_000) {
      ctx.addIssue({
        code: "custom",
        message: "Theme metadata exceeds runtime budget",
        path: [],
      })
    }

    if (theme.localizations) {
      const keys = [
        theme.nameKey,
        theme.descriptionKey,
        ...Object.values(theme.slots).flatMap((slotDefinition) =>
          slotDefinition.variants.map((choice) => choice.labelKey),
        ),
        ...Object.values(theme.audioEvents).flatMap((event) =>
          event.variants.map((choice) => choice.labelKey),
        ),
      ]
      for (const locale of SHOW_THEME_LOCALES) {
        const labels = theme.localizations[locale]

        if (!labels) {
          continue
        }

        for (const key of keys) {
          if (!labels[key]) {
            ctx.addIssue({
              code: "custom",
              message: "Missing localized theme label",
              path: ["localizations", locale, key],
            })
          }
        }
      }
    }

    for (const element of theme.editableElements ?? []) {
      if (!element.placement) {
        continue
      }

      if (
        ![
          "tadazz-classic-stage",
          "tadazz-original-stage",
          "razzia-native-stage",
          "tadazz-sandbox-stage",
        ].includes(theme.rendererId) ||
        (element.placement.assetId &&
          !theme.assets.some(
            (asset) =>
              asset.id === element.placement?.assetId && asset.kind === "image",
          ))
      ) {
        ctx.addIssue({
          code: "custom",
          message:
            "Editable decoration requires a supported renderer and declared image asset",
          path: ["editableElements", element.id, "placement"],
        })
      }
    }
    const assetIds = new Set(theme.assets.map((a) => a.id))
    const variantIds = new Set<string>()
    for (const item of theme.assets) {
      const extension = new URL(item.url, "https://theme.invalid").pathname
        .split(".")
        .at(-1)
        ?.toLowerCase()
      const allowed = {
        image: ["png", "jpg", "jpeg", "webp", "gif", "avif"],
        video: ["mp4", "webm"],
        audio: ["mp3", "wav", "ogg", "m4a"],
        lottie: ["json", "lottie"],
      }

      if (!extension || !allowed[item.kind].includes(extension)) {
        ctx.addIssue({
          code: "custom",
          message: "Asset kind does not match extension",
          path: ["assets", item.id],
        })
      }
    }
    for (const [name, cue] of Object.entries(theme.choreographyCues)) {
      if (
        !theme.audioEvents[cue.event].variants.some(
          (choice) => choice.id === cue.variantId,
        )
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Choreography cue references an unapproved event variant",
          path: ["choreographyCues", name],
        })
      }
    }

    if (assetIds.size !== theme.assets.length) {
      ctx.addIssue({
        code: "custom",
        message: "Duplicate asset ID",
        path: ["assets"],
      })
    }

    if (!assetIds.has(theme.posterAssetId)) {
      ctx.addIssue({
        code: "custom",
        message: "Missing poster asset",
        path: ["posterAssetId"],
      })
    }

    for (const ref of Object.values(theme.adapterAssets)) {
      if (!assetIds.has(ref)) {
        ctx.addIssue({
          code: "custom",
          message: "Missing adapter asset",
          path: ["adapterAssets"],
        })
      }
    }
    const groups: Array<
      [
        string,
        Record<
          string,
          {
            defaultVariantId: string
            variants: Array<
              z.infer<typeof variant> | z.infer<typeof audioVariant>
            >
          }
        >,
      ]
    > = [
      ["slots", theme.slots],
      ["audioEvents", theme.audioEvents],
    ]
    for (const [group, entries] of groups) {
      for (const [key, entry] of Object.entries(entries)) {
        if (!entry.variants.some((v) => v.id === entry.defaultVariantId)) {
          ctx.addIssue({
            code: "custom",
            message: "Missing default variant",
            path: [group, key],
          })
        }

        for (const choice of entry.variants) {
          if ("rendererId" in choice) {
            const slotIndex = SHOW_THEME_SLOTS.indexOf(
              key as (typeof SHOW_THEME_SLOTS)[number],
            )

            const slotRenderers =
              theme.rendererId === "tadazz-original-stage"
                ? ORIGINAL_SLOT_RENDERERS
                : TRUSTED_SLOT_RENDERERS

            if (choice.rendererId !== slotRenderers[slotIndex]) {
              ctx.addIssue({
                code: "custom",
                message: "Renderer does not support this slot",
                path: [group, key],
              })
            }

            if (
              choice.openingCover &&
              (key !== "opening" || !choice.backgroundAssetId)
            ) {
              ctx.addIssue({
                code: "custom",
                message:
                  "Opening cover requires the opening slot and an image background",
                path: [group, key, "openingCover"],
              })
            }

            for (const ref of [choice.backgroundAssetId, choice.logoAssetId]) {
              if (
                ref &&
                theme.assets.find(
                  (referencedAsset) => referencedAsset.id === ref,
                )?.kind !== "image"
              ) {
                ctx.addIssue({
                  code: "custom",
                  message: "Backdrop/logo must reference an image",
                  path: [group, key],
                })
              }
            }

            if (
              choice.overlayAssetId &&
              theme.assets.find(
                (referencedAsset) =>
                  referencedAsset.id === choice.overlayAssetId,
              )?.kind !== "lottie"
            ) {
              ctx.addIssue({
                code: "custom",
                message: "Overlay must reference Lottie",
                path: [group, key],
              })
            }

            if (
              key === "opening" &&
              choice.mediaAssetId &&
              theme.assets.find(
                (referencedAsset) => referencedAsset.id === choice.mediaAssetId,
              )?.kind !== "video"
            ) {
              ctx.addIssue({
                code: "custom",
                message: "Opening media must reference video",
                path: [group, key],
              })
            }
          }

          if (
            !choice.id.startsWith(`${theme.id}.`) ||
            variantIds.has(choice.id)
          ) {
            ctx.addIssue({
              code: "custom",
              message: "Duplicate or cross-theme variant",
              path: [group, key],
            })
          }

          variantIds.add(choice.id)
          const refs =
            "rendererId" in choice
              ? [
                  choice.backgroundAssetId,
                  choice.logoAssetId,
                  choice.mediaAssetId,
                  choice.overlayAssetId,
                ]
              : [choice.assetId]

          if (refs.some((ref) => ref !== undefined && !assetIds.has(ref))) {
            ctx.addIssue({
              code: "custom",
              message: "Missing asset reference",
              path: [group, key],
            })
          }

          if (
            "silent" in choice &&
            (choice.inheritPlatform
              ? choice.silent || choice.assetId !== undefined
              : choice.silent === (choice.assetId !== undefined))
          ) {
            ctx.addIssue({
              code: "custom",
              message:
                "Audio must inherit the platform, be silent or reference one asset",
              path: [group, key],
            })
          }

          if (
            "silent" in choice &&
            choice.assetId &&
            theme.assets.find((item) => item.id === choice.assetId)?.kind !==
              "audio"
          ) {
            ctx.addIssue({
              code: "custom",
              message: "Audio variant must reference audio",
              path: [group, key],
            })
          }
        }
      }
    }
  })

export type ShowThemeDefinition = z.infer<typeof showThemeDefinitionSchema>

export type ThemeAsset = ShowThemeDefinition["assets"][number]

/** Plain text lookup; does not register resources globally or interpret HTML/code. */
// oxlint-disable-next-line eslint/max-params -- Text resolution explicitly binds manifest, key, current locale and host translator.
export function showThemeText(
  definition: ShowThemeDefinition,
  key: string,
  language: string,
  fallback: (key: string) => string,
): string {
  const locale = language.split("-")[0] as (typeof SHOW_THEME_LOCALES)[number]

  return (
    // oxlint-disable-next-line typescript/no-unnecessary-condition -- Browser locale strings may be outside the supported manifest keys.
    definition.localizations?.[locale]?.[key] ??
    definition.localizations?.en[key] ??
    fallback(key)
  )
}

// Published composition policy may lock native opt-ins or add bounded decorative image layers.
// Never changes the original manifest identity, registry, gameplay bindings or renderer.
export function defaultEditableElements(
  definition: ShowThemeDefinition,
): readonly ThemeEditableElement[] {
  if (definition.editableElements) {
    return definition.editableElements
  }

  if (
    definition.id === "family-mixup" &&
    definition.rendererId === "tadazz-original-stage"
  ) {
    return familyMixupEditableElements
  }

  return definition.rendererId === "tadazz-original-stage" ||
    definition.rendererId === "tadazz-classic-stage"
    ? nativeInterimEditableElements
    : []
}

export function resolveEditableElementPolicy(
  definition: ShowThemeDefinition,
  input?: unknown,
): readonly ThemeEditableElement[] {
  if (input === undefined) {
    return defaultEditableElements(definition)
  }

  const policy = themeEditableElementsSchema.parse(input)

  if (
    policy.length &&
    ![
      "tadazz-classic-stage",
      "tadazz-original-stage",
      "razzia-native-stage",
      "tadazz-sandbox-stage",
    ].includes(definition.rendererId)
  ) {
    throw new Error("theme-builder:unsupported-editable-renderer")
  }

  const allowedDecoration = new Set([
    "imageUrl",
    "effect",
    "effectDurationMs",
    "hidden",
    "rotation",
    "width",
    "opacity",
    "offsetX",
    "offsetY",
    "backgroundColor",
    "borderRadius",
  ])
  for (const element of policy) {
    const original = defaultEditableElements(definition).find(
      (item) => item.id === element.id,
    )

    if (original && !original.placement) {
      if (
        element.placement ||
        element.properties.some(
          (property) =>
            !original.properties.includes(property) &&
            !(
              property === "effectDurationMs" &&
              original.properties.includes("effect")
            ),
        )
      ) {
        throw new Error("theme-builder:unsupported-native-property")
      }
    } else {
      if (
        !element.placement ||
        element.properties.some((property) => !allowedDecoration.has(property))
      ) {
        throw new Error("theme-builder:unsupported-decoration")
      }

      if (
        element.placement.assetId &&
        !definition.assets.some(
          (asset) =>
            asset.kind === "image" && asset.id === element.placement?.assetId,
        )
      ) {
        throw new Error("theme-builder:unknown-decoration-asset")
      }
    }
  }

  return policy
}
