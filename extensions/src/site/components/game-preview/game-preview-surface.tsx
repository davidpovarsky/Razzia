import { applicationChapterPhase } from "../../../core/show-library/full-show-preview-timeline"
import type { PreviewPhase } from "../../../core/show-library/primitives"
import { requireLibraryValue } from "../../../core/show-library/required"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Play, VolumeX } from "lucide-react"
import { PresentationControls } from "../../../platform-ui"
import { GameViewer } from "../game-viewer/GameViewer"
import { SiteButton } from "../../web/shared/SiteButton"
import {
  canSeekChapter,
  type PreviewSelection,
  type PreviewSnapshot,
} from "./contracts"
import { useGamePreview } from "./use-game-preview"
import { usePreviewActivation } from "./use-preview-activation"
import { quickPreviewChapters, setPreviewSound } from "./quick-preview"
import { PreviewTimeline } from "./preview-timeline"
import { previewNavigation } from "./timeline-input"
import { gamePreviewCss } from "./styles"
import { bindActivePreviewErrorContext } from "../../web/activity/browser-error-metadata"
import type { ApplicationPreviewFrame } from "../../../core/show-library/application-preview-schema"
import type { ShowThemeAudioEvent } from "../../../core/show-themes/selection"
import {
  activityPageKey,
  observeActivity,
} from "../../web/activity/browser-telemetry"

function previewPlaybackState(
  quickRunning: boolean,
  snapshot: PreviewSnapshot,
  pausedState: "start" | "paused",
): "playing" | "start" | "paused" {
  if (quickRunning) {
    return "playing"
  }

  return snapshot.clock.paused ? pausedState : "playing"
}

