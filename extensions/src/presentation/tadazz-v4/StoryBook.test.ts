import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import screens from "../../core/show-themes/story-screens.json" with { type: "json" }
import { getPublicDemo } from "../../core/show-library/public-demo-catalogue"
import { StoryBook, storyScreen } from "./StoryBook"
import type { FullShowInput } from "./FullShowScenes"
import type { TadazzV4Scene } from "./types"

function render(scene: TadazzV4Scene, data: FullShowInput) {
  const screen = storyScreen(scene, data)

  if (!screen) {
    throw Error(scene)
  }

  return renderToStaticMarkup(createElement(StoryBook, { scene, screen, data }))
}

describe("Creating Worlds native scene contract", () => {
  it("binds the ten backplates to distinct immutable full-size originals", () => {
    expect(new Set(screens.map((a) => a.sha256)).size).toBe(10)
    for (const asset of screens) {
      const bytes = readFileSync(
        new URL(`../../../../packages/web/public${asset.url}`, import.meta.url),
      )
      expect(bytes.length).toBe(asset.bytes)
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(
        asset.sha256,
      )
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([
        1672, 941,
      ])
    }
  })
  it("retains ten surveys, approved keys, held opening and separate rounds", () => {
    const show = getPublicDemo("story")?.show
    expect(
      show?.cards.filter((c) => c.kind === "survey").map((c) => c.key),
    ).toEqual([
      ...Array.from(
        { length: 10 },
        (_, i) => "r" + (1 + Math.floor(i / 5)) + "-q" + (1 + (i % 5)),
      ),
    ])
    expect(show?.cards[0]).toMatchObject({
      advance: "manual",
      durationMs: 8000,
      title: show?.title,
    })
    expect(show?.defaults.showTheme).toMatchObject({
      id: "story-builder",
      version: "1.3.0",
    })
  })
  it("renders the classic book with editable event copy and all five authored photos", () => {
    const opening = renderToStaticMarkup(
      createElement(StoryBook, {
        scene: "grand-opening",
        screen: 1,
        photoEdition: true,
        data: { title: "Winter evening", subtitle: "" },
      }),
    )
    expect(opening).toContain(screens[0].url)
    expect(opening).toContain("Winter evening")
    expect(opening).not.toContain("Let the story begin")
    const answers = Array.from({ length: 5 }, (_, i) => ({
      title: `Photo ${i}`,
      imageUrl: `/media/custom-${i}.jpg`,
      display: "both" as const,
    }))
    const panel = renderToStaticMarkup(
      createElement(StoryBook, {
        scene: "countdown",
        screen: 3,
        photoEdition: true,
        data: { question: "Which one?", answers, remainingSeconds: 17 },
      }),
    )
    expect(panel).toContain(screens[2].url)
    expect(panel).toContain("0:17")
    for (const answer of answers) {
      expect(panel).toContain(answer.title)
      expect(panel).toContain(answer.imageUrl)
    }
  })
  it("keeps the authored second round on a reconstructed photo winner", () => {
    const html = renderToStaticMarkup(
      createElement(StoryBook, {
        scene: "top-pick",
        screen: 6,
        photoEdition: true,
        data: {
          round: 1,
          storyWinnerRound: 2,
          answers: [{ title: "Right choice" }],
          counts: [1],
        },
      }),
    )
    expect(html).toContain("ROUND 2")
    expect(html).toContain("Right choice")
  })
  it("preserves answer media and supports more than four choices", () => {
    const answers = Array.from({ length: 6 }, (_, i) => ({
      title: String(i),
      imageUrl: `/media/img-${String(i)}.png`,
    }))
    const html = render("countdown", { question: "מי יגיע?", answers })
    expect(html).toContain('data-story-screen="3"')
    expect(html).toContain("sb-answer sb-panel")
    expect(html).toContain("מי יגיע?")
    expect(html).toContain("/media/img-5.png")
    expect(html).toContain('data-studio-element="answer:5"')
  })
  it("measures voting cards and result rows together beside a question photo", () => {
    const answers = ["Rome", "A much longer answer", "Yes", "No"].map(
      (title) => ({ title }),
    )
    const frames = (html: string) =>
      [
        ...html.matchAll(
          /style="(position:absolute;left:[^"]*)"><div class="sb-copy"[^>]*><span class="stage-fit-text" data-stage-answer-copy=""/gu,
        ),
      ]
        .map(([, style]) => style)
        .sort()
    const photo = { answers, questionImage: "/media/place.png" }
    const voting = render("countdown", photo)
    const results = render("survey-results", { ...photo, counts: [4, 3, 2, 1] })
    expect(frames(voting)).toHaveLength(8)
    expect(frames(results)).toEqual(frames(voting))
    // The reserved copies are neither shown, announced nor selectable.
    for (const html of [voting, results]) {
      expect(
        html.match(/aria-hidden="true" style="visibility:hidden"/gu),
      ).toHaveLength(1)
      expect(html.match(/data-studio-element="answer:\d"/gu)!.length).toBe(
        html === voting ? 8 : 4,
      )
    }
    expect(frames(render("countdown", { answers }))).toHaveLength(4)
  })
  it("shows only server votes and no winners for an empty survey", () => {
    const answers = [{ title: "Sea" }, { title: "Sky" }]
    const empty = render("survey-results", { answers, counts: [0, 0] })
    expect(empty).toContain("NO VOTES YET")
    expect(empty.match(/data-best="false"/gu)).toHaveLength(2)
    expect(
      render("survey-results", {
        answers,
        counts: [1, 3],
        percentages: [33, 67],
      }),
    ).toContain("width:67%")
    expect(
      render("top-pick", { answers, mode: "survey", counts: [2, 2] }),
    ).toContain("Sky")
    expect(
      storyScreen("top-pick", { answers, mode: "survey", counts: [1, 3] }),
    ).toBe(6)
  })
  it("preserves host choice, ranks, and the authoritative story clock", () => {
    const contestants = [{ title: "Sea" }, { title: "Sky" }]
    expect(
      render("tie-break", { contestants, onResolveTie: () => undefined }),
    ).toContain("host-tie-picture-1")
    expect(
      render("story-live", { scenePaused: true, sceneElapsedMs: 35600 }),
    ).toContain("1:30")
    const teams = [
      { name: "One", score: 81 },
      { name: "Two", score: 56 },
      { name: "Three", score: 2 },
    ]
    expect(storyScreen("leaderboard", { teams })).toBe(4)
    expect(storyScreen("leaderboard", { teams, revealFromRank: 3 })).toBe(9)
    expect(render("leaderboard", { teams })).toContain("81")
  })
})
