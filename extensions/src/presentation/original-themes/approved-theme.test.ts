import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { beforeAll, describe, expect, it } from "vitest"
import { resolveShowTheme } from "../../core/show-themes/index"
import { ShowThemeScope } from "../show-themes/context"
import type { TadazzV4Data, TadazzV4Scene } from "../tadazz-v4/types"
import {
  OriginalThemeAtmosphere,
  OriginalThemeScene,
} from "./OriginalThemeScene"
import {
  APPROVED_THEME_IDS,
  isApprovedTheme,
  type ApprovedThemeId,
} from "./approved-theme-contract"
import {
  approvedAdmissionFrames,
  approvedThemeMotion,
} from "./approved-theme-motion"

const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({
    lng: "en",
    fallbackLng: "en",
    resources: { en: { translation: {} } },
  })
})

const sample: TadazzV4Data = {
  questionKey: "fixture-question",
  question: "Which bridge connects these two places?",
  number: 3,
  totalQuestions: 18,
  round: 1,
  answers: [
    { title: "North bridge" },
    { title: "South bridge" },
    { title: "East bridge" },
    { title: "West bridge" },
  ],
  counts: [2, 1, 0, 1],
  mode: "quiz",
  solutions: [0],
  remainingSeconds: 17,
  teams: [
    { id: "a", name: "Real alpha", score: 271 },
    { id: "b", name: "Real beta", score: 184 },
  ],
  title: "An authored event title",
  subtitle: "An authored event subtitle",
  labels: {
    correctAnswer: "Correct answer",
    audienceFavourite: "Audience favourite",
    jointAudienceFavourite: "Joint favourites",
    noVotes: "No votes",
  },
}

function render(
  family: ApprovedThemeId,
  scene: TadazzV4Scene,
  {
    data = sample,
    version = "1.1.0",
  }: { data?: TadazzV4Data; version?: string } = {},
) {
  const theme = resolveShowTheme({
    selection: { id: family, version, overrides: {} },
    role: "manager",
  })

  return renderToString(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(
        ShowThemeScope,
        { theme },
        createElement(OriginalThemeScene, { family, scene, data }),
      ),
    ),
  )
}

function questionFrom(markup: string) {
  return /<section[^>]*data-testid="tadazz-question-panel"[\s\S]*?<\/section>/.exec(
    markup,
  )?.[0]
}

