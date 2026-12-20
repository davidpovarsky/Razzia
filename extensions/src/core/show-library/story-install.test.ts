import { describe, it, expect } from "vitest"
import { getPublicDemo } from "./public-demo-catalogue"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../show-authoring-convert"
import story from "./story.json" with { type: "json" }
import assets from "../show-themes/story-media.json" with { type: "json" }
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"

describe("Story Builder photo edition", () => {
  it("binds each approved subject and asset to its own vote index", () => {
    const show = getPublicDemo("story")!.show
    const questions = show.cards.filter((c) => c.kind === "survey")
    expect(questions).toHaveLength(10)
    expect(new Set(assets.map((a) => a.url)).size).toBe(54)
    for (const asset of assets) {
      const bytes = readFileSync(
        new URL("../../../../packages/web/public" + asset.url, import.meta.url),
      )
      expect(bytes.length).toBe(asset.bytes)
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(
        asset.sha256,
      )
    }
    story.rounds
      .flatMap((r) => r.questions)
      .forEach((q, i) => {
        const card = questions[i]
        expect(card).toMatchObject({
          key: q.id,
          timeSeconds: 20,
          question: q.prompt,
          maxPoints: 0,
          correctAnswers: [],
        })
        expect(card.answers).toHaveLength(5)
        q.options.forEach((a, j) => {
          expect(a.id).toBe(q.id + "-a" + (j + 1))
          expect(card.answers[j]).toMatchObject({
            text: a.label,
            alt: a.alt,
            display: "both",
            imageUrl: assets.find((m) => m.id === "story." + a.id)?.url,
          })
        })
      })
  })
  it("round-trips a customised native copy independently, including an omitted ribbon and a four-choice poll", () => {
    const show = getPublicDemo("story")!.show
    const opening = show.cards[0],
      poll = show.cards.find((c) => c.kind === "survey")!
    if (opening.kind !== "animation") throw Error("Missing opening")
    opening.title = "הסיפור שלנו"
    opening.subtitle = ""
    poll.answers.pop()
    poll.answers.reverse()
    poll.answers[0].text = "An edited choice"
    poll.timeSeconds = 25
    const draft = authoredShowToNativeBundleDraft(show)
    expect(draft.ok).toBe(true)
    const restored = nativeBundleToAuthoredShow(draft.bundleDraft!)
    expect(restored.cards[0]).toMatchObject({
      title: opening.title,
      subtitle: "",
    })
    expect(restored.cards.find((c) => c.kind === "survey")).toMatchObject({
      timeSeconds: 25,
      answers: poll.answers,
    })
    const phases = restored.cards.filter(
      (c) => c.kind === "animation" && c.preset?.startsWith("story-"),
    )
    expect(phases).toHaveLength(4)
    for (const [i, card] of phases.entries()) {
      const round = story.rounds[Math.floor(i / 2)]
      expect(card).toMatchObject({
        round: round.round,
        advance: "manual",
        durationMs: i % 2 ? 60000 : 31000,
        storyRoles: round.questions.map((q) => q.storyRole),
      })
    }
    expect(getPublicDemo("story")!.show.cards[0]).toMatchObject({
      title: "Story Builder",
      subtitle: "Let the story begin",
    })
  })
})
