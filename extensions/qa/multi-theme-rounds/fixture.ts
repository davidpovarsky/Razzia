import { mount } from "/renderer.mjs"
import { createEditorPreviewSnapshot } from "../../src/presentation/show-library-preview/editor-preview-snapshot"
import { normalizeApplicationPreviewDraft } from "../../src/core/show-library/application-preview-input"
import { resolveApplicationPreviewPlan } from "../../src/core/show-library/application-preview-resolve"
import { compileFullShowPreviewTimeline } from "../../src/core/show-library/full-show-preview-timeline"

const family = { id: "family-mixup", version: "1.1.0" }
const royal = { id: "royal-quiz", version: "1.1.0" }
const source = {
  format: "tada-show",
  version: 1,
  title: "Multi-theme QA",
  baseGameMode: "quiz",
  settings: [],
  defaults: {
    showTheme: { id: "tadazz-classic", version: "1.0.0", overrides: {} },
  },
  cards: [
    ...Array.from({ length: 5 }, (_, i) => ({
      key: `Q${i}`,
      kind: "quiz",
      question: `Round question ${i + 1}`,
      questionType: "single",
      timeSeconds: 20,
      answers: [{ text: "First answer" }, { text: "Second answer" }],
      correctAnswers: [1],
      ...(i === 2
        ? { themeAssignment: { card: royal } }
        : i === 4
          ? { themeAssignment: { round: "default" } }
          : {}),
    })),
  ],
}
source.cards.splice(1, 0, {
  key: "ROUND2",
  kind: "transition",
  title: "Family round",
  durationMs: 2000,
  advance: "manual",
  themeAssignment: { round: family },
} as any)
const snapshot = createEditorPreviewSnapshot(source)

if (!snapshot) {
  throw new Error("invalid mixed show")
}

const draft = normalizeApplicationPreviewDraft(
  {
    source: {
      kind: "account-owned",
      quizId: "mixed-qa",
      immutableRevision: "a".repeat(64),
    },
    show: snapshot.show,
    assets: [],
  },
  { role: "manager", locale: "en", reducedMotion: true },
)

if (resolveApplicationPreviewPlan(draft).resolution.kind !== "exact") {
  throw new Error("mixed show not admitted")
}

const chapters = compileFullShowPreviewTimeline(snapshot.show)
const css = await fetch("/renderer.css").then((r) => r.text())
let unavailable = 0
let epoch = 0
const runtime = mount(document.getElementById("surface")!, css, () => {
  unavailable++
})
Object.assign(window, {
  mixedQA: {
    async seek(key: string, phase: string, role = "manager", locale = "en") {
      const chapterIndex = chapters.findIndex(
        (c) => c.authoredKey === key && c.phase === phase,
      )

      if (chapterIndex < 0) {
        throw new Error("missing chapter")
      }

      const outcome = await runtime.update({
        show: snapshot.show,
        chapterIndex,
        role,
        locale,
        reducedMotion: true,
        soundEnabled: false,
        audioContext: "gameplay",
        mediaRevealed: false,
        clock: {
          epoch: ++epoch,
          sequence: 1,
          elapsedMs: 0,
          deadlineMs: phase === "voting" ? 20000 : null,
          paused: true,
        },
      })

      return { outcome, unavailable }
    },
    status: () => ({ unavailable }),
    dispose: () => runtime.dispose(),
  },
})
