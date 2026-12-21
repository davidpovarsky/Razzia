import { describe, expect, it } from "vitest"
import { displayLobbyDialNumbers, resolveRoomJoin } from "./contract"

const room = {
  origin: "https://show.example.invalid/old/path?pin=999999",
  inviteCode: "246810",
  role: "spectator" as const,
  locked: false,
  directory: { joinMode: "web-only" },
}
describe("room join public contract", () => {
  it.each([
    ["+972772263533", "077 226 3533"],
    ["+443306131984", "0333 112 4923"],
    ["+44 20 7946 0000", "020 7946 0000"],
  ])("groups the public dial-in number %s", (dialNumber, displayed) => {
    const join = resolveRoomJoin({ ...room, directory: { dialNumber } })
    expect(join.dialNumber).toBe(displayed)
  })

  it("shows the phone and PIN by default, retaining optional dedicated-line preferences", () => {
    expect(
      resolveRoomJoin({
        ...room,
        directory: { dialNumber: "+44 20 7946 0000" },
      }),
    ).toMatchObject({
      showPhone: true,
      showWeb: false,
      showPin: true,
      showQr: false,
      primary: "phone",
    })
    expect(
      resolveRoomJoin({
        ...room,
        directory: { joinMode: "phone-only", showPin: true, showQr: true },
      }),
    ).toMatchObject({
      showPin: true,
      displayPin: "246810",
      showQr: false,
      qrUrl: undefined,
    })
    expect(
      resolveRoomJoin({
        ...room,
        directory: {
          joinMode: "both",
          joinPrimary: "web",
          showPin: false,
          showQr: false,
        },
      }),
    ).toMatchObject({
      showPhone: true,
      showWeb: true,
      showPin: false,
      showQr: false,
      primary: "web",
    })
  })
  it("encodes the current live room at the public route, without stale path or PIN", () => {
    const join = resolveRoomJoin(room)
    expect(join.webUrl).toBe("https://show.example.invalid/game")
    expect(join.qrUrl).toBe("https://show.example.invalid/game?pin=246810")
    expect(join.joinUrl).toBe(join.qrUrl)
    expect(join.displayPin).toBe("246810")
    expect(join.lockState).toBe("open")
  })
  it("removes joining links and QR when the server reports locked", () => {
    const join = resolveRoomJoin({ ...room, locked: true })
    expect(join.lockState).toBe("locked")
    expect(join.displayPin).toBe("######")
    expect(join.qrUrl).toBeUndefined()
    expect(join.joinUrl).toBeUndefined()
  })
  it.each([undefined, "", "123", "1234567", 123456])(
    "does not invent a PIN or QR for invalid room %s",
    (inviteCode) => {
      const join = resolveRoomJoin({ ...room, inviteCode })
      expect(join.lockState).toBe("checking")
      expect(join.pin).toBeUndefined()
      expect(join.qrUrl).toBeUndefined()
    },
  )
  it("waits for authoritative lock state on first paint/reconnect", () => {
    expect(resolveRoomJoin({ ...room, locked: undefined })).toMatchObject({
      pending: true,
      locked: true,
      displayPin: "—",
      qrUrl: undefined,
      joinUrl: undefined,
    })
  })
  it.each(["", "file:///tmp/test", "javascript:alert(1)", "invalid"])(
    "never produces a joining QR from non-web origin %s",
    (origin) =>
      expect(resolveRoomJoin({ ...room, origin }).qrUrl).toBeUndefined(),
  )
  it("publishes only explicitly configured directory dial-in, never participant contacts", () => {
    const directory = {
      dialNumber: "  TEST-NO-CALLS  ",
      phoneE164: "+10000000000",
      participants: [{ phoneRaw: "PRIVATE-CONTACT" }],
    }
    const join = resolveRoomJoin({ ...room, directory })
    expect(join.dialNumber).toBe("TEST-NO-CALLS")
    expect(JSON.stringify(join)).not.toMatch(/PRIVATE-CONTACT|10000000000/u)
    expect(
      resolveRoomJoin({ ...room, directory: { phoneE164: "+10000000000" } })
        .dialNumber,
    ).toBeUndefined()
    expect(
      resolveRoomJoin({ ...room, directory: { dialNumber: " " } }).dialNumber,
    ).toBeUndefined()
  })
  it("keeps manager-only registration counts out of public views", () => {
    const input = { ...room, connectedCount: 5, rosterCount: 40 }
    expect(resolveRoomJoin(input)).not.toHaveProperty("rosterCount")
    expect(resolveRoomJoin(input).connectedCount).toBe(5)
    expect(resolveRoomJoin({ ...input, role: "manager" }).rosterCount).toBe(40)
    expect(
      resolveRoomJoin({ ...input, connectedCount: NaN }).connectedCount,
    ).toBeUndefined()
    expect(
      resolveRoomJoin({ ...input, connectedCount: -1 }).connectedCount,
    ).toBeUndefined()
  })
})

