// Bounded QA qualification only. Do not run beside any load/browser measurement.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  chmodSync,
  lstatSync,
  rmSync,
  symlinkSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import {
  LIMITS,
  PIN_PROFILE_SHA256,
  RECIPIENT_FIELDS,
  RECIPIENT_GROUPS,
  createPrivateAttributionSink,
  createSpanCollector,
  inspectAttributionTargets,
  inspectSpecs,
  installAtomicBindings,
  installFixtureDisconnectAttribution,
} from "./socket_disconnect_attribution.mjs"

const moduleUrl = new URL(
  "./socket_disconnect_attribution.mjs",
  import.meta.url,
).href
const identity = {
  sourceCommit: "a".repeat(40),
  runId: "11111111-1111-4111-8111-111111111111",
  pid: 101,
  parentPid: 100,
  collectorSha256: "b".repeat(64),
  fixtureSha256: "c".repeat(64),
  targetProfileSha256: "d".repeat(64),
  pinProfileSha256: PIN_PROFILE_SHA256,
}

function rig(specs, options = {}) {
  let time = 0n
  const chunks = []
  const before = specs.map(({ owner, key }) =>
    Object.getOwnPropertyDescriptor(owner, key),
  )
  let installation = undefined
  let closes = 0
  const collector = createSpanCollector({
    identity,
    clock: () => time,
    resources:
      options.resources ?? (() => ({ cpuMicros: [0, 0], rssBytes: 1 })),
    utc: () => "2026-12-07T00:00:00.000Z",
    sink: {
      write(data) {
        if (options.failWrite) {
          options.failWrite(chunks.length)
        }

        chunks.push(Buffer.from(data))
        time += 7n
      },
      close() {
        closes += 1
      },
    },
    onDisable: () => installation.restore(),
  })
  const profile = inspectSpecs(specs)
  installation = installAtomicBindings(profile.bindings, (binding) =>
    collector.wrap(binding),
  )

  return {
    collector,
    ready: () => collector.ready(),
    advance: (ns) => {
      time += BigInt(ns)
    },
    records: () => chunks.map((data) => JSON.parse(data.toString("utf8"))),
    raw: () => Buffer.concat(chunks),
    get closes() {
      return closes
    },
    restored() {
      for (const [index, { owner, key }] of specs.entries()) {
        assert.deepEqual(
          Object.getOwnPropertyDescriptor(owner, key),
          before[index],
        )
      }
    },
  }
}

const spec = (owner, key, label) => ({ owner, key, label })

function recipientRig(
  exercise,
  adapter = {
    _encode(packet) {
      return packet
    },
    apply(options, callback) {
      for (const values of options.values) {
        const returned = Reflect.apply(callback, options.receiver, values)
        assert.equal(returned, options.callbackReturn)
      }

      return options.returned
    },
    broadcast(packet, options) {
      this._encode(packet)

      return this.apply(options, options.callback)
    },
  },
) {
  const root = {
    close() {
      return exercise(adapter)
    },
  }
  const probe = rig([
    spec(root, "close", "native-disconnect"),
    spec(adapter, "broadcast", "adapter-broadcast"),
    spec(adapter, "_encode", "adapter-encode"),
    spec(adapter, "apply", "adapter-apply"),
  ])

  return { ...probe, close: () => root.close(), adapter }
}

const recipientCounts = (probe) =>
  Object.fromEntries(
    RECIPIENT_GROUPS.map((group, index) => [
      group,
      Object.fromEntries(
        RECIPIENT_FIELDS.map((field, position) => [
          field,
          probe.records().at(-1).recipientRows[index][position],
        ]),
      ),
    ]),
  )

