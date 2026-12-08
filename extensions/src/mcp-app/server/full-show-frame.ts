import { projectPackageFullShowFrame } from "./full-show-runtime.ts"
import { resolveAuthoringPolicy } from "./authoring-policy.ts"
import type { ShowThemeDefinition } from "../../core/show-themes/definition.ts"
// Host-only projection. Current display data is explicitly selected; source never crosses the boundary.
import { projectFullShowAudioV3 } from "./full-show-audio.ts"
import { resolveTadazzStageBackground } from "../../core/tadazz-appearance.ts"
import { createFullShowSelectionPortV3 } from "./full-show-selection.ts"
import {
  fullShowFrameV3Schema,
  fullShowSceneV3Schema,
  type FullShowFrameV3,
} from "../contracts/full-show-frame.ts"
import { fullShowSelectionInputV3Schema } from "../contracts/full-show-selection.ts"
import { nativePreviewFrameV1Schema } from "../../core/show-library/native-preview-frame-schema.ts"
import { getNativeShowLibrary } from "../../core/show-library/native-library.ts"
import { resolveShowTheme } from "../../core/show-themes/resolve.ts"
import { SHOW_THEME_SLOTS } from "../../core/show-themes/selection.ts"
import {
  resolveCardStageAnimations,
  resolveQuestionDecoration,
} from "../../core/card-appearance.ts"
import { canonicalJson, utf8Bytes, hashJson } from "../contracts/canonical.ts"
import { LIMITS } from "../contracts/schemas.ts"
import { freeze } from "../../core/show-library/primitives.ts"
import { ToolError } from "./errors.ts"
import type { Dependencies, VerifiedPrincipal } from "./dependencies.ts"

export interface FullShowRuntimePolicyV3 {
  /** From the exact physical-source build manifest, matched by the bundled consumer. */
  readonly rendererBuildId: string
  /** Trusted native adapter admits exact installed definitions and scoped media bytes. */
  deliver?: (
    principal: VerifiedPrincipal,
    definition: ShowThemeDefinition,
    urls: readonly string[],
  ) => Promise<{
    runtimeUrl?: string
    urls: Record<string, string>
    sha256?: Record<string, string>
  }>
  // Host verifies actual bundled asset bytes/provenance and live issuer authority.
  // This cannot be derived from a model field or a catalog permission bit.
  assertAssets(
    principal: VerifiedPrincipal,
    theme: { id: string; version: string },
    urls: readonly string[],
  ): Promise<void>
}

export interface FullShowPreviewPortV3 {
  render(principal: VerifiedPrincipal, input: unknown): Promise<FullShowFrameV3>
}

