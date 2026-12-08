import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"
import { usePackageBackgroundFill } from "../../presentation/package-runtime/use-package-background-fill.ts"
import NativeButton from "../../../../packages/web/src/components/Button"
import type { RuntimeSnapshot } from "../../core/packages/protocol.ts"
import { ThemeSandboxHost } from "../../presentation/package-runtime/ThemeSandboxHost.tsx"
import { PackagePreviewAudioEffects } from "../../presentation/package-runtime/use-package-reveal.ts"
import { NativeQuestionMedia } from "../../presentation/tadazz-show/native-question-media.tsx"
import { CinematicLayerStack } from "../../presentation/cinematic-layer-stack.tsx"
import { LottiePlayer } from "../../presentation/lottie-player.tsx"
import { observeQuestionPresentation } from "../../presentation/question-lead-in.ts"
import { RESULT_PERCENTAGE_MS } from "../../presentation/reveal-timeline.ts"
import { themeControlLabels } from "../../presentation/package-runtime/sdk-labels.ts"
import type { FullShowFrameV3 } from "../contracts/full-show-frame.ts"
import type { FullShowRuntimeMedia } from "../contracts/runtime-frame.ts"
import {
  hydrateFullShowRuntimeImages,
  reuseFullShowRuntimeImages,
} from "../client/full-show-runtime-images.ts"
import { retainFullShowRuntimeMedia } from "../client/full-show-runtime-media.ts"
import { fullShowRuntimeSnapshot } from "../client/full-show-runtime-snapshot.ts"
import type {
  FullShowPlaybackSnapshot,
  FullShowQuestionPresentation,
} from "../client/full-show-playback.ts"
import type { FullShowDemoLabels } from "./full-show-demo-question.tsx"

type RuntimeContent = Extract<FullShowFrameV3["content"], { kind: "runtime" }>

function RuntimeMedia({
  media,
  snapshot,
  elapsedMs,
  paused,
  soundEnabled,
  onUnavailable,
}: {
  media: FullShowRuntimeMedia
  snapshot: RuntimeSnapshot
  elapsedMs: number
  paused: boolean
  soundEnabled: boolean
  onUnavailable: () => void
}) {
  const { t } = useTranslation()
  const [manualStartedAt, setManualStartedAt] = useState<number | null>(null)

  if (media.scene) {
    return (
      <CinematicLayerStack
        {...media.scene}
        sceneId={media.key}
        sceneKind={
          snapshot.phase === "opening" || snapshot.phase === "closing"
            ? snapshot.phase
            : "media"
        }
        epoch={snapshot.epoch}
        mediaUrl={media.scene.mediaUrl ?? media.url}
        mediaType={
          media.scene.mediaType ??
          (media.type === "lottie" ? undefined : media.type)
        }
        mediaFit={media.fit}
        muted={!soundEnabled || media.scene.muted === true}
        controlledPaused={paused}
        controlledTimeMs={elapsedMs}
        showAutoplayControl={false}
      />
    )
  }

  if (!media.url) {
    return null
  }

  if (media.type === "lottie") {
    return (
      <LottiePlayer
        src={media.url}
        loop
        paused={paused}
        seekTimeMs={elapsedMs}
        fit={media.fit}
        className="h-full w-full"
        onError={onUnavailable}
      />
    )
  }

  const manual = media.reveal?.trigger === "manual"

  return (
    <>
      <NativeQuestionMedia
        media={{ type: media.type, url: media.url }}
        alt={media.alt ?? ""}
        muted={media.kind === "asset" || !soundEnabled}
        controls={media.kind === "question"}
        controlledPaused={paused}
        controlledTimeMs={
          manual && manualStartedAt !== null
            ? Math.max(0, elapsedMs - manualStartedAt)
            : elapsedMs
        }
        reveal={media.reveal}
        currentEpoch={snapshot.epoch}
        reducedMotion={snapshot.reducedMotion}
        isManager={snapshot.role === "manager"}
        isManuallyRevealed={manualStartedAt !== null}
      />
      {manual && manualStartedAt === null && snapshot.role === "manager" && (
        <NativeButton
          type="button"
          className="ux-editor-secondary"
          classNameContent="contents"
          style={{ position: "absolute", bottom: 8, insetInlineEnd: 8 }}
          onClick={() => setManualStartedAt(elapsedMs)}
        >
          {t("extensions:visuals.triggerButton")}
        </NativeButton>
      )}
    </>
  )
}

