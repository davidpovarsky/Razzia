import {
  authoredCardSchema,
  tadaShowV1Schema,
  type TadaShowV1,
} from "../../core/show-authoring-schema.ts"
import {
  scopedThemeOverridesSchema,
  showThemeSelectionSchema,
  createDefaultShowTheme,
  themeElementStyleSchema,
  SHOW_THEME_SLOTS,
  SHOW_THEME_AUDIO_EVENTS,
  SHOW_THEME_ROLES,
} from "../../core/show-themes/selection.ts"
import {
  deriveAuthoredShowPreviewIdentityMap,
  getPreviewIdentityId,
} from "../../core/show-library/identity.ts"
import {
  STUDIO_AUTHORING_VERSION,
  type StudioPatch,
} from "../contracts/studio-authoring.ts"
import { canonicalJson, finiteJson } from "../contracts/canonical.ts"
import { ToolError } from "./errors.ts"

export const STUDIO_STYLE_FIELDS = [
  "themeOverrides",
  "background",
  "audioCues",
  "stageAnimations",
  "questionEntrance",
  "questionDecoration",
  "overlayAnimations",
  "lottieUrl",
  "audio",
  "volume",
] as const

function jsonObject(raw: string): Record<string, unknown> {
  const value: unknown = JSON.parse(raw)
  finiteJson(value)

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ToolError("VALIDATION_FAILED")
  }

  return value as Record<string, unknown>
}
function indexOf(show: TadaShowV1, key: string) {
  const index = show.cards.findIndex((card) => card.key === key)

  if (index < 0) {
    throw new ToolError("VALIDATION_FAILED")
  }

  return index
}
function insert(
  show: TadaShowV1,
  card: TadaShowV1["cards"][number],
  afterKey?: string,
) {
  if (show.cards.some((item) => item.key === card.key)) {
    throw new ToolError("VALIDATION_FAILED")
  }

  const index =
    afterKey === undefined ? show.cards.length : indexOf(show, afterKey) + 1
  show.cards.splice(index, 0, card)
}

/** Edits the same native authoring schema used by both Studio views. No mode field. */
export function applyStudioPatch(show: TadaShowV1, patch: StudioPatch): void {
  switch (patch.kind) {
    case "add-card":
      insert(
        show,
        authoredCardSchema.parse(jsonObject(patch.cardJson)),
        patch.afterCardKey,
      )

      break

    case "update-card": {
      const index = indexOf(show, patch.cardKey)
      const changes = jsonObject(patch.changesJson)

      if (
        ["key", "kind", "extraJson"].some((key) => Object.hasOwn(changes, key))
      ) {
        throw new ToolError("VALIDATION_FAILED")
      }

      show.cards[index] = authoredCardSchema.parse({
        ...show.cards[index],
        ...changes,
      })

      break
    }

    case "delete-card":
      show.cards.splice(indexOf(show, patch.cardKey), 1)

      break

    case "duplicate-card": {
      const copy = structuredClone(show.cards[indexOf(show, patch.cardKey)])
      copy.key = patch.newCardKey
      insert(show, copy, patch.afterCardKey ?? patch.cardKey)

      break
    }

    case "reorder-cards": {
      if (
        patch.cardKeys.length !== show.cards.length ||
        new Set(patch.cardKeys).size !== show.cards.length
      ) {
        throw new ToolError("VALIDATION_FAILED")
      }

      show.cards = patch.cardKeys.map((key) => show.cards[indexOf(show, key)])

      break
    }

    case "set-theme-overrides": {
      const input = jsonObject(patch.overridesJson)

      if (patch.cardKey) {
        show.cards[indexOf(show, patch.cardKey)].themeOverrides =
          scopedThemeOverridesSchema.parse(input)
      } else {
        show.defaults ??= {}
        const selected = showThemeSelectionSchema.parse(
          show.defaults.showTheme ?? createDefaultShowTheme(),
        )
        show.defaults.showTheme = showThemeSelectionSchema.parse({
          ...selected,
          overrides: input,
        })
      }

      break
    }

    case "reset-card-style": {
      const card = show.cards[indexOf(show, patch.cardKey)]
      for (const field of STUDIO_STYLE_FIELDS) {
        Reflect.deleteProperty(card, field)
      }

      break
    }
  }

  // References, quiz correctness and per-kind fields are checked before atomic write.
  tadaShowV1Schema.parse(show)
}

