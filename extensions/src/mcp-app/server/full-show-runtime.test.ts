/* oxlint-disable typescript/require-await -- Repository doubles preserve asynchronous reads and rejected writes. */
import { describe, expect, it } from "vitest"
import { randomUUID } from "node:crypto"
import { createPackageFixture } from "../../testkit/package-fixtures"
import {
  showThemeDefinitionSchema,
  type ShowThemeDefinition,
} from "../../core/show-themes/definition"
import { createFullShowPreviewPortV3 } from "./full-show-frame"
import { createFullShowSelectionPortV3 } from "./full-show-selection"
import { withThemeDefinitions } from "./authoring-policy"
import { normalizeStoredDraft } from "./authoring"
import type {
  DraftRecord,
  DraftRepository,
  VerifiedPrincipal,
} from "./dependencies"
import { fullShowFrameV3Schema } from "../contracts/full-show-frame"
import {
  applyFullShowRuntimeImages,
  isFullShowRuntimeImagePath,
} from "../contracts/runtime-frame"

const owner = "f2eb7ba8-d25c-4788-af61-0cf432fe022c"
const principal: VerifiedPrincipal = {
  accountId: owner,
  issuer: "https://tadazz.example/oauth",
  audience: "https://tadazz.example/mcp",
  subject: owner,
  clientId: "client",
  grantId: "grant",
  scopes: ["tadazz.drafts.read"],
  expiresAt: Date.now() + 300000,
  active: true,
  accountsEnabled: true,
}
const context = {
  mode: "demo",
  role: "spectator",
  locale: "en",
  reducedMotion: false,
  join: "unavailable-demo",
  actions: "synthetic-only",
} as const
function fixture(
  kind: "theme" | "declarative" = "theme",
  transform?: (value: Record<string, unknown>) => void,
) {
  const source = createPackageFixture(kind)
  const raw = JSON.parse(
    source.files.get("theme/theme.json")!.toString(),
  ) as ShowThemeDefinition
  const definition = showThemeDefinitionSchema.parse({
    ...raw,
    assets: raw.assets.map((asset: { url: string }) => ({
      ...asset,
      url: `/media/${asset.url.slice(asset.url.lastIndexOf("/") + 1)}`,
    })),
    ...(kind === "theme"
      ? {
          runtime: {
            packageId: source.manifest.id,
            version: "1.0.0",
            sourceDigest: "a".repeat(64),
            buildDigest: "b".repeat(64),
          },
        }
      : {}),
  })
  const authoring = withThemeDefinitions(
    { allowedPublicAssetUrls: new Set(), semantic: {} },
    [definition],
  )
  const data: Record<string, unknown> = {
    format: "tada-show",
    version: 1,
    title: "Private show",
    settings: [],
    defaults: {
      showTheme: {
        id: definition.id,
        version: definition.version,
        overrides: { answerEntrance: "cascade-drop" },
      },
    },
    cards: [
      {
        key: "private-q1",
        kind: "quiz",
        question: "Current question",
        note: "AFTER_CORRECTNESS_ONLY",
        answers: [
          {
            text: "A",
            display: "image",
            imageUrl: "/media/backdrop.png",
            alt: "Current image",
            imageTreatment: "silhouette",
          },
          { text: "B" },
        ],
        correctAnswers: [1],
        timeSeconds: 20,
      },
      {
        key: "private-numeric",
        kind: "quiz",
        questionType: "estimation",
        question: "Estimate",
        answers: [],
        correctAnswers: [42],
        options: { min: 0, max: 100, step: 1, margin: 1, inputMode: "input" },
        timeSeconds: 20,
      },
      {
        key: "private-future",
        kind: "quiz",
        question: "FUTURE_QUESTION_SECRET",
        note: "FUTURE_NOTE_SECRET",
        answers: [{ text: "FUTURE_CHOICE" }, { text: "Hidden" }],
        correctAnswers: [2],
        timeSeconds: 20,
      },
      { key: "private-closing", kind: "closing", title: "Finished" },
    ],
  }
  transform?.(data)
  let record: DraftRecord = {
    ...normalizeStoredDraft(JSON.stringify(data), authoring),
    draftId: randomUUID(),
    revision: 1,
  }
  const drafts: DraftRepository = {
    get: async (p, id) => {
      if (p !== principal || p.accountId !== owner || id !== record.draftId) {
        throw new Error("foreign draft authority")
      }

      return structuredClone(record)
    },
    create: async () => {
      throw new Error("readonly")
    },
    replace: async () => {
      throw new Error("readonly")
    },
  }
  const requested: string[][] = []
  let mutateOnDeliver = false
  const deliver = async (
    _p: VerifiedPrincipal,
    actual: ShowThemeDefinition,
    urls: readonly string[],
  ) => {
    expect(actual).toEqual(definition)
    requested.push([...urls])

    if (mutateOnDeliver) {
      record = { ...record, revision: record.revision + 1 }
    }

    return {
      ...(kind === "theme"
        ? {
            runtimeUrl: `https://runtime.example/render?ticket=synthetic.signed&theme=${
              definition.id
            }`,
          }
        : {}),
      urls: Object.fromEntries(
        urls.map((url) => [
          url,
          `https://tadazz.example/scoped/${encodeURIComponent(
            url.split("/").at(-1)!,
          )}`,
        ]),
      ),
    }
  }
  const dependencies = { authoring, drafts }
  const port = createFullShowPreviewPortV3(dependencies, {
    rendererBuildId: "c".repeat(64),
    assertAssets: async () => {},
    deliver,
  })
  const selection = createFullShowSelectionPortV3(dependencies)
  const request = {
    selectionVersion: 3,
    draftId: record.draftId,
    expectedRevision: 1,
    context,
  }

  return {
    port,
    selection,
    request,
    definition,
    requested,
    invalidate: () => {
      mutateOnDeliver = true
    },
  }
}
async function chapter(
  f: ReturnType<typeof fixture>,
  ordinal: number,
  phase: string,
) {
  const prepared = await f.selection.prepare(principal, f.request)
  const selected = prepared.inventory.chapters.find(
    (item) => item.cardOrdinal === ordinal && item.kind === phase,
  )
  expect(selected).toBeDefined()

  return f.port.render(principal, { ...f.request, chapterId: selected!.id })
}
describe("external current-frame MCP projection", () => {
  it("preserves one question identity and embargoes choices, results and notes at native milestones", async () => {
    const f = fixture()
    const first = await chapter(f, 1, "question")
    expect(first.content.kind).toBe("runtime")

    if (first.content.kind !== "runtime") {
      throw new Error("runtime")
    }

    expect(first.content.snapshot.answers).toEqual([])
    expect(first.content.snapshot.questionNote).toBeUndefined()
    expect(JSON.stringify(first)).not.toMatch(
      /FUTURE_QUESTION_SECRET|FUTURE_NOTE_SECRET|FUTURE_CHOICE|authoredShowJson|correctAnswers|AFTER_CORRECTNESS_ONLY/u,
    )
    const answers = await chapter(f, 1, "answerCards")
    const locked = await chapter(f, 1, "voteLocked")
    const results = await chapter(f, 1, "results")
    for (const frame of [answers, locked, results]) {
      if (frame.content.kind !== "runtime") {
        throw new Error("runtime")
      }

      expect(frame.content.snapshot.questionId).toBe(
        first.content.snapshot.questionId,
      )
      expect(frame.content.snapshot.canAnswer).toBe(false)
      expect(frame.content.snapshot.canResolveStoryTie).toBe(false)
      expect(frame.content.snapshot).not.toHaveProperty("joinUrl")
    }

    if (
      answers.content.kind !== "runtime" ||
      locked.content.kind !== "runtime" ||
      results.content.kind !== "runtime"
    ) {
      throw new Error("runtime")
    }

    expect(answers.content.snapshot.answers[0]).toMatchObject({
      display: "image",
      imageTreatment: "silhouette",
      alt: "Current image",
    })
    expect(answers.content.snapshot.answers[0].correct).toBeUndefined()
    expect(locked.content.snapshot.phase).toBe("voteLocked")
    expect(results.content.snapshot.answers[0].correct).toBe(true)
    expect(results.content.snapshot.questionNote).toBe("AFTER_CORRECTNESS_ONLY")
    expect(results.content.snapshot.presentation?.answerEntrance).toBe(
      "cascade-drop",
    )
  })
  it("keeps numeric targets out of voting and exposes them only in the selected results frame", async () => {
    const f = fixture()
    const voting = await chapter(f, 2, "voting"),
      results = await chapter(f, 2, "results")

    if (
      voting.content.kind !== "runtime" ||
      results.content.kind !== "runtime"
    ) {
      throw new Error("runtime")
    }

    expect(voting.content.snapshot.questionType).toBe("estimation")
    expect(voting.content.snapshot.estimation).toEqual({
      min: 0,
      max: 100,
      step: 1,
      inputMode: "input",
    })
    expect(voting.content.snapshot.estimationResult).toBeUndefined()
    expect(results.content.snapshot.estimationResult?.target).toBe(42)
    expect(results.content.snapshot.canAnswer).toBe(false)
  })
  it("hydrates only admitted bitmap leaves and rejects authority or theme association changes", async () => {
    const f = fixture(),
      frame = await chapter(f, 1, "answerCards")

    if (frame.content.kind !== "runtime") {
      throw new Error("runtime")
    }

    const values = Object.fromEntries(
      frame.content.images.map((image) => [
        image.url,
        "data:image/png;base64,AAAA",
      ]),
    )
    const { snapshot } = frame.content
    const hydrated = applyFullShowRuntimeImages(
      snapshot,
      frame.content.images,
      values,
    )
    expect(hydrated.answers[0].image).toBe("data:image/png;base64,AAAA")
    expect(() =>
      applyFullShowRuntimeImages(
        snapshot,
        [
          {
            path: ["__proto__", "polluted"],
            url: "https://tadazz.example/p.png",
          },
        ],
        values,
      ),
    ).toThrow()
    expect(
      isFullShowRuntimeImagePath(["presentation", "tokens", "accent"]),
    ).toBe(false)
    expect(
      fullShowFrameV3Schema.safeParse({
        ...frame,
        theme: { ...frame.theme, definitionSha256: "d".repeat(64) },
      }).success,
    ).toBe(false)
    expect(
      fullShowFrameV3Schema.safeParse({
        ...frame,
        content: {
          ...frame.content,
          snapshot: { ...frame.content.snapshot, canAnswer: true },
        },
      }).success,
    ).toBe(false)
    await expect(
      f.port.render({ ...principal, accountId: randomUUID() }, f.request),
    ).rejects.toThrow()
    f.invalidate()
    await expect(chapter(f, 1, "answerCards")).rejects.toThrow(
      /REVISION_CONFLICT/u,
    )
  })
  it("uses the existing native scene sample data and exact installed declarative renderer", async () => {
    const f = fixture()
    const closing = await chapter(f, 4, "closing")

    if (closing.content.kind !== "runtime") {
      throw new Error("runtime")
    }

    expect(closing.content.snapshot.leaders.length).toBeGreaterThan(0)
    expect(closing.content.snapshot.phase).toBe("closing")
    const declarative = await chapter(fixture("declarative"), 1, "answerCards")
    expect(declarative.content.kind).toBe("question")
    expect(declarative.theme.rendererId).toBe("tadazz-classic-stage")
    expect(
      declarative.theme.definition?.assets.every((asset) =>
        asset.url.startsWith("https://tadazz.example/scoped/"),
      ),
    ).toBe(true)
    expect(declarative.presentation.answerVisuals[0]?.url).toMatch(
      /^https:\/\/tadazz.example\/scoped\//u,
    )
  })
  it.each([
    {
      advance: "onMediaEnd",
      endBehavior: "holdFrame",
      authoredLoop: true,
      expected: { endBehavior: "advanceNext", loop: false },
    },
    {
      advance: "manual",
      endBehavior: "advanceNext",
      authoredLoop: false,
      expected: { endBehavior: "holdFrame", loop: true },
    },
  ])(
    "projects effective video behavior for $advance without changing the wire schema",
    async (entry) => {
      const f = fixture("theme", (data) => {
        const cards = data.cards as Array<Record<string, unknown>>
        cards.unshift({
          key: "video-scene",
          kind: "media",
          mediaType: "video",
          mediaUrl: "/media/intro.mp4",
          advance: entry.advance,
          endBehavior: entry.endBehavior,
          loop: entry.authoredLoop,
        })
      })
      const frame = await chapter(f, 1, "media")

      if (frame.content.kind !== "runtime") {
        throw new Error("runtime")
      }

      const video = frame.content.media.find(
        (entry) => entry.kind === "scene",
      )?.scene
      expect(video).toMatchObject(entry.expected)
      expect(fullShowFrameV3Schema.safeParse(frame).success).toBe(true)
    },
  )

  it("delivers typed video, legacy Lottie and authored overlay layers through the same native scene contract", async () => {
    const f = fixture("theme", (data) => {
      const cards = data.cards as Array<Record<string, unknown>>
      cards[0].media = { type: "video", url: "/media/intro.mp4" }
      cards[0].questionDecoration = {
        enabled: true,
        preset: "lottie",
        lottieUrl: "/media/intro.json",
      }
      cards.unshift(
        {
          key: "layered-opening",
          kind: "opening",
          title: "Layered",
          mediaType: "video",
          mediaUrl: "/media/intro.mp4",
          loop: true,
          showControls: true,
          volume: 0.25,
          overlayAnimations: [
            {
              id: "one",
              assetUrl: "/media/intro.json",
              timeBase: "video",
              startMs: 800,
              layer: "behindTitle",
            },
          ],
        },
        {
          key: "legacy-animation",
          kind: "animation",
          preset: "custom",
          lottieUrl: "/media/intro.json",
          lottieLoop: true,
          durationMs: 8000,
        },
      )
    })
    const opening = await chapter(f, 1, "opening"),
      animation = await chapter(f, 2, "animation"),
      question = await chapter(f, 3, "answerCards")

    if (
      opening.content.kind !== "runtime" ||
      animation.content.kind !== "runtime" ||
      question.content.kind !== "runtime"
    ) {
      throw new Error("runtime")
    }

    const layers = opening.content.media.find(
      (entry) => entry.kind === "scene",
    )?.scene
    expect(layers).toMatchObject({
      mediaType: "video",
      loop: false,
      showControls: true,
      volume: 0.25,
    })
    expect(layers?.overlayAnimations?.[0]).toMatchObject({
      assetUrl: "https://tadazz.example/scoped/intro.json",
      startMs: 800,
      layer: "behindTitle",
    })
    const legacy = animation.content.media.find(
      (entry) => entry.kind === "scene",
    )?.scene
    expect(legacy?.lottieUrl).toBe("https://tadazz.example/scoped/intro.json")
    expect(legacy).not.toHaveProperty("overlayAnimations")
    expect(question.content.snapshot.media?.type).toBe("video")
    expect(
      question.content.snapshot.presentation?.questionDecoration?.lottieKey,
    ).toBeTruthy()
    expect(
      question.content.media.some(
        (entry) => entry.kind === "decoration" && entry.type === "lottie",
      ),
    ).toBe(true)
  })
})
