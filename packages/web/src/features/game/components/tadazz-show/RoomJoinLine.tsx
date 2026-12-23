import { SoundtrackCreditSlot } from "@razzia/extensions/presentation/soundtrack-credit"
import type { RoomJoin } from "@razzia/extensions/presentation/room-join"
import { Hash, Phone } from "lucide-react"
import { useTranslation } from "react-i18next"

import { LiveParticipation } from "./LiveParticipation"

function RoomJoinLine({
  join,
  translate,
}: {
  join: RoomJoin
  translate?: ReturnType<typeof useTranslation>["t"]
}) {
  const translation = useTranslation()
  const t = translate ?? translation.t
  const phones = join.showPhone ? join.dialNumber?.split(" / ") : undefined
  const pin = !join.pending && join.showPin && join.displayPin

  if (!phones?.length && !pin) {
    return null
  }

  return (
    <div
      data-testid="tadazz-room-join-line"
      dir="ltr"
      className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-x-4 gap-y-1"
    >
      {phones?.map((phone) => (
        <bdi key={phone} dir="ltr" className="flex items-center gap-2">
          <Phone aria-hidden="true" style={{ width: "1em", height: "1em" }} />
          {phone}
        </bdi>
      ))}
      {pin && (
        <bdi dir="ltr" className="flex items-center gap-2">
          <Hash aria-hidden="true" style={{ width: "1em", height: "1em" }} />
          <span className="sr-only">{t("game:gamePinLabel")}</span>
          {pin}
        </bdi>
      )}
    </div>
  )
}

export function RoomFooter({
  atelier = false,
  hostCount,
  connected,
  answered,
  voting,
  phoneMultiSelect = false,
  stageJoin,
  theme,
  recentPlayers,
  translate,
}: {
  atelier?: boolean
  hostCount?: { connected: number; registered: number }
  connected: number
  answered: number
  voting: boolean
  phoneMultiSelect?: boolean
  stageJoin: RoomJoin
  theme?: { background: string; accent: string }
  recentPlayers?: string[]
  translate?: ReturnType<typeof useTranslation>["t"]
}) {
  const translation = useTranslation()
  const t = translate ?? translation.t
  return (
    <div
      data-testid="tadazz-stage-footer"
      className="font-display font-semibold text-white"
      dir="ltr"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        flexWrap: "wrap",
        flexShrink: 0,
        minHeight: "clamp(32px, 3.5vw, 68px)",
        background: atelier
          ? "#491633"
          : theme
            ? `color-mix(in srgb, ${theme.background} 37%, #111)`
            : "#180e2e",
        boxShadow: theme ? `inset 0 2px ${theme.accent}` : undefined,
        color: "#fff",
        padding: "0.16em 1.2vw",
        fontSize: "clamp(12px, min(1.48vw, 2.38vh), 36px)",
        lineHeight: 1.2,
      }}
    >
      <LiveParticipation
        inline
        connected={hostCount?.connected ?? connected}
        hostRegistered={hostCount?.registered}
        answered={answered}
        voting={voting}
        translate={translate}
      />
      {recentPlayers && recentPlayers.length > 0 && (
        <div
          className="flex max-w-full min-w-0 flex-wrap gap-x-3 text-[0.8em]"
          data-testid="tadazz-recent-players"
        >
          {recentPlayers.map((label, index) => (
            <bdi
              key={index}
              dir="auto"
              title={label}
              className="max-w-32 truncate"
            >
              {label}
            </bdi>
          ))}
        </div>
      )}
      {phoneMultiSelect && stageJoin.showPhone && stageJoin.dialNumber && (
        <span dir="auto" data-testid="phone-multi-select-instruction">
          {t("game:phoneMultiSelectInstruction")}
        </span>
      )}
      <SoundtrackCreditSlot />
      <RoomJoinLine join={stageJoin} translate={translate} />
    </div>
  )
}
