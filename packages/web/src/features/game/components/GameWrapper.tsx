import { hostFooterCount } from "./tadazz-show/host-footer-count"
import { useRoomJoin } from "@razzia/extensions/presentation/room-join"
import { RoomFooter } from "./tadazz-show/RoomJoinLine"
import { readPublicLobbyDirectory } from "./tadazz-show/lobby-directory"
import { useTadazzRawStatus } from "./tadazz-show/raw-status-context"
import { PlayerAnswerProvider } from "./player-answer-provider"
import { NativePublicContent } from "./tadazz-show/NativePublicContent"
import {
  NativeGameFrame,
  NativeGameSurface,
} from "./tadazz-show/NativeGameLayout"
import {
  LegacyStageBackdrops,
  LegacyStageAudio,
  PlayerTeamBadge,
} from "./tadazz-show/legacy-stage-elements"
import { useGameExtensionConnection } from "./tadazz-show/use-game-extension-connection"
import { useLegacyPresentation } from "./tadazz-show/use-legacy-presentation"
import { EVENTS, QUIZZ_MODES } from "@razzia/common/constants"
import {
  STATUS,
  type Status,
  type StatusDataMap,
} from "@razzia/common/types/game/status"
import {
  EXTENSION_EVENTS,
  RAZZIA_THEME_ID,
  readPlatformOpening,
  usesAtelierLaunch,
  isOriginalThemeId,
  showsJoinScreenLogo,
} from "@razzia/extensions/core"
import { PlatformGameOpening } from "./PlatformGameOpening"
import { PlatformGameClosing } from "./PlatformGameClosing"
import {
  AudioPreferencesScope,
  ShowThemeRenderer,
  useResolvedShowTheme,
  ExtensionStageContent,
  createScenePresenterLabels,
  isTadazzShowActive,
  ViewportBackdropLayer,
  NativeCompositionBoundary,
  useNativeCompositionResolution,
} from "@razzia/extensions/presentation"
import Button from "@razzia/web/components/Button"
import {
  HostAudioControls,
  HostControlBar,
  HostFooter,
  IconButton,
} from "@razzia/extensions/platform-ui"
import GameBackground from "@razzia/web/components/GameBackground"
import Loader from "@razzia/web/components/Loader"
import Tooltip from "@razzia/web/components/Tooltip"
import { HostLiveRoomControls } from "./HostLiveRoomControls"
import {
  useHostPresentation,
  useHostPresentationCommands,
} from "@razzia/web/features/game/components/host-presentation-controller"
import ManagerControlToolbar from "@razzia/web/features/game/components/ManagerControlToolbar"
import RoomLockButton from "@razzia/web/features/game/components/RoomLockButton"
import { SHOW_THEME_ADAPTERS } from "@razzia/web/features/game/components/tadazz-show/show-theme-adapters"
import { TadazzMotionStage } from "@razzia/web/features/game/components/TadazzMotionStage"
import { ExtensionStateProvider } from "@razzia/web/features/game/contexts/extension-state-context"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import {
  ViewRoleContext,
  type ViewRole,
} from "@razzia/web/features/game/contexts/view-role-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import { MANAGER_SKIP_BTN } from "@razzia/web/features/game/utils/constants"
import type { Status as GameStatus } from "@razzia/web/features/game/utils/createStatus"
import { useFullscreen } from "@razzia/web/hooks/useFullscreen"
import clsx from "clsx"
import { Maximize, Minimize } from "lucide-react"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PropsWithChildren,
  type ReactNode,
  type RefObject,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
