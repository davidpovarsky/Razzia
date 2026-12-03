import { describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { FamilyMixupScene } from "./FamilyMixupScene"
import {
  familyLeaderboardPages,
  familyLeaderboardReveal,
  rollingLeaderboardScore,
} from "./leaderboard-reveal"

describe("Family suspense leaderboard", () => {
  it.each([1, 3, 4, 5, 9, 16, 17, 25])(
    "reveals all %s ranks from last to first across pages",
    (count) => {
      const entries = Array.from({ length: count }, (_, i) => i + 1)
      const pages = familyLeaderboardPages(entries)
      const plan = familyLeaderboardReveal(pages.map((p) => p.entries.length))
      const order = pages
        .flatMap((p, pi) =>
          p.entries.map((rank, ri) => ({
            rank,
            ...plan.pages[pi].rows[ri],
            pageEnd: plan.pages[pi].endMs,
          })),
        )
        .sort((a, b) => a.delayMs - b.delayMs)
      expect(order.map((row) => row.rank)).toEqual([...entries].reverse())
      expect(plan.totalMs).toBeLessThanOrEqual(5600)
      expect(
        order.every((row) => row.delayMs + row.rollMs <= row.pageEnd),
      ).toBe(true)
      expect(order.at(-1)?.rank).toBe(1)
    },
  )
  it("preserves explicit selected-page ranks and handles empty leaderboards", () => {
    expect(familyLeaderboardPages([1, 2, 3, 4, 5, 6], 1)).toEqual([
      { index: 1, entries: [5, 6] },
    ])
    expect(familyLeaderboardPages([], 0)).toEqual([])
    expect(familyLeaderboardReveal([]).totalMs).toBe(0)
  })
  it("rolls up from zero, never overshoots, and settles the exact authoritative total", () => {
    expect(
      [0, 0.25, 0.5, 0.75, 1].map((p) => rollingLeaderboardScore(1250, p)),
    ).toEqual([0, 313, 625, 938, 1250])
    expect(rollingLeaderboardScore(0, 0.5)).toBe(0)
    expect(rollingLeaderboardScore(1234, 2)).toBe(1234)
    expect(rollingLeaderboardScore(1234, -1)).toBe(0)
    expect(rollingLeaderboardScore(1234, Number.NaN)).toBe(0)
  })
  it("renders every real player and exact score, with the top page as the static default", () => {
    const teams = Array.from({ length: 16 }, (_, i) => ({
      id: "p" + i,
      name: "Player " + (i + 1),
      score: 1600 - i * 100,
    })).reverse()
    const html = renderToStaticMarkup(
      createElement(FamilyMixupScene, {
        scene: "leaderboard",
        data: { teams },
      }),
    )
    expect(html.match(/data-fm-rank=/g)?.length).toBe(16)
    expect(html).toContain(
      'data-fm-board-page="0" data-fm-board-default="true"',
    )
    expect(html).toContain(
      'data-fm-board-page="3" data-fm-board-default="false"',
    )
    expect(html).toContain('data-fm-score="1600"')
    expect(html).toContain('data-fm-score="100"')
    expect(html).toContain("Player 16")
    expect(html.match(/fm-team team-row tz-leader-row fm-first/g)?.length).toBe(
      1,
    )
  })
})
