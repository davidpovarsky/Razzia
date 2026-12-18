import { BackgroundTreatmentLayers } from "@razzia/extensions/presentation/background/BackgroundTreatmentLayers"
import NativeButton from "@razzia/web/components/Button"
import { NativeAudioCuePlayer as AudioCuePlayer } from "./NativeAudioCuePlayer"
import type { Player } from "@razzia/common/types/game"
import { STATUS, type Status } from "@razzia/common/types/game/status"
import {
  isNativeFinaleContentPending,
  type CardAudioOverrides,
  type CueId,
  type ExtensionStateEnvelope,
  type ExtensionCommand,
  type HostPresenceSnapshot,
  type QuizExtrasV1,
  type TeamDefinition,
} from "@razzia/extensions/core"
import {
  TadazzAnimatedBackdrop,
  isTadazzShowActive,
  resolveTadazzAudioPolicy,
  themeTimerTransition,
  type ThemeTimerEndState,
} from "@razzia/extensions/presentation"
import { useEffect, useRef } from "react"
import Tooltip from "@razzia/web/components/Tooltip"
import type { ViewRole } from "@razzia/web/features/game/contexts/view-role-context"
import clsx from "clsx"
import { PhoneCall, Users } from "lucide-react"
import { useTranslation } from "react-i18next"
import type { useLegacyPresentation } from "./use-legacy-presentation"

type Legacy = ReturnType<typeof useLegacyPresentation>

export function LegacyStageBackdrops({
  contained = false,
  showBase = true,
  tadazzBackdrop,
  setTadazzImageUnavailable,
  showCustomCardBackground,
  effectiveBackground,
  setCardBgErrorUrl,
}: Pick<
  Legacy,
  | "tadazzBackdrop"
  | "setTadazzImageUnavailable"
  | "showCustomCardBackground"
  | "effectiveBackground"
  | "setCardBgErrorUrl"
> & { contained?: boolean; showBase?: boolean }) {
  return (
    <>
      {" "}
      {showBase &&
        (tadazzBackdrop.source === "tadazz" ||
          tadazzBackdrop.source === "static") && (
          <div
            className={clsx(
              "pointer-events-none inset-0 z-[1] overflow-hidden",
              contained ? "absolute" : "fixed",
            )}
          >
            <TadazzAnimatedBackdrop
              state={tadazzBackdrop}
              onImageFailure={() => setTadazzImageUnavailable(true)}
            />
          </div>
        )}
      {showCustomCardBackground &&
        (effectiveBackground.url || effectiveBackground.fill) && (
          <div
            data-testid="stage-card-background"
            data-bg-url={effectiveBackground.url}
            data-bg-fit={effectiveBackground.fit}
            data-bg-position={effectiveBackground.position}
            className={clsx(
              "pointer-events-none inset-0 z-[1] overflow-hidden",
              contained ? "absolute" : "fixed",
            )}
          >
            {effectiveBackground.treatment || effectiveBackground.fill ? (
              <BackgroundTreatmentLayers
                url={effectiveBackground.url}
                fit={effectiveBackground.fit}
                position={effectiveBackground.position}
                overlayOpacity={effectiveBackground.overlayOpacity}
                treatment={effectiveBackground.treatment}
                fill={effectiveBackground.fill}
                onUnavailable={setCardBgErrorUrl}
              />
            ) : (
              <>
                <img
                  src={effectiveBackground.url}
                  alt=""
                  onError={() =>
                    setCardBgErrorUrl(effectiveBackground.url ?? null)
                  }
                  className={clsx(
                    "pointer-events-none h-full w-full select-none",
                    effectiveBackground.fit === "contain"
                      ? "object-contain"
                      : "object-cover",
                    effectiveBackground.position === "top" && "object-top",
                    effectiveBackground.position === "bottom" &&
                      "object-bottom",
                    effectiveBackground.position === "left" && "object-left",
                    effectiveBackground.position === "right" && "object-right",
                    effectiveBackground.position === "center" &&
                      "object-center",
                  )}
                />
                {effectiveBackground.overlayOpacity > 0 && (
                  <div
                    data-testid="stage-card-background-overlay"
                    className="pointer-events-none absolute inset-0 bg-black"
                    style={{ opacity: effectiveBackground.overlayOpacity }}
                  />
                )}
              </>
            )}
          </div>
        )}
    </>
  )
}

