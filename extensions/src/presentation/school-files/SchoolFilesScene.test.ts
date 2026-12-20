import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { getPublicDemo } from "../../core/show-library/public-demo-catalogue"
import {
  updateScopedTheme,
  type ShowThemeSlotId,
} from "../../core/show-themes/selection"
import { OriginalThemeScene } from "../original-themes/OriginalThemeScene"
import { ShowThemeScope, ThemeVisualSlotProvider } from "../show-themes/context"
import {
  TadazzSceneTitleScreen,
  TadazzCountdownScreen,
} from "../tadazz-show/native-scene-screens"
import type { TadazzV4Data, TadazzV4Scene } from "../tadazz-v4/types"
import { TadazzV4Stage } from "../tadazz-v4/TadazzV4Stage"
import {
  SchoolFilesWinner,
  SchoolFilesPlaybackProvider,
  SchoolFilesOpening,
} from "./SchoolFilesScene"
import { copyFor } from "./messages"
import {
  originalThemeMotion,
  originalThemeSparkColors,
} from "../original-themes/theme-motion"
import { correctRevealFrames } from "../original-themes/correct-reveal-motion"

function render(
  child: ReactElement,
  slot: ShowThemeSlotId = "question",
  {
    version = "1.1.0",
    independent = false,
  }: { version?: string; independent?: boolean } = {},
) {
  const selection = { id: "school-files", version, overrides: {} }
  const scope = independent
    ? updateScopedTheme(undefined, selection, {
        slots: { [slot]: { inheritance: "independent" } },
      })
    : undefined
  const theme = resolveShowTheme({ selection, scope, role: "manager" })

  return renderToStaticMarkup(
    createElement(
      ShowThemeScope,
      { theme },
      createElement(ThemeVisualSlotProvider, { value: slot }, child),
    ),
  )
}
function scene(sceneName: TadazzV4Scene, data: TadazzV4Data = {}) {
  return render(
    createElement(OriginalThemeScene, {
      family: "school-files",
      scene: sceneName,
      data,
      motionOwnsCountdownText: true,
    }),
  )
}
const question: TadazzV4Data = {
  questionKey: "maths#1",
  question: "What is 8 × 6?",
  number: 1,
  totalQuestions: 8,
  answerCount: 4,
  answers: ["42", "46", "48", "56"].map((title) => ({ title })),
  seconds: 25,
  remainingSeconds: 25,
}
const visible = (html: string) => html.replace(/<style[\s\S]*?<\/style>/gu, "")

it("keeps the animated School verdict label available while its badge is hidden", () => {
  const html = visible(
    render(
      createElement(OriginalThemeScene, {
        family: "school-files",
        scene: "survey-results",
        data: {
          ...question,
          mode: "quiz",
          solutions: [2],
          counts: [1, 0, 2, 0],
        },
        motionOwnsResultVerdict: true,
      }),
      "resultsReveal",
    ),
  )
  expect(html).not.toMatch(/\bis-(?:correct|incorrect|favourite)\b/u)
  expect([
    ...html.matchAll(/class="answer-result-badge"[^>]*aria-hidden="true"/gu),
  ]).toHaveLength(4)
  expect([
    ...html.matchAll(
      /class="answer-result-label"[^>]*><span class="stage-fit-text"[^>]*>Correct answer</gu,
    ),
  ]).toHaveLength(1)
  expect(html).toContain('data-result-aria-label="48, Correct answer, 67%"')
})

