import React, { StrictMode, useMemo, useState } from "react"
import { createRoot } from "react-dom/client"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { Direction } from "radix-ui"
import MediaLibrary from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary"
import { ThemeAudioOptions } from "@razzia/web/features/quizz/components/studio/theme-audio-options"
import type { ShowThemeAudioEvent, ThemeOverrides } from "../../src/core"
import {
  resolveShowTheme,
  themeSlotAsset,
} from "../../src/core/show-themes/resolve"
import { normalizeApplicationPreviewDraft } from "../../src/core/show-library/application-preview-input"
import { authoredFixture } from "../../src/core/show-library/preview-fixtures"
import { AudioCuePlayer } from "../../src/presentation/audio-cue-player"
import { ShowThemeScope } from "../../src/presentation/show-themes/context"
import { MockEditorProvider } from "./mock-editor-context"
import resources from "./fixture-locales.json"
const locale = new URLSearchParams(location.search).get("locale") ?? "en"
document.documentElement.lang = locale
document.documentElement.dir = locale === "he" ? "rtl" : "ltr"
const observation: Window["__catalogQA"] = {
  observed: [],
  plays: [],
  progress: [],
  associations: [],
  selected: null,
}
window.__catalogQA = observation
window.__pickerQA = observation
const qa = window.__catalogQA,
  OriginalAudio = window.Audio
window.Audio = new Proxy(OriginalAudio, {
  construct(_target, [url]: ConstructorParameters<typeof OriginalAudio>) {
    const element = new OriginalAudio(url),
      original = element.play.bind(element)
    element.play = () => {
      qa.plays.push({ url: element.src, loop: element.loop })

      return original()
    }
    for (const name of ["loadedmetadata", "timeupdate", "ended"]) {
      element.addEventListener(name, () =>
        qa.progress.push({
          event: name,
          url: element.src,
          time: element.currentTime,
          loop: element.loop,
          duration: element.duration,
          volume: element.volume,
        }),
      )
    }
    qa.observed.push(element)

    return element
  },
})
const originalFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  if (input === "/api/extensions/media/associate") {
    const body = init?.body

    if (typeof body !== "string") {
      throw new Error("Expected JSON text for fixture media association")
    }

    const association: unknown = JSON.parse(body)
    qa.associations.push(association)

    return Promise.resolve(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    )
  }

  return originalFetch(input, init)
}
await i18next.init({
  lng: locale,
  fallbackLng: "en",
  resources,
  defaultNS: "common",
  interpolation: { escapeValue: false },
})
const query = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
})
function Fixture() {
  const [overrides, setOverrides] = useState<ThemeOverrides>({}),
    [picking, setPicking] = useState(false),
    [enabled, setEnabled] = useState(false),
    [mounted, setMounted] = useState(true)
  const selection = useMemo(
    () => ({ id: "tadazz-classic", version: "1.0.0", overrides }),
    [overrides],
  )
  const theme = useMemo(
    () => resolveShowTheme({ selection, role: "spectator" }),
    [selection],
  )
  const normalized = useMemo(() => {
    try {
      return normalizeApplicationPreviewDraft(
        {
          source: {
            kind: "account-owned",
            quizId: "isolated-catalogue",
            immutableRevision: "a".repeat(64),
          },
          show: {
            ...authoredFixture(4, 1),
            defaults: { showTheme: selection },
          },
          assets: [],
        },
        { role: "spectator", locale, reducedMotion: false },
      )
    } catch (error) {
      return { error: String(error) }
    }
  }, [selection])
  qa.selection = selection
  qa.theme = theme
  qa.normalized = normalized
  const change = (
    event: ShowThemeAudioEvent,
    value: NonNullable<ThemeOverrides["audio"]>[ShowThemeAudioEvent],
  ) =>
    setOverrides((old) => ({
      ...old,
      audio: { ...old.audio, [event]: value },
    }))
  const emit = (name: string) =>
    window.dispatchEvent(
      new CustomEvent("tadazz:sfx", {
        detail: { name, identity: crypto.randomUUID() },
      }),
    )

  return (
    <main
      style={{
        padding: 24,
        fontFamily: "sans-serif",
        maxWidth: 1000,
        margin: "auto",
      }}
    >
      <h1>Catalogue consumer acceptance fixture</h1>
      <ThemeAudioOptions
        theme={theme}
        event="answersMusic"
        value={overrides.audio?.answersMusic}
        onChange={(value) => change("answersMusic", value)}
      />
      <ThemeAudioOptions
        theme={theme}
        event="revealResults"
        value={overrides.audio?.revealResults}
        onChange={(value) => change("revealResults", value)}
      />
      <button id="choose-background" onClick={() => setPicking(true)}>
        Choose background
      </button>
      <MediaLibrary
        open={picking}
        onOpenChange={setPicking}
        acceptType="image"
        onSelect={(item) => {
          setOverrides((old) => ({
            ...old,
            slots: {
              question: {
                mediaUrl: item.url,
                fit: "cover",
                inheritance: "extended",
              },
            },
          }))
          setPicking(false)
        }}
      />
      <button id="play-selected" onClick={() => setEnabled(true)}>
        Play selected
      </button>
      <button id="pause-selected" onClick={() => setEnabled(false)}>
        Pause selected
      </button>
      <button id="emit-reveal" onClick={() => emit("survey-reveal")}>
        Reveal
      </button>
      <button id="emit-expiry" onClick={() => emit("timer-ended")}>
        Timer expiry
      </button>
      <button id="close-stage" onClick={() => setMounted(false)}>
        Close stage
      </button>
      <output id="diagnostics">{JSON.stringify(theme.diagnostics)}</output>
      {themeSlotAsset(theme, "question", "backgroundAssetId") && (
        <img
          id="selected-backdrop"
          src={themeSlotAsset(theme, "question", "backgroundAssetId")}
          style={{
            width: "100%",
            maxWidth: 800,
            aspectRatio: "16/9",
            objectFit: "cover",
          }}
        />
      )}
      {mounted && (
        <ShowThemeScope theme={theme}>
          <AudioCuePlayer
            audioContext="gallery-preview"
            cueId="answersMusic"
            soundtrackSlot="voting"
            activeCardKey="catalogue-question"
            phase="voting"
            paused={!enabled}
            autoPlay={enabled}
          />
        </ShowThemeScope>
      )}
    </main>
  )
}
const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing catalogue fixture root")
}

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18next}>
      <Direction.Provider dir={locale === "he" ? "rtl" : "ltr"}>
        <QueryClientProvider client={query}>
          <MockEditorProvider>
            <Fixture />
          </MockEditorProvider>
        </QueryClientProvider>
      </Direction.Provider>
    </I18nextProvider>
  </StrictMode>,
)
