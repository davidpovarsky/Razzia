import { projectPackageLobbyAccess } from "./lobby-access"
import { describe, expect, it } from "vitest"
import {
  RendererMessageGuard,
  rendererMessageSchema,
  runtimeSnapshotForCapabilities,
  runtimeSnapshotSchema,
} from "../../core/packages/protocol"
import type { ShowScene } from "../tadazz-show/presentation-scene"
import { projectPackageScene } from "./projection"

const question = {
  key: "question-8",
  question: "Which memory?",
  number: 8,
  totalQuestions: 23,
  options: [{ label: "First" }, { label: "Second" }, { label: "Third" }],
}
const project = (scene: ShowScene) =>
  projectPackageScene({ scene, serverTime: 18_000, paused: false })

describe("public package scene projection", () => {
  it("withholds answer content during the root-owned question reading interval", () => {
    const result = project({ kind: "question", key: "question", question })
    expect(result.phase).toBe("question")
    expect(result.question).toBe(question.question)
    expect(result.answers).toEqual([])
  })

  it("publishes the same options when voting opens", () => {
    const result = project({
      kind: "voting",
      key: "question",
      question,
      questionType: "single",
      seconds: 10,
      remainingSeconds: 10,
      totalPlayers: 1,
      answers: [],
    })
    expect(result.phase).toBe("voting")
    expect(result.answers.map((answer) => answer.label)).toEqual([
      "First",
      "Second",
      "Third",
    ])
    expect(result.answers.every((answer) => answer.correct === undefined)).toBe(
      true,
    )
  })

  it("projects authored leaderboard cards with their public ranks and canonical metadata", () => {
    const result = projectPackageScene({
      scene: {
        kind: "scene",
        key: "scene-leaderboard-3",
        scene: { kind: "leaderboard", title: "The Honour Roll" },
        activeSceneData: {
          leaderboard: {
            entries: [
              { rank: 1, displayName: "A", points: 4000 },
              { rank: 2, displayName: "B", points: 3000 },
              { rank: 2, displayName: "C", points: 3000 },
            ],
          },
        },
        startedAt: 10_000,
      },
      serverTime: 18_000,
      paused: false,
      questionNumber: 23,
      questionCount: 23,
      finalLeaderboard: true,
    })

    expect(result).toMatchObject({
      phase: "leaderboard",
      title: "The Honour Roll",
      cardKind: "leaderboard",
      cardTitle: "The Honour Roll",
      questionNumber: 23,
      questionCount: 23,
      finalLeaderboard: true,
      phaseElapsedMs: 8000,
      leaders: [
        { label: "A", score: 4000, rank: 1 },
        { label: "B", score: 3000, rank: 2 },
        { label: "C", score: 3000, rank: 2 },
      ],
      answers: [],
    })
    expect(result).not.toHaveProperty("activeSceneData")
    expect(result).not.toHaveProperty("startedAt")
  })

  it("holds the authoritative pause position and resumes from the adjusted origin", () => {
    const scene: ShowScene = {
      kind: "scene",
      key: "leaderboard",
      scene: { kind: "leaderboard" },
      startedAt: 10_000,
      elapsedMs: 6500,
      paused: true,
    }
    for (const serverTime of [18_000, 50_000, 90_000]) {
      expect(
        projectPackageScene({ scene, serverTime, paused: true }).phaseElapsedMs,
      ).toBe(6500)
    }
    expect(
      projectPackageScene({
        scene: { ...scene, startedAt: 83_500, paused: false },
        serverTime: 90_000,
        paused: false,
      }).phaseElapsedMs,
    ).toBe(6500)
    expect(
      projectPackageScene({
        scene: { ...scene, startedAt: 83_500, paused: false },
        serverTime: 91_000,
        paused: false,
      }).phaseElapsedMs,
    ).toBe(7500)
  })

  it("uses an explicit server final-leaderboard fact and never infers it from titles", () => {
    const scene: ShowScene = {
      kind: "scene",
      key: "leaderboard",
      scene: { kind: "leaderboard", title: "Final winners" },
      activeSceneData: { leaderboard: { entries: [], isFinal: false } },
    }
    expect(project(scene).finalLeaderboard).toBe(false)
    expect(
      project({ ...scene, activeSceneData: undefined }).finalLeaderboard,
    ).toBeUndefined()
    const finalScene: ShowScene = {
      ...scene,
      scene: { kind: "leaderboard", title: "Same title as every round" },
      activeSceneData: { leaderboard: { entries: [], isFinal: true } },
    }
    expect(project(finalScene).finalLeaderboard).toBe(true)
    expect(
      projectPackageScene({
        scene: finalScene,
        serverTime: 18_000,
        paused: false,
        finalLeaderboard: false,
      }).finalLeaderboard,
    ).toBe(false)
    expect(project(finalScene)).not.toHaveProperty("activeSceneData")
  })

  it("keeps quiz question/answer layout metadata and withholds solutions before reveal", () => {
    const withPrivateExtras = {
      ...question,
      solutions: [1],
      accountId: "private-account",
      options: question.options.map((option, index) => ({
        ...option,
        correct: index === 1,
        votes: 9,
      })),
    }
    const result = project({
      kind: "voting",
      key: "voting-8",
      question: withPrivateExtras,
      questionType: "single",
      seconds: 25,
      remainingSeconds: 12,
      totalPlayers: 30,
      answers: ["First", "Second", "Third"],
    })

    expect(result).toMatchObject({
      phase: "voting",
      question: "Which memory?",
      questionNumber: 8,
      questionCount: 23,
      answers: [
        { id: "0", label: "First" },
        { id: "1", label: "Second" },
        { id: "2", label: "Third" },
      ],
    })
    for (const option of result.answers) {
      expect(option).not.toHaveProperty("correct")
      expect(option).not.toHaveProperty("votes")
      expect(option).not.toHaveProperty("percent")
    }
    expect(JSON.stringify(result)).not.toContain("private-account")
    expect(result).not.toHaveProperty("solutions")
  })

  it("exposes correctness only for the native quiz result phase", () => {
    const scene: ShowScene = {
      kind: "results",
      key: "results-8",
      question,
      questionType: "single",
      reveal: { mode: "quiz", counts: [2, 6, 2], solutions: [1] },
    }
    expect(project(scene).answers).toEqual([
      { id: "0", label: "First", percent: 20, votes: 2, correct: false },
      { id: "1", label: "Second", percent: 60, votes: 6, correct: true },
      { id: "2", label: "Third", percent: 20, votes: 2, correct: false },
    ])
    const survey = project({
      ...scene,
      reveal: { mode: "survey", counts: [2, 6, 2], solutions: [1] },
    })
    expect(survey.answers.every((answer) => !("correct" in answer))).toBe(true)
  })

  it("does not reinterpret interim popularity winners as correct quiz answers", () => {
    const result = project({
      kind: "scene",
      key: "interim",
      scene: { kind: "interimResults", title: "Audience vote" },
      activeSceneData: {
        interimResults: {
          sourceQuestionId: "q1",
          questionText: "Favourite memory?",
          totalResponders: 5,
          options: [
            { label: "Trip", answerIndex: 2, count: 5, percentage: 100 },
          ],
          winners: [2],
        },
      },
    })
    expect(result.phase).toBe("results")
    expect(result.question).toBe("Favourite memory?")
    expect(result.answers).toEqual([
      { id: "2", label: "Trip", percent: 100, votes: 5 },
    ])
  })

  it("reveals audience counts and correctness only at their host-owned stages", () => {
    const scene: ShowScene = {
      kind: "results",
      key: "results-8",
      question,
      questionType: "single",
      reveal: { mode: "quiz", counts: [2, 6, 2], solutions: [1] },
    }
    const at = (revealStage: "pending" | "audience" | "correct") =>
      projectPackageScene({
        scene,
        serverTime: 18_000,
        paused: false,
        revealStage,
      })
    const pending = at("pending")
    expect(pending.revealStage).toBe("pending")
    expect(pending.answers).toEqual(
      question.options.map((option, index) => ({
        id: String(index),
        label: option.label,
      })),
    )
    const audience = at("audience")
    expect(audience.answers[1]).toEqual({
      id: "1",
      label: "Second",
      percent: 60,
      votes: 6,
    })
    expect(audience.answers.every((answer) => !("correct" in answer))).toBe(
      true,
    )
    expect(at("correct").answers[1].correct).toBe(true)
  })

  it("samples percentages over three seconds without publishing correctness early", () => {
    const scene: ShowScene = {
      kind: "results",
      key: "result",
      question,
      questionType: "single",
      reveal: { mode: "quiz", counts: [2, 6, 2], solutions: [1] },
    }
    const at = (elapsed: number, reducedMotion = false) =>
      projectPackageScene({
        scene,
        serverTime: 18_000,
        paused: false,
        revealStage: elapsed < 3000 ? "audience" : "correct",
        phaseElapsedMs: elapsed,
        reducedMotion,
      })
    expect(at(0).answers[1].percent).toBe(0)
    expect(at(1500).answers[1].percent).toBe(30)
    expect(at(2999).answers[1].correct).toBeUndefined()
    expect(at(3000).answers[1]).toMatchObject({ percent: 60, correct: true })
    expect(at(0, true).answers[1].percent).toBe(60)
  })

  it("retains the previous snapshot contract and accepts additive presentation metadata", () => {
    const previousSnapshot = {
      roomId: "room",
      questionId: "question",
      epoch: 1,
      sequence: 1,
      role: "spectator",
      phase: "question",
      locale: "en",
      reducedMotion: false,
      title: "Game",
      question: "Question",
      answers: [],
      leaders: [],
      personalResult: null,
      serverTime: 18_000,
      deadline: null,
      remainingMs: 0,
      paused: false,
      canAnswer: false,
      labels: { submit: "Submit", waiting: "Waiting", results: "Results" },
    }
    expect(runtimeSnapshotSchema.parse(previousSnapshot)).toEqual(
      previousSnapshot,
    )
    expect(
      runtimeSnapshotSchema.safeParse({
        ...previousSnapshot,
        ...project({ kind: "question", key: "question", question }),
      }).success,
    ).toBe(true)
    expect(
      runtimeSnapshotSchema.safeParse({
        ...previousSnapshot,
        accountId: "private",
      }).success,
    ).toBe(false)
  })

  it("keeps strict old SDK bootstrap snapshots unchanged until metadata is negotiated", () => {
    const snapshot = runtimeSnapshotSchema.parse({
      roomId: "room",
      questionId: "question",
      epoch: 1,
      sequence: 1,
      role: "spectator",
      phase: "leaderboard",
      locale: "en",
      reducedMotion: false,
      title: "Game",
      question: "",
      answers: [],
      leaders: [],
      personalResult: null,
      serverTime: 18_000,
      deadline: null,
      remainingMs: 0,
      paused: false,
      canAnswer: false,
      labels: { submit: "Submit", waiting: "Waiting", results: "Results" },
      questionNumber: 23,
      questionCount: 23,
      cardKind: "leaderboard",
      cardTitle: "The Honour Roll",
      finalLeaderboard: true,
      phaseElapsedMs: 6500,
    })
    const oldStrictSchema = runtimeSnapshotSchema.omit({
      questionNumber: true,
      questionCount: true,
      cardKind: true,
      cardTitle: true,
      finalLeaderboard: true,
      phaseElapsedMs: true,
    })
    expect(oldStrictSchema.safeParse(snapshot).success).toBe(false)
    const initial = runtimeSnapshotForCapabilities(snapshot)
    expect(oldStrictSchema.safeParse(initial).success).toBe(true)
    expect(runtimeSnapshotForCapabilities(snapshot, 1)).toEqual(snapshot)
    expect(snapshot.phaseElapsedMs).toBe(6500)
    expect(initial).not.toHaveProperty("phaseElapsedMs")
  })

  it("negotiates capabilities separately from unchanged READY and rejects stale announcements", () => {
    const channel = "a".repeat(64)
    const context = {
      roomId: "room",
      questionId: "question",
      role: "spectator" as const,
      epoch: 3,
    }
    const ready = {
      ...context,
      v: 1,
      channel,
      sequence: 1,
      type: "READY",
      runtimeApi: 1,
    }
    const capability = {
      ...context,
      v: 1,
      channel,
      sequence: 2,
      type: "RUNTIME_CAPABILITIES",
      snapshotMetadataVersion: 1,
    }
    const guard = new RendererMessageGuard(channel)
    expect(rendererMessageSchema.parse(ready)).toEqual(ready)
    expect(guard.accept(ready, context, 10_000)?.type).toBe("READY")
    expect(guard.accept(capability, context, 10_001)?.type).toBe(
      "RUNTIME_CAPABILITIES",
    )
    expect(guard.accept(capability, context, 10_002)).toBeNull()
    expect(
      guard.accept({ ...capability, sequence: 3, epoch: 2 }, context, 10_003),
    ).toBeNull()
    expect(
      rendererMessageSchema.safeParse({
        ...capability,
        snapshotMetadataVersion: 4,
      }).success,
    ).toBe(false)
  })

  it("projects both country codes for themed lobbies and hides them in web-only mode", () => {
    const projectLobby = (joinMode: "phone-only" | "web-only") =>
      projectPackageScene({
        scene: { kind: "lobby", key: "lobby" },
        serverTime: 0,
        paused: false,
        lobby: {
          joinMode,
          dialNumbers: { uk: "+443306131984", il: "+972772263533" },
        },
      })
    const phone = projectLobby("phone-only")
    expect(phone.joinPhoneNumber).toBe("+972 77 226 3533 / +44 330 613 1984")
    expect(phone.lobby?.dialNumbers).toEqual({
      uk: "+44 330 613 1984",
      il: "+972 77 226 3533",
    })
    const single = projectPackageScene({
      scene: { kind: "lobby", key: "lobby" },
      serverTime: 0,
      paused: false,
      lobby: { joinMode: "both", dialNumbers: { uk: "+443306131984" } },
    })
    expect(single.joinPhoneNumber).toBe("0330 613 1984")
    expect(single.lobby?.dialNumbers).toEqual({ uk: "0330 613 1984" })
    const web = projectLobby("web-only")
    expect(web.joinPhoneNumber).toBeUndefined()
    expect(web.lobby?.dialNumbers).toBeUndefined()
  })

  it("negotiates phone/register fields only with a v2 SDK and never spreads private roster data", () => {
    const lobby = projectPackageScene({
      scene: { kind: "lobby", key: "lobby" },
      serverTime: 0,
      paused: false,
      lobby: {
        dialNumber: "+44 20 0000 0000",
        instructions: ["Stay on the line."],
        roster: [
          {
            id: "attendee-1",
            label: "Alex",
            connected: true,
            phoneE164: "PRIVATE",
          } as never,
        ],
      },
    })
    expect(lobby).toMatchObject({
      joinPhoneNumber: "020 0000 0000",
      lobbyInstructions: ["Stay on the line."],
      roster: [{ id: "attendee-1", label: "Alex", connected: true }],
    })
    expect(JSON.stringify(lobby)).not.toContain("PRIVATE")
    const snapshot = runtimeSnapshotSchema.parse({
      ...lobby,
      roomId: "room",
      questionId: "",
      epoch: 0,
      sequence: 1,
      role: "spectator",
      locale: "en",
      reducedMotion: false,
      serverTime: 0,
      deadline: null,
      remainingMs: 0,
      paused: false,
      canAnswer: false,
      revealStage: "pending",
      labels: { submit: "Submit", waiting: "Waiting", results: "Results" },
    })
    const v1 = runtimeSnapshotSchema.omit({
      joinPhoneNumber: true,
      lobbyInstructions: true,
      roster: true,
      revealStage: true,
    })
    expect(v1.safeParse(snapshot).success).toBe(false)
    expect(
      v1.safeParse(runtimeSnapshotForCapabilities(snapshot, 1)).success,
    ).toBe(true)
    expect(runtimeSnapshotForCapabilities(snapshot, 3)).toEqual(snapshot)
    expect(runtimeSnapshotForCapabilities(snapshot, 2)).not.toHaveProperty(
      "lobby",
    )
    expect(runtimeSnapshotForCapabilities(snapshot)).not.toHaveProperty(
      "roster",
    )
    expect(runtimeSnapshotForCapabilities(snapshot, 1)).not.toHaveProperty(
      "revealStage",
    )
    expect(
      projectPackageScene({
        scene: { kind: "question", key: "q1", question },
        serverTime: 0,
        paused: false,
        lobby: { roster: lobby.roster },
      }),
    ).not.toHaveProperty("roster")
  })
})

describe("package join access", () => {
  const access = {
    origin: "https://preview.invalid",
    inviteCode: "123456",
    joinMode: "both",
  }

  it("suppresses actionable PIN and QR for locked or unverified access", () => {
    expect(projectPackageLobbyAccess({ ...access, locked: true })).toEqual({
      joinCode: "",
    })
    expect(projectPackageLobbyAccess({ ...access, showQr: false })).toEqual({
      joinCode: "123456",
    })
    expect(
      projectPackageLobbyAccess({ ...access, joinMode: "phone-only" }),
    ).toEqual({ joinCode: "123456" })
  })
})
