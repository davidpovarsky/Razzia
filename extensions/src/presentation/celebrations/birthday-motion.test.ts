import { existsSync, readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  BIRTHDAY_ROUND_MOTIONS,
  birthdayTransitionSchema,
} from "../../core/birthday-scene"
import { getPublicDemo } from "../../core/show-library/public-demo-catalogue"
import { EXTENSION_LOCALES } from "../../locales"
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

  const round = (motion: (typeof BIRTHDAY_ROUND_MOTIONS)[number]) =>
    renderToStaticMarkup(
      createElement(BirthdayScene, {
        scene: {
          kind: "transition",
          title: "In the Spotlight",
          description: "What would our birthday star say?",
          birthday: { kind: "round", motion },
        },
      }),
    )

  it("gives each of the four rounds its own film and live text", () => {
    const motions = getPublicDemo("birthday-spotlight")!.show.cards.flatMap(
      (card) =>
        card.kind === "transition" &&
        card.birthday &&
        "kind" in card.birthday &&
        card.birthday.kind === "round"
          ? [card.birthday.motion]
          : [],
    )
    expect(motions).toEqual([
      "memory-album",
      "through-the-years",
      "personal-memories",
      "spotlight",
    ])

    for (const motion of motions) {
      const poster = /src="([^"]+\.jpg)"/u.exec(round(motion))![1]

      for (const file of [poster, poster.replace(".jpg", ".mp4")]) {
        expect(
          existsSync(
            new URL(`../../../../packages/web/public${file}`, import.meta.url),
          ),
          file,
        ).toBe(true)
      }
    }

    expect(round("spotlight")).toContain(
      "/birthday-spotlight/1.2.0/motion/04-in-the-spotlight.jpg",
    )
    expect(round("spotlight")).toContain(
      'data-studio-element="title">In the Spotlight',
    )
    expect(round("personal-memories")).toContain(
      "/1.1.0/motion/04-personal-memories.jpg",
    )
  })

  it("keeps saved static rounds static", () => {
    expect(
      birthdayTransitionSchema.parse({ kind: "round", motion: "static" }),
    ).toEqual({ kind: "round", motion: "static" })
    expect(round("static")).toContain('data-birthday-scene="static"')
    expect(round("static")).not.toContain("<img")
  })

  it("names the new round style in every editor language", () => {
    for (const [language, words] of Object.entries(EXTENSION_LOCALES)) {
      expect(words.studio.scene, language).toHaveProperty(
        "birthdaySpotlight",
        expect.stringMatching(/\S/u),
      )
    }

    expect(EXTENSION_LOCALES.he.studio.scene.birthdaySpotlight).toMatch(
      /[\u0590-\u05ff]/u,
    )
  })

  it("shows the title and subtitle in full when a scene opens paused", () => {
    const css = readFileSync(
      new URL("./birthday-motion.css", import.meta.url),
      "utf8",
    )
    const [, length, delay] =
      /animation: tdz-birthday-copy-reveal (\d+)ms [^;]*?(\d+)ms backwards;/u.exec(
        css,
      )!
    const held =
      /\[data-birthday-paused="true"\] \.tdz-birthday-copy \{([^}]*)\}/u.exec(
        css,
      )![1]
    const skipped = /animation-delay: -(\d+)ms;/u.exec(held)

    // Anything less leaves the held text part-way through its fade.
    expect(Number(skipped?.[1])).toBeGreaterThanOrEqual(
      Number(length) + Number(delay),
    )
  })
})
