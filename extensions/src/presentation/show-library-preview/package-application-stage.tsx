import officePortraits from "./office-portraits.json" with { type: "json" }
import {
  packageMediaSlots,
  packageMediaLayers,
} from "../package-runtime/media-slots"
import { useStudioElementSelection } from "./studio-element-selection"
import {
  resolveCardStageAnimations,
  resolveQuestionDecoration,
} from "../../core/card-appearance"
import { NativeQuestionMedia } from "../tadazz-show/native-question-media"
import { PackageNativeSceneMedia } from "../package-runtime/native-scene-media"
import { createPreviewStageContinuity } from "./preview-stage-continuity"
import { type ActiveSceneData } from "../../core/studio-timeline-schema"
import {
  useEffect,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { I18nextProvider } from "react-i18next"
import NativeButton from "../../../../packages/web/src/components/Button"
import type { ApplicationPreviewFrame } from "../../core/show-library/application-preview-schema"
import {
  applicationChapterPhase,
  compileFullShowPreviewTimeline,
} from "../../core/show-library/full-show-preview-timeline"
import { authoredShowToNativeBundleDraft } from "../../core/show-authoring-convert"
import { createShowThemeRegistry } from "../../core/show-themes/registry"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
} from "../../core/show-themes/resolve"
import type { CueId } from "../../core/constants"
import { resolveSequenceTheme } from "../../core/show-themes/sequence"
import { previewRuntimeUrl } from "../../core/show-library/application-package-preview"
import { createDefaultShowTheme } from "../../core/show-themes/selection"
import { AtelierBrush } from "../package-runtime/AtelierBrush"
import { ThemeSandboxHost } from "../package-runtime/ThemeSandboxHost"
import {
  projectPackageClock,
  projectPackageScene,
  projectPackagePresentation,
  packageSceneImageUrls,
} from "../package-runtime/projection"
import {
  packageQuestionContentSupported,
  packageUsesSandboxForPhase,
} from "../package-runtime/question-family"
import type { RuntimeSnapshot } from "../../core/packages/protocol"
import { ShowThemeScope, showThemeStyle } from "../show-themes/context"
import { AudioCuePlayer } from "../audio-cue-player"
import { resolveTadazzAudioPolicy } from "../tadazz-audio-policy"
import { previewNativeLabels } from "./i18n"
import { packagePreviewScene } from "./package-preview-scene"
import { previewRoom } from "./preview-room"
import { drawsOwnRegister } from "../../core/staff-scene-motion"
import { LiveLobbyPlayers } from "../room-join/live-players"
import { packageRevealStage } from "../package-runtime/reveal-clock"
import { PackagePreviewAudioEffects } from "../package-runtime/use-package-reveal"
import { usePackageBackgroundFill } from "../package-runtime/use-package-background-fill"
import { themeSlotForScene } from "../show-themes/scene"
import { smallStageScale } from "./small-stage"

const phaseCues: Partial<Record<RuntimeSnapshot["phase"], CueId>> = {
  question: "showQuestion",
  voting: "answersMusic",
  results: "revealResults",
  leaderboard: "leaderboard",
}

