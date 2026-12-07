// Opt-in isolated QA only. Never changes the application's shutdown verdict.
// Wall spans include probe bookkeeping; completed file writes are reported apart.
// There is no timer, IPC, signal hook, or diagnostic parent I/O in this module.
import { createHash } from "node:crypto"
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  writeSync,
} from "node:fs"
import { createRequire } from "node:module"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const PROFILE = "tql-disconnect-attribution-df020f03-v1"

export const LIMITS = Object.freeze({
  records: 64,
  recordBytes: 4096,
  bytes: 262144,
  depth: 16,
  disconnectBatch: 32,
  writeAttempts: 4,
})

export const LABELS = Object.freeze([
  "native-disconnect",
  "registry-manager",
  "registry-player",
  "game-disconnect",
  "public-broadcast",
  "public-snapshot",
  "adapter-broadcast",
  "adapter-encode",
  "roster-reconcile",
  "activity-participant",
  "activity-enqueue",
  "activity-drain",
  "sqlite-begin",
  "sqlite-commit",
  "sqlite-rollback",
  "manager-close",
])

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const MODULE = fileURLToPath(import.meta.url)
const HEX = /^[0-9a-f]{64}$/u
const SOURCE = /^[0-9a-f]{40}$/u
const RUN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u
const defineOriginalProperty = Object.defineProperty
const ownDescriptor = Object.getOwnPropertyDescriptor
const deleteOriginalProperty = Reflect.deleteProperty
const applyOriginal = Reflect.apply
const FUNCTION_TEXT = Function.prototype.toString
const DESCRIPTOR_KEYS = [
  "value",
  "writable",
  "get",
  "set",
  "enumerable",
  "configurable",
]
const SOURCE_PINS = Object.freeze({
  "packages/socket/src/handlers/game.ts":
    "bb4462434cd4b08d4b497d444393ca776c5bf2c760b9d1cc292dba3c0a40ebf0",
  "packages/socket/src/services/game/index.ts":
    "cbd402410f15f8e5468d329c6bab1724bcef6d88335fd05e4727b9daa207489e",
  "packages/socket/src/services/registry.ts":
    "b3a05a1458fea796292d9a4073e24ac4e343845b62461b12c028a05a9f4afdae",
  "extensions/src/server/game/session.ts":
    "d2b3250a868a5f67cfdaf184b2129cccf7ea52191dc0a08282eb220ee4561209",
  "extensions/src/server/game/audience.ts":
    "1f6cb65fd06e9279916f1bfd9a27306af92ed90292f097086c29d228e0e54faa",
  "extensions/src/server/game/roster/index.ts":
    "35398ba123aa3f996a82fc0881c6c5dedf408b172c078701f926f55c8c89ba64",
  "extensions/src/server/game/roster/presence.ts":
    "3c18ab2a1862539123ed2bab458e95764fa53f0f8fabe058554e101ff9237cc3",
  "packages/socket/src/services/activity-runtime.ts":
    "f0bba6ff6dbaa5cc680ed9f5e4b8515b5a8087db5a3f0c389f69fb8ce40df9cc",
  "packages/socket/src/services/activity-store.ts":
    "8001eb498e6b08158d8b337076b043cb643c4d1306315374e7816b21303cb103",
  "scripts/qa/socket_shutdown_observation.mjs":
    "aedff524ff0a3dd40ca7d96a15fbdee5e6655859ba51cfb9bc18578389f2454b",
})
const DEPENDENCY_PINS = Object.freeze({
  socket: "1399d46576c8c9624976d275f2b6f5027ebe9fdc29d36b2c52072315fcfb6093",
  namespace: "233b32d805aa5829bd3c1c57d3d2c0c24d1acfa7873782b931250c0ee6fc2614",
  adapter: "03fdfacaed9bc8dc86afaca8d163f02de9e6d3ca9d88cecf00abe37870f41690",
  parser: "165fc15d1a6b0aca0b9bd9634f326feb17732a8c2cd98a9beb2a9cbfacc47596",
  client: "a16344be016268121d072219c829be32120c54054b4e68f19d4edb981258c1b4",
  engine: "3b5898b6e2baa3d7d9cad6250aef7191071f0541756f2a5d42f43f9a2424113b",
  loader: "17e2a92c5f1f70065b01c65d5ee9ac260839d4fc0ea78fdbb4db7b1155ccd32f",
})
const sha = (value) => createHash("sha256").update(value).digest("hex")

