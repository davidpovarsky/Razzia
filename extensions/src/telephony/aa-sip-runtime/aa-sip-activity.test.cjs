"use strict"
const test = require("node:test")
const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const { once } = require("node:events")
const { createServer } = require("./aa-sip-pilot.cjs")
const { createCallAdapter } = require("./aa-sip-adapter.cjs")

const did = "+12025550123"
const caller = "+12025550124"
const pilotSecret = "synthetic-private-pilot-backend-for-sip-test"
const token = "synthetic-distinct-sip-adapter-auth-for-test"

async function forEachDigit(digits, sendDigit) {
  const [digit, ...remaining] = digits

  if (digit === undefined) {
    return
  }

  await sendDigit(digit)

  return forEachDigit(remaining, sendDigit)
}

test("SIP status is authenticated, snapshots are numeric, and requested cues preserve actual adapter directives", async (t) => {
  const requests = []
  const events = []
  const backend = (body) =>
    new Promise((resolve) => {
      requests.push(body)
      resolve(
        body.action === "hangup"
          ? { ok: true, status: 200, data: { ok: true } }
          : {
              ok: true,
              status: 200,
              data: {
                ok: true,
                joined: true,
                rosterPlayerId: "fixture-player",
                phoneE164: caller,
                state: {
                  gameId: "fixture-room",
                  inviteCode: "012345",
                  epoch: 1,
                  acceptingAnswers: false,
                },
              },
            },
      )
    })
  const server = createServer(
    {
      did,
      token,
      pilotSecret,
      url: "http://127.0.0.1:1/api/games/pilot-phone",
      activityEnabled: true,
      activityLineId: "sip-uk",
      activityLanguage: "en",
    },
    backend,
    { report: (event) => events.push(event) },
  )
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => {
      server.close(resolve)
    })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const callId = randomUUID()
  const frame = (event, extra = {}) => ({
    event,
    callId,
    eventId: randomUUID(),
    did,
    caller,
    ...extra,
  })
  const send = async (body, auth = token) => {
    const response = await fetch(`${base}/v1/aa-sip/call`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${auth}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    })

    return { status: response.status, body: await response.json() }
  }
  const status = async () =>
    (
      await fetch(`${base}/activity/status`, {
        headers: { "x-tada-pilot-secret": pilotSecret },
      })
    ).json()
  assert.equal((await fetch(`${base}/activity/status`)).status, 404)
  assert.equal((await send(frame("start"), "invalid")).status, 401)
  assert.equal(events.length, 0)
  const start = frame("start")
  assert.deepEqual((await send(start)).body, {
    action: "continue",
    cues: ["000"],
  })
  assert.deepEqual((await send(start)).body, {
    action: "continue",
    cues: ["000"],
  })
  assert.equal((await status()).activeAdapterCalls, 1)
  assert.equal((await status()).runtimeStateEmpty, false)
  await forEachDigit("012345", async (digit) => {
    const result = await send(frame("digit", { digit }))
    assert.equal(result.status, 200)
  })
  const music = events.find((event) => event.asset === "join_music")
  assert.equal(music.gameId, "fixture-room")
  assert.equal(music.callId, `aa-sip:${callId}`)
  assert.equal(music.verification, "requested")
  assert.equal(music.provider, "sip")
  assert.equal(music.lineId, "sip-uk")
  assert.equal(requests.length, 1)
  assert.equal(requests[0].inviteCode, "012345")
  assert.equal(requests[0].callId, `aa-sip:${callId}`)
  assert.deepEqual((await send(frame("hangup"))).body, { action: "hangup" })
  const empty = await status()
  assert.equal(empty.activeAdapterCalls, 0)
  assert.equal(empty.cleanupTargets, 0)
  assert.equal(empty.runtimeStateEmpty, true)
  assert.equal(empty.providerActiveCalls, null)
  for (const privateValue of [
    callId,
    caller,
    did,
    token,
    pilotSecret,
    "012345",
    "fixture-room",
  ]) {
    assert.equal(JSON.stringify(empty).includes(privateValue), false)
  }
  for (const privateValue of [caller, did, token, pilotSecret, "012345"]) {
    assert.equal(JSON.stringify(events).includes(privateValue), false)
  }
  assert.equal(
    events.some((event) => event.verification === "provider_confirmed"),
    false,
  )
})

test("numeric adapter facts distinguish outstanding cleanup from no native state", async () => {
  let cleanupSucceeds = false
  const adapter = createCallAdapter({
    backend: (body) =>
      new Promise((resolve) => {
        resolve(
          body.action === "hangup" && cleanupSucceeds
            ? { status: 200, ok: true, data: { ok: true } }
            : { status: 0, ok: false, data: null },
        )
      }),
  })
  const callId = randomUUID()
  const frame = (event, extra = {}) => ({
    event,
    callId,
    eventId: randomUUID(),
    caller,
    ...extra,
  })
  await adapter.handle(frame("start"))
  await forEachDigit("012345", (digit) =>
    adapter.handle(frame("digit", { digit })),
  )
  assert.equal(adapter.snapshot().activeAdapterCalls, 0)
  assert.equal(adapter.snapshot().cleanupTargets, 1)
  assert.equal(adapter.snapshot().runtimeStateEmpty, false)
  cleanupSucceeds = true
  await adapter.handle(frame("hangup"))
  assert.equal(adapter.snapshot().runtimeStateEmpty, true)
})

test("telemetry errors cannot change SIP greeting or admission", async (t) => {
  const server = createServer(
    {
      did,
      token,
      pilotSecret,
      url: "http://127.0.0.1:1/api/games/pilot-phone",
      activityEnabled: true,
    },
    () =>
      Promise.reject(
        new Error("backend must not be called for the greeting"),
      ),
    {
      report: () => {
        throw Error("offline telemetry")
      },
    },
  )
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => {
      server.close(resolve)
    })
  })
  const result = await fetch(
    `http://127.0.0.1:${server.address().port}/v1/aa-sip/call`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        event: "start",
        eventId: randomUUID(),
        callId: randomUUID(),
        did,
        caller,
      }),
    },
  )
  assert.equal(result.status, 200)
  assert.deepEqual(await result.json(), { action: "continue", cues: ["000"] })
})
