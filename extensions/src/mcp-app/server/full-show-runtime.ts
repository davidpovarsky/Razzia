import {
  resolveThemeBackdrop,
  type ResolvedShowTheme,
} from "../../core/show-themes/resolve.ts"
import {
  resolveCardStageAnimations,
  resolveQuestionDecoration,
} from "../../core/card-appearance.ts"
import {
  type RuntimeSnapshot,
  runtimeSnapshotSchema,
} from "../../core/packages/protocol.ts"
import { cinematicOverlayAnimationsArraySchema } from "../../core/cinematic-overlays.ts"
import { packagePreviewScene } from "../../presentation/show-library-preview/package-preview-scene.ts"
import { themeSlotForScene } from "../../presentation/show-themes/scene.ts"
import {
  packageMediaSlots,
  packageDecorationKey,
} from "../../presentation/package-runtime/media-descriptors.ts"
import {
  projectPackageScene,
  projectPackagePresentation,
  packageSceneImageUrls,
  projectPackageClock,
} from "../../presentation/package-runtime/projection.ts"
import { shouldLoopSceneVideo } from "../../presentation/scene-video-playback.ts"
import { projectFullShowAudioV3 } from "./full-show-audio.ts"
import {
  fullShowFrameV3Schema,
  type FullShowFrameV3,
} from "../contracts/full-show-frame.ts"
import {
  fullShowRuntimeContentSchema,
  isFullShowRuntimeImagePath,
  type FullShowRuntimeImage,
  type FullShowRuntimeMedia,
} from "../contracts/runtime-frame.ts"
import { hashJson } from "../contracts/canonical.ts"
import { SHOW_THEME_SLOTS } from "../../core/show-themes/selection.ts"
import type { FullShowInventoryV3 } from "../contracts/full-show-selection.ts"
import type { VerifiedPrincipal } from "./dependencies.ts"
import type { createFullShowSelectionPortV3 } from "./full-show-selection.ts"
import type { FullShowRuntimePolicyV3 } from "./full-show-frame.ts"
import { ToolError } from "./errors.ts"

type HostSource = Awaited<
  ReturnType<ReturnType<typeof createFullShowSelectionPortV3>["getHostSource"]>
>

