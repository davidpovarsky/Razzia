import { describe, expect, it, vi } from "vitest"
import { TadazzV4Motion } from "./motion"

function fixture(states: AnimationPlayState[]) {
  const animations = states.map((state) => {
    const animation = {
      playState: state,
      replaceState: "active" as AnimationReplaceState,
      currentTime: 100,
      effect: {},
      pause: vi.fn(() => {
        animation.playState = "paused"
      }),
      play: vi.fn(() => {
        animation.playState = "running"
      }),
    }

    return animation
  })
  // This unit fixture models only the native pause ownership protocol. Actual
  // DOM containment, compositor paint and countdown time are browser criteria.
  const stage = {
    querySelector: () => null,
    getAnimations: () => animations,
  } as unknown as HTMLElement

  return { animations, engine: new TadazzV4Motion(stage) }
}

describe("native animation pause ownership", () => {
  it("retains finished entrance fills without replaying them", () => {
    const { engine, animations } = fixture(["finished", "running"])
    engine.pause()
    expect(animations[0].pause).not.toHaveBeenCalled()
    expect(animations[0].playState).toBe("finished")
    expect(animations[1].playState).toBe("paused")
    engine.resume()
    expect(animations[0].play).not.toHaveBeenCalled()
    expect(animations[1].play).toHaveBeenCalledExactlyOnceWith()
  })

  it("does not take ownership of an effect already paused elsewhere", () => {
    const { engine, animations } = fixture(["paused", "idle"])
    engine.pause()
    engine.resume()
    for (const animation of animations) {
      expect(animation.pause).not.toHaveBeenCalled()
      expect(animation.play).not.toHaveBeenCalled()
    }
  })

  it("retains one pause owner across repeated frozen snapshots", () => {
    const { engine, animations } = fixture(["running"])
    engine.pause()
    engine.pause()
    expect(animations[0].pause).toHaveBeenCalledExactlyOnceWith()
    engine.resume()
    engine.resume()
    expect(animations[0].play).toHaveBeenCalledExactlyOnceWith()
  })

  it("does not revive a cancelled owned effect", () => {
    const { engine, animations } = fixture(["running"])
    engine.pause()
    animations[0].playState = "idle"
    engine.resume()
    expect(animations[0].play).not.toHaveBeenCalled()
  })

  it("does not revive a removed owned effect", () => {
    const { engine, animations } = fixture(["running"])
    engine.pause()
    animations[0].replaceState = "removed"
    engine.resume()
    expect(animations[0].play).not.toHaveBeenCalled()
  })
})
