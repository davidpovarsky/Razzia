import { lstatSync } from "node:fs"
import { isAbsolute, resolve } from "node:path"
import { resolveConfigRoot } from "./config-scope"

export class ReleaseDrainingError extends Error {
  constructor() {
    super("release_draining")
  }
}

export const releaseDrainPath = () => {
  const path = process.env.TADAZZ_RELEASE_DRAIN_PATH

  if (path && !isAbsolute(path)) {
    throw new Error("TADAZZ_RELEASE_DRAIN_PATH must be absolute")
  }

  return path || resolve(resolveConfigRoot(), "tadazz-release-drain.json")
}

/** Shared across HTTP/Socket callers at the single synchronous creation boundary. */
export function roomAdmissionDraining(): boolean {
  try {
    lstatSync(releaseDrainPath())

    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ENOENT"
  }
}

export function assertRoomAdmission(): void {
  if (roomAdmissionDraining()) {
    throw new ReleaseDrainingError()
  }
}
