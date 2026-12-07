// Tiny synthetic process controls for the opt-in observer. No Tadazz load runs.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import { syncBuiltinESMExports } from "node:module"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  createDriverShutdownObservation,
  createFixtureShutdownObservation,
} from "./socket_shutdown_observation.mjs"

const script = fileURLToPath(import.meta.url)
const stages = [
  "signals-armed",
  "handler-enter",
  "registry-returned",
  "reconciliation-returned",
  "activity-returned",
  "io-close-returned",
  "server-close-returned",
  "before-exit",
]

function syntheticChild(mode) {
  const observation = createFixtureShutdownObservation()
  process.on("SIGTERM", () => {
    observation.mark("handler-enter")

    if (mode === "blocked-after-entry") {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000)
    }

    for (const stage of stages.slice(2)) {
      observation.mark(stage)
    }
    process.exit(0)
  })
  process.on("message", (message) => {
    if (message === "block-before-entry") {
      process.send({ type: "blocking-point" })
      // The callback cannot yield to a JS signal handler until this wait ends.
      // This is a deliberate test obstruction, not the application fanout.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000)
    }
  })
  observation.mark("signals-armed")
  process.send({ type: "ready" })
}

function waitMessage(child, expected) {
  return new Promise((resolve, reject) => {
    const finish = (error) => {
      clearTimeout(timer)
      child.off("message", onMessage)
      child.off("error", onError)
      child.off("exit", onExit)

      if (error) {
        reject(error)
      } else {
        resolve()
      }
    }
    const onMessage = (message) => {
      if (message?.type === expected) {
        finish()
      }
    }
    const onError = () => finish(new Error("SYNTHETIC_CHILD_START_FAILED"))
    const onExit = () =>
      finish(new Error("SYNTHETIC_CHILD_EXITED_BEFORE_READY"))
    const timer = setTimeout(
      () => finish(new Error("SYNTHETIC_CHILD_READY_TIMEOUT")),
      10000,
    )
    child.on("message", onMessage)
    child.once("error", onError)
    child.once("exit", onExit)
  })
}

function memoryOnlyControl(source, output) {
  const names = [
    "chmodSync",
    "fstatSync",
    "lstatSync",
    "mkdirSync",
    "openSync",
    "readFileSync",
    "writeSync",
    "closeSync",
  ]
  const saved = new Map(names.map((name) => [name, fs[name]]))
  const prior = process.env.TQL_SHUTDOWN_OBSERVE
  let calls = 0

  try {
    const forbiddenIo = () => {
      calls += 1
      throw new Error("PARENT_DIAGNOSTIC_IO_BEFORE_EXIT")
    }

    for (const name of names) {
      fs[name] = forbiddenIo
    }
    syncBuiltinESMExports()
    process.env.TQL_SHUTDOWN_OBSERVE = "0"
    createFixtureShutdownObservation().mark("signals-armed")
    const disabled = createDriverShutdownObservation({
      enabled: false,
      sourceCommit: source,
      outputDirectory: output,
    })
    assert.deepEqual(disabled.environment, {})
    assert.equal(disabled.writeAfterExit(undefined).status, "DISABLED")
    const enabled = createDriverShutdownObservation({
      enabled: true,
      sourceCommit: source,
      outputDirectory: output,
    })
    enabled.bindChild(12345)
    enabled.disconnectsBegin(0)
    enabled.disconnectsEnd()
    enabled.signalRequested("SIGTERM")
    enabled.signalSent(true)
    assert.deepEqual(
      enabled.writeAfterExit({
        pid: 12345,
        exitCode: null,
        signalCode: null,
      }),
      {
        status: "INCOMPLETE",
        diagnosticOnly: true,
        errorCode: "CHILD_EXIT_NOT_OBSERVED",
      },
    )
    assert.equal(calls, 0)
  } finally {
    for (const [name, value] of saved) {
      fs[name] = value
    }
    syncBuiltinESMExports()

    if (prior === undefined) {
      delete process.env.TQL_SHUTDOWN_OBSERVE
    } else {
      process.env.TQL_SHUTDOWN_OBSERVE = prior
    }
  }

  return { status: "PASS", diagnosticFilesystemCalls: calls, synthetic: true }
}

