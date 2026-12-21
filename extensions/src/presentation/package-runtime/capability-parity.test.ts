import { describe, expect, it } from "vitest"
import {
  packageChoiceAnswerAllowed,
  packageEstimationAnswerAllowed,
  packageStoryTieAllowed,
  packageEditableElementAllowed,
  runtimeSnapshotSchema,
  runtimeSnapshotForCapabilities,
  rendererMessageSchema,
  runtimeMediaRectSchema,
  RendererMessageGuard,
  type RuntimeSnapshot,
} from "../../core/packages/protocol"
import { themeEditableElementsSchema } from "../../core/show-themes/selection"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import {
  projectPackagePresentation,
  projectPackageScene,
  packageSceneImageUrls,
} from "./projection"
import type { ShowScene } from "../tadazz-show/presentation-scene"

const image = "data:image/png;base64,AAAA"
const snapshot = (
  overrides: Partial<RuntimeSnapshot> = {},
): RuntimeSnapshot => ({
  roomId: "room",
  questionId: "q1",
  epoch: 3,
  sequence: 1,
  role: "player",
  phase: "voting",
  locale: "en",
  reducedMotion: false,
  title: "Game",
  question: "How far?",
  answers: [
    { id: "0", label: "A" },
    { id: "1", label: "B" },
  ],
  leaders: [],
  personalResult: null,
  serverTime: 2000,
  deadline: 9000,
  remainingMs: 7000,
  paused: false,
  canAnswer: true,
  labels: { submit: "Submit", waiting: "Waiting", results: "Results" },
  ...overrides,
})
const envelope = {
  v: 1,
  channel: "a".repeat(64),
  roomId: "room",
  questionId: "q1",
  epoch: 3,
  sequence: 1,
  role: "player",
} as const

