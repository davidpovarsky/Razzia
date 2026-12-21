import { mkdtempSync, existsSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Hono } from "hono"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
const rooms = vi.hoisted(() => ({ count: 0 }))
vi.mock("../services/registry", () => ({
  default: { getInstance: () => ({ getGameCount: () => rooms.count }) },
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
let directory: string

describe("atomic native room admission during a release", () => {
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "tadazz-drain-"))
    vi.stubEnv("CONFIG_PATH", directory)
    vi.stubEnv("TADAZZ_ACTIVITY_OPERATOR_KEY", secret)
    rooms.count = 0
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
  it("does not expose room counts when the machine operation is unconfigured", async () => {
    vi.stubEnv("TADAZZ_ACTIVITY_OPERATOR_KEY", "")
    const response = await app.request("http://localhost/release", {
      headers: { "X-Tadazz-Release-Key": secret },
    })
    expect(response.status).toBe(404)
  })
})
