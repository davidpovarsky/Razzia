import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  familyInterimArt,
  FamilyMixupEvent,
  FamilyMixupScene,
  FamilyMixupWinner,
} from "./FamilyMixupScene"

describe("calm Family interim artwork", () => {
  for (const [title, art] of [
    ["Inside 13 Castlewood", "castlewood"],
    ["Family Legends", "legends"],
    ["The Family Archives", "archives"],
    ["Secrets & Surprises", "secrets"],
    ["The Family Verdict", "verdict"],
  ]) {
    it(`keeps the ${title} heading separate from its foreground`, () => {
      expect(familyInterimArt(title)).toBe(art)
      const html = renderToString(
        createElement(FamilyMixupEvent, {
          scene: { kind: "transition", title },
        }),
      )
      expect(html).toContain(`data-family-art="${art}"`)

      const expectedArtworkFile = () => {
        if (art === "legends") {
          return "legends-jewish-men-20261203"
        }

        if (art === "verdict") {
          return "verdict-jewish-man-20261203"
        }

        return art
      }

      expect(html).toContain(`/interims/refined/${expectedArtworkFile()}.webp`)
      expect(html).toContain("fm-refined-interim")
      expect(html).toContain('data-studio-element="title"')
      expect(html).toContain("fm-feature-fit")
      expect(html).not.toContain(".gif")
    })
  }
  it.each(["The Freunds Up Close", "Our Family Up Close"])(
    "matches %s to its transparent tree illustration",
    (title) => {
      expect(familyInterimArt(title)).toBe("freunds")
      const html = renderToString(
        createElement(FamilyMixupEvent, {
          scene: { kind: "transition", title },
        }),
      )
      expect(html).toContain("/interims/refined/freunds-up-close.webp")
      expect(html).toContain(title)
    },
  )

  it("normalizes whitespace and case, and preserves the default emblem for unknown titles", () => {
    expect(familyInterimArt("  FAMILY   LEGENDS ")).toBe("legends")
    expect(familyInterimArt("Other transition")).toBeUndefined()
    const html = renderToString(
      createElement(FamilyMixupEvent, {
        scene: { kind: "transition", title: "Other transition" },
      }),
    )
    expect(html).toContain("family-emblem")
    expect(html).not.toContain("data-family-art")
  })
  it("renders the real leaderboard rather than rasterized sample data", () => {
    const html = renderToString(
      createElement(FamilyMixupScene, {
        scene: "leaderboard",
        data: { teams: [{ name: "Live contestant", score: 1234 }] },
      }),
    )
    expect(html).toContain("Live contestant")
    expect(html).toContain((1234).toLocaleString())
    expect(html).toContain('data-family-art="leaderboard"')
    expect(html).toContain('data-model="rotating-gold-cup"')
    expect(html).not.toContain("/interims/leaderboard.webp")
  })
  it("reuses the original Creating Worlds finale and curtains", () => {
    const html = renderToString(
      createElement(FamilyMixupScene, {
        scene: "grand-finale",
        data: {},
      }),
    )
    expect(html).toContain("fm-branded-finale")
    expect(html).not.toContain("tadazz-brand-logo")
    expect(html).toContain("full-curtain left")
    expect(html).toContain("full-curtain right")
    expect(html).not.toContain('class="fm-brand"')
  })
  it("uses the actual winner name and score and handles an empty winner", () => {
    const render = (name?: string) =>
      renderToString(
        createElement(FamilyMixupWinner, {
          name,
          score: name ? 1234 : undefined,
          title: "Winner",
          thanksLabel: "Thank you",
        }),
      )
    expect(render("Live champion")).toContain("Live champion")
    expect(render("Live champion")).toContain("WINNER!")
    expect(render("Live champion")).not.toContain("Thank you")
    expect(render()).not.toContain("WINNER!")
    expect(
      render("Live champion").match(/class="fm-winner-confetti"/g)?.length,
    ).toBe(72)
    expect(render()).not.toContain("fm-winner-celebration")
    expect(render("Live champion")).toContain((1234).toLocaleString())
    expect(render("Live champion")).toContain('data-family-art="winner"')
    expect(render("Live champion")).toContain('data-model="rotating-gold-cup"')
    expect(render("Live champion")).not.toContain("/interims/winner.webp")
    expect(render()).toContain("Thank you")
    expect(render()).not.toContain("Live champion")
  })
})
