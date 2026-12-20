import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useReducedMotion } from "motion/react"
import { useTranslation } from "react-i18next"
import type { ApplicationPreviewFrame } from "../../core/show-library/application-preview-schema"
import {
  resolveSequenceAppearance,
  compositionSelectionKey,
  hasThemeSequence,
} from "../../core/show-themes/sequence"
import { applicationCardThemeScope } from "../../core/show-library/application-composition-pin"
import type { ShowThemeRegistry } from "../../core/show-themes/registry"
import { tadaShowV1Schema } from "../../core/show-authoring-schema"
import type { TimelineItem } from "../../core/studio-timeline-schema"
import type { ScenePresenterProps } from "../scene-presenter"
import { createEditorPreviewSnapshot } from "./editor-preview-snapshot"
const ApplicationPreviewStage = lazy(async () => ({
  default: (await import("./application-preview-stage"))
    .ApplicationPreviewStage,
}))

interface StageProps {
  source: unknown
  enabled?: boolean
  authoredKey: string
  phase: string
  locale: string
  timeline?: readonly TimelineItem[]
  elapsedMs?: number
  deadlineMs?: number | null
  paused?: boolean
  replay?: number
  mediaRevealed?: boolean
  lobbyPreview?: ApplicationPreviewFrame["lobbyPreview"]
  /** Static live thumbnails never own animation, sound or a ticking clock. */
  staticPreview?: boolean
  appearance?: ApplicationPreviewFrame["appearance"]
  appearances?: Record<
    string,
    NonNullable<ApplicationPreviewFrame["appearance"]>
  >
  packageContext?: ApplicationPreviewFrame["packageContext"]
  themeRegistry?: ShowThemeRegistry
  onQuestionCommitted?: (replay: number) => void
  activeSceneData?: ScenePresenterProps["activeSceneData"]
  children: ReactNode
}

class PreviewFailureBoundary extends Component<
  { children: ReactNode; fallback: ReactNode; onFallback?: () => void },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    this.props.onFallback?.()
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function ReadyEditorStage({
  frame,
  fallback,
  questionPosition,
  activeSceneData,
  onQuestionCommitted,
  themeRegistry,
}: {
  frame: ApplicationPreviewFrame
  fallback: ReactNode
  questionPosition?: { number: number; total: number }
  activeSceneData?: ScenePresenterProps["activeSceneData"]
  onQuestionCommitted?: () => void
  themeRegistry?: ShowThemeRegistry
}) {
  const [unavailable, setUnavailable] = useState(false)
  const { t } = useTranslation()

  if (unavailable) {
    return fallback
  }

  return (
    <Suspense
      fallback={
        <div
          data-editor-preview-loading
          role="status"
          className="relative flex h-full min-h-0 w-full flex-1 items-center justify-center text-center"
        >
          {t("common:loading", { lng: frame.locale })}
        </div>
      }
    >
      <ApplicationPreviewStage
        frame={frame}
        themeRegistry={themeRegistry}
        questionPosition={questionPosition}
        activeSceneData={activeSceneData}
        onCommitted={() => onQuestionCommitted?.()}
        onUnavailable={() => {
          setUnavailable(true)
          onQuestionCommitted?.()
        }}
      />
    </Suspense>
  )
}

