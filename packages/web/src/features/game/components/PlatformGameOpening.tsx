import {
  PLATFORM_CURTAIN_LEFT_URL,
  PLATFORM_CURTAIN_RIGHT_URL,
  PLATFORM_OPENING_DURATION_MS,
  applyThemeAudioDefaults,
  type AudioExtras,
  TADAZZ_PRODUCT_LOGO_URL,
  platformOpeningFrame,
  type ExtensionStateEnvelope,
  type PlatformOpeningSnapshot,
} from "@razzia/extensions/core"
import {
  TadazzOpening,
  preloadOpeningAssets,
  useResolvedShowTheme,
} from "@razzia/extensions/presentation"
import {
  Button,
  HostControlBar,
  HostFooter,
  PlatformScope,
} from "@razzia/extensions/platform-ui"
import { STATUS } from "@razzia/common/types/game/status"
import { Play, SkipForward } from "lucide-react"
import { useReducedMotion } from "motion/react"
import { useEffect, useMemo } from "react"
import { useTranslation } from "react-i18next"
import { useHostGameCommand } from "./use-host-game-command"
import ManagerControlToolbar from "./ManagerControlToolbar"
import { HostLiveRoomControls } from "./HostLiveRoomControls"
import { useTadazzShellText } from "./tadazz-show/useTadazzLabels"
import { NativeAudioCuePlayer } from "./tadazz-show/NativeAudioCuePlayer"
import { usePlatformClock } from "./use-platform-clock"
import "./platform-game-opening.css"

const holdFinalFrame = () => undefined

