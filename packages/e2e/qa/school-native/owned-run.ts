import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs"
import { isAbsolute, join, resolve } from "node:path"
import { record, text } from "./oracles"

export const SCHOOL_RUN_ENV = "TADAZZ_SCHOOL_NATIVE_RUN_ROOT"

function privateDirectory(path: string) {
  assert(
    isAbsolute(path) && resolve(path) === path && realpathSync(path) === path,
  )
  const stat = lstatSync(path)
  assert(stat.isDirectory() && !stat.isSymbolicLink())
  assert.equal(stat.mode & 0o777, 0o700)
  assert.equal(stat.uid, process.getuid?.())
}

export function readSchoolRun() {
  const root = text(process.env[SCHOOL_RUN_ENV])
  privateDirectory(root)
  const ownerFile = join(root, "school-native-owner.json")
  const stat = lstatSync(ownerFile)
  assert(
    stat.isFile() && !stat.isSymbolicLink() && stat.uid === process.getuid?.(),
  )
  assert.equal(stat.mode & 0o777, 0o600)
  const owner = record(JSON.parse(readFileSync(ownerFile, "utf8")))
  assert.equal(owner.root, root)
  assert.equal(owner.kind, "school-native-game-socket-v1")
  assert.equal(owner.nonce, process.env.TADAZZ_SCHOOL_NATIVE_NONCE)
  assert.match(text(owner.nonce), /^[0-9a-f-]{36}$/u)
  const config = join(root, "config")
  const evidence = join(root, "evidence")
  privateDirectory(config)
  privateDirectory(evidence)

  return { root, config, evidence, nonce: text(owner.nonce) }
}

// The outer qualified runner supplies a fresh private root and owns final
// removal only after Playwright's actual server groups have exited. Neither
// config import nor global teardown deletes a shared or still-live config.
export function prepareSchoolRun() {
  if (process.env.TEST_WORKER_INDEX !== undefined) {
    return readSchoolRun()
  }

  const root = text(process.env[SCHOOL_RUN_ENV])
  privateDirectory(root)
  const nonce = randomUUID()
  process.env.TADAZZ_SCHOOL_NATIVE_NONCE = nonce
  writeFileSync(
    join(root, "school-native-owner.json"),
    JSON.stringify({
      kind: "school-native-game-socket-v1",
      root,
      nonce,
      createdByPid: process.pid,
      createdAt: new Date().toISOString(),
      originalSharedConfigTouched: false,
    }),
    { mode: 0o600, flag: "wx" },
  )
  const config = join(root, "config")
  const evidence = join(root, "evidence")
  mkdirSync(config, { mode: 0o700 })
  mkdirSync(evidence, { mode: 0o700 })
  mkdirSync(join(config, "quizz"), { mode: 0o700 })
  mkdirSync(join(config, "media"), { mode: 0o700 })
  mkdirSync(join(config, "extensions"), { mode: 0o700 })
  mkdirSync(join(config, "extensions", "quizzes"), { mode: 0o700 })

  return readSchoolRun()
}

export function writePrivateJson(path: string, value: unknown) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, {
    mode: 0o600,
    flag: "wx",
  })
}
