"use strict"
const test = require("node:test")
const assert = require("node:assert/strict")
const http = require("node:http")
const { once } = require("node:events")
const { createActivityProxy, readConfig } = require("./tada-activity-proxy.cjs")

const secret = "synthetic-provider-path-secret-for-proxy-tests"
const internalSecret = "synthetic-private-backend-secret-for-proxy-tests"
const origin = (server) => "http://127.0.0.1:" + server.address().port
const settle = () => new Promise((resolve) => setImmediate(resolve))

async function fixture(t, handler, options = {}) {
  const upstream = http.createServer((req, res) => {
    if (req.url === "/health") {
      if (options.healthDelayMs)
        setTimeout(() => res.end("TADA_PHONE_AUDIO_V1"), options.healthDelayMs)
      else res.end("TADA_PHONE_AUDIO_V1")
      return
    }
    handler(req, res)
  })
  upstream.listen(0, "127.0.0.1")
  await once(upstream, "listening")
  const observations = []
  const proxy = createActivityProxy(
    {
      secret,
      internalSecret,
      upstream: origin(upstream),
      enabled: true,
      endpoint: "http://127.0.0.1:1/unused",
      revision: "a".repeat(40),
      ...options.config,
    },
    { report: (event) => observations.push(event), ...options.overrides },
  )
  proxy.listen(0, "127.0.0.1")
  await once(proxy, "listening")
  t.after(async () => {
    proxy.closeAllConnections()
    await new Promise((resolve) => proxy.close(resolve))
    upstream.closeAllConnections()
    await new Promise((resolve) => upstream.close(resolve))
  })
  return {
    upstream,
    proxy,
    observations,
    send: (body, path = "/yemot/" + secret) =>
      fetch(origin(proxy) + path, { method: "POST", body }),
    status: async () => {
      const response = await fetch(origin(proxy) + "/activity/status", {
        headers: { "x-tada-pilot-secret": internalSecret },
      })
      return response.json()
    },
  }
}

test("streamed callbacks preserve URL, bytes, status and response while telemetry stays minimized", async (t) => {
  const calls = []
  const f = await fixture(t, async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    calls.push({
      url: req.url,
      body: Buffer.concat(chunks),
      header: req.headers["x-native-test"],
    })
    res.writeHead(200, {
      "content-type": "text/plain; charset=utf-8",
      "x-native-result": "unchanged",
    })
    res.write("read=f-/9/")
    res.end("910=gameCode1,,6,1,15,No,no,no,,,,Ok,None,,no")
  })
  const body = new URLSearchParams({
    ApiCallId: "fixture-call-1001",
    ApiPhone: "PRIVATE_CALLER_VALUE",
    ApiDID: "PRIVATE_DIALED_LINE",
  }).toString()
  const path = "/yemot/" + secret + "?signed=%2B%2F%3D&repeat=one&repeat=two"
  const response = await fetch(origin(f.proxy) + path, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-native-test": "keep-me",
    },
    body,
  })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("x-native-result"), "unchanged")
  assert.equal(
    await response.text(),
    "read=f-/9/910=gameCode1,,6,1,15,No,no,no,,,,Ok,None,,no",
  )
  await settle()
  assert.equal(calls[0].url, path)
  assert.deepEqual(calls[0].body, Buffer.from(body))
  assert.equal(calls[0].header, "keep-me")
  const events = f.observations.filter((event) =>
    event.name.startsWith("phone."),
  )
  assert.deepEqual(
    events.map((event) => event.name),
    ["phone.inbound", "phone.playback"],
  )
  assert.equal(events[0].lineId, "uk-shared")
  assert.equal(events[1].verification, "requested")
  assert.match(events[0].callId, /^[a-f0-9]{24}$/)
  for (const value of [
    "PRIVATE_CALLER_VALUE",
    "PRIVATE_DIALED_LINE",
    "fixture-call-1001",
    secret,
    internalSecret,
  ]) {
    assert.equal(JSON.stringify(events).includes(value), false)
  }
  assert.equal((await fetch(origin(f.proxy) + "/activity/status")).status, 404)
  const status = await f.status()
  assert.equal(status.service, "tadazz-phone-activity-proxy")
  assert.equal(status.inFlightRequests, 0)
  assert.equal(status.historicalCallStateComplete, false)
  assert.equal(status.activeCalls, null)
  assert.equal(status.gatewayRestartSafe, false)
  assert.equal(status.trackedCallObservations, 1)
})