/** Consumer only. A missing publisher, tenant source or admitted renderer is visible. */
export function GamePreviewSurface({
  selection,
  children,
  onOpen,
  label,
  disabled,
  onActiveChange,
  appearance,
  previewRole = "spectator",
  initialAuthoredKey,
  initialPhase,
  initialScreenId,
  audioAudition,
  dismissOnOutside = true,
  initiallyOpen = false,
  playOnOpen = false,
  inlineTeaser = false,
  onClose,
  quick = false,
  showTrigger = true,
  triggerPlacement = "overlay",
  primaryAction,
}: {
  selection: PreviewSelection
  children: ReactNode
  onOpen?: () => void
  label: string
  disabled?: boolean
  onActiveChange?: (active: boolean) => void
  appearance?: ApplicationPreviewFrame["appearance"]
  previewRole?: ApplicationPreviewFrame["role"]
  initialAuthoredKey?: string
  initialPhase?: PreviewPhase
  initialScreenId?: string
  audioAudition?: {
    label: string
    listen: string
    stop: string
    events: Array<{ id: ShowThemeAudioEvent; label: string }>
  }
  dismissOnOutside?: boolean
  initiallyOpen?: boolean
  /** The editor Play command opens a full readonly rehearsal. */
  playOnOpen?: boolean
  /** Muted hover/hold playback in a gallery tile. A click opens the full viewer. */
  inlineTeaser?: boolean
  onClose?: () => void
  showTrigger?: boolean
  triggerPlacement?: "overlay" | "below"
  quick?: boolean
  primaryAction?: { label: string; onClick: () => void }
}) {
  const root = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<"teaser" | "modal">("modal")
  // Only a hover teaser is transient. A rehearsal owns its playback position
  // across tab changes, even when a click outside the dialog can dismiss it.
  const controller = useGamePreview(
    selection,
    disabled,
    mode === "teaser" && dismissOnOutside,
  )
  const modeRef = useRef(mode)
  const playbackIntent = useRef<"muted" | "sound" | null>(null)
  const soundStarted = useRef(false)
  const openTeaser = () => {
    if (controller.active || !inlineTeaser) {
      return
    }

    modeRef.current = "teaser"
    setMode("teaser")
    playbackIntent.current = "muted"
    controller.open({ focus: false })
  }
  const closeTeaser = () => {
    if (modeRef.current === "teaser") {
      playbackIntent.current = null
      controller.close(false)
    }
  }
  const startPlayback = () => {
    void controller.run(async (s, signal) => {
      if (
        s.source.kind === "published-demo" &&
        !soundStarted.current &&
        s.setSoundEnabled
      ) {
        await s.setSoundEnabled(true, signal)
        signal.throwIfAborted()
        setSoundEnabled(true)
        soundStarted.current = true
      }

      if (s.snapshot().ended) {
        await s.replay(signal)
      } else {
        await s.play(signal)
      }
    })
  }
  const openModal = () => {
    modeRef.current = "modal"
    setMode("modal")
    playbackIntent.current =
      selection.kind === "published-demo" ? "sound" : null
    controller.open()

    if (controller.session && selection.kind === "published-demo") {
      startPlayback()
    }
  }
  const gesture = usePreviewActivation({
    enabled: controller.enabled,
    active: controller.active,
    rootRef: root,
    open: inlineTeaser ? openTeaser : openModal,
    inlineTeaser,
    close: inlineTeaser ? closeTeaser : undefined,
  })
  const { text, active, state } = controller
  const observedActivation = useRef(false)
  useEffect(() => {
    if (!active) {
      observedActivation.current = false

      return
    }

    if (state.status !== "ready" || observedActivation.current) {
      return
    }

    observedActivation.current = true
    observeActivity("editor.previewed", {
      pageKey: activityPageKey(window.location.pathname),
      previewKind: selection.kind === "published-demo" ? "demo" : "owned",
    })
  }, [active, state.status, selection.kind])
  useEffect(() => {
    if (!active || state.status !== "ready") {
      return
    }

    return bindActivePreviewErrorContext(
      selection.kind === "published-demo" ? "demo" : "owned",
    )
  }, [active, state.status, selection.kind])
  const { session } = controller
  const initialSelectionKey = JSON.stringify(selection)
  useEffect(() => {
    if (initiallyOpen && controller.enabled) {
      if (playOnOpen) {
        playbackIntent.current = "sound"
      }

      controller.open()
    }
  }, [
    initiallyOpen,
    playOnOpen,
    initialSelectionKey,
    controller.enabled,
    controller.open,
  ])
  const [soundEnabled, setSoundEnabled] = useState(false)
  const [quickRunning, setQuickRunning] = useState(quick)
  const quickTimer = useRef<number | undefined>(undefined)
  const [auditionEvent, setAuditionEvent] =
    useState<ShowThemeAudioEvent>("opening")
  const canvasIntent = useRef<string | null>(null)
  useEffect(() => {
    setSoundEnabled(false)
    setQuickRunning(quick)
    canvasIntent.current = null
    soundStarted.current = false
  }, [session, quick])
  useEffect(() => {
    if (session) {
      void controller.run(async (s, signal) => {
        signal.throwIfAborted()

        if (appearance && s.setAppearance) {
          await s.setAppearance(appearance, signal)
        }

        signal.throwIfAborted()

        if (s.setRole && s.source.kind === "account-owned") {
          await s.setRole(previewRole, signal)
        }

        signal.throwIfAborted()

        const intent = JSON.stringify([
          initialPhase,
          initialAuthoredKey,
          initialScreenId,
        ])

        if (canvasIntent.current === intent) {
          return
        }

        if (initialPhase === "lobby") {
          await requireLibraryValue(s.previewLobby)(signal)
        } else if (initialAuthoredKey || initialPhase) {
          const chapter = s.chapters.find(
            (item) =>
              (!initialAuthoredKey ||
                item.authoredKey === initialAuthoredKey) &&
              (!initialPhase ||
                applicationChapterPhase(item.phase, previewRole) ===
                  initialPhase),
          )

          if (!chapter) {
            throw new Error("Preview screen unavailable for this authored game")
          }

          await s.seekChapter(chapter.id, signal)
        }

        if (!signal.aborted) {
          canvasIntent.current = intent
          const playback = playbackIntent.current

          if (playback && (s.source.kind === "published-demo" || playOnOpen)) {
            playbackIntent.current = null

            if (s.setSoundEnabled) {
              await s.setSoundEnabled(playback === "sound", signal)
              signal.throwIfAborted()
              setSoundEnabled(playback === "sound")
              soundStarted.current = playback === "sound"
            }

            await s.play(signal)
          }
        }
      })
    }
  }, [
    appearance,
    previewRole,
    initialAuthoredKey,
    initialPhase,
    initialScreenId,
    playOnOpen,
    session,
    controller.run,
  ])
  useEffect(() => {
    onActiveChange?.(active)

    return () => onActiveChange?.(false)
  }, [active, onActiveChange])
  useEffect(() => {
    if (!active || !dismissOnOutside) {
      return
    }

    const outside = (event: PointerEvent) => {
      if (root.current && !event.composedPath().includes(root.current)) {
        controller.close(false)
      }
    }
    window.addEventListener("pointerdown", outside, true)

    return () => window.removeEventListener("pointerdown", outside, true)
  }, [active, controller.close, dismissOnOutside])

  useEffect(() => {
    if (!active || mode !== "teaser" || !root.current) {
      return
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.1) {
          controller.close(false)
        }
      },
      { threshold: [0, 0.1] },
    )
    observer.observe(root.current)
    const hidden = () => {
      if (document.hidden) {
        controller.close(false)
      }
    }
    document.addEventListener("visibilitychange", hidden)

    return () => {
      observer.disconnect()
      document.removeEventListener("visibilitychange", hidden)
    }
  }, [active, mode, controller.close])

  const closePreview = () => {
    playbackIntent.current = null
    controller.close()
  }
  const teaser = inlineTeaser && active && mode === "teaser"
  const wasActive = useRef(false)
  useEffect(() => {
    if (active) {
      wasActive.current = true
    } else if (wasActive.current) {
      wasActive.current = false
      onClose?.()
    }
  }, [active, onClose])

  const snapshot = state.status === "ready" ? state.snapshot : null
  useEffect(() => {
    if (
      !quickRunning ||
      !active ||
      !session ||
      !snapshot ||
      controller.pending ||
      mode === "teaser" ||
      !snapshot.clock.paused
    ) {
      return
    }

    const tour = quickPreviewChapters(session.chapters)
    const currentIndex = session.chapters.findIndex(
      (chapter) => chapter.id === snapshot.chapterId,
    )
    const nextStop = tour.find(
      (chapter) =>
        session.chapters.indexOf(chapter) > currentIndex &&
        canSeekChapter(session, chapter),
    )

    if (!nextStop) {
      setQuickRunning(false)

      return
    }

    const timer = window.setTimeout(
      () =>
        void controller.run((current, signal) =>
          current.seekChapter(nextStop.id, signal),
        ),
      2500,
    )
    quickTimer.current = timer

    return () => {
      window.clearTimeout(timer)

      if (quickTimer.current === timer) {
        quickTimer.current = undefined
      }
    }
  }, [
    quickRunning,
    active,
    session,
    snapshot?.chapterId,
    controller.pending,
    controller.run,
  ])
  const publishedDemo = session?.source.kind === "published-demo"
  const stops = session ? previewNavigation(session).stops : []
  // Previous and Next choose the first useful stop for each authored card.
  const authoredKeys = new Set<string>()
  const cardChapters = stops.filter((chapter) => {
    if (authoredKeys.has(chapter.authoredKey)) {
      return false
    }

    authoredKeys.add(chapter.authoredKey)

    return true
  })
  const selectedChapter =
    snapshot?.screenPhase === "lobby"
      ? undefined
      : session?.chapters.find((chapter) => chapter.id === snapshot?.chapterId)
  const cardIndex = selectedChapter
    ? cardChapters.findIndex(
        (chapter) => chapter.authoredKey === selectedChapter.authoredKey,
      )
    : -1
  const accountRehearsal = session?.source.kind === "account-owned"
  const phaseIndex = selectedChapter
    ? stops.findIndex((chapter) => chapter.id === selectedChapter.id)
    : -1
  let previous: (typeof stops)[number] | undefined = undefined

  if (accountRehearsal) {
    previous = phaseIndex > 0 ? stops[phaseIndex - 1] : undefined
  } else {
    previous = cardIndex > 0 ? cardChapters[cardIndex - 1] : undefined
  }

  const timedVote =
    publishedDemo &&
    selectedChapter?.phase === "voting" &&
    selectedChapter.duration.kind === "known"
  const votingResult = timedVote
    ? stops.find(
        (chapter) =>
          chapter.authoredKey === selectedChapter.authoredKey &&
          chapter.phase === "results",
      )
    : undefined
  let next: (typeof stops)[number] | undefined = undefined

  if (accountRehearsal) {
    next = phaseIndex >= 0 ? stops[phaseIndex + 1] : undefined
  } else {
    next =
      votingResult ?? (cardIndex >= 0 ? cardChapters[cardIndex + 1] : undefined)
  }

  const pausedState =
    publishedDemo &&
    selectedChapter === stops[0] &&
    snapshot?.clock.elapsedMs === 0
      ? "start"
      : "paused"
  const seek = (chapter: typeof previous) => {
    setQuickRunning(false)

    if (session && chapter && canSeekChapter(session, chapter)) {
      void controller.run(async (current, signal) => {
        // Seeking stops the session. Keep paused previews paused while
        // the next question and its artwork are loading.
        const resume =
          current.source.kind === "published-demo" &&
          !current.snapshot().clock.paused
        await current.seekChapter(chapter.id, signal)
        signal.throwIfAborted()

        if (resume) {
          await current.play(signal)
        }
      })
    }
  }

  return (
    <div
      ref={root}
      className="game-preview-surface"
      data-preview-active={active || undefined}
      data-preview-mode={active ? mode : undefined}
      data-inline-teaser={inlineTeaser || undefined}
      data-trigger-placement={triggerPlacement}
      {...gesture}
    >
      <style>{gamePreviewCss}</style>
      <div
        className="game-preview-poster"
        aria-hidden={(active && !teaser) || undefined}
        inert={(active && !teaser) || undefined}
        data-teaser={teaser || undefined}
      >
        {onOpen || (inlineTeaser && controller.enabled) ? (
          <SiteButton
            className="game-preview-cover-action"
            data-preview-cover-action
            onClick={inlineTeaser && controller.enabled ? openModal : onOpen}
            aria-label={label}
          >
            {children}
          </SiteButton>
        ) : (
          <div data-preview-cover-action>{children}</div>
        )}
      </div>
      {controller.enabled && text && showTrigger && (!active || teaser) && (
        <SiteButton
          ref={controller.triggerRef}
          className="game-preview-trigger"
          onClick={openModal}
          aria-label={`${text("preview")}: ${label}`}
        >
          <Play size={16} aria-hidden="true" />
          {text("preview")}
        </SiteButton>
      )}
      {teaser && text && (
        <span className="game-preview-muted" title={text("muted")}>
          <VolumeX size={14} aria-hidden="true" />
          <span>{text("muted")}</span>
        </span>
      )}
      <div
        className="game-preview-overlay"
        data-teaser={teaser || undefined}
        hidden={!active}
      >
        <GameViewer
          title={label}
          status={
            selection.kind === "account-owned" && text
              ? text("preview")
              : undefined
          }
          open={active}
          modal={!teaser}
          embedded={teaser}
          dismissOnOutside={dismissOnOutside}
          busy={state.status === "loading" || controller.pending}
          onClose={closePreview}
          closeRef={controller.closeRef}
          controls={
            text &&
            snapshot && (
              <div
                className="game-preview-bottom"
                data-compact={publishedDemo || undefined}
                data-rehearsal={accountRehearsal || undefined}
              >
                <PresentationControls
                  previous={
                    session?.coverage === "full-show"
                      ? {
                          disabled:
                            controller.pending ||
                            !previous ||
                            !canSeekChapter(session, previous),
                          onClick: () => seek(previous),
                          testId: "game-preview-previous",
                        }
                      : undefined
                  }
                  playback={
                    snapshot.ended
                      ? undefined
                      : {
                          state: previewPlaybackState(
                            quickRunning,
                            snapshot,
                            pausedState,
                          ),
                          disabled:
                            controller.pending ||
                            snapshot.screenPhase === "lobby",
                          onClick: () => {
                            if (quickRunning) {
                              setQuickRunning(false)
                              void controller.run((s) => s.pause())

                              return
                            }

                            if (snapshot.clock.paused) {
                              startPlayback()
                            } else {
                              void controller.run((s) => s.pause())
                            }
                          },
                          testId: "game-preview-play-pause",
                        }
                  }
                  next={
                    session?.coverage === "full-show"
                      ? {
                          disabled:
                            controller.pending ||
                            !next ||
                            !canSeekChapter(session, next),
                          onClick: () => seek(next),
                          state: votingResult ? "endTimer" : "next",
                          testId: "game-preview-next",
                        }
                      : undefined
                  }
                  replay={
                    !publishedDemo || snapshot.ended
                      ? {
                          disabled:
                            controller.pending ||
                            snapshot.screenPhase === "lobby",
                          onClick: () => {
                            setQuickRunning(false)

                            if (publishedDemo) {
                              startPlayback()
                            } else {
                              void controller.run((s, signal) =>
                                s.replay(signal),
                              )
                            }
                          },
                          testId: "game-preview-replay",
                        }
                      : undefined
                  }
                  sound={
                    session?.setSoundEnabled
                      ? {
                          enabled: soundEnabled,
                          disabled: controller.pending,
                          onClick: () =>
                            void controller.run(async (s, signal) => {
                              await setPreviewSound({
                                session: s,
                                enabled: !soundEnabled,
                                signal,
                                quickTour:
                                  quickRunning && active && mode !== "teaser",
                                stopQuickTour: () => {
                                  window.clearTimeout(quickTimer.current)
                                  quickTimer.current = undefined
                                  setQuickRunning(false)
                                },
                              })
                              setSoundEnabled(!soundEnabled)
                              soundStarted.current = true
                            }),
                          testId: "game-preview-sound",
                        }
                      : undefined
                  }
                  reveal={
                    session?.setMediaRevealed &&
                    snapshot.manualImageReveal !== undefined
                      ? {
                          revealed: snapshot.manualImageReveal,
                          disabled: controller.pending,
                          onClick: () =>
                            void controller.run((current, signal) =>
                              requireLibraryValue(current.setMediaRevealed)(
                                !snapshot.manualImageReveal,
                                signal,
                              ),
                            ),
                          testId: "game-preview-reveal",
                        }
                      : undefined
                  }
                />
                <div
                  className="game-preview-timeline-region"
                  onPointerDownCapture={() => setQuickRunning(false)}
                  onKeyDownCapture={() => setQuickRunning(false)}
                >
                  <PreviewTimeline controller={controller} />
                </div>
                {primaryAction && (
                  <SiteButton
                    variant="primary"
                    data-testid="catalogue-play-sample"
                    onClick={() => {
                      controller.close(false)
                      primaryAction.onClick()
                    }}
                  >
                    <Play size={16} aria-hidden="true" />
                    {primaryAction.label}
                  </SiteButton>
                )}
              </div>
            )
          }
          details={
            audioAudition &&
            session?.auditionAudioEvent && (
              <div className="game-preview-audition">
                <label>
                  {audioAudition.label}
                  <select
                    aria-label={audioAudition.label}
                    value={auditionEvent}
                    onChange={(event) =>
                      setAuditionEvent(
                        event.target.value as ShowThemeAudioEvent,
                      )
                    }
                  >
                    {audioAudition.events.map((event) => (
                      <option key={event.id} value={event.id}>
                        {event.label}
                      </option>
                    ))}
                  </select>
                </label>
                <SiteButton
                  disabled={controller.pending}
                  onClick={() =>
                    void controller.run(async (s, signal) => {
                      await requireLibraryValue(s.auditionAudioEvent)(
                        auditionEvent,
                        signal,
                      )
                      setSoundEnabled(true)
                    })
                  }
                >
                  {audioAudition.listen}
                </SiteButton>
                <SiteButton
                  disabled={controller.pending}
                  onClick={() =>
                    void controller.run(async (s, signal) => {
                      await requireLibraryValue(s.auditionAudioEvent)(
                        null,
                        signal,
                      )
                      setSoundEnabled(false)
                    })
                  }
                >
                  {audioAudition.stop}
                </SiteButton>
              </div>
            )
          }
        >
          <div ref={controller.hostRef} className="game-preview-stage" />
          {text && state.status === "loading" && (
            <p className="game-preview-message" role="status">
              {text("loading")}
            </p>
          )}
          {text && state.status === "unavailable" && (
            <div className="game-preview-message" role="status">
              <div>
                {text("unavailable")}
                <br />
                {text(state.reason)}
              </div>
              {state.reason !== "access-denied" && (
                <SiteButton
                  className="btn btn-outline game-preview-retry"
                  onClick={() => controller.retry()}
                >
                  {text("retry")}
                </SiteButton>
              )}
            </div>
          )}
        </GameViewer>
      </div>
    </div>
  )
}