// Same in-process stage as the full-show preview, supplied by the open editor.
// Only current editor data enters this component; no room or persistence API.
// Incomplete drafts keep the original native presentational fallback visible.
export function LiveEditorStagePreview({
  source,
  enabled = true,
  authoredKey,
  phase,
  locale,
  timeline,
  elapsedMs = 0,
  deadlineMs = null,
  paused = true,
  replay = 0,
  mediaRevealed = false,
  lobbyPreview,
  staticPreview = false,
  appearance: baseAppearance,
  appearances,
  packageContext,
  themeRegistry,
  onQuestionCommitted,
  activeSceneData,
  children,
}: StageProps) {
  const rawSnapshot = useMemo(
    () => createEditorPreviewSnapshot(source, timeline, authoredKey),
    [source, timeline, authoredKey],
  )
  const selectedAppearance = useMemo(() => {
    if (!rawSnapshot) {
      return { appearance: baseAppearance, required: false, mixed: false }
    }

    const { show } = rawSnapshot
    const mixed = hasThemeSequence(show.cards)

    if (!mixed) {
      return {
        appearance: baseAppearance,
        required: Boolean(show.defaults?.showComposition),
        mixed,
      }
    }

    const index = show.cards.findIndex((card) => card.key === authoredKey)
    const pin = resolveSequenceAppearance(
      show.defaults,
      show.cards,
      index,
    ).composition

    return {
      appearance: pin ? appearances?.[compositionSelectionKey(pin)] : undefined,
      required: Boolean(pin),
      mixed,
    }
  }, [rawSnapshot, authoredKey, baseAppearance, appearances])
  const { appearance } = selectedAppearance
  const reducedMotion = useReducedMotion()
  const snapshot = useMemo(() => {
    const currentSnapshot = rawSnapshot

    if (!currentSnapshot || !appearance || selectedAppearance.mixed) {
      return currentSnapshot
    }

    return {
      ...currentSnapshot,
      show: tadaShowV1Schema.parse({
        ...currentSnapshot.show,
        defaults: {
          ...currentSnapshot.show.defaults,
          showTheme: appearance.document.selection,
        },
        cards: currentSnapshot.show.cards.map((card) => {
          const scope = applicationCardThemeScope(
            appearance,
            currentSnapshot.scopeIds?.[card.key] ?? card.key,
            card.themeOverrides,
          )

          return scope ? { ...card, themeOverrides: scope } : card
        }),
      }),
    }
  }, [rawSnapshot, appearance, selectedAppearance.mixed])
  const chapterIndex =
    phase === "lobby" && snapshot?.chapters.length
      ? 0
      : (snapshot?.chapters.findIndex(
          (chapter) =>
            chapter.authoredKey === authoredKey && chapter.phase === phase,
        ) ?? -1)
  const [language] = locale.split("-")
  const selectedLocale = (
    ["en", "fr", "de", "es", "it", "ja", "tr", "vi", "he"].includes(language)
      ? language
      : "en"
  ) as ApplicationPreviewFrame["locale"]
  // Source revision is independent of the playback clock.
  const revision = useMemo(
    () =>
      JSON.stringify([
        snapshot?.show,
        authoredKey,
        selectedLocale,
        replay,
        appearance,
        packageContext,
        staticPreview,
        themeRegistry?.get(
          snapshot?.show.defaults?.showTheme?.id ?? "",
          snapshot?.show.defaults?.showTheme?.version ?? "",
        ),
      ]),
    [
      snapshot,
      authoredKey,
      selectedLocale,
      replay,
      appearance,
      packageContext,
      staticPreview,
      themeRegistry,
    ],
  )
  const usesApplicationStage = Boolean(
    enabled &&
    snapshot &&
    chapterIndex >= 0 &&
    (!selectedAppearance.required || appearance),
  )
  const committedCallback = useRef(onQuestionCommitted)
  committedCallback.current = onQuestionCommitted
  useEffect(() => {
    if (!usesApplicationStage && phase === "question") {
      committedCallback.current?.(replay)
    }
  }, [usesApplicationStage, phase, replay, revision])
  let fallbackReason = "renderer-unavailable"

  if (!snapshot) {
    fallbackReason = "incomplete-draft"
  } else if (selectedAppearance.required && !appearance) {
    fallbackReason = "composition-not-admitted"
  }

  const fallback = (
    <div
      data-editor-preview-fallback
      data-editor-preview-fallback-reason={fallbackReason}
      className="relative flex h-full min-h-0 w-full flex-1 flex-col"
    >
      {children}
    </div>
  )

  if (!enabled) {
    return children
  }

  if (
    !snapshot ||
    chapterIndex < 0 ||
    (selectedAppearance.required && !appearance)
  ) {
    return fallback
  }

  const frame: ApplicationPreviewFrame = {
    show: snapshot.show,
    chapterIndex,
    role: "manager",
    locale: selectedLocale,
    // A stopped editor is a poster, not a freeze of the first (transparent)
    // entrance keyframe. A pause during playback must keep its actual frame.
    reducedMotion:
      staticPreview ||
      Boolean(reducedMotion) ||
      (!lobbyPreview && paused && elapsedMs === 0),
    soundEnabled: false,
    mediaRevealed,
    ...(phase === "lobby" ? { stagePhase: "lobby" as const } : {}),
    ...(lobbyPreview ? { lobbyPreview } : {}),
    appearanceRevision: replay,
    scopeIds: snapshot.scopeIds,
    ...(appearance ? { appearance } : {}),
    ...(packageContext ? { packageContext } : {}),
    clock: {
      epoch: replay,
      sequence: 0,
      elapsedMs,
      deadlineMs,
      paused: staticPreview || paused,
    },
  }

  return (
    <div
      className="relative flex h-full min-h-0 w-full flex-1 flex-col"
      data-editor-preview-renderer="application-native"
      data-editor-preview-static={staticPreview || undefined}
      lang={selectedLocale}
      dir={selectedLocale === "he" ? "rtl" : "ltr"}
    >
      <PreviewFailureBoundary
        key={revision}
        fallback={fallback}
        onFallback={
          phase === "question"
            ? () => committedCallback.current?.(replay)
            : undefined
        }
      >
        <ReadyEditorStage
          frame={frame}
          themeRegistry={themeRegistry}
          fallback={fallback}
          questionPosition={snapshot.questionPosition}
          activeSceneData={activeSceneData}
          onQuestionCommitted={
            phase === "question"
              ? () => committedCallback.current?.(replay)
              : undefined
          }
        />
      </PreviewFailureBoundary>
    </div>
  )
}
