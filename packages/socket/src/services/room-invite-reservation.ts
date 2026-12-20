import { randomUUID } from "node:crypto"
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { createInviteCode } from "@razzia/socket/utils/invite-code"

export interface RoomInviteReservation {
  readonly code: string
  release(): void
}

const codeFile = /^(\d{6})\.invite$/u

export function reserveRoomInviteCode(
  localCodes: Iterable<string>,
): RoomInviteReservation | undefined {
  const directory = process.env.TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR

  if (!directory) {
    return undefined
  }

  const generation = process.env.TADAZZ_RELEASE_GENERATION

  if (!isAbsolute(directory) || !generation) {
    throw new Error("Invalid release room reservation configuration")
  }

  const unavailable = new Set(localCodes)
  for (const file of readdirSync(directory)) {
    const code = codeFile.exec(file)?.[1]
    if (code) {
      unavailable.add(code)
    }
  }

  // All generations compete for the same atomic file creation, even if another
  // instance claims a code after this process reads the directory.
  for (;;) {
    const code = createInviteCode(6, unavailable)
    const path = join(directory, `${code}.invite`)
    const owner = JSON.stringify({ generation, id: randomUUID() })

    try {
      writeFileSync(path, owner, { flag: "wx", mode: 0o600 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error
      }

      unavailable.add(code)
      continue
    }

    let released = false

    return {
      code,
      release() {
        if (released) {
          return
        }
        released = true

        try {
          if (readFileSync(path, "utf8") === owner) {
            unlinkSync(path)
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            console.error("Could not release a shared game invitation code")
          }
        }
      },
    }
  }
}

export class RoomInviteRoutingUnavailable extends Error {
  constructor() {
    super("Room invitation routing is unavailable")
  }
}

const inviteLookupBudgetMs = 5000

export async function reserveInviteCodeForRelease(
  localCodes: Iterable<string>,
): Promise<RoomInviteReservation | undefined> {
  const endpoint = process.env.TADAZZ_RELEASE_ROOM_CHECK_URL

  if (!endpoint) {
    return reserveRoomInviteCode(localCodes)
  }

  if (!URL.canParse(endpoint)) {
    throw new RoomInviteRoutingUnavailable()
  }

  const url = new URL(endpoint)
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.pathname !== "/api/games/check" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new RoomInviteRoutingUnavailable()
  }

  const unavailable = new Set(localCodes)
  const deadline = performance.now() + inviteLookupBudgetMs

  // The original generation might predate shared reservations. Its existing
  // non-mutating invite check still detects unlocked and locked rooms.
  while (performance.now() < deadline) {
    const reservation = reserveRoomInviteCode(unavailable)
    if (!reservation) {
      throw new RoomInviteRoutingUnavailable()
    }

    let available = false
    try {
      const remaining = Math.max(1, Math.floor(deadline - performance.now()))
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode: reservation.code }),
        redirect: "error",
        signal: AbortSignal.timeout(remaining),
      })

      if (response.status === 404) {
        const body: unknown = await response.json()
        available =
          !!body &&
          typeof body === "object" &&
          "error" in body &&
          body.error === "errors:game.notFound"
      }

      if (available) {
        return reservation
      }

      if (response.status !== 200 && response.status !== 403) {
        throw new RoomInviteRoutingUnavailable()
      }

      if (response.body) {
        await response.body.cancel()
      }
      unavailable.add(reservation.code)
    } catch {
      throw new RoomInviteRoutingUnavailable()
    } finally {
      if (!available) {
        reservation.release()
      }
    }
  }

  throw new RoomInviteRoutingUnavailable()
}