type Props = PropsWithChildren & {
  statusName: Status | undefined
  onNext?: () => void
  onBack?: () => void
  manager?: boolean
  viewRole?: ViewRole
  /** Route identity stays available while the player/manager stores hydrate. */
  roomId?: string
}
const GameWrapperView = ({
  children,
  statusName,
  onNext,
  onBack,
  manager,
  viewRole,
  roomId,
  presentationRootRef,
}: Props & {
  presentationRootRef: RefObject<HTMLDivElement | null>
}) => {
  const effectiveRole: ViewRole = manager ? "manager" : (viewRole ?? "player")
  const { isConnected } = useSocket()
  const { player, gameMode, gameId: playerGameId } = usePlayerStore()
  const { status, gameId, inviteCode, locked, hostPresence } = useManagerStore()
  const { questionStates, setQuestionStates } = useQuestionStore()
  const { isFullscreen, toggle: toggleFullscreen } = useFullscreen()
  const { t } = useTranslation()
  const [skippedStatus, setSkippedStatus] =
    useState<GameStatus<StatusDataMap> | null>(null)
  const [totalPlayers, setTotalPlayers] = useState<number | null>(null)
  const [countdown, setCountdown] = useState<{
    seconds: number
    total: number
  } | null>(null)
  const { socket, clientId } = useSocket()
  const { extensionState, roomMediaReady } = useGameExtensionConnection(
    manager,
    roomId,
  )
  const theme = useResolvedShowTheme(extensionState, effectiveRole)
  const composition = useNativeCompositionResolution(
    extensionState,
    effectiveRole,
    statusName,
  )
  const rootComponent =
    composition.kind === "ready"
      ? composition.template.nodes.find(
          (node) => node.nodeId === composition.template.rootNodeId,
        )?.component.id
      : undefined
  const renderers: Partial<
    Record<string, "razzia-native-stage" | "tadazz-classic-stage">
  > = {
    "native.original-stage": "razzia-native-stage",
    "native.cinematic-stage": "tadazz-classic-stage",
  }
  const originalFamily =
    theme.definition.rendererId === "tadazz-original-stage" &&
    isOriginalThemeId(theme.definition.id)
  const forcedRenderer = originalFamily
    ? "tadazz-original-stage"
    : renderers[rootComponent ?? ""]
  // The host and audience share one theme stage. Fullscreen only hides chrome;
  // it must never switch renderer, lobby content or the active audio owner.
  // Player input stays on its dedicated responsive surface.
  const cinematicSurface =
    effectiveRole !== "player" ||
    Boolean(theme.definition.runtime) ||
    forcedRenderer === "tadazz-classic-stage" ||
    (originalFamily && rootComponent === "native.cinematic-stage")
  const usesTadazzCanvas =
    originalFamily ||
    forcedRenderer === "tadazz-classic-stage" ||
    (forcedRenderer !== "razzia-native-stage" &&
      isTadazzShowActive(extensionState))
  const usesCinematicStage = cinematicSurface && usesTadazzCanvas

  const nativeAudience = !usesCinematicStage && effectiveRole !== "player"
  const nativeLobby =
    extensionState?.gameId === roomId
      ? readPublicLobbyDirectory(extensionState?.extras.lobbyFullShow)
      : undefined
  const nativeFooter =
    nativeAudience &&
    nativeLobby?.showConnectionStrip !== false &&
    Boolean(statusName) &&
    statusName !== STATUS.SHOW_ROOM &&
    statusName !== STATUS.FINISHED
  const raw = useTadazzRawStatus()
  const publicCode =
    raw?.name === STATUS.SHOW_ROOM && typeof raw.data.inviteCode === "string"
      ? raw.data.inviteCode
      : undefined
  const [invite, setInvite] = useState<{ room: string; code: string }>()
  useEffect(() => {
    if (nativeAudience && !manager && roomId && publicCode) {
      setInvite({ room: roomId, code: publicCode })
    } else if (!nativeAudience || manager || statusName === STATUS.SHOW_ROOM) {
      setInvite(undefined)
    }
  }, [nativeAudience, manager, roomId, publicCode, statusName])
  const ownRoom = manager && gameId === roomId
  const projectorCode =
    !manager && invite?.room === roomId ? invite?.code : undefined
  const nativeCode = ownRoom ? inviteCode : projectorCode
  const nativeJoin = useRoomJoin({
    inviteCode: nativeFooter ? nativeCode : undefined,
    managerLocked: ownRoom ? locked : undefined,
    role: manager ? "manager" : "spectator",
    envelope:
      nativeFooter && extensionState?.gameId === roomId
        ? extensionState
        : undefined,
    directory: !extensionState ? { joinMode: "web-only" } : undefined,
  })
  const counts =
    extensionState?.gameId === roomId
      ? (extensionState?.extras.participation as
          { connected: number; answered: number } | undefined)
      : undefined

  // The game route owns its canvas across the separate product opening and
  // theme stage. A child renderer leaving must not clear the active canvas.
  useLayoutEffect(() => {
    if (!usesTadazzCanvas) {
      return
    }

    const root = document.documentElement
    const { body } = document
    const previousRootBackground = root.style.background
    const previousBodyBackground = body.style.background
    root.style.background = theme.definition.tokens.background
    body.style.background = theme.definition.tokens.background

    return () => {
      root.style.background = previousRootBackground
      body.style.background = previousBodyBackground
    }
  }, [usesTadazzCanvas, theme.definition.tokens.background])
  const isEnhancedQuiz = Boolean(extensionState?.gameId)
  const {
    isPresenting: isHostPresentingConfirmed,
    isPending: isHostPresentationPending,
    error: presentationError,
    enter: enterHostPresentation,
    exit: exitHostPresentation,
  } = useHostPresentation(Boolean(manager && isEnhancedQuiz))
  const isHostPresenting =
    isHostPresentingConfirmed || isHostPresentationPending
  useHostPresentationCommands({
    enabled: Boolean(manager && isEnhancedQuiz),
    statusName,
    extensionState,
    currentQuestion: questionStates?.current ?? 0,
    onExit: () => {
      if (isHostPresenting) {
        exitHostPresentation()
      }
    },
    onAdvanceFallback: onNext,
  })
  useEffect(() => {
    if (presentationError) {
      toast.error(
        t(
          "extensions:host.presentationFullscreenError",
          "Fullscreen presentation could not be started.",
        ),
      )
    }
  }, [presentationError, t])
  const beginHostPresentation = () => {
    void enterHostPresentation(presentationRootRef.current)
  }
  const next = statusName ? MANAGER_SKIP_BTN[statusName] : null
  const isDisabled = skippedStatus !== null && skippedStatus === status
  const handleNext = () => {
    setSkippedStatus(status)
    onNext?.()
  }
  const renderHeader = () => {
    if (manager && !isEnhancedQuiz) {
      return (
        <div className="flex w-full justify-between p-4">
          {questionStates && (
            <div className="flex items-center rounded-md bg-white p-2 px-4 text-lg font-bold text-black">
              {`${questionStates.current} / ${questionStates.total}`}
            </div>
          )}

          {onBack && (
            <Button
              onClick={onBack}
              className="hover:bg-accent bg-white px-4 text-black"
            >
              {t("common:exit")}
            </Button>
          )}

          {next && (
            <div className="ml-auto flex gap-2">
              {statusName === STATUS.SHOW_ROOM && (
                <RoomLockButton className="hover:bg-accent rounded-lg bg-white px-3 text-black" />
              )}

              <Button
                className={clsx(
                  "hover:bg-accent relative overflow-hidden bg-white px-4 text-black",
                  {
                    "pointer-events-none": isDisabled,
                  },
                )}
                onClick={handleNext}
              >
                {countdown && (
                  <span
                    className="bg-primary/40 absolute inset-y-0 left-0"
                    style={{
                      animation: `progressBar ${countdown.total}s linear forwards`,
                    }}
                  />
                )}

                <span className="relative">{t(next)}</span>
              </Button>
            </div>
          )}
        </div>
      )
    }

    if (manager && isEnhancedQuiz) {
      return (
        <ManagerControlToolbar
          statusName={statusName ?? null}
          extensionState={extensionState}
          questionStates={questionStates}
          onExit={onBack ?? defaultExit}
          onStartGame={statusName === STATUS.SHOW_ROOM ? onNext : undefined}
          onAdvanceFallback={onNext}
          onPresent={beginHostPresentation}
          countdown={countdown}
        />
      )
    }

    return (
      <div className="flex w-full justify-between p-4">
        {questionStates && (
          <div className="flex items-center rounded-md bg-white p-2 px-4 text-lg font-bold text-black">
            {`${questionStates.current} / ${questionStates.total}`}
          </div>
        )}
      </div>
    )
  }
  useEvent(EVENTS.GAME.UPDATE_QUESTION, ({ current, total }) => {
    setQuestionStates({
      current,
      total,
    })
  })
  useEvent(EVENTS.GAME.TOTAL_PLAYERS, (total) => {
    setTotalPlayers(total)
  })
  useEvent(EVENTS.MANAGER.AUTO_ADVANCE, (state) => {
    setCountdown((current) => {
      if (state === null) {
        return null
      }

      return current ?? state
    })
  })
  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message) => {
    toast.error(t(message))
    console.log(t(message))
    setSkippedStatus(null)
  })
  const defaultExit = () => undefined
  const {
    currentSceneObj,
    effectiveBackground,
    showCustomCardBackground,
    setCardBgErrorUrl,
    tadazzBackdrop,
    setTadazzImageUnavailable,
    activePhaseCueId,
    hasCompetingMediaAudio,
    activeCardKey,
    motionEnabled,
    sceneKind,
    motionScene,
  } = useLegacyPresentation({
    extensionState,
    manager,
    effectiveRole,
    statusName,
    status,
    questionStates,
  })
  const renderStageContent = () => (
    <ExtensionStateProvider value={extensionState}>
      <ViewRoleContext.Provider value={effectiveRole}>
        <ExtensionStageContent
          extensionState={extensionState}
          openingPlaceholder={Boolean(
            motionEnabled && sceneKind === "opening" && motionScene,
          )}
          tadazzEnabled={
            tadazzBackdrop.source === "tadazz" ||
            tadazzBackdrop.source === "static"
          }
          isManager={Boolean(manager && !isHostPresenting)}
          canCompleteMedia={Boolean(manager && effectiveRole === "manager")}
          scenePresenterLabels={createScenePresenterLabels(t)}
          interludeLabels={{
            secondsRemaining: (seconds) =>
              t("extensions:interludes.secondsRemaining", {
                seconds,
              }),
            awaitingHost: t("extensions:interludes.awaitingHost"),
            skipInterlude: t("extensions:interludes.skipInterlude"),
            skipped: t("extensions:interludes.skipped"),
            slideAlt: t("extensions:interludes.slideAlt"),
          }}
          onCommand={(command) =>
            socket.emit(EXTENSION_EVENTS.COMMAND, command)
          }
        >
          <NativePublicContent role={effectiveRole} theme={theme}>
            {children}
          </NativePublicContent>
        </ExtensionStageContent>
      </ViewRoleContext.Provider>
    </ExtensionStateProvider>
  )

  const withPlayerAnswerOwner = (content: ReactNode) => (
    <PlayerAnswerProvider
      gameId={playerGameId}
      epoch={extensionState?.epoch}
      questionId={extensionState?.questionId}
      localQuestionKey={
        extensionState?.questionId ?? String(questionStates?.current ?? "")
      }
      active={
        effectiveRole === "player" &&
        Boolean(player) &&
        (extensionState
          ? extensionState.gameId === playerGameId &&
            extensionState.phase === "question"
          : statusName === STATUS.SELECT_ANSWER || statusName === STATUS.WAIT)
      }
      enabled={
        effectiveRole === "player" &&
        statusName === STATUS.SELECT_ANSWER &&
        !extensionState?.pause?.paused
      }
    >
      {content}
    </PlayerAnswerProvider>
  )

  const atelierLaunch = usesAtelierLaunch(
    theme.definition.id,
    Boolean(theme.definition.runtime),
    usesCinematicStage,
  )

  // Once the server reaches lobby/running, reconnecting never replays the ident.
  const platformOpening = readPlatformOpening(
    extensionState?.extras.presentationLaunch,
  )

  if (
    extensionState &&
    platformOpening &&
    effectiveRole !== "player" &&
    (platformOpening.stage === "standby" || platformOpening.stage === "opening")
  ) {
    return withPlayerAnswerOwner(
      <ExtensionStateProvider value={extensionState}>
        <ViewRoleContext.Provider value={effectiveRole}>
          <PlatformGameOpening
            launch={platformOpening}
            atelierStandby={
              atelierLaunch && platformOpening.stage === "standby"
            }
            extensionState={extensionState}
            manager={Boolean(manager)}
            isHostPresenting={isHostPresenting}
            onPresent={beginHostPresentation}
            onExit={onBack ?? defaultExit}
          />
        </ViewRoleContext.Provider>
      </ExtensionStateProvider>,
    )
  }

  if (usesCinematicStage) {
    return withPlayerAnswerOwner(
      <PlatformGameClosing
        extensionState={extensionState}
        themeId={theme.definition.id}
        themeVersion={theme.definition.version}
        legacyFinished={
          statusName === STATUS.FINISHED || statusName === STATUS.SUMMARY
        }
        role={effectiveRole}
      >
        <ShowThemeRenderer
          envelope={extensionState}
          role={effectiveRole}
          renderers={SHOW_THEME_ADAPTERS}
          rendererId={forcedRenderer}
          viewProps={{
            nativeContent: renderStageContent(),
            manager: Boolean(manager),
            role: effectiveRole,
            statusName,
            extensionState,
            onNext,
            onBack,
            countdown,
            totalPlayers,
            roomMediaReady,
            audioCueId: activePhaseCueId,
            hasCompetingMediaAudio,
            activeCardKey,
            sceneAudio:
              extensionState?.extras.sceneAudio ?? currentSceneObj?.audio,
            isHostPresenting,
            onPresent: beginHostPresentation,
            onExitPresentation: exitHostPresentation,
            presentationRootRef: () => undefined,
          }}
        />
      </PlatformGameClosing>,
    )
  }

  return withPlayerAnswerOwner(
    <PlatformGameClosing
      extensionState={extensionState}
      legacyFinished={
        statusName === STATUS.FINISHED || statusName === STATUS.SUMMARY
      }
      role={effectiveRole}
    >
      <NativeGameFrame
        onRoot={() => undefined}
        theme={theme}
        extensionState={extensionState}
        statusName={statusName}
        role={effectiveRole}
        isHostPresenting={isHostPresenting}
      >
        {theme.definition.id === RAZZIA_THEME_ID && <GameBackground />}

        <div className="relative z-10 flex h-full min-h-0 w-full max-w-full flex-1 flex-col justify-between overflow-hidden">
          {!isConnected && !statusName ? (
            <div className="flex h-full w-full flex-1 flex-col items-center justify-center">
              <Loader className="h-30" />
              <h1 className="text-4xl font-bold text-white">
                {t("common:connecting")}
              </h1>
            </div>
          ) : (
            <>
              {!isHostPresenting && renderHeader()}
              {manager && !isHostPresenting && theme.diagnostics.length > 0 && (
                <p
                  role="status"
                  data-testid="show-theme-warning"
                  className="text-foreground relative z-50 rounded-lg bg-white px-3 py-2 text-sm"
                >
                  {t("extensions:themes.invalidChoice")}
                </p>
              )}

              <NativeCompositionBoundary
                envelope={extensionState}
                role={effectiveRole}
                statusName={statusName}
              >
                <NativeGameSurface
                  theme={theme}
                  beforeGame={showsJoinScreenLogo(
                    statusName,
                    extensionState?.phase,
                  )}
                  answerEntrancePlayback={
                    effectiveRole !== "player" &&
                    statusName === STATUS.SELECT_ANSWER
                      ? {
                          epoch: String(
                            extensionState?.questionId ??
                              questionStates?.current ??
                              "question",
                          ),
                          paused: extensionState?.pause?.paused,
                          ...(extensionState?.startedAt
                            ? {
                                elapsedMs: Math.max(
                                  0,
                                  Date.now() - extensionState.startedAt,
                                ),
                              }
                            : {}),
                        }
                      : undefined
                  }
                >
                  <ViewportBackdropLayer
                    component={LegacyStageBackdrops}
                    contained
                    showBase={
                      theme.requested.id === "tadazz-classic" &&
                      theme.diagnostics.length > 0
                    }
                    tadazzBackdrop={tadazzBackdrop}
                    setTadazzImageUnavailable={setTadazzImageUnavailable}
                    showCustomCardBackground={showCustomCardBackground}
                    effectiveBackground={effectiveBackground}
                    setCardBgErrorUrl={setCardBgErrorUrl}
                  />

                  <div
                    key={
                      manager && roomMediaReady
                        ? "media-authorized"
                        : "media-pending"
                    }
                    className="relative z-10 flex h-full min-h-0 w-full flex-1 flex-col"
                  >
                    {renderStageContent()}
                  </div>
                  {motionScene && forcedRenderer !== "razzia-native-stage" && (
                    <TadazzMotionStage scene={motionScene} />
                  )}
                </NativeGameSurface>
              </NativeCompositionBoundary>

              {nativeFooter && (
                <RoomFooter
                  hostCount={hostFooterCount(
                    Boolean(ownRoom && !isHostPresenting),
                    roomId,
                    hostPresence,
                  )}
                  stageJoin={nativeJoin}
                  theme={theme.definition.tokens}
                  recentPlayers={nativeLobby?.recentPlayers}
                  connected={counts?.connected ?? totalPlayers ?? 0}
                  answered={counts?.answered ?? 0}
                  voting={
                    Boolean(counts) && statusName === STATUS.SELECT_ANSWER
                  }
                />
              )}
              <HostFooter active={manager && !isHostPresenting}>
                <HostAudioControls
                  component={LegacyStageAudio}
                  onCommand={(command) =>
                    socket.emit(EXTENSION_EVENTS.COMMAND, command)
                  }
                  extensionState={extensionState}
                  effectiveRole={effectiveRole}
                  manager={manager}
                  roomMediaReady={roomMediaReady}
                  activePhaseCueId={activePhaseCueId}
                  currentSceneObj={currentSceneObj}
                  activeCardKey={activeCardKey}
                  statusName={statusName}
                  isHostPresenting={isHostPresenting}
                  hasCompetingMediaAudio={hasCompetingMediaAudio}
                />

                {(() => {
                  if (manager) {
                    if (isHostPresenting) {
                      return null
                    }

                    return (
                      <HostControlBar
                        className={clsx(
                          "z-50 ms-auto box-border flex max-w-full flex-wrap items-center gap-2 p-2 sm:gap-3",
                          {
                            "absolute inset-x-0 bottom-0":
                              statusName === STATUS.FINISHED,
                          },
                        )}
                      >
                        <HostLiveRoomControls
                          joinOnStage={nativeFooter}
                          extensionState={extensionState}
                          totalPlayers={totalPlayers}
                          isConnected={isConnected}
                          showLock={statusName !== STATUS.SHOW_ROOM}
                        />

                        {!isEnhancedQuiz && (
                          <Tooltip
                            content={t(
                              isFullscreen
                                ? "common:exitFullscreen"
                                : "common:fullscreen",
                            )}
                          >
                            <IconButton
                              onClick={toggleFullscreen}
                              label={t(
                                isFullscreen
                                  ? "common:exitFullscreen"
                                  : "common:fullscreen",
                              )}
                              className="flex items-center justify-center rounded-lg bg-black/40 px-2.5 text-white drop-shadow-md hover:bg-black/60"
                            >
                              {isFullscreen ? (
                                <Minimize className="size-5" />
                              ) : (
                                <Maximize className="size-5" />
                              )}
                            </IconButton>
                          </Tooltip>
                        )}
                      </HostControlBar>
                    )
                  }

                  if (effectiveRole === "spectator") {
                    return null
                  }

                  return (
                    <div className="z-50 flex items-center justify-between bg-white px-4 py-2 text-lg font-bold text-white">
                      <div className="flex items-center gap-2">
                        <p className="text-gray-800">{player?.username}</p>
                        <PlayerTeamBadge
                          extensionState={extensionState}
                          clientId={clientId}
                          player={player}
                        />
                      </div>
                      {(gameMode !== QUIZZ_MODES.SURVEY ||
                        (player?.points !== undefined &&
                          player.points > 0)) && (
                        <div className="rounded-lg bg-gray-800 px-3 py-1 text-lg">
                          {player?.points}
                        </div>
                      )}
                    </div>
                  )
                })()}
              </HostFooter>
            </>
          )}
        </div>
      </NativeGameFrame>
    </PlatformGameClosing>,
  )
}
const GameWrapper = (props: Props) => {
  const presentationRootRef = useRef<HTMLDivElement | null>(null)
  const managerGameId = useManagerStore((state) => state.gameId)
  const playerGameId = usePlayerStore((state) => state.gameId)
  const gameId =
    props.roomId ??
    (props.manager || props.viewRole === "spectator"
      ? managerGameId
      : playerGameId)

  return (
    <AudioPreferencesScope key={gameId ?? "pending"}>
      <div
        ref={presentationRootRef}
        className="h-dvh w-full max-w-full"
        data-testid="game-viewport"
      >
        <GameWrapperView
          {...props}
          roomId={gameId ?? undefined}
          presentationRootRef={presentationRootRef}
        />
      </div>
    </AudioPreferencesScope>
  )
}

export default GameWrapper