describe("approved theme version boundary and live content", () => {
  it.each(APPROVED_THEME_IDS)(
    "keeps %s old immutable pins on the old renderer",
    (family) => {
      expect(isApprovedTheme(family, "1.1.0")).toBe(true)
      expect(isApprovedTheme(family, "1.0.0")).toBe(false)
      expect(render(family, "countdown")).toContain(`${family}-approved-stage`)
      expect(
        render(family, "countdown", { data: sample, version: "1.0.0" }),
      ).not.toContain("ap-world")
    },
  )

  it("does not route unrelated families into the new release", () => {
    expect(isApprovedTheme("family-mixup", "1.1.0")).toBe(false)
    expect(isApprovedTheme("crystal-future", "1.1.0")).toBe(false)
    expect(isApprovedTheme("carnival-pop", "1.1.0")).toBe(false)
  })

  it.each(APPROVED_THEME_IDS)(
    "keeps %s question content and geometry markers identical through every phase",
    (family) => {
      const scenes: TadazzV4Scene[] = [
        "question",
        "question-image",
        "picture-answers",
        "voting-open",
        "countdown",
        "vote-locked",
        "chosen",
        "survey-results",
      ]
      const questions = scenes.map((scene) =>
        questionFrom(render(family, scene)),
      )
      expect(questions[0]).toContain(sample.question)
      expect(new Set(questions).size).toBe(1)
      expect(render(family, "countdown")).toContain(
        'data-testid="approved-live-scores"',
      )
      expect(render(family, "countdown")).toContain("271")
      expect(
        render(family, "countdown", { data: { ...sample, teams: [] } }),
      ).not.toContain('data-testid="approved-live-scores"')
      expect(render(family, "voting-open")).not.toContain(
        'class="og-clock countdown-floater"',
      )
    },
  )

  it.each(APPROVED_THEME_IDS)(
    "renders all 2–5 image choices for %s without inventing options",
    (family) => {
      for (const count of [2, 3, 4, 5]) {
        const answers = Array.from({ length: count }, (_, index) => ({
          title: `Image choice ${index + 1}`,
          imageUrl: `/test-image-${index}.webp`,
          alt: `Authored image ${index + 1}`,
        }))
        const html = render(family, "picture-answers", {
          data: {
            ...sample,
            answers,
            answerCount: count,
          },
        })
        expect(html.match(/data-testid="tadazz-card-\d"/g)).toHaveLength(count)
        expect(
          html.match(/class="og-choice-image answer-image"/g),
        ).toHaveLength(count)
        expect(html).toContain('data-ap-picture-answers="true"')
        for (const answer of answers) {
          expect(html).toContain(answer.alt)
        }
      }
    },
  )

  it.each(APPROVED_THEME_IDS)(
    "preserves %s artwork and individual media choices in a mixed question",
    (family) => {
      const answers = [
        { title: "Text answer", display: "text" as const },
        {
          title: "Image-only caption",
          display: "image" as const,
          imageUrl: "/one.png",
          alt: "Authored image",
        },
        {
          title: "Combined caption",
          display: "both" as const,
          imageUrl: "/two.png",
          alt: "Second image",
        },
        {
          title: "Retained text",
          display: "text" as const,
          imageUrl: "/hidden.png",
        },
      ]
      for (const scene of ["voting-open", "survey-results"] as const) {
        const html = render(family, scene, { data: { ...sample, answers } })
        expect(
          html.match(/class="og-choice-image answer-image"/g),
        ).toHaveLength(2)
        expect(html).toContain('src="/one.png"')
        expect(html).toContain('src="/two.png"')
        expect(html).not.toContain('src="/hidden.png"')
        expect(html).toContain("Text answer")
        expect(html).toContain("Combined caption")
        expect(html).toContain("Retained text")
        expect(html.match(/data-testid="tadazz-card-\d"/g)).toHaveLength(4)
      }
    },
  )

  it.each(APPROVED_THEME_IDS)(
    "retains truthful quiz, survey tie and zero-vote results for %s",
    (family) => {
      const quiz = render(family, "survey-results")
      expect(quiz.match(/is-correct/g)).toHaveLength(1)
      expect(quiz).toContain("Correct answer")
      expect(quiz).toContain('class="answer-result-badge"')
      const multiple = render(family, "survey-results", {
        data: {
          ...sample,
          solutions: [0, 2],
        },
      })
      expect(multiple.match(/is-correct/g)).toHaveLength(2)
      const tie = render(family, "survey-results", {
        data: {
          ...sample,
          mode: "survey",
          solutions: undefined,
          counts: [4, 4, 1, 1],
        },
      })
      expect(tie.match(/is-favourite/g)).toHaveLength(2)
      expect(tie).toContain("Joint favourites")
      expect(tie).not.toContain("is-correct")
      const zero = render(family, "survey-results", {
        data: {
          ...sample,
          mode: "survey",
          solutions: undefined,
          counts: [0, 0, 0, 0],
        },
      })
      expect(zero).not.toContain("is-favourite")
      expect(zero.match(/data-target-percentage="0"/g)).toHaveLength(4)
      expect(
        render(family, "top-pick", {
          data: {
            ...sample,
            mode: "survey",
            solutions: undefined,
            counts: [0, 0, 0, 0],
          },
        }),
      ).toContain("No votes")
    },
  )

  it.each(APPROVED_THEME_IDS)(
    "routes %s complete-show surfaces without losing authored content",
    (family) => {
      for (const scene of [
        "leaderboard",
        "interlude",
        "round-recap",
        "top-pick",
        "z-wipe",
        "grand-opening",
        "representative-directory",
        "phone-instructions",
        "connection-readiness",
        "round-one",
        "story-progress",
        "tie-break",
        "story-assembly",
        "story-live",
        "round-two",
        "grand-finale",
      ] as const) {
        expect(
          render(family, scene, {
            data: { ...sample, winners: sample.answers },
          }),
        ).toContain("approved-")
      }
      expect(render(family, "leaderboard")).toContain("Real alpha")
      expect(render(family, "grand-opening")).toContain(sample.title)
      expect(render(family, "grand-finale")).toContain(sample.title)
    },
  )

  it.each(APPROVED_THEME_IDS)(
    "renders %s authoritative countdown as minutes and seconds",
    (family) => {
      for (const [remainingSeconds, expected] of [
        [65, "01:05"],
        [60, "01:00"],
        [59, "00:59"],
        [0, "00:00"],
      ] as const) {
        const html = render(family, "countdown", {
          data: {
            ...sample,
            remainingSeconds,
          },
        })
        expect(html).toContain('data-clock-format="mm:ss"')
        expect(html).toContain('role="timer"')
        expect(
          /class="countdown-value"[^>]*>([^<]*)<\/span>/.exec(html)?.[1],
        ).toBe(expected)
      }
      expect(
        render(family, "countdown", {
          data: { ...sample, remainingSeconds: 65 },
          version: "1.0.0",
        }),
      ).toMatch(/class="countdown-value"[^>]*>65<\/span>/)
    },
  )

  it.each(APPROVED_THEME_IDS)(
    "keeps %s authored notes while removing generic presentation labels",
    (family) => {
      const results = render(family, "survey-results", {
        data: {
          ...sample,
          note: "An authored explanation of the answer.",
        },
      })
      expect(results).toContain("An authored explanation of the answer.")
      expect(render(family, "voting-open")).toContain(
        'class="og-status og-status-announcement"',
      )
      expect(render(family, "interlude")).not.toContain(
        'class="interlude-mini"',
      )
      expect(render(family, "interlude")).toContain(sample.subtitle)
    },
  )

  it("inlines the new stylesheet only inside an approved version scope", () => {
    const theme = resolveShowTheme({
      selection: { id: "royal-quiz", version: "1.1.0", overrides: {} },
      role: "manager",
    })
    const html = renderToString(
      createElement(
        ShowThemeScope,
        { theme },
        createElement(OriginalThemeAtmosphere, { family: "royal-quiz" }),
      ),
    )
    expect(html).toContain("data-approved-theme-styles")
    expect(html).not.toContain("og-halo")
    const legacy = resolveShowTheme({
      selection: { id: "royal-quiz", version: "1.0.0", overrides: {} },
      role: "manager",
    })
    const oldHtml = renderToString(
      createElement(
        ShowThemeScope,
        { theme: legacy },
        createElement(OriginalThemeAtmosphere, { family: "royal-quiz" }),
      ),
    )
    expect(oldHtml).not.toContain("data-approved-theme-styles")
    expect(oldHtml).toContain("og-halo")
  })
})