/** The verified native host owns all media, clocks and read-only sample data. */
export function PackageApplicationPreviewStage({
  frame,
  onCommitted,
  onUnavailable,
  renderNative,
  activeSceneData,
  questionPosition,
}: {
  frame: ApplicationPreviewFrame
  activeSceneData?: ActiveSceneData | null
  questionPosition?: { number: number; total: number }
  onCommitted: () => void
  onUnavailable: () => void
  renderNative: (nativeFrame: ApplicationPreviewFrame) => ReactNode
}) {
  const context = frame.packageContext
  const publicPackage = Boolean(
    context && "kind" in context && context.kind === "published-package",
  )
  const editor = useStudioElementSelection()
  const container = useRef<HTMLDivElement>(null)
  const effectiveLocale =
    frame.show.defaults?.presentationLocale ?? frame.locale
  const registry = useMemo(
    () => createShowThemeRegistry(context?.definitions),
    [context?.definitions],
  )
  const chapters = useMemo(
    () => compileFullShowPreviewTimeline(frame.show),
    [frame.show],
  )
  const chapter =
    Number.isSafeInteger(frame.chapterIndex) && frame.chapterIndex >= 0
      ? chapters.at(frame.chapterIndex)
      : undefined
  const card =
    chapter && Number.isSafeInteger(chapter.cardIndex) && chapter.cardIndex >= 0
      ? frame.show.cards.at(chapter.cardIndex)
      : undefined
  const phase =
    frame.stagePhase ??
    applicationChapterPhase(chapter?.phase ?? "question", frame.role)
  const activeSelection = useMemo(
    () =>
      resolveSequenceTheme(
        frame.show.defaults,
        frame.show.cards,
        frame.stagePhase ? -1 : (chapter?.cardIndex ?? -1),
      ),
    [frame.show, frame.stagePhase, chapter?.cardIndex],
  )
  const theme = useMemo(
    () =>
      resolveShowTheme({
        selection: activeSelection,
        scope: frame.stagePhase ? undefined : card?.themeOverrides,
        role: frame.role,
        registry,
      }),
    [activeSelection, frame.stagePhase, card, frame.role, registry],
  )
  const labels = useMemo(
    () => previewNativeLabels(effectiveLocale),
    [effectiveLocale],
  )
  const native = useMemo(
    () => authoredShowToNativeBundleDraft(frame.show, "preview"),
    [frame.show],
  )
  const platformShow = useMemo(
    () => ({
      ...frame.show,
      defaults: { ...frame.show.defaults, showTheme: createDefaultShowTheme() },
      cards: frame.show.cards.map(
        ({ themeOverrides: _scope, themeAssignment: _assignment, ...item }) =>
          item,
      ),
    }),
    [frame.show],
  )
  const callbacks = useRef({ onCommitted, onUnavailable })
  callbacks.current = { onCommitted, onUnavailable }
  const runtimeUrl = previewRuntimeUrl(context, theme.definition)
  const sandbox = theme.definition.kind === "sandboxed-react"
  const unsupportedQuestion =
    !frame.stagePhase &&
    card &&
    (card.kind === "quiz" || card.kind === "survey") &&
    packageQuestionContentSupported({
      questionType: card.questionType,
      mediaType: card.media?.type,
    }) !== true
  const platformSlot =
    sandbox &&
    (unsupportedQuestion ||
      !packageUsesSandboxForPhase(theme.definition.sandbox?.slots, phase))
  const scene =
    chapter && card && native.ok && native.bundleDraft
      ? packagePreviewScene(frame, chapter, {
          activeSceneData,
          questionPosition,
        })
      : null
  const backdrop = scene
    ? resolveThemeBackdrop(
        theme,
        themeSlotForScene(scene),
        frame.stagePhase ? undefined : card?.background,
      )
    : undefined
  const { observeViewport, result: fillImage } = usePackageBackgroundFill(
    sandbox && !platformSlot ? backdrop?.fill : undefined,
    sandbox && !platformSlot,
  )
  const [stageScale, setStageScale] = useState(1)
  const stageResize = useRef<ResizeObserver | null>(null)
  const themeId = theme.definition.id
  const observeContainer = useCallback(
    (node: HTMLDivElement | null) => {
      container.current = node
      observeViewport(node)
      stageResize.current?.disconnect()

      if (!node) {
        return
      }

      const measure = () => {
        setStageScale(
          smallStageScale(themeId, node.clientWidth, node.clientHeight),
        )
      }
      measure()
      stageResize.current = new ResizeObserver(measure)
      stageResize.current.observe(node)
    },
    [observeViewport, themeId],
  )
  const [readyUrl, setReadyUrl] = useState("")
  const office = theme.definition.id === "office-plot-twist-atelier"
  const imagesKey = JSON.stringify([
    ...(card && (card.kind === "quiz" || card.kind === "survey")
      ? [
          ...(card.media?.type === "image" ? [card.media.url] : []),
          ...card.answers.flatMap((answer) =>
            answer.imageUrl ? [answer.imageUrl] : [],
          ),
        ]
      : []),
    ...(scene ? packageSceneImageUrls(scene) : []),
    ...[
      theme.slots[scene ? themeSlotForScene(scene) : "lobby"].logoAssetId,
      theme.slots[scene ? themeSlotForScene(scene) : "lobby"].mediaAssetId,
      theme.slots[scene ? themeSlotForScene(scene) : "lobby"].overlayAssetId,
    ].flatMap((id) => {
      const asset = theme.definition.assets.find(
        (item) => item.id === id && item.kind === "image",
      )

      return asset ? [asset.url] : []
    }),
    ...(theme.editableElements ?? []).flatMap((element) => {
      const url =
        element.placement?.imageUrl ??
        theme.definition.assets.find(
          (asset) => asset.id === element.placement?.assetId,
        )?.url

      return url ? [url] : []
    }),
    ...Object.values(theme.elements ?? {}).flatMap((element) =>
      element.imageUrl ? [element.imageUrl] : [],
    ),
    ...(!backdrop?.fill && backdrop?.url ? [backdrop.url] : []),
  ])
  const [continuity] = useState(() => createPreviewStageContinuity())
  const stageIdentity = continuity.select({
    cardKey:
      !frame.stagePhase &&
      card &&
      (card.kind === "quiz" || card.kind === "survey")
        ? card.key
        : null,
    phase,
    clockEpoch: frame.clock.epoch,
    appearanceRevision: frame.appearanceRevision,
    renderer: runtimeUrl ?? theme.definition.id,
    role: frame.role,
  })
  const [images, setImages] = useState<{
    key: string
    urls: Record<string, string>
  }>({ key: "", urls: {} })
  useLayoutEffect(() => {
    setReadyUrl("")
  }, [runtimeUrl, platformSlot])
  useEffect(() => {
    if (!context || !sandbox || platformSlot) {
      return
    }

    const abort = new AbortController()
    const urls = [...new Set(JSON.parse(imagesKey) as string[])]
    void Promise.all(
      urls.map(async (url) => {
        const asset =
          context.assets.find((entry) => entry.url === url) ??
          (office
            ? officePortraits.find((entry) => entry.url === url)
            : undefined)

        if (!asset || asset.bytes > 5_000_000) {
          throw new Error("Preview image is not admitted")
        }

        const response = await fetch(url, {
          credentials: publicPackage ? "omit" : "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: abort.signal,
        })
        const mime = response.headers.get("Content-Type")?.split(";")[0] ?? ""

        if (
          !response.ok ||
          !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(mime)
        ) {
          throw new Error("Preview image unavailable")
        }

        const bytes = await response.arrayBuffer()

        if (bytes.byteLength !== asset.bytes) {
          throw new Error("Preview image size changed")
        }

        const digest = Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
          (b) => b.toString(16).padStart(2, "0"),
        ).join("")

        if (digest !== asset.sha256) {
          throw new Error("Preview image digest changed")
        }

        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () =>
            typeof reader.result === "string"
              ? resolve(reader.result)
              : reject(new Error("Preview image invalid"))
          reader.onerror = () =>
            reject(reader.error ?? new Error("Preview image read failed"))
          reader.readAsDataURL(new Blob([bytes], { type: mime }))
        })

        return [url, data] as const
      }),
    )
      .then((entries) => {
        if (!abort.signal.aborted) {
          setImages({ key: imagesKey, urls: Object.fromEntries(entries) })
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          callbacks.current.onUnavailable()
        }
      })

    return () => abort.abort()
  }, [context?.assets, imagesKey, sandbox, platformSlot, publicPackage, office])
  useLayoutEffect(() => {
    if (
      !context ||
      !chapter ||
      !card ||
      theme.diagnostics.length ||
      !native.ok ||
      !native.bundleDraft ||
      fillImage.status === "unavailable" ||
      (sandbox &&
        !platformSlot &&
        (!runtimeUrl || !theme.definition.sandbox?.roles.includes(frame.role)))
    ) {
      callbacks.current.onUnavailable()
    } else if (
      fillImage.status !== "pending" &&
      readyUrl === runtimeUrl &&
      (images.key === imagesKey ||
        ((theme.definition.id === "yhs-atelier" ||
          theme.definition.id === "office-plot-twist-atelier") &&
          scene?.kind === "voting"))
    ) {
      callbacks.current.onCommitted()
    }
  }, [
    context,
    chapter,
    card,
    theme,
    native,
    sandbox,
    platformSlot,
    runtimeUrl,
    readyUrl,
    images.key,
    imagesKey,
    scene?.kind,
    frame.role,
    frame.clock.epoch,
    fillImage.status,
  ])

  if (
    !context ||
    !chapter ||
    !card ||
    !scene ||
    !native.ok ||
    !native.bundleDraft ||
    theme.diagnostics.length
  ) {
    return null
  }

  if (!sandbox) {
    return renderNative({ ...frame, locale: effectiveLocale })
  }

  if (platformSlot) {
    const {
      packageContext: _packageContext,
      appearance: _appearance,
      ...nativeFrame
    } = frame

    return renderNative({
      ...nativeFrame,
      show: platformShow,
      locale: effectiveLocale,
    })
  }

  if (fillImage.status === "unavailable") {
    return (
      <div
        ref={observeContainer}
        data-runtime-error={fillImage.reason}
        role="status"
        style={{ width: "100%", height: "100%" }}
      >
        {labels.i18n.t("extensions:packages.runtimeFailed")}
      </div>
    )
  }

  const atelier =
    (theme.definition.id === "yhs-atelier" ||
      theme.definition.id === "office-plot-twist-atelier") &&
    frame.role !== "player"

  // The reading phase has no answer cards. Keep the authenticated display
  // mounted while the next portraits are verified, never reusing old pixels.
  const atelierQuestion =
    atelier && (card.kind === "survey" || card.kind === "quiz")
  const transitionKey = atelierQuestion
    ? "atelier-questions"
    : String(chapter.cardIndex)
  const reading =
    atelierQuestion &&
    ["question", "answerCards", "voting"].includes(phase) &&
    readyUrl === runtimeUrl
  const waitingForImages = images.key !== imagesKey && !reading

  if (
    fillImage.status === "pending" ||
    (atelier && runtimeUrl && waitingForImages)
  ) {
    return (
      <div
        ref={observeContainer}
        data-preview-ready="false"
        data-background-fill-pending={
          fillImage.status === "pending" || undefined
        }
        aria-busy="true"
        style={{ width: "100%", height: "100%", position: "relative" }}
      >
        {atelier && <AtelierBrush />}
      </div>
    )
  }

  if (!runtimeUrl || waitingForImages) {
    return null
  }

  const questionDecoration = resolveQuestionDecoration({
    questionDecoration:
      card.kind === "quiz" || card.kind === "survey"
        ? card.questionDecoration
        : undefined,
    globalDecoration: frame.show.defaults?.questionDecoration,
  })
  const now = Date.now()
  const count = frame.show.cards.filter(
    (item) => item.kind === "quiz" || item.kind === "survey",
  ).length
  const questionNumber = frame.show.cards
    .slice(0, chapter.cardIndex + 1)
    .filter((item) => item.kind === "quiz" || item.kind === "survey").length
  const revealStage =
    phase === "results" && scene.kind === "results"
      ? packageRevealStage({
          elapsedMs: frame.clock.elapsedMs,
          hasCorrectAnswer:
            scene.reveal.mode === "quiz" &&
            (scene.reveal.solutions?.length ?? 0) > 0,
          reducedMotion: frame.reducedMotion,
        })
      : undefined
  const projection = projectPackageScene({
    scene,
    textWhileLoading: atelierQuestion,
    serverTime: now,
    paused: frame.clock.paused,
    voteLocked: phase === "voteLocked",
    images: images.key === imagesKey ? images.urls : {},
    backgroundUrl: backdrop?.url,
    backgroundFillImage:
      fillImage.status === "ready" ? fillImage.image : undefined,
    questionNumber,
    questionCount: count,
    phaseElapsedMs: frame.clock.elapsedMs,
    revealStage,
    reducedMotion: frame.reducedMotion,
    lobby: previewRoom(frame).directory,
    finalLeaderboard:
      card.kind === "leaderboard" &&
      !frame.show.cards
        .slice(chapter.cardIndex + 1)
        .some((item) => item.kind === "leaderboard"),
  })
  const remainingMs =
    frame.clock.deadlineMs === null
      ? 0
      : Math.max(0, frame.clock.deadlineMs - frame.clock.elapsedMs)
  const snapshot: RuntimeSnapshot = {
    ...projection,
    phase,
    title: projection.title || frame.show.title,
    roomId: "read-only-package-preview",
    questionId: frame.stagePhase ? "package-preview-lobby" : card.key,
    epoch: frame.clock.epoch,
    sequence: frame.clock.sequence,
    role: frame.role,
    locale: effectiveLocale,
    reducedMotion: frame.reducedMotion,
    presentation: projectPackagePresentation({
      theme,
      editing: Boolean(editor?.editing),
      questionDecoration,
      scene,
      background: backdrop,
      slot: themeSlotForScene(scene),
      images: images.key === imagesKey ? images.urls : {},
      answerEntranceKey: `${card.key}:${stageIdentity}`,
      answerEntranceElapsedMs: frame.clock.elapsedMs,
      stageAnimations: resolveCardStageAnimations({
        questionEntrance:
          "questionEntrance" in card ? card.questionEntrance : undefined,
        stageAnimations: card.stageAnimations,
        globalStageAnimations: frame.show.defaults?.stageAnimations,
      }),
    }),
    mediaSlots: packageMediaSlots({ theme, scene, questionDecoration }),
    serverTime: now,
    ...projectPackageClock(
      {
        phase,
        deadline: frame.clock.deadlineMs === null ? null : now + remainingMs,
        remainingMs,
      },
      (theme.definition.id === "yhs-atelier" ||
        theme.definition.id === "office-plot-twist-atelier") &&
        scene.kind === "voting"
        ? scene.seconds
        : null,
    ),
    paused: frame.clock.paused,
    canAnswer: false,
    canResolveStoryTie: false,
    labels: {
      submit: labels.i18n.t("game:confirm"),
      waiting: labels.i18n.t("extensions:packages.preview"),
      results: labels.i18n.t("extensions:packages.phases.results"),
    },
  }
  const storyTail =
    (theme.definition.id === "yhs-atelier" ||
      theme.definition.id === "office-plot-twist-atelier") &&
    scene.kind === "scene" &&
    scene.scene.preset === "story-live" &&
    scene.scene.durationMs === 9600
  const audition = frame.audioAudition
  const selectedAudio = audition ? theme.audio[audition.event] : undefined
  const sceneAudio =
    !frame.stagePhase && card.kind !== "quiz" && card.kind !== "survey"
      ? card.audio
      : undefined
  // Undefined follows the normal platform mixer. Null is reserved for an
  // explicitly silent audition; a theme event is never a replacement music bed.
  let showTrack: Parameters<typeof AudioCuePlayer>[0]["showTrack"] = undefined

  if (audition) {
    showTrack =
      selectedAudio?.url && !selectedAudio.silent && frame.role !== "player"
        ? {
            key: `${card.key}:${frame.clock.epoch}:audition:${audition.sequence}`,
            url: selectedAudio.url,
            volume: selectedAudio.volume,
            loop: selectedAudio.loop,
            startedAt: audition.startedAt,
            elapsedMs: Math.max(0, now - audition.startedAt),
            durationMs: 10_000,
          }
        : null
  }

  const audioSceneKind = scene.kind === "scene" ? scene.scene.kind : phase
  const audioPolicy = resolveTadazzAudioPolicy({
    sceneKind: audioSceneKind,
    scenePreset: scene.kind === "scene" ? scene.scene.preset : undefined,
  })

  const previewPackageId = () => {
    if ("kind" in context && context.kind === "published-package") {
      return undefined
    }

    if ("kind" in context) {
      return context.receipts.find(
        (receipt) =>
          receipt.sourceDigest === theme.definition.runtime?.sourceDigest &&
          receipt.buildDigest === theme.definition.runtime.buildDigest,
      )?.uploadId
    }

    return context.uploadId
  }

  const preview = previewRoom(frame)
  const showRoster =
    frame.role !== "player" &&
    phase === "lobby" &&
    !atelier &&
    !drawsOwnRegister(theme.definition) &&
    preview.directory.playerDisplay &&
    preview.directory.playerDisplay !== "hidden"

  return (
    <I18nextProvider i18n={labels.i18n}>
      <ShowThemeScope theme={theme}>
        <div
          ref={observeContainer}
          data-native-application-preview
          data-preview-engine="tadazz-sandbox-stage"
          data-preview-phase={phase}
          data-preview-ready={
            readyUrl === runtimeUrl && (images.key === imagesKey || reading)
          }
          data-preview-theme={theme.definition.id}
          data-preview-question-number={questionNumber}
          data-preview-question-total={count}
          data-preview-package={previewPackageId()}
          data-preview-publication={
            "kind" in context && context.kind === "published-package"
              ? context.publicationDigest
              : undefined
          }
          data-preview-build={theme.definition.runtime?.buildDigest}
          style={{
            ...showThemeStyle(theme),
            position: "relative",
            width: "100%",
            height: showRoster
              ? "calc(100% - var(--tdz-package-lobby-board-height, 170px))"
              : "100%",
            overflow: "hidden",
          }}
        >
          <div
            data-preview-stage-scale={stageScale === 1 ? undefined : stageScale}
            style={
              stageScale === 1
                ? { display: "contents" }
                : {
                    position: "absolute",
                    left: 0,
                    top: 0,
                    width: `${100 / stageScale}%`,
                    height: `${100 / stageScale}%`,
                    transform: `scale(${stageScale})`,
                    transformOrigin: "0 0",
                  }
            }
          >
            <ThemeSandboxHost
              officeCanvas={theme.definition.id === "office-plot-twist-atelier"}
              atelierScene={atelier ? transitionKey : undefined}
              allowPosterCapture
              creatorPreview
              url={runtimeUrl}
              snapshot={snapshot}
              title={frame.show.title}
              onAnswer={() => undefined}
              onSelectElement={(elementId, rect, action) => {
                if (!editor?.editing) {
                  return
                }

                const bounds = container.current?.getBoundingClientRect()
                editor.onSelectElement(
                  elementId,
                  rect && bounds
                    ? {
                        x: bounds.x + rect.x * bounds.width,
                        y: bounds.y + rect.y * bounds.height,
                        width: rect.width * bounds.width,
                        height: rect.height * bounds.height,
                      }
                    : null,
                  action,
                )
              }}
              minimumSnapshotMetadataVersion={
                ["lobby", "opening", "closing"].includes(phase) ||
                Boolean(snapshot.fullShow?.tieCandidates?.length) ||
                snapshot.questionType === "estimation" ||
                snapshot.media?.type === "video" ||
                snapshot.media?.type === "lottie" ||
                snapshot.media?.type === "audio"
                  ? 3
                  : undefined
              }
              trustedMediaSlots={packageMediaLayers({
                theme,
                scene,
                questionDecoration,
                paused: frame.clock.paused,
                elapsedMs: frame.clock.elapsedMs,
              })}
              trustedMedia={
                (scene.kind === "question" || scene.kind === "voting") &&
                scene.media ? (
                  <NativeQuestionMedia
                    media={scene.media}
                    alt={scene.question.question}
                    muted={!frame.soundEnabled || phase === "voting"}
                    controls={false}
                    controlledTimeMs={
                      frame.mediaRevealed &&
                      (card.kind === "quiz" || card.kind === "survey") &&
                      card.reveal?.trigger === "manual"
                        ? card.reveal.durationMs
                        : frame.clock.elapsedMs
                    }
                    controlledPaused={frame.clock.paused}
                    reveal={
                      card.kind === "quiz" || card.kind === "survey"
                        ? card.reveal
                        : undefined
                    }
                    isManuallyRevealed={frame.mediaRevealed}
                    isManager={frame.role === "manager"}
                    reducedMotion={frame.reducedMotion}
                  />
                ) : (
                  <PackageNativeSceneMedia
                    scene={scene}
                    paused={frame.clock.paused}
                    elapsedMs={frame.clock.elapsedMs}
                    soundEnabled={frame.soundEnabled}
                    epoch={frame.clock.epoch}
                    showAutoplayControl={frame.soundEnabled}
                  />
                )
              }
              onReady={() => {
                setReadyUrl(runtimeUrl)
                callbacks.current.onCommitted()
              }}
              onFallback={() => {
                setReadyUrl("")
                callbacks.current.onUnavailable()
              }}
              fallback={
                <p role="status">
                  {labels.i18n.t("extensions:packages.runtimeFailed")}
                </p>
              }
            />
          </div>
          <AudioCuePlayer
            audioContext={frame.audioContext}
            eventOnly={frame.role === "player"}
            stageOwnsReveal
            showTrack={showTrack}
            cueId={phaseCues[phase]}
            cardAudioCues={
              card.kind === "quiz" || card.kind === "survey"
                ? card.audioCues
                : undefined
            }
            sceneAudio={sceneAudio}
            audioExtras={native.bundleDraft.extras.audio}
            gameId="read-only-package-preview"
            activeCardKey={card.key}
            phase={phase}
            epoch={frame.clock.epoch}
            soundtrackSlot={audioPolicy.slot}
            continuityKey={audioPolicy.continuityKey}
            paused={
              (!frame.audioAudition && frame.clock.paused) ||
              !frame.soundEnabled
            }
            autoPlay={frame.soundEnabled}
            showControls
            renderControls={(controls) =>
              controls.blocked && frame.soundEnabled ? (
                <NativeButton
                  type="button"
                  data-testid="preview-unlock-audio"
                  onClick={controls.unlock}
                  style={{
                    position: "absolute",
                    left: 8,
                    bottom: 8,
                    zIndex: 20,
                    padding: "4px 8px",
                  }}
                >
                  {labels.i18n.t("audio.enableSound", { ns: "extensions" })}
                </NativeButton>
              ) : null
            }
          />
          <PackagePreviewAudioEffects
            cardKey={card.key}
            epoch={frame.clock.epoch}
            phase={storyTail ? "story-countdown" : phase}
            remainingMs={
              storyTail
                ? Math.max(0, 5600 - frame.clock.elapsedMs)
                : remainingMs
            }
            elapsedMs={frame.clock.elapsedMs}
            stage={revealStage}
            enabled={
              frame.role !== "player" &&
              frame.soundEnabled &&
              !frame.audioAudition
            }
            paused={frame.clock.paused}
            reducedMotion={frame.reducedMotion}
          />
        </div>
        {showRoster && (
          <div className="tdz-package-lobby-board">
            <LiveLobbyPlayers
              players={preview.directory.roster}
              animate={preview.directory.animateConnections !== false}
              connectedCount={preview.count}
              theme="classic"
              tx={(key, fallback, vars) =>
                labels.i18n.t(`extensions:tadazzShow.${key}`, {
                  defaultValue: fallback,
                  ...vars,
                })
              }
            />
          </div>
        )}
      </ShowThemeScope>
    </I18nextProvider>
  )
}
