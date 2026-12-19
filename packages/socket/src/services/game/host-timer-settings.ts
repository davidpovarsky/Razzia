import { createHash, randomUUID } from "node:crypto"
import {
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { dirname } from "node:path"
import { gameSettingsValidator } from "@razzia/common/validators/game"
import { z } from "zod"
import { withAccountSync } from "../account-scope"
import { resolveConfigFile } from "../config-scope"

const hostTimerSettingsSchema = gameSettingsValidator
  .pick({ endOnAllAnswered: true, answerTimerSeconds: true })
  .extend({ authoredEndOnAllAnswered: z.boolean().optional() })

type HostTimerSettings = z.infer<typeof hostTimerSettingsSchema>

export interface HostTimerIdentity {
  accountId: string
  hostId: string
  quizId: string
}

function settingsFile({ accountId, hostId, quizId }: HostTimerIdentity) {
  const key = createHash("sha256")
    .update(JSON.stringify([hostId, quizId]))
    .digest("hex")
  return withAccountSync(accountId, () =>
    resolveConfigFile(`host-timers/${key}.json`),
  )
}

function readSettings(file: string): HostTimerSettings {
  try {
    const parsed = hostTimerSettingsSchema.safeParse(
      JSON.parse(readFileSync(file, "utf8")),
    )
    return parsed.success ? parsed.data : {}
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {}
    }
    console.warn("Could not read saved host timer settings", error)
    return {}
  }
}

export function readHostTimerSettings(identity: HostTimerIdentity) {
  return readSettings(settingsFile(identity))
}

export function writeHostTimerSettings(
  identity: HostTimerIdentity,
  patch: HostTimerSettings,
) {
  const file = settingsFile(identity)
  const next = { ...readSettings(file), ...patch }
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${randomUUID()}.tmp`
  let created = false
  try {
    writeFileSync(temporary, JSON.stringify(next), {
      flag: "wx",
      mode: 0o600,
      flush: true,
    })
    created = true
    renameSync(temporary, file)
    created = false
  } finally {
    if (created) {
      unlinkSync(temporary)
    }
  }
}
