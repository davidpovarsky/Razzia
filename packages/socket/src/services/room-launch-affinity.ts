import { createHash } from "node:crypto"
import { chmodSync, lstatSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { RoomInviteRoutingUnavailable } from "./room-invite-reservation"

export class GameCreationRequestConflict extends Error {
  constructor() {
    super("game-creation-request-conflict")
  }
}

export class RoomLaunchRedirect extends Error {
  readonly gameId: string

  constructor(gameId: string) {
    super("The room is owned by another release generation")
    this.gameId = gameId
  }
}

export interface RoomLaunchIdentity {
  managerId: string
  ownerId: string
  managedClientId?: string
  quizId: string
  mode: "live" | "practice"
  requestId?: string
  resumeActive?: boolean
}

interface RoomLaunchRecord {
  gameId: string
  canResumeFromLibrary: boolean
}

interface LaunchRow {
  game_id: string
  generation: string
  scope_key: string
}

const digest = (parts: (string | null)[]): string =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex")

function setup(): { db: DatabaseSync; generation: string } | undefined {
  const directory = process.env.TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR
  if (!directory) {
    return undefined
  }

  const generation = process.env.TADAZZ_RELEASE_GENERATION
  if (!isAbsolute(directory) || !generation) {
    throw new RoomInviteRoutingUnavailable()
  }

  const path = join(directory, "native-launch-ownership.sqlite")
  try {
    if (!lstatSync(path).isFile()) {
      throw new RoomInviteRoutingUnavailable()
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error
    }
  }

  const db = new DatabaseSync(path)
  try {
    chmodSync(path, 0o600)
    db.exec(`
      PRAGMA busy_timeout = 2000;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS live_room_launch_scope (
        game_id TEXT PRIMARY KEY,
        generation TEXT NOT NULL,
        scope_key TEXT NOT NULL,
        resumable INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS live_room_launch_resume
        ON live_room_launch_scope(scope_key, resumable);
      CREATE TABLE IF NOT EXISTS live_room_launch_request (
        request_key TEXT PRIMARY KEY,
        game_id TEXT NOT NULL REFERENCES live_room_launch_scope(game_id) ON DELETE CASCADE
      );
    `)
  } catch (error) {
    db.close()
    throw error
  }
  return { db, generation }
}

/** Validate the shared runtime database before a release candidate starts serving. */
export function verifyRoomLaunchOwnershipConfig(): boolean {
  const routing = setup()
  routing?.db.close()
  return routing !== undefined
}

function identifiers(identity: RoomLaunchIdentity) {
  const scopeKey = digest([
    identity.managerId,
    identity.ownerId,
    identity.managedClientId ?? null,
    identity.quizId,
    identity.mode,
  ])
  const requestKey = identity.requestId
    ? digest([identity.managerId, identity.requestId])
    : undefined
  return { scopeKey, requestKey }
}

function owner(
  db: DatabaseSync,
  scopeKey: string,
  requestKey: string | undefined,
  resumeActive: boolean | undefined,
): LaunchRow | undefined {
  if (requestKey) {
    const match = db
      .prepare(
        `
      SELECT scope.* FROM live_room_launch_request AS request
      JOIN live_room_launch_scope AS scope ON scope.game_id = request.game_id
      WHERE request.request_key = ?
    `,
      )
      .get(requestKey) as LaunchRow | undefined
    if (match) {
      if (match.scope_key !== scopeKey) {
        throw new GameCreationRequestConflict()
      }
      return match
    }
  }

  if (resumeActive) {
    const matches = db
      .prepare(
        `
      SELECT * FROM live_room_launch_scope
      WHERE scope_key = ? AND resumable = 1 LIMIT 2
    `,
      )
      .all(scopeKey) as unknown as LaunchRow[]
    if (matches.length > 1) {
      throw new GameCreationRequestConflict()
    }
    return matches[0]
  }
}

/** Avoid performing a legacy new-code check for an already-owned room. */
export function findNativeRoomLaunch(
  identity: RoomLaunchIdentity,
): string | undefined {
  const routing = setup()
  if (!routing) {
    return undefined
  }
  const { db, generation } = routing
  const { scopeKey, requestKey } = identifiers(identity)

  try {
    const existing = owner(db, scopeKey, requestKey, identity.resumeActive)
    if (existing && existing.generation !== generation) {
      throw new RoomLaunchRedirect(existing.game_id)
    }
    return existing?.game_id
  } finally {
    db.close()
  }
}

export function claimNativeRoomLaunch<T extends { game: RoomLaunchRecord }>(
  identity: RoomLaunchIdentity,
  launch: (existingGameId?: string) => T,
): T {
  const routing = setup()
  if (!routing) {
    return launch()
  }

  const { db, generation } = routing
  const { scopeKey, requestKey } = identifiers(identity)

  try {
    // Only this short synchronous section is locked. Legacy check I/O happens
    // first, and all scope/request checks are repeated inside the transaction.
    db.exec("BEGIN IMMEDIATE")
    try {
      const existing = owner(db, scopeKey, requestKey, identity.resumeActive)
      if (existing?.generation && existing.generation !== generation) {
        throw new RoomLaunchRedirect(existing.game_id)
      }

      const result = launch(existing?.game_id)
      const write = db
        .prepare(
          `
        INSERT INTO live_room_launch_scope (game_id, generation, scope_key, resumable)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(game_id) DO UPDATE SET resumable = excluded.resumable
        WHERE generation = excluded.generation AND scope_key = excluded.scope_key
      `,
        )
        .run(
          result.game.gameId,
          generation,
          scopeKey,
          Number(result.game.canResumeFromLibrary),
        )
      if (Number(write.changes) !== 1) {
        throw new GameCreationRequestConflict()
      }
      if (requestKey) {
        db.prepare(
          `
          INSERT INTO live_room_launch_request (request_key, game_id)
          VALUES (?, ?) ON CONFLICT(request_key) DO NOTHING
        `,
        ).run(requestKey, result.game.gameId)
      }
      db.exec("COMMIT")
      return result
    } catch (error) {
      db.exec("ROLLBACK")
      throw error
    }
  } finally {
    db.close()
  }
}

export function updateRoomLaunchResumability(
  gameId: string,
  resumable: boolean,
): boolean {
  try {
    const routing = setup()
    if (!routing) {
      return true
    }
    try {
      routing.db
        .prepare(
          `
        UPDATE live_room_launch_scope SET resumable = ?
        WHERE game_id = ? AND generation = ?
      `,
        )
        .run(Number(resumable), gameId, routing.generation)
      return true
    } finally {
      routing.db.close()
    }
  } catch {
    console.error("Could not update the live room launch index")
    return false
  }
}

export function retireRoomLaunchOwnership(gameId: string): void {
  try {
    const routing = setup()
    if (routing) {
      try {
        routing.db
          .prepare(
            `
          DELETE FROM live_room_launch_scope
          WHERE game_id = ? AND generation = ?
        `,
          )
          .run(gameId, routing.generation)
      } finally {
        routing.db.close()
      }
    }
  } catch {
    console.error("Could not retire a live room launch from its index")
  }
}
