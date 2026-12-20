import {
  lobbyJoinModeSchema,
  getAuthoredLobbyDialNumber,
  shouldShowLobbyPin,
  lobbyJoinPrimarySchema,
  lobbyPhoneRegionSchema,
  type LobbyPresentation,
} from "@razzia/extensions/core"
import { useTranslation } from "react-i18next"

interface Props {
  value: LobbyPresentation
  onChange: (value: LobbyPresentation) => void
  verifiedLinesOnly?: boolean
  pinRequired?: boolean
}

const inputClass =
  "border-input bg-background h-10 min-w-0 rounded-md border px-2 text-sm"

export default function LobbyPresentationSettings({
  value,
  onChange,
  verifiedLinesOnly = false,
  pinRequired = false,
}: Props) {
  const { t } = useTranslation()
  const showWeb = value.joinMode !== "phone-only"
  const showPhone = value.joinMode !== "web-only"
  const requiredPin =
    showPhone &&
    (pinRequired ||
      (verifiedLinesOnly &&
        (value.showBothPhoneRegions || !getAuthoredLobbyDialNumber(value))))
  const change = (fields: Partial<LobbyPresentation>) =>
    onChange({ ...value, ...fields })
  const regions = {
    il: t("extensions:lobbyJoin.israel"),
    uk: t("extensions:lobbyJoin.uk"),
  }

  return (
    <fieldset className="border-input mt-4 grid gap-3 border-t pt-3 text-sm">
      <legend className="font-semibold">
        {t("extensions:lobbyJoin.title")}
      </legend>
      <label className="grid gap-1">
        {t("extensions:lobbyJoin.lobbyTitle", "Join screen title")}
        <input
          className={inputClass}
          dir="auto"
          maxLength={120}
          value={value.lobbyTitle ?? ""}
          onChange={(event) =>
            change({ lobbyTitle: event.currentTarget.value })
          }
        />
      </label>
      <label className="grid gap-1">
        {t("extensions:lobbyJoin.instructions", "Join instructions")}
        <textarea
          className="border-input bg-background min-h-20 rounded-md border p-2 text-sm"
          dir="auto"
          maxLength={4007}
          defaultValue={value.instructions?.join("\n")}
          onChange={(event) =>
            change({
              instructions: event.currentTarget.value
                .split("\n")
                .map((line) => line.trim().slice(0, 500))
                .filter(Boolean)
                .slice(0, 8),
            })
          }
        />
      </label>
      <label className="grid gap-1">
        {t("extensions:lobbyJoin.channels")}
        <select
          className={inputClass}
          value={value.joinMode === "standard" ? "both" : value.joinMode}
          onChange={(event) =>
            change({
              joinMode: lobbyJoinModeSchema.parse(event.currentTarget.value),
            })
          }
        >
          <option value="phone-only">
            {t("extensions:lobbyJoin.phoneOnly")}
          </option>
          <option value="web-only">{t("extensions:lobbyJoin.webOnly")}</option>
          <option value="both">{t("extensions:lobbyJoin.both")}</option>
        </select>
      </label>
      {showWeb && showPhone && (
        <label className="grid gap-1">
          {t("extensions:lobbyJoin.primary")}
          <select
            className={inputClass}
            value={value.joinPrimary ?? "phone"}
            onChange={(event) =>
              change({
                joinPrimary: lobbyJoinPrimarySchema.parse(
                  event.currentTarget.value,
                ),
              })
            }
          >
            <option value="phone">{t("extensions:roster.phoneLabel")}</option>
            <option value="web">{t("extensions:lobbyJoin.webOnly")}</option>
          </select>
        </label>
      )}
      {showPhone && (
        <>
          <label className="grid gap-1">
            {t("extensions:lobbyJoin.phoneLine")}
            <select
              className={inputClass}
              value={
                value.showBothPhoneRegions
                  ? "both"
                  : (value.phoneRegion ?? "auto")
              }
              onChange={(event) => {
                const selection = event.currentTarget.value
                change(
                  selection === "both"
                    ? { showBothPhoneRegions: true }
                    : {
                        showBothPhoneRegions: false,
                        phoneRegion: lobbyPhoneRegionSchema.parse(selection),
                      },
                )
              }}
            >
              <option value="auto">{t("extensions:lobbyJoin.auto")}</option>
              <option value="il">{regions.il}</option>
              <option value="uk">{regions.uk}</option>
              <option value="both">
                {t(
                  "extensions:lobbyJoin.bothPhoneRegions",
                  "Israel and United Kingdom",
                )}
              </option>
            </select>
          </label>
          <div
            className={verifiedLinesOnly ? "hidden" : "grid grid-cols-2 gap-2"}
          >
            {(["il", "uk"] as const).map((region) => (
              <label className="grid min-w-0 gap-1" key={region}>
                {regions[region]}
                <input
                  className={inputClass}
                  type="tel"
                  autoComplete="off"
                  dir="ltr"
                  maxLength={32}
                  value={value.dialNumbers?.[region] ?? ""}
                  onChange={(event) =>
                    change({
                      dialNumbers: {
                        ...value.dialNumbers,
                        [region]: event.currentTarget.value || undefined,
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
        </>
      )}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={shouldShowLobbyPin({
            showPin: value.showPin,
            pinRequired: requiredPin,
          })}
          disabled={requiredPin}
          onChange={(event) =>
            change({ showPin: requiredPin || event.currentTarget.checked })
          }
        />
        {t("extensions:lobbyJoin.showPin")}
      </label>
      {requiredPin && (
        <p className="text-muted-foreground text-xs">
          {t("extensions:lobbyJoin.pinRequired")}
        </p>
      )}
      {showWeb && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.showQr ?? true}
            onChange={(event) =>
              change({ showQr: event.currentTarget.checked })
            }
          />
          {t("game:showQrCode")}
        </label>
      )}
      <label className="grid gap-1">
        {t("extensions:lobbyJoin.playerDisplay", "Player names on screen")}
        <select
          className={inputClass}
          value={value.playerDisplay ?? "hidden"}
          onChange={(event) =>
            change({
              playerDisplay: event.currentTarget.value as
                "hidden" | "connected" | "registered",
            })
          }
        >
          <option value="hidden">
            {t("extensions:lobbyJoin.hidePlayers", "Hide names")}
          </option>
          <option value="connected">
            {t(
              "extensions:lobbyJoin.connectedPlayers",
              "Connected players only",
            )}
          </option>
          <option value="registered">
            {t(
              "extensions:lobbyJoin.registeredPlayers",
              "All pre-registered players",
            )}
          </option>
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={value.showConnectionStrip !== false}
          onChange={(event) =>
            change({ showConnectionStrip: event.currentTarget.checked })
          }
        />
        {t("extensions:lobbyJoin.showConnectionStrip", "Show connection strip")}
      </label>
      {value.showConnectionStrip !== false &&
        value.playerDisplay &&
        value.playerDisplay !== "hidden" && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={value.showRecentPlayers === true}
              onChange={(event) =>
                change({ showRecentPlayers: event.currentTarget.checked })
              }
            />
            {t(
              "extensions:lobbyJoin.showRecentPlayers",
              "Show recent players in the strip",
            )}
          </label>
        )}
      {value.playerDisplay !== undefined &&
        value.playerDisplay !== "hidden" && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={value.animateConnections ?? true}
              onChange={(event) =>
                change({ animateConnections: event.currentTarget.checked })
              }
            />
            {t(
              "extensions:lobbyJoin.animateConnections",
              "Animate new connections",
            )}
          </label>
        )}
    </fieldset>
  )
}
