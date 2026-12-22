import { describe, expect, it } from "vitest"
import type { RuntimeSnapshot } from "./packages/protocol"
import {
  getPublicDemo,
  staffEditableShow,
} from "./show-library/public-demo-catalogue"
import {
  hasStaffPlaceholder,
  staffAudienceScene,
  staffAudienceSnapshot,
  staffAudienceText,
  staffStageSnapshot,
} from "./staff-placeholders"

const questions = (show: ReturnType<typeof staffEditableShow>) =>
  show.cards.flatMap((card) =>
    card.kind === "quiz" || card.kind === "survey" ? [card] : [],
  )

describe("Staff Party placeholders", () => {
  it("shows no raw template token in the public show, on any scene", () => {
    const show = getPublicDemo("staff-party")!.show
    const words = show.cards.flatMap((card) => [
      "title" in card ? (card.title ?? "") : "",
      ...("question" in card
        ? [card.question, ...card.answers.map((answer) => answer.text ?? "")]
        : []),
    ])
    expect(words.filter((value) => /\[[^\]]+\]/u.test(value))).toEqual([])
    expect(JSON.stringify(show)).toContain("Location 1")
  })

  it("keeps all 34 questions, keys, answer keys and timers identical", () => {
    const shape = (show: ReturnType<typeof staffEditableShow>) =>
      questions(show).map((card) => ({
        key: card.key,
        kind: card.kind,
        correct: card.correctAnswers,
        seconds: card.timeSeconds,
        answers: card.answers.length,
      }))
    const publicShow = getPublicDemo("staff-party")!.show
    expect(questions(publicShow)).toHaveLength(34)
    expect(shape(publicShow)).toEqual(shape(staffEditableShow()))
  })

  it("leaves every token in the editable copy for its creator", () => {
    const pending = questions(staffEditableShow()).filter((card) =>
      [card.question, ...card.answers.map((a) => a.text ?? "")].some(
        hasStaffPlaceholder,
      ),
    )
    expect(pending).toHaveLength(18)
  })

  it("does not rewrite brackets the creator wrote", () => {
    for (const value of ["[Mrs Levy]", "Room [B]", "Name 1", "[שם 1]"]) {
      expect(staffAudienceText(value)).toBe(value)
    }
  })

  it("cleans live scenes only for the built-in Staff theme", () => {
    const scene = {
      kind: "voting",
      question: {
        key: "staff-q17",
        question: "Where was this taken?",
        options: [{ label: "[Location 1]" }],
      },
      answers: ["[Location 1]"],
    }
    expect(staffAudienceScene(scene, "staff-party")).toEqual({
      ...scene,
      question: { ...scene.question, options: [{ label: "Location 1" }] },
      answers: ["Location 1"],
    })
    expect(staffAudienceScene(scene, "number-quest")).toBe(scene)
  })

  it("does not offer the theme its own artwork as question media", () => {
    const own = ["poster", "brand", "backdrop", "folder-red", "desk-timer"]
    const authored = { key: "staff-q01:question-decoration", type: "lottie" }
    const snapshot = {
      question: "Q",
      answers: [],
      media: { key: "staff-q17:media", type: "video" },
      mediaSlots: [
        authored,
        ...own.map((id) => ({
          key: `theme-media:staff-party-original.${id}`,
          type: "image",
        })),
      ],
    } as unknown as RuntimeSnapshot
    const editing = { ...snapshot, presentation: { editing: true } }

    for (const value of [snapshot, editing as RuntimeSnapshot]) {
      expect(staffStageSnapshot(value).mediaSlots).toEqual([authored])
      expect(staffStageSnapshot(value).media).toEqual(snapshot.media)
    }
  })

  it("cleans hosted text without touching votes, and never while editing", () => {
    const snapshot = {
      question: "Who is known for saying, “[catchphrase]”?",
      answers: [{ id: "0", label: "[Name 1]", percent: 40, votes: 2 }],
    } as RuntimeSnapshot
    expect(staffAudienceSnapshot(snapshot)).toMatchObject({
      question: "Who is known for saying, “…”?",
      answers: [{ id: "0", label: "Name 1", percent: 40, votes: 2 }],
    })
    const editing = { ...snapshot, presentation: { editing: true } }
    expect(staffAudienceSnapshot(editing as RuntimeSnapshot)).toBe(editing)
  })
})