async function control(mode, source, output) {
  // The caller prepares these private empty directories before this program.
  // This parent performs no diagnostic filesystem operation before child exit.
  const directory = join(output, mode)
  const observation = createDriverShutdownObservation({
    enabled: true,
    sourceCommit: source,
    outputDirectory: directory,
  })
  const child = spawn(process.execPath, [script, "--synthetic-child", mode], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      TQL_LOAD_ISOLATED: "1",
      ...observation.environment,
    },
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  })
  observation.bindChild(child.pid)
  const exited = new Promise((resolve, reject) => {
    child.once("error", reject)
    child.once("exit", (code, signal) => {
      observation.childExited(code, signal)
      resolve({ code, signal })
    })
  })
  let timer = undefined

  try {
    await waitMessage(child, "ready")
    assert.equal(
      observation.writeAfterExit(child).errorCode,
      "CHILD_EXIT_NOT_OBSERVED",
    )

    if (mode === "blocked-before-entry") {
      const blocking = waitMessage(child, "blocking-point")
      child.send("block-before-entry")
      await blocking
    }

    observation.disconnectsBegin(0)
    observation.disconnectsEnd()
    observation.signalRequested("SIGTERM")
    const sent = child.kill("SIGTERM")
    timer = setTimeout(() => {
      observation.guardFired()
      const guardSent = child.kill("SIGKILL")
      observation.guardSignalSent(guardSent)
    }, 5000)
    observation.signalSent(sent)
    const actualExit = await exited
    clearTimeout(timer)
    const write = observation.writeAfterExit(child)
    assert.equal(write.status, "WRITTEN")
    const driver = join(directory, "shutdown-observation", "driver.json")
    const server = join(directory, "shutdown-observation", "server.ndjson")
    const driverValue = JSON.parse(fs.readFileSync(driver, "utf8"))
    const parsed = spawnSync(
      "python3",
      [
        fileURLToPath(
          new URL("./socket_shutdown_observation.py", import.meta.url),
        ),
        "--driver",
        driver,
        "--server",
        server,
        "--source-commit",
        source,
        "--observer-sha256",
        driverValue.observerModuleSha256,
        "--output",
        join(directory, "assessment.json"),
      ],
      { encoding: "utf8", timeout: 5000, maxBuffer: 65536 },
    )
    assert.equal(parsed.signal, null)
    const result = JSON.parse(parsed.stdout)
    assert.equal(result.originalAcceptanceOverridden, false)
    assert.equal(result.causalDiagnosisEstablished, false)

    if (mode === "normal") {
      assert.deepEqual(actualExit, { code: 0, signal: null })
      assert.equal(parsed.status, 0)
      assert.equal(result.status, "COLLECTED")
      assert.equal(result.handlerEntryObserved, true)
      assert.equal(result.lastObservedFixtureStage, "before-exit")
      assert.equal(result.guardFiringObserved, false)
    } else {
      assert.deepEqual(actualExit, { code: null, signal: "SIGKILL" })
      assert.equal(parsed.status, 1)
      assert.equal(result.status, "INCOMPLETE")
      assert.equal(result.guardFiringObserved, true)
      assert.equal(result.terminationObservation, "DRIVER_GUARD_SEND_RECORDED")
      assert.equal(result.handlerEntryObserved, mode === "blocked-after-entry")
      assert.equal(
        result.lastObservedFixtureStage,
        mode === "blocked-after-entry" ? "handler-enter" : "signals-armed",
      )
    }

    return {
      mode,
      status: "PASS",
      actualExit,
      assessmentStatus: result.status,
      handlerEntryObserved: result.handlerEntryObserved,
      lastObservedFixtureStage: result.lastObservedFixtureStage,
      originalAcceptanceOverridden: false,
      causalDiagnosisEstablished: false,
    }
  } finally {
    clearTimeout(timer)

    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL")
      await exited
    }
  }
}

if (process.argv[2] === "--synthetic-child") {
  syntheticChild(process.argv[3])
} else {
  const source = process.env.TQL_SHUTDOWN_SOURCE
  const output = process.env.TQL_SHUTDOWN_CONTROL_OUTPUT
  assert.match(source ?? "", /^[0-9a-f]{40}$/u)
  assert.ok(output?.startsWith("/"))
  const memory = memoryOnlyControl(source, output)
  const results = [
    await control("normal", source, output),
    await control("blocked-before-entry", source, output),
    await control("blocked-after-entry", source, output),
  ]

  const receipt = {
    schemaVersion: 1,
    syntheticQualificationOnly: true,
    sourceCommit: source,
    memoryOnlyControl: memory,
    results,
    originalBulkWorkloadRun: false,
    originalAcceptanceOverridden: false,
    causalDiagnosisEstablished: false,
    limits: [
      "The blocked event loop is deliberate; no application fanout cause is proved.",
      "Fixture stamps synchronously write small records and have nonzero overhead.",
    ],
  }
  fs.writeFileSync(
    join(output, "controls.json"),
    `${JSON.stringify(receipt, null, 2)}\n`,
    { flag: "wx", mode: 0o600 },
  )
  console.log(JSON.stringify(receipt))
}