describe("original School Files composition on native controls", () => {
  it("does not add the generic memories tagline to the public school closing", () => {
    const demo = getPublicDemo("classroom")
    expect(demo).toBeDefined()
    expect(JSON.stringify(demo?.show)).not.toContain(
      "Keep the laughter. Take the memories.",
    )
  })

  it("renders the original folder, stamps and title composition for the real authored opening", () => {
    const html = visible(
      render(
        createElement(TadazzSceneTitleScreen, {
          scene: { kind: "opening", title: "Class Files" },
        }),
        "opening",
      ),
    )
    expect(html).toContain(
      'data-original-layout="school-files-original-archive"',
    )
    expect(html).toContain("bms-folder-back")
    expect(html).toContain("bms-folder-page")
    expect(html).toContain("bms-folder-front")
    expect(html).toContain("QUIZZICAL")
    expect(html).toContain("Class Files")
    expect(html).not.toMatch(/BMS|REUNION|SEMINAR|Scott Buckley|Kevin MacLeod/u)
  })

  it("preserves the explicit historical opening instead of silently migrating saved pins", () => {
    const html = render(
      createElement(TadazzSceneTitleScreen, {
        scene: { kind: "opening", title: "My saved class" },
      }),
      "opening",
      { version: "1.0.0" },
    )
    expect(html).not.toContain(
      'data-original-layout="school-files-original-archive"',
    )
    expect(html).toContain("My saved class")
  })

  it("keeps the actual native question visible while answer cards are not yet presented", () => {
    const html = visible(scene("question", question))
    expect(html).toContain('data-v4="question-frame"')
    expect(html).toContain("q-text")
    expect(html).toContain("What is 8 × 6?")
    expect(html).toContain("bms-question-paper")
    expect(html).not.toContain("bms-mini-stamp")
    expect(html).not.toContain("TRUE CLASS HISTORY")
    expect(html).not.toContain('data-testid="tadazz-card-')
    expect(html).not.toContain('data-v4="countdown-floater"')
    expect(html).not.toContain("CORRECT ANSWER")
  })

  it("uses all four indexed native answer controls and the native countdown owner", () => {
    const html = visible(
      scene("countdown", {
        ...question,
        interactive: true,
        selectedIndices: [1],
      }),
    )
    for (const index of [0, 1, 2, 3]) {
      expect(html).toContain(`data-testid="tadazz-card-${index}"`)
      expect(html).toContain(`data-v4-choice="${index}"`)
    }
    expect(html).toContain('data-clock-format="mm:ss"')
    expect(html).toContain('data-v4="countdown-floater"')
    expect(html).toContain("00:25")
    expect(html).toContain('aria-pressed="true"')
  })

  it("retains native readonly and vote-lock protections without local answer state", () => {
    for (const kind of ["voting-open", "vote-locked"] as const) {
      const html = visible(
        scene(kind, { ...question, interactive: kind === "vote-locked" }),
      )
      expect([...html.matchAll(/disabled=""/gu)]).toHaveLength(4)
      expect(html).not.toContain('aria-pressed="true"')
    }
  })

  it("does not invent a favourite for a zero-vote survey", () => {
    const html = visible(
      scene("survey-results", {
        ...question,
        mode: "survey",
        counts: [0, 0, 0, 0],
      }),
    )
    expect(html).not.toContain("is-favourite")
    expect(html).toContain("What is 8 × 6?")
    expect([...html.matchAll(/data-target-percentage="0"/gu)]).toHaveLength(4)
  })

  it("retains shared result targets for ties and scored correctness", () => {
    const tie = visible(
      scene("survey-results", {
        ...question,
        mode: "survey",
        counts: [2, 2, 0, 0],
      }),
    )
    expect([...tie.matchAll(/data-target-percentage="50"/gu)]).toHaveLength(2)
    const quiz = visible(
      scene("survey-results", {
        ...question,
        mode: "quiz",
        solutions: [2],
        counts: [1, 1, 1, 1],
      }),
    )
    expect([...quiz.matchAll(/\bis-correct\b/gu)]).toHaveLength(1)
    expect(quiz).toContain("What is 8 × 6?")
  })

  it("renders actual names and points in the unchanged native leaderboard markup", () => {
    const html = visible(
      scene("leaderboard", {
        title: "Today's class",
        teams: [
          { id: "synthetic-a", name: "Team Maple", score: 1732 },
          { id: "synthetic-b", name: "Team Cedar", score: 840 },
        ],
      }),
    )
    expect(html).toContain("bms-score-paper")
    expect(html).toContain("leader-board")
    expect(html).toContain("team-row")
    expect(html).toContain("Team Maple")
    expect(html).toContain("1732")
    expect(html).toContain("Team Cedar")
    expect(html).toContain("840")
    expect(visible(scene("leaderboard", {}))).not.toContain("Team Maple")
  })

  it("renders the school interlude brand in a separate row from editable copy", () => {
    const html = visible(
      scene("interlude", {
        title: "Keep the momentum",
        subtitle: "There is still time for a surprise.",
      }),
    )
    expect(html).toContain("bms-transition-brand")
    expect(html).toContain("bms-transition-content")
    expect(html).toContain('data-studio-element="title"')
    expect(html).toContain("Keep the momentum")
    expect(html).toContain("There is still time for a surprise.")
  })

  it("uses the same branded composition for the native transition route", () => {
    const html = visible(
      render(
        createElement(TadazzSceneTitleScreen, {
          scene: {
            kind: "transition",
            title: "Keep the momentum",
            description: "There is still time for a surprise.",
          },
        }),
        "interlude",
      ),
    )
    expect(html).toContain("bms-transition-brand")
    expect(html).toContain("bms-transition-content")
    expect(html).toContain("Keep the momentum")
    expect(html).toContain("There is still time for a surprise.")
    expect(html).not.toContain("bms-personal-paper")
  })

  it("retains real controlled countdown values inside the archive paper frame", () => {
    const html = visible(
      render(
        createElement(TadazzCountdownScreen, {
          seconds: 10,
          controlledTimeMs: 3000,
        }),
        "interlude",
      ),
    )
    expect(html).toContain('data-testid="tadazz-screen-countdown"')
    expect(html).toContain('data-studio-element="timer">7<')
    expect(html).toContain("bms-personal-paper")
  })

  it("keeps provided winner identity/score and a closing without an invented winner", () => {
    const html = visible(
      render(
        createElement(SchoolFilesWinner, {
          name: "Team Maple",
          score: 1732,
          title: "Class champions",
        }),
        "closing",
      ),
    )
    expect(html).toContain("Team Maple")
    expect(html).toContain("1,732")
    expect(html).toContain("bms-rosette")
    expect(html.match(/data-model="rotating-gold-cup"/g)).toHaveLength(1)
    expect(html.match(/data-winner-confetti=""/g)).toHaveLength(1)
    const closing = visible(
      render(
        createElement(TadazzSceneTitleScreen, {
          scene: { kind: "closing", title: "Thank you, class" },
        }),
        "closing",
      ),
    )
    expect(closing).toContain("Thank you, class")
    expect(closing).not.toContain('data-testid="school-files-winner-score"')
  })

  it("preserves explicit independent backgrounds and suppresses inherited decorations", () => {
    const html = render(
      createElement(SchoolFilesWinner, { name: "Team Maple", score: 0 }),
      "closing",
      { independent: true },
    )
    expect(html).toContain('data-school-inheritance="independent"')
    expect(html).toContain('data-school-custom-backdrop="true"')
  })

  it("inherits authoritative pause/reduced-motion while preserving explicit scene ownership", () => {
    const paused = render(
      createElement(
        SchoolFilesPlaybackProvider,
        { value: { paused: true, reducedMotion: true } },
        createElement(TadazzSceneTitleScreen, {
          scene: { kind: "opening", title: "Class Files" },
        }),
      ),
      "opening",
    )
    expect(paused).toContain('data-paused="true"')
    expect(paused).toContain('data-reduced-motion="true"')
    const explicit = render(
      createElement(
        SchoolFilesPlaybackProvider,
        { value: { paused: true, reducedMotion: true } },
        createElement(SchoolFilesOpening, {
          title: "Class Files",
          paused: false,
          reducedMotion: false,
        }),
      ),
      "opening",
    )
    expect(explicit).toContain('data-paused="false"')
    expect(explicit).toContain('data-reduced-motion="false"')
    const sceneOwned = render(
      createElement(
        SchoolFilesPlaybackProvider,
        { value: { paused: true, reducedMotion: false } },
        createElement(OriginalThemeScene, {
          family: "school-files",
          scene: "question",
          data: { ...question, scenePaused: false },
        }),
      ),
    )
    expect(sceneOwned).toContain('data-paused="false"')
  })

  it("keeps nine original language dictionaries with only event references generalized", () => {
    for (const locale of [
      "en",
      "he",
      "fr",
      "de",
      "es",
      "it",
      "ja",
      "tr",
      "vi",
    ]) {
      const copy = copyFor(locale)
      expect(copy.fromArchives).toBeTruthy()
      expect(copy.joinDescription).toBeTruthy()
      expect(Object.values(copy).join(" ")).not.toMatch(
        /\bSEM\b|סמינר|séminaire|SEMINAIRE|Seminar|SEMINAR|seminario|seminário|BMS|REUNION/u,
      )
    }
  })
  it("binds original paper and answer entrances without replacing native event frames", () => {
    const frames: Keyframe[] = [
      { opacity: 0, transform: "translateX(7px)" },
      { opacity: 1, transform: "none" },
    ]
    const node = (name: string) =>
      ({
        matches: (selector: string) => selector.split(", ").includes(name),
      }) as Element
    const paper = originalThemeMotion("school-files", node(".q-frame"), frames)
    const answer = originalThemeMotion(
      "school-files",
      node(".choice-slot"),
      frames,
    )

    expect(paper).toEqual({
      frames: [
        { opacity: 0, transform: "translateY(1.2cqw) rotate(-.7deg)" },
        { opacity: 1, transform: "none" },
      ],
      easing: "ease-out",
    })
    expect(answer).toEqual({
      frames: [
        { opacity: 0, transform: "translateX(1.6cqw)" },
        { opacity: 1, transform: "none" },
      ],
      easing: "ease-out",
    })
    expect(
      originalThemeMotion("school-files", node(".unrelated"), frames).frames,
    ).toBe(frames)
    expect(frames[0]).toEqual({ opacity: 0, transform: "translateX(7px)" })
    expect(originalThemeSparkColors["school-files"]).toEqual([
      "#8adfc7",
      "#fb917e",
      "#f7c86d",
    ])
  })

  it("keeps the original correct-card stamp stationary under the native reveal owner", () => {
    const frames = correctRevealFrames("school-files")

    expect(frames).toEqual([
      { transform: "none", filter: "none" },
      { transform: "none", filter: "none" },
    ])
    frames[0].transform = "translateX(99px)"
    expect(correctRevealFrames("school-files")[0].transform).toBe("none")
  })
})

