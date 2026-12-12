import { useState } from "react"
import { createRoot } from "react-dom/client"
import { useForm, FormProvider } from "react-hook-form"
import { useTranslation } from "react-i18next"
import i18n from "@qa/source/packages/web/src/i18n"
import "@qa/source/packages/web/src/index.css"
import "@fontsource-variable/rubik/wght.css"
import "@qa/source/packages/web/src/features/quizz/components/studio/studio-next.css"
import { ApplicationDirection } from "@qa/source/packages/web/src/components/ApplicationDirection"
import { PlatformThemeProvider } from "@qa/source/extensions/src/platform-ui"
import { StudioQuestionImportControls } from "@qa/source/packages/web/src/features/quizz/components/studio/studio-question-import-controls"
import { values, fixtureStatus } from "./context"

interface EditorToolbarScenario {
  id: string
  width: number
  locale?: string
}

interface EditorToolbarConfiguration extends EditorToolbarScenario {
  locale: string
}

interface EditorToolbarApi {
  configure: (next: EditorToolbarConfiguration) => Promise<void>
  sample: () => {
    scenario: EditorToolbarScenario
    locale: typeof i18n.language
    dir: ReturnType<typeof i18n.dir>
    synthetic: boolean
    status: ReturnType<typeof fixtureStatus>
  }
}

declare global {
  interface Window {
    editorToolbarQA?: EditorToolbarApi
  }
}

function Fixture() {
  const { i18n: localeI18n } = useTranslation()
  const [scenario, setScenario] = useState({ id: "narrow-sidebar", width: 235 })
  const form = useForm({ defaultValues: values })
  window.editorToolbarQA = {
    configure: async (next: { id: string; width: number; locale: string }) => {
      await localeI18n.changeLanguage(next.locale)
      setScenario(next)
      await new Promise<void>((r) => {
        requestAnimationFrame(() => requestAnimationFrame(() => r()))
      })
      await document.fonts.ready
    },
    sample: () => ({
      scenario,
      locale: localeI18n.language,
      dir: localeI18n.dir(),
      synthetic: true,
      status: fixtureStatus(),
    }),
  }

  return (
    <ApplicationDirection>
      <PlatformThemeProvider
        context="platform.studio"
        appearance="light"
        dir={localeI18n.dir()}
      >
        <FormProvider {...form}>
          <main
            className="studio-next native-editor-shell"
            dir={localeI18n.dir()}
          >
            <p
              data-qa-label
              style={{ margin: 0, padding: "16px 20px", fontSize: 14 }}
            >
              QA — actual Studio import and shuffle controls · synthetic memory
              only
            </p>
            <section
              className="editor-workspace-panel"
              data-testid="editor-panel-timeline"
              data-docked="true"
              style={{
                width: scenario.width,
                maxWidth: "100%",
                border: "1px solid var(--sn-line)",
                marginInline: scenario.id === "phone" ? 0 : 20,
              }}
            >
              <header className="editor-workspace-panel-heading">
                <strong>QA · {scenario.id}</strong>
              </header>
              <div
                className="editor-workspace-panel-body"
                style={{ overflowY: "auto" }}
              >
                <div className="ux-add-screen studio-next-add-screen">
                  <StudioQuestionImportControls />
                </div>
              </div>
            </section>
          </main>
        </FormProvider>
      </PlatformThemeProvider>
    </ApplicationDirection>
  )
}

if (!i18n.isInitialized) {
  await new Promise<void>((r) => {
    i18n.on("initialized", () => r())
  })
}

const rootElement = document.getElementById("root")

if (!rootElement) {
  throw new Error('Editor toolbar QA root element "#root" is missing')
}

createRoot(rootElement).render(<Fixture />)
