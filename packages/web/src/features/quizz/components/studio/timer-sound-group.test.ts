import { describe, expect, it } from "vitest"
import {
  CLASSIC_SOUND_PACK,
  type CardSoundEffects,
} from "@razzia/extensions/core"
import {
  TIMER_SOUND_STAGES,
  editTimerSound,
  timerSoundMode,
  timerSoundTracks,
  visibleSoundEffectIds,
} from "./sound-pack-editor-model"

const resolve = (id: (typeof TIMER_SOUND_STAGES)[number]) => {
  const effect = CLASSIC_SOUND_PACK.effects[id]

  return {
    url: effect.url,
    volume: effect.volume ?? 0,
    loop: effect.loop ?? false,
  }
}
describe("unified timer sound", () => {
  it("shows a single ticking row and a separate timer end, preserving all internal recordings", () => {
    expect(
      visibleSoundEffectIds([...TIMER_SOUND_STAGES, "timer-ended"]),
    ).toEqual(["timer-tick", "timer-ended"])
    expect(
      new Set(timerSoundTracks(resolve).map((track) => track.url)).size,
    ).toBe(3)
    expect(timerSoundTracks(resolve).map((track) => track.volume)).toEqual([
      0.27, 0.34, 0.42,
    ])
  })
  it("changes the group volume without replacing any original recording or timer end", () => {
    const effects: CardSoundEffects = {
      "timer-ended": {
        mode: "custom",
        url: "/media/end.mp3",
        volume: 0.5,
        loop: false,
      },
    }
    const changed = editTimerSound(effects, resolve, {
      mode: "volume",
      volume: 0.84,
    })
    TIMER_SOUND_STAGES.forEach((id) => {
      expect(changed[id]?.url).toBe(resolve(id).url)
      expect(changed[id]?.volume).toBeCloseTo(resolve(id).volume * 2)
    })
    expect(changed["timer-ended"]).toEqual(effects["timer-ended"])
  })
  it("mutes and restores all stages together without modifying unrelated audio", () => {
    const effects: CardSoundEffects = {
      "timer-ended": { mode: "mute", volume: 0, loop: false },
    }
    const muted = editTimerSound(effects, resolve, { mode: "mute" })
    expect(timerSoundMode(muted)).toBe("mute")
    expect(editTimerSound(muted, resolve, { mode: "inherit" })).toEqual(effects)
    expect(timerSoundMode(effects)).toBe("inherit")
  })
})
