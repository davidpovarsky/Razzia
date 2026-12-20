// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
import { EVENTS } from "@razzia/common/constants"
import {
  TADAZZ_BACKDROP_URL,
  NativeClassicLobbyPanel,
  TADAZZ_LOGO_URL,
  useRoomJoin,
  TadazzMessageScreen,
  TadazzCountdownScreen,
  TadazzStartTitleScreen,
  TadazzQuestionTransition,
} from "@razzia/extensions/presentation"
import type { CardBackgroundOverride, Interlude } from "@razzia/extensions/core"

import { useEvent } from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useTadazzShellText } from "./useTadazzLabels"
import { readPublicLobbyDirectory } from "./lobby-directory"

export {
  TadazzMessageScreen,
  TadazzCountdownScreen,
  TadazzRecapScreen,
  TadazzSceneTitleScreen,
} from "@razzia/extensions/presentation"

// All screens render inside the canonical `.tz-screen` slot of the 1920×1080
// stage and only use canonical tokens (see tadazz-show-adaptations.css).

export function TadazzStandbyScreen() {
  return (
    <div
      className="tz-x-center"
      data-testid="tadazz-screen-standby"
      style={{
        backgroundImage: `url(${TADAZZ_BACKDROP_URL})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
        width: "100%",
        height: "100%",
      }}
    >
      <img className="tz-x-logo" src={TADAZZ_LOGO_URL} alt="TADAZZ!" />
    </div>
  )
}

export function TadazzConnectingScreen() {
  const { t } = useTranslation()

  return (
    <div className="tz-x-center" data-testid="tadazz-screen-connecting">
      <img className="tz-x-logo" src={TADAZZ_LOGO_URL} alt="TADAZZ!" />
      <div className="tz-x-sub">{t("common:connecting")}</div>
    </div>
  )
}

export function TadazzLobbyScreen({
  inviteCode: rawInviteCode,
  isManager,
  fullShowData: publicData,
  hideRoster = false,
  connectedCount,
  text,
  players,
}: {
  inviteCode?: string
  isManager: boolean
  fullShowData?: unknown
  hideRoster?: boolean
  connectedCount?: number
  text?: string
  players?: ReadonlyArray<{ id: string; username: string; connected: boolean }>
}) {
  const tx = useTadazzShellText()
  const { locked } = useManagerStore()
  const fullShowData = readPublicLobbyDirectory(publicData)
  const join = useRoomJoin({
    inviteCode: rawInviteCode,
    managerLocked: isManager ? locked : undefined,
    directory: fullShowData,
    connectedCount,
  })

  // The public stage is identical on host and audience. Management stays in
  // the host roster dialog; fullscreen must not remove names or swap screens.

  return (
    <NativeClassicLobbyPanel
      join={join}
      isManager={false}
      fullShowData={
        hideRoster && fullShowData
          ? { ...fullShowData, roster: undefined, playerDisplay: "hidden" }
          : fullShowData
      }
      text={text}
      players={players}
      tx={tx}
    />
  )
}

export function TadazzWaitScreen({
  text,
}: {
  text: string
  playerName?: string
}) {
  const { t } = useTranslation()

  return (
    <div className="tz-x-center" data-testid="tadazz-screen-wait">
      <img
        className="tz-x-logo"
        src={TADAZZ_LOGO_URL}
        alt="TADAZZ!"
        style={{ width: 520 }}
      />
      <div className="tz-x-sub">{text ? t(text) : ""}</div>
    </div>
  )
}

export function TadazzStartScreen({
  subject,
  time,
  onTick,
}: {
  subject: string
  time: number
  onTick: (seconds: number) => void
}) {
  const [showTitle, setShowTitle] = useState(true)
  const [cooldown, setCooldown] = useState(time)
  useEvent(EVENTS.GAME.START_COOLDOWN, () => {
    onTick(time)
    setShowTitle(false)
  })
  useEvent(EVENTS.GAME.COOLDOWN, (sec) => {
    onTick(sec)
    setCooldown(sec)
  })

  return (
    <TadazzStartTitleScreen
      subject={subject}
      countdown={showTitle ? undefined : cooldown}
    />
  )
}

export function TadazzPreparedScreen({
  questionNumber,
  paused,
  backdrop,
}: {
  questionNumber: number
  paused?: boolean
  backdrop?: Partial<CardBackgroundOverride>
}) {
  const tx = useTadazzShellText()

  return (
    <TadazzQuestionTransition
      label={tx("questionNumber", "Question {{n}}", { n: questionNumber })}
      paused={paused}
      backdrop={backdrop}
    />
  )
}

export function TadazzSummaryScreen({
  subject,
  totalPlayers,
  totalQuestions,
}: {
  subject: string
  totalPlayers: number
  totalQuestions: number
}) {
  const { t } = useTranslation()

  return (
    <div className="tz-x-center" data-testid="tadazz-screen-summary">
      <div className="tz-x-sub">{t("game:summary.title")}</div>
      <div className="tz-x-headline">{subject}</div>
      <div style={{ display: "flex", gap: 24 }}>
        <div className="hover:bg-accent font-display bg-white text-black">
          {totalPlayers} · {t("game:summary.participants")}
        </div>
        <div className="hover:bg-accent font-display bg-white text-black">
          {totalQuestions} · {t("game:summary.questions")}
        </div>
      </div>
    </div>
  )
}

export { NativeClassicPlayerResult as TadazzPlayerResultScreen } from "@razzia/extensions/presentation"

export function TadazzPlayerFinishedScreen({
  rank,
  subject,
  points,
}: {
  rank?: number
  subject?: string
  points: number
}) {
  const { t } = useTranslation()
  const tx = useTadazzShellText()

  return (
    <div className="tz-x-center" data-testid="tadazz-screen-player-finished">
      <img
        className="tz-x-logo"
        src={TADAZZ_LOGO_URL}
        alt="TADAZZ!"
        style={{ width: 520 }}
      />
      {subject && <div className="tz-x-sub">{subject}</div>}
      <div className="tz-x-headline">
        {typeof rank === "number"
          ? t("game:rank", { count: rank, ordinal: true })
          : "—"}
      </div>
      <div className="hover:bg-accent font-display bg-white text-black">
        {tx("pointsShort", "{{points}} pts", { points })}
      </div>
    </div>
  )
}

export function TadazzInterludeScreen({
  interlude,
  startedAt,
}: {
  interlude: Interlude
  startedAt?: number
}) {
  if (interlude.kind === "countdown") {
    return (
      <TadazzCountdownScreen
        title={interlude.title}
        startedAt={startedAt}
        seconds={Math.round(interlude.durationMs / 1000)}
      />
    )
  }

  return <TadazzMessageScreen headline={interlude.title} />
}

export { TadazzEstimationResultScreen } from "./TadazzEstimationResultScreen"
