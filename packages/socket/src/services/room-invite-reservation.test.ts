import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  reserveInviteCodeForRelease,
  reserveRoomInviteCode,
  RoomInviteRoutingUnavailable,
} from "./room-invite-reservation"

let directory = ""

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "tadazz-room-reservation-"))
  vi.stubEnv("TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR", directory)
  vi.stubEnv("TADAZZ_RELEASE_GENERATION", "first")
  vi.stubEnv("TADAZZ_RELEASE_ROOM_CHECK_URL", "")
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  rmSync(directory, { recursive: true, force: true })
})

describe("release room invitation reservations", () => {
  it("holds distinct six-digit codes while two generations retain rooms", () => {
    const first = reserveRoomInviteCode([])!
    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "second")
    const second = reserveRoomInviteCode([])!

    expect(first.code).toMatch(/^\d{6}$/u)
    expect(second.code).not.toBe(first.code)
    expect(
      JSON.parse(readFileSync(join(directory, `${first.code}.invite`), "utf8")),
    ).toMatchObject({ generation: "first" })
    expect(
      JSON.parse(
        readFileSync(join(directory, `${second.code}.invite`), "utf8"),
      ),
    ).toMatchObject({ generation: "second" })

    first.release()
    expect(readdirSync(directory)).toEqual([`${second.code}.invite`])
  })

  it("does not delete a reservation it no longer owns", () => {
    const first = reserveRoomInviteCode([])!
    const path = join(directory, `${first.code}.invite`)
    const other = JSON.stringify({ generation: "other", id: "other-owner" })
    writeFileSync(path, other)

    first.release()
    expect(readFileSync(path, "utf8")).toBe(other)
  })

  it("skips unlocked and locked legacy room codes before publishing a candidate", async () => {
    vi.stubEnv(
      "TADAZZ_RELEASE_ROOM_CHECK_URL",
      "http://127.0.0.1:17080/api/games/check",
    )
    const probe = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(
        Response.json({ error: "errors:game.notFound" }, { status: 404 }),
      )
    vi.stubGlobal("fetch", probe)

    const reservation = await reserveInviteCodeForRelease([])
    const codes = probe.mock.calls.map(
      ([, options]) => JSON.parse(String(options?.body)).inviteCode,
    )

    expect(new Set(codes).size).toBe(3)
    expect(reservation?.code).toBe(codes[2])
    expect(readdirSync(directory)).toEqual([`${reservation?.code}.invite`])
  })

  it("rejects an unrelated 404 and releases the provisional code", async () => {
    vi.stubEnv(
      "TADAZZ_RELEASE_ROOM_CHECK_URL",
      "http://127.0.0.1:17080/api/games/check",
    )
    const probe = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({}, { status: 404 }))
    vi.stubGlobal("fetch", probe)

    await expect(reserveInviteCodeForRelease([])).rejects.toBeInstanceOf(
      RoomInviteRoutingUnavailable,
    )
    expect(readdirSync(directory)).toEqual([])
  })
})
