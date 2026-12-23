import { describe, expect, it } from "vitest"
import {
  hasStaffClosingCopy,
  lateFilmPosition,
  staffMotionFollowsClock,
  isStaffClosingPrelude,
  staffMotionLoops,
  drawsOwnRegister,
  usesStaffPartyMotion,
} from "./staff-scene-motion"

const definition = { id: "staff-party-original", version: "1.3.0" }

describe("Staff Party films with words on moving objects", () => {
  // The points stood below their drawers when the podium film loaded late.
  it("lets a late film catch up with the scene clock", () => {
    expect(lateFilmPosition({ currentTime: 0, duration: 4 }, 700)).toBe(0.7)
    expect(lateFilmPosition({ currentTime: 3, duration: 4 }, 9000)).toBe(4)
    expect(lateFilmPosition({ currentTime: 1, duration: 4 }, 1050)).toBe(
      undefined,
    )
    expect(lateFilmPosition({ currentTime: 2, duration: 4 }, 1000)).toBe(
      undefined,
    )
  })
  it("leaves the films of published versions alone", () => {
    expect(staffMotionFollowsClock("leaderboard", "1.3.0")).toBe(true)
    expect(staffMotionFollowsClock("round", "1.3.0")).toBe(true)
    expect(staffMotionFollowsClock("leaderboard", "1.2.1")).toBe(false)
    expect(staffMotionFollowsClock("opening", "1.3.0")).toBe(false)
    expect(staffMotionFollowsClock("outro", "1.3.0")).toBe(false)
  })
})

describe("Staff Party themed closing", () => {
  it("does not replay the stamp when the shipped closing already shows it", () => {
    expect(hasStaffClosingCopy({ title: "Thanks for playing!" })).toBe(false)
    expect(
      isStaffClosingPrelude(definition, {
        kind: "closing",
        title: "Thanks for playing!",
      }),
    ).toBe(false)
  })
  it("plays the stamp after actual editable closing copy", () => {
    expect(
      isStaffClosingPrelude(definition, {
        kind: "closing",
        title: "Thanks for playing!",
        subtitle: "Thank you to the whole school team.",
      }),
    ).toBe(true)
    expect(
      isStaffClosingPrelude(definition, {
        kind: "closing",
        title: "תודה לצוות!",
      }),
    ).toBe(true)
  })
  it("preserves different theme versions and explicitly authored closing media", () => {
    const scene = { kind: "closing", title: "Happy holidays!" }
    expect(
      isStaffClosingPrelude({ ...definition, version: "1.1.0" }, scene),
    ).toBe(false)
    expect(
      isStaffClosingPrelude(definition, {
        ...scene,
        mediaUrl: "/media/closing.mp4",
      }),
    ).toBe(false)
  })
})

describe("Staff Party native scene playback", () => {
  it("keeps the films for saved games and for the newest version", () => {
    expect(
      ["1.0.0", "1.1.0", "1.2.0", "1.2.1", "1.3.0"].filter((version) =>
        usesStaffPartyMotion({ ...definition, version }),
      ),
    ).toEqual(["1.2.0", "1.2.1", "1.3.0"])
  })
  it("rests the round and podium films under their words from 1.3.0", () => {
    for (const clip of ["round", "leaderboard"] as const) {
      expect(staffMotionLoops(clip, "1.2.0")).toBe(true)
      expect(staffMotionLoops(clip, "1.2.1")).toBe(true)
      expect(staffMotionLoops(clip, "1.3.0")).toBe(false)
    }
    expect(staffMotionLoops("winner", "1.3.0")).toBe(true)
    expect(staffMotionLoops("opening")).toBe(false)
    expect(staffMotionLoops("outro")).toBe(false)
  })

  it("leaves the platform's board of names to every published version", () => {
    const own = ["1.2.0", "1.2.1", "1.3.0"].filter((version) =>
      drawsOwnRegister({ id: "staff-party-original", version }),
    )
    expect(own).toEqual(["1.3.0"])
    expect(
      drawsOwnRegister({ id: "office-plot-twist-atelier", version: "1.3.0" }),
    ).toBe(false)
  })
})
