/* oxlint-disable typescript/no-non-null-assertion -- The trusted immutable document creates the root before the SDK loads. */
import { restoreNativeCspConfiguration } from "../show-library-preview/renderer-csp-admission"
import { useEffect, useMemo, useState, type ComponentType } from "react"
import { createRoot } from "react-dom/client"
import {
  parentMessageSchema,
  type RuntimeSnapshot,
} from "../../core/packages/protocol"
import {
  ThemeSDKProvider,
  type ThemeSDK,
  type ThemeMediaRect,
  type ThemeRuntime,
  type ThemeElementAction,
} from "./sdk-context"
import { ThemeRuntimeBoundary } from "./sdk-components"
import { isResizeObserverNotice } from "./runtime-error"
import "../legacy-effects.css"
import "@fontsource-variable/rubik/index.css"

restoreNativeCspConfiguration()

export type { ThemeSDK, ThemeMediaRect } from "./sdk-context"

export {
  useThemeSDK,
  useThemeSnapshot,
  useThemeElement,
  useAnswerSelection,
} from "./sdk-public"

export {
  ThemeStage,
  ThemeBackground,
  ThemeElement,
  ThemeDecorations,
  StoryTieChoices,
  QuestionTitle,
  AnswerCard,
  AnswerBadge,
  AnswerContent,
  AnswerButton,
  SubmitButton,
  EstimationInput,
  ResultMeter,
  ResultFill,
  Leaderboard,
  Timer,
  RoomJoin,
  ThemeMedia,
  ThemeQuestionDecoration,
  ThemeMotion,
} from "./sdk-components"

export { useThemeAnimation, type ThemeAnimationOptions } from "./sdk-motion"

export {
  ANSWER_ENTRANCE_LIBRARY,
  ANSWER_ENTRANCE_PRESETS,
} from "../../core/answer-entrances"

export { themeControlLabels } from "./sdk-labels"

export { STAGE_ANIMATION_PRESETS } from "../../core/stage-animation-presets"