function RuntimeDemoControls({
  snapshot,
  target,
  onReveal,
  labels,
}: {
  snapshot: RuntimeSnapshot
  target?: HTMLDivElement | null
  onReveal?: () => void
  labels?: FullShowDemoLabels
}) {
  const [selected, setSelected] = useState<string[]>([])
  const [estimate, setEstimate] = useState<number | null>(null)
  const control = themeControlLabels(snapshot.locale, snapshot.presentationCopy)
  const choosing =
    snapshot.phase === "answerCards" || snapshot.phase === "voting"
  const results =
    snapshot.phase === "results" || snapshot.phase === "personalResult"
  const question = [
    "question",
    "answerCards",
    "voting",
    "voteLocked",
    "results",
    "personalResult",
  ].includes(snapshot.phase)

  if (!target || !onReveal || !labels || !question) {
    return null
  }

  const numeric = snapshot.questionType === "estimation" && snapshot.estimation
  const correctIds = snapshot.answers
    .filter((answer) => answer.correct)
    .map((answer) => answer.id)
  const hasCorrect = snapshot.revealStage === "correct" && correctIds.length > 0
  const correct =
    hasCorrect &&
    selected.length === correctIds.length &&
    selected.every((id) => correctIds.includes(id))
  const answerKind = correct ? "correct" : "incorrect"
  const answerLabel = correct ? labels.correct : labels.incorrect
  const kind = hasCorrect ? answerKind : "survey"
  const resultLabel = hasCorrect ? answerLabel : labels.survey
  const selectedIndex = selected.length
    ? snapshot.answers.findIndex((answer) => answer.id === selected[0])
    : -1

  return createPortal(
    <div
      className="widget-toolbar"
      data-testid="full-show-demo-controls"
      data-demo-selected-index={selectedIndex < 0 ? "" : selectedIndex}
      data-demo-question={snapshot.questionId}
    >
      <span data-testid="full-show-demo-selection" aria-live="polite">
        {selectedIndex < 0 ? labels.choose : labels.selected(selectedIndex + 1)}
      </span>
      {choosing &&
        (numeric ? (
          <input
            type={numeric.inputMode === "slider" ? "range" : "number"}
            min={numeric.min}
            max={numeric.max}
            step={numeric.step}
            aria-label={control.estimate}
            value={
              estimate ?? (numeric.inputMode === "slider" ? numeric.min : "")
            }
            onChange={(event) => {
              const value = event.currentTarget.valueAsNumber
              setEstimate(
                Number.isFinite(value) &&
                  value >= numeric.min &&
                  value <= numeric.max
                  ? value
                  : null,
              )
            }}
          />
        ) : (
          snapshot.answers.map((answer, index) => (
            <NativeButton
              key={answer.id}
              type="button"
              className="ux-editor-secondary"
              classNameContent="contents"
              aria-pressed={selected.includes(answer.id)}
              onClick={() =>
                setSelected((previous) => {
                  const toggled = previous.includes(answer.id)
                    ? previous.filter((id) => id !== answer.id)
                    : [...previous, answer.id]

                  return snapshot.questionType === "multi"
                    ? toggled
                    : [answer.id]
                })
              }
            >
              {index + 1}
            </NativeButton>
          ))
        ))}
      {results &&
        (snapshot.phaseElapsedMs ?? 0) >= RESULT_PERCENTAGE_MS &&
        (selected.length > 0 || estimate !== null) && (
          <span
            data-testid="full-show-demo-result"
            data-demo-result={kind}
            aria-live="polite"
          >
            {numeric && snapshot.estimationResult?.target !== undefined
              ? new Intl.NumberFormat(snapshot.locale).format(
                  snapshot.estimationResult.target,
                )
              : resultLabel}
          </span>
        )}
      {!results && (
        <NativeButton
          className="ux-editor-secondary"
          classNameContent="contents"
          data-control-source="razzia"
          type="button"
          data-testid="full-show-demo-reveal"
          disabled={
            !choosing ||
            (numeric
              ? estimate === null
              : snapshot.answers.length > 0 && !selected.length)
          }
          onClick={onReveal}
        >
          {labels.reveal}
        </NativeButton>
      )}
    </div>,
    target,
  )
}

