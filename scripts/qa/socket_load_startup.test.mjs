/** Protocol controls only; tiny owned HTTP children are not Game/load evidence. */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { EventEmitter, once } from "node:events"
import { createServer } from "node:http"
import { spawn } from "node:child_process"
import test from "node:test"
import {
  announceLoadFixtureReady,
  waitForLoadFixtureReady,
} from "./socket_load_startup.mjs"

const challenge = "ab".repeat(32)
const digest = createHash("sha256").update(challenge).digest("hex")
const ready = {
  type: "tql-load-listening",
  version: 1,
  pid: 1234,
  host: "127.0.0.1",
  port: 45678,
  challenge,
}
const childFixture = () =>
  Object.assign(new EventEmitter(), {
    pid: 1234,
    connected: true,
    exitCode: null,
    signalCode: null,
  })
const senderFixture = () => {
  const sent = []
  const owner = {
    env: {
      TQL_LOAD_ISOLATED: "1",
      NODE_ENV: "test",
      SOCKET_PORT: "0",
      TQL_LOAD_STARTUP_CHALLENGE: challenge,
    },
    pid: 1234,
    connected: true,
    send(value, done) {
      sent.push(value)
      done(null)
    },
  }
  const server = {
    listening: true,
    address: () => ({ address: "127.0.0.1", family: "IPv4", port: 45678 }),
  }

  return { owner, server, sent }
}

test("non-load fixtures do not read or publish a dynamic-port contract", () => {
  const { owner } = senderFixture()
  delete owner.env.TQL_LOAD_STARTUP_CHALLENGE
  owner.env.SOCKET_PORT = "3000"
  owner.connected = false
  const server = {
    address() {
      throw new Error("Disabled readiness must not inspect the listener")
    },
  }
  assert.equal(announceLoadFixtureReady(server, owner), false)
})

test("readiness comes from the still-listening child's actual address", () => {
  const { owner, server, sent } = senderFixture()
  assert.equal(announceLoadFixtureReady(server, owner), true)
  assert.deepEqual(sent, [ready])
})

test("invalid load mode or unbound listener cannot publish readiness", () => {
  const faults = [
    ({ owner }) => {
      owner.env.TQL_LOAD_ISOLATED = "0"
    },
    ({ owner }) => {
      owner.env.NODE_ENV = "production"
    },
    ({ owner }) => {
      owner.env.SOCKET_PORT = "39532"
    },
    ({ owner }) => {
      owner.env.TQL_LOAD_STARTUP_CHALLENGE = "stale"
    },
    ({ owner }) => {
      owner.connected = false
    },
    ({ owner }) => {
      owner.send = undefined
    },
    ({ server }) => {
      server.listening = false
    },
    ({ server }) => {
      server.address = () => null
    },
    ({ server }) => {
      server.address = () => ({
        address: "0.0.0.0",
        family: "IPv4",
        port: 45678,
      })
    },
    ({ server }) => {
      server.address = () => ({ address: "127.0.0.1", family: "IPv4", port: 0 })
    },
  ]
  for (const mutate of faults) {
    const fixture = senderFixture()
    mutate(fixture)
    assert.throws(() => announceLoadFixtureReady(fixture.server, fixture.owner))
    assert.deepEqual(fixture.sent, [])
  }
})

test("parent admits only its child IPC identity and retains no raw challenge", async () => {
  const child = childFixture()
  const pending = waitForLoadFixtureReady(child, challenge, 1000)
  child.emit("message", ready)
  const binding = await pending
  assert.deepEqual(binding, {
    protocolVersion: 1,
    transport: "owned-child-ipc",
    requestedHost: "127.0.0.1",
    requestedPort: 0,
    spawnedChildPid: 1234,
    reportedChildPid: 1234,
    boundHost: "127.0.0.1",
    boundPort: 45678,
    challengeSha256: digest,
    receivedChallengeSha256: digest,
  })
  assert.equal(JSON.stringify(binding).includes(challenge), false)
  assert.deepEqual(child.eventNames(), [])
})

