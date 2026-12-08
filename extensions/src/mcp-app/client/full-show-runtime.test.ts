import { describe, expect, it, vi } from "vitest"
import {
  runtimeSnapshotSchema,
  type RuntimeSnapshot,
} from "../../core/packages/protocol.ts"
import type { FullShowFrameV3 } from "../contracts/full-show-frame.ts"
import type { FullShowPlaybackSnapshot } from "./full-show-playback.ts"
import {
  hydrateFullShowRuntimeImages,
  reuseFullShowRuntimeImages,
} from "./full-show-runtime-images.ts"
import { retainFullShowRuntimeMedia } from "./full-show-runtime-media.ts"
import { fullShowRuntimeSnapshot } from "./full-show-runtime-snapshot.ts"

function snapshot(changes: Partial<RuntimeSnapshot> = {}): RuntimeSnapshot {
  return runtimeSnapshotSchema.parse({
    roomId: "preview",
    questionId: "card-one",
    epoch: 1,
    sequence: 1,
    role: "manager",
    phase: "voting",
    locale: "en",
    reducedMotion: false,
    title: "Show",
    question: "Question",
    answers: [{ id: "0", label: "A" }],
    leaders: [],
    personalResult: null,
    serverTime: 1000,
    deadline: 6000,
    remainingMs: 5000,
    paused: false,
    canAnswer: false,
    labels: { submit: "Submit", waiting: "Waiting", results: "Results" },
    ...changes,
  })
}
const frame = { inventory: { draftId: "draft-one" } } as FullShowFrameV3
function playback(
  elapsedMs = 0,
  changes: Partial<FullShowPlaybackSnapshot> = {},
): FullShowPlaybackSnapshot {
  return {
    clock: {
      elapsedMs,
      paused: false,
      epoch: 2,
      sequence: 3,
      deadlineMs: 5000,
    },
    userPaused: false,
    audioEpoch: 0,
    questionPresentation: null,
    ...changes,
  }
}

describe("external full-show preview clock projection", () => {
  it("uses one voting deadline and keeps renderer identity across phase clocks", () => {
    const voting = fullShowRuntimeSnapshot(frame, snapshot(), {
      playback: playback(1250),
      settled: false,
      now: 10000,
    })
    expect(voting).toMatchObject({
      epoch: 2,
      remainingMs: 3750,
      deadline: 13750,
      canAnswer: false,
      canResolveStoryTie: false,
      phaseElapsedMs: 1250,
    })
    const results = fullShowRuntimeSnapshot(
      frame,
      snapshot({ phase: "results" }),
      {
        playback: playback(0, {
          clock: {
            elapsedMs: 0,
            paused: false,
            epoch: 3,
            sequence: 5,
            deadlineMs: null,
          },
        }),
      },
    )
    expect(results.presentation?.answerEntranceKey).toBe(
      voting.presentation?.answerEntranceKey,
    )
    expect(results.deadline).toBeNull()
    expect(
      fullShowRuntimeSnapshot(frame, snapshot(), {
        playback: playback(0, { audioEpoch: 1 }),
      }).presentation?.answerEntranceKey,
    ).not.toBe(voting.presentation?.answerEntranceKey)
  })
  it("keeps readiness holds from freezing the entrance but honors the user's pause", () => {
    const held = playback(0, {
      clock: {
        elapsedMs: 0,
        paused: true,
        epoch: 2,
        sequence: 3,
        deadlineMs: null,
      },
    })
    expect(
      fullShowRuntimeSnapshot(frame, snapshot({ phase: "question" }), {
        playback: held,
      }).paused,
    ).toBe(false)
    expect(
      fullShowRuntimeSnapshot(frame, snapshot({ phase: "question" }), {
        playback: { ...held, userPaused: true },
        settled: true,
      }),
    ).toMatchObject({
      paused: true,
      reducedMotion: true,
      remainingMs: 0,
      deadline: null,
    })
  })
  it("gates result targets through the existing audience and correctness milestones", () => {
    const source = snapshot({
      phase: "results",
      questionNote: "Explanation",
      answers: [{ id: "0", label: "A", votes: 2, percent: 100, correct: true }],
    })
    const before = fullShowRuntimeSnapshot(frame, source, {
      playback: playback(100),
    })
    expect(before.revealStage).toBe("pending")
    expect(before.answers[0]).toEqual({ id: "0", label: "A" })
    expect(before.questionNote).toBeUndefined()
    const audience = fullShowRuntimeSnapshot(frame, source, {
      playback: playback(1500),
    })
    expect(audience.revealStage).toBe("audience")
    expect(audience.answers[0]).toMatchObject({ percent: 88, votes: 2 })
    expect(audience.answers[0].correct).toBeUndefined()
    const revealed = fullShowRuntimeSnapshot(frame, source, {
      playback: playback(3000),
    })
    expect(revealed.revealStage).toBe("correct")
    expect(revealed.answers[0]).toMatchObject({ percent: 100, correct: true })
    expect(revealed.questionNote).toBe("Explanation")
    expect(source.answers[0].percent).toBe(100)
  })
  it("does not reveal correctness early under reduced motion or outside results", () => {
    const source = snapshot({
      reducedMotion: true,
      answers: [{ id: "0", label: "A", correct: true, percent: 100 }],
    })
    expect(
      fullShowRuntimeSnapshot(frame, source, { playback: playback(5000) })
        .answers[0],
    ).toEqual({ id: "0", label: "A" })
    const audience = fullShowRuntimeSnapshot(
      frame,
      { ...source, phase: "results" },
      { playback: playback(250) },
    )
    expect(audience.answers[0].percent).toBe(100)
    expect(audience.answers[0].correct).toBeUndefined()
  })
  it("preserves numeric result timing and removes preview authority", () => {
    const source = snapshot({
      phase: "results",
      questionType: "estimation",
      canAnswer: true,
      canResolveStoryTie: true,
      presentation: { editing: true },
      estimationResult: {
        min: 0,
        max: 100,
        guessesCount: 1,
        target: 42,
        closestGuess: 40,
        median: 40,
        guesses: [40],
      },
    })
    const early = fullShowRuntimeSnapshot(frame, source, {
      playback: playback(100),
    })
    expect(early.estimationResult?.target).toBeUndefined()
    expect(early.estimationResult?.guesses).toBeUndefined()
    expect(early.presentation?.editing).toBe(false)
    expect(early.canAnswer).toBe(false)
    expect(early.canResolveStoryTie).toBe(false)
    expect(
      fullShowRuntimeSnapshot(frame, source, { playback: playback(3000) })
        .estimationResult,
    ).toMatchObject({ target: 42, closestGuess: 40, guesses: [40] })
  })
})

