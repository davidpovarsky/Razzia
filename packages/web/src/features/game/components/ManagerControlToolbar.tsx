// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
import { STATUS, type Status } from "@razzia/common/types/game/status"
import {
  readPlatformOpening,
  type ActiveSceneData,
  type ExtensionStateEnvelope,
  type SceneConfig,
  type TimelineItem,
} from "@razzia/extensions/core"
import { formatHistoryItem } from "@razzia/extensions/presentation"
import { useRoomJoin } from "@razzia/extensions/presentation/room-join"
import {
  AlertDialog,
  Button,
  Dialog,
  PlatformScope,
  HostDisplayControls,
  PresentationControls,
  presentationControlText,
  type PresentationControlsProps,
} from "@razzia/extensions/platform-ui"
import HistoryDialog from "@razzia/web/features/game/components/HistoryDialog"
import HostShortcutsDialog from "@razzia/web/features/game/components/HostShortcutsDialog"
import RoomLockButton from "@razzia/web/features/game/components/RoomLockButton"
import { LicenceUpgradeControl } from "@razzia/web/features/manager/billing/LicenceUpgradeControl"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useHostGameCommand } from "./use-host-game-command"
import { isManagedClientMode } from "@razzia/web/lib/managed-client-session"
import { History, ListOrdered, LogOut, SkipForward } from "lucide-react"
import { useCallback, useMemo, useState, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"

/**
 * Determines whether a keyboard shortcut (Space / Enter) should be ignored
 * to avoid hijacking interactive elements, open dialogs, or form controls.
 */
export function shouldIgnoreKeyboardShortcut(
  e: KeyboardEvent,
  isHistoryOpen = false,
  allowAlt = false,
): boolean {
  if (e.ctrlKey || e.metaKey || (!allowAlt && e.altKey) || e.defaultPrevented) {
    return true
  }

  if (isHistoryOpen) {
    return true
  }

  const active =
    (e.target as HTMLElement | null) ??
    (typeof document !== "undefined"
      ? (document.activeElement as HTMLElement | null)
      : null)

  if (active) {
    const tag = active.tagName ? active.tagName.toUpperCase() : ""

    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return true
    }

    if (active.isContentEditable) {
      return true
    }

    if (tag === "BUTTON" || tag === "A") {
      return true
    }

    if (
      active.getAttribute("role") === "button" ||
      active.getAttribute("role") === "link"
    ) {
      return true
    }

    if (
      typeof active.closest === "function" &&
      active.closest(
        "dialog, [role='dialog'], [role='alertdialog'], [data-state='open'], [data-radix-portal]",
      )
    ) {
      return true
    }
  }

  if (typeof document !== "undefined") {
    const openDialogs = document.getElementsByTagName("dialog")

    for (const dialog of openDialogs) {
      if (dialog.hasAttribute("open")) {
        return true
      }
    }
  }

  return false
}

interface Props {
  statusName: Status | null
  extensionState: ExtensionStateEnvelope | null
  questionStates: { current: number; total: number | null } | null
  onExit: () => void
  onStartGame?: () => void
  onAdvanceFallback?: () => void
  joinOnStage?: boolean
  onAdvanceRequest?: () => void
  onPresent?: () => void
  countdown?: { seconds: number; total: number } | null
}

