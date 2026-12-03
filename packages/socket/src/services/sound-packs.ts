import { createHash } from "node:crypto"
import fs from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { DatabaseSync } from "node:sqlite"
import {
  CLASSIC_SOUND_PACK,
  soundPackSchema,
  ownedMediaPath,
  type CardMediaReference,
  type SoundPack,
} from "@razzia/extensions/core"
import { accountsEnabled, activeAccount } from "./account-scope"
import { resolveConfigFile, resolveConfigRoot } from "./config-scope"
import { listMedia } from "./media"
import { readInstalledThemeMedia } from "./theme-installation"

export const MAX_SAVED_SOUND_PACKS = 100

export const MAX_SOUND_PACK_BYTES = 128 * 1024

export class SoundPackError extends Error {
  readonly status: 400 | 403 | 409 | 413 | 500

  constructor(message: string, status: 400 | 403 | 409 | 413 | 500) {
    super(message)
    this.name = "SoundPackError"
    this.status = status
  }
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([key, child]) => [key, canonical(child)]),
    )
  }

  return value
}

export function soundPackDigest(pack: SoundPack): string {
  return createHash("sha256")
    .update(JSON.stringify(canonical(pack)))
    .digest("hex")
}

/** Scope is supplied by requireManager; callers cannot select another owner. */
function libraryPath(create: boolean): string | null {
  if (accountsEnabled() && !activeAccount()) {
    throw new SoundPackError("sound-pack-account-required", 403)
  }

  const root = resolveConfigRoot()
  const file = resolveConfigFile("extensions/sound-packs.sqlite")
  const segments = relative(root, dirname(file)).split(sep)

  if (segments.some((part) => part === "..")) {
    throw new SoundPackError("invalid-sound-pack-storage", 500)
  }

  let current = root
  for (const segment of ["", ...segments]) {
    current = segment ? join(current, segment) : current
    const stat = fs.lstatSync(current, { throwIfNoEntry: false })

    if (!stat) {
      if (!create) {
        return null
      }

      fs.mkdirSync(current, { mode: 0o700 })
    } else if (!stat.isDirectory()) {
      throw new SoundPackError("invalid-sound-pack-storage", 500)
    }
  }

  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const stat = fs.lstatSync(file + suffix, { throwIfNoEntry: false })

    if (stat && (!stat.isFile() || stat.nlink !== 1)) {
      throw new SoundPackError("invalid-sound-pack-storage", 500)
    }
  }

  return !create && !fs.existsSync(file) ? null : file
}

function openLibrary(create: boolean): DatabaseSync | null {
  const file = libraryPath(create)

  if (!file) {
    return null
  }

  const db = new DatabaseSync(file, { readOnly: !create, timeout: 3000 })

  if (create) {
    try {
      if (process.platform !== "win32") {
        fs.chmodSync(file, 0o600)
      }

      db.exec(`
        PRAGMA synchronous=FULL;
        CREATE TABLE IF NOT EXISTS sound_packs (
          id TEXT PRIMARY KEY,
          document TEXT NOT NULL,
          digest TEXT NOT NULL
        );
      `)
    } catch (error) {
      db.close()
      throw error
    }
  }

  return db
}

function storedPack(row: Record<string, unknown>): SoundPack {
  const pack = soundPackSchema.parse(JSON.parse(String(row.document)))

  if (
    pack.id !== row.id ||
    pack.id === CLASSIC_SOUND_PACK.id ||
    soundPackDigest(pack) !== row.digest
  ) {
    throw new SoundPackError("invalid-sound-pack-storage", 500)
  }

  return pack
}

/** Upload and installed-theme recordings keep their existing tenant boundary. */
function validateOwnedAudio(pack: SoundPack): void {
  const references = [
    ...Object.values(pack.cues ?? {}),
    ...Object.values(pack.soundtrack ?? {}),
    ...Object.values(pack.effects ?? {}),
  ]
    .flatMap((setting) => (setting.url ? [setting.url] : []))
    .filter((url) => url.startsWith("/media/"))
  const uploaded = new Set(
    listMedia()
      .filter((item) => item.type === "audio")
      .map((item) => item.url),
  )
  const owner = activeAccount()

  for (const reference of new Set(references)) {
    const path = ownedMediaPath(reference)

    if (path && uploaded.has(path)) {
      continue
    }

    const name = path?.slice("/media/".length)
    const installed =
      owner && name && /^(theme_|pkg_)/u.test(name)
        ? readInstalledThemeMedia(owner, name)
        : null

    if (installed?.asset.kind !== "audio") {
      throw new SoundPackError("sound-pack-audio-unavailable", 400)
    }
  }
}