describe("external full-show image hydration", () => {
  const url = "https://tadazz.example/api/preview-media/capability/image"
  const signal = () => new AbortController().signal
  const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])
  it("fetches a capability once and hydrates only its admitted snapshot paths", async () => {
    const fetchImage = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(bytes, { headers: { "content-type": "image/png" } }),
      ),
    )
    const source = snapshot()
    const result = await hydrateFullShowRuntimeImages(
      source,
      [
        { path: ["questionImage"], url },
        { path: ["answers", 0, "image"], url },
      ],
      { signal: signal(), fetchImage },
    )
    expect(fetchImage).toHaveBeenCalledTimes(1)
    expect(fetchImage.mock.calls[0][1]).toMatchObject({
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    })
    expect(result.questionImage).toMatch(/^data:image\/png;base64,/)
    expect(result.answers[0].image).toBe(result.questionImage)
    expect(source.questionImage).toBeUndefined()
  })
  it("rejects HTML and declared oversized media", async () => {
    for (const headers of [
      new Headers({ "content-type": "text/html" }),
      new Headers({ "content-type": "image/png", "content-length": "5000001" }),
    ]) {
      await expect(
        hydrateFullShowRuntimeImages(
          snapshot(),
          [{ path: ["questionImage"], url }],
          {
            signal: signal(),
            fetchImage: () => Promise.resolve(new Response(bytes, { headers })),
          },
        ),
      ).rejects.toThrow("runtime-image-unavailable")
    }
  })
  it("bounds streamed media even when no length header is present", async () => {
    await expect(
      hydrateFullShowRuntimeImages(
        snapshot(),
        [{ path: ["questionImage"], url }],
        {
          signal: signal(),
          fetchImage: () =>
            Promise.resolve(
              new Response(new Uint8Array(5_000_001), {
                headers: { "content-type": "image/png" },
              }),
            ),
        },
      ),
    ).rejects.toThrow("runtime-image-budget")
  })
  it("rejects non-image paths before a request and leaves prototypes unchanged", async () => {
    const fetchImage = vi.fn<typeof fetch>()
    await expect(
      hydrateFullShowRuntimeImages(
        snapshot(),
        [{ path: ["__proto__", "polluted"], url }],
        { signal: signal(), fetchImage },
      ),
    ).rejects.toThrow()
    expect(fetchImage).not.toHaveBeenCalled()
    expect(Object.hasOwn(Object.prototype, "polluted")).toBe(false)
  })
  it("cancels stale navigation before requesting another image", async () => {
    const controller = new AbortController()
    controller.abort()
    const fetchImage = vi.fn<typeof fetch>()
    await expect(
      hydrateFullShowRuntimeImages(
        snapshot(),
        [{ path: ["questionImage"], url }],
        { signal: controller.signal, fetchImage },
      ),
    ).rejects.toThrow()
    expect(fetchImage).not.toHaveBeenCalled()
  })
})