export const PIN_PROFILE_SHA256 = sha(
  JSON.stringify([SOURCE_PINS, DEPENDENCY_PINS]),
)

const fail = (code) => {
  throw new Error(code)
}
const safeCode = (error) => {
  try {
    const message = ownDescriptor(error, "message")?.value

    return typeof message === "string" &&
      /^[A-Z][A-Z0-9_]{0,63}$/u.test(message)
      ? message
      : "DIAGNOSTIC_ERROR"
  } catch {
    return "DIAGNOSTIC_ERROR"
  }
}

function equalDescriptor(left, right) {
  if (!left || !right) {
    return left === right
  }

  return DESCRIPTOR_KEYS.every(
    (key) =>
      Object.hasOwn(left, key) === Object.hasOwn(right, key) &&
      Object.is(left[key], right[key]),
  )
}

function resolvedDescriptor(owner, key) {
  let current = owner

  for (let depth = 0; current && depth < LIMITS.depth; depth += 1) {
    const descriptor = ownDescriptor(current, key)

    if (descriptor) {
      return descriptor
    }

    current = Object.getPrototypeOf(current)
  }

  fail("TARGET_DESCRIPTOR_MISSING")
}

function targetSpecs(targets) {
  return [
    ["native-disconnect", targets.Socket?.prototype, "_onclose"],
    [
      "registry-manager",
      targets.Registry?.prototype,
      "getGameByManagerSocketId",
    ],
    ["registry-player", targets.Registry?.prototype, "getGameByPlayerSocketId"],
    ["game-disconnect", targets.Game?.prototype, "setPlayerDisconnected"],
    ["public-broadcast", targets.Game?.prototype, "broadcastExtensionState"],
    [
      "public-snapshot",
      targets.ExtensionGameSession?.prototype,
      "getStateSnapshot",
    ],
    ["adapter-broadcast", targets.adapter, "broadcast"],
    ["adapter-encode", targets.adapter, "_encode"],
    ["roster-reconcile", targets.GameRoster?.prototype, "reconcilePresence"],
    [
      "activity-participant",
      targets.Game?.prototype,
      "recordActivityParticipant",
    ],
    ["activity-enqueue", targets.ActivityStore?.prototype, "enqueue"],
    ["activity-drain", targets.ActivityStore?.prototype, "drain"],
    ["sqlite-command", targets.DatabaseSync?.prototype, "exec"],
    ["manager-close", targets.Game?.prototype, "setManagerDisconnected"],
  ].map(([label, owner, key]) => ({ label, owner, key }))
}

// Inspection has no app calls and serializes hashes/descriptor flags only.
// Its externally reviewed digest must be supplied before installing wrappers.
export function inspectAttributionTargets(targets) {
  return inspectSpecs(targetSpecs(targets))
}

export function inspectSpecs(specs) {
  const seen = new Map()
  const rows = []
  const bindings = []

  for (const spec of specs) {
    const { owner, key, label } = spec

    if (
      !owner ||
      (typeof owner !== "object" && typeof owner !== "function") ||
      typeof key !== "string" ||
      (!LABELS.includes(label) && label !== "sqlite-command")
    ) {
      fail("TARGET_INVALID")
    }

    const keys = seen.get(owner) ?? new Set()

    if (keys.has(key)) {
      fail("TARGET_DUPLICATE")
    }

    keys.add(key)
    seen.set(owner, keys)
    const own = ownDescriptor(owner, key)
    const descriptor = resolvedDescriptor(owner, key)

    if (
      !Object.hasOwn(descriptor, "value") ||
      typeof descriptor.value !== "function" ||
      descriptor.writable !== true ||
      descriptor.configurable !== true ||
      (!own && !Object.isExtensible(owner))
    ) {
      fail("TARGET_DESCRIPTOR_UNSUPPORTED")
    }

    const original = descriptor.value
    const row = {
      label,
      key,
      own: Boolean(own),
      writable: descriptor.writable,
      enumerable: descriptor.enumerable,
      configurable: descriptor.configurable,
      name: original.name,
      arity: original.length,
      methodSha256: sha(applyOriginal(FUNCTION_TEXT, original, [])),
    }

    rows.push(row)
    bindings.push({ ...spec, own, descriptor, original })
  }

  const runtime = {
    node: process.versions.node,
    sqlite: process.versions.sqlite ?? null,
  }

  return {
    sha256: sha(JSON.stringify({ runtime, rows })),
    runtime,
    rows,
    bindings,
  }
}

