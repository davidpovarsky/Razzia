import { mount as compiledMount } from "/renderer.mjs"
import type { mount as mountApplicationPreview } from "../../src/presentation/show-library-preview/application-runtime-entry"
import type { ApplicationPreviewFrame } from "../../src/core/show-library/application-preview-schema"
import { createRoot } from "react-dom/client"
import { PlatformThemeProvider } from "@razzia/extensions/platform-ui"
import "../../../packages/web/src/features/quizz/components/studio/studio-next.css"
import { useState, type ComponentProps } from "react"
import i18next from "i18next"
import { I18nextProvider } from "react-i18next"
import { BackgroundTreatmentLayers } from "../../src/presentation/background/BackgroundTreatmentLayers"
import { BackgroundFillControls } from "../../../packages/web/src/features/quizz/components/studio/background-fill-controls"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../../src/core/show-authoring-convert"
import { normalizeApplicationPreviewDraft } from "../../src/core/show-library/application-preview-input"
import { resolveApplicationPreviewPlan } from "../../src/core/show-library/application-preview-resolve"
import { compileFullShowPreviewTimeline } from "../../src/core/show-library/full-show-preview-timeline"
import { createEditorPreviewSnapshot } from "../../src/presentation/show-library-preview/editor-preview-snapshot"
import type { BackgroundFill } from "../../src/core/background-fill"
import type { BackgroundTreatment } from "../../src/core/background-treatment"
import { TadazzQuestionTransition } from "../../src/presentation/tadazz-show/question-transition"
import en from "../../src/locales/en/extensions.json"
import he from "../../src/locales/he/extensions.json"
import de from "../../src/locales/de/extensions.json"
import es from "../../src/locales/es/extensions.json"
import fr from "../../src/locales/fr/extensions.json"
import it from "../../src/locales/it/extensions.json"
import ja from "../../src/locales/ja/extensions.json"
import tr from "../../src/locales/tr/extensions.json"
import vi from "../../src/locales/vi/extensions.json"

// The browser driver verifies the compiled renderer bytes before loading this module.
const mount = compiledMount as typeof mountApplicationPreview
const surface = document.getElementById("surface")
const panel = document.getElementById("panel")
const layerSurface = document.getElementById("layers")

if (!surface || !panel || !layerSurface) {
  throw Error("Missing background fixture containers")
}

const css = await fetch("/renderer.css").then((response) => response.text())
const i18n = i18next.createInstance()
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  defaultNS: "extensions",
  resources: Object.fromEntries(
    Object.entries({ en, he, de, es, fr, it, ja, tr, vi }).map(
      ([language, extensions]) => [language, { extensions }],
    ),
  ),
})
let runtime: ReturnType<typeof mount> | undefined = undefined
let current: Pick<ApplicationPreviewFrame, "show" | "role"> | undefined =
  undefined