describe("shared-phone PIN and lock invariants", () => {
  it.each(["manager", "spectator", "player"] as const)(
    "shows the actual PIN for %s despite a legacy false preference",
    (role) => {
      for (const joinMode of ["phone-only", "both"] as const) {
        const join = resolveRoomJoin({
          ...room,
          role,
          directory: {
            joinMode,
            dialNumber: "+442079460000",
            showPin: false,
            pinRequired: true,
          },
        })
        expect(join).toMatchObject({
          showPin: true,
          pinRequired: true,
          displayPin: "246810",
          pin: "246810",
        })

        if (joinMode === "phone-only") {
          expect(join.joinUrl).toBeUndefined()
          expect(join.qrUrl).toBeUndefined()
        }
      }
    },
  )

  it("does not expose the PIN while a shared room is locked or awaiting authority", () => {
    for (const locked of [true, undefined]) {
      const join = resolveRoomJoin({
        ...room,
        locked,
        directory: {
          joinMode: "phone-only",
          showPin: false,
          pinRequired: true,
        },
      })
      expect(join.showPin).toBe(true)
      expect(join.displayPin).toBe(locked === true ? "######" : "—")
      expect(join.joinUrl).toBeUndefined()
      expect(join.qrUrl).toBeUndefined()
    }
  })

  it("does not invent a required PIN before the server supplies a valid invite code", () => {
    const join = resolveRoomJoin({
      ...room,
      inviteCode: "invalid",
      directory: { joinMode: "phone-only", showPin: false, pinRequired: true },
    })
    expect(join).toMatchObject({
      showPin: true,
      pending: true,
      displayPin: "—",
      pin: undefined,
    })
  })
})

it("displays both selected regional lines with the current room QR, respecting lock and channel choices", () => {
  const directory = {
    joinMode: "both",
    dialNumber: "+442079460000",
    dialNumbers: { il: "+972795550000", uk: "+442079460000" },
    showQr: true,
    pinRequired: true,
  }
  const join = resolveRoomJoin({ ...room, directory })
  expect(join.dialNumber).toBe("+972 79 555 0000 / +44 20 7946 0000")
  expect(join.qrUrl).toBe("https://show.example.invalid/game?pin=246810")
  expect(join.displayPin).toBe("246810")
  expect(
    resolveRoomJoin({ ...room, directory: { ...directory, showQr: false } })
      .qrUrl,
  ).toBeUndefined()
  expect(
    resolveRoomJoin({ ...room, directory, locked: true }).qrUrl,
  ).toBeUndefined()
  expect(
    resolveRoomJoin({
      ...room,
      directory: { ...directory, joinMode: "web-only" },
    }).dialNumber,
  ).toBeUndefined()
})

describe("single-country public dial-in display", () => {
  it.each([
    ["+972795550000", "079 555 0000"],
    ["00972 3 555 0000", "03 555 0000"],
    ["+972 50 123 4567", "050 123 4567"],
    ["00442079460000", "020 7946 0000"],
    ["+44 7700 900123", "07700 900123"],
    ["+44 161 496 0000", "0161 496 0000"],
    ["079-555-0000", "079 555 0000"],
    ["020 7946 0000", "020 7946 0000"],
    ["+12025550100", "+12025550100"],
    ["+44 (0)330 6131984", "0333 112 4923"],
    ["03306131984", "0333 112 4923"],
    ["+972 (0)77 2263533", "077 226 3533"],
    ["0501234567", "050 123 4567"],
    ["+44123", "+44123"],
  ])(
    "displays %s as %s without modifying the source",
    (dialNumber, expected) => {
      const directory = { dialNumber, joinMode: "both", pinRequired: true }
      const result = resolveRoomJoin({ ...room, directory })
      expect(result.dialNumber).toBe(expected)
      expect(result.showPin).toBe(true)
      expect(directory.dialNumber).toBe(dialNumber)
    },
  )

  it("adds country codes only when both regional lines are displayed", () => {
    expect(
      displayLobbyDialNumbers({
        dialNumbers: { il: "079-555-0000", uk: "020 7946 0000" },
      }),
    ).toBe("+972 79 555 0000 / +44 20 7946 0000")
    expect(
      displayLobbyDialNumbers({ dialNumbers: { uk: "+442079460000" } }),
    ).toBe("020 7946 0000")
    expect(
      displayLobbyDialNumbers({
        dialNumbers: { il: "+97235550000", uk: "     " },
      }),
    ).toBe("03 555 0000")
    expect(
      displayLobbyDialNumbers({
        dialNumbers: { il: "+442079460000", uk: "02079460000" },
      }),
    ).toBe("020 7946 0000")
    expect(
      displayLobbyDialNumbers({
        dialNumbers: { il: "00972 (0)50 123 4567", uk: "0044 (0)330 6131984" },
      }),
    ).toBe("+972 50 123 4567 / +44 333 112 4923")
  })
})
