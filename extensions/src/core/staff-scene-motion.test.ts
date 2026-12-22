import { describe, expect, it } from "vitest"
import {
  hasStaffClosingCopy,
  isStaffClosingPrelude,
  staffMotionLoops,
  usesStaffPartyMotion,
} from "./staff-scene-motion"

const definition = { id: "staff-party-original", version: "1.2.1" }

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
  it("keeps the films for saved 1.2.0 games and for their successor", () => {
    expect(
      ["1.0.0", "1.1.0", "1.2.0", "1.2.1"].filter((version) =>
        usesStaffPartyMotion({ ...definition, version }),
      ),
    ).toEqual(["1.2.0", "1.2.1"])
  })
  it("loops the active round, scoreboard and champion but plays bookends once", () => {
    expect(staffMotionLoops("round")).toBe(true)
    expect(staffMotionLoops("leaderboard")).toBe(true)
    expect(staffMotionLoops("winner")).toBe(true)
    expect(staffMotionLoops("opening")).toBe(false)
    expect(staffMotionLoops("outro")).toBe(false)
  })
})
