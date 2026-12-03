import { describe, expect, it } from "vitest"
import { MAX_ANSWERS } from "@razzia/common/constants"
import { quizzValidator } from "@razzia/common/validators/quizz"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "./show-authoring-convert"
import { tadaShowV1Schema } from "./show-authoring-schema"
import { authoredFixture } from "./show-library/preview-fixtures"
import { normalizeApplicationPreviewDraft } from "./show-library/application-preview-input"
import { resolveApplicationPreviewPlan } from "./show-library/application-preview-resolve"
import { getApplicationShowLibrary } from "./show-library/application-library"
import { createEditorPreviewSnapshot } from "../presentation/show-library-preview/editor-preview-snapshot"

const options = {
  inputMode: "input" as const,
  min: -100000,
  max: 100000,
  step: 0.25,
  margin: 1.5,
}

function nativeEstimation(
  target: number,
  mode: "quiz" | "survey" = "quiz",
  answers: string[] = [],
) {
  const base = authoredShowToNativeBundleDraft(authoredFixture(2, 1))

  if (!base.bundleDraft) {
    throw new Error("Missing valid native fixture")
  }

  const bundle = structuredClone(base.bundleDraft)
  bundle.quizz.questions[0] = {
    ...bundle.quizz.questions[0],
    type: "estimation",
    playMode: mode,
    answers,
    solutions: mode === "quiz" ? [target] : undefined,
    options,
  }
  expect(quizzValidator.safeParse(bundle.quizz).success).toBe(true)

  return bundle
}

function applicationDraft(show: unknown) {
  const input: unknown = JSON.parse(JSON.stringify(show))

  return normalizeApplicationPreviewDraft(
    {
      source: {
        kind: "account-owned",
        quizId: "estimation-parity",
        immutableRevision: "a".repeat(64),
      },
      show: input,
      assets: [],
    },
    { locale: "en", reducedMotion: true, role: "manager" },
  )
}

describe("native estimation authoring and application-preview parity", () => {
  it.each([-12.5, 0, 12345.75])(
    "roundtrips native numeric target %s without choice-index arithmetic",
    (target) => {
      const native = nativeEstimation(target)
      const authored = nativeBundleToAuthoredShow(native)
      expect(authored.cards[0]).toMatchObject({
        questionType: "estimation",
        answers: [],
        correctAnswers: [target],
        options,
      })
      const converted = authoredShowToNativeBundleDraft(authored)
      expect(converted.diagnostics).toEqual([])
      expect(converted.bundleDraft?.quizz).toEqual(native.quizz)
      const snapshot = createEditorPreviewSnapshot(
        authored,
        native.extras.timeline,
      )
      expect(snapshot?.chapters.map((c) => c.phase)).toEqual([
        "question",
        "answerCards",
        "voting",
        "voteLocked",
        "results",
      ])
      const plan = resolveApplicationPreviewPlan(applicationDraft(authored))
      expect(plan.resolution.kind).toBe("exact")
      expect(plan.capabilities.questions[0]).toMatchObject({
        questionType: "estimation",
        answerCount: null,
        support: "exact",
      })
    },
  )

  it("retains an estimation survey without inventing a target or choices", () => {
    const native = nativeEstimation(0, "survey")
    const authored = nativeBundleToAuthoredShow(native)
    expect(authored.cards[0]).toMatchObject({
      kind: "survey",
      questionType: "estimation",
      answers: [],
      options,
    })
    expect(
      authoredShowToNativeBundleDraft(authored).bundleDraft?.quizz,
    ).toEqual(native.quizz)
    expect(
      resolveApplicationPreviewPlan(applicationDraft(authored)).resolution.kind,
    ).toBe("exact")
  })

  it("preserves the v1 index convention in legacy nonempty estimation answers", () => {
    const authored = {
      ...authoredFixture(2, 1),
      cards: [
        {
          ...authoredFixture(2, 1).cards[0],
          questionType: "estimation",
          correctAnswers: [2],
          options,
        },
      ],
    }
    const native = authoredShowToNativeBundleDraft(authored)
    expect(native.bundleDraft?.quizz.questions[0].solutions).toEqual([1])
    expect(
      native.bundleDraft &&
        nativeBundleToAuthoredShow(native.bundleDraft).cards[0],
    ).toMatchObject({ correctAnswers: [2] })
    const existing = nativeEstimation(-12.5, "quiz", ["Legacy A", "Legacy B"])
    expect(
      authoredShowToNativeBundleDraft(nativeBundleToAuthoredShow(existing))
        .bundleDraft?.quizz,
    ).toEqual(existing.quizz)
  })

  it.each([
    { label: "zero step", options: { ...options, step: 0 }, solutions: [0] },
    {
      label: "negative margin",
      options: { ...options, margin: -1 },
      solutions: [0],
    },
    {
      label: "inverted range",
      options: { ...options, min: 10, max: -10 },
      solutions: [0],
    },
    { label: "out-of-range target", options, solutions: [200000] },
    { label: "multiple targets", options, solutions: [0, 1] },
  ])(
    "uses actual engine validation for $label",
    ({ options: badOptions, solutions }) => {
      const native = nativeEstimation(0)
      native.quizz.questions[0] = {
        ...native.quizz.questions[0],
        options: badOptions,
        solutions,
      }
      expect(quizzValidator.safeParse(native.quizz).success).toBe(false)
      const authored = nativeBundleToAuthoredShow(native)
      expect(tadaShowV1Schema.safeParse(authored).success).toBe(false)
      expect(authoredShowToNativeBundleDraft(authored).ok).toBe(false)
      expect(
        createEditorPreviewSnapshot(authored, native.extras.timeline),
      ).toBeNull()
    },
  )

  it("advertises and enforces the same five-choice boundary as the authoritative engine", () => {
    expect(MAX_ANSWERS).toBe(5)
    for (const component of getApplicationShowLibrary().components) {
      expect(component.capabilities.maxAnswers).toBe(MAX_ANSWERS)
    }
    for (const count of [2, MAX_ANSWERS]) {
      const show = authoredFixture(count, 1)
      expect(authoredShowToNativeBundleDraft(show).ok).toBe(true)
      expect(
        resolveApplicationPreviewPlan(applicationDraft(show)).resolution.kind,
      ).toBe("exact")
    }
    for (const count of [MAX_ANSWERS + 1, 64]) {
      const show = authoredFixture(count, 1)
      const converted = authoredShowToNativeBundleDraft(show)
      expect(converted.ok).toBe(false)
      expect(
        converted.diagnostics.some(
          (d) => d.message === "errors:quizz.tooManyAnswers",
        ),
      ).toBe(true)
      expect(() => applicationDraft(show)).toThrow(
        "errors:quizz.tooManyAnswers",
      )
      expect(createEditorPreviewSnapshot(show)).toBeNull()
      const native = authoredShowToNativeBundleDraft(
        authoredFixture(2, 1),
      ).bundleDraft!
      native.quizz.questions[0].answers = show.cards[0].answers.map(
        (a) => a.text,
      )
      expect(quizzValidator.safeParse(native.quizz).success).toBe(false)
    }
  })

  it.each([0, -1, 1.5, 3])(
    "continues rejecting invalid one-based choice solution %s",
    (correct) => {
      const show = authoredFixture(2, 1)
      show.cards[0].correctAnswers = [correct]
      expect(tadaShowV1Schema.safeParse(show).success).toBe(false)
    },
  )
})
