import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  runtimeSnapshotSchema,
  type RuntimeSnapshot,
} from "../../core/packages/protocol"
import { ThemeSDKProvider, type ThemeRuntime } from "./sdk-context"
import {
  AnswerCard,
  AnswerBadge,
  AnswerContent,
  AnswerButton,
  QuestionTitle,
  ResultMeter,
  ResultFill,
  ThemeQuestionDecoration,
  StoryTieChoices,
  RoomJoin,
  ThemeElement,
  ThemeStage,
  ThemeRuntimeBoundary,
  Timer,
  normalizedMediaRect,
  themeTokenStyle,
} from "./sdk-components"
import { themeControlLabels } from "./sdk-labels"
import { questionMotionKey } from "./sdk-motion"

const image = "data:image/png;base64,iVBORw0KGgo="
function snapshot(changes: Partial<RuntimeSnapshot> = {}): RuntimeSnapshot {
  return runtimeSnapshotSchema.parse({
    roomId: "room",
    questionId: "question",
    epoch: 2,
    sequence: 7,
    role: "spectator",
    phase: "voting",
    locale: "he",
    reducedMotion: false,
    title: "A show",
    question: "<question>",
    answers: [{ id: "red", label: "<answer>", image }],
    leaders: [],
    personalResult: null,
    serverTime: 1000,
    deadline: 11000,
    remainingMs: 10000,
    paused: false,
    canAnswer: false,
    labels: { submit: "Submit", waiting: "Wait", results: "Results" },
    ...changes,
  })
}
function render(
  child: Parameters<typeof renderToStaticMarkup>[0],
  changes: Partial<RuntimeSnapshot> = {},
) {
  const runtime: ThemeRuntime = {
    snapshot: snapshot(changes),
    asset: () => {
      throw new Error("Unavailable")
    },
    submitAnswer: () => {},
    submitEstimation: () => {},
    requestAudioCue: () => {},
    openJoinLink: () => {},
    resolveStoryTie: () => {},
    reportMediaLayout: () => {},
    selectElement: () => {},
  }

  return renderToStaticMarkup(
    createElement(ThemeSDKProvider, { runtime }, child),
  )
}