// All descriptors are checked before the first replacement. A failing define
// is included in rollback, even if a Proxy mutated its target before throwing.
export function installAtomicBindings(bindings, wrap) {
  const attempted = []
  let restored = false
  const restore = () => {
    let exact = true

    for (const binding of [...attempted].reverse()) {
      try {
        if (binding.own) {
          defineOriginalProperty(binding.owner, binding.key, binding.own)
        } else if (!deleteOriginalProperty(binding.owner, binding.key)) {
          exact = false
        }

        if (
          !equalDescriptor(
            ownDescriptor(binding.owner, binding.key),
            binding.own,
          )
        ) {
          exact = false
        }
      } catch {
        exact = false
      }
    }

    restored = exact

    return exact
  }

  try {
    for (const binding of bindings) {
      if (
        !equalDescriptor(
          ownDescriptor(binding.owner, binding.key),
          binding.own,
        ) ||
        !equalDescriptor(
          resolvedDescriptor(binding.owner, binding.key),
          binding.descriptor,
        )
      ) {
        fail("TARGET_CHANGED_DURING_SETUP")
      }

      const wrapper = wrap(binding)
      defineOriginalProperty(wrapper, "name", {
        value: binding.original.name,
        configurable: true,
      })
      defineOriginalProperty(wrapper, "length", {
        value: binding.original.length,
        configurable: true,
      })
      attempted.push(binding)
      defineOriginalProperty(binding.owner, binding.key, {
        ...binding.descriptor,
        value: wrapper,
      })

      if (ownDescriptor(binding.owner, binding.key)?.value !== wrapper) {
        fail("TARGET_INSTALL_NOT_EXACT")
      }
    }
  } catch (error) {
    const exact = restore()
    const failure = new Error(
      exact ? safeCode(error) : "SETUP_ROLLBACK_INCOMPLETE",
    )

    failure.restored = exact
    failure.restore = restore
    throw failure
  }

  return {
    restore,
    get restored() {
      return restored
    },
  }
}

function privateDirectory(directory) {
  if (!isAbsolute(directory) || resolve(directory) !== directory) {
    fail("PRIVATE_ABSOLUTE_DIRECTORY_REQUIRED")
  }

  if (
    typeof constants.O_NOFOLLOW !== "number" ||
    typeof process.getuid !== "function"
  ) {
    fail("PRIVATE_FILE_SUPPORT_REQUIRED")
  }

  let cursor = directory
  const ancestors = []

  while (dirname(cursor) !== cursor) {
    ancestors.push(cursor)
    cursor = dirname(cursor)
  }

  for (const path of ancestors.reverse()) {
    const info = lstatSync(path)

    if (!info.isDirectory() || info.isSymbolicLink()) {
      fail("PRIVATE_DIRECTORY_TYPE")
    }

    if (
      path === directory &&
      ((info.mode & 0o7777) !== 0o700 || info.uid !== process.getuid())
    ) {
      fail("PRIVATE_DIRECTORY_OWNER_OR_MODE")
    }
  }
}

function existingObservation(directory) {
  privateDirectory(directory)
  const info = lstatSync(join(directory, "server.ndjson"))

  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    info.nlink !== 1 ||
    info.uid !== process.getuid() ||
    (info.mode & 0o7777) !== 0o600 ||
    info.size !== 0
  ) {
    fail("FRESH_ORIGINAL_OBSERVER_REQUIRED")
  }
}

export function createPrivateAttributionSink(directory) {
  privateDirectory(directory)
  const fd = openSync(
    join(directory, "disconnect-attribution.ndjson"),
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    0o600,
  )
  let closed = false

  try {
    const info = fstatSync(fd)

    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      (info.mode & 0o7777) !== 0o600 ||
      info.uid !== process.getuid()
    ) {
      fail("PRIVATE_FILE_TYPE_OR_MODE")
    }
  } catch (error) {
    closeSync(fd)
    throw error
  }

  return {
    write(data) {
      let offset = 0

      for (
        let attempt = 0;
        attempt < LIMITS.writeAttempts && offset < data.length;
        attempt += 1
      ) {
        const written = writeSync(fd, data, offset, data.length - offset)

        if (!Number.isSafeInteger(written) || written <= 0) {
          fail("DIAGNOSTIC_WRITE_NO_PROGRESS")
        }

        offset += written
      }

      if (offset !== data.length) {
        fail("DIAGNOSTIC_SHORT_WRITE")
      }
    },
    close() {
      if (!closed) {
        closed = true
        closeSync(fd)
      }
    },
  }
}