/** Application chrome owns the product ident; a show theme starts at its lobby. */
export function PlatformGameOpening({
  launch,
  atelierStandby = false,
  extensionState,
  manager,
  isHostPresenting,
  onPresent,
  onExit,
}: {
  atelierStandby?: boolean
  launch: PlatformOpeningSnapshot
  extensionState: ExtensionStateEnvelope
  manager: boolean
  isHostPresenting: boolean
  onPresent: () => void
  onExit: () => void
}) {
  const { t } = useTranslation()
  const tx = useTadazzShellText()
  const reducedMotion = useReducedMotion() ?? false
  const { isConnected, isPending, sendCommand } = useHostGameCommand(
    extensionState.gameId,
  )
  const paused = extensionState.pause?.paused ?? false
  const { now, clockOffset } = usePlatformClock(
    launch.stage === "opening",
    paused,
  )
  const theme = useResolvedShowTheme(
    extensionState,
    manager ? "manager" : "spectator",
  )
  const audio = useMemo(
    () =>
      applyThemeAudioDefaults(
        theme,
        extensionState.extras.audio as AudioExtras | undefined,
      ),
    [theme, extensionState.extras.audio],
  )
  const openingTrack = audio.soundtrack?.openingIntro

  const cover = atelierStandby
    ? theme.definition.assets.find(
        (asset) => asset.id === "last-frame" && asset.kind === "image",
      )?.url
    : undefined

  useEffect(() => {
    if (!atelierStandby) {
      preloadOpeningAssets()
    }
  }, [atelierStandby])

  const frame = platformOpeningFrame(
    launch,
    now,
    paused ? extensionState.pause?.remainingMs : undefined,
  )
  const showTrack =
    launch.stage === "opening" &&
    openingTrack?.mode === "media" &&
    openingTrack.url &&
    openingTrack.volume > 0
      ? {
          key: `platform-opening:${launch.startedAt}`,
          url: openingTrack.url,
          volume: openingTrack.volume,
          startOffsetSeconds: openingTrack.startOffsetSeconds,
          loop: openingTrack.loop,
          startedAt: (launch.startedAt ?? now) - clockOffset,
          elapsedMs: frame.elapsedMs,
          durationMs: Math.min(
            openingTrack.maxDurationMs ?? PLATFORM_OPENING_DURATION_MS,
            PLATFORM_OPENING_DURATION_MS,
          ),
        }
      : null
  const advance = () => {
    if (!manager || !isConnected || isPending || paused) {
      return
    }

    if (
      sendCommand({
        action: "NEXT_SCREEN",
        payload: { epoch: extensionState.epoch, phase: extensionState.phase },
      })
    ) {
      window.dispatchEvent(new Event("tadazz:audio-unlock"))
    }
  }

  return (
    <PlatformScope
      context="platform.host"
      className="platform-game-opening"
      data-testid="platform-game-opening"
      data-atelier-standby={atelierStandby || undefined}
      data-platform-opening-stage={launch.stage}
      data-game-paused={paused ? "true" : "false"}
      data-host-presenting={isHostPresenting ? "true" : "false"}
    >
      {manager && !isHostPresenting && (
        <ManagerControlToolbar
          statusName={STATUS.SHOW_ROOM}
          extensionState={extensionState}
          questionStates={null}
          onExit={onExit}
          onPresent={onPresent}
        />
      )}
      <div className="platform-game-opening__stage">
        {cover && <img className="atelier-standby-cover" src={cover} alt="" />}
        {launch.stage === "opening" && !reducedMotion && (
          <TadazzOpening
            elapsedMs={frame.videoElapsedMs}
            paused={paused || !frame.videoVisible}
            onFinished={holdFinalFrame}
          />
        )}
        {launch.stage === "opening" && reducedMotion && (
          <div
            className="platform-game-opening__still"
            data-testid="platform-opening-reduced-motion"
          >
            <img
              className="platform-game-opening__logo"
              src={TADAZZ_PRODUCT_LOGO_URL}
              alt="TADAZZ!"
            />
          </div>
        )}
        {!atelierStandby && (
          <>
            <div
              className="platform-game-opening__curtain platform-game-opening__curtain--left"
              style={{
                transform: `translateX(-${frame.curtainProgress * 104}%)`,
              }}
              aria-hidden="true"
            >
              <img src={PLATFORM_CURTAIN_LEFT_URL} alt="" />
            </div>
            <div
              className="platform-game-opening__curtain platform-game-opening__curtain--right"
              style={{
                transform: `translateX(${frame.curtainProgress * 104}%)`,
              }}
              aria-hidden="true"
            >
              <img src={PLATFORM_CURTAIN_RIGHT_URL} alt="" />
            </div>
          </>
        )}
        <div
          className="platform-game-opening__welcome"
          style={{
            opacity: Math.max(0, 1 - frame.curtainProgress * 3),
            visibility: frame.curtainProgress >= 1 ? "hidden" : "visible",
          }}
        >
          {!atelierStandby && (
            <img
              className="platform-game-opening__logo"
              src={TADAZZ_PRODUCT_LOGO_URL}
              alt="TADAZZ!"
              data-testid="platform-opening-logo"
            />
          )}
          {manager && !isHostPresenting && launch.stage === "standby" && (
            <Button
              variant="primary"
              size="lg"
              onClick={advance}
              disabled={!isConnected || isPending || paused}
              data-testid="platform-opening-start"
            >
              <Play aria-hidden="true" />
              {t("game:startGame")}
            </Button>
          )}
        </div>
        {manager && !isHostPresenting && launch.stage === "opening" && (
          <div className="platform-game-opening__skip">
            <Button
              size="sm"
              onClick={advance}
              disabled={!isConnected || isPending || paused}
              data-testid="platform-opening-skip"
            >
              <SkipForward aria-hidden="true" />
              {tx("skipOpening", "Skip")}
            </Button>
          </div>
        )}
      </div>
      <HostFooter active={manager && !isHostPresenting}>
        <NativeAudioCuePlayer
          isManager={manager}
          audioExtras={audio}
          showTrack={showTrack}
          soundtrackSlot="openingIntro"
          gameId={extensionState.gameId}
          activeCardKey="platform-opening"
          phase="platform-opening"
          epoch={extensionState.epoch}
          paused={paused || launch.stage !== "opening"}
          autoPlay={launch.stage === "opening"}
          showControls={manager && !isHostPresenting}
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
        />
        {manager && !isHostPresenting && (
          <HostControlBar className="ms-auto flex max-w-full flex-wrap items-center gap-2 p-2">
            <HostLiveRoomControls
              extensionState={extensionState}
              isConnected={isConnected}
              totalPlayers={null}
            />
          </HostControlBar>
        )}
      </HostFooter>
    </PlatformScope>
  )
}