export function createFullShowPreviewPortV3(
  dependencies: Pick<Dependencies, "drafts" | "authoring">,
  policy: FullShowRuntimePolicyV3,
): FullShowPreviewPortV3 {
  if (
    !dependencies.authoring ||
    !/^[a-f0-9]{64}$/u.test(policy.rendererBuildId) ||
    typeof policy.assertAssets !== "function"
  ) {
    throw new ToolError("PREVIEW_UNAVAILABLE")
  }

  const authoringPolicy = dependencies.authoring
  const selection = createFullShowSelectionPortV3(dependencies)

  return Object.freeze({
    async render(p: VerifiedPrincipal, raw: unknown) {
      const input = fullShowSelectionInputV3Schema.parse(raw)

      if (input.context.role === "player") {
        throw new ToolError("PREVIEW_UNAVAILABLE")
      }

      const prepared = await selection.prepare(p, input)
      const source = await selection.getHostSource(p, prepared)
      const { inventory } = prepared
      const { chapter } = source

      if (!chapter) {
        throw new ToolError("PREVIEW_UNAVAILABLE")
      }

      const authoring = resolveAuthoringPolicy(authoringPolicy, p.accountId)
      const theme = resolveShowTheme({
        registry: authoring.themeRegistry,
        selection: source.defaults.showTheme,
        scope: source.card.themeOverrides,
        role: input.context.role,
      })

      if (
        theme.definition.kind === "sandboxed-react" &&
        !theme.diagnostics.length
      ) {
        const frame = await projectPackageFullShowFrame({
          principal: p,
          source,
          inventory,
          theme,
          policy,
        })

        if (utf8Bytes(canonicalJson(frame)) > LIMITS.preview) {
          throw new ToolError("PREVIEW_UNAVAILABLE")
        }

        await selection.assertCurrent(p, prepared)

        return freeze(frame)
      }

      const family = getNativeShowLibrary().families.find(
        (f) =>
          f.ref.id === theme.requested.id &&
          f.ref.version === theme.requested.version,
      )

      if (
        (!family && theme.definition.kind !== "declarative") ||
        theme.diagnostics.length ||
        Object.values(theme.slots).some((slot) => slot.mediaUrl)
      ) {
        throw new ToolError("PREVIEW_UNAVAILABLE")
      }

      // Only exact bundled variants. Custom media or role overrides must have a separately qualified delivery path.
      const binding = {
        id: theme.definition.id,
        version: theme.definition.version,
        definitionSha256: family?.definitionSha256 ?? "",
        // Current audio is resolved separately; never publish future choices.
        audio: {},
        rendererId: theme.definition.rendererId,
        slots: Object.fromEntries(
          SHOW_THEME_SLOTS.map((slot) => [
            slot,
            { variantId: theme.slots[slot].id },
          ]),
        ),
      }
      const media: string[] = []
      const admitSemantic = (
        url: string,
        purpose: "audio" | "background" | "answer-image",
      ) => {
        const approved = authoring.semantic?.assets?.resolveStoredUrl(url, {
          theme: { id: theme.definition.id, version: theme.definition.version },
          operation: "preview",
          purpose,
        })

        if (
          !approved ||
          approved.publicUrl !== url ||
          approved.ref.theme.id !== theme.definition.id ||
          approved.ref.theme.version !== theme.definition.version
        ) {
          throw new ToolError("PREVIEW_UNAVAILABLE")
        }

        media.push(url)
      }
      const { card } = source
      const backdrop = resolveTadazzStageBackground({
        settings: source.defaults.tadazzBackground,
        cardBackground: card.background,
        reducedMotion: input.context.reducedMotion,
      })
      const presentation: FullShowFrameV3["presentation"] = {
        answerVisuals: [],
        ...(backdrop.url
          ? { background: { url: backdrop.url, fit: backdrop.fit } }
          : {}),
      }

      if (backdrop.url) {
        admitSemantic(backdrop.url, "background")
      }

      let content: FullShowFrameV3["content"] | null = null

      if (card.kind === "quiz" || card.kind === "survey") {
        if (
          card.questionType === "estimation" ||
          card.answers.length > 5 ||
          card.media
        ) {
          throw new ToolError("PREVIEW_UNAVAILABLE")
        }

        const questionId =
          "questionId" in source ? source.questionId : undefined

        if (!questionId || chapter.questionOrdinal === null) {
          throw new ToolError("PREVIEW_UNAVAILABLE")
        }

        const choices = card.answers.map((answer, index) => ({
          id: `${questionId}-answer-${index}`,
          label: answer.text,
        }))

        if (chapter.kind !== "question") {
          presentation.answerVisuals = card.answers.flatMap((answer, index) => {
            if (!answer.imageUrl || answer.display === "text") {
              return []
            }

            const choice = choices[index]

            if (!answer.alt) {
              throw new ToolError("PREVIEW_UNAVAILABLE")
            }

            admitSemantic(answer.imageUrl, "answer-image")

            return [
              {
                answerId: choice.id,
                display: answer.display,
                url: answer.imageUrl,
                alt: answer.alt,
                ...(answer.imageTreatment
                  ? { imageTreatment: answer.imageTreatment }
                  : {}),
              },
            ]
          })
        }

        content = {
          kind: "question",
          frame: {
            phase: nativePreviewFrameV1Schema.shape.phase.parse(chapter.kind),
            role: input.context.role,
            epoch: chapter.index + 1,
            revision: inventory.revision,
            question: {
              id: questionId,
              text: card.question,
              type: card.questionType,
              mode: card.kind,
              ordinal: chapter.questionOrdinal,
              totalQuestions: new Set(
                inventory.chapters
                  .map((c) => c.questionOrdinal)
                  .filter((n) => n !== null),
              ).size,
            },
            choices: chapter.kind === "question" ? [] : choices,
            ...(chapter.kind === "results"
              ? {
                  results: choices.map((choice, index) => ({
                    answerId: choice.id,
                    count: 0,
                    percent: 0,
                    ...(card.kind === "quiz"
                      ? { correct: card.correctAnswers.includes(index + 1) }
                      : {}),
                  })),
                }
              : {}),
            clock: {
              elapsedMs: 0,
              deadlineMs:
                chapter.kind === "voting" && card.timeSeconds > 0
                  ? card.timeSeconds * 1000
                  : null,
              paused: false,
            },
            seconds: card.timeSeconds > 0 ? card.timeSeconds : null,
          },
          visualSettings: {
            stageAnimations: resolveCardStageAnimations({
              stageAnimations: card.stageAnimations,
              questionEntrance: card.questionEntrance,
              globalStageAnimations: source.defaults.stageAnimations,
            }),
            questionDecoration: resolveQuestionDecoration({
              cardDecoration: card.questionDecoration,
            }),
          },
        }
      } else {
        const scene = "scene" in source ? source.scene : undefined

        if (!scene || !("sceneId" in source) || !source.sceneId) {
          throw new ToolError("PREVIEW_UNAVAILABLE")
        }

        const allowed = [
          "kind",
          "title",
          "subtitle",
          "description",
          "durationMs",
          "durationSeconds",
          "advance",
          "preset",
          "mediaUrl",
          "mediaType",
          "mediaFit",
          "stageLayout",
          "logoPosition",
          "textOverlay",
          "endBehavior",
          "mode",
          "maxItemsPerPage",
          "showCounts",
          "showPercentages",
        ]
        const picked = Object.fromEntries(
          Object.entries(scene).filter(
            ([name, value]) => allowed.includes(name) && value !== undefined,
          ),
        )

        if (typeof picked.mediaUrl === "string" && picked.mediaUrl) {
          if (
            !authoring.allowedPublicAssetUrls.has(picked.mediaUrl) &&
            !authoring.allowedPrivateAssetUrls?.has(picked.mediaUrl)
          ) {
            throw new ToolError("PREVIEW_UNAVAILABLE")
          }

          media.push(picked.mediaUrl)
        } else {
          delete picked.mediaUrl
        }

        content = {
          kind: "scene",
          scene: family
            ? fullShowSceneV3Schema.parse({ ...picked, id: source.sceneId })
            : ({ ...picked, id: source.sceneId } as Extract<
                FullShowFrameV3["content"],
                { kind: "scene" }
              >["scene"]),
        }
      }

      presentation.audio = projectFullShowAudioV3({
        sceneKind: chapter.kind,
        scenePreset:
          "scene" in source && "preset" in source.scene
            ? source.scene.preset
            : undefined,
        audio: source.audio,
        cardAudioCues:
          card.kind === "quiz" || card.kind === "survey"
            ? card.audioCues
            : undefined,
        sceneAudio:
          card.kind !== "quiz" && card.kind !== "survey"
            ? card.audio
            : undefined,
        theme,
        admitAudio: (url) => admitSemantic(url, "audio"),
      })

      let definition: ShowThemeDefinition | undefined = undefined

      if (family) {
        await policy.assertAssets(p, family.ref, [...new Set(media)])
      } else {
        if (!policy.deliver) {
          throw new ToolError("PREVIEW_UNAVAILABLE")
        }

        const delivered = await policy.deliver(p, theme.definition, [
          ...new Set([
            ...media,
            ...theme.definition.assets.map((asset) => asset.url),
          ]),
        ])
        const mapUrls = (value: unknown): unknown => {
          if (typeof value === "string") {
            return delivered.urls[value] ?? value
          }

          if (Array.isArray(value)) {
            return value.map(mapUrls)
          }

          if (value && typeof value === "object") {
            return Object.fromEntries(
              Object.entries(value).map(([key, item]) => [key, mapUrls(item)]),
            )
          }

          return value
        }
        definition = mapUrls(theme.definition) as ShowThemeDefinition
        Object.assign(presentation, mapUrls(presentation))
        content = mapUrls(content) as NonNullable<typeof content>
        binding.definitionSha256 = hashJson(definition)
      }

      await selection.assertCurrent(p, prepared)
      const frame = fullShowFrameV3Schema.parse({
        frameVersion: 3,
        inventory,
        rendererBuildId: policy.rendererBuildId,
        theme: { ...binding, ...(definition ? { definition } : {}) },
        content,
        presentation,
      })

      if (utf8Bytes(canonicalJson(frame)) > LIMITS.preview) {
        throw new ToolError("PREVIEW_UNAVAILABLE")
      }

      // A second issuer/revision check closes asynchronous asset admission races.
      await selection.assertCurrent(p, prepared)

      return freeze(frame)
    },
  })
}