let epoch = 0
let unavailable = 0
let missingImages = 0
let controlValue: BackgroundFill | undefined = undefined
const controls = createRoot(panel)
const layers = createRoot(layerSurface)
const nextPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
function showOnly(name: string) {
  surface.style.display = name === "native" ? "block" : "none"
  panel.style.display = name === "controls" ? "block" : "none"
  layerSurface.style.display = name === "layers" ? "block" : "none"
}
function Controls({ initial }: { initial?: BackgroundFill }) {
  const [value, setValue] = useState(initial)

  return (
    <I18nextProvider i18n={i18n}>
      <PlatformThemeProvider
        context="platform.studio"
        appearance="light"
        dir={i18n.language === "he" ? "rtl" : "ltr"}
      >
        <div className="native-editor-shell studio-next relative flex max-w-full flex-col">
          <div className="studio-next-page bg-muted flex min-w-0 flex-1 flex-col overflow-y-auto p-6 md:p-10">
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
              <BackgroundFillControls
                value={value}
                canReset={Boolean(value)}
                onChange={(next) => {
                  controlValue = next
                  setValue(next)
                }}
              />
            </div>
          </div>
        </div>
      </PlatformThemeProvider>
    </I18nextProvider>
  )
}
Object.assign(window, {
  backgroundQA: {
    async load({
      theme = "tadazz-classic",
      count = 4,
      version = "1.0.0",
      fill,
      sourceMode = "card",
      image = "/media/bright.png",
      treatment,
      role = "manager",
    }: {
      theme?: string
      count?: number
      version?: string
      fill?: BackgroundFill
      sourceMode?: "card" | "global"
      image?: string
      treatment?: BackgroundTreatment
      role?: ApplicationPreviewFrame["role"]
    }) {
      showOnly("native")
      runtime?.dispose()
      runtime = mount(surface, css, () => {
        unavailable += 1
      })
      const source = {
        format: "tada-show",
        version: 1,
        title: "Background rendering",
        baseGameMode: "quiz",
        settings: [],
        cards: [
          {
            key: "Q01",
            kind: "quiz",
            question: "Which answer is correct?",
            questionType: "single",
            timeSeconds: 20,
            answers: Array.from({ length: count }, (_, i) => ({
              text: `Choice ${i + 1}`,
            })),
            correctAnswers: [1],
          },
        ],
      }
      const converted = authoredShowToNativeBundleDraft(source)

      if (!converted.bundleDraft) {
        throw Error(
          `Missing native draft: ${JSON.stringify(converted.diagnostics)}`,
        )
      }

      const native = converted.bundleDraft
      const [id] = native.extras.questionIds

      if (sourceMode === "card") {
        native.extras.perQuestion[id] = {
          ...native.extras.perQuestion[id],
          background: {
            ...(fill ? { fill } : { url: image }),
            fit: "cover",
            position: "center",
            overlayOpacity: 0,
            ...(treatment ? { treatment } : {}),
          },
        }
      }

      const authored = nativeBundleToAuthoredShow(native)
      authored.defaults = {
        ...authored.defaults,
        showTheme: {
          id: theme,
          version,
          overrides:
            sourceMode === "global"
              ? {
                  slots: Object.fromEntries(
                    [
                      "question",
                      "answerCards",
                      "voting",
                      "resultsReveal",
                      "personalResult",
                    ].map((slot) => [slot, { fill, inheritance: "extended" }]),
                  ),
                }
              : {},
        },
      }
      const snapshot = createEditorPreviewSnapshot(
        authored,
        native.extras.timeline,
      )

      if (!snapshot) {
        throw Error("Background metadata was rejected by editor snapshot")
      }

      const assets = []

      if (!fill) {
        const imageResponse = await fetch(image)

        if (!imageResponse.ok) {
          throw Error("Fixture image unavailable")
        }

        const imageBytes = await imageResponse.arrayBuffer()
        const imageHash = Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", imageBytes)),
          (value) => value.toString(16).padStart(2, "0"),
        ).join("")
        assets.push({
          url: image,
          bytes: imageBytes.byteLength,
          sha256: imageHash,
        })
      }

      const draft = normalizeApplicationPreviewDraft(
        {
          source: {
            kind: "account-owned",
            quizId: "background-fill-qa",
            immutableRevision: "b".repeat(64),
          },
          show: snapshot.show,
          assets,
        },
        // Preview admission only accepts manager/spectator. The independent
        // renderer update below receives the requested native player role.
        {
          role: role === "player" ? "manager" : role,
          locale: "en",
          reducedMotion: true,
        },
      )
      const plan = resolveApplicationPreviewPlan(draft)

      if (plan.resolution.kind !== "exact") {
        throw Error("Background lost exact native preview")
      }

      current = { show: snapshot.show, role }

      return { plan: plan.resolution.kind }
    },
    async seek(phase = "voting") {
      if (!current) {
        throw Error("Missing native snapshot")
      }

      const chapters = compileFullShowPreviewTimeline(current.show)
      const chapterIndex = chapters.findIndex(
        (chapter) => chapter.phase === phase,
      )

      if (chapterIndex < 0 || !runtime) {
        throw Error("Missing native phase")
      }

      epoch += 1
      const result = await runtime.update({
        show: current.show,
        chapterIndex,
        role: current.role,
        locale: "en",
        reducedMotion: true,
        soundEnabled: false,
        audioContext: "gameplay",
        mediaRevealed: false,
        clock: {
          epoch,
          sequence: 1,
          elapsedMs: 0,
          deadlineMs: phase === "voting" ? 20000 : null,
          paused: true,
        },
      })

      return { result, unavailable }
    },
    async layer(options: ComponentProps<typeof BackgroundTreatmentLayers>) {
      showOnly("layers")
      layers.render(
        <div
          style={{
            position: "absolute",
            inset: 0,
            overflow: "hidden",
            background: "#333",
          }}
        >
          <BackgroundTreatmentLayers
            {...options}
            onUnavailable={() => {
              missingImages += 1
            }}
          />
          <h1
            id="foreground"
            style={{
              position: "relative",
              color: options.foreground ?? "#fff",
              padding: 30,
            }}
          >
            Readable foreground
          </h1>
        </div>,
      )
      await nextPaint()
    },
    async prepared(
      options: ComponentProps<typeof TadazzQuestionTransition>["backdrop"],
    ) {
      showOnly("layers")
      layers.render(
        <TadazzQuestionTransition
          label="Question 2"
          paused
          backdrop={options}
        />,
      )
      await nextPaint()
    },
    async unmountLayer() {
      layers.render(null)
      await nextPaint()
    },
    async controls(locale = "en", initial?: BackgroundFill) {
      showOnly("controls")
      await i18n.changeLanguage(locale)
      panel.dir = locale === "he" ? "rtl" : "ltr"
      controlValue = initial
      epoch += 1
      controls.render(
        <Controls key={`${locale}${epoch}`} initial={initial} />,
      )
      await nextPaint()
    },
    status: () => ({ unavailable, missingImages, controlValue }),
    dispose: () => {
      runtime?.dispose()
      controls.unmount()
      layers.unmount()
    },
  },
})
