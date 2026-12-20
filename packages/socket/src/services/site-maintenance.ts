import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  realpathSync,
} from "node:fs"
import { dirname, isAbsolute, normalize } from "node:path"
import { DatabaseSync } from "node:sqlite"

export type SiteMaintenance =
  | { kind: "legacy" }
  | { kind: "follower" }
  | { kind: "owner"; databasePath: string }

/** A release generation must deliberately opt in to a shared maintenance role. */
export function resolveSiteMaintenance(
  environment: NodeJS.ProcessEnv = process.env,
): SiteMaintenance {
  const generation = environment.TADAZZ_RELEASE_GENERATION
  const role = environment.TADAZZ_RELEASE_MAINTENANCE_ROLE
  const databasePath = environment.TADAZZ_RELEASE_MAINTENANCE_DB

  if (!generation && !role && !databasePath) return { kind: "legacy" }
  if (generation && role === "follower") return { kind: "follower" }

  if (
    !generation ||
    role !== "owner" ||
    !databasePath ||
    !isAbsolute(databasePath) ||
    normalize(databasePath) !== databasePath
  ) {
    throw new Error(
      "A release generation needs a site maintenance role and an absolute owner lease path",
    )
  }

  return { kind: "owner", databasePath }
}

/**
 * This database contains no site data. Its open write transaction elects one
 * process across generations using the same protected filesystem mount.
 */
export function acquireSiteMaintenanceLease(databasePath: string): () => void {
  const parent = dirname(databasePath)
  if (realpathSync(parent) !== parent) {
    throw new Error("The site maintenance lease directory must be canonical")
  }

  const descriptor = openSync(
    databasePath,
    constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW,
    0o600,
  )
  try {
    const identity = fstatSync(descriptor)
    if (
      !identity.isFile() ||
      identity.nlink !== 1 ||
      (identity.mode & 0o077) !== 0
    ) {
      throw new Error(
        "The site maintenance lease must be a private regular file",
      )
    }
  } finally {
    closeSync(descriptor)
  }

  const database = new DatabaseSync(databasePath)
  try {
    database.exec("PRAGMA busy_timeout = 0; BEGIN IMMEDIATE")
  } catch (error) {
    database.close()
    throw new Error("Could not acquire the site maintenance lease", {
      cause: error,
    })
  }

  let released = false
  return () => {
    if (released) return
    released = true
    database.close()
  }
}
