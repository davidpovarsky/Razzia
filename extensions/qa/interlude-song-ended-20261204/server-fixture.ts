import { createDefaultQuizExtrasV2 } from "../../src/core/studio-timeline-schema"
import { ExtensionGameSession } from "../../src/server/game/session"
import { StudioShowCoordinator } from "../../src/server/game/studio-show-coordinator"

let session: ExtensionGameSession | undefined = undefined
let coordinator: StudioShowCoordinator | undefined = undefined
let serial = 0
let role = "manager"

export function reset(
  input: {
    mode?: "auto" | "manual" | "onMediaEnd"
    role?: string
    loop?: boolean
    missing?: boolean
    delayed?: boolean
    repeat?: boolean
    fallback?: number
  } = {},
) {
  coordinator?.dispose()
  role = input.role ?? "manager"
  const first = crypto.randomUUID(),
    second = crypto.randomUUID(),
    question = crypto.randomUUID()
  const extras = createDefaultQuizExtrasV2(
    "audio-browser-fixture",
    [question],
    "0".repeat(64),
  )
  let songUrl = "/media/song.wav"

  if (input.missing) {
    songUrl = "/media/missing.wav"
  } else if (input.delayed) {
    songUrl = "/media/delayed.wav"
  }

  const song = {
    mode: "custom" as const,
    url: songUrl,
    volume: 0.5,
    loop: input.loop ?? false,
    fadeMs: 120,
    startOffsetSeconds: 0,
  }
  extras.scenes = {
    [first]: {
      id: first,
      kind: "transition",
      title: "Uploaded song",
      advance: input.mode ?? "onMediaEnd",
      durationMs: 1000,
      mediaEndFallbackMs: input.fallback ?? 7000,
      audio: song,
    },
    [second]: {
      id: second,
      kind: "transition",
      title: "Next scene",
      advance: input.repeat ? "onMediaEnd" : "manual",
      durationMs: 1000,
      mediaEndFallbackMs: 7000,
      audio: input.repeat ? song : { mode: "mute", volume: 0, loop: false },
    },
  }
  extras.timeline = [
    { id: crypto.randomUUID(), kind: "transition", sceneId: first },
    { id: crypto.randomUUID(), kind: "transition", sceneId: second },
    { id: crypto.randomUUID(), kind: "question", questionId: question },
  ]
  extras.mediaCatalog = [
    { name: "override.wav", type: "audio", url: "/media/override.wav" },
  ]
  session = new ExtensionGameSession(`audio-browser-${(serial += 1)}`, extras)
  coordinator = new StudioShowCoordinator({
    timeline: extras.timeline,
    scenes: extras.scenes,
    questionIds: [question],
    defaults: extras.defaults,
    callbacks: {
      onStartQuestion: () => undefined,
      onFinish: () => undefined,
      onBroadcastState: () => undefined,
    },
  })
  session.setShowCoordinator(coordinator)
  const current = coordinator
  session.setDelegate({
    advanceTimelineScene: (...args) => current.advanceScene(...args),
    pauseGame: () => current.pauseGame(),
    resumeGame: () => current.resumeGame(),
  })
  coordinator.start()

  return snapshot()
}

function requireSession(): ExtensionGameSession {
  if (!session) {
    throw new Error("Interlude fixture has not been reset")
  }

  return session
}

export function snapshot() {
  return requireSession().getStateSnapshot(
    role === "manager" ? "manager" : "player",
    [],
  )
}

export function command(value: unknown) {
  try {
    return {
      result: requireSession().handleCommand(value, role === "manager"),
      state: snapshot(),
    }
  } catch (error) {
    return { error: String(error), state: snapshot() }
  }
}