function validatePins() {
  for (const [path, expected] of Object.entries(SOURCE_PINS)) {
    if (sha(readFileSync(join(ROOT, path))) !== expected) {
      fail("SOURCE_HASH_MISMATCH")
    }
  }

  const requireSocket = createRequire(
    join(ROOT, "packages/socket/package.json"),
  )
  const socketEntry = requireSocket.resolve("socket.io")
  const requireIo = createRequire(socketEntry)
  const requireExtension = createRequire(join(ROOT, "extensions/package.json"))
  const paths = {
    socket: join(dirname(socketEntry), "socket.js"),
    namespace: join(dirname(socketEntry), "namespace.js"),
    adapter: join(
      dirname(requireIo.resolve("socket.io-adapter")),
      "in-memory-adapter.js",
    ),
    parser: requireIo.resolve("socket.io-parser"),
    client: join(dirname(socketEntry), "client.js"),
    engine: join(dirname(requireIo.resolve("engine.io")), "socket.js"),
    loader: requireExtension.resolve("tsx"),
  }

  for (const [key, expected] of Object.entries(DEPENDENCY_PINS)) {
    if (sha(readFileSync(realpathSync(paths[key]))) !== expected) {
      fail("DEPENDENCY_HASH_MISMATCH")
    }
  }

  return requireSocket("socket.io").Socket
}

const nowResources = () => {
  const cpu = process.cpuUsage()

  return {
    cpuMicros: [cpu.user, cpu.system],
    rssBytes: process.memoryUsage.rss(),
  }
}