async function nativeProfile() {
  // Caller supplies the existing isolated fixture environment and tsx loader.
  // No listen/client/Game construction occurs. The Game import starts a Registry
  // timer; this profile releases only that timer after descriptor inspection.
  const root = resolve(fileURLToPath(new URL("../..", import.meta.url)))
  assert.equal(process.env.NODE_ENV, "test")
  assert.equal(process.env.TQL_LOAD_ISOLATED, "1")
  assert.equal(
    resolve(process.env.CONFIG_PATH ?? ""),
    join(root, "packages/e2e/.config"),
  )
  const requireSocket = createRequire(
    new URL("../../packages/socket/package.json", import.meta.url),
  )
  const { Socket, Server } = requireSocket("socket.io")
  const [{ DatabaseSync }, game, registry, session, roster, activity] =
    await Promise.all([
      import("node:sqlite"),
      import("../../packages/socket/src/services/game/index.ts"),
      import("../../packages/socket/src/services/registry.ts"),
      import("../../extensions/src/server/game/session.ts"),
      import("../../extensions/src/server/game/roster/index.ts"),
      import("../../packages/socket/src/services/activity-store.ts"),
    ])

  try {
    const io = new Server()
    const profile = inspectAttributionTargets({
      Socket,
      Registry: registry.default,
      Game: game.default,
      ExtensionGameSession: session.ExtensionGameSession,
      GameRoster: roster.GameRoster,
      ActivityStore: activity.ActivityStore,
      DatabaseSync,
      adapter: io.sockets.adapter,
    })
    // No HTTP/Engine.IO transport was attached; there is no connection to close.
    process.stdout.write(
      `${JSON.stringify({
        kind: "source-bound-target-profile-only",
        pinProfileSha256: PIN_PROFILE_SHA256,
        targetProfileSha256: profile.sha256,
        runtime: profile.runtime,
        methods: profile.rows,
        listened: false,
        clients: 0,
      })}\n`,
    )
  } finally {
    // Release the referenced interval created by the imported Game singleton.
    registry.default.getInstance().stopCleanupTask()
  }
}