export const ManagerControlToolbar = ({
  statusName,
  extensionState,
  questionStates,
  onExit,
  onStartGame,
  onAdvanceFallback,
  onAdvanceRequest,
  joinOnStage,
  onPresent,
  countdown,
}: Props) => {
  const { t, i18n } = useTranslation()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [jumpOpen, setJumpOpen] = useState(false)
  const [jumpTarget, setJumpTarget] = useState<number>()
  const [restartConfirmOpen, setRestartConfirmOpen] = useState(false)
  const [selectedHistoryIndex, setSelectedHistoryIndex] = useState<
    number | null
  >(null)

  const storedGameId = useManagerStore((state) => state.gameId)
  const gameId = extensionState?.gameId
  const inviteCode = useManagerStore((state) =>
    gameId && state.gameId === gameId ? state.inviteCode : undefined,
  )
  const roomLocked = useManagerStore((state) => state.locked)
  const join = useRoomJoin({
    inviteCode,
    managerLocked: roomLocked,
    envelope: extensionState,
  })
  const commands = useHostGameCommand(gameId)
  const { sendCommand } = commands
  const isPending = commands.isPending || !commands.isConnected
  let feedback: string | null = null

  if (!commands.isConnected) {
    feedback = "commandDisconnected"
  } else if (commands.error === "timeout") {
    feedback = "commandTimeout"
  } else if (commands.error === "rejected") {
    feedback = "commandRejected"
  }

  const [copiedDisplay, setCopiedDisplay] = useState(false)

  const handleOpenDisplay = useCallback(() => {
    if (!gameId || typeof window === "undefined") {
      return
    }

    const mode = isManagedClientMode() ? "?client=1" : ""
    window.open(`/display/${encodeURIComponent(gameId)}${mode}`, "_blank")
  }, [gameId])

  const handleCopyDisplayUrl = useCallback(async () => {
    if (!gameId || typeof window === "undefined") {
      return
    }

    const url = `${window.location.origin}/display/${gameId}`

    try {
      await navigator.clipboard.writeText(url)
      setCopiedDisplay(true)
      setTimeout(() => setCopiedDisplay(false), 2000)
    } catch {
      // Fallback
    }
  }, [gameId])

  const currentQuestionIdx = Math.max(0, (questionStates?.current ?? 1) - 1)
  const isInterlude = extensionState?.phase === "interlude"
  const epoch = extensionState?.epoch
  const phase = extensionState?.phase
  const isScene =
    phase === "scene" ||
    Boolean(
      extensionState?.extras?.activeTimelineStep &&
      (extensionState.extras.activeTimelineStep as { kind?: string }).kind !==
        "question",
    )
  // An authored results scene may replace voting without a second legacy status.
  const isQuestionStage = !isScene && !isInterlude
  const canEndTimer = isQuestionStage && statusName === STATUS.SELECT_ANSWER
  const isPaused = Boolean(extensionState?.pause?.paused)
  const currentStepIndex = (
    extensionState?.extras.activeTimelineStep as
      { stepIndex?: number } | undefined
  )?.stepIndex
  const timeline = extensionState?.extras.timeline as TimelineItem[] | undefined
  const scenes = extensionState?.extras.scenes as
    Record<string, SceneConfig> | undefined
  let questionOrdinal = 0
  const jumpTargets =
    timeline?.flatMap((item, index) => {
      if (item.kind === "question") {
        questionOrdinal += 1
      }

      if (currentStepIndex === undefined || index === currentStepIndex) {
        return []
      }

      const scene =
        item.kind === "question" ? undefined : scenes?.[item.sceneId]

      return [
        {
          index,
          id: item.id,
          reopensQuestion: index < currentStepIndex && item.kind === "question",
          label:
            item.kind === "question"
              ? t("extensions:host.questionNum", { num: questionOrdinal })
              : (scene && "title" in scene && scene.title) ||
                t("extensions:host.slideNum", "Slide {{num}}", {
                  num: index + 1,
                }),
        },
      ]
    }) ?? []
  const selectedJump = jumpTargets.find(({ index }) => index === jumpTarget)

  // 1. End Timer action
  const handleEndTimer = useCallback(() => {
    if (!gameId) {
      return
    }

    sendCommand({
      action: "END_ANSWER_TIMER",
      payload: {
        questionIndex: currentQuestionIdx,
        epoch,
      },
    })
  }, [gameId, currentQuestionIdx, epoch, sendCommand])

  // 2. Next Screen action
  const handlePauseToggle = useCallback(() => {
    if (!gameId) {
      return
    }

    sendCommand({
      action: isPaused ? "RESUME_GAME" : "PAUSE_GAME",
      payload: { epoch },
    })
  }, [epoch, gameId, isPaused, sendCommand])

  const handleNextScreen = useCallback(() => {
    onAdvanceRequest?.()

    if (!gameId) {
      onAdvanceFallback?.()

      return
    }

    if (isInterlude) {
      sendCommand({
        action: "END_OR_SKIP_INTERLUDE",
        payload: {
          reason: "manual",
          epoch,
        },
      })
    } else {
      sendCommand({
        action: "NEXT_SCREEN",
        payload: {
          phase,
          epoch,
        },
      })
    }
  }, [
    gameId,
    onAdvanceFallback,
    onAdvanceRequest,
    isInterlude,
    epoch,
    phase,
    sendCommand,
  ])

  // 2b. Previous Screen action (authoritative one-step back)
  const [reopenConfirmOpen, setReopenConfirmOpen] = useState(false)

  const willReopenQuestion =
    typeof extensionState?.extras?.willReopenQuestion === "boolean"
      ? extensionState.extras.willReopenQuestion
      : isQuestionStage &&
        (statusName === STATUS.SELECT_ANSWER ||
          statusName === STATUS.SHOW_RESPONSES)

  const canPreviousAuthoritative =
    typeof extensionState?.extras?.canPrevious === "boolean"
      ? extensionState.extras.canPrevious
      : currentQuestionIdx > 0 &&
        statusName !== STATUS.SHOW_ROOM &&
        statusName !== STATUS.FINISHED &&
        statusName !== STATUS.SUMMARY

  const isWaitingRoom = statusName === STATUS.SHOW_ROOM
  const isLobby = isWaitingRoom && !isScene && !isInterlude
  const launch = readPlatformOpening(extensionState?.extras.presentationLaunch)
  const isPreLobby = launch?.stage === "standby" || launch?.stage === "opening"
  const isFinished =
    statusName === STATUS.FINISHED || statusName === STATUS.SUMMARY
  const canJump = !isLobby && !isFinished && jumpTargets.length > 0
  const canPrevious = canPreviousAuthoritative && !isLobby && !isFinished

  const previousReason =
    (extensionState?.extras?.previousReason as string | undefined) ??
    (isLobby
      ? t("extensions:host.cannotPreviousLobby", "At start of show")
      : undefined)

  const executePreviousScreen = useCallback(
    (confirmed = false) => {
      if (!gameId || isPending || !canPrevious) {
        return
      }

      sendCommand({
        action: "PREVIOUS_SCREEN",
        payload: {
          phase,
          epoch,
          confirmed,
        },
      })
    },
    [gameId, isPending, canPrevious, phase, epoch, sendCommand],
  )

  const handlePreviousScreen = useCallback(() => {
    if (!gameId || isPending || !canPrevious) {
      return
    }

    if (willReopenQuestion) {
      setReopenConfirmOpen(true)
    } else {
      executePreviousScreen(false)
    }
  }, [
    gameId,
    isPending,
    canPrevious,
    willReopenQuestion,
    executePreviousScreen,
    setReopenConfirmOpen,
  ])

  // 3. Skip Question action
  const handleSkipQuestion = () => {
    if (!gameId) {
      return
    }

    sendCommand({
      action: "SKIP_QUESTION",
      payload: {
        questionIndex: currentQuestionIdx,
        reason: "Host skipped question",
        epoch: extensionState.epoch,
      },
    })
  }

  // 4. View History action
  const handleOpenHistory = () => {
    setHistoryOpen(true)
    const targetIdx = Math.max(0, currentQuestionIdx - 1)
    setSelectedHistoryIndex(targetIdx)

    if (gameId) {
      sendCommand({
        action: "VIEW_HISTORY",
        payload: {
          questionIndex: targetIdx,
          epoch,
        },
      })
    }
  }

  const handleSelectHistoryIndex = (idx: number) => {
    setSelectedHistoryIndex(idx)

    if (gameId) {
      sendCommand({
        action: "VIEW_HISTORY",
        payload: {
          questionIndex: idx,
          epoch,
        },
      })
    }
  }

  const handleCloseHistory = () => {
    setHistoryOpen(false)
    setSelectedHistoryIndex(null)

    if (gameId) {
      sendCommand({
        action: "VIEW_HISTORY",
        payload: {},
      })
    }
  }

  // 5. Replay from checkpoint action
  const handleReplayFromCheckpoint = (index: number) => {
    if (!gameId) {
      return
    }

    sendCommand({
      action: "REPLAY_FROM_CHECKPOINT",
      payload: {
        questionIndex: index,
        confirmed: true,
        epoch: extensionState.epoch,
      },
    })
    setHistoryOpen(false)
    setSelectedHistoryIndex(null)
  }

  // Active viewing history snapshot normalized from backend QuestionResult or HistorySummaryItem
  const viewingHistoryEnvelope = extensionState?.extras.viewingHistory as
    | {
        index: number
        data?: unknown
      }
    | undefined

  const historyItem = useMemo(
    () =>
      viewingHistoryEnvelope?.data &&
      viewingHistoryEnvelope.index === selectedHistoryIndex
        ? formatHistoryItem(
            viewingHistoryEnvelope.data,
            viewingHistoryEnvelope.index,
          )
        : null,
    [viewingHistoryEnvelope, selectedHistoryIndex],
  )

  const canSkipQuestion =
    isQuestionStage &&
    (statusName === STATUS.SHOW_PREPARED ||
      statusName === STATUS.SHOW_QUESTION ||
      statusName === STATUS.SELECT_ANSWER)
  const canRestartQuestion =
    isQuestionStage &&
    !isLobby &&
    !isFinished &&
    (questionStates?.current ?? 0) > 0 &&
    (statusName === STATUS.SHOW_QUESTION ||
      statusName === STATUS.SELECT_ANSWER ||
      statusName === STATUS.SHOW_RESPONSES ||
      phase === "responses")
  const canNextScreen =
    statusName === STATUS.SHOW_RESPONSES ||
    statusName === STATUS.SHOW_LEADERBOARD ||
    isInterlude ||
    isScene
  const canViewHistory = currentQuestionIdx > 0 && !isLobby && !isFinished
  const resolveNextAction = (): PresentationControlsProps["next"] => {
    if (isLobby && onStartGame) {
      return {
        state: launch?.stage === "opening" ? "next" : "start",
        // Enhanced rooms use the same authoritative route as the keyboard;
        // retain the native callback only for a genuinely legacy surface.
        onClick: gameId ? handleNextScreen : onStartGame,
        disabled: isPending,
      }
    }

    if (canEndTimer) {
      return {
        state: "endTimer",
        onClick: handleEndTimer,
        disabled: isPending,
        testId: "host-end-timer-btn",
      }
    }

    if (canNextScreen) {
      return {
        onClick: handleNextScreen,
        disabled: isPending,
        testId: "host-next-screen-btn",
        progress:
          countdown && countdown.total > 0
            ? 1 - countdown.seconds / countdown.total
            : undefined,
      }
    }

    return undefined
  }

  const nextAction = resolveNextAction()
  const reserveQuestionActions = canSkipQuestion || canRestartQuestion
  const presentationLocale = i18n.resolvedLanguage ?? i18n.language
  const actionLabelStyles = {
    "--tds-host-next-label": JSON.stringify(
      presentationControlText(presentationLocale, "next"),
    ),
    "--tds-host-end-timer-label": JSON.stringify(
      presentationControlText(presentationLocale, "endTimer"),
    ),
    "--tds-host-pause-label": JSON.stringify(
      presentationControlText(presentationLocale, "pause"),
    ),
    "--tds-host-resume-label": JSON.stringify(
      presentationControlText(presentationLocale, "resume"),
    ),
  } as CSSProperties

  return (
    <PlatformScope
      context="platform.host"
      className="tds-host-toolbar font-display relative z-50 box-border flex w-full max-w-full shrink-0 flex-col items-stretch gap-2 px-3 py-2"
      data-testid="manager-control-toolbar"
      data-host-lobby={isLobby ? "true" : "false"}
      data-host-next-available={nextAction ? "true" : "false"}
      data-host-skip-available={canSkipQuestion ? "true" : "false"}
      style={actionLabelStyles}
      onFocusCapture={(event) => {
        const { currentTarget: toolbar, target } = event

        if (
          toolbar.scrollWidth > toolbar.clientWidth &&
          target instanceof HTMLElement &&
          toolbar.contains(target)
        ) {
          // Native focus can leave a partially visible control clipped at a row edge.
          target.scrollIntoView({
            block: "nearest",
            inline: "nearest",
            behavior: "instant",
          })
        }
      }}
    >
      <div className="tds-host-toolbar-tie-actions">
        {(
          extensionState?.extras.activeSceneData as ActiveSceneData | undefined
        )?.fullShow?.tieCandidates?.map((option) => (
          <Button
            size="sm"
            key={option.answerIndex}
            data-testid={`host-resolve-tie-${option.answerIndex}`}
            disabled={isPending || option.answerIndex === undefined}
            onClick={() => {
              if (option.answerIndex === undefined || !extensionState) {
                return
              }

              sendCommand({
                action: "RESOLVE_STORY_TIE",
                payload: {
                  answerIndex: option.answerIndex,
                  epoch: extensionState.epoch,
                },
              })
            }}
          >
            {option.label}
          </Button>
        ))}
      </div>
      {/* Session controls occupy a separate band from phase-dependent actions. */}
      <div className="tds-host-toolbar-session-band">
        <div className="tds-host-toolbar-session-controls flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          {questionStates && !isLobby && !isFinished && (
            <div
              className="flex shrink-0 items-center rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 text-sm font-bold text-white shadow-md backdrop-blur-md sm:px-4 sm:py-2 sm:text-base md:text-lg"
              data-testid="host-question-counter"
            >
              {`${questionStates.current} / ${questionStates.total}`}
            </div>
          )}

          {isLobby && !isPreLobby && (
            <RoomLockButton className="hover:bg-accent shrink-0 rounded-lg bg-white px-3 py-2 font-semibold text-black shadow-md" />
          )}

          {!joinOnStage && isWaitingRoom && !isPreLobby && !join.pending && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 text-sm font-semibold text-white">
              {join.dialNumber && (
                <span>
                  {t("extensions:roster.phoneLabel")}{" "}
                  <bdi dir="ltr">{join.dialNumber}</bdi>
                </span>
              )}
              {join.showPin && (
                <span>
                  {t("game:gamePinLabel")}{" "}
                  <bdi dir="ltr" data-testid="host-room-pin">
                    {join.displayPin}
                  </bdi>
                </span>
              )}
            </div>
          )}

          {!isFinished &&
            !isManagedClientMode() &&
            (gameId || storedGameId) && (
              <LicenceUpgradeControl
                key={gameId ?? storedGameId}
                gameId={gameId ?? storedGameId ?? undefined}
              />
            )}

          <HostDisplayControls
            gameId={gameId}
            onOpen={handleOpenDisplay}
            onCopy={handleCopyDisplayUrl}
            copied={copiedDisplay}
            onPresent={onPresent}
          />

          {currentStepIndex !== undefined && canJump && (
            <Dialog
              title={t("extensions:host.jumpToSlide", "Jump to slide")}
              description={
                selectedJump?.reopensQuestion
                  ? t(
                      "extensions:host.jumpToEarlierQuestionConfirm",
                      "Jumping ends any vote still open. This question opens again and its previous answers and score are cleared. Other questions’ scores are kept.",
                    )
                  : t(
                      "extensions:host.jumpToSlideConfirm",
                      "Jumping ends any vote still open. Scores already earned are kept.",
                    )
              }
              open={jumpOpen}
              onOpenChange={(open) => {
                setJumpOpen(open)
                setJumpTarget(undefined)
              }}
              trigger={
                <Button
                  size="sm"
                  disabled={isPending || isPaused}
                  data-testid="host-jump-to-slide"
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/20 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <ListOrdered className="size-4 shrink-0" aria-hidden="true" />
                  {t("extensions:host.jumpToSlide", "Jump to slide")}
                </Button>
              }
            >
              <form
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault()

                  if (epoch === undefined || isPaused || !selectedJump) {
                    return
                  }

                  if (
                    sendCommand({
                      action: "JUMP_TIMELINE",
                      payload: {
                        stepIndex: selectedJump.index,
                        fromIndex: currentStepIndex,
                        epoch,
                      },
                    })
                  ) {
                    setJumpOpen(false)
                  }
                }}
              >
                <select
                  aria-label={t("extensions:host.jumpToSlide", "Jump to slide")}
                  data-testid="host-jump-target"
                  className="bg-background text-foreground rounded-lg border px-3 py-2"
                  value={jumpTarget ?? ""}
                  onChange={(event) =>
                    setJumpTarget(Number(event.currentTarget.value))
                  }
                >
                  <option value="" disabled>
                    {t("extensions:host.chooseSlide", "Choose a slide")}
                  </option>
                  {jumpTargets.map(({ id, index, label }) => (
                    <option key={id} value={index}>
                      {index + 1}. {label}
                    </option>
                  ))}
                </select>
                <Button
                  type="submit"
                  className="justify-self-end"
                  disabled={isPending || isPaused || !selectedJump}
                >
                  {t("extensions:host.jumpToSlide", "Jump to slide")}
                </Button>
              </form>
            </Dialog>
          )}

          {feedback && (
            <span
              role="status"
              aria-live="polite"
              data-testid="host-command-feedback"
              className="max-w-64 shrink-0 truncate rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950"
              title={t(`extensions:host.${feedback}`)}
            >
              {t(`extensions:host.${feedback}`)}
            </span>
          )}

          {/* Exit Button with confirmation when game in progress */}
          {isLobby || isFinished ? (
            <Button
              size="sm"
              onClick={onExit}
              className="hover:bg-accent flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-sm font-bold text-black shadow-md sm:px-4 sm:py-2 sm:text-base"
              data-testid="host-exit-btn"
            >
              <LogOut className="size-4 shrink-0" />
              <span>{t("common:exit")}</span>
            </Button>
          ) : (
            <AlertDialog
              trigger={
                <Button
                  size="sm"
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/30 px-3 py-1.5 text-sm font-bold text-white shadow-md backdrop-blur-md hover:bg-white/40 sm:px-4 sm:py-2 sm:text-base"
                  data-testid="host-exit-btn"
                >
                  <LogOut className="size-4 shrink-0" />
                  <span>{t("common:exit")}</span>
                </Button>
              }
              title={t("extensions:host.exitConfirmTitle")}
              description={t("extensions:host.exitConfirmDesc")}
              confirmLabel={t("common:exit")}
              onConfirm={onExit}
            />
          )}

          {/* Confirmation for authoritative previous-screen navigation. */}
          {gameId && !isPreLobby && (
            <>
              <AlertDialog
                open={reopenConfirmOpen}
                onOpenChange={setReopenConfirmOpen}
                title={
                  canEndTimer
                    ? t(
                        "extensions:host.cancelActiveVoteConfirmTitle",
                        "Cancel Active Vote",
                      )
                    : t("extensions:host.reopenConfirmTitle", "Reopen Question")
                }
                description={
                  canEndTimer
                    ? t(
                        "extensions:host.cancelActiveVoteConfirmDesc",
                        "Navigating back will cancel the current voting round and discard submitted answers. Continue?",
                      )
                    : t(
                        "extensions:host.reopenConfirmDesc",
                        "Going back will reopen this question, discard its previous votes, and replace its score. Continue?",
                      )
                }
                confirmLabel={t(
                  "extensions:host.reopenConfirmButton",
                  "Continue",
                )}
                confirmTestId="confirm-reopen-question-btn"
                onConfirm={() => {
                  setReopenConfirmOpen(false)
                  executePreviousScreen(true)
                }}
              />
            </>
          )}
        </div>
        <HostShortcutsDialog compact />
      </div>

      {/* Keep the same control line during question, voting and results. */}
      <div className="tds-host-toolbar-actions" data-testid="host-action-band">
        <div className="tds-host-toolbar-action-content">
          {canRestartQuestion && (
            <AlertDialog
              open={restartConfirmOpen}
              onOpenChange={setRestartConfirmOpen}
              title={t("extensions:host.restartQuestion")}
              description={t("extensions:host.restartQuestionDesc")}
              confirmLabel={t("extensions:host.restartQuestion")}
              confirmTestId="confirm-restart-question-btn"
              returnFocusTo='[data-testid="host-restart-question-btn"]'
              onConfirm={() =>
                sendCommand({
                  action: "REPLAY_FROM_CHECKPOINT",
                  payload: {
                    questionIndex: currentQuestionIdx,
                    epoch,
                    confirmed: true,
                  },
                })
              }
            />
          )}

          {/* History button (retained separately on the right) */}
          {canViewHistory && (
            <Button
              size="sm"
              onClick={handleOpenHistory}
              disabled={isPending}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/20 px-3 py-1.5 text-xs font-semibold text-white shadow-md backdrop-blur-md hover:bg-white/30 sm:px-3.5 sm:py-2 sm:text-sm"
              data-testid="host-history-btn"
            >
              <History className="size-4 shrink-0" />
              <span>{t("extensions:host.history", "History")}</span>
            </Button>
          )}

          {/* Retain the unavailable Skip footprint while showing results. */}
          {reserveQuestionActions && (
            <AlertDialog
              trigger={
                <Button
                  size="sm"
                  disabled={isPending || !canSkipQuestion}
                  aria-hidden={canSkipQuestion ? undefined : true}
                  className="tds-host-skip-action flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/20 px-3 py-1.5 text-xs font-semibold text-white shadow-md backdrop-blur-md hover:bg-white/30 sm:px-3.5 sm:py-2 sm:text-sm"
                  data-testid={
                    canSkipQuestion ? "host-skip-question-btn" : undefined
                  }
                >
                  <SkipForward className="size-4 shrink-0" />
                  <span>{t("extensions:host.skipQuestion")}</span>
                </Button>
              }
              title={t("extensions:host.skipQuestionConfirmTitle")}
              description={t("extensions:host.skipQuestionConfirmDesc")}
              confirmLabel={t("extensions:host.skipQuestion")}
              onConfirm={handleSkipQuestion}
            />
          )}

          <PresentationControls
            previous={
              gameId && !isLobby && !isPreLobby
                ? {
                    onClick: handlePreviousScreen,
                    disabled: !canPrevious || isPending,
                    description: !canPrevious
                      ? previousReason ||
                        t(
                          "extensions:host.cannotPrevious",
                          "Cannot navigate to previous screen",
                        )
                      : undefined,
                    testId: "host-previous-screen-btn",
                  }
                : undefined
            }
            playback={
              launch?.stage === "opening" ||
              launch?.stage === "closing" ||
              (!isLobby && !isFinished)
                ? {
                    state: isPaused ? "paused" : "playing",
                    onClick: handlePauseToggle,
                    disabled: isPending,
                    testId: "host-pause-resume-btn",
                  }
                : undefined
            }
            next={
              nextAction ??
              (reserveQuestionActions
                ? { onClick: handleNextScreen, disabled: true }
                : undefined)
            }
            replay={
              canRestartQuestion
                ? {
                    question: true,
                    onClick: () => setRestartConfirmOpen(true),
                    disabled: isPending,
                    testId: "host-restart-question-btn",
                  }
                : undefined
            }
          />
        </div>
      </div>

      {/* History Viewer Modal */}
      <HistoryDialog
        open={historyOpen}
        onClose={handleCloseHistory}
        currentQuestionIdx={currentQuestionIdx}
        selectedHistoryIndex={selectedHistoryIndex}
        onSelectHistoryIndex={handleSelectHistoryIndex}
        historyItem={historyItem}
        onReplayFromCheckpoint={handleReplayFromCheckpoint}
      />
    </PlatformScope>
  )
}

export default ManagerControlToolbar