// Exported for deterministic controls. The fixture uses only the real clock,
// resource reader and private file sink; no injected test hooks are read from env.
export function createSpanCollector({
  identity,
  sink,
  clock = () => process.hrtime.bigint(),
  utc = () => new Date().toISOString(),
  resources = nowResources,
  onDisable = () => true,
}) {
  const rows = LABELS.map(() => ({
    entered: 0,
    returned: 0,
    threw: 0,
    inclusive: 0n,
    exclusive: 0n,
    max: 0n,
  }))
  const stack = []
  let enabled = true
  let errorCode = null
  let restored = null
  let managerCallsCompleted = 0
  let completedDisconnectCallbacks = 0
  let activityDepth = 0
  let pendingTrigger = 0
  let sequence = 0
  let bytes = 0
  let previousRecordSha256 = null
  let writeCount = 0
  let writeNs = 0n
  let maxWriteNs = 0n
  let finalized = false

  const disable = (code) => {
    if (!enabled) {
      return
    }

    enabled = false
    errorCode = code

    try {
      restored = onDisable() === true
    } catch {
      restored = false
    }

    try {
      sink.close()
    } catch {
      // No diagnostic cleanup failure may replace the original return/throw.
    }
  }
  const snapshot = () => ({
    enabled,
    errorCode,
    restored,
    finalized,
    sequence,
    bytes,
    completedDisconnectCallbacks,
    managerCallsCompleted,
    openLabels: stack.map((frame) => frame.index),
    rows: rows.map((row) => [
      row.entered,
      row.returned,
      row.threw,
      row.inclusive.toString(),
      row.exclusive.toString(),
      row.max.toString(),
    ]),
    completedWrites: [writeCount, writeNs.toString(), maxWriteNs.toString()],
  })
  const checkpoint = (stage, triggerMask = 0) => {
    if (!enabled) {
      return false
    }

    try {
      if (sequence >= LIMITS.records) {
        fail("RECORD_CAP")
      }

      const began = clock()
      const current = snapshot()
      const usage = resources()
      const record = {
        schemaVersion: 1,
        profile: PROFILE,
        ...identity,
        sequence,
        stage,
        triggerMask,
        at: utc(),
        monotonicNs: began.toString(),
        priorRecordSha256: previousRecordSha256,
        completedDisconnectCallbacks,
        managerCallsCompleted,
        rows: current.rows,
        openLabels: current.openLabels,
        completedWrites: current.completedWrites,
        cpuMicros: usage.cpuMicros,
        rssBytes: usage.rssBytes,
        errorCode,
      }
      const data = Buffer.from(`${JSON.stringify(record)}\n`)

      if (
        data.length > LIMITS.recordBytes ||
        bytes + data.length > LIMITS.bytes
      ) {
        fail("BYTE_CAP")
      }

      sink.write(data)
      const digest = sha(data)
      const duration = clock() - began

      if (duration < 0n) {
        fail("CLOCK_ORDER")
      }

      previousRecordSha256 = digest
      bytes += data.length
      sequence += 1
      writeCount += 1
      writeNs += duration
      maxWriteNs = duration > maxWriteNs ? duration : maxWriteNs

      return true
    } catch (error) {
      disable(safeCode(error))

      return false
    }
  }
  const selectIndex = (label, args) => {
    if (label === "native-disconnect" || label === "activity-drain") {
      return LABELS.indexOf(label)
    }

    if (!stack.length) {
      return -1
    }

    if (label === "public-snapshot" && args[0] !== "player") {
      return -1
    }

    if (label === "sqlite-command") {
      if (!activityDepth) {
        return -1
      }

      if (args[0] === "BEGIN IMMEDIATE") {
        return 12
      }

      if (args[0] === "COMMIT") {
        return 13
      }

      if (args[0] === "ROLLBACK") {
        return 14
      }

      return -1
    }

    return LABELS.indexOf(label)
  }
  const begin = (label, args) => {
    if (!enabled) {
      return null
    }

    try {
      const index = selectIndex(label, args)

      if (index < 0) {
        return null
      }

      if (stack.length >= LIMITS.depth) {
        fail("STACK_CAP")
      }

      const frame = { index, start: clock(), child: 0n }
      rows[index].entered += 1
      stack.push(frame)

      if (index === 10 || index === 11) {
        activityDepth += 1
      }

      return frame
    } catch (error) {
      disable(safeCode(error))

      return null
    }
  }
  const end = (frame, threw) => {
    if (!frame || !enabled) {
      return
    }

    try {
      if (stack.at(-1) !== frame) {
        fail("STACK_ORDER")
      }

      const duration = clock() - frame.start

      if (duration < frame.child || duration < 0n) {
        fail("SPAN_DURATION")
      }

      stack.pop()
      const row = rows[frame.index]
      row[threw ? "threw" : "returned"] += 1
      row.inclusive += duration
      row.exclusive += duration - frame.child
      row.max = duration > row.max ? duration : row.max

      if (stack.length) {
        stack.at(-1).child += duration
      }

      if (frame.index === 10 || frame.index === 11) {
        activityDepth -= 1
      }

      if (frame.index === 15) {
        managerCallsCompleted += 1
        pendingTrigger |= 2
      }

      if (frame.index === 0) {
        completedDisconnectCallbacks += 1

        if (completedDisconnectCallbacks % LIMITS.disconnectBatch === 0) {
          pendingTrigger |= 1
        }
      }

      if (frame.index === 11 && managerCallsCompleted > 0) {
        pendingTrigger |= 4
      }

      // Manager/drain checkpoints are deferred to the outer span boundary.
      // No checkpoint file write is included in any completed method span.
      if (!stack.length && pendingTrigger) {
        const trigger = pendingTrigger
        pendingTrigger = 0
        checkpoint("checkpoint", trigger)
      }
    } catch (error) {
      disable(safeCode(error))
    }
  }

  return {
    wrap(binding) {
      return function observedInvocation(...args) {
        const frame = begin(binding.label, args)
        let threw = true

        try {
          const result = applyOriginal(binding.original, this, args)
          threw = false

          return result
        } finally {
          // End catches its own errors and cannot replace the original error.
          end(frame, threw)
        }
      }
    },
    ready() {
      return checkpoint("ready")
    },
    finish(exitCode) {
      if (finalized || !enabled) {
        return false
      }

      finalized = true

      if (exitCode !== 0 || stack.length || activityDepth) {
        disable(exitCode !== 0 ? "NONZERO_EXIT" : "UNFINISHED_SPAN")

        return false
      }

      const recorded = checkpoint("final")
      disable(
        recorded
          ? "NORMAL_FINAL_RECORDED"
          : (errorCode ?? "FINAL_WRITE_FAILED"),
      )

      return recorded
    },
    disable,
    snapshot,
  }
}

function disabledResult(
  code = null,
  targetProfileSha256 = null,
  restored = true,
) {
  return Object.freeze({
    status: code ? "INCOMPLETE" : "DISABLED",
    errorCode: code,
    targetProfileSha256,
    uninstall: () => ({ restored }),
  })
}

