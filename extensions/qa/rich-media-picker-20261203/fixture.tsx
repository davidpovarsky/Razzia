import React, { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { Direction } from "radix-ui"
import MediaLibrary from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary"
import { MockEditorProvider } from "./mock-editor-context"
import resources from "./fixture-locales.json"
const params = new URLSearchParams(location.search)
const locale = params.get("locale") ?? "en"
const rtl = locale === "he"
document.documentElement.lang = locale
document.documentElement.dir = rtl ? "rtl" : "ltr"
window.__pickerQA = {
  observed: [],
  plays: [],
  associations: [],
  selected: null,
}
const OriginalAudio = window.Audio
window.Audio = new Proxy(OriginalAudio, {
  construct(_target, [url]: ConstructorParameters<typeof OriginalAudio>) {
    const audio = new OriginalAudio(url)
    const original = audio.play.bind(audio)
    audio.play = () => {
      window.__pickerQA.plays.push({ url: audio.src, at: performance.now() })

      return original()
    }
    window.__pickerQA.observed.push(audio)

    return audio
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
    window.__pickerQA.associations.push(association)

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
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
})
function Fixture() {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(true)
  window.__pickerQA.close = () => setOpen(false)
  window.__pickerQA.unmount = () => setMounted(false)

  return (
    <main style={{ padding: 24, fontFamily: "sans-serif" }}>
      <button id="open-picker" onClick={() => setOpen(true)}>
        Open library
      </button>
      {mounted && (
        <MediaLibrary
          open={open}
          onOpenChange={setOpen}
          acceptType={params.get("accept") === "audio" ? "audio" : "all"}
          allowedBuiltinUrls={params.has("disable-builtins") ? [] : undefined}
          onSelect={(item) => {
            window.__pickerQA.selected = item
          }}
        />
      )}
    </main>
  )
}
const root = document.getElementById("root")

if (!root) {
  throw new Error("Missing picker fixture root")
}

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18next}>
      <Direction.Provider dir={rtl ? "rtl" : "ltr"}>
        <QueryClientProvider client={queryClient}>
          <MockEditorProvider>
            <Fixture />
          </MockEditorProvider>
        </QueryClientProvider>
      </Direction.Provider>
    </I18nextProvider>
  </StrictMode>,
)
