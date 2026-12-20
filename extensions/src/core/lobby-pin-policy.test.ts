import { describe, expect, it } from "vitest"
import {
  defaultLobbyPresentation,
  projectLobbyJoin,
  resolveSavedLobbyPresentation,
  studioDefaultsSchema,
  type LobbyPhoneRegion,
  type LobbyPresentation,
} from "./studio-timeline-schema"

const lines = { il: "+972795550000", uk: "+442079460000" }
const shared = (region: LobbyPhoneRegion) =>
  region === "uk" ? lines.uk : lines.il

describe("authoritative shared-phone PIN presentation", () => {
  it("shows the room PIN for a new game and a saved game with no PIN preference", () => {
    expect(defaultLobbyPresentation.showPin).toBe(true)
    expect(projectLobbyJoin()).toMatchObject({ showPin: true })
    expect(
      projectLobbyJoin(
        resolveSavedLobbyPresentation({ joinMode: "phone-only" }),
      ),
    ).toMatchObject({ showPin: true })
  })

  it.each(["phone-only", "both", "standard"] as const)(
    "requires the actual room PIN on the configured shared line in %s",
    (joinMode) => {
      for (const phoneRegion of ["il", "uk", "auto"] as const) {
        const policy: LobbyPresentation = {
          joinMode,
          phoneRegion,
          showPin: false,
        }
        const before = JSON.stringify(policy)
        const projected = projectLobbyJoin(
          policy,
          undefined,
          () => undefined,
          shared,
        )
        expect(projected).toMatchObject({
          dialNumber: shared(phoneRegion),
          pinRequired: true,
          showPin: true,
        })
        expect(JSON.stringify(policy)).toBe(before)
      }
    },
  )

  it.each([
    ["auto", "+44 20 7946 0000", lines.uk],
    ["uk", "0044 20 7946 0000", lines.uk],
    ["il", "079-555-0000", lines.il],
  ] as const)(
    "recognizes a formatted authored shared line in region %s",
    (phoneRegion, dialNumber, configured) => {
      const policy: LobbyPresentation = {
        joinMode: "phone-only",
        phoneRegion,
        dialNumber,
        showPin: false,
      }
      expect(
        projectLobbyJoin(policy, undefined, undefined, shared),
      ).toMatchObject({ pinRequired: true, showPin: true })
      expect(configured).toBe(
        shared(phoneRegion === "auto" ? "uk" : phoneRegion),
      )
    },
  )

  it("keeps an explicit hidden preference for a dedicated line", () => {
    const policy: LobbyPresentation = {
      joinMode: "phone-only",
      phoneRegion: "uk",
      dialNumber: "+442079460099",
      showPin: false,
    }
    const projected = projectLobbyJoin(policy, undefined, undefined, shared)
    expect(projected).toMatchObject({
      dialNumber: policy.dialNumber,
      showPin: false,
    })
    expect(projected).not.toHaveProperty("pinRequired")
  })

  it("does not publish a shared line or mandatory-phone flag for web-only joining", () => {
    const projected = projectLobbyJoin(
      { joinMode: "web-only", showPin: false },
      undefined,
      undefined,
      shared,
    )
    expect(projected).toMatchObject({ showPin: false })
    expect(projected).not.toHaveProperty("dialNumber")
    expect(projected).not.toHaveProperty("pinRequired")
  })
})

describe("dual regional joining", () => {
  it("publishes both independently routed regions and enforces shared PIN", () => {
    expect(
      projectLobbyJoin(
        {
          joinMode: "both",
          phoneRegion: "uk",
          showBothPhoneRegions: true,
          showPin: false,
        },
        undefined,
        undefined,
        shared,
      ),
    ).toMatchObject({
      dialNumber: lines.uk,
      dialNumbers: lines,
      pinRequired: true,
      showPin: true,
    })
  })
  it("never publishes alternate lines unless explicitly enabled or when web-only", () => {
    expect(
      projectLobbyJoin(
        { joinMode: "both", phoneRegion: "uk" },
        undefined,
        undefined,
        shared,
      ),
    ).not.toHaveProperty("dialNumbers")
    expect(
      projectLobbyJoin(
        { joinMode: "web-only", showBothPhoneRegions: true },
        undefined,
        undefined,
        shared,
      ),
    ).not.toHaveProperty("dialNumbers")
  })
  it("does not invent missing regional lines and uses authored regional overrides", () => {
    const result = projectLobbyJoin({
      joinMode: "phone-only",
      showBothPhoneRegions: true,
      dialNumbers: { il: lines.il },
    })
    expect(result.dialNumbers).toEqual({ il: lines.il, uk: undefined })
  })
})

describe("saved join presentation", () => {
  it("survives serialization and projection without changing legacy defaults", () => {
    const settings = {
      joinMode: "both",
      playerDisplay: "connected",
      lobbyTitle: "Join the show",
      instructions: ["Call in.", "Enter the PIN."],
      showConnectionStrip: false,
      showRecentPlayers: true,
      animateConnections: false,
      showRoster: false,
    } as const
    const saved = studioDefaultsSchema.parse({ lobby: settings })
    const opened = studioDefaultsSchema.parse(JSON.parse(JSON.stringify(saved)))
    expect(opened.lobby).toEqual(settings)
    expect(resolveSavedLobbyPresentation(opened.lobby)).toMatchObject({
      lobbyTitle: settings.lobbyTitle,
      instructions: settings.instructions,
      showConnectionStrip: false,
      showRecentPlayers: true,
      animateConnections: false,
    })
    expect(
      resolveSavedLobbyPresentation({
        joinMode: "phone-only",
        showRoster: true,
      }),
    ).toEqual({
      joinMode: "phone-only",
      playerDisplay: "registered",
    })
  })
})

it.each([
  "+44 330 613 1984",
  "03306131984",
  "0044 (0)330 6131984",
  "443306131984",
])("routes saved UK line %s to A&A", (old) => {
  const policy = {
    joinMode: "both",
    phoneRegion: "uk",
    showPin: false,
    showBothPhoneRegions: true,
    dialNumbers: { uk: old, il: lines.il },
  } as const
  const expected = {
    dialNumber: "+443331124923",
    showPin: true,
    pinRequired: true,
  }
  expect(projectLobbyJoin(policy)).toMatchObject({
    ...expected,
    dialNumbers: { il: lines.il, uk: expected.dialNumber },
  })
  expect(projectLobbyJoin(undefined, old)).toMatchObject(expected)
  expect(projectLobbyJoin(undefined, undefined, () => old)).toMatchObject(
    expected,
  )
  expect(
    projectLobbyJoin(undefined, undefined, undefined, () => old),
  ).toMatchObject(expected)
  expect(policy.dialNumbers.uk).toBe(old)
})