describe("package runtime v3 capability boundary", () => {
  it("never sends v3 fields to a strict installed v0/v1/v2 bundle", () => {
    const value = snapshot({
      questionType: "estimation",
      estimation: { min: -10, max: 100, step: 0.5, inputMode: "input" },
      presentation: {
        answerEntrance: "cascade-drop",
        answerEntranceKey: "q1:attempt1",
        answerEntranceElapsedMs: 450,
      },
      media: { key: "q1:media", type: "video", fit: "contain" },
      mediaSlots: [{ key: "q1:decoration", type: "lottie", fit: "contain" }],
      canResolveStoryTie: true,
      interimResults: {
        sourceQuestionId: "q1",
        questionText: "Public",
        totalResponders: 0,
        options: [],
      },
      leaderboardRevealFromRank: 3,
      questionNote: "Public note",
      questionImageAlt: "Photo",
      answers: [
        {
          id: "0",
          label: "A",
          alt: "Shape",
          display: "image",
          imageTreatment: "silhouette",
        },
      ],
      scene: { subtitle: "Public", durationSeconds: 10 },
      teams: [{ id: "team-a", label: "A", score: 30 }],
      fullShow: { storyRoles: ["Narrator"] },
      lobby: { showQr: true },
      personalSummary: { message: "Correct", totalPoints: 30, aheadOfMe: null },
      summary: { totalPlayers: 10, totalQuestions: 20 },
    })
    const legacy = runtimeSnapshotSchema
      .omit({
        canResolveStoryTie: true,
        interimResults: true,
        leaderboardRevealFromRank: true,
        questionType: true,
        questionNote: true,
        questionImageAlt: true,
        mediaSlots: true,
        estimation: true,
        estimationResult: true,
        presentation: true,
        media: true,
        scene: true,
        teams: true,
        answerRecap: true,
        fullShow: true,
        lobby: true,
        personalSummary: true,
        summary: true,
      })
      .extend({
        answers: runtimeSnapshotSchema.shape.answers.element
          .omit({ alt: true, display: true, imageTreatment: true })
          .array()
          .max(64),
      })
    expect(legacy.safeParse(value).success).toBe(false)
    for (const version of [undefined, 1, 2] as const) {
      const downgraded = runtimeSnapshotForCapabilities(value, version)
      expect(legacy.safeParse(downgraded).success).toBe(true)
      expect(downgraded.answers).toEqual([{ id: "0", label: "A" }])
      expect(downgraded).not.toHaveProperty("presentation")
    }
    expect(runtimeSnapshotForCapabilities(value, 3)).toBe(value)
  })

  it("preserves v1 and v2 negotiation before the v3 announcement", () => {
    const guard = new RendererMessageGuard(envelope.channel)
    for (const version of [1, 2, 3] as const) {
      expect(
        guard.accept(
          {
            ...envelope,
            sequence: version,
            type: "RUNTIME_CAPABILITIES",
            snapshotMetadataVersion: version,
          },
          envelope,
          2000 + version,
        )?.type,
      ).toBe("RUNTIME_CAPABILITIES")
    }
    expect(
      guard.accept(
        {
          ...envelope,
          sequence: 4,
          epoch: 2,
          type: "ESTIMATION_ANSWER_INTENT",
          value: 42,
        },
        envelope,
        2005,
      ),
    ).toBeNull()
  })

  it.each([NaN, Infinity, -Infinity])(
    "rejects nonfinite numeric answers %s at the message boundary",
    (value) => {
      expect(
        rendererMessageSchema.safeParse({
          ...envelope,
          type: "ESTIMATION_ANSWER_INTENT",
          value,
        }).success,
      ).toBe(false)
    },
  )

  it("accepts bounded media geometry and rejects off-stage or unknown keys", () => {
    expect(
      runtimeMediaRectSchema.safeParse({
        x: 0.1,
        y: 0.1,
        width: 0.8,
        height: 0.8,
      }).success,
    ).toBe(true)
    for (const rect of [
      { x: -0.1, y: 0, width: 1, height: 1 },
      { x: 0.8, y: 0, width: 0.3, height: 1 },
      { x: 0, y: 0, width: Infinity, height: 1 },
      { x: 0, y: 0, width: 1, height: 1, url: "https://private.invalid" },
    ]) {
      expect(runtimeMediaRectSchema.safeParse(rect).success).toBe(false)
    }
    expect(
      rendererMessageSchema.safeParse({
        ...envelope,
        type: "MEDIA_LAYOUT",
        mediaKey: "q1:media",
        rect: null,
      }).success,
    ).toBe(true)
  })
})

describe("native answer authority for imported renderers", () => {
  it("uses single and multiple selection semantics with known IDs", () => {
    expect(
      packageChoiceAnswerAllowed(snapshot({ questionType: "single" }), ["0"]),
    ).toBe(true)
    expect(
      packageChoiceAnswerAllowed(snapshot({ questionType: "single" }), [
        "0",
        "1",
      ]),
    ).toBe(false)
    expect(
      packageChoiceAnswerAllowed(snapshot({ questionType: "multi" }), [
        "0",
        "1",
      ]),
    ).toBe(true)
    for (const ids of [[], ["0", "0"], ["unowned"]]) {
      expect(
        packageChoiceAnswerAllowed(snapshot({ questionType: "multi" }), ids),
      ).toBe(false)
    }
  })
  it("routes raw numeric estimates to the native contract without treating them as choice indices", () => {
    const value = snapshot({
      questionType: "estimation",
      answers: [],
      estimation: { min: -10, max: 100, step: 0.5, inputMode: "input" },
    })
    for (const number of [-10, 0, 42.25, 100]) {
      expect(packageEstimationAnswerAllowed(value, number)).toBe(true)
    }
    for (const number of [-11, 101, NaN, Infinity]) {
      expect(packageEstimationAnswerAllowed(value, number)).toBe(false)
    }
    expect(packageChoiceAnswerAllowed(value, ["0"])).toBe(false)
    expect(
      packageEstimationAnswerAllowed(snapshot({ questionType: "single" }), 1),
    ).toBe(false)
  })
  it.each([
    { role: "manager" as const },
    { role: "spectator" as const },
    { paused: true },
    { canAnswer: false },
    { phase: "question" as const },
    { phase: "voteLocked" as const },
    { phase: "results" as const },
  ])("never accepts answers outside the native voting gate: %j", (change) => {
    expect(
      packageChoiceAnswerAllowed(
        snapshot({ questionType: "single", ...change }),
        ["0"],
      ),
    ).toBe(false)
    expect(
      packageEstimationAnswerAllowed(
        snapshot({
          questionType: "estimation",
          estimation: { min: 0, max: 100, step: 1, inputMode: "input" },
          ...change,
        }),
        42,
      ),
    ).toBe(false)
  })
})