if (process.argv.includes("--native-profile")) {
  await nativeProfile()
} else {
  test("disabled opt-in leaves target identity untouched and does not inspect targets", () => {
    const previous = process.env.TQL_DISCONNECT_ATTRIBUTION
    delete process.env.TQL_DISCONNECT_ATTRIBUTION

    try {
      const target = new Proxy(
        {},
        {
          get() {
            throw new Error("must not inspect")
          },
        },
      )
      assert.equal(
        installFixtureDisconnectAttribution(target).status,
        "DISABLED",
      )
    } finally {
      if (previous === undefined) {
        delete process.env.TQL_DISCONNECT_ATTRIBUTION
      } else {
        process.env.TQL_DISCONNECT_ATTRIBUTION = previous
      }
    }
  })

  test("fixture installer rejects an externally supplied Socket before wrapping", () => {
    const directory = mkdtempSync(
      join(tmpdir(), "tql-attribution-constructor-"),
    )
    chmodSync(directory, 0o700)
    writeFileSync(join(directory, "server.ndjson"), "", { mode: 0o600 })
    const digest = (path) =>
      createHash("sha256").update(readFileSync(path)).digest("hex")
    const requireSocket = createRequire(
      new URL("../../packages/socket/package.json", import.meta.url),
    )
    const { Socket } = requireSocket("socket.io")
    const before = Object.getOwnPropertyDescriptor(Socket.prototype, "_onclose")
    const environment = {
      NODE_ENV: "test",
      TQL_LOAD_ISOLATED: "1",
      TQL_SHUTDOWN_OBSERVE: "1",
      TQL_SHUTDOWN_DIRECTORY: directory,
      TQL_SHUTDOWN_SOURCE: identity.sourceCommit,
      TQL_SHUTDOWN_RUN: identity.runId,
      TQL_SHUTDOWN_PARENT_PID: String(process.ppid),
      TQL_DISCONNECT_ATTRIBUTION: "1",
      TQL_DISCONNECT_ATTRIBUTION_MODULE_SHA256: digest(
        fileURLToPath(moduleUrl),
      ),
      TQL_DISCONNECT_ATTRIBUTION_FIXTURE_SHA256: digest(
        fileURLToPath(
          new URL(
            "../../extensions/qa/site-fixture-server.ts",
            import.meta.url,
          ),
        ),
      ),
      TQL_DISCONNECT_ATTRIBUTION_TARGETS_SHA256: "0".repeat(64),
    }
    const previous = Object.fromEntries(
      Object.keys(environment).map((key) => [key, process.env[key]]),
    )

    try {
      Object.assign(process.env, environment)
      const result = installFixtureDisconnectAttribution({ Socket })
      assert.equal(result.status, "INCOMPLETE")
      assert.equal(result.errorCode, "EXTERNAL_SOCKET_TARGET_NOT_ALLOWED")
      assert.equal(result.uninstall().restored, true)
      assert.deepEqual(
        Object.getOwnPropertyDescriptor(Socket.prototype, "_onclose"),
        before,
      )
      assert.equal(
        existsSync(join(directory, "disconnect-attribution.ndjson")),
        false,
      )
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[key]
        } else {
          process.env[key] = value
        }
      }

      rmSync(directory, { recursive: true })
    }
  })

  test("preserves this, argument references, exact returned object and promise identity", () => {
    const first = {}
    const second = {}
    const returned = Promise.resolve({})
    const object = {
      calls: 0,
      close(a, b) {
        assert.equal(this, object)
        assert.equal(a, first)
        assert.equal(b, second)
        this.calls += 1

        return returned
      },
    }
    const probe = rig([spec(object, "close", "native-disconnect")])
    assert.equal(probe.ready(), true)
    assert.equal(object.close(first, second), returned)
    assert.equal(object.calls, 1)
    assert.equal(probe.collector.finish(0), true)
    probe.restored()
    assert.deepEqual(probe.records().at(-1).rows[0].slice(0, 3), [1, 1, 0])
  })

  test("preserves exact thrown object even when diagnostic checkpoint fails", () => {
    const thrown = { synthetic: true }
    const object = {
      close() {
        throw thrown
      },
    }
    let resources = 0
    const probe = rig([spec(object, "close", "native-disconnect")], {
      resources() {
        resources += 1

        if (resources > 1) {
          throw new Error("untrusted private diagnostic text")
        }

        return { cpuMicros: [0, 0], rssBytes: 1 }
      },
    })
    assert.equal(probe.ready(), true)

    for (let index = 0; index < 32; index += 1) {
      assert.throws(
        () => object.close(),
        (error) => error === thrown,
      )
    }

    assert.equal(probe.collector.snapshot().enabled, false)
    assert.equal(probe.collector.snapshot().errorCode, "DIAGNOSTIC_ERROR")
    probe.restored()
    assert.equal(probe.raw().includes(Buffer.from("untrusted private")), false)
  })

  test("late setup failure restores exact own and inherited descriptors", () => {
    const prototype = {
      inherited() {
        return 1
      },
    }
    const underlying = Object.create(prototype)
    Object.defineProperty(underlying, "last", {
      value() {
        return 2
      },
      writable: true,
      configurable: true,
      enumerable: false,
    })
    const before = Object.getOwnPropertyDescriptors(underlying)
    let failOnce = true
    const target = new Proxy(underlying, {
      defineProperty(owner, key, descriptor) {
        Reflect.defineProperty(owner, key, descriptor)

        if (key === "last" && failOnce) {
          failOnce = false
          throw new Error("CONTROL_SETUP_FAILURE")
        }

        return true
      },
    })
    const inspected = inspectSpecs([
      spec(target, "inherited", "registry-manager"),
      spec(target, "last", "registry-player"),
    ])
    assert.throws(
      () =>
        installAtomicBindings(
          inspected.bindings,
          ({ original }) =>
            function transparentControl(...args) {
              return Reflect.apply(original, this, args)
            },
        ),
      (error) => error.restored === true,
    )
    assert.deepEqual(Object.getOwnPropertyDescriptors(underlying), before)
    assert.equal(Object.hasOwn(underlying, "inherited"), false)
    assert.equal(underlying.inherited, prototype.inherited)
  })

  test("successful uninstall removes only its inherited shadow and restores exact flags", () => {
    const prototype = {
      close() {
        return 7
      },
    }
    const object = Object.create(prototype)
    Object.defineProperty(object, "unrelated", {
      value: "same",
      enumerable: false,
    })
    const original = Object.getOwnPropertyDescriptors(object)
    const probe = rig([spec(object, "close", "native-disconnect")])
    assert.equal(probe.ready(), true)
    assert.equal(Object.hasOwn(object, "close"), true)
    assert.equal(object.close(), 7)
    probe.collector.disable("CONTROL_UNINSTALL")
    assert.deepEqual(Object.getOwnPropertyDescriptors(object), original)
    assert.equal(object.close, prototype.close)
  })

  test("prevalidation rejects a later readonly target before any replacement", () => {
    const object = {
      first() {
        return 1
      },
    }
    Object.defineProperty(object, "last", {
      value() {
        return 2
      },
      writable: false,
    })
    const before = Object.getOwnPropertyDescriptors(object)
    assert.throws(
      () =>
        inspectSpecs([
          spec(object, "first", "registry-manager"),
          spec(object, "last", "registry-player"),
        ]),
      /TARGET_DESCRIPTOR_UNSUPPORTED/u,
    )
    assert.deepEqual(Object.getOwnPropertyDescriptors(object), before)
  })

  test("ready write failure rolls back every wrapper and preserves original behavior", () => {
    const object = {
      close() {
        return 8
      },
    }
    const probe = rig([spec(object, "close", "native-disconnect")], {
      failWrite() {
        throw new Error("CONTROL_WRITE_FAILURE")
      },
    })
    assert.equal(probe.ready(), false)
    assert.equal(probe.collector.snapshot().restored, true)
    assert.equal(probe.closes, 1)
    probe.restored()
    assert.equal(object.close(), 8)
    assert.equal(probe.raw().length, 0)
  })

  test("nested spans use exclusive time once and classify only literal Activity SQL", () => {
    let probe = undefined
    const calls = []
    const object = {
      sql(value) {
        calls.push(value)
        probe.advance(5)

        return value
      },
      enqueue() {
        probe.advance(3)
        object.sql("BEGIN IMMEDIATE")
        object.sql("COMMIT")
        object.sql("SELECT synthetic")
      },
      lookup() {
        probe.advance(11)
      },
      close() {
        probe.advance(2)
        object.lookup()
        object.enqueue()
        probe.advance(7)
      },
    }
    probe = rig([
      spec(object, "close", "native-disconnect"),
      spec(object, "lookup", "registry-player"),
      spec(object, "enqueue", "activity-enqueue"),
      spec(object, "sql", "sqlite-command"),
    ])
    assert.equal(probe.ready(), true)
    // Outside Activity: unchanged call, deliberately unmeasured.
    object.sql("ROLLBACK")
    object.close()
    assert.equal(probe.collector.finish(0), true)
    const { rows } = probe.records().at(-1)
    assert.equal(rows[0][3], "38")
    assert.equal(rows[0][4], "9")
    assert.equal(rows[2][3], "11")
    assert.equal(rows[10][3], "18")
    assert.equal(rows[10][4], "8")
    assert.deepEqual(rows[12].slice(0, 3), [1, 1, 0])
    assert.deepEqual(rows[13].slice(0, 3), [1, 1, 0])
    assert.deepEqual(rows[14].slice(0, 3), [0, 0, 0])
    assert.equal(
      rows.reduce((total, row) => total + BigInt(row[4]), 0n),
      38n,
    )
    assert.deepEqual(calls, [
      "ROLLBACK",
      "BEGIN IMMEDIATE",
      "COMMIT",
      "SELECT synthetic",
    ])
    assert.equal(probe.raw().includes(Buffer.from("SELECT synthetic")), false)
    probe.restored()
  })

  test("recipient v2 counts actual callbacks and preserves receiver, argument and return identities", () => {
    const receiver = {}
    const first = { syntheticPrivateIdentity: "never-serialize-recipient" }
    const second = {}
    const returned = Promise.resolve({})
    const callbackReturn = Promise.resolve({})
    const seen = []
    const options = {
      receiver,
      values: [
        [first, second],
        [second, first],
      ],
      callbackReturn,
      returned,
      callback(a, b) {
        assert.equal(this, receiver)
        seen.push([a, b])

        return callbackReturn
      },
    }
    const packet = { data: ["game:totalPlayers", first] }
    const probe = recipientRig((adapter) => adapter.broadcast(packet, options))
    assert.equal(probe.ready(), true)
    assert.equal(probe.close(), returned)
    assert.deepEqual(seen, [
      [first, second],
      [second, first],
    ])
    assert.equal(probe.collector.finish(0), true)
    assert.deepEqual(recipientCounts(probe)["game:totalPlayers"], {
      broadcastEntered: 1,
      broadcastReturned: 1,
      broadcastThrew: 0,
      encodeEntered: 1,
      encodeReturned: 1,
      encodeThrew: 0,
      applyEntered: 1,
      applyReturned: 1,
      applyThrew: 0,
      recipientEntered: 2,
      recipientReturned: 2,
      recipientThrew: 0,
      zeroVisitBroadcastReturned: 0,
      positiveVisitBroadcastReturned: 1,
      noApplyBroadcastReturned: 0,
      callbackWrapperAllocations: 1,
      maxRecipientsPerBroadcast: 2,
    })
    assert.equal(
      probe.raw().includes(Buffer.from("never-serialize-recipient")),
      false,
    )
    probe.restored()
  })

  test("recipient v2 separates encoded empty unions and does not execute packet getters", () => {
    let read = 0
    const getterPacket = {
      get data() {
        read += 1
        throw new Error("DIAGNOSTIC_MUST_NOT_READ_GETTER")
      },
    }
    const options = {
      values: [],
      callback() {
        /* Empty-union callback is not invoked. */
      },
      returned: 7,
    }
    const probe = recipientRig((adapter) => {
      adapter.broadcast({ data: ["extensions:state", {}] }, options)

      return adapter.broadcast(getterPacket, options)
    })
    assert.equal(probe.ready(), true)
    assert.equal(probe.close(), 7)
    assert.equal(probe.collector.finish(0), true)
    assert.equal(read, 0)
    for (const group of ["extensions:state", "other-broadcast"]) {
      const counts = recipientCounts(probe)[group]
      assert.equal(counts.encodeReturned, 1)
      assert.equal(counts.applyReturned, 1)
      assert.equal(counts.zeroVisitBroadcastReturned, 1)
      assert.equal(counts.recipientEntered, 0)
    }
    probe.restored()
  })

  test("recipient v2 preserves exact callback exceptions and records thrown calls without success", () => {
    const error = { privateSynthetic: "callback-exception-not-retained" }
    const probe = recipientRig((adapter) =>
      adapter.broadcast(
        { data: ["extensions:state", {}] },
        {
          values: [[{}]],
          callback() {
            throw error
          },
        },
      ),
    )
    assert.equal(probe.ready(), true)
    assert.throws(
      () => probe.close(),
      (thrown) => thrown === error,
    )
    assert.equal(probe.collector.finish(0), true)
    const counts = recipientCounts(probe)["extensions:state"]
    assert.equal(counts.broadcastThrew, 1)
    assert.equal(counts.applyThrew, 1)
    assert.equal(counts.recipientThrew, 1)
    assert.equal(counts.zeroVisitBroadcastReturned, 0)
    assert.equal(counts.positiveVisitBroadcastReturned, 0)
    assert.equal(
      probe.raw().includes(Buffer.from("callback-exception-not-retained")),
      false,
    )
    probe.restored()
  })

  test("recipient v2 assigns nested broadcasts to their own event without double counting", () => {
    let nested = false
    const empty = {
      values: [],
      callback() {
        /* Empty-union callback is not invoked. */
      },
      returned: 3,
    }
    const probe = recipientRig((adapter) =>
      adapter.broadcast(
        { data: ["game:totalPlayers"] },
        {
          values: [[{}]],
          callback() {
            assert.equal(nested, false)
            nested = true
            adapter.broadcast({ data: ["extensions:state"] }, empty)
          },
        },
      ),
    )
    assert.equal(probe.ready(), true)
    probe.close()
    assert.equal(probe.collector.finish(0), true)
    const counts = recipientCounts(probe)
    assert.equal(counts["game:totalPlayers"].recipientEntered, 1)
    assert.equal(counts["game:totalPlayers"].positiveVisitBroadcastReturned, 1)
    assert.equal(counts["extensions:state"].recipientEntered, 0)
    assert.equal(counts["extensions:state"].zeroVisitBroadcastReturned, 1)
    probe.restored()
  })

  test("recipient v2 leaves an out-of-context callback object unchanged and uncounted", () => {
    const callback = () => 12
    const options = { values: [] }
    const adapter = {
      _encode() {
        /* Synthetic adapter has no encoding work. */
      },
      broadcast() {
        /* Out-of-context test does not broadcast. */
      },
      apply(actual, actualCallback) {
        assert.equal(actual, options)
        assert.equal(actualCallback, callback)

        return 19
      },
    }
    const probe = recipientRig(() => undefined, adapter)
    assert.equal(probe.ready(), true)
    assert.equal(adapter.apply(options, callback), 19)
    assert.equal(probe.records().length, 1)
    assert.equal(probe.collector.finish(0), true)
    assert.ok(
      probe
        .records()
        .at(-1)
        .recipientRows.every((row) => row.every((n) => n === 0)),
    )
    probe.restored()
  })

  test("recipient v2 rejects a late callback diagnostically while preserving its original result", () => {
    let saved = undefined
    const callback = () => 23
    const adapter = {
      _encode() {
        /* Synthetic adapter has no encoding work. */
      },
      broadcast(packet, options) {
        return this.apply(options, callback)
      },
      apply(_options, actualCallback) {
        saved = actualCallback

        return 11
      },
    }
    const probe = recipientRig(
      (value) => value.broadcast({ data: ["game:totalPlayers"] }, {}),
      adapter,
    )
    assert.equal(probe.ready(), true)
    assert.equal(probe.close(), 11)
    assert.equal(saved(), 23)
    assert.equal(probe.collector.snapshot().errorCode, "LATE_ADAPTER_CALLBACK")
    assert.equal(probe.collector.finish(0), false)
    probe.restored()
  })

  test("recipient v2 actual installed adapter deduplicates unions and skips missing namespace sockets", () => {
    const requireSocket = createRequire(
      new URL("../../packages/socket/package.json", import.meta.url),
    )
    const { Server } = requireSocket("socket.io")
    const io = new Server()
    const { adapter } = io.sockets
    const writes = [0, 0, 0]
    for (const [index, id] of [
      "synthetic-a",
      "synthetic-b",
      "synthetic-outsider",
    ].entries()) {
      io.sockets.sockets.set(id, {
        id,
        notifyOutgoingListeners() {
          /* Synthetic recipient has no listeners. */
        },
        client: {
          writeToEngine() {
            writes[index] += 1
          },
        },
      })
    }
    adapter.addAll("synthetic-a", new Set(["union-a", "union-b"]))
    adapter.addAll("synthetic-b", new Set(["union-b"]))
    adapter.addAll("synthetic-missing-socket", new Set(["union-b"]))
    const probe = recipientRig(() => {
      io.to(["union-a", "union-b", "absent-room"]).emit("game:totalPlayers", 2)
      io.to(["union-a", "union-b"]).emit("extensions:state", {
        synthetic: true,
      })
      io.to(["absent-room"]).emit("game:totalPlayers", 0)
    }, adapter)

    try {
      assert.equal(probe.ready(), true)
      probe.close()
      assert.equal(probe.collector.finish(0), true)
      assert.deepEqual(writes, [2, 2, 0])
      const counts = recipientCounts(probe)
      assert.equal(counts["game:totalPlayers"].broadcastReturned, 2)
      assert.equal(counts["game:totalPlayers"].encodeReturned, 2)
      assert.equal(counts["game:totalPlayers"].recipientEntered, 2)
      assert.equal(counts["game:totalPlayers"].zeroVisitBroadcastReturned, 1)
      assert.equal(counts["extensions:state"].recipientEntered, 2)
      const fault = structuredClone(counts)
      fault["game:totalPlayers"].recipientEntered = 3
      assert.throws(
        () => assert.equal(fault["game:totalPlayers"].recipientEntered, 2),
        assert.AssertionError,
      )
      probe.restored()
    } finally {
      probe.collector.disable("CONTROL_CLEANUP")
      io.sockets.sockets.clear()
      adapter.rooms.clear()
      adapter.sids.clear()
    }
  })

  test("actual known delayed span is attributed to its label and a relabel fault is rejected", () => {
    const object = {
      enqueue() {
        const until = process.hrtime.bigint() + 2_000_000n

        while (process.hrtime.bigint() < until) {
          // Bounded synthetic 2ms delay, not an application/load measurement.
        }
      },
      close() {
        object.enqueue()
      },
    }
    const chunks = []
    let installation = undefined
    const collector = createSpanCollector({
      identity,
      sink: {
        write(data) {
          chunks.push(Buffer.from(data))
        },
        close() {
          // The memory sink owns no file descriptor.
        },
      },
      onDisable: () => installation.restore(),
    })
    const inspected = inspectSpecs([
      spec(object, "close", "native-disconnect"),
      spec(object, "enqueue", "activity-enqueue"),
    ])
    installation = installAtomicBindings(inspected.bindings, (entry) =>
      collector.wrap(entry),
    )
    assert.equal(collector.ready(), true)
    object.close()
    assert.equal(collector.finish(0), true)
    const { rows } = JSON.parse(chunks.at(-1).toString("utf8"))
    const knownOracle = (value) => {
      assert.equal(value[10][0], 1)
      assert.equal(value[2][0], 0)
      assert.ok(BigInt(value[10][3]) >= 2_000_000n)
    }
    knownOracle(rows)
    const fault = structuredClone(rows)
    const [registryRow, activityRow] = [fault[2], fault[10]]
    fault[2] = activityRow
    fault[10] = registryRow
    assert.throws(() => knownOracle(fault), assert.AssertionError)
  })

  test("manager and drain checkpoints wait for the completed outer native callback", () => {
    let probe = undefined
    const object = {
      manager() {
        probe.advance(2)
      },
      drain() {
        probe.advance(3)
      },
      close() {
        object.manager()
        assert.equal(probe.records().length, 1)
        object.drain()
        assert.equal(probe.records().length, 1)
      },
    }
    probe = rig([
      spec(object, "close", "native-disconnect"),
      spec(object, "manager", "manager-close"),
      spec(object, "drain", "activity-drain"),
    ])
    assert.equal(probe.ready(), true)
    object.close()
    const checkpoint = probe.records().at(-1)
    assert.equal(checkpoint.stage, "checkpoint")
    assert.equal(checkpoint.triggerMask, 6)
    assert.deepEqual(checkpoint.openLabels, [])
    assert.equal(checkpoint.completedDisconnectCallbacks, 1)
    assert.equal(checkpoint.managerCallsCompleted, 1)
    assert.equal(probe.collector.finish(0), true)
    probe.restored()
  })

  test("write duration belongs to the following checkpoint and final write remains unreported", () => {
    const object = {
      close() {
        return 1
      },
    }
    const probe = rig([spec(object, "close", "native-disconnect")])
    assert.equal(probe.ready(), true)

    for (let index = 0; index < 32; index += 1) {
      object.close()
    }

    assert.equal(probe.collector.finish(0), true)
    const records = probe.records()
    assert.deepEqual(
      records.map((record) => record.completedWrites),
      [
        [0, "0", "0"],
        [1, "7", "7"],
        [2, "14", "7"],
      ],
    )
    assert.equal(probe.collector.snapshot().completedWrites[1], "21")
    assert.equal(records.at(-1).completedWrites[1], "14")
  })

  test("record cap disables and restores without dropping an original operation", () => {
    const object = {
      calls: 0,
      manager() {
        // A synthetic marker performs no application operation.
      },
      close() {
        this.calls += 1
        this.manager()

        return this.calls
      },
    }
    const probe = rig([
      spec(object, "close", "native-disconnect"),
      spec(object, "manager", "manager-close"),
    ])
    assert.equal(probe.ready(), true)

    for (let index = 1; index <= LIMITS.records + 2; index += 1) {
      assert.equal(object.close(), index)
    }

    assert.equal(probe.records().length, LIMITS.records)
    assert.equal(probe.collector.snapshot().errorCode, "RECORD_CAP")
    assert.equal(probe.collector.finish(0), false)
    assert.equal(
      probe.records().some((record) => record.stage === "final"),
      false,
    )
    probe.restored()
  })

  test("depth cap and nonzero exit cannot manufacture final completeness", () => {
    const object = {
      close(depth) {
        return depth ? this.close(depth - 1) : 42
      },
    }
    const probe = rig([spec(object, "close", "native-disconnect")])
    assert.equal(probe.ready(), true)
    assert.equal(object.close(LIMITS.depth + 2), 42)
    assert.equal(probe.collector.snapshot().errorCode, "STACK_CAP")
    assert.equal(probe.collector.finish(0), false)
    probe.restored()
    const second = rig([spec(object, "close", "native-disconnect")])
    assert.equal(second.ready(), true)
    assert.equal(second.collector.finish(2), false)
    assert.equal(
      second.records().some((record) => record.stage === "final"),
      false,
    )
    second.restored()
  })

  test("oversized ready record disables before any application call", () => {
    const object = {
      close() {
        return 9
      },
    }
    let installation = undefined
    let writes = 0
    const collector = createSpanCollector({
      identity: { ...identity, fixtureSha256: "x".repeat(LIMITS.recordBytes) },
      sink: {
        write() {
          writes += 1
        },
        close() {
          // The memory sink owns no file descriptor.
        },
      },
      onDisable: () => installation.restore(),
    })
    const inspected = inspectSpecs([spec(object, "close", "native-disconnect")])
    const originalMethod = object.close
    installation = installAtomicBindings(inspected.bindings, (entry) =>
      collector.wrap(entry),
    )
    assert.equal(collector.ready(), false)
    assert.equal(collector.snapshot().errorCode, "BYTE_CAP")
    assert.equal(writes, 0)
    assert.equal(object.close, originalMethod)
    assert.equal(object.close(), 9)
  })

  test("profile binds the actual method bytes and descriptor state", () => {
    const object = {
      close() {
        return true
      },
    }
    const first = inspectSpecs([
      spec(object, "close", "native-disconnect"),
    ]).sha256
    object.close = function close() {
      return false
    }
    assert.notEqual(
      inspectSpecs([spec(object, "close", "native-disconnect")]).sha256,
      first,
    )
    Object.defineProperty(object, "close", { enumerable: false })
    const next = inspectSpecs([spec(object, "close", "native-disconnect")])
    assert.notEqual(next.sha256, first)
    assert.equal(next.rows[0].enumerable, false)
  })

  test("private output is exclusive 0600 and rejects a symlink leaf", () => {
    const directory = mkdtempSync(join(tmpdir(), "tql-attribution-file-"))
    chmodSync(directory, 0o700)

    try {
      const sink = createPrivateAttributionSink(directory)
      sink.write(Buffer.from("synthetic\n"))
      sink.close()
      assert.equal(
        lstatSync(join(directory, "disconnect-attribution.ndjson")).mode &
          0o7777,
        0o600,
      )
      assert.throws(() => createPrivateAttributionSink(directory), {
        code: "EEXIST",
      })
      const other = join(directory, "other")
      writeFileSync(other, "untouched", { mode: 0o600 })
      rmSync(join(directory, "disconnect-attribution.ndjson"))
      symlinkSync(other, join(directory, "disconnect-attribution.ndjson"))
      assert.throws(() => createPrivateAttributionSink(directory), {
        code: "EEXIST",
      })
      assert.equal(readFileSync(other, "utf8"), "untouched")
    } finally {
      rmSync(directory, { recursive: true })
    }
  })

  test(
    "actual killed child leaves a validated prefix without a final record",
    { timeout: 5000 },
    async () => {
      const directory = mkdtempSync(join(tmpdir(), "tql-attribution-killed-"))
      chmodSync(directory, 0o700)
      const program = [
        `import {createPrivateAttributionSink,createSpanCollector,inspectSpecs,installAtomicBindings} from ${JSON.stringify(moduleUrl)}`,
        `const identity=${JSON.stringify(identity)}`,
        "identity.pid=process.pid;identity.parentPid=process.ppid",
        "let installation",
        "const collector=createSpanCollector({identity,sink:createPrivateAttributionSink(process.argv[1]),onDisable:()=>installation.restore()})",
        "const object={close(){process.stdout.write('IN_SPAN\\n');const stop=Date.now()+1000;while(Date.now()<stop){}}}",
        "installation=installAtomicBindings(inspectSpecs([{owner:object,key:'close',label:'native-disconnect'}]).bindings,b=>collector.wrap(b))",
        "process.on('exit',code=>collector.finish(code))",
        "if(!collector.ready())process.exit(2)",
        "object.close()",
      ].join("\n")
      const child = spawn(
        process.execPath,
        ["--input-type=module", "-e", program, directory],
        {
          stdio: ["ignore", "pipe", "pipe"],
        },
      )
      let stderr = ""
      child.stderr.on("data", (chunk) => {
        stderr += String(chunk).slice(0, 1024)
      })
      let text = ""
      let sent = false
      child.stdout.on("data", (chunk) => {
        text += String(chunk).slice(0, 1024)

        if (!sent && text.includes("IN_SPAN\n")) {
          sent = child.kill("SIGKILL")
        }
      })
      const guard = setTimeout(() => child.kill("SIGKILL"), 2000)

      try {
        const exit = await new Promise((resolveExit, reject) => {
          child.once("error", reject)
          child.once("exit", (code, signal) => resolveExit({ code, signal }))
        })
        clearTimeout(guard)
        assert.equal(stderr.length, 0)
        assert.equal(sent, true)
        assert.deepEqual(exit, { code: null, signal: "SIGKILL" })
        // First diagnostic parent filesystem read is after the exact child exit.
        const records = readFileSync(
          join(directory, "disconnect-attribution.ndjson"),
          "utf8",
        )
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
        assert.equal(records[0].pid, child.pid)
        assert.equal(records[0].parentPid, process.pid)
        assert.equal(records[0].stage, "ready")
        assert.equal(
          records.some((record) => record.stage === "final"),
          false,
        )
      } finally {
        clearTimeout(guard)

        if (child.exitCode === null && child.signalCode === null) {
          child.kill("SIGKILL")
          await new Promise((resolveExit) => {
            child.once("exit", resolveExit)
          })
        }

        rmSync(directory, { recursive: true })
      }
    },
  )
}
