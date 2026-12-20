import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { BirthdayMotionLayer, BirthdayScene } from "./BirthdayMotion"
import { ScoredWinnerStage } from "../tadazz-show/WinnerCelebration"

describe("Birthday motion uses native, editable content", () => {
  it("uses only the configured round poster and leaves title and subtitle as live text", () => {
    const html = renderToStaticMarkup(
      createElement(BirthdayScene, {
        scene: {
          kind: "transition",
          title: "The family album",
          description: "The first chapter",
          birthday: { kind: "round", motion: "memory-album" },
        },
        reducedMotion: true,
      }),
    )
    expect(html).toContain("02-memory-album.jpg")
    expect(html).not.toContain(".mp4")
    expect(html).toContain('data-studio-element="title">The family album')
    expect(html).toContain('data-studio-element="subtitle">The first chapter')
    expect(html).not.toContain("03-through-the-years")
  })

  it("keeps each optional scene and the winner names separate", () => {
    const birthday = renderToStaticMarkup(
      createElement(BirthdayScene, {
        scene: {
          kind: "transition",
          title: "Happy Birthday",
          birthday: {
            kind: "tribute",
            enabled: true,
            honoree: "Dina",
            age: 65,
          },
        },
      }),
    )
    const winner = renderToStaticMarkup(
      createElement(ScoredWinnerStage, {
        names: ["Nava", "Ana"],
        score: "430 points",
        themeId: "birthday-spotlight",
      }),
    )
    expect(birthday).toContain("07-birthday-tribute-outro.jpg")
    expect(birthday).toContain("Dina")
    expect(birthday).toContain("65")
    expect(birthday).not.toContain("430 points")
    expect(winner).toContain("06-winner-goblet-loop.jpg")
    expect(winner).toContain("Nava &amp; Ana")
    expect(winner).toContain("430 points")
    expect(winner).not.toContain("rotating-gold-cup")
    expect(winner.match(/data-winner-confetti=""/g)).toHaveLength(1)
  })

  it("paints a static fallback before playback for the podium", () => {
    const html = renderToStaticMarkup(
      createElement(BirthdayMotionLayer, {
        clip: "podium",
        paused: true,
      }),
    )
    expect(html).toContain("05-podium-reveal.jpg")
    expect(html).not.toContain("<video")
  })
})