describe("immutable inline asset continuity", () => {
  const url = "https://tadazz.example/api/preview-media/first/image"
  const refreshed = "https://tadazz.example/api/preview-media/refreshed/image"
  const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])
  const signal = () => new AbortController().signal
  it("reuses only verified bitmap bytes while public phase data advances immediately", async () => {
    const sha256 = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("")
    const binding = { path: ["questionImage"], url, sha256 }
    const fetchImage = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(bytes, { headers: { "content-type": "image/png" } }),
      ),
    )
    const first = await hydrateFullShowRuntimeImages(
      snapshot({ phase: "question", answers: [] }),
      [binding],
      { signal: signal(), fetchImage },
    )
    const previous = { snapshot: first, bindings: [binding] }
    const nextBindings = [{ ...binding, url: refreshed }]
    const next = snapshot({
      phase: "voting",
      answers: [{ id: "1", label: "New phase" }],
    })
    const immediate = reuseFullShowRuntimeImages(next, nextBindings, previous)
    expect(immediate.missing).toEqual([])
    expect(immediate.snapshot).toMatchObject({
      phase: "voting",
      answers: next.answers,
      questionImage: first.questionImage,
    })
    const hydrated = await hydrateFullShowRuntimeImages(next, nextBindings, {
      signal: signal(),
      fetchImage,
      previous,
    })
    expect(hydrated.questionImage).toBe(first.questionImage)
    expect(fetchImage).toHaveBeenCalledTimes(1)
    expect(first.phase).toBe("question")
    expect(first.answers).toEqual([])
    expect(
      reuseFullShowRuntimeImages(
        next,
        [{ ...binding, sha256: "a".repeat(64), url: refreshed }],
        previous,
      ).missing,
    ).toHaveLength(1)
    expect(
      reuseFullShowRuntimeImages(
        next,
        [{ path: binding.path, url: refreshed }],
        previous,
      ).missing,
    ).toHaveLength(1)
  })
  it("rejects a delivery response whose bytes do not match the admitted digest", async () => {
    await expect(
      hydrateFullShowRuntimeImages(
        snapshot(),
        [
          {
            path: ["questionImage"],
            url,
            sha256: "a".repeat(64),
          },
        ],
        {
          signal: signal(),
          fetchImage: () =>
            Promise.resolve(
              new Response(bytes, { headers: { "content-type": "image/png" } }),
            ),
        },
      ),
    ).rejects.toThrow("runtime-image-integrity")
  })
  it("retains native media source only for the same descriptor and immutable source", () => {
    const original = {
      key: "question-media",
      type: "video" as const,
      kind: "question" as const,
      fit: "cover" as const,
      url: "https://tadazz.example/first/video",
      sha256: "a".repeat(64),
    }
    const next = {
      ...original,
      url: "https://tadazz.example/refreshed/video",
      fit: "contain" as const,
    }
    expect(retainFullShowRuntimeMedia([original], [next])[0]).toEqual({
      ...next,
      url: original.url,
    })
    for (const changed of [
      { ...next, sha256: undefined },
      { ...next, sha256: "b".repeat(64) },
      { ...next, key: "other-media" },
      { ...next, type: "audio" as const },
    ]) {
      expect(retainFullShowRuntimeMedia([original], [changed])[0]).toBe(changed)
    }
    const scene = {
      ...original,
      kind: "scene" as const,
      scene: { mediaUrl: original.url, volume: 0.2 },
    }
    const changedScene = {
      ...scene,
      url: next.url,
      scene: { mediaUrl: next.url, volume: 0.7 },
    }
    expect(
      retainFullShowRuntimeMedia([scene], [changedScene])[0].scene,
    ).toMatchObject({ mediaUrl: original.url, volume: 0.7 })
  })
})
