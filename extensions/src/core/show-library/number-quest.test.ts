import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { showThemeRegistry } from "../show-themes/registry"
import { normalizeApplicationPreviewDraft } from "./application-preview-input"
import cubeNets from "./number-quest-cube-nets.json" with { type: "json" }
import { getPublicDemo } from "./public-demo-catalogue"

describe("Number Quest’s approved public bank", () => {
  const { metadata, show } = getPublicDemo("number-quest")!
  const questions = show.cards.filter((card) => card.kind === "quiz")

  it("uses four authored rounds of five questions with the supplied answer key", () => {
    expect(metadata.questionCount).toBe(20)
    expect(questions.map((card) => card.correctAnswers[0])).toEqual([
      3, 2, 1, 4, 3, 3, 1, 4, 2, 2, 3, 2, 4, 1, 3, 4, 2, 1, 3, 2,
    ])
    const introductions = show.cards
      .filter((card) => card.kind === "transition")
      .filter((card) => /^round-[1-4]$/u.test(card.key))
    expect(introductions.map(({ title }) => title)).toEqual([
      "Number Power",
      "Shape Shift",
      "Pieces of the Whole",
      "Crack the Code",
    ])
    expect(questions.map((card) => card.category)).toEqual(
      introductions.flatMap(({ title }) => Array<string>(5).fill(title!)),
    )
    expect(questions[0].question).toBe("What is 48 + 27?")
    expect(questions[12].answers.map(({ text }) => text)).toEqual([
      "0.7",
      "2/3",
      "70%",
      "3/4",
    ])
    expect(questions.at(-1)?.answers.map(({ text }) => text)).toEqual([
      "4 kg",
      "6 kg",
      "8 kg",
      "10 kg",
    ])
    expect(
      show.cards.filter(
        (card) =>
          card.kind === "transition" && card.key.startsWith("solution-"),
      ),
    ).toHaveLength(20)
  })

  it("admits every cube-net option in the exact native preview and installed theme", () => {
    const [question] = questions.filter(
      (card) => card.key === "number-quest-cube-net",
    )
    expect(question.correctAnswers).toEqual([2])
    expect(question.answers.map(({ display, alt }) => [display, alt])).toEqual(
      cubeNets.map(({ description }) => ["image", description]),
    )
    const { id, version } = show.defaults.showTheme
    expect(version).toBe("1.1.1")
    const { assets } = showThemeRegistry.get(id, version)!
    for (const prior of ["1.0.0", "1.1.0"]) {
      expect(
        showThemeRegistry
          .get(id, prior)!
          .assets.some(({ url }) => url.includes("/cube-net-")),
      ).toBe(false)
    }
    question.answers.forEach(({ imageUrl }, index) => {
      expect(imageUrl).toBe(
        `/tadazz-show/number-quest/cube-net-${index + 1}.webp`,
      )
      const media = assets.find(({ url }) => url === imageUrl)!
      const bytes = readFileSync(
        new URL(`../../../../packages/web/public${imageUrl}`, import.meta.url),
      )
      expect(bytes.byteLength).toBe(media.bytes)
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(
        media.sha256,
      )
    })
    expect(
      normalizeApplicationPreviewDraft(
        {
          source: {
            kind: "published-demo",
            catalogueId: "number-quest",
            immutableRevision: "a".repeat(64),
          },
          show,
          assets: [],
        },
        { role: "spectator", locale: "en", reducedMotion: false },
      ).show.cards,
    ).toHaveLength(show.cards.length)
  })
})