function nodeFor(classes: string[], version = "1.1.0", index = 0): Element {
  return {
    closest: () => ({ getAttribute: () => version }),
    getAttribute: () => String(index),
    matches: (selector: string) =>
      selector.split(",").some((item) => classes.includes(item.trim())),
  } as unknown as Element
}

describe("Motion curves under the existing native animation owner", () => {
  it.each(APPROVED_THEME_IDS)(
    "samples bounded, independently reusable %s spring entrances",
    (family) => {
      const frames = approvedAdmissionFrames(family, "answer", -1)
      expect(frames).toHaveLength(25)
      expect(frames[0]).toMatchObject({ offset: 0, opacity: 0 })
      expect(frames.at(-1)).toEqual({
        offset: 1,
        opacity: 1,
        transform: "none",
      })
      expect(
        frames.every(
          (frame) =>
            typeof frame.opacity === "number" &&
            frame.opacity >= 0 &&
            frame.opacity <= 1,
        ),
      ).toBe(true)
      expect(JSON.stringify(frames)).not.toMatch(/NaN|Infinity/)
      expect(frames[4].transform).not.toEqual(frames[0].transform)
      frames[0].transform = "mutated by caller"
      expect(
        approvedAdmissionFrames(family, "answer", -1)[0].transform,
      ).not.toBe("mutated by caller")
    },
  )

  it("preserves legacy motion and score fills while keeping approved answer artwork bright", () => {
    const original: Keyframe[] = [
      { opacity: 0, transform: "translateY(30px)" },
      { opacity: 1, transform: "none" },
    ]
    expect(
      approvedThemeMotion(
        "royal-quiz",
        { matches: () => true } as unknown as Element,
        original,
      ),
    ).toBeNull()
    expect(
      approvedThemeMotion(
        "royal-quiz",
        nodeFor([".choice-slot"], "1.0.0"),
        original,
      ),
    ).toBeNull()
    const dimming = [
      { opacity: 1, transform: "scale(1.2)" },
      { opacity: 0.4, transform: "scale(.8)" },
    ]
    expect(
      approvedThemeMotion("royal-quiz", nodeFor([".choice-slot"]), dimming)
        ?.frames,
    ).toEqual([
      { opacity: 1, transform: "none" },
      { opacity: 1, transform: "none" },
    ])
    expect(
      approvedThemeMotion(
        "royal-quiz",
        nodeFor([".result-track-fill"]),
        original,
      )?.frames,
    ).toBe(original)
  })
})
