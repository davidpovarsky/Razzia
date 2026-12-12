import React, { useState } from "react"
import { createRoot } from "react-dom/client"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { PlatformThemeProvider } from "@razzia/extensions/platform-ui"
import { createPlatformAudioExtras } from "@razzia/extensions/core"
import { SoundPackSettings } from "@razzia/web/features/quizz/components/studio/sound-pack-settings"
import { FixtureEditor, type FixtureExtras } from "./fixture-context"
import "./fixture.css"
import de from "../../src/locales/de/extensions.json"
import en from "../../src/locales/en/extensions.json"
import es from "../../src/locales/es/extensions.json"
import fr from "../../src/locales/fr/extensions.json"
import he from "../../src/locales/he/extensions.json"
import it from "../../src/locales/it/extensions.json"
import ja from "../../src/locales/ja/extensions.json"
import tr from "../../src/locales/tr/extensions.json"
import vi from "../../src/locales/vi/extensions.json"

const resources = { de, en, es, fr, he, it, ja, tr, vi }
await i18next.init({
  lng: "en",
  fallbackLng: "en",
  defaultNS: "extensions",
  resources: Object.fromEntries(
    Object.entries(resources).map(([locale, extensions]) => [
      locale,
      { extensions },
    ]),
  ),
  interpolation: { escapeValue: false },
})
const players: HTMLAudioElement[] = []
const OriginalAudio = window.Audio
window.Audio = new Proxy(OriginalAudio, {
  construct(_target, [source]: ConstructorParameters<typeof OriginalAudio>) {
    const player = new OriginalAudio(source)
    players.push(player)

    return player
  },
})

function Fixture() {
  const [quizzId, setGame] = useState("mood-synthetic-show-a")
  const [locale, setLocale] = useState("en")
  const [fills, setFills] = useState<unknown[]>([])
  const [extras, setExtras] = useState<FixtureExtras>(() => {
    const audio = createPlatformAudioExtras()
    audio.cues.start = { ...audio.cues.start, enabled: false }
    audio.effects = { "timer-ended": { mode: "mute", volume: 0, loop: false } }

    return {
      audio,
      perQuestion: {
        "00000000-0000-4000-8000-000000000001": {
          audioCues: { answersMusic: { mode: "mute", volume: 0, loop: false } },
        },
      },
    }
  })
  Object.assign(window, {
    moodQa: {
      snapshot: () => structuredClone({ extras, quizzId, fills }),
      players: () =>
        players.map((player) => ({
          paused: player.paused,
          currentTime: player.currentTime,
          readyState: player.readyState,
          src: player.getAttribute("src"),
          loop: player.loop,
          volume: player.volume,
        })),
      setGame,
      language: async (nextLocale: string) => {
        document.documentElement.lang = nextLocale
        document.documentElement.dir = nextLocale === "he" ? "rtl" : "ltr"
        setLocale(nextLocale)
        await i18next.changeLanguage(nextLocale)
      },
    },
  })

  return (
    <I18nextProvider i18n={i18next}>
      <FixtureEditor.Provider value={{ extras, setExtras, quizzId }}>
        <PlatformThemeProvider
          context="platform.studio"
          appearance="light"
          dir={locale === "he" ? "rtl" : "ltr"}
        >
          <div
            className="native-editor-shell studio-next relative flex max-w-full flex-col"
            dir={locale === "he" ? "rtl" : "ltr"}
            data-mood-locale={locale}
          >
            <div className="studio-next-page bg-muted flex min-w-0 flex-1 flex-col overflow-y-auto p-6 md:p-10">
              <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
                <SoundPackSettings
                  onMoodBackgroundChange={(fill) =>
                    setFills((previous) => [...previous, fill])
                  }
                />
              </div>
            </div>
          </div>
        </PlatformThemeProvider>
      </FixtureEditor.Provider>
    </I18nextProvider>
  )
}
const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing mood fixture root")
}

createRoot(root).render(<Fixture />)
