import { describe, expect, it } from "vitest"
import { runtimeSnapshotSchema } from "../../core/packages/protocol"
import { projectPackageLobbyAccess } from "./lobby-access"

const contract = runtimeSnapshotSchema.pick({ joinCode: true, joinUrl: true })

describe("package lobby bootstrap access", () => {
  it.each([undefined, "phone-only"])(
    "omits unavailable web joining for %s",
    (joinMode) => {
      const access = projectPackageLobbyAccess({
        inviteCode: "123456",
        joinMode,
        origin: "https://tadazz.com",
      })
      expect(contract.safeParse(access).success).toBe(true)
      expect(access).not.toHaveProperty("joinUrl")
      expect(access.joinCode).toBe("")
    },
  )

  it("retains the visible PIN without inventing a web link", () => {
    const access = projectPackageLobbyAccess({
      inviteCode: "123456",
      joinMode: "phone-only",
      showPin: true,
      origin: "https://tadazz.com",
    })
    expect(contract.safeParse(access).success).toBe(true)
    expect(access).toEqual({ joinCode: "123456" })
  })

  it("projects the trusted game route when web joining is enabled", () => {
    const access = projectPackageLobbyAccess({
      inviteCode: "123456",
      joinMode: "phone-and-qr",
      origin: "https://tadazz.com",
    })
    expect(contract.safeParse(access).success).toBe(true)
    expect(access).toEqual({
      joinCode: "123456",
      joinUrl: "https://tadazz.com/game",
    })
  })
})