describe("actual native School scene playback context", () => {
  const frameTag = (html: string) =>
    /<div class="sf-original bms-stage"[^>]*>/u.exec(visible(html))?.at(0)

  it("passes the live pause and reduced-motion context through the actual native Stage", () => {
    for (const paused of [false, true]) {
      const html = render(
        createElement(TadazzV4Stage, {
          initialScene: "question",
          initialData: question,
          livePlayback: { paused },
          reducedMotion: true,
        }),
      )
      const tag = frameTag(html)
      expect(tag).toBeDefined()
      expect(tag).toContain(`data-paused="${String(paused)}"`)
      expect(tag).toContain('data-reduced-motion="true"')
      expect(visible(html)).toContain("What is 8 × 6?")
    }
  })

  it("preserves explicit scene pause precedence and imperative fallback", () => {
    for (const livePaused of [undefined, false, true]) {
      for (const scenePaused of [undefined, false, true]) {
        const html = render(
          createElement(TadazzV4Stage, {
            initialScene: "question",
            initialData: { ...question, scenePaused },
            livePlayback:
              livePaused === undefined ? undefined : { paused: livePaused },
          }),
        )
        const tag = frameTag(html)
        expect(tag).toBeDefined()
        expect(tag).toContain(
          `data-paused="${String(scenePaused ?? livePaused ?? false)}"`,
        )
      }
    }
  })

  it("does not redirect a saved 1.0 classic stage through the native School context", () => {
    const html = render(
      createElement(TadazzV4Stage, {
        initialScene: "question",
        initialData: question,
        livePlayback: { paused: true },
      }),
      "question",
      { version: "1.0.0" },
    )
    expect(frameTag(html)).toBeUndefined()
    expect(visible(html)).toContain("What is 8 × 6?")
  })
})
