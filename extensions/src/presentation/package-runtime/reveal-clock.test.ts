import { describe, expect, it } from "vitest"
import {
  advancePackageRevealClock,
  packageRevealAudioTransition,
  packageRevealStage,
  packageTimerAudioTransition,
} from "./reveal-clock"

describe("host-owned package result milestones", () => {
  it("reveals audience first and correctness later, with no invented survey solution", () => {
    const stage = (elapsedMs: number, hasCorrectAnswer = true) =>
      packageRevealStage({ elapsedMs, hasCorrectAnswer })
    expect(stage(0)).toBe("pending")
    expect(stage(199)).toBe("pending")
    expect(stage(200)).toBe("audience")
    expect(stage(2999)).toBe("audience")
    expect(stage(3000)).toBe("correct")
    expect(stage(9000, false)).toBe("audience")
    expect(
      packageRevealStage({
        elapsedMs: 0,
        hasCorrectAnswer: true,
        reducedMotion: true,
      }),
    ).toBe("pending")
    expect(
      packageRevealStage({
        elapsedMs: 2999,
        hasCorrectAnswer: true,
        reducedMotion: true,
      }),
    ).toBe("audience")
    expect(
      packageRevealStage({
        elapsedMs: 3000,
        hasCorrectAnswer: true,
        reducedMotion: true,
      }),
    ).toBe("correct")
    expect(
      packageRevealStage({
        elapsedMs: 5000,
        hasCorrectAnswer: false,
        reducedMotion: true,
      }),
    ).toBe("audience")
  })

  it("anchors a new result to server time and ignores later snapshot timestamps", () => {
    const initial = advancePackageRevealClock(null, {
      identity: "game:q:7",
      startedAt: 1000,
      now: 1100,
      paused: false,
    })
    expect(initial.elapsedMs).toBe(100)
    const presenceUpdate = advancePackageRevealClock(initial, {
      identity: "game:q:7",
      startedAt: 1200,
      now: 1300,
      paused: false,
    })
    expect(presenceUpdate.elapsedMs).toBe(300)
    const replay = advancePackageRevealClock(presenceUpdate, {
      identity: "game:q:8",
      startedAt: 1500,
      now: 1500,
      paused: false,
    })
    expect(replay.elapsedMs).toBe(0)
  })

  it("freezes on pause, resumes from the same milestone and tolerates clock correction", () => {
    let clock = advancePackageRevealClock(null, {
      identity: "q:1",
      startedAt: 1000,
      now: 1200,
      paused: false,
    })
    clock = advancePackageRevealClock(clock, {
      identity: "q:1",
      now: 1300,
      paused: true,
    })
    expect(clock.elapsedMs).toBe(300)
    clock = advancePackageRevealClock(clock, {
      identity: "q:1",
      now: 5000,
      paused: true,
    })
    expect(clock.elapsedMs).toBe(300)
    clock = advancePackageRevealClock(clock, {
      identity: "q:1",
      now: 6000,
      paused: false,
    })
    expect(clock.elapsedMs).toBe(300)
    clock = advancePackageRevealClock(clock, {
      identity: "q:1",
      now: 6100,
      paused: false,
    })
    expect(clock.elapsedMs).toBe(400)
    expect(
      advancePackageRevealClock(clock, {
        identity: "q:1",
        now: 6090,
        paused: false,
      }).elapsedMs,
    ).toBe(400)
  })

  it("reconstructs frozen server elapsed time without counting the disconnected pause", () => {
    const initial = advancePackageRevealClock(null, {
      identity: "q:paused-reconnect",
      startedAt: 1000,
      elapsedMs: 1500,
      now: 15000,
      paused: true,
    })
    expect(initial.elapsedMs).toBe(1500)
    const resume = advancePackageRevealClock(initial, {
      identity: initial.identity,
      elapsedMs: 2999,
      now: 20000,
      paused: false,
    })
    expect(resume.elapsedMs).toBe(2999)
    const progress = advancePackageRevealClock(resume, {
      identity: initial.identity,
      now: 20001,
      paused: false,
    })
    expect(progress.elapsedMs).toBe(3000)
    expect(
      packageRevealStage({
        elapsedMs: progress.elapsedMs,
        hasCorrectAnswer: true,
      }),
    ).toBe("correct")
    expect(
      advancePackageRevealClock(null, {
        identity: "q:new",
        now: 2000,
        startedAt: 1000,
        elapsedMs: Number.NaN,
        paused: false,
      }).elapsedMs,
    ).toBe(1000)
  })

  it("emits each reveal once and never replays old cues on reconnect or background catch-up", () => {
    const input = {
      identity: "q:1",
      enabled: true,
      paused: false,
    }
    const initial = packageRevealAudioTransition(null, {
      ...input,
      stage: "pending",
      elapsedMs: 0,
    })
    expect(initial.cue).toBeUndefined()
    const audience = packageRevealAudioTransition(initial.state, {
      ...input,
      stage: "audience",
      elapsedMs: 201,
    })
    expect(audience.cue).toBe("survey-reveal")
    expect(
      packageRevealAudioTransition(audience.state, {
        ...input,
        stage: "audience",
        elapsedMs: 999,
      }).cue,
    ).toBeUndefined()
    const correct = packageRevealAudioTransition(audience.state, {
      ...input,
      stage: "correct",
      elapsedMs: 3001,
    })
    expect(correct.cue).toBe("top-pick-reveal")
    expect(
      packageRevealAudioTransition(null, {
        ...input,
        stage: "correct",
        elapsedMs: 9000,
      }).cue,
    ).toBeUndefined()
    expect(
      packageRevealAudioTransition(initial.state, {
        ...input,
        stage: "correct",
        elapsedMs: 9000,
      }).cue,
    ).toBeUndefined()
  })

  it("does not queue paused, muted or reduced-motion milestones for later playback", () => {
    for (const control of [
      { enabled: false, paused: false },
      { enabled: true, paused: true },
      { enabled: true, paused: false, reducedMotion: true },
    ]) {
      const skipped = packageRevealAudioTransition(
        { identity: "q:1", stage: "pending" },
        {
          identity: "q:1",
          stage: "audience",
          elapsedMs: 201,
          ...control,
        },
      )
      expect(skipped.cue).toBeUndefined()
      expect(
        packageRevealAudioTransition(skipped.state, {
          identity: "q:1",
          stage: "audience",
          elapsedMs: 250,
          enabled: true,
          paused: false,
        }).cue,
      ).toBeUndefined()
    }
  })
})

