import { mount } from "/renderer.mjs"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../../src/core/show-authoring-convert"
import { normalizeApplicationPreviewDraft } from "../../src/core/show-library/application-preview-input"
import { resolveApplicationPreviewPlan } from "../../src/core/show-library/application-preview-resolve"
import { compileFullShowPreviewTimeline } from "../../src/core/show-library/full-show-preview-timeline"
import { createEditorPreviewSnapshot } from "../../src/presentation/show-library-preview/editor-preview-snapshot"

function requireFixtureValue<T>(
  value: T | null | undefined,
  message: string,
): T {
  if (value === null || value === undefined) {
    throw new TypeError(message)
  }

  return value
}

const surface = requireFixtureValue(document.getElementById("surface"), "Missing native preview surface")
const css = await fetch("/renderer.css").then((r) => r.text())
let unavailable = 0
let runtime: ReturnType<typeof mount> | undefined = undefined
interface ParityCurrent {
  native: NonNullable<ReturnType<typeof authoredShowToNativeBundleDraft>["bundleDraft"]>
  show: NonNullable<ReturnType<typeof createEditorPreviewSnapshot>>["show"]
  role: NonNullable<ParityLoadOptions["role"]>
  plan: ReturnType<typeof resolveApplicationPreviewPlan>
}
let current: ParityCurrent | undefined = undefined
let epoch = 0
function showSource(count = 5) {
  return {
    format: "tada-show",
    version: 1,
    title: "Native preview parity",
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
        correctAnswers: [4],
      },
    ],
  }
}
async function seek(phase: string) {
  const chapters = compileFullShowPreviewTimeline(requireFixtureValue(current, "Native preview has not loaded").show)
  const chapterIndex = chapters.findIndex((c) => c.phase === phase)

  if (chapterIndex < 0 || !runtime) {
    throw new Error("Missing native chapter")
  }

  const outcome = await runtime.update({
    show: requireFixtureValue(current, "Native preview has not loaded").show,
    chapterIndex,
    role: requireFixtureValue(current, "Native preview has not loaded").role,
    locale: "en",
    reducedMotion: true,
    soundEnabled: false,
    audioContext: "gameplay",
    mediaRevealed: false,
    clock: {
      epoch: (epoch += 1),
      sequence: 1,
      elapsedMs: 0,
      deadlineMs: phase === "voting" ? 20000 : null,
      paused: true,
    },
  })

  return {
    outcome,
    unavailable,
    phase,
    question: requireFixtureValue(current, "Native preview has not loaded").native.quizz.questions[0],
  }
}
interface ParityLoadOptions {
  theme: string
  kind?: string
  role?: "manager" | "player" | "spectator"
  survey?: boolean
  inputMode?: "input" | "slider"
  target?: number
}
Object.assign(window, {
  nativeParity: {
    async load({
      theme,
      kind = "estimation",
      role = "manager",
      survey = false,
      inputMode = "input",
      target = -12.5,
    }: ParityLoadOptions) {
      runtime?.dispose()
      runtime = mount(surface, css, () => {
        unavailable += 1
      })
      const converted = authoredShowToNativeBundleDraft(showSource())

      if (!converted.bundleDraft) {
        throw new Error("Missing native bundle")
      }

      const native = converted.bundleDraft

      if (kind === "estimation") {
        native.quizz.questions[0] = {
          ...native.quizz.questions[0],
          type: "estimation",
          playMode: survey ? "survey" : "quiz",
          question: survey
            ? "What is your estimate?"
            : "Estimate the temperature",
          answers: [],
          solutions: survey ? undefined : [target],
          options: { inputMode, min: -100, max: 100, step: 0.25, margin: 1.5 },
        }
      }

      const authored = nativeBundleToAuthoredShow(native)
      authored.defaults = {
        ...authored.defaults,
        showTheme: { id: theme, version: "1.0.0", overrides: {} },
      }
      const snapshot = createEditorPreviewSnapshot(
        authored,
        native.extras.timeline,
      )

      if (!snapshot) {
        throw new Error("Valid native question was rejected by the editor")
      }

      const draft = normalizeApplicationPreviewDraft(
        {
          source: {
            kind: "account-owned",
            quizId: "native-parity",
            immutableRevision: "a".repeat(64),
          },
          show: snapshot.show,
          assets: [],
        },
        { role: "manager", locale: "en", reducedMotion: true },
      )
      const plan = resolveApplicationPreviewPlan(draft)

      if (plan.resolution.kind !== "exact") {
        throw new Error("Native question has no exact preview")
      }

      current = { native, show: snapshot.show, role, plan }

      return { plan, question: native.quizz.questions[0], show: snapshot.show }
    },
    seek,
    async rejectChoices(count: number) {
      const show = showSource(count)
      const converted = authoredShowToNativeBundleDraft(show)
      let admission = "",
        renderer = ""

      try {
        normalizeApplicationPreviewDraft(
          {
            source: {
              kind: "account-owned",
              quizId: "unsupported",
              immutableRevision: "a".repeat(64),
            },
            show,
            assets: [],
          },
          { role: "manager", locale: "en", reducedMotion: true },
        )
      } catch (error) {
        admission = String(error)
      }

      try {
        await runtime?.update({
          show,
          chapterIndex: 0,
          role: "manager",
          locale: "en",
          reducedMotion: true,
          soundEnabled: false,
          clock: {
            epoch: (epoch += 1),
            sequence: 1,
            elapsedMs: 0,
            deadlineMs: null,
            paused: true,
          },
        })
      } catch (error) {
        renderer = String(error)
      }

      return {
        converted,
        admission,
        renderer,
        editorFallback: createEditorPreviewSnapshot(show) === null,
        unavailable,
      }
    },
    status: () => ({ unavailable }),
    dispose: () => runtime?.dispose(),
  },
})