export function LegacyStageAudio({
  extensionState,
  effectiveRole,
  manager,
  roomMediaReady,
  activePhaseCueId,
  currentSceneObj,
  activeCardKey,
  statusName,
  isHostPresenting,
  hasCompetingMediaAudio,
  onCommand,
}: Pick<
  Legacy,
  | "activePhaseCueId"
  | "currentSceneObj"
  | "activeCardKey"
  | "hasCompetingMediaAudio"
> & {
  extensionState: ExtensionStateEnvelope | null
  effectiveRole: ViewRole
  manager?: boolean
  roomMediaReady: boolean
  statusName: Status | undefined
  isHostPresenting: boolean
  onCommand: (command: ExtensionCommand) => void
}) {
  const { t } = useTranslation()
  const themed = Boolean(extensionState && isTadazzShowActive(extensionState))
  const timerState = useRef<ThemeTimerEndState | null>(null)
  const waitingForFinale = isNativeFinaleContentPending({
    statusName,
    presentationLaunch: extensionState?.extras.presentationLaunch,
    activeTimelineStep: extensionState?.extras.activeTimelineStep,
  })
  const audioPolicy = resolveTadazzAudioPolicy({
    statusName,
    presentationLaunch: extensionState?.extras.presentationLaunch,
    activeTimelineStep: extensionState?.extras.activeTimelineStep,
    extensionPhase: extensionState?.phase,
    sceneKind:
      currentSceneObj &&
      "kind" in currentSceneObj &&
      typeof currentSceneObj.kind === "string"
        ? currentSceneObj.kind
        : undefined,
    scenePreset:
      currentSceneObj &&
      "preset" in currentSceneObj &&
      typeof currentSceneObj.preset === "string"
        ? currentSceneObj.preset
        : undefined,
  })
  useEffect(() => {
    if (!extensionState) {
      timerState.current = null

      return
    }

    const voting = statusName === STATUS.SELECT_ANSWER

    // The native status reaches responses before the extension snapshot carries
    // the completion reason. Keep the observed attempt until that snapshot arrives.
    if (
      !voting &&
      extensionState.phase === "question" &&
      timerState.current?.gameId === extensionState.gameId &&
      timerState.current.epoch === extensionState.epoch &&
      timerState.current.questionId === extensionState.questionId
    ) {
      return
    }

    const next = themeTimerTransition(timerState.current, {
      enabled: themed && effectiveRole !== "player",
      gameId: extensionState.gameId,
      questionId: extensionState.questionId ?? null,
      epoch: extensionState.epoch,
      voting,
      results: extensionState.phase === "responses",
      paused: extensionState.pause?.paused ?? false,
      now: Date.now(),
      reason: extensionState.extras.voteCompletionReason as
        "elapsed" | "manual" | "allAnswered" | null | undefined,
    })
    timerState.current = next.state

    if (next.cue) {
      window.dispatchEvent(
        new CustomEvent("tadazz:sfx", {
          detail: { name: next.event, identity: next.cue, volume: 0.8 },
        }),
      )
    }
  }, [extensionState, themed, effectiveRole, statusName])

  return (
    <>
      {" "}
      {extensionState && (!manager || roomMediaReady) && (
        <AudioCuePlayer
          extensionState={extensionState}
          isManager={Boolean(manager && effectiveRole === "manager")}
          onCommand={onCommand}
          playerEffects={effectiveRole === "player"}
          eventOnly={effectiveRole === "player"}
          cueId={waitingForFinale ? undefined : activePhaseCueId}
          soundtrackSlot={audioPolicy.slot}
          continuityKey={audioPolicy.continuityKey}
          audioExtras={
            extensionState.extras.audio as QuizExtrasV1["audio"] | undefined
          }
          cardAudioCues={
            extensionState.extras.cardAudioCues as
              CardAudioOverrides | undefined
          }
          sceneAudio={
            waitingForFinale
              ? undefined
              : ((extensionState.extras.sceneAudio as
                  | {
                      mode?: "inherit" | "mute" | "custom"
                      cueId?: CueId
                      url?: string
                      volume?: number
                      loop?: boolean
                      fadeMs?: number
                      startOffsetSeconds?: number
                    }
                  | undefined) ?? currentSceneObj?.audio)
          }
          gameId={extensionState.gameId}
          activeCardKey={activeCardKey}
          phase={
            extensionState.phase === "scene"
              ? "scene"
              : (statusName ?? extensionState.phase)
          }
          epoch={extensionState.epoch}
          paused={extensionState.pause?.paused}
          showControls={Boolean(manager && !isHostPresenting)}
          controlLabels={{
            enable: t("extensions:audio.enableSound", "Enable sound"),
            volume: t("extensions:audio.volume", "Volume"),
            mute: t("extensions:audio.mute", "Mute"),
            unmute: t("extensions:audio.unmute", "Unmute"),
            pause: t("extensions:audio.pauseAudio", "Pause audio"),
            play: t("extensions:audio.playAudio", "Play audio"),
            track: t("extensions:audio.track", "Track"),
            followShow: t("extensions:audio.followShow", "Follow show"),
          }}
          soundtrackLabels={{
            openingIntro: t(
              "extensions:audio.slotOpeningIntro",
              "Opening intro",
            ),
            lobby: t("extensions:audio.slotLobby", "Lobby / QR"),
            roundStart: t("extensions:audio.slotRoundStart", "Round start"),
            question: t("extensions:audio.slotQuestion", "Question"),
            voting: t("extensions:audio.slotVoting", "Voting"),
            results: t("extensions:audio.slotResults", "Results"),
            leaderboard: t("extensions:audio.slotLeaderboard", "Leaderboard"),
            recap: t("extensions:audio.slotRecap", "Recap"),
            finale: t("extensions:audio.slotFinale", "Finale"),
          }}
          hasCompetingMedia={hasCompetingMediaAudio}
        />
      )}
    </>
  )
}

