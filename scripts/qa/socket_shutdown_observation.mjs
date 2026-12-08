// Opt-in isolated QA observations. Never changes the original shutdown verdict.
import {
  chmodSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
  closeSync,
} from "node:fs"
import { createHash, randomUUID } from "node:crypto"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const MODULE_PATH = fileURLToPath(import.meta.url)
const MAX_BYTES = 16 * 1024
const MAX_EVENTS = 16
const SOURCE = /^[0-9a-f]{40}$/u
const RUN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u
const STAGES = [
  "signals-armed",
  "handler-enter",
  "registry-returned",
  "reconciliation-returned",
  "activity-returned",
  "io-close-returned",
  "server-close-returned",
  "before-exit",
]
const stamp = () => ({
  at: new Date().toISOString(),
  monotonicNs: process.hrtime.bigint().toString(),
})
const moduleDigest = () =>
  createHash("sha256").update(readFileSync(MODULE_PATH)).digest("hex")
const fail = (code) => {
  throw new Error(code)
}
const errorCode = (error) => {
  if (
    typeof error?.code === "string" &&
    /^[A-Z0-9_]{1,64}$/u.test(error.code)
  ) {
    return error.code
  }

  if (
    typeof error?.message === "string" &&
    /^[A-Z0-9_]{1,64}$/u.test(error.message)
  ) {
    return error.message
  }

  return "DIAGNOSTIC_IO_ERROR"
}

function privateDirectory(directory) {
  if (!isAbsolute(directory) || resolve(directory) !== directory) {
    fail("PRIVATE_ABSOLUTE_DIRECTORY_REQUIRED")
  }

  if (typeof constants.O_NOFOLLOW !== "number") {
    fail("NOFOLLOW_UNAVAILABLE")
  }

  let cursor = directory
  const ancestors = []

  while (dirname(cursor) !== cursor) {
    ancestors.push(cursor)
    cursor = dirname(cursor)
  }

  for (const path of ancestors.reverse()) {
    let info = undefined

    try {
      info = lstatSync(path)
    } catch (error) {
      if (error?.code !== "ENOENT" || path !== directory) {
        throw error
      }

      mkdirSync(path, { mode: 0o700 })
      chmodSync(path, 0o700)
      info = lstatSync(path)
    }

    if (!info.isDirectory() || info.isSymbolicLink()) {
      fail("PRIVATE_DIRECTORY_SYMLINK_OR_TYPE")
    }

    if (
      path === directory &&
      ((info.mode & 0o7777) !== 0o700 ||
        (process.getuid && info.uid !== process.getuid()))
    ) {
      fail("PRIVATE_DIRECTORY_OWNER_OR_MODE")
    }
  }
}

function privateFile(directory, name) {
  privateDirectory(directory)
  const fd = openSync(
    join(directory, name),
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    0o600,
  )

  try {
    const info = fstatSync(fd)

    if (!info.isFile() || (info.mode & 0o7777) !== 0o600) {
      fail("PRIVATE_FILE_TYPE_OR_MODE")
    }
  } catch (error) {
    try {
      closeSync(fd)
    } catch {
      // Preserve the original diagnostic failure.
    }

    throw error
  }

  return fd
}

function writeBounded(fd, text) {
  const data = Buffer.from(text)

  if (data.length > MAX_BYTES) {
    fail("DIAGNOSTIC_RECORD_TOO_LARGE")
  }

  let offset = 0
  for (let attempt = 0; attempt < 4 && offset < data.length; attempt += 1) {
    const written = writeSync(fd, data, offset, data.length - offset)

    if (written <= 0) {
      fail("DIAGNOSTIC_WRITE_NO_PROGRESS")
    }

    offset += written
  }

  if (offset !== data.length) {
    fail("DIAGNOSTIC_SHORT_WRITE")
  }
}