describe("theme SDK public presentation components", () => {
  it("uses semantic markers without replacing authored styling or exposing markup", () => {
    const html = render(
      createElement(
        ThemeStage,
        { className: "my-stage" },
        createElement(QuestionTitle, { style: { color: "red" } }),
        createElement(
          AnswerCard,
          { answerId: "red", className: "my-card" },
          createElement(AnswerBadge, { answerId: "red" }),
          createElement(AnswerContent, { answerId: "red" }),
        ),
      ),
    )
    expect(html).toContain('class="my-stage"')
    expect(html).toContain('dir="rtl"')
    expect(html).toContain('data-studio-element="answer:0"')
    expect(html).toContain('data-studio-element="answer-badge:0"')
    expect(html).toContain('class="my-card"')
    expect(html).toContain("&lt;question&gt;")
    expect(html).toContain("&lt;answer&gt;")
    expect(html).toContain(image)
  })
  it.each(["he", "he-IL", "HE_il", "iw-IL"])(
    "inherits Hebrew direction even without ThemeStage (%s)",
    (locale) => {
      const html = render(
        createElement(
          ThemeRuntimeBoundary,
          null,
          createElement("section", { "data-custom-theme": "" }, "עברית"),
        ),
        { locale },
      )
      expect(html).toContain('lang="he"')
      expect(html).toContain('dir="rtl"')
      expect(html).toContain('data-custom-theme=""')
      expect(themeControlLabels(locale).estimate).toBe("התשובה שלכם")
      const fill = render(createElement(ResultFill, { answerId: "red" }), {
        locale,
        phase: "results",
        revealStage: "audience",
        answers: [{ id: "red", label: "A", percent: 40 }],
      })
      expect(fill).toContain("inset(0 0 0 60%)")
    },
  )
  it("uses LTR for English without ThemeStage and keeps the answer ID", () => {
    const html = render(
      createElement(
        ThemeRuntimeBoundary,
        null,
        createElement(AnswerCard, { answerId: "red" }),
      ),
      { locale: "en-GB" },
    )
    expect(html).toContain('lang="en"')
    expect(html).toContain('dir="ltr"')
    expect(html).toContain('data-studio-element="answer:0"')
  })
  it("does not expose correctness before the host reveal milestone", () => {
    for (const revealStage of ["pending", "audience"] as const) {
      const html = render(
        createElement(
          AnswerCard,
          { answerId: "red" },
          createElement(ResultMeter, { answerId: "red" }),
        ),
        {
          phase: "results",
          revealStage,
          answers: [{ id: "red", label: "A", percent: 40, correct: true }],
        },
      )
      expect(html).not.toContain("data-correct")

      if (revealStage === "pending") {
        expect(html).not.toContain('role="meter"')
      }
    }
    expect(
      render(createElement(AnswerCard, { answerId: "red" }), {
        phase: "results",
        revealStage: "correct",
        answers: [{ id: "red", label: "A", percent: 40, correct: true }],
      }),
    ).toContain('data-correct="true"')
  })
  it("uses the public percentage and authoritative timer snapshot", () => {
    const html = render(
      createElement(
        "div",
        null,
        createElement(ResultMeter, { answerId: "red" }),
        createElement(Timer, {}),
      ),
      {
        phase: "results",
        revealStage: "audience",
        remainingMs: 4150,
        paused: true,
        answers: [{ id: "red", label: "A", percent: 37.5 }],
      },
    )
    expect(html).toContain('aria-valuenow="37.5"')
    expect(html).toContain('data-remaining-ms="4150"')
    expect(html).toContain('data-paused="true">5')
  })
  it("keeps player controls disabled outside an open unpaused vote", () => {
    for (const changes of [
      { role: "manager" as const, canAnswer: true },
      {
        role: "player" as const,
        canAnswer: true,
        phase: "answerCards" as const,
      },
      { role: "player" as const, canAnswer: true, paused: true },
      { role: "player" as const, canAnswer: false },
    ]) {
      expect(
        render(createElement(AnswerButton, { answerId: "red" }), changes),
      ).toContain('disabled=""')
    }
    expect(
      render(createElement(AnswerButton, { answerId: "red" }), {
        role: "player",
        canAnswer: true,
      }),
    ).not.toContain('disabled=""')
  })
  it("renders actual QR and only available public joining routes", () => {
    const html = render(createElement(RoomJoin, {}), {
      phase: "lobby",
      joinUrl: "https://example.test/game",
      joinCode: "123456",
      joinPhoneNumber: "+1234567",
      lobbyInstructions: ["Welcome"],
    })
    expect(html).toContain("<svg")
    expect(html).toContain('data-tadazz-join-code="">123456')
    expect(html).toContain("+1234567")
    expect(html).toContain("Welcome")
    const phone = render(createElement(RoomJoin, {}), {
      joinPhoneNumber: "+1234567",
    })
    expect(phone).not.toContain("<svg")
    expect(phone).not.toContain("<a ")
  })
  it("uses approved image data and observes locked editable declarations", () => {
    const editableElements = [
      {
        id: "theme:crest",
        label: { en: "Crest" },
        properties: ["imageUrl" as const],
        locked: true,
      },
    ]
    const html = render(
      createElement(ThemeElement, { elementId: "theme:crest", image: true }),
      {
        presentation: {
          editableElements,
          elements: { "theme:crest": { imageUrl: "/media/crest.png" } },
          images: { "/media/crest.png": image },
        },
      },
    )
    expect(html).toContain('data-theme-element="theme:crest"')
    expect(html).not.toContain("data-studio-element")
    expect(html).toContain(image)
    expect(html).not.toContain('src="/media')
  })
  it("leaves source colors untouched while exposing shared tokens", () => {
    expect(themeTokenStyle(snapshot())).toEqual({})
    const tokens = {
      background: "#111",
      foreground: "#fff",
      accent: "#abc",
      fontId: "rubik" as const,
      stageAspect: "16:9" as const,
      imageSizing: "square-contain" as const,
      palette: Object.fromEntries(
        [
          "night",
          "purple",
          "violet",
          "pink",
          "blue",
          "royal",
          "lime",
          "gold",
          "cream",
          "ink",
        ].map((k) => [k, "#123"]),
      ) as NonNullable<
        NonNullable<RuntimeSnapshot["presentation"]>["tokens"]
      >["palette"],
      effects: "original-theme-v1" as const,
      contrast: "light-on-dark-with-selected-outline" as const,
    }
    const style = themeTokenStyle(snapshot({ presentation: { tokens } }))
    expect(style).not.toHaveProperty("background")
    expect(style).toHaveProperty("--show-theme-background", "#111")
    expect(style).toHaveProperty("--show-theme-night", "#123")
  })
  it("keeps entrance identity stable across phase epochs and clock snapshots", () => {
    const first = snapshot({ presentation: { answerEntranceKey: "q1-run2" } })
    const next = { ...first, epoch: 9, sequence: 10, phase: "results" as const }
    expect(questionMotionKey(first)).toBe(questionMotionKey(next))
    expect(
      questionMotionKey({
        ...first,
        presentation: { answerEntranceKey: "q1-run3" },
      }),
    ).not.toBe(questionMotionKey(first))
  })
  it("bounds trusted-media placement to the visible frame", () => {
    expect(
      normalizedMediaRect(
        { left: -10, top: 25, right: 50, bottom: 125 },
        100,
        100,
      ),
    ).toEqual({ x: 0, y: 0.25, width: 0.5, height: 0.75 })
    expect(
      normalizedMediaRect({ left: 0, top: 0, right: 0, bottom: 10 }, 100, 100),
    ).toBeNull()
    expect(
      normalizedMediaRect(
        { left: NaN, top: 0, right: 10, bottom: 10 },
        100,
        100,
      ),
    ).toBeNull()
  })
  it("reuses all nine native control language dictionaries", () => {
    for (const locale of [
      "en",
      "he",
      "de",
      "es",
      "fr",
      "it",
      "ja",
      "tr",
      "vi",
    ]) {
      const labels = themeControlLabels(locale)
      for (const value of [
        labels.time,
        labels.estimate,
        labels.join,
        labels.qr,
        labels.pin,
        labels.phone,
        labels.leaderboard,
        labels.selected,
        labels.seconds(3),
        labels.points(10),
        labels.rank(2),
      ]) {
        expect(value.length).toBeGreaterThan(0)
      }
    }
    expect(themeControlLabels("he-IL").estimate).toBe("התשובה שלכם")
    expect(themeControlLabels("en").rank(1)).toBe("1st place")
    expect(themeControlLabels("en").rank(11)).toBe("11th place")
    expect(themeControlLabels("invalid_locale").time).toBe("Time")
  })
  it("supports image-only silhouettes with an accessible alternative", () => {
    const html = render(createElement(AnswerContent, { answerId: "red" }), {
      answers: [
        {
          id: "red",
          label: "Hidden label",
          image,
          display: "image",
          imageTreatment: "silhouette",
          alt: "Recognize the shape",
        },
      ],
    })
    expect(html).toContain('alt="Recognize the shape"')
    expect(html).toContain("filter:brightness(0)")
    expect(html).not.toContain("<span>")
  })
  it("fills the full authored result surface at the public percentage", () => {
    const html = render(createElement(ResultFill, { answerId: "red" }), {
      phase: "results",
      revealStage: "audience",
      answers: [{ id: "red", label: "A", percent: 40 }],
    })
    expect(html).toContain("border-radius:inherit")
    expect(html).toContain("inset:0")
    expect(html).toContain("clip-path:inset(0 0 0 60%)")
    expect(
      render(createElement(ResultFill, { answerId: "red" }), {
        phase: "results",
        revealStage: "pending",
        answers: [{ id: "red", label: "A", percent: 40 }],
      }),
    ).toBe("")
  })
  it("shares the native decorative underline presets", () => {
    for (const preset of [
      "pulse-bar",
      "shimmer-line",
      "wave-dots",
      "glow-sweep",
    ] as const) {
      expect(
        render(createElement(ThemeQuestionDecoration, {}), {
          presentation: {
            questionDecoration: { enabled: true, preset, color: "#abcdef" },
          },
        }),
      ).toContain(`tada-underline-${preset}`)
    }
  })
  it("keeps Story tie selection under the live manager's authority", () => {
    const fullShow = {
      tieCandidates: [
        { answerIndex: 3, label: "Candidate", count: 2, percentage: 50 },
      ],
      tieResolvedIndex: null,
    }
    expect(
      render(createElement(StoryTieChoices, {}), {
        role: "manager",
        phase: "interlude",
        canResolveStoryTie: true,
        fullShow,
      }),
    ).not.toContain('disabled=""')
    for (const changes of [
      { role: "player" as const, canResolveStoryTie: true },
      {
        role: "manager" as const,
        phase: "voting" as const,
        canResolveStoryTie: true,
      },
      { role: "manager" as const, canResolveStoryTie: false },
      { role: "manager" as const, canResolveStoryTie: true, paused: true },
    ]) {
      expect(
        render(createElement(StoryTieChoices, {}), {
          phase: "interlude",
          ...changes,
          fullShow,
        }),
      ).toContain('disabled=""')
    }
    expect(
      render(createElement(StoryTieChoices, {}), {
        role: "manager",
        canResolveStoryTie: true,
        phase: "interlude",
        fullShow: { ...fullShow, tieResolvedIndex: 0 },
      }),
    ).toContain('disabled=""')
  })
})