export function studioCardRefs(show: TadaShowV1) {
  const identities = deriveAuthoredShowPreviewIdentityMap(show)

  return show.cards.map((card, index) => ({
    cardNumber: index + 1,
    cardKey: card.key,
    kind: card.kind,
    publicCardId: getPreviewIdentityId(identities, "cards", card.key),
    ...(card.kind === "quiz" || card.kind === "survey"
      ? {
          publicQuestionId: getPreviewIdentityId(
            identities,
            "questions",
            card.key,
          ),
        }
      : {}),
  }))
}

export function studioCapabilities(
  nativeLibrary: boolean,
  assetReferenceEdits = false,
) {
  return {
    studioVersion: STUDIO_AUTHORING_VERSION,
    documentFormat: "tada-show" as const,
    documentVersion: 1 as const,
    modes: ["simple", "advanced"] as const,
    modeStorage: "ui-preference-only" as const,
    screenKinds: authoredCardSchema.options.map((schema) => ({
      kind: schema.shape.kind.value,
      fields: Object.keys(schema.shape).filter((key) => key !== "extraJson"),
      previewPhases:
        schema.shape.kind.value === "quiz" ||
        schema.shape.kind.value === "survey"
          ? (["question", "answers", "results"] as const)
          : (["scene"] as const),
    })),
    semanticEdits: [
      "set-title",
      "set-question-text",
      "set-voting-volume",
      "select-theme",
      "set-background",
      "set-voting-music",
      "set-answer-pictures",
      "add-card",
      "update-card",
      "delete-card",
      "duplicate-card",
      "reorder-cards",
      "set-theme-overrides",
      "reset-card-style",
    ],
    nativeLibrary,
    assetReferenceEdits,
    theme: {
      elementProperties: Object.keys(themeElementStyleSchema.shape),
      slots: [...SHOW_THEME_SLOTS],
      audioEvents: [...SHOW_THEME_AUDIO_EVENTS],
      roles: [...SHOW_THEME_ROLES],
      globalOverrides: true as const,
      cardOverrides: true as const,
    },
    assets: "authorized-native-and-reviewed-assets" as const,
    limits: { draftCards: 50, draftQuestions: 25, nativeCards: 128 },
  }
}

/** Raw replacement clients preserve existing style; commands own style changes. */
export function stripPreservedStudioFields(
  currentRaw: string,
  nextRaw: string,
): string {
  const current = tadaShowV1Schema.parse(JSON.parse(currentRaw))
  const next = jsonObject(nextRaw)

  if (!Array.isArray(next.cards)) {
    throw new ToolError("VALIDATION_FAILED")
  }

  if (next.defaults !== undefined) {
    if (
      canonicalJson(next.defaults) !== canonicalJson(current.defaults ?? {})
    ) {
      throw new ToolError("VALIDATION_FAILED")
    }

    Reflect.deleteProperty(next, "defaults")
  }

  for (const rawCard of next.cards) {
    if (!rawCard || typeof rawCard !== "object" || Array.isArray(rawCard)) {
      throw new ToolError("VALIDATION_FAILED")
    }

    const card = rawCard as Record<string, unknown>
    const original = current.cards.find((item) => item.key === card.key)
    for (const field of STUDIO_STYLE_FIELDS) {
      if (!Object.hasOwn(card, field)) {
        continue
      }

      if (
        !original ||
        canonicalJson(Reflect.get(original, field) ?? null) !==
          canonicalJson(card[field])
      ) {
        throw new ToolError("VALIDATION_FAILED")
      }

      Reflect.deleteProperty(card, field)
    }

    if (
      original &&
      (original.kind === "quiz" || original.kind === "survey") &&
      Array.isArray(card.answers)
    ) {
      for (const [index, rawAnswer] of card.answers.entries()) {
        if (
          !rawAnswer ||
          typeof rawAnswer !== "object" ||
          Array.isArray(rawAnswer)
        ) {
          continue
        }

        const prior = original.answers.at(index)

        if (!prior?.imageUrl) {
          continue
        }

        const answer = rawAnswer as Record<string, unknown>
        for (const field of ["imageUrl", "display", "alt", "imageTreatment"]) {
          if (!Object.hasOwn(answer, field)) {
            continue
          }

          if (
            canonicalJson(Reflect.get(prior, field) ?? null) !==
            canonicalJson(answer[field])
          ) {
            throw new ToolError("VALIDATION_FAILED")
          }

          Reflect.deleteProperty(answer, field)
        }
      }
    }
  }

  return canonicalJson(next)
}