describe("package preview native audio clock", () => {
  const input = {
    cardKey: "q",
    epoch: 3,
    phase: "voting",
    enabled: true,
    paused: false,
  }

  it("uses the native remaining seconds once and skips missed ticks", () => {
    const first = packageTimerAudioTransition(null, {
      ...input,
      remainingMs: 9000,
    })
    expect(first.cue).toBe("timer-tick")
    expect(
      packageTimerAudioTransition(first.state, {
        ...input,
        remainingMs: 8999,
      }).cue,
    ).toBeUndefined()
    const urgent = packageTimerAudioTransition(first.state, {
      ...input,
      remainingMs: 5000,
    })
    expect(urgent.cue).toBe("timer-urgent")
    const final = packageTimerAudioTransition(urgent.state, {
      ...input,
      remainingMs: 2000,
    })
    expect(final.cue).toBe("timer-final")
    expect(final.volume).toBe(0.42)
  })

  it("plays timer end once after expiry or a host early finish", () => {
    const voting = packageTimerAudioTransition(null, {
      ...input,
      remainingMs: 500,
    }).state
    const end = packageTimerAudioTransition(voting, {
      ...input,
      epoch: 4,
      phase: "results",
      remainingMs: 0,
    })
    expect(end.cue).toBe("timer-ended")
    expect(
      packageTimerAudioTransition(end.state, {
        ...input,
        epoch: 4,
        phase: "results",
        remainingMs: 0,
      }).cue,
    ).toBeUndefined()
    expect(
      packageTimerAudioTransition(
        { ...voting, seconds: 15 },
        {
          ...input,
          phase: "voteLocked",
          remainingMs: 0,
        },
      ).cue,
    ).toBe("timer-ended")
    expect(
      packageTimerAudioTransition(null, {
        ...input,
        phase: "results",
        remainingMs: 0,
      }).cue,
    ).toBeUndefined()
  })

  it("does not replay a manual finish at the later result or after a paused completion", () => {
    const voting = packageTimerAudioTransition(null, {
      ...input,
      remainingMs: 15_000,
    }).state
    const finish = {
      ...input,
      phase: "voteLocked",
      remainingMs: 0,
    }
    const locked = packageTimerAudioTransition(voting, finish)
    expect(locked.cue).toBe("timer-ended")
    expect(
      packageTimerAudioTransition(locked.state, {
        ...finish,
        phase: "results",
        epoch: 4,
      }).cue,
    ).toBeUndefined()
    const paused = packageTimerAudioTransition(voting, {
      ...finish,
      paused: true,
    })
    expect(paused.cue).toBeUndefined()
    expect(
      packageTimerAudioTransition(paused.state, finish).cue,
    ).toBeUndefined()
    expect(packageTimerAudioTransition(null, finish).cue).toBeUndefined()
  })
  it("keeps silent, paused and player previews silent", () => {
    for (const control of [
      { enabled: false, paused: false },
      { enabled: true, paused: true },
    ]) {
      expect(
        packageTimerAudioTransition(null, {
          ...input,
          ...control,
          remainingMs: 2000,
        }).cue,
      ).toBeUndefined()
    }
  })
})