export function HostPresenceButton({
  hideCount,
  hostPresence,
  players,
  totalPlayers,
  isConnected,
  open,
  onClick,
}: {
  hideCount?: boolean
  hostPresence: HostPresenceSnapshot | null
  players: Player[]
  totalPlayers: number | null
  isConnected: boolean
  open?: boolean
  onClick: () => void
}) {
  const { t } = useTranslation()

  return (
    <Tooltip
      content={t(
        "extensions:roster.liveModalTitle",
        "Players & Live Connection Status",
      )}
    >
      <NativeButton
        size="sm"
        type="button"
        onClick={onClick}
        data-testid="host-bottom-players-btn"
        aria-label={
          hideCount
            ? t("extensions:roster.playersButton", "Players")
            : undefined
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        className={clsx(
          "ml-auto flex shrink-0 items-center gap-1.5 rounded-lg bg-black/40 px-2.5 py-1 text-sm font-bold text-white drop-shadow-md transition-colors hover:bg-black/60 sm:gap-2 sm:px-3 sm:py-1.5 sm:text-base md:text-xl",
          !isConnected && "opacity-60",
        )}
      >
        <Users className="size-5" />
        {hostPresence?.billingMode === "practice" && (
          <span
            data-testid="practice-room-badge"
            className="text-xs font-semibold text-amber-300"
          >
            {t("extensions:billing.practiceRoom")}
          </span>
        )}
        {!hideCount && (
          <span data-testid="host-connected-counter">
            {(() => {
              const connectedCount =
                hostPresence?.connectedNow ??
                players.filter((p) => p.connected).length
              const registeredCount =
                hostPresence?.registeredTotal ?? totalPlayers ?? players.length

              if (
                (registeredCount > 0 && registeredCount !== connectedCount) ||
                hostPresence
              ) {
                return `${connectedCount} / ${registeredCount}`
              }

              return String(connectedCount)
            })()}
          </span>
        )}
        <span className="ml-1 hidden items-center gap-1 rounded bg-white/20 px-2 py-0.5 text-xs font-semibold sm:inline-flex">
          <PhoneCall className="size-3" />
          {t("extensions:roster.playersButton", "Players")}
        </span>
      </NativeButton>
    </Tooltip>
  )
}

export function PlayerTeamBadge({
  extensionState,
  clientId,
  player,
}: {
  extensionState: ExtensionStateEnvelope | null
  clientId: string | null
  player: { username?: string; points?: number } | null
}) {
  const teamsData = extensionState?.extras.teams as
    | {
        teams?: TeamDefinition[]
        assignments?: Record<string, string>
      }
    | undefined
  const assignedTeamId =
    (clientId ? teamsData?.assignments?.[clientId] : undefined) ??
    teamsData?.assignments?.[
      (player as { id?: string } | null)?.id ?? player?.username ?? ""
    ]
  const assignedTeam = teamsData?.teams?.find(
    (team) => team.id === assignedTeamId,
  )

  if (!assignedTeam) {
    return null
  }

  return (
    <span
      className="rounded-md px-2 py-0.5 text-xs font-bold text-white shadow-sm"
      style={{ backgroundColor: assignedTeam.color }}
    >
      {assignedTeam.name}
    </span>
  )
}