export function createFixtureShutdownObservation() {
  if (process.env.TQL_SHUTDOWN_OBSERVE !== "1") {
    return {
      mark() {
        /* Disabled diagnostics perform no I/O. */
      },
    }
  }

  let fd = undefined
  let sequence = 0
  let bytes = 0
  let disabled = false
  let identity = undefined

  try {
    if (
      process.env.NODE_ENV !== "test" ||
      process.env.TQL_LOAD_ISOLATED !== "1"
    ) {
      fail("ISOLATED_TEST_REQUIRED")
    }

    const directory = process.env.TQL_SHUTDOWN_DIRECTORY
    const sourceCommit = process.env.TQL_SHUTDOWN_SOURCE
    const runId = process.env.TQL_SHUTDOWN_RUN
    const parentPid = Number(process.env.TQL_SHUTDOWN_PARENT_PID)

    if (
      !directory ||
      !SOURCE.test(sourceCommit ?? "") ||
      !RUN.test(runId ?? "") ||
      !Number.isSafeInteger(parentPid) ||
      parentPid !== process.ppid
    ) {
      fail("DIAGNOSTIC_IDENTITY_REQUIRED")
    }

    identity = {
      schemaVersion: 1,
      runId,
      sourceCommit,
      observerModuleSha256: moduleDigest(),
      pid: process.pid,
      parentPid,
    }
    fd = privateFile(directory, "server.ndjson")
  } catch {
    // Missing ready/stage records are explicitly incomplete in the parser.
    // Diagnostic setup must never replace the application's original lifecycle.
    disabled = true
  }

  return {
    mark(stage) {
      if (disabled) {
        return
      }

      try {
        if (sequence >= STAGES.length || stage !== STAGES[sequence]) {
          fail("DIAGNOSTIC_STAGE_ORDER")
        }

        const line = `${JSON.stringify({
          ...identity,
          sequence,
          stage,
          ...stamp(),
        })}\n`
        bytes += Buffer.byteLength(line)

        if (bytes > MAX_BYTES) {
          fail("DIAGNOSTIC_FILE_TOO_LARGE")
        }

        writeBounded(fd, line)
        sequence += 1
      } catch (error) {
        disabled = true

        try {
          writeBounded(
            fd,
            `${JSON.stringify({
              ...identity,
              sequence,
              stage: "diagnostic-error",
              errorCode: errorCode(error),
              ...stamp(),
            })}\n`,
          )
        } catch {
          // A partial/missing line is not promoted to successful observation.
        }
      }
    },
  }
}

export function createDriverShutdownObservation({
  enabled,
  sourceCommit,
  outputDirectory,
}) {
  const runId = enabled ? randomUUID() : null
  const directory = join(outputDirectory, "shutdown-observation")
  const events = []
  const errors = []
  let childPid = null
  const record = (stage, fields = {}) => {
    if (!enabled) {
      return
    }

    if (events.length >= MAX_EVENTS) {
      if (!errors.includes("DRIVER_EVENT_LIMIT")) {
        errors.push("DRIVER_EVENT_LIMIT")
      }

      return
    }

    events.push({ sequence: events.length, stage, ...stamp(), ...fields })
  }

  return {
    environment: enabled
      ? {
          TQL_SHUTDOWN_OBSERVE: "1",
          TQL_SHUTDOWN_DIRECTORY: directory,
          TQL_SHUTDOWN_SOURCE: sourceCommit,
          TQL_SHUTDOWN_RUN: runId,
          TQL_SHUTDOWN_PARENT_PID: String(process.pid),
        }
      : {},
    bindChild(pid) {
      childPid = pid
      record("child-bound", { childPid: pid })
    },
    disconnectsBegin(socketEntries) {
      record("disconnect-loop-before", { socketEntries })
    },
    disconnectsEnd() {
      record("disconnect-loop-after")
    },
    signalRequested(signal) {
      record("signal-request", { signal })
    },
    signalSent(sent) {
      record("signal-send-result", { sent })
    },
    guardFired() {
      record("guard-fired")
    },
    guardSignalSent(sent) {
      record("guard-send-result", { sent })
    },
    childExited(code, signal) {
      record("child-exit", { code, signal })
    },
    writeAfterExit(child) {
      if (!enabled) {
        return { status: "DISABLED", diagnosticOnly: true }
      }

      // No diagnostic filesystem call is allowed before this exact boundary.
      if (
        !child ||
        !Number.isSafeInteger(childPid) ||
        child.pid !== childPid ||
        (child.exitCode === null && child.signalCode === null)
      ) {
        return {
          status: "INCOMPLETE",
          diagnosticOnly: true,
          errorCode: "CHILD_EXIT_NOT_OBSERVED",
        }
      }

      let fd = undefined
      let summary = undefined

      try {
        if (!SOURCE.test(sourceCommit) || !RUN.test(runId)) {
          fail("DIAGNOSTIC_IDENTITY_REQUIRED")
        }

        const result = {
          schemaVersion: 1,
          diagnosticOnly: true,
          sourceCommit,
          observerModuleSha256: moduleDigest(),
          runId,
          parentPid: process.pid,
          childPid,
          shutdownGuardMs: 5000,
          originalExit: { code: child.exitCode, signal: child.signalCode },
          events,
          errors,
        }
        fd = privateFile(directory, "driver.json")
        writeBounded(fd, `${JSON.stringify(result, null, 2)}\n`)
        summary = {
          status: "WRITTEN",
          diagnosticOnly: true,
          path: "shutdown-observation/driver.json",
        }
      } catch (error) {
        summary = {
          status: "ERROR",
          diagnosticOnly: true,
          errorCode: errorCode(error),
        }
      } finally {
        if (fd !== undefined) {
          try {
            closeSync(fd)
          } catch (error) {
            summary = {
              status: "ERROR",
              diagnosticOnly: true,
              errorCode: errorCode(error),
            }
          }
        }
      }

      return summary
    },
  }
}
