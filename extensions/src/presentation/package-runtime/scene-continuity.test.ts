import { describe, expect, it } from "vitest"
import {
  createPackageSceneContinuity,
  type PackageScenePresentation,
} from "./scene-continuity"

function question(id: string): PackageScenePresentation {
  return {
    scene: {
      kind: "question",
      key: `question:${id}`,
      question: {
        key: id,
        question: `Question ${id}`,
        number: 1,
        totalQuestions: 2,
        options: [],
      },
    },
    questionId: id,
    epoch: 1,
    sequence: 3,
    remainingMs: 2000,
    deadline: 102000,
    backgroundUrl: "/media/question.png",
  }
}

const pending = (id: string): PackageScenePresentation => ({
  ...question(id),
  scene: { kind: "wait", key: "wait:question-content", text: "" },
  epoch: 2,
  sequence: 4,
})

describe("package presentation across independent socket messages", () => {
  it("holds the new Atelier question through late previous statuses and allows a deliberate jump back", () => {
    const display = createPackageSceneContinuity()
    const opts = { holdQuestionWait: true }
    const first = question("q1")
    const second = question("q2")
    if (second.scene.kind !== "question") throw new Error("fixture")
    second.scene.question.number = 2
    second.sequence = 7
    second.epoch = 2
    display.select("room", first, opts)
    display.select("room", second, opts)
    for (const late of [first, { ...second, scene: first.scene }]) {
      expect(display.select("room", late, opts)).toEqual({
        presentation: second,
        holding: true,
      })
    }
    const jump = { ...first, sequence: 8, epoch: 3 }
    expect(display.select("room", jump, opts)).toEqual({
      presentation: jump,
      holding: false,
    })
  })

  it("does not restart the reading phase when a late status follows the cards", () => {
    const display = createPackageSceneContinuity()
    const opts = { holdQuestionWait: true }
    const first = question("q1")
    if (first.scene.kind !== "question") throw new Error("fixture")
    const cards: PackageScenePresentation = {
      ...first,
      scene: {
        ...first.scene,
        kind: "voting",
        questionType: "single",
        seconds: 25,
        remainingSeconds: 25,
        totalPlayers: 1,
        answers: ["A", "B"],
      },
    }
    display.select("room", cards, opts)
    expect(display.select("room", first, opts)).toEqual({
      presentation: cards,
      holding: true,
    })
    expect(display.select("room", first).holding).toBe(false)
  })

  it("keeps the Atelier round card through stale join snapshots before question one", () => {
    const display = createPackageSceneContinuity()
    const opts = { holdPrepared: true, holdQuestionWait: true }
    const lobby: PackageScenePresentation = {
      ...question(""),
      scene: { kind: "lobby", key: "lobby", inviteCode: "123456" },
    }
    const round: PackageScenePresentation = {
      ...question(""),
      scene: {
        kind: "scene",
        key: "round-one",
        scene: { kind: "transition", title: "Round 1 — The First Brushstroke" },
      },
    }

    expect(display.select("room", lobby, opts).holding).toBe(false)
    display.select("room", round, opts)

    const steps: Array<PackageScenePresentation["scene"]> = [
      lobby.scene,
      { kind: "connecting", key: "connecting" },
      { kind: "wait", key: "wait:room", text: "" },
      {
        kind: "scene",
        key: "phone",
        scene: { kind: "animation", preset: "phone-instructions" },
      },
      {
        kind: "prepared",
        key: "prepared:1",
        questionNumber: 1,
        totalAnswers: 4,
      },
      lobby.scene,
      pending("q1").scene,
    ]

    for (const scene of steps) {
      expect(display.select("room", { ...pending("q1"), scene }, opts)).toEqual(
        {
          presentation: round,
          holding: true,
        },
      )
    }

    expect(display.select("room", question("q1"), opts)).toEqual({
      presentation: question("q1"),
      holding: false,
    })
    display.select("room", round, opts)
    expect(display.select("other-room", lobby, opts).holding).toBe(false)
    display.select("room", round)
    expect(display.select("room", lobby).holding).toBe(false)
  })

  it.each(["Round 1", "Round 2", "Round 3", "How to play", "Masterpiece 1"])(
    "keeps a single outgoing frame from %s until the question is complete",
    (title) => {
      const display = createPackageSceneContinuity()
      const opts = { holdPrepared: true, holdQuestionWait: true }
      const previous: PackageScenePresentation = {
        ...question("old"),
        scene: {
          kind: "scene",
          key: title,
          scene: { kind: "transition", title },
        },
      }
      display.select("host", previous, opts)
      const steps: Array<PackageScenePresentation["scene"]> = [
        { kind: "start", key: "start", subject: "", time: 1 },
        { kind: "wait", key: "wait::1", text: "" },
        {
          kind: "prepared",
          key: "prepared:1",
          questionNumber: 1,
          totalAnswers: 4,
        },
        pending("next").scene,
      ]
      for (const scene of steps) {
        expect(
          display.select("host", { ...pending("next"), scene }, opts),
        ).toEqual({
          presentation: previous,
          holding: true,
        })
      }
      const next = question("next")
      expect(display.select("host", next, opts)).toEqual({
        presentation: next,
        holding: false,
      })
    },
  )

  it("keeps the display on its question through a transient wait, but releases it for a room change", () => {
    const display = createPackageSceneContinuity()
    const first = question("q1")
    const wait: PackageScenePresentation = {
      ...pending("q2"),
      scene: { kind: "wait", key: "wait::2", text: "" },
    }
    display.select("host", first)
    expect(
      display.select("host", wait, {
        holdPrepared: true,
        holdQuestionWait: true,
      }),
    ).toEqual({ presentation: first, holding: true })
    expect(
      display.select(
        "host",
        { ...wait, scene: { kind: "wait", key: "wait:room", text: "" } },
        { holdPrepared: true, holdQuestionWait: true },
      ).holding,
    ).toBe(false)
    display.select("player", first)
    expect(display.select("player", wait, { holdPrepared: true }).holding).toBe(
      false,
    )
  })

  it("holds through numbered preparation only when requested and never crosses rooms", () => {
    const owner = createPackageSceneContinuity()
    const first = question("q1")
    const next = question("q2")
    const prepared: PackageScenePresentation = {
      ...next,
      scene: {
        kind: "prepared",
        key: "prepared:2",
        questionNumber: 2,
        totalAnswers: 4,
      },
    }
    owner.select("host", first)
    expect(owner.select("host", prepared, { holdPrepared: true })).toEqual({
      presentation: first,
      holding: true,
    })
    expect(
      owner.select("host", pending("q2"), { holdPrepared: true }).presentation,
    ).toBe(first)
    expect(owner.select("host", next, { holdPrepared: true })).toEqual({
      presentation: next,
      holding: false,
    })
    expect(
      owner.select("other", prepared, { holdPrepared: true }).presentation,
    ).toBe(prepared)
    expect(owner.select("host", prepared)).toEqual({
      presentation: prepared,
      holding: false,
    })
  })

  it("keeps the complete previous frame during a counter/envelope/status race", () => {
    const owner = createPackageSceneContinuity()
    const first = {
      ...question("q1"),
      phaseElapsedMs: 1800,
      revealStage: "correct" as const,
    }
    expect(owner.select("room/theme/manager", first)).toEqual({
      presentation: first,
      holding: false,
    })
    for (const id of ["q1", "q2", "q1"]) {
      const selected = owner.select("room/theme/manager", pending(id))
      expect(selected.holding).toBe(true)
      expect(selected.presentation).toBe(first)
      expect(selected.presentation.questionId).toBe("q1")
      expect(selected.presentation.epoch).toBe(1)
      expect(selected.presentation.phaseElapsedMs).toBe(1800)
      expect(selected.presentation.revealStage).toBe("correct")
    }
    const next = question("q2")
    expect(owner.select("room/theme/manager", next)).toEqual({
      presentation: next,
      holding: false,
    })
  })

  it("releases the retained frame at an explicit lobby, closing or disconnected scene", () => {
    for (const scene of [
      { kind: "lobby", key: "lobby" },
      { kind: "connecting", key: "connecting" },
    ] as const) {
      const owner = createPackageSceneContinuity()
      owner.select("room/theme/manager", question("q1"))
      const next = { ...question(""), scene }
      expect(owner.select("room/theme/manager", next)).toEqual({
        presentation: next,
        holding: false,
      })
    }
  })

  it.each([
    "other-room/theme/manager",
    "room/other-theme/manager",
    "room/theme/player",
  ])(
    "cannot retain a previous room, renderer or role's data in %s",
    (identity) => {
      const owner = createPackageSceneContinuity()
      owner.select("room/theme/manager", question("private-old"))
      const next = pending("new")
      expect(owner.select(identity, next)).toEqual({
        presentation: next,
        holding: true,
      })
    },
  )

  it("keeps a submitted player's question and choices across WAIT acknowledgements", () => {
    const owner = createPackageSceneContinuity()
    const reading = question("q1")

    if (reading.scene.kind !== "question") {
      throw new Error("Question fixture")
    }

    const voting: PackageScenePresentation = {
      ...reading,
      scene: {
        ...reading.scene,
        kind: "voting",
        questionType: "single",
        seconds: 20,
        remainingSeconds: 20,
        totalPlayers: 1,
        answers: ["A", "B"],
        question: {
          ...reading.scene.question,
          options: [{ label: "A" }, { label: "B" }],
        },
      },
    }
    owner.select("room/theme/player", voting)
    const waiting: PackageScenePresentation = {
      ...voting,
      epoch: 2,
      sequence: 5,
      remainingMs: 18000,
      scene: {
        kind: "wait",
        key: "wait:submitted",
        text: "game:waitingForAnswers",
      },
    }
    const locked = owner.select("room/theme/player", waiting)
    expect(locked.holding).toBe(true)
    expect(locked.presentation.scene).toBe(voting.scene)
    expect(locked.presentation.remainingMs).toBe(18000)
    expect(locked.presentation.sequence).toBe(5)
    expect(
      owner.select("room/theme/player", { ...waiting, questionId: "q2" }),
    ).toEqual({
      presentation: { ...waiting, questionId: "q2" },
      holding: false,
    })
    expect(owner.select("other-room/theme/player", waiting)).toEqual({
      presentation: waiting,
      holding: false,
    })
  })

  it("does not invent content for a cold pending snapshot", () => {
    const owner = createPackageSceneContinuity()
    const next = pending("q1")
    expect(owner.select("room/theme/manager", next)).toEqual({
      presentation: next,
      holding: true,
    })
  })
})