/** Versioned presentation API. All gameplay and media authority stays with the host. */
export function mount(
  Theme: ComponentType<ThemeSDK>,
  embeddedAssets: Record<string, string> = {},
) {
  let channel = "",
    sequence = 0,
    parentSequence = 0,
    epoch = 0
  let update: ((snapshot: RuntimeSnapshot) => void) | null = null
  let latest: RuntimeSnapshot | null = null
  let assets: Record<string, string> = embeddedAssets
  let disposed = false
  const send = (value: Record<string, unknown>) => {
    if (disposed || !channel) {
      return
    }

    sequence += 1
    window.parent.postMessage(
      {
        v: 1,
        channel,
        roomId: latest?.roomId ?? "",
        questionId: latest?.questionId ?? "",
        role: latest?.role ?? "spectator",
        sequence,
        epoch,
        ...value,
      },
      "*",
    )
  }
  const asset = (id: string) => {
    if (!Object.hasOwn(assets, id)) {
      throw new Error("Unknown package asset")
    }

    return assets[id]
  }
  const selectElement = (
    elementId: string,
    rect?: ThemeMediaRect | null,
    action?: ThemeElementAction,
  ) => send({ type: "ELEMENT_SELECT", elementId, rect, action })
  const mediaLayouts = new Map<string, ThemeMediaRect | null>()
  let mediaFlush: ReturnType<typeof setTimeout> | undefined = undefined
  const reportMediaLayout = (mediaKey: string, rect: ThemeMediaRect | null) => {
    if (disposed || (!mediaLayouts.has(mediaKey) && mediaLayouts.size >= 258)) {
      return
    }

    mediaLayouts.set(mediaKey, rect)

    if (mediaFlush !== undefined) {
      return
    }

    mediaFlush = setTimeout(() => {
      mediaFlush = undefined
      const layouts = Array.from(mediaLayouts, ([pendingKey, pendingRect]) => ({
        mediaKey: pendingKey,
        rect: pendingRect,
      }))
      mediaLayouts.clear()

      if (layouts.length) {
        send({ type: "MEDIA_LAYOUT_BATCH", layouts })
      }
    }, 100)
  }
  function Root() {
    const [snapshot, setSnapshot] = useState<RuntimeSnapshot | null>(latest)
    useEffect(() => {
      update = setSnapshot

      if (latest) {
        setSnapshot(latest)
      }

      return () => {
        update = null
      }
    }, [])
    const runtime = useMemo<ThemeRuntime | null>(
      () =>
        snapshot
          ? {
              snapshot,
              asset,
              reportMediaLayout,
              selectElement,
              submitAnswer: (optionIds) => {
                if (
                  snapshot.role !== "player" ||
                  snapshot.phase !== "voting" ||
                  !snapshot.canAnswer ||
                  snapshot.paused ||
                  snapshot.questionType === "estimation" ||
                  !optionIds.length ||
                  new Set(optionIds).size !== optionIds.length ||
                  (snapshot.questionType === "single" &&
                    optionIds.length !== 1) ||
                  !optionIds.every((id) =>
                    snapshot.answers.some((answer) => answer.id === id),
                  )
                ) {
                  return
                }

                send({
                  type: "ANSWER_INTENT",
                  questionId: snapshot.questionId,
                  optionIds,
                })
              },
              submitEstimation: (value) => {
                const config = snapshot.estimation

                if (
                  snapshot.role !== "player" ||
                  snapshot.phase !== "voting" ||
                  !snapshot.canAnswer ||
                  snapshot.paused ||
                  snapshot.questionType !== "estimation" ||
                  !config ||
                  !Number.isFinite(value) ||
                  value < config.min ||
                  value > config.max
                ) {
                  return
                }

                send({
                  type: "ESTIMATION_ANSWER_INTENT",
                  questionId: snapshot.questionId,
                  value,
                })
              },
              resolveStoryTie: (candidateIndex) => {
                const candidate =
                  snapshot.fullShow?.tieCandidates?.[candidateIndex]

                if (
                  !snapshot.canResolveStoryTie ||
                  snapshot.role !== "manager" ||
                  snapshot.phase !== "interlude" ||
                  snapshot.paused ||
                  !Number.isSafeInteger(candidateIndex) ||
                  candidateIndex < 0 ||
                  candidateIndex > 63 ||
                  (snapshot.fullShow?.tieResolvedIndex ?? null) !== null ||
                  candidate?.answerIndex === undefined
                ) {
                  return
                }

                send({ type: "STORY_TIE_INTENT", candidateIndex })
              },
              openJoinLink: () => {
                if (snapshot.joinUrl) {
                  send({ type: "JOIN_INTENT" })
                }
              },
              requestAudioCue: (cueId) =>
                send({ type: "AUDIO_CUE_REQUEST", cueId }),
            }
          : null,
      [snapshot],
    )

    if (!runtime) {
      return null
    }

    return (
      <ThemeSDKProvider runtime={runtime}>
        <ThemeRuntimeBoundary>
          <Theme {...runtime} />
        </ThemeRuntimeBoundary>
      </ThemeSDKProvider>
    )
  }
  const root = createRoot(document.getElementById("root")!, {
    onUncaughtError: () =>
      send({ type: "RUNTIME_ERROR", code: "RENDER_FAILED" }),
  })
  const onError = () => send({ type: "RUNTIME_ERROR", code: "RENDER_FAILED" })
  const onWindowError = (event: ErrorEvent) => {
    if (isResizeObserverNotice(event)) {
      return
    }

    onError()
  }
  const dispose = () => {
    if (disposed) {
      return
    }

    disposed = true
    clearInterval(health)

    if (mediaFlush !== undefined) {
      clearTimeout(mediaFlush)
    }

    mediaLayouts.clear()
    window.removeEventListener("message", onMessage)
    window.removeEventListener("error", onWindowError)
    window.removeEventListener("unhandledrejection", onError)
    window.removeEventListener("pagehide", dispose)
    root.unmount()
  }
  const onMessage = (event: MessageEvent) => {
    if (event.source !== window.parent || disposed) {
      return
    }

    const parsed = parentMessageSchema.safeParse(event.data)

    if (!parsed.success) {
      return
    }

    const value = parsed.data

    if (value.type === "BOOTSTRAP" && !channel) {
      ;({ channel } = value)
    }

    if (
      value.channel !== channel ||
      value.sequence <= parentSequence ||
      value.epoch < epoch
    ) {
      return
    }

    ;({ sequence: parentSequence, epoch } = value)

    if (value.type === "DISPOSE") {
      dispose()

      return
    }

    if (value.type === "BOOTSTRAP") {
      assets = { ...embeddedAssets, ...value.assetMap }
      latest = value.snapshot
      send({ type: "READY", runtimeApi: 1 })
      // Additive negotiation preserves already installed strict v0/v1/v2 bundles.
      send({ type: "RUNTIME_CAPABILITIES", snapshotMetadataVersion: 1 })
      send({ type: "RUNTIME_CAPABILITIES", snapshotMetadataVersion: 2 })
      send({ type: "RUNTIME_CAPABILITIES", snapshotMetadataVersion: 3 })
    }

    latest = value.snapshot
    update?.(value.snapshot)
  }
  root.render(<Root />)
  window.addEventListener("message", onMessage)
  window.addEventListener("error", onWindowError)
  window.addEventListener("unhandledrejection", onError)
  const health = setInterval(() => send({ type: "RENDER_HEALTH" }), 1000)
  window.addEventListener("pagehide", dispose, { once: true })

  return dispose
}
