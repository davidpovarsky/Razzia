import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  claimNativeRoomLaunch,
  GameCreationRequestConflict,
  retireRoomLaunchOwnership,
  RoomLaunchRedirect,
  updateRoomLaunchResumability,
  type RoomLaunchIdentity,
} from "./room-launch-affinity"

const identity: RoomLaunchIdentity = {
  managerId: "host-1",
  ownerId: "owner-1",
  quizId: "quiz-1",
  mode: "live",
  requestId: "request-1",
}
const launch = (gameId: string) => ({
  game: { gameId, canResumeFromLibrary: true },
})
let directory = ""

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "tadazz-launch-affinity-"))
  vi.stubEnv("TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR", directory)
  vi.stubEnv("TADAZZ_RELEASE_GENERATION", "first")
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(directory, { recursive: true, force: true })
})

describe("cross-generation launch ownership", () => {
  it("keeps an exact owner-scoped retry on its original generation", () => {
    expect(claimNativeRoomLaunch(identity, () => launch("room-first"))).toEqual(
      launch("room-first"),
    )
    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "second")
    const create = vi.fn(() => launch("room-second"))

    expect(() => claimNativeRoomLaunch(identity, create)).toThrow(
      RoomLaunchRedirect,
    )
    expect(() => claimNativeRoomLaunch(identity, create)).toThrow(
      expect.objectContaining({ gameId: "room-first" }),
    )
    expect(() =>
      claimNativeRoomLaunch({ ...identity, quizId: "different" }, create),
    ).toThrow(GameCreationRequestConflict)
    expect(create).not.toHaveBeenCalled()

    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "third")
    expect(
      claimNativeRoomLaunch({ ...identity, managerId: "another-host" }, create),
    ).toEqual(launch("room-second"))
    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "first")
    expect(claimNativeRoomLaunch(identity, (id) => launch(id!))).toEqual(
      launch("room-first"),
    )
  })

  it("resumes the exact delegated owner and quiz, and ignores finished rooms", () => {
    const managed = {
      ...identity,
      managedClientId: "client-1",
      requestId: undefined,
    }
    claimNativeRoomLaunch(managed, () => launch("room-managed"))
    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "second")
    const resume = { ...managed, requestId: "new-retry", resumeActive: true }
    const create = vi.fn(() => launch("new-room"))

    expect(() => claimNativeRoomLaunch(resume, create)).toThrow(
      RoomLaunchRedirect,
    )
    expect(create).not.toHaveBeenCalled()
    expect(
      claimNativeRoomLaunch(
        { ...resume, ownerId: "other-owner", requestId: "other" },
        create,
      ),
    ).toEqual(launch("new-room"))

    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "first")
    expect(updateRoomLaunchResumability("room-managed", false)).toBe(true)
    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "second")
    expect(claimNativeRoomLaunch(resume, () => launch("next-room"))).toEqual(
      launch("next-room"),
    )
  })

  it("releases retry ownership only when the generation that owns the room retires it", () => {
    claimNativeRoomLaunch(identity, () => launch("room-first"))
    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "second")
    retireRoomLaunchOwnership("room-first")
    expect(() =>
      claimNativeRoomLaunch(identity, () => launch("room-second")),
    ).toThrow(RoomLaunchRedirect)
    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "first")
    retireRoomLaunchOwnership("room-first")
    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "second")
    expect(
      claimNativeRoomLaunch(identity, () => launch("room-second")),
    ).toEqual(launch("room-second"))
  })
})