test("accepted room-code audio resolves later telemetry without rerouting repeated answers or hangups", async (t) => {
  const bodies = []
  const f = await fixture(t, async (req, res) => {
    let body = ""
    for await (const chunk of req) body += chunk
    bodies.push(body)
    const params = new URLSearchParams(body)
    res.end(
      params.has("hangup")
        ? "hangup"
        : params.has("gameCode1")
          ? "read=f-/9/001=td1,unchanged"
          : "read=f-/9/900=gameCode1,unchanged",
    )
  })
  const send = async (fields) => {
    const response = await f.send(
      new URLSearchParams({ ApiCallId: "fixture-call-1002", ...fields }),
    )
    const body = await response.text()
    await settle()
    return body
  }
  await send({})
  assert.equal(
    await send({ gameCode1: "012345" }),
    "read=f-/9/001=td1,unchanged",
  )
  await send({ gameCode1: "012345" })
  assert.equal(await send({ hangup: "yes" }), "hangup")
  assert.equal(bodies.length, 4)
  assert.equal(
    f.observations.filter((event) => event.name === "phone.inbound").length,
    1,
  )
  const join = f.observations.find((event) => event.asset === "join_music")
  assert.equal(join.inviteCode, "012345")
  assert.equal(join.verification, "requested")
  const status = await f.status()
  assert.equal(status.trackedCallObservations, 0)
  assert.equal(JSON.stringify(status).includes("012345"), false)
})

test("request and response capture limits never truncate or reject the forwarded business payload", async (t) => {
  const requestBytes = Buffer.from(
    new URLSearchParams({
      ApiCallId: "fixture-large-call",
      payload: "a".repeat(50000),
    }).toString(),
  )
  const responseBytes = Buffer.from("b".repeat(100000))
  const f = await fixture(t, async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    assert.deepEqual(Buffer.concat(chunks), requestBytes)
    res.writeHead(429, { "content-type": "application/octet-stream" })
    res.end(responseBytes)
  })
  const result = await fetch(origin(f.proxy) + "/yemot/" + secret, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: requestBytes,
  })
  assert.equal(result.status, 429)
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), responseBytes)
  await settle()
  assert.equal(
    f.observations.some((event) => event.name.startsWith("phone.")),
    false,
  )
  assert.equal((await f.status()).oversizedObservations, 2)
})

test("health timeout and throwing analytics cannot time out a slow phone callback", async (t) => {
  const f = await fixture(
    t,
    async (req, res) => {
      for await (const _ of req) {
      }
      await new Promise((resolve) => setTimeout(resolve, 120))
      res.end("read=f-/9/900=gameCode1,slow-success")
    },
    {
      healthDelayMs: 100,
      overrides: {
        probeTimeoutMs: 15,
        report: () => {
          throw Error("synthetic telemetry failure")
        },
      },
    },
  )
  const response = await f.send(
    new URLSearchParams({ ApiCallId: "fixture-slow-call" }),
  )
  assert.equal(response.status, 200)
  assert.equal(await response.text(), "read=f-/9/900=gameCode1,slow-success")
  await settle()
  const status = await f.status()
  assert.equal(status.inFlightRequests, 0)
  assert.equal(status.upstreamAvailable, false)
})

test("a failed upstream connection is isolated and the next callback reconnects without restarting state", async (t) => {
  let call = 0
  const f = await fixture(t, (req, res) => {
    if (++call === 1) {
      req.socket.destroy()
      return
    }
    res.end("read=f-/9/000=td1,reconnected")
  })
  const first = await f.send(
    new URLSearchParams({ ApiCallId: "fixture-reconnect-call" }),
  )
  assert.equal(first.status, 502)
  assert.equal(await first.text(), "gateway_unavailable")
  const second = await f.send(
    new URLSearchParams({ ApiCallId: "fixture-reconnect-call" }),
  )
  assert.equal(second.status, 200)
  assert.equal(await second.text(), "read=f-/9/000=td1,reconnected")
  await settle()
  assert.equal((await f.status()).upstreamFailures, 1)
  assert.equal(
    f.observations.filter((event) => event.name === "phone.failed").length,
    1,
  )
})

test("disabled observation and wrong protected path do not emit call telemetry", async (t) => {
  const f = await fixture(
    t,
    (req, res) => res.end("read=f-/9/900=gameCode1,unchanged"),
    { config: { enabled: false } },
  )
  await (
    await f.send(new URLSearchParams({ ApiCallId: "fixture-disabled-call" }))
  ).text()
  await settle()
  assert.deepEqual(f.observations, [])
  assert.equal((await f.status()).telemetryEnabled, false)
  const other = await fixture(t, (req, res) =>
    res.end("read=f-/9/900=gameCode1,unchanged"),
  )
  await (
    await other.send(
      new URLSearchParams({ ApiCallId: "fixture-wrong-path-call" }),
      "/yemot/wrong-secret",
    )
  ).text()
  await settle()
  assert.equal(
    other.observations.some((event) => event.name.startsWith("phone.")),
    false,
  )
})

test("proxy configuration rejects external targets, credentials in URLs and self loops", () => {
  const env = {
    TADA_PILOT_SECRET: secret,
    TADA_PILOT_INTERNAL_SECRET: internalSecret,
  }
  assert.equal(readConfig(env).port, 38992)
  for (const target of [
    "http://example.invalid:38991",
    "http://user:secret@127.0.0.1:38991",
    "http://127.0.0.1:38992",
    "http://127.0.0.1:38991/other",
  ]) {
    assert.throws(() =>
      readConfig({ ...env, TADAZZ_ACTIVITY_PROXY_UPSTREAM: target }),
    )
  }
  assert.throws(() =>
    readConfig({
      ...env,
      TADA_RAZZIA_API_URL: "https://outside.invalid/events",
    }),
  )
})
