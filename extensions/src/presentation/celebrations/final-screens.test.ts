import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  celebrationAudienceContent,
  celebrationAudienceText,
} from "../../core/celebration-placeholders"
import { authoredCelebrationRound } from "../../core/celebration-round"
import { BIRTHDAY_ROUND_MOTIONS } from "../../core/birthday-scene"
import { authoredShowToNativeBundleDraft } from "../../core/show-authoring-convert"
import {
  celebrationGame,
  celebrationShow,
} from "../../core/show-library/celebration-games"
import {
  getPublicDemo,
  publicDemoCatalogue,
} from "../../core/show-library/public-demo-catalogue"
import { ExtensionGameSession } from "../../server/game/session"
import { StudioShowCoordinator } from "../../server/game/studio-show-coordinator"

const css = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replace(/\s+/g, " ")

describe("audience wording for occasion templates", () => {
  it("shows no raw token in any public game", () => {
    for (const { id } of publicDemoCatalogue) {
      const { cards } = getPublicDemo(id)!.show
      expect(JSON.stringify(cards).match(/\[[A-Z][^\]"{}]*\]/gu), id).toBeNull()
    }
  })

  it("keeps every token in the editable copies", () => {
    const count = (id: string) =>
      JSON.stringify(
        celebrationShow(celebrationGame(id)!, { editable: true }).cards,
      ).match(/\[(?:Names?|Name [A-D]|Price [A-D])\]/gu)?.length
    expect(count("the-big-12")).toBe(17)
    expect(count("through-the-years")).toBeGreaterThanOrEqual(8)
  })

  it("uses the wording of question 1, and leaves other brackets alone", () => {
    const say = (value: string) => celebrationAudienceText(value, "the-big-12")
    expect(say("What is [Name]'s Hebrew birthday?")).toBe(
      "What is our Bas Mitzvah girl's Hebrew birthday?",
    )
    expect(say("[Name] loves…")).toBe("Our Bas Mitzvah girl loves…")
    expect(say("Room [B]")).toBe("Room [B]")
    expect(celebrationAudienceText("[Price A]", "through-the-years")).toBe(
      "Price A",
    )
    expect(celebrationAudienceText("[Name]", "perfect-pair")).toBe("[Name]")
  })

  it("rewrites live wording only and keeps unchanged scenes identical", () => {
    const scene = {
      kind: "voting",
      key: "[Name]",
      question: { question: "Ask [Name]", options: [{ label: "[Name]" }] },
      answers: ["[Name]"],
      media: { url: "/[Name].png" },
    }
    expect(celebrationAudienceContent(scene, "the-big-12")).toEqual({
      ...scene,
      question: {
        question: "Ask our Bas Mitzvah girl",
        options: [{ label: "Our Bas Mitzvah girl" }],
      },
      answers: ["Our Bas Mitzvah girl"],
    })
    expect(celebrationAudienceContent(scene, "classic")).toBe(scene)
    const plain = { kind: "question", question: { question: "Ready?" } }
    expect(celebrationAudienceContent(plain, "the-big-12")).toBe(plain)
  })
})

describe.each(["birthday-spotlight", "through-the-years"])(
  "%s round numbers",
  (id) => {
    const expected = [1, 2, 3, 4].flatMap((round) =>
      Array<number>(5).fill(round),
    )

    it("follow the authored rounds in the preview", () => {
      const { cards } = getPublicDemo(id)!.show
      expect(
        cards.flatMap((card, index) =>
          card.kind === "quiz" || card.kind === "survey"
            ? [authoredCelebrationRound(id, cards.slice(0, index))]
            : [],
        ),
      ).toEqual(expected)
    })

    it("reach players and the stage in a hosted copy", () => {
      const { bundleDraft } = authoredShowToNativeBundleDraft(
        celebrationShow(celebrationGame(id)!, { editable: true }),
      )
      const { extras } = bundleDraft!
      const session = new ExtensionGameSession(id, extras)
      const coordinator = new StudioShowCoordinator({
        timeline: extras.timeline,
        scenes: extras.scenes,
        questionIds: extras.questionIds,
        defaults: extras.defaults,
        callbacks: {
          onStartQuestion: (index) => session.onQuestionStart(index),
          onFinish: () => undefined,
          onBroadcastState: () => undefined,
        },
      })
      session.setShowCoordinator(coordinator)
      const rounds: unknown[] = []

      try {
        coordinator.start()

        for (const item of extras.timeline) {
          if (item.kind === "question") {
            rounds.push(
              session.getStateSnapshot("player", []).extras.celebrationRound,
            )
            coordinator.onQuestionCompleted(
              extras.questionIds.indexOf(item.questionId),
            )
          } else {
            coordinator.advanceScene()
          }
        }
      } finally {
        coordinator.dispose()
      }

      expect(rounds).toEqual(expected)
    })
  },
)

it("counts only marked rounds of the two games", () => {
  const rounds = BIRTHDAY_ROUND_MOTIONS.map((motion) => ({
    kind: "transition",
    birthday: { kind: "round", motion },
  }))
  expect(authoredCelebrationRound("birthday-spotlight", rounds)).toBe(
    BIRTHDAY_ROUND_MOTIONS.length,
  )
  expect(authoredCelebrationRound("the-big-12", rounds)).toBeUndefined()
  expect(
    authoredCelebrationRound("birthday-spotlight", [{ kind: "transition" }]),
  ).toBeUndefined()
})

describe("final screens", () => {
  it("lifts the locked notice above the cards and out of the answers", () => {
    for (const [sheet, top] of [
      ["./through-the-years.css", "top: 150px"],
      ["./big12-redesign.css", "top: 970px"],
    ]) {
      const rule = /\.vote-status\.locked-status \{([^}]*)\}/u.exec(css(sheet))
      expect(rule?.[1]).toContain("z-index: 8")
      expect(rule?.[1]).toContain(top)
    }
  })

  it("gives the Staff first place and closing name a light surface", () => {
    const sheet = css("../tadazz-v4/catalogue-stage-art.css")
    expect(sheet).toMatch(
      /\[data-theme-palette="staff-party"\]\[data-theme-palette\] \.team-row:first-child \{ background: #ffe08a/u,
    )
    expect(sheet).toMatch(
      /\[data-theme-palette="staff-party"\]\[data-theme-palette\] \.tz-win-score\.tz-win-score \{[^}]*color: #fff3e0/u,
    )
    expect(sheet).toMatch(
      /\[data-theme-palette="staff-party"\] \.tz-win-name:not\(:empty\) \{[^}]*background: #fff9ed/u,
    )
  })

  it("sets the theme face on Birthday scenes without films", () => {
    expect(css("./birthday-motion.css")).toMatch(
      /\.tdz-birthday-scene, [^{]*\{ --celebration-face: "Rubik Variable", [^}]*font-family: var\(--celebration-face\)/u,
    )
  })
})