describe("authoritative package clock reconciliation", () => {
  it("restores the server embargo on a delayed pause and resumes from its sample", () => {
    const local = advancePackageRevealClock(null, {
      identity: "q",
      now: 4000,
      elapsedMs: 3200,
      paused: false,
    })
    const held = advancePackageRevealClock(local, {
      identity: "q",
      now: 4100,
      elapsedMs: 1135,
      paused: true,
    })
    expect(held.elapsedMs).toBe(1135)
    expect(
      packageRevealStage({ elapsedMs: held.elapsedMs, hasCorrectAnswer: true }),
    ).toBe("audience")
    const stillHeld = advancePackageRevealClock(held, {
      identity: "q",
      now: 9000,
      elapsedMs: 1135,
      paused: true,
    })
    expect(stillHeld.elapsedMs).toBe(1135)
    const resumed = advancePackageRevealClock(stillHeld, {
      identity: "q",
      now: 10000,
      elapsedMs: 1150,
      paused: false,
    })
    expect(resumed.elapsedMs).toBe(1150)
    const presence = advancePackageRevealClock(resumed, {
      identity: "q",
      now: 10100,
      elapsedMs: 0,
      paused: false,
    })
    expect(presence.elapsedMs).toBe(1250)
  })
  it("seeks the same result only when the transport connection changes", () => {
    const local = advancePackageRevealClock(null, {
      identity: "q",
      transportKey: "first",
      now: 4000,
      elapsedMs: 3200,
      paused: false,
    })
    const sameConnection = advancePackageRevealClock(local, {
      identity: "q",
      transportKey: "first",
      now: 4100,
      elapsedMs: 600,
      paused: false,
    })
    expect(sameConnection.elapsedMs).toBe(3300)
    const reconnected = advancePackageRevealClock(sameConnection, {
      identity: "q",
      transportKey: "second",
      now: 4200,
      elapsedMs: 600,
      paused: false,
    })
    expect(reconnected.identity).toBe("q")
    expect(reconnected.elapsedMs).toBe(600)
    expect(
      advancePackageRevealClock(reconnected, {
        identity: "q",
        transportKey: "second",
        now: 4300,
        elapsedMs: 20,
        paused: false,
      }).elapsedMs,
    ).toBe(700)
  })
  it("keeps invalid authoritative samples out of an existing clock", () => {
    const initial = advancePackageRevealClock(null, {
      identity: "q",
      now: 1000,
      elapsedMs: 500,
      paused: false,
    })
    expect(
      advancePackageRevealClock(initial, {
        identity: "q",
        now: 1100,
        elapsedMs: Number.NaN,
        paused: true,
      }).elapsedMs,
    ).toBe(600)
    expect(
      advancePackageRevealClock(initial, {
        identity: "q",
        now: 1100,
        elapsedMs: -10,
        paused: true,
      }).elapsedMs,
    ).toBe(0)
  })
  it("does not replay result audio when a reconciled clock moves backwards", () => {
    const input = {
      identity: "q",
      transportKey: "first",
      enabled: true,
      paused: false,
    }
    const audience = packageRevealAudioTransition(
      { identity: "q", stage: "pending" },
      { ...input, stage: "audience", elapsedMs: 201 },
    )
    expect(audience.cue).toBeUndefined()
    const correct = packageRevealAudioTransition(audience.state, {
      ...input,
      stage: "correct",
      elapsedMs: 3000,
    })
    expect(correct.cue).toBe("top-pick-reveal")
    const rewind = packageRevealAudioTransition(correct.state, {
      ...input,
      paused: true,
      stage: "audience",
      elapsedMs: 1135,
    })
    expect(rewind.cue).toBeUndefined()
    expect(
      packageRevealAudioTransition(rewind.state, {
        ...input,
        stage: "correct",
        elapsedMs: 3000,
      }).cue,
    ).toBeUndefined()
  })
  it("silently observes a new connection without changing semantic audio identity", () => {
    const previous = {
      identity: "q",
      transportKey: "old",
      stage: "audience" as const,
    }
    const reconnect = packageRevealAudioTransition(previous, {
      identity: "q",
      transportKey: "new",
      stage: "correct",
      elapsedMs: 3001,
      enabled: true,
      paused: false,
    })
    expect(reconnect.state.identity).toBe("q")
    expect(reconnect.cue).toBeUndefined()
  })
})

it("plays only the five question warning cues before the Atelier book closes", () => {
  let previous: ReturnType<typeof packageTimerAudioTransition>["state"] | null =
    null
  const cues: string[] = []
  for (const remainingMs of [
    5600, 5001, 5000, 4999, 4000, 3000, 2000, 1000, 0, 0,
  ]) {
    const result = packageTimerAudioTransition(previous, {
      cardKey: "book",
      epoch: 1,
      phase: "story-countdown",
      remainingMs,
      enabled: true,
      paused: false,
    })
    previous = result.state

    if (result.cue) {
      cues.push(result.cue)
    }
  }
  expect(cues).toEqual([
    "timer-urgent",
    "timer-urgent",
    "timer-final",
    "timer-final",
    "timer-final",
  ])
})