export function listSoundPacks(): {
  packs: SoundPack[]
  digests: Record<string, string>
} {
  const db = openLibrary(false)
  let saved: SoundPack[] = []

  try {
    if (db) {
      const rows = db
        .prepare("SELECT id, document, digest FROM sound_packs ORDER BY id")
        .all()
      saved = rows.map(storedPack)
    }
  } finally {
    db?.close()
  }

  const packs = [structuredClone(CLASSIC_SOUND_PACK), ...saved]

  return {
    packs,
    digests: Object.fromEntries(
      packs.map((pack) => [pack.id, soundPackDigest(pack)]),
    ),
  }
}

/** Saved library recordings remain protected even before a game selects the pack. */
export function findSoundPackMediaReferences(
  mediaNameOrUrl: string,
): CardMediaReference[] {
  const target = ownedMediaPath(
    mediaNameOrUrl.startsWith("/media/")
      ? mediaNameOrUrl
      : `/media/${mediaNameOrUrl}`,
  )

  if (!target) {
    return []
  }

  const references: CardMediaReference[] = []
  for (const pack of listSoundPacks().packs) {
    const groups: Array<
      [string, Record<string, { url?: string } | undefined> | undefined]
    > = [
      ["cues", pack.cues],
      ["soundtrack", pack.soundtrack],
      ["effects", pack.effects],
    ]
    for (const [group, settings] of groups) {
      for (const [key, setting] of Object.entries(settings ?? {})) {
        if (setting?.url && ownedMediaPath(setting.url) === target) {
          references.push({
            quizId: `sound-pack:${pack.id}`,
            quizTitle: pack.name,
            cardId: `${group}.${key}`,
            cardKind: "global",
            cardLabel: `${pack.name} · ${key}`,
            field: "show.soundPack",
            url: setting.url,
            mediaName: target.slice("/media/".length),
          })
        }
      }
    }
  }

  return references
}

/** SQLite transaction + digest compare prevents lost updates, including separate processes. */
export function saveSoundPack(
  input: unknown,
  expectedDigest?: string,
): { pack: SoundPack; digest: string } {
  const pack = soundPackSchema.parse(input)

  if (pack.id === CLASSIC_SOUND_PACK.id) {
    throw new SoundPackError("sound-pack-built-in-read-only", 409)
  }

  const document = JSON.stringify(pack)

  if (Buffer.byteLength(document, "utf8") > MAX_SOUND_PACK_BYTES) {
    throw new SoundPackError("sound-pack-too-large", 413)
  }

  validateOwnedAudio(pack)
  const digest = soundPackDigest(pack)
  const db = openLibrary(true)

  if (!db) {
    throw new SoundPackError("sound-pack-storage-unavailable", 500)
  }

  try {
    db.exec("BEGIN IMMEDIATE")

    try {
      const current = db
        .prepare("SELECT id, document, digest FROM sound_packs WHERE id = ?")
        .get(pack.id)

      if (current) {
        storedPack(current)

        if (current.digest !== digest && current.digest !== expectedDigest) {
          throw new SoundPackError("sound-pack-conflict", 409)
        }
      } else {
        if (expectedDigest !== undefined) {
          throw new SoundPackError("sound-pack-conflict", 409)
        }

        const row = db
          .prepare("SELECT count(*) AS count FROM sound_packs")
          .get()

        if (Number(row?.count ?? 0) >= MAX_SAVED_SOUND_PACKS) {
          throw new SoundPackError("sound-pack-library-full", 409)
        }
      }

      db.prepare(
        "INSERT INTO sound_packs (id, document, digest) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET document = excluded.document, digest = excluded.digest",
      ).run(pack.id, document, digest)
      db.exec("COMMIT")
    } catch (error) {
      db.exec("ROLLBACK")
      throw error
    }

    return { pack, digest }
  } finally {
    db.close()
  }
}