describe("public native presentation parity", () => {
  it("withholds estimate target and closest-guess information until correctness reveal", () => {
    const scene: ShowScene = {
      kind: "results",
      key: "q1",
      questionType: "estimation",
      question: {
        key: "q1",
        question: "How far?",
        number: 1,
        totalQuestions: 1,
        options: [],
      },
      reveal: { mode: "quiz", counts: [], solutions: [42] },
      estimation: {
        min: 0,
        max: 100,
        target: 42,
        guessesCount: 3,
        closestGuess: 40,
        median: 50,
        guesses: [40, 50, 60],
      },
    }
    const at = (revealStage: RuntimeSnapshot["revealStage"]) =>
      projectPackageScene({
        scene,
        serverTime: 2000,
        paused: false,
        revealStage,
      })
    expect(at("pending").estimationResult).toEqual({
      min: 0,
      max: 100,
      guessesCount: 0,
    })
    expect(at("audience").estimationResult).toEqual({
      min: 0,
      max: 100,
      guessesCount: 3,
      median: 50,
      guesses: [40, 50, 60],
    })
    expect(at("correct").estimationResult).toMatchObject({
      target: 42,
      closestGuess: 40,
    })
  })

  it("projects full scene content and approved imagery without copying private records", () => {
    const scene: ShowScene = {
      kind: "scene",
      key: "round-recap",
      scene: {
        kind: "answerRecap",
        title: "Round",
        subtitle: "Our answers",
        durationMs: 8000,
        recapItems: [{ label: "Memory", image: "/media/a.png" }],
      },
      activeSceneData: {
        answerRecap: {
          totalQuestionsInRange: 1,
          completedQuestionsCount: 1,
          mode: "mostSelected",
          maxItemsPerPage: 4,
          showCounts: true,
          showPercentages: true,
          items: [
            {
              questionId: "q1",
              questionNumber: 1,
              questionText: "Favourite?",
              playMode: "survey",
              totalResponders: 2,
              winningOptions: [
                {
                  answerIndex: 1,
                  label: "A",
                  count: 2,
                  percentage: 100,
                  imageUrl: "/media/a.png",
                },
              ],
            },
          ],
        },
        fullShow: {
          storyRoles: ["Narrator"],
          winners: [{ title: "A", imageUrl: "/media/a.png" }],
          connectedTables: [1],
          privatePhone: "SECRET",
        } as never,
      },
    }
    const result = projectPackageScene({
      scene,
      serverTime: 0,
      paused: false,
      images: { "/media/a.png": image },
    })
    expect(result.scene).toMatchObject({
      subtitle: "Our answers",
      durationMs: 8000,
      recapItems: [{ label: "Memory", image }],
    })
    expect(result.answerRecap?.items[0].winningOptions[0].imageUrl).toBe(image)
    expect(result.fullShow?.winners?.[0].imageUrl).toBe(image)
    expect(JSON.stringify(result)).not.toContain("SECRET")
    expect(JSON.stringify(result)).not.toContain("/media/")
    expect(packageSceneImageUrls(scene)).toEqual(["/media/a.png"])
  })

  it("projects resolved engine options without changing theme artwork or defaults", () => {
    const theme = resolveShowTheme({ role: "spectator" })
    const result = projectPackagePresentation({
      theme,
      slot: "answerCards",
      answerEntranceKey: "q1:3",
      answerEntranceElapsedMs: 500,
      stageAnimations: {
        answerBadgeEntrance: {
          preset: "fan-flip",
          durationMs: 800,
          timing: "sequential",
          staggerMs: 90,
        },
      },
    })
    expect(result.tokens).toEqual(theme.definition.tokens)
    expect(result.answerEntranceKey).toBe("q1:3")
    expect(result.stageAnimations?.answerBadgeEntrance?.preset).toBe("fan-flip")
    expect(
      runtimeSnapshotSchema.safeParse(snapshot({ presentation: result }))
        .success,
    ).toBe(true)
  })
})