export function installFixtureDisconnectAttribution(targets) {
  if (process.env.TQL_DISCONNECT_ATTRIBUTION !== "1") {
    return disabledResult()
  }

  let binding = null
  let collector = null
  let sink = null
  let exitListener = null
  let targetProfileSha256 = null
  const uninstall = () => {
    let exact = true

    if (exitListener) {
      try {
        process.removeListener("exit", exitListener)
        exitListener = null
      } catch {
        exact = false
      }
    }

    try {
      return (binding ? binding.restore() : true) && exact
    } catch {
      return false
    }
  }

  try {
    if (
      process.env.NODE_ENV !== "test" ||
      process.env.TQL_LOAD_ISOLATED !== "1" ||
      process.env.TQL_SHUTDOWN_OBSERVE !== "1"
    ) {
      fail("ISOLATED_ORIGINAL_OBSERVATION_REQUIRED")
    }

    const directory = process.env.TQL_SHUTDOWN_DIRECTORY
    const sourceCommit = process.env.TQL_SHUTDOWN_SOURCE
    const runId = process.env.TQL_SHUTDOWN_RUN
    const parentPid = Number(process.env.TQL_SHUTDOWN_PARENT_PID)
    const expectedModule = process.env.TQL_DISCONNECT_ATTRIBUTION_MODULE_SHA256
    const expectedFixture =
      process.env.TQL_DISCONNECT_ATTRIBUTION_FIXTURE_SHA256
    const expectedTargets =
      process.env.TQL_DISCONNECT_ATTRIBUTION_TARGETS_SHA256

    if (
      !directory ||
      !SOURCE.test(sourceCommit ?? "") ||
      !RUN.test(runId ?? "") ||
      !Number.isSafeInteger(parentPid) ||
      parentPid !== process.ppid ||
      !HEX.test(expectedModule ?? "") ||
      !HEX.test(expectedFixture ?? "") ||
      !HEX.test(expectedTargets ?? "")
    ) {
      fail("EXACT_DIAGNOSTIC_IDENTITY_REQUIRED")
    }

    existingObservation(directory)
    const collectorSha256 = sha(readFileSync(MODULE))
    const fixtureSha256 = sha(
      readFileSync(join(ROOT, "extensions/qa/site-fixture-server.ts")),
    )

    if (
      collectorSha256 !== expectedModule ||
      fixtureSha256 !== expectedFixture
    ) {
      fail("COLLECTOR_OR_FIXTURE_HASH_MISMATCH")
    }

    const Socket = validatePins()

    if (Object.hasOwn(targets, "Socket")) {
      fail("EXTERNAL_SOCKET_TARGET_NOT_ALLOWED")
    }

    const inspected = inspectAttributionTargets({ ...targets, Socket })
    targetProfileSha256 = inspected.sha256

    if (targetProfileSha256 !== expectedTargets) {
      fail("TARGET_PROFILE_HASH_MISMATCH")
    }

    const identity = {
      sourceCommit,
      runId,
      pid: process.pid,
      parentPid,
      collectorSha256,
      fixtureSha256,
      targetProfileSha256,
      pinProfileSha256: PIN_PROFILE_SHA256,
    }
    sink = createPrivateAttributionSink(directory)
    collector = createSpanCollector({ identity, sink, onDisable: uninstall })
    binding = installAtomicBindings(inspected.bindings, (item) =>
      collector.wrap(item),
    )
    exitListener = (code) => collector.finish(code)
    process.on("exit", exitListener)

    if (!collector.ready()) {
      fail("READY_WRITE_FAILED")
    }

    return Object.freeze({
      status: "INSTALLED",
      errorCode: null,
      targetProfileSha256,
      uninstall() {
        collector.disable("EXPLICIT_UNINSTALL")

        return { restored: collector.snapshot().restored === true }
      },
    })
  } catch (error) {
    if (!binding && typeof error?.restore === "function") {
      binding = { restore: error.restore }
    }

    const exact = uninstall()

    if (collector) {
      collector.disable("SETUP_FAILED")
    } else if (sink) {
      try {
        sink.close()
      } catch {
        // Keep setup failure distinct from application behavior.
      }
    }

    return disabledResult(
      exact ? safeCode(error) : "SETUP_ROLLBACK_INCOMPLETE",
      targetProfileSha256,
      exact,
    )
  }
}
