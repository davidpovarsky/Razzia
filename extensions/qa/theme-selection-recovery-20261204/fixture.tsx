import { useState, type ComponentProps } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { setToken, getClientId } from "@razzia/web/lib/session"
import { PublishedCompositionSelect } from "../../src/components/theme-builder/PublishedCompositionSelect"
import { builderDocumentFixture } from "../../src/components/theme-builder/document.fixture"
import { builderDigest } from "../../src/components/theme-builder/document"

const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: {} } },
  interpolation: { escapeValue: false },
})
const documentFor = (account: string) => {
  const document = builderDocumentFixture()
  document.id = `theme-${account}`
  document.name = `Synthetic Theme ${account}`

  return {
    document,
    digest: builderDigest(document),
    version: "1.0.0",
    admission: { rendererBuildSha256: "0".repeat(64) },
  }
}
const publications = { a: documentFor("a"), b: documentFor("b") }
const account = (id: string) =>
  setToken(
    `local.${btoa(
      JSON.stringify({
        sub: `synthetic-${id}`,
        exp: Math.floor(Date.now() / 1000) + 3600,
        role: "manager",
      }),
    )}.synthetic`,
  )
account("a")
interface SelectionRecord {
  account: ReturnType<typeof getClientId>
  value: Parameters<
    ComponentProps<typeof PublishedCompositionSelect>["onSelect"]
  >[0]
}
const selected: SelectionRecord[] = []
let redraw: () => void = () => undefined
function App() {
  const [revision, setRevision] = useState(0)
  redraw = () => setRevision((n) => n + 1)

  return (
    <I18nextProvider i18n={i18n}>
      <main data-revision={revision}>
        <PublishedCompositionSelect
          onSelect={(value) => selected.push({ account: getClientId(), value })}
        />
      </main>
    </I18nextProvider>
  )
}
const root = document.getElementById("root")

if (!root) {
  throw new Error("Theme-selection fixture root is missing")
}

createRoot(root).render(<App />)
Object.assign(window, {
  themeSelectionQA: {
    publications,
    account(id: string) {
      account(id)
      flushSync(() => redraw())
    },
    selected: () => selected,
    current: () => getClientId(),
  },
})
