import { createElement, type ComponentProps } from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { FamilyMixupWinner } from "./FamilyMixupScene"

function renderWinner(
  props: Partial<ComponentProps<typeof FamilyMixupWinner>> = {},
) {
  return renderToString(
    createElement(FamilyMixupWinner, {
      name: "יהודה שטרלינג",
      score: 4800,
      title: "כל הכבוד למשפחה!",
      winnerLabel: "המנצחים שלנו",
      scoreText: "4,800 נקודות",
      thanksLabel: "תודה ששיחקתם",
      ...props,
    }),
  )
}

describe("shared Family winner presentation", () => {
  it("keeps the real Hebrew name and localized score in their existing semantic slots", () => {
    const html = renderWinner()
    expect(html).toContain('data-testid="tadazz-winner-name"')
    expect(html).toContain('data-studio-element="leaderboard" dir="auto"')
    expect(html).toContain("יהודה שטרלינג")
    expect(html).toContain("4,800 נקודות")
    expect(html).toContain("המנצחים שלנו")
    expect(html).not.toContain("WINNER!")
    expect(html).not.toContain("POINTS")
    expect(html.match(/יהודה שטרלינג/g)).toHaveLength(1)
    expect(html.match(/4,800 נקודות/g)).toHaveLength(1)
  })

  it("retains supplied long tied names without inventing or shortening contestants", () => {
    const name = "יהודה שטרלינג ומשפחתו המורחבת & רותי שטרלינג"
    const html = renderWinner({ name, score: 9600, scoreText: "9,600 נקודות" })
    expect(html).toContain("יהודה שטרלינג ומשפחתו המורחבת &amp; רותי שטרלינג")
    expect(html).toContain("9,600 נקודות")
    expect(html).not.toContain("4,800 נקודות")
    expect(html).toContain('class="fm-name-fit"')
    expect(html).toContain('class="stage-fit-text"')
  })

  it("adds faceted SVG stars while preserving the existing trophy and celebration", () => {
    const html = renderWinner()
    expect(html).toMatch(/class="[^"]* fm-calm fm-winner-active(?: |")/)
    expect(html).toContain('data-model="rotating-gold-cup"')
    expect(html.match(/data-winner-star-art="faceted-svg"/g)).toHaveLength(4)
    expect(html.match(/class="fm-stars-illustration"/g)).toHaveLength(4)
    expect(html.match(/data-model="rotating-gold-cup"/g)).toHaveLength(1)
    expect(html.match(/data-winner-confetti=""/g)).toHaveLength(1)
    expect(html).not.toContain('class="fm-winner-confetti"')
    expect(
      html.match(/class="fm-winner-spotlight fm-winner-spotlight-/g),
    ).toHaveLength(2)
    expect(html).not.toContain("/interims/winner.webp")
  })

  it("keeps decoration hidden from assistive technology and stable across renders", () => {
    const first = renderWinner()
    const second = renderWinner()
    expect(second).toBe(first)
    expect(first.match(/focusable="false"/g)).toHaveLength(4)
    expect(first).toContain(
      'class="fm-winner-celebration" data-winner-paused="false" aria-hidden="true"',
    )
  })

  it("passes pause through the same trophy, name and decoration owners", () => {
    const active = renderWinner()
    const paused = renderWinner({ paused: true })
    expect(paused.match(/data-winner-paused="true"/g)).toHaveLength(4)
    expect(paused).toContain("fm-winner-active")
    expect(paused.match(/data-winner-star-art="faceted-svg"/g)).toHaveLength(4)
    expect(
      paused
        .replaceAll('data-winner-paused="true"', 'data-winner-paused="false"')
        .replaceAll(
          'data-celebration-paused="true"',
          'data-celebration-paused="false"',
        ),
    ).toBe(active)
  })

  it("keeps the no-winner fallback without score or victory decoration", () => {
    const html = renderWinner({
      name: undefined,
      score: undefined,
      scoreText: undefined,
    })
    expect(html).toContain("תודה ששיחקתם")
    expect(html).not.toContain("fm-winner-active")
    expect(html).not.toContain("fm-winner-stars")
    expect(html).not.toContain("fm-winner-celebration")
    expect(html).not.toContain("data-winner-confetti")
    expect(html).not.toContain("rotating-gold-cup")
    expect(html).not.toContain("fm-champion-score")
    expect(html).not.toContain("יהודה שטרלינג")
  })

  it("does not turn an absent numeric score into a score through display copy", () => {
    const html = renderWinner({ score: undefined, scoreText: "9,999 נקודות" })
    expect(html).not.toContain("fm-champion-score")
    expect(html).not.toContain("9,999 נקודות")
    expect(html).toContain("יהודה שטרלינג")
  })

  it("retains the direct caller defaults and supplied zero score", () => {
    const html = renderWinner({
      winnerLabel: undefined,
      score: 0,
      scoreText: undefined,
    })
    expect(html).toContain("WINNER!")
    expect(html).toContain('class="fm-champion-score">0<small>POINTS</small>')
  })

  it("does not repeat the same translated winner label as a second heading", () => {
    const html = renderWinner({ title: "המנצחים שלנו" })
    expect(html.match(/המנצחים שלנו/g)).toHaveLength(1)
    expect(html).not.toContain('class="fm-event-title fm-winner-heading"')
    expect(html).toContain("יהודה שטרלינג")
  })
})
