/** Synthetic public presentation only: no game socket, stored game or phone provider. */
import { createRef } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import "@fontsource-variable/rubik/wght.css"
import "../../../packages/web/src/index.css"
import { projectLobbyJoin } from "../../src/core/studio-timeline-schema"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
} from "../../src/core/show-themes/resolve"
import { showThemeRegistry } from "../../src/core/show-themes/registry"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import {
  NativeClassicLobbyPanel,
  NativeRazziaRoomPanel,
} from "../../src/presentation/show-library-preview/native-room-panel"
import { resolveRoomJoin } from "../../src/presentation/room-join/contract"
import { TadazzV4StageAdapter } from "../../src/presentation/tadazz-show/TadazzV4StageAdapter"
import type { TadazzStageHandle } from "../../src/presentation/tadazz-show/TadazzStage"
import LobbyPresentationSettings from "../../../packages/web/src/features/game/components/GameSettingsModal/LobbyPresentationSettings"
import en from "../../src/locales/en/extensions.json"
import he from "../../src/locales/he/extensions.json"

const i18n = createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  resources: {
    en: {
      extensions: en,
      game: {
        waitingForPlayers: "Waiting for players",
        gamePinLabel: "GAME PIN",
        joinInstruction: "JOIN AT",
        showQrCode: "Show QR code",
      },
      common: { connecting: "Connecting" },
      errors: { game: { locked: "Room locked" } },
    },
    he: {
      extensions: he,
      game: {
        waitingForPlayers: "ממתינים לשחקנים",
        gamePinLabel: "קוד החדר",
        joinInstruction: "להצטרפות",
        showQrCode: "הצגת קוד QR",
      },
      common: { connecting: "מתחבר" },
      errors: { game: { locked: "החדר נעול" } },
    },
  },
})
const rootElement = document.getElementById("root")

if (!rootElement) {
  throw new Error("Missing unified lobby fixture root")
}

const root = createRoot(rootElement)
const themes = showThemeRegistry
  .listLatest()
  .map(({ id, version, rendererId }) => ({ id, version, rendererId }))
const tick = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
let generation = 0
const nextGeneration = () => {
  generation += 1

  return generation
}

Object.assign(window, {
  pinThemes: themes,
  renderPinFixture: async (config: {
    id: string
    version: string
    role: "manager" | "spectator"
    mode: "phone-only" | "both" | "web-only"
    locked?: boolean
    language?: "en" | "he"
    settings?: boolean
    region?: "il" | "uk"
    roster?: boolean
    showQr?: boolean
    singleRegion?: boolean
  }) => {
    await i18n.changeLanguage(config.language ?? "en")
    document.documentElement.dir = config.language === "he" ? "rtl" : "ltr"
    const theme = resolveShowTheme({
      selection: { id: config.id, version: config.version },
      role: config.role,
    })
    const backdrop = resolveThemeBackdrop(theme, "lobby")
    const policy = {
      joinMode: config.mode,
      phoneRegion: config.region ?? "uk",
      showPin: config.mode === "web-only",
      showBothPhoneRegions: !config.singleRegion,
      showQr: config.showQr ?? true,
    } as const
    const directory = projectLobbyJoin(
      policy,
      undefined,
      () => undefined,
      (region) => (region === "uk" ? "+442079460000" : "+972795550000"),
    )
    const join = resolveRoomJoin({
      origin: "https://tadazz.com",
      inviteCode: "246810",
      role: config.role,
      locked: config.locked ?? false,
      directory,
    })
    const stage = createRef<TadazzStageHandle>()
    const native = theme.definition.rendererId === "razzia-native-stage"
    const publicRoster = config.roster
      ? {
          playerDisplay: "registered" as const,
          roster: Array.from({ length: 40 }, (_, index) => ({
            id: `synthetic-${index}`,
            label: `Synthetic Player ${index + 1}`,
            connected: index < 5,
          })),
        }
      : undefined
    const custom = (
      <NativeClassicLobbyPanel
        join={join}
        isManager={config.role === "manager"}
        fullShowData={publicRoster}
        tx={(_key, fallback) => fallback}
      />
    )
    flushSync(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <ShowThemeScope theme={theme}>
            {config.settings ? (
              <div
                style={{
                  margin: 20,
                  color: "#142650",
                  background: "white",
                  padding: 20,
                }}
              >
                <LobbyPresentationSettings
                  value={policy}
                  pinRequired={directory.pinRequired}
                  onChange={() => undefined}
                />
              </div>
            ) : (
              <div
                data-fixture-stage
                style={{
                  position: "relative",
                  width: "100vw",
                  height: "100dvh",
                  overflow: "hidden",
                  background: "#142650",
                  color: "#142650",
                  fontFamily: "Rubik Variable, sans-serif",
                }}
              >
                {native ? (
                  <div
                    style={{
                      display: "flex",
                      width: "100%",
                      height: "100%",
                      alignItems: "center",
                    }}
                  >
                    <NativeRazziaRoomPanel
                      join={join}
                      text="Waiting for players"
                    />
                  </div>
                ) : (
                  <TadazzV4StageAdapter
                    key={nextGeneration()}
                    ref={stage}
                    customScreen={custom}
                    themeSlot="lobby"
                    backdropUrl={backdrop.url}
                    backdropFit={backdrop.fit}
                    backdropPosition={backdrop.position}
                    backdropOverlayOpacity={backdrop.overlayOpacity}
                    backdropTreatment={backdrop.treatment}
                    backdropFill={backdrop.fill}
                    reducedMotion
                  />
                )}
              </div>
            )}
          </ShowThemeScope>
        </I18nextProvider>,
      ),
    )
    await tick()

    if (!native && !config.settings) {
      await stage.current?.showCustomScreen()
      await tick()
    }

    return { theme: theme.definition.id, role: config.role, directory, join }
  },
})