describe("host media and Studio editing admission", () => {
  it("accepts batched rectangles with no URLs or unbounded item count", () => {
    const layout = {
      mediaKey: "q1:decoration",
      rect: { x: 0.1, y: 0.1, width: 0.8, height: 0.1 },
    }
    expect(
      rendererMessageSchema.safeParse({
        ...envelope,
        type: "MEDIA_LAYOUT_BATCH",
        layouts: [layout],
      }).success,
    ).toBe(true)
    expect(
      rendererMessageSchema.safeParse({
        ...envelope,
        type: "MEDIA_LAYOUT_BATCH",
        layouts: Array.from({ length: 259 }, () => layout),
      }).success,
    ).toBe(false)
    expect(
      rendererMessageSchema.safeParse({
        ...envelope,
        type: "MEDIA_LAYOUT_BATCH",
        layouts: [{ ...layout, url: "https://untrusted.invalid/movie" }],
      }).success,
    ).toBe(false)
    expect(
      runtimeSnapshotSchema.safeParse(
        snapshot({
          mediaSlots: [
            { key: "same", type: "image", fit: "contain" },
            { key: "same", type: "lottie", fit: "contain" },
          ],
        }),
      ).success,
    ).toBe(false)
  })

  it("allows only existing semantic elements while the trusted editor is active", () => {
    const value = snapshot({ presentation: { editing: true } })
    expect(packageEditableElementAllowed(value, "title")).toBe(true)
    expect(packageEditableElementAllowed(value, "answer:1")).toBe(true)
    expect(packageEditableElementAllowed(value, "answer:2")).toBe(false)
    expect(packageEditableElementAllowed(value, "theme:undeclared")).toBe(false)
    expect(packageEditableElementAllowed(value, "script:body")).toBe(false)
    expect(packageEditableElementAllowed(snapshot(), "title")).toBe(false)
    expect(
      rendererMessageSchema.safeParse({
        ...envelope,
        type: "ELEMENT_SELECT",
        elementId: "title",
        action: "measure",
        rect: null,
      }).success,
    ).toBe(true)
  })

  it("cannot supply a navigation destination through a join intent", () => {
    expect(
      rendererMessageSchema.safeParse({ ...envelope, type: "JOIN_INTENT" })
        .success,
    ).toBe(true)
    expect(
      rendererMessageSchema.safeParse({
        ...envelope,
        type: "JOIN_INTENT",
        url: "https://untrusted.invalid",
      }).success,
    ).toBe(false)
  })
})

