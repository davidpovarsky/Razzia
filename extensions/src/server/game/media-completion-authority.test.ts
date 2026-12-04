import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createDefaultQuizExtras, type Interlude } from "../../core/index"
import {
  createDefaultQuizExtrasV2,
  type SceneConfig,
} from "../../core/studio-timeline-schema"
import {
  sceneMediaCompletionSource,
  interludeMediaCompletionSource,
} from "../../core/media-completion"
import {
  createMediaCompletionCommand,
  authoredScenePlayback,
  mediaCompletionScope,
} from "../../presentation/media-completion-command"
import { StudioShowCoordinator } from "./studio-show-coordinator"
import { ExtensionGameSession } from "./session"

describe("authoritative media completion through the existing session/coordinator", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  function setup(
    advance: "manual" | "auto" | "onMediaEnd" = "onMediaEnd",
    loop = false,
  ) {
    const qid = crypto.randomUUID(),
      first = crypto.randomUUID(),
      second = crypto.randomUUID()
    const extras = createDefaultQuizExtrasV2("song-show", [qid], "0".repeat(64))
    const scene: SceneConfig = {
      id: first,
      kind: "transition",
      durationMs: 1000,
      advance,
      mediaEndFallbackMs: 6000,
      audio: { mode: "custom", url: "/media/song.wav", loop, volume: 0.5 },
    }
    extras.scenes = { [first]: scene, [second]: { ...scene, id: second } }
    extras.timeline = [
      { id: crypto.randomUUID(), kind: "transition", sceneId: first },
      { id: crypto.randomUUID(), kind: "transition", sceneId: second },
      { id: crypto.randomUUID(), kind: "question", questionId: qid },
    ]
    const session = new ExtensionGameSession("room-song", extras)
    const starts = vi.fn()
    const coordinator = new StudioShowCoordinator({
      timeline: extras.timeline,
      scenes: extras.scenes,
      questionIds: [qid],
      defaults: extras.defaults,
      callbacks: {
        onStartQuestion: starts,
        onFinish: vi.fn(),
        onBroadcastState: vi.fn(),
      },
    })
    session.setShowCoordinator(coordinator)
    session.setDelegate({
      advanceTimelineScene: (...args) => coordinator.advanceScene(...args),
    })
    coordinator.start()
    const command = () => ({
      v: 1,
      gameId: "room-song",
      action: "ADVANCE_TIMELINE_SCENE",
      requestId: crypto.randomUUID(),
      payload: {
        reason: "mediaEnded",
        sceneId: coordinator.currentScene?.id,
        epoch: coordinator.currentEpoch,
        timelineStepIndex: coordinator.currentStep?.index,
        mediaId: sceneMediaCompletionSource(coordinator.currentScene)?.mediaId,
      },
    })

    return { session, coordinator, starts, command, first, second }
  }

  it("advances exactly one scene from the authorized matching song, including repeated recordings", () => {
    const { session, coordinator, command, second } = setup()
    const firstEnd = command()
    session.handleCommand(firstEnd, true)
    expect(coordinator.currentScene?.id).toBe(second)
    expect(() =>
      session.handleCommand({ ...firstEnd, requestId: "late-first" }, true),
    ).toThrow("staleEpoch")
    expect(coordinator.currentScene?.id).toBe(second)
    session.handleCommand(command(), true)
    expect(coordinator.currentPhase).toBe("question")
    vi.advanceTimersByTime(20000)
    expect(coordinator.currentPhase).toBe("question")
  })

  it("rejects player/display senders and incomplete, wrong-source, or wrong-step completion", () => {
    const { session, coordinator, command, first } = setup()
    expect(() => session.handleCommand(command(), false)).toThrow(
      "unauthorized",
    )
    for (const patch of [
      { epoch: undefined },
      { mediaId: undefined },
      { sceneId: undefined },
      { timelineStepIndex: undefined },
      { mediaId: "old-song" },
      { sceneId: "wrong-scene" },
      { timelineStepIndex: 1 },
    ]) {
      const candidate = command()
      session.handleCommand(
        { ...candidate, payload: { ...candidate.payload, ...patch } },
        true,
      )
      expect(coordinator.currentScene?.id).toBe(first)
    }
  })

  it.each(["manual", "auto"] as const)(
    "a media event cannot override %s advance semantics",
    (advance) => {
      const { session, coordinator, command, first } = setup(advance)
      session.handleCommand(command(), true)
      expect(coordinator.currentScene?.id).toBe(first)
      vi.advanceTimersByTime(1000)
      expect(coordinator.currentScene?.id === first).toBe(advance === "manual")
    },
  )

  it("keeps pause authoritative and bounds autoplay/missing-media failure without a browser signal", () => {
    const { session, coordinator, command, first, second } = setup()
    vi.advanceTimersByTime(2000)
    expect(coordinator.pauseGame()).toBe(true)
    expect(() => session.handleCommand(command(), true)).toThrow("gamePaused")
    vi.advanceTimersByTime(30000)
    expect(coordinator.currentScene?.id).toBe(first)
    coordinator.resumeGame()
    vi.advanceTimersByTime(3999)
    expect(coordinator.currentScene?.id).toBe(first)
    vi.advanceTimersByTime(1)
    expect(coordinator.currentScene?.id).toBe(second)
  })

  it.each(["manual", "onMediaEnd"] as const)(
    "reconnecting to a paused %s song uses frozen authoritative elapsed time",
    (advance) => {
      const { session, coordinator } = setup(advance)
      vi.advanceTimersByTime(700)
      coordinator.pauseGame()
      vi.advanceTimersByTime(20000)
      const paused = session.getStateSnapshot("manager", [])
      expect(authoredScenePlayback(paused)?.elapsedMs).toBe(700)
      vi.advanceTimersByTime(5000)
      expect(authoredScenePlayback(paused)?.elapsedMs).toBe(700)
      coordinator.resumeGame()
      vi.advanceTimersByTime(300)
      expect(
        authoredScenePlayback(session.getStateSnapshot("manager", []))
          ?.elapsedMs,
      ).toBe(1000)
    },
  )

  it("ignores loop completion and cancels the old fallback after manual Next", () => {
    const { session, coordinator, command, first, second } = setup(
      "onMediaEnd",
      true,
    )
    session.handleCommand(command(), true)
    expect(coordinator.currentScene?.id).toBe(first)
    vi.advanceTimersByTime(500)
    session.handleCommand(
      {
        v: 1,
        gameId: "room-song",
        action: "NEXT_SCREEN",
        payload: { epoch: coordinator.currentEpoch },
        requestId: "next",
      },
      true,
    )
    expect(coordinator.currentScene?.id).toBe(second)
    vi.advanceTimersByTime(500)
    expect(coordinator.currentScene?.id).toBe(second)
  })

  it("retains read-only snapshots and rejects stale callbacks even when a new scene uses the same URL", () => {
    const { session, coordinator, command } = setup()
    const snapshot = session.getStateSnapshot("manager", [])
    const completion = {
      source: "soundtrack" as const,
      url: "/media/song.wav",
      completionScope: mediaCompletionScope(snapshot),
      reason: "ended" as const,
    }
    const clientCommand = createMediaCompletionCommand(
      snapshot,
      true,
      completion,
    )
    expect(clientCommand).not.toBeNull()
    expect(createMediaCompletionCommand(snapshot, false, completion)).toBeNull()
    expect(
      createMediaCompletionCommand(snapshot, true, {
        ...completion,
        reason: "duration",
      }),
    ).toBeNull()
    expect(
      createMediaCompletionCommand(snapshot, true, {
        ...completion,
        completionScope: undefined,
      }),
    ).toBeNull()
    session.handleCommand(command(), true)
    const fresh = session.getStateSnapshot("manager", [])
    expect(createMediaCompletionCommand(fresh, true, completion)).toBeNull()
    expect(coordinator.currentStep?.index).toBe(1)
  })

  it("legacy interlude attempts are idempotent and host-only library references stay off player snapshots", () => {
    const id = crypto.randomUUID()
    const extras = createDefaultQuizExtras("song-quiz", [id], "0".repeat(64))
    const interlude: Interlude = {
      kind: "title",
      durationMs: 1000,
      advance: "onMediaEnd",
      song: { url: "/media/song.wav", loop: false },
    }
    extras.perQuestion[id] = { interlude }
    extras.mediaCatalog = [
      { name: "song.wav", url: "/media/song.wav", type: "audio" },
    ]
    const session = new ExtensionGameSession("legacy-song", extras)
    const advance = vi.fn(() => true)
    session.setDelegate({ endOrSkipInterlude: advance })
    session.onQuestionStart(0)
    session.onInterludeStart(0)
    const first = session.getStateSnapshot("manager", [])
    expect(first.extras.hostAudioLibrary).toHaveLength(1)
    expect(
      session.getStateSnapshot("player", []).extras.hostAudioLibrary,
    ).toBeUndefined()
    const end = {
      v: 1,
      gameId: "legacy-song",
      action: "END_OR_SKIP_INTERLUDE",
      requestId: "ended-1",
      payload: {
        reason: "ended",
        epoch: first.epoch,
        interludeId: first.extras.interludeId,
        mediaId: interludeMediaCompletionSource(interlude)?.mediaId,
      },
    }
    session.handleCommand(end, true)
    session.handleCommand({ ...end, requestId: "ended-2" }, true)
    expect(advance).toHaveBeenCalledTimes(1)
    session.onInterludeStart(0)
    session.handleCommand({ ...end, requestId: "old-attempt" }, true)
    expect(advance).toHaveBeenCalledTimes(1)
  })
})
