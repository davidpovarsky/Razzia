/** QA-only owned-child IPC; no port reservation is released before child bind. */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"

const type = "tql-load-listening"
const host = "127.0.0.1"
const challengePattern = /^[a-f0-9]{64}$/u
const hash = (value) => createHash("sha256").update(value).digest("hex")

export function announceLoadFixtureReady(server, owner = process) {
  const challenge = owner.env.TQL_LOAD_STARTUP_CHALLENGE

  // All pre-existing non-load callers retain their configured listen behavior.
  if (challenge === undefined) {
    return false
  }

  assert.equal(owner.env.TQL_LOAD_ISOLATED, "1")
  assert.notEqual(owner.env.NODE_ENV, "production")
  assert.equal(owner.env.SOCKET_PORT, "0")
  assert.match(challenge, challengePattern)
  assert.equal(owner.connected, true)
  assert.equal(typeof owner.send, "function")
  assert.equal(server.listening, true)
  const address = server.address()
  assert(address && typeof address === "object")
  assert.equal(address.address, host)
  assert.equal(address.family, "IPv4")
  assert(
    Number.isInteger(address.port) && address.port > 0 && address.port <= 65535,
  )
  assert(Number.isInteger(owner.pid) && owner.pid > 0)
  owner.send(
    { type, version: 1, pid: owner.pid, host, port: address.port, challenge },
    (error) => {
      if (error) {
        throw error
      }
    },
  )

  return true
}

export function waitForLoadFixtureReady(child, challenge, timeoutMs) {
  assert.match(challenge, challengePattern)
  assert(Number.isFinite(timeoutMs) && timeoutMs > 0 && timeoutMs <= 60000)

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      child.off("message", message)
      child.off("error", failed)
      child.off("exit", exited)
    }
    const failed = (error) => {
      cleanup()
      reject(error)
    }
    const exited = () =>
      failed(new Error("Owned fixture exited before IPC readiness"))
    const message = (value) => {
      try {
        assert(value && typeof value === "object" && !Array.isArray(value))
        assert.deepEqual(Object.keys(value).sort(), [
          "challenge",
          "host",
          "pid",
          "port",
          "type",
          "version",
        ])
        assert.equal(value.type, type)
        assert.equal(value.version, 1)
        assert.equal(value.challenge, challenge)
        assert(Number.isInteger(child.pid) && child.pid > 0)
        assert.equal(value.pid, child.pid)
        assert.equal(child.connected, true)
        assert.equal(child.exitCode, null)
        assert.equal(child.signalCode, null)
        assert.equal(value.host, host)
        assert(
          Number.isInteger(value.port) && value.port > 0 && value.port <= 65535,
        )
      } catch (error) {
        failed(error)

        return
      }

      cleanup()
      resolve({
        protocolVersion: 1,
        transport: "owned-child-ipc",
        requestedHost: host,
        requestedPort: 0,
        spawnedChildPid: child.pid,
        reportedChildPid: value.pid,
        boundHost: value.host,
        boundPort: value.port,
        challengeSha256: hash(challenge),
        receivedChallengeSha256: hash(value.challenge),
      })
    }
    const timer = setTimeout(
      () => failed(new Error("Timed out: owned fixture IPC readiness")),
      timeoutMs,
    )
    child.once("message", message)
    child.once("error", failed)
    child.once("exit", exited)
  })
}
