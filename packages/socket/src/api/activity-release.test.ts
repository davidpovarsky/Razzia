import { mkdtempSync, existsSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Hono } from "hono"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
const rooms = vi.hoisted(() => ({
  count: 0,
  games: [] as { gameId: string; inviteCode: string; owner: string }[],
}))
vi.mock("../services/registry", () => ({
  default: {
    getInstance: () => ({
      getGameCount: () => rooms.count,
      getAllGames: () =>
        rooms.games.map((game) => ({
          ...game,
          syncRoomLaunchOwnership: () => undefined,
        })),
    }),
  },
}))
import { activityRelease } from "./activity-release"
import {
  assertRoomAdmission,
  ReleaseDrainingError,
  releaseDrainPath,
} from "../services/release-admission"
const app = new Hono().route("/release", activityRelease)
const secret = "fixture-release-operator-key-0123456789"
const request = (path: string, token = secret) =>
  app.request(`http://localhost/release${path}`, {
    method: "POST",
    headers: { "X-Tadazz-Release-Key": token },
  })
let directory = ""
describe("atomic native room admission during a release", () => {
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "tadazz-drain-"))
    vi.stubEnv("CONFIG_PATH", directory)
    vi.stubEnv("TADAZZ_ACTIVITY_OPERATOR_KEY", secret)
    rooms.count = 0
    rooms.games = []
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(directory, { recursive: true, force: true })
  })
  it("rejects unauthenticated operators without modifying admission", async () => {
    expect((await request("/drain", "wrong")).status).toBe(404)
    expect(existsSync(releaseDrainPath())).toBe(false)
    expect(() => assertRoomAdmission()).not.toThrow()
  })
  it("holds new rooms before claiming zero-room readiness and resumes explicitly", async () => {
    const response = await request("/drain")
    expect(await response.json()).toEqual({
      draining: true,
      activeRooms: 0,
      ready: true,
    })
    expect(() => assertRoomAdmission()).toThrow(ReleaseDrainingError)
    expect((await request("/resume")).status).toBe(200)
    expect(() => assertRoomAdmission()).not.toThrow()
  })
  it("keeps existing rooms untouched and refuses a ready cutover while occupied", async () => {
    rooms.count = 2
    const response = await request("/drain")
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      draining: true,
      activeRooms: 2,
      ready: false,
    })
    expect(rooms.count).toBe(2)
    expect(() => assertRoomAdmission()).toThrow(ReleaseDrainingError)
    rooms.count = 0
    expect((await request("/drain")).status).toBe(200)
  })
  it("exposes only the room routing identifiers to the release operator", async () => {
    vi.stubEnv("TADAZZ_RELEASE_GENERATION", "release-1")
    vi.stubEnv("TADAZZ_RELEASE_REVISION", "fixture-revision")
    vi.stubEnv("TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR", directory)
    rooms.games = [{ gameId: "game-1", inviteCode: "001234", owner: "private" }]
    const url = "http://localhost/release/rooms"

    expect((await app.request(url)).status).toBe(404)
    const response = await app.request(url, {
      headers: { "X-Tadazz-Release-Key": secret },
    })

    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(await response.json()).toEqual({
      generation: "release-1",
      revision: "fixture-revision",
      activeRooms: 1,
      launchAffinity: true,
      rooms: [{ gameId: "game-1", inviteCode: "001234" }],
    })
  })
  it("drains only the selected release generation on a shared config root", async () => {
    const old = join(directory, "old-release.drain")
    const current = join(directory, "current-release.drain")
    vi.stubEnv("TADAZZ_RELEASE_DRAIN_PATH", old)
    rooms.count = 1

    expect((await request("/drain")).status).toBe(409)
    expect(existsSync(old)).toBe(true)

    vi.stubEnv("TADAZZ_RELEASE_DRAIN_PATH", current)
    expect(() => assertRoomAdmission()).not.toThrow()
    expect((await request("/resume")).status).toBe(200)
    expect(existsSync(old)).toBe(true)
  })
  it("does not expose room counts when the machine operation is unconfigured", async () => {
    vi.stubEnv("TADAZZ_ACTIVITY_OPERATOR_KEY", "")
    const response = await app.request("http://localhost/release", {
      headers: { "X-Tadazz-Release-Key": secret },
    })
    expect(response.status).toBe(404)
  })
})