/** The uploaded renderer is isolated; its media, clock, sound and demo controls stay with the host. */
export function FullShowRuntimeStageV3({
  input,
  playback,
  onQuestionPresented,
  onUnavailable,
  soundEnabled,
  controlsTarget,
  onReveal,
  labels,
}: {
  input: FullShowFrameV3
  playback: FullShowPlaybackSnapshot
  onQuestionPresented: (presentation: FullShowQuestionPresentation) => void
  onUnavailable: () => void
  soundEnabled: boolean
  controlsTarget?: HTMLDivElement | null
  onReveal?: () => void
  labels?: FullShowDemoLabels
}) {
  const { content } = input

  if (content.kind !== "runtime") {
    throw new Error("full-show:runtime-required")
  }

  const root = useRef<HTMLDivElement>(null)
  const { observeViewport, result: fill } = usePackageBackgroundFill(
    content.backgroundFill,
    true,
  )
  const observeRoot = useCallback(
    (node: HTMLDivElement | null) => {
      root.current = node
      observeViewport(node)
    },
    [observeViewport],
  )
  useEffect(() => {
    if (fill.status === "unavailable") {
      onUnavailable()
    }
  }, [fill.status, onUnavailable])
  // Refreshing a tool receipt within this question must not reload its live document.
  const url = useRef(content.runtimeUrl)
  const [ready, setReady] = useState(false)
  const onReady = useCallback(() => setReady(true), [])
  const settled = useRef(playback.userPaused)

  if (playback.questionPresentation && playback.userPaused) {
    settled.current = true
  }

  const [prepared, setPrepared] = useState<{
    content: RuntimeContent
    snapshot: RuntimeSnapshot
  } | null>(() =>
    content.images.length ? null : { content, snapshot: content.snapshot },
  )
  const previousImages = useRef<typeof prepared>(prepared)
  previousImages.current = prepared
  const previousMedia = useRef<FullShowRuntimeMedia[]>([])
  const mediaEntries = useMemo(() => {
    const entries = retainFullShowRuntimeMedia(
      previousMedia.current,
      content.media,
    )
    previousMedia.current = entries

    return entries
  }, [content.media])
  useEffect(() => {
    const controller = new AbortController()

    if (!content.images.length) {
      setPrepared({ content, snapshot: content.snapshot })

      return () => controller.abort()
    }

    void hydrateFullShowRuntimeImages(content.snapshot, content.images, {
      signal: controller.signal,
      fetchImage: fetch,
      previous: previousImages.current
        ? {
            snapshot: previousImages.current.snapshot,
            bindings: previousImages.current.content.images,
          }
        : undefined,
    })
      .then((snapshot) => {
        if (!controller.signal.aborted) {
          setPrepared({ content, snapshot })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          onUnavailable()
        }
      })

    return () => controller.abort()
  }, [content, onUnavailable])
  // New public phase state is immediate; bitmap downloads cannot consume visible voting time.
  const source = useMemo(() => {
    if (!prepared) {
      return null
    }

    if (prepared.content === content) {
      return prepared.snapshot
    }

    try {
      return reuseFullShowRuntimeImages(content.snapshot, content.images, {
        snapshot: prepared.snapshot,
        bindings: prepared.content.images,
      }).snapshot
    } catch {
      return null
    }
  }, [prepared, content])
  const snapshot = useMemo(
    () =>
      source && fill.status !== "pending" && fill.status !== "unavailable"
        ? fullShowRuntimeSnapshot(
            input,
            fill.status === "ready"
              ? { ...source, backgroundImage: fill.image }
              : source,
            { playback, settled: settled.current },
          )
        : null,
    [input, source, playback, fill],
  )
  useLayoutEffect(() => {
    const presentation = playback.questionPresentation

    if (
      !ready ||
      !root.current ||
      prepared?.content !== content ||
      snapshot?.phase !== "question" ||
      !presentation ||
      presentation.questionId !== snapshot.questionId ||
      presentation.draftId !== input.inventory.draftId ||
      presentation.revision !== input.inventory.revision ||
      presentation.epoch !== playback.clock.epoch
    ) {
      return
    }

    return observeQuestionPresentation(
      root.current,
      () => onQuestionPresented(presentation),
      { packageReady: true },
    )
  }, [
    ready,
    prepared,
    content,
    snapshot?.phase,
    snapshot?.questionId,
    input.inventory.draftId,
    input.inventory.revision,
    playback.questionPresentation,
    playback.clock.epoch,
    onQuestionPresented,
  ])
  const layers = useMemo(
    () =>
      snapshot
        ? Object.fromEntries(
            mediaEntries.map((media) => [
              media.key,
              <RuntimeMedia
                key={media.key}
                media={media}
                snapshot={snapshot}
                elapsedMs={playback.clock.elapsedMs}
                paused={playback.clock.paused}
                soundEnabled={soundEnabled}
                onUnavailable={onUnavailable}
              />,
            ]),
          )
        : {},
    [
      snapshot,
      mediaEntries,
      playback.clock.elapsedMs,
      playback.clock.paused,
      soundEnabled,
      onUnavailable,
    ],
  )

  return (
    <div
      ref={observeRoot}
      data-testid="full-show-runtime-stage"
      style={{ position: "relative", width: "100%", height: "100%" }}
    >
      {snapshot ? (
        <>
          <ThemeSandboxHost
            url={url.current}
            title={snapshot.title}
            snapshot={snapshot}
            themeDefinition={input.theme.definition}
            minimumSnapshotMetadataVersion={3}
            onReady={onReady}
            onFallback={onUnavailable}
            onAnswer={() => undefined}
            onEstimation={() => undefined}
            trustedMedia={
              snapshot.media ? layers[snapshot.media.key] : undefined
            }
            trustedMediaSlots={layers}
            fallback={<div data-testid="full-show-runtime-unavailable" />}
          />
          <RuntimeDemoControls
            snapshot={snapshot}
            target={controlsTarget}
            onReveal={onReveal}
            labels={labels}
          />
          <PackagePreviewAudioEffects
            cardKey={`${input.inventory.draftId}:${snapshot.questionId}:${
              playback.audioEpoch
            }`}
            epoch={playback.clock.epoch}
            phase={snapshot.phase}
            remainingMs={snapshot.remainingMs}
            elapsedMs={playback.clock.elapsedMs}
            stage={snapshot.revealStage}
            enabled={soundEnabled}
            paused={playback.clock.paused}
            reducedMotion={snapshot.reducedMotion}
          />
        </>
      ) : (
        <div data-testid="full-show-runtime-loading" aria-busy="true" />
      )}
    </div>
  )
}