describe("native scene interactions and presentation metadata", () => {
  it("allows a story tie only for an authorized live manager and current candidate offset", () => {
    const value = snapshot({
      role: "manager",
      phase: "interlude",
      canResolveStoryTie: true,
      fullShow: {
        tieCandidates: [
          { answerIndex: 7, label: "A", count: 2, percentage: 50 },
        ],
        tieResolvedIndex: null,
      },
    })
    expect(packageStoryTieAllowed(value, 0)).toBe(true)
    for (const index of [-1, 1, 7, 0.5, NaN, Infinity]) {
      expect(packageStoryTieAllowed(value, index)).toBe(false)
    }
    for (const patch of [
      { role: "player" as const },
      { role: "spectator" as const },
      { paused: true },
      { phase: "voting" as const },
      { canResolveStoryTie: false },
      { fullShow: { ...value.fullShow, tieResolvedIndex: 0 } },
    ]) {
      expect(packageStoryTieAllowed({ ...value, ...patch }, 0)).toBe(false)
    }
    expect(
      rendererMessageSchema.safeParse({
        ...envelope,
        type: "STORY_TIE_INTENT",
        candidateIndex: 0,
      }).success,
    ).toBe(true)
    expect(
      rendererMessageSchema.safeParse({
        ...envelope,
        type: "STORY_TIE_INTENT",
        candidateIndex: 64,
      }).success,
    ).toBe(false)
  })

  it("keeps native interim totals, ties, silhouette and rank reveal while excluding nonpublic option fields", () => {
    const scene = {
      kind: "scene",
      key: "interim",
      scene: { kind: "interimResults" },
      activeSceneData: {
        interimResults: {
          sourceQuestionId: "q1",
          questionText: "Favourite?",
          totalResponders: 4,
          isTie: true,
          winners: [1, 3],
          options: [
            {
              answerIndex: 1,
              label: "Shape",
              count: 2,
              percentage: 50,
              imageUrl: "/media/a.png",
              alt: "Silhouette",
              imageTreatment: "silhouette",
              isCorrect: true,
              secret: "PRIVATE",
            },
          ],
        },
        leaderboard: { revealFromRank: 3, entries: [] },
        fullShow: {
          tieCandidates: [
            {
              answerIndex: 1,
              label: "Shape",
              count: 2,
              percentage: 50,
              isCorrect: true,
            },
          ],
        },
      },
    } as unknown as ShowScene
    const projected = projectPackageScene({
      scene,
      serverTime: 1000,
      paused: false,
      images: { "/media/a.png": image },
    })
    expect(projected.interimResults).toMatchObject({
      totalResponders: 4,
      isTie: true,
      winners: [1, 3],
      options: [
        { imageTreatment: "silhouette", alt: "Silhouette", imageUrl: image },
      ],
    })
    expect(projected.answers[0]).toMatchObject({
      imageTreatment: "silhouette",
      alt: "Silhouette",
    })
    expect(projected.leaderboardRevealFromRank).toBe(3)
    expect(JSON.stringify(projected)).not.toContain("PRIVATE")
    expect(JSON.stringify(projected)).not.toContain("isCorrect")
  })

  it("supports the native maximum of 64 declared images with both aliases and active slot images", () => {
    const base = resolveShowTheme({ role: "manager" })
    const assets = Array.from({ length: 67 }, (_, index) => ({
      id: `picture-${index}`,
      kind: "image" as const,
      sha256: "a".repeat(64),
      bytes: 4,
      provenance: "Test fixture",
      rights: "owner-authorized" as const,
      preload: "slot" as const,
      url: `/media/picture-${index}.png`,
    }))
    const editableElements = themeEditableElementsSchema.parse(
      assets.slice(0, 64).map((asset) => ({
        id: `theme:${asset.id}`,
        label: { en: asset.id },
        properties: ["imageUrl"],
        placement: {
          assetId: asset.id,
          slots: ["question"],
          x: 0,
          y: 0,
          width: 10,
          height: 10,
        },
      })),
    )
    const theme = {
      ...base,
      definition: { ...base.definition, assets },
      editableElements,
      slots: {
        ...base.slots,
        question: {
          ...base.slots.question,
          logoAssetId: assets[64].id,
          mediaAssetId: assets[65].id,
          overlayAssetId: assets[66].id,
        },
      },
    }
    const presentation = projectPackagePresentation({
      theme,
      slot: "question",
      images: Object.fromEntries(assets.map((asset) => [asset.url, image])),
    })
    expect(Object.keys(presentation.images ?? {})).toHaveLength(134)
    expect(presentation.images?.[assets[66].id]).toBe(image)
  })
})