export async function projectPackageFullShowFrame(input: {
  principal: VerifiedPrincipal
  source: HostSource
  inventory: FullShowInventoryV3
  theme: ResolvedShowTheme
  policy: FullShowRuntimePolicyV3
}): Promise<FullShowFrameV3> {
  const { source, inventory, theme, policy, principal } = input
  const { card, chapter } = source

  if (
    !chapter ||
    !policy.deliver ||
    theme.definition.kind !== "sandboxed-react"
  ) {
    throw new ToolError("PREVIEW_UNAVAILABLE")
  }

  const scene = packagePreviewScene(
    {
      show: { cards: [card] },
      role: inventory.context.role,
      locale: inventory.context.locale,
      clock: {
        epoch: chapter.index + 1,
        sequence: inventory.revision,
        elapsedMs: 0,
        deadlineMs: null,
        paused: false,
      },
    },
    { cardIndex: 0, phase: chapter.kind },
    {
      questionPosition: {
        number: chapter.questionOrdinal ?? 1,
        total: new Set(
          inventory.chapters
            .map((entry) => entry.questionOrdinal)
            .filter((value) => value !== null),
        ).size,
      },
    },
  )
  scene.key = chapter.cardId

  if ("question" in scene) {
    scene.question.key = chapter.cardId
  }

  const slot = themeSlotForScene(scene)
  const backdrop = resolveThemeBackdrop(theme, slot, card.background)
  const decoration = resolveQuestionDecoration({
    questionDecoration:
      card.kind === "quiz" || card.kind === "survey"
        ? card.questionDecoration
        : undefined,
    globalDecoration: source.defaults.questionDecoration,
  })
  const pictureUrls = new Set(packageSceneImageUrls(scene))
  const mediaUrls = new Set<string>()
  const add = (url?: string | null) => {
    if (url) {
      mediaUrls.add(url)
    }
  }

  if ("question" in scene) {
    if (scene.question.questionImage) {
      pictureUrls.add(scene.question.questionImage)
    }

    for (const option of scene.question.options) {
      if (option.image) {
        pictureUrls.add(option.image)
      }
    }
  }

  if (backdrop.url && !backdrop.fill) {
    pictureUrls.add(backdrop.url)
  }

  for (const element of theme.editableElements ?? []) {
    const url =
      element.placement?.imageUrl ??
      theme.definition.assets.find(
        (asset) => asset.id === element.placement?.assetId,
      )?.url

    if (url) {
      pictureUrls.add(url)
    }
  }
  for (const element of Object.values(theme.elements ?? {})) {
    if (element.imageUrl) {
      pictureUrls.add(element.imageUrl)
    }
  }
  for (const id of [
    theme.slots[slot].logoAssetId,
    theme.slots[slot].mediaAssetId,
    theme.slots[slot].overlayAssetId,
  ]) {
    const asset = theme.definition.assets.find((value) => value.id === id)

    if (asset?.kind === "image") {
      pictureUrls.add(asset.url)
    }
  }
  for (const asset of theme.definition.assets) {
    add(asset.url)
  }
  for (const url of pictureUrls) {
    add(url)
  }

  if ((scene.kind === "question" || scene.kind === "voting") && scene.media) {
    add(scene.media.url)
  }

  if (scene.kind === "scene") {
    add(scene.scene.mediaUrl)
    add(scene.scene.lottieUrl)
    for (const overlay of cinematicOverlayAnimationsArraySchema.parse(
      scene.scene.overlayAnimations ?? [],
    )) {
      add(overlay.assetUrl)
    }
  }

  add(decoration.lottieUrl)
  const audio = projectFullShowAudioV3({
    sceneKind: chapter.kind,
    scenePreset: "preset" in card ? card.preset : undefined,
    audio: source.audio,
    cardAudioCues:
      card.kind === "quiz" || card.kind === "survey"
        ? card.audioCues
        : undefined,
    sceneAudio:
      card.kind !== "quiz" && card.kind !== "survey" ? card.audio : undefined,
    theme,
    admitAudio: add,
  })
  const delivered = await policy.deliver(principal, theme.definition, [
    ...mediaUrls,
  ])

  if (!delivered.runtimeUrl) {
    throw new ToolError("PREVIEW_UNAVAILABLE")
  }

  const url = (sourceUrl: string) => {
    const value = delivered.urls[sourceUrl]

    if (!value) {
      throw new ToolError("PREVIEW_UNAVAILABLE")
    }

    return value
  }
  const markers = new Map<string, { url: string; sha256?: string }>()
  const images = Object.fromEntries(
    [...pictureUrls].map((sourceUrl, index) => {
      const marker = `data:image/png;base64,${Buffer.from(
        `mcp-preview-bitmap-${index}`,
      ).toString("base64")}`
      markers.set(marker, {
        url: url(sourceUrl),
        sha256: delivered.sha256?.[sourceUrl],
      })

      return [sourceUrl, marker]
    }),
  )
  const now = Date.now()
  const projected = projectPackageScene({
    scene,
    voteLocked: chapter.kind === "voteLocked",
    serverTime: now,
    paused: false,
    images,
    backgroundUrl: backdrop.url,
    revealStage: chapter.kind === "results" ? "correct" : undefined,
    phaseElapsedMs: 0,
    reducedMotion: inventory.context.reducedMotion,
  })
  const remainingMs =
    (card.kind === "quiz" || card.kind === "survey") &&
    chapter.kind === "voting" &&
    card.timeSeconds > 0
      ? card.timeSeconds * 1000
      : 0
  const snapshot: RuntimeSnapshot = {
    ...projected,
    roomId: "read-only-mcp-preview",
    questionId: chapter.cardId,
    epoch: chapter.index + 1,
    sequence: inventory.revision,
    role: inventory.context.role,
    locale: inventory.context.locale,
    title: projected.title || inventory.title,
    reducedMotion: inventory.context.reducedMotion,
    serverTime: now,
    ...projectPackageClock({
      phase: projected.phase,
      remainingMs,
      deadline: remainingMs ? now + remainingMs : null,
    }),
    paused: false,
    canAnswer: false,
    canResolveStoryTie: false,
    presentation: projectPackagePresentation({
      theme,
      slot,
      scene,
      images,
      background: backdrop,
      editing: false,
      questionDecoration: decoration,
      answerEntranceKey: `${inventory.draftId}:${inventory.revision}:${chapter.cardId}`,
      answerEntranceElapsedMs: 0,
      stageAnimations: resolveCardStageAnimations({
        questionEntrance:
          card.kind === "quiz" || card.kind === "survey"
            ? card.questionEntrance
            : undefined,
        stageAnimations: card.stageAnimations,
        globalStageAnimations: source.defaults.stageAnimations,
      }),
    }),
    mediaSlots: packageMediaSlots({
      theme,
      scene,
      questionDecoration: decoration,
    }),
    labels: { submit: "", waiting: "", results: "" },
  }
  const bindings: FullShowRuntimeImage[] = []
  const removeBitmaps = (value: object, path: Array<string | number> = []) => {
    for (const key of Object.keys(value)) {
      const part = Array.isArray(value) ? Number(key) : key
      const next = [...path, part],
        item: unknown = Reflect.get(value, key)

      const bitmap = typeof item === "string" ? markers.get(item) : undefined

      if (bitmap && isFullShowRuntimeImagePath(next)) {
        bindings.push({ path: next, ...bitmap })
        Reflect.deleteProperty(value, key)
      } else if (item && typeof item === "object") {
        removeBitmaps(item, next)
      }
    }
  }
  removeBitmaps(snapshot)
  const media: FullShowRuntimeMedia[] = []

  if (snapshot.media) {
    if ((scene.kind === "question" || scene.kind === "voting") && scene.media) {
      media.push({
        ...snapshot.media,
        kind: "question",
        sha256: delivered.sha256?.[scene.media.url],
        url: url(scene.media.url),
        alt: scene.question.question,
        ...(card.kind === "quiz" || card.kind === "survey"
          ? { reveal: card.reveal }
          : {}),
      })
    } else if (scene.kind === "scene") {
      const descriptor = scene.scene
      const video = snapshot.media.type === "video"
      const advancesOnMediaEnd =
        descriptor.advance === "onMediaEnd" ||
        (descriptor.advance !== "manual" &&
          descriptor.endBehavior === "advanceNext")
      // Older widgets accept the existing fields only. Project the effective
      // playback behavior into them instead of adding a wire property.
      const endBehavior =
        video && advancesOnMediaEnd
          ? "advanceNext"
          : video && descriptor.endBehavior === "advanceNext"
            ? "holdFrame"
            : descriptor.endBehavior
      const sceneUrls = [
        descriptor.mediaUrl,
        descriptor.lottieUrl,
        ...cinematicOverlayAnimationsArraySchema
          .parse(descriptor.overlayAnimations ?? [])
          .map((overlay) => overlay.assetUrl),
      ].filter((sourceUrl): sourceUrl is string => Boolean(sourceUrl))
      const scenePins = sceneUrls.map((sourceUrl) => [
        sourceUrl,
        delivered.sha256?.[sourceUrl] ?? "",
      ])
      const sceneDigest = scenePins.every(([, digest]) => digest)
        ? hashJson(scenePins)
        : undefined
      media.push({
        ...snapshot.media,
        kind: "scene",
        sha256: sceneDigest,
        scene: {
          mediaUrl: descriptor.mediaUrl ? url(descriptor.mediaUrl) : undefined,
          mediaType: descriptor.mediaType,
          mediaFit: descriptor.mediaFit,
          volume: descriptor.volume,
          loop: video
            ? shouldLoopSceneVideo(descriptor.kind, advancesOnMediaEnd)
            : descriptor.loop,
          muted: descriptor.muted,
          showControls: descriptor.showControls,
          endBehavior,
          lottieUrl: descriptor.lottieUrl
            ? url(descriptor.lottieUrl)
            : undefined,
          lottieFit: descriptor.lottieFit,
          lottieLoop: descriptor.lottieLoop,
          lottieSpeed: descriptor.lottieSpeed,
          overlayAnimations:
            descriptor.overlayAnimations === undefined
              ? undefined
              : cinematicOverlayAnimationsArraySchema
                  .parse(descriptor.overlayAnimations)
                  .map((overlay) => ({
                    ...overlay,
                    assetUrl: url(overlay.assetUrl),
                  })),
        },
      })
    }
  }

  for (const asset of theme.definition.assets) {
    if (asset.kind !== "audio") {
      media.push({
        key: `theme-media:${asset.id}`,
        kind: "asset",
        sha256: delivered.sha256?.[asset.url] ?? asset.sha256,
        type: asset.kind,
        url: url(asset.url),
        fit: "contain",
        alt: asset.id,
      })
    }
  }

  if (
    (scene.kind === "question" || scene.kind === "voting") &&
    decoration.enabled &&
    decoration.preset === "lottie" &&
    decoration.lottieUrl
  ) {
    media.push({
      key: packageDecorationKey(scene),
      kind: "decoration",
      sha256: delivered.sha256?.[decoration.lottieUrl],
      type: "lottie",
      url: url(decoration.lottieUrl),
      fit: "contain",
    })
  }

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
  const frame = {
    frameVersion: 3,
    inventory,
    rendererBuildId: policy.rendererBuildId,
    theme: {
      id: theme.definition.id,
      version: theme.definition.version,
      definition: theme.definition,
      definitionSha256: hashJson(theme.definition),
      rendererId: theme.definition.rendererId,
      audio: {},
      slots: Object.fromEntries(
        SHOW_THEME_SLOTS.map((id) => [id, { variantId: theme.slots[id].id }]),
      ),
    },
    content: fullShowRuntimeContentSchema.parse({
      kind: "runtime",
      runtimeUrl: delivered.runtimeUrl,
      snapshot: runtimeSnapshotSchema.parse(snapshot),
      media,
      images: bindings,
      backgroundFill: backdrop.fill,
    }),
    presentation: {
      answerVisuals: [],
      audio: mapUrls(audio),
      ...(backdrop.url && !backdrop.fill
        ? { background: { url: url(backdrop.url), fit: backdrop.fit } }
        : {}),
    },
  }

  return fullShowFrameV3Schema.parse(JSON.parse(JSON.stringify(frame)))
}
