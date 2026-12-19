import { timingSafeEqual } from "node:crypto"
import { unlinkSync, writeFileSync } from "node:fs"
import { Hono } from "hono"
import Registry from "../services/registry"
import {
  releaseDrainPath,
  roomAdmissionDraining,
} from "../services/release-admission"

/** Private machine operation. It never accepts a browser-supplied account role. */
export const activityRelease = new Hono()
  .use("*", async (c, next) => {
    c.header("Cache-Control", "no-store")
    const expected = process.env.TADAZZ_ACTIVITY_OPERATOR_KEY
    const supplied = c.req.header("X-Tadazz-Release-Key") ?? ""

    if (!expected || expected.length < 32 || supplied.length > 256) {
      return c.json({ error: "not-found" }, 404)
    }

    const left = Buffer.from(expected),
      right = Buffer.from(supplied)

    if (left.byteLength !== right.byteLength || !timingSafeEqual(left, right)) {
      return c.json({ error: "not-found" }, 404)
    }

    await next()
  })
  .get("/", (c) =>
    c.json({
      draining: roomAdmissionDraining(),
      activeRooms: Registry.getInstance().getGameCount(),
      checkedAt: new Date().toISOString(),
      revision: process.env.TADAZZ_RELEASE_REVISION ?? "unknown",
    }),
  )
  .get("/rooms", (c) => {
    const rooms = Registry.getInstance()
      .getAllGames()
      .map((game) => {
        game.syncRoomLaunchOwnership()
        return { gameId: game.gameId, inviteCode: game.inviteCode }
      })

    return c.json({
      generation: process.env.TADAZZ_RELEASE_GENERATION ?? null,
      revision: process.env.TADAZZ_RELEASE_REVISION ?? "unknown",
      activeRooms: rooms.length,
      launchAffinity: Boolean(process.env.TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR),
      rooms,
    })
  })
  .post("/drain", (c) => {
    try {
      // Creation admission reads this at the synchronous native launch boundary.
      // Existing rooms and sockets continue normally while new rooms are held.
      writeFileSync(
        releaseDrainPath(),
        JSON.stringify({ requestedAt: new Date().toISOString() }),
        { flag: "wx", mode: 0o600 },
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        return c.json({ error: "drain-unavailable" }, 503)
      }
    }

    const activeRooms = Registry.getInstance().getGameCount()

    return c.json(
      { draining: true, activeRooms, ready: activeRooms === 0 },
      activeRooms === 0 ? 200 : 409,
    )
  })
  .post("/resume", (c) => {
    try {
      unlinkSync(releaseDrainPath())
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        return c.json({ error: "resume-unavailable" }, 503)
      }
    }

    return c.json({ draining: false })
  })