test("parent rejects wrong challenge, PID, endpoint or protocol", async () => {
  const faults = [
    { challenge: "cd".repeat(32) },
    { pid: 1235 },
    { pid: "1234" },
    { host: "localhost" },
    { host: "0.0.0.0" },
    { port: 0 },
    { port: 65536 },
    { port: "45678" },
    { version: 2 },
    { type: "other" },
    { extra: "unreviewed" },
  ]
  await Promise.all(
    faults.map(async (fault) => {
      const child = childFixture()
      const pending = waitForLoadFixtureReady(child, challenge, 1000)
      const rejected = assert.rejects(pending, { name: "AssertionError" })
      child.emit("message", { ...ready, ...fault })
      await rejected
      assert.deepEqual(child.eventNames(), [])
    }),
  )
})

test("exit, spawn error and timeout cannot become readiness", async () => {
  await Promise.all(
    ["exit", "error", "timeout"].map(async (event) => {
      const child = childFixture()
      const pending = waitForLoadFixtureReady(
        child,
        challenge,
        event === "timeout" ? 10 : 1000,
      )
      const rejected = assert.rejects(pending, /fixture|spawn/u)

      if (event === "error") {
        child.emit("error", new Error("owned spawn failure"))
      } else if (event === "exit") {
        child.exitCode = 1
        child.emit("exit", 1, null)
      }

      await rejected
      assert.deepEqual(child.eventNames(), [])
    }),
  )
})

test("a stale frame after recorded child exit is rejected", async () => {
  const child = childFixture()
  child.exitCode = 0
  const pending = waitForLoadFixtureReady(child, challenge, 1000)
  const rejected = assert.rejects(pending, { name: "AssertionError" })
  child.emit("message", ready)
  await rejected
  assert.deepEqual(child.eventNames(), [])
})

test(
  "two actual children retain distinct kernel listeners beside an occupied port",
  { timeout: 10000 },
  async () => {
    const reserved = createServer((_request, response) => {
      response.setHeader("Connection", "close")
      response.end("reserved")
    })
    const children = []
    const moduleUrl = new URL("./socket_load_startup.mjs", import.meta.url).href
    const code = `import {createServer} from 'node:http';
    import {announceLoadFixtureReady} from ${JSON.stringify(moduleUrl)};
    const server=createServer((_request,response)=>{
      response.setHeader('Connection','close');
      response.end(String(process.pid));
    });
    server.listen(0,'127.0.0.1',()=>announceLoadFixtureReady(server));`

    try {
      reserved.listen(0, "127.0.0.1")
      await once(reserved, "listening")
      const heldPort = reserved.address().port
      const bindings = await Promise.all(
        [0, 1].map(async () => {
          const child = spawn(
            process.execPath,
            ["--input-type=module", "--eval", code],
            {
              env: {
                ...process.env,
                NODE_ENV: "test",
                TQL_LOAD_ISOLATED: "1",
                SOCKET_PORT: "0",
                TQL_LOAD_STARTUP_CHALLENGE: challenge,
              },
              stdio: ["ignore", "pipe", "pipe", "ipc"],
            },
          )
          children.push(child)
          child.stdout.resume()
          child.stderr.pipe(process.stderr, { end: false })
          const binding = await waitForLoadFixtureReady(child, challenge, 3000)
          assert.equal(binding.spawnedChildPid, child.pid)
          assert.notEqual(binding.boundPort, heldPort)
          const response = await fetch(
            `http://127.0.0.1:${binding.boundPort}`,
            { signal: AbortSignal.timeout(1000) },
          )
          assert.equal(await response.text(), String(child.pid))

          return binding
        }),
      )
      assert.equal(
        new Set(bindings.map((binding) => binding.boundPort)).size,
        2,
      )
      const held = await fetch(`http://127.0.0.1:${heldPort}`, {
        signal: AbortSignal.timeout(1000),
      })
      assert.equal(await held.text(), "reserved")
    } finally {
      await Promise.all(
        children.map(async (child) => {
          if (child.exitCode === null && child.signalCode === null) {
            const exited = once(child, "exit")
            child.kill("SIGTERM")
            const guard = setTimeout(() => child.kill("SIGKILL"), 1000)
            await exited
            clearTimeout(guard)
          }
        }),
      )

      if (reserved.listening) {
        await new Promise((resolve, reject) => {
          reserved.close((error) => (error ? reject(error) : resolve()))
        })
      }

      assert.deepEqual(
        children.map((child) => child.signalCode),
        children.map(() => "SIGTERM"),
      )
    }
  },
)
