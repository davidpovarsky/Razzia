"use strict"

const http = require("node:http")
const crypto = require("node:crypto")
const { createActivityReporter } = require("./tada-activity.cjs")

const CAPTURE_BYTES = 8192
const MAX_TRACKED_CALLS = 10000
const OBSERVATION_TTL_MS = 4 * 60 * 60 * 1000
const HOP_HEADERS = new Set([
  "connection",
  "proxy-connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "te",
  "trailer",
])

function headersForHop(headers) {
  const connectionHeaders = new Set(
    String(headers.connection || "")
      .toLowerCase()
      .split(",")
      .map((s) => s.trim()),
  )
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([key]) => !HOP_HEADERS.has(key) && !connectionHeaders.has(key),
    ),
  )
}

function loopbackOrigin(value) {
  const url = new URL(value)
  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw Error("proxy upstream must be a loopback HTTP origin")
  }
  return url
}

function readConfig(env = process.env) {
  const secret = env.TADA_PILOT_SECRET
  const internalSecret = env.TADA_PILOT_INTERNAL_SECRET || secret
  if (
    !secret ||
    secret.length < 32 ||
    !internalSecret ||
    internalSecret.length < 32
  ) {
    throw Error("missing protected proxy credentials")
  }
  const upstream = loopbackOrigin(
    env.TADAZZ_ACTIVITY_PROXY_UPSTREAM || "http://127.0.0.1:38991",
  )
  const port = Number(env.TADAZZ_ACTIVITY_PROXY_PORT || 38992)
  if (
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    Number(upstream.port || 80) === port
  ) {
    throw Error("invalid proxy listener")
  }
  const endpoint = new URL(
    (
      env.TADA_RAZZIA_API_URL || "http://127.0.0.1:3000/api/games/pilot-phone"
    ).replace(/\/?$/, "/activity"),
  )
  if (
    endpoint.protocol !== "http:" ||
    endpoint.hostname !== "127.0.0.1" ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw Error("activity destination must be a protected loopback endpoint")
  }
  return {
    secret,
    internalSecret,
    upstream: upstream.origin,
    port,
    endpoint: endpoint.href,
    enabled: env.TADAZZ_ACTIVITY_ENABLED === "true",
    lines: JSON.parse(env.TADAZZ_ACTIVITY_PHONE_LINES || "{}"),
    revision: /^[a-f0-9]{7,64}$/.test(env.TADAZZ_ACTIVITY_PROXY_REVISION || "")
      ? env.TADAZZ_ACTIVITY_PROXY_REVISION
      : "unknown",
  }
}

// This process owns no phone session, game state or caller admission. All
// existing and new callbacks continue to the same running, stateful gateway.
function createActivityProxy(config, overrides = {}) {
  const upstream = loopbackOrigin(config.upstream)
  const agent = new http.Agent({ keepAlive: true, maxFreeSockets: 32 })
  const reporter =
    overrides.report ||
    createActivityReporter({
      endpoint: config.endpoint,
      secret: config.internalSecret,
      enabled: config.enabled,
    })
  const report = (payload) => {
    if (!config.enabled) return
    try {
      reporter(payload)
    } catch {
      /* Observation cannot affect the call. */
    }
  }
  const credentialsDigest = crypto
    .createHash("sha256")
    .update(config.internalSecret)
    .digest()
  const startedAt = new Date().toISOString()
  const tracked = new Map()
  let inFlightRequests = 0
  let forwardedRequests = 0
  let upstreamFailures = 0
  let oversizedObservations = 0
  let upstreamAvailable = null
  let lastProbeAt = null
  let probing = false
  let probeRequest = null

  function snapshot() {
    return {
      service: "tadazz-phone-activity-proxy",
      schemaVersion: 1,
      revision: config.revision || "unknown",
      startedAt,
      upstreamPort: Number(upstream.port || 80),
      upstreamAvailable,
      lastProbeAt,
      telemetryEnabled: Boolean(config.enabled),
      inFlightRequests,
      forwardedRequests,
      upstreamFailures,
      oversizedObservations,
      trackedCallObservations: tracked.size,
      // A proxy added to a running gateway cannot enumerate earlier sessions.
      activeCalls: null,
      historicalCallStateComplete: false,
      gatewayRestartSafe: false,
    }
  }

  function observe(
    path,
    method,
    requestHeaders,
    requestChunks,
    responseChunks,
    status,
    elapsedMs,
  ) {
    if (
      !config.enabled ||
      path.split("?")[0] !== "/yemot/" + config.secret ||
      !["GET", "POST"].includes(method) ||
      requestChunks === null ||
      responseChunks === null
    )
      return
    if (
      method === "POST" &&
      !String(requestHeaders["content-type"] || "").startsWith(
        "application/x-www-form-urlencoded",
      )
    )
      return
    const params = new URLSearchParams(
      path.includes("?") ? path.slice(path.indexOf("?") + 1) : "",
    )
    for (const [key, value] of new URLSearchParams(
      Buffer.concat(requestChunks).toString("utf8"),
    ))
      params.set(key, value)
    const rawId = params.get("ApiCallId") || ""
    if (!/^[\w-]{8,120}$/.test(rawId)) return
    // Match the native gateway's internal ID; the app applies its keyed HMAC.
    const callId = crypto
      .createHash("sha256")
      .update(rawId)
      .digest("hex")
      .slice(0, 24)
    const now = Date.now()
    for (const [key, value] of tracked) {
      if (now - value.seenAt >= OBSERVATION_TTL_MS) tracked.delete(key)
      else break
    }
    const prior = tracked.get(callId)
    const observation = prior || { seenAt: now }
    const dialed = (
      params.get("ApiRealDID") ||
      params.get("ApiDID") ||
      ""
    ).replace(/\D/g, "")
    const line = config.lines?.[dialed]
    if (line && ["israel-shared", "uk-shared"].includes(line.lineId))
      observation.lineId = line.lineId
    if (line && ["he", "en"].includes(line.language))
      observation.language = line.language
    const response = Buffer.concat(responseChunks).toString("utf8")
    if (/f-\/9\/900(?:[.=]|$)/.test(response)) {
      observation.lineId = "israel-shared"
      observation.language = "he"
    }
    if (/f-\/9\/910(?:[.=]|$)/.test(response)) {
      observation.lineId = "uk-shared"
      observation.language = "en"
    }
    const joinedAudio = /f-\/9\/001(?:[.=]|$)/.test(response)
    if (joinedAudio) {
      // A room code is used only to ask the trusted server for native context;
      // it is never included in an activity record, log or status response.
      for (const [key, value] of params) {
        if (/^gameCode\d{1,2}$/.test(key) && /^[0-9]{6}$/.test(value))
          observation.inviteCode = value
      }
    }
    const facts = {
      callId,
      provider: "yemot",
      ...(observation.lineId ? { lineId: observation.lineId } : {}),
      ...(observation.language ? { language: observation.language } : {}),
      ...(observation.inviteCode ? { inviteCode: observation.inviteCode } : {}),
    }
    const hangup =
      params.has("ApiHangupExtension") || params.get("hangup") === "yes"
    if (!prior && !hangup) report({ name: "phone.inbound", ...facts })
    if (status >= 500)
      report({
        name: "phone.failed",
        ...facts,
        reasonCode: "network",
        latencyMs: Math.min(60000, elapsedMs),
      })
    if (status === 200 && /f-\/9\/(?:000|900|910)(?:[.=]|$)/.test(response)) {
      report({
        name: "phone.playback",
        ...facts,
        asset: "greeting",
        verification: "requested",
        occurrence: "greeting",
      })
    }
    if (status === 200 && joinedAudio) {
      report({
        name: "phone.playback",
        ...facts,
        asset: "join_music",
        verification: "requested",
        occurrence: "join_music",
      })
    }
    // This is a bounded observation cache, deliberately not an active-call counter.
    tracked.delete(callId)
    if (!hangup) {
      observation.seenAt = now
      tracked.set(callId, observation)
      if (tracked.size > MAX_TRACKED_CALLS)
        tracked.delete(tracked.keys().next().value)
    }
  }

  function probe() {
    if (probing) return
    probing = true
    const began = performance.now()
    let finished = false
    const finish = (available, statusCode) => {
      if (finished) return
      finished = true
      probing = false
      probeRequest = null
      upstreamAvailable = available
      lastProbeAt = new Date().toISOString()
      report({
        name: "health.sample",
        provider: "yemot",
        available,
        latencyMs: Math.min(60000, performance.now() - began),
        ...(statusCode ? { statusCode } : {}),
      })
    }
    probeRequest = http.get(
      new URL("/health", upstream),
      { agent },
      (response) => {
        let text = ""
        response.on("data", (chunk) => {
          if (text.length < 128) text += chunk.toString("utf8").slice(0, 128)
        })
        response.on("end", () =>
          finish(
            response.statusCode === 200 && text === "TADA_PHONE_AUDIO_V1",
            response.statusCode,
          ),
        )
        response.on("error", () => finish(false))
      },
    )
    probeRequest.setTimeout(overrides.probeTimeoutMs || 1000, () =>
      probeRequest?.destroy(),
    )
    probeRequest.on("error", () => finish(false))
  }

  const server = http.createServer((req, res) => {
    if (req.url === "/activity/status") {
      const supplied = crypto
        .createHash("sha256")
        .update(String(req.headers["x-tada-pilot-secret"] || ""))
        .digest()
      if (
        req.method !== "GET" ||
        !crypto.timingSafeEqual(credentialsDigest, supplied)
      ) {
        res.writeHead(404)
        res.end()
        return
      }
      res.writeHead(200, {
        "content-type": "application/json",
        "cache-control": "no-store",
      })
      res.end(JSON.stringify(snapshot()))
      return
    }
    const began = performance.now()
    let requestChunks = []
    let responseChunks = []
    let requestBytes = 0
    let responseBytes = 0
    let done = false
    let upstreamResponse
    inFlightRequests++
    forwardedRequests++
    const finish = () => {
      if (done) return
      done = true
      inFlightRequests--
    }
    const capture = (chunk, response = false) => {
      if (response) {
        responseBytes += chunk.length
        if (responseBytes > CAPTURE_BYTES) {
          if (responseChunks) oversizedObservations++
          responseChunks = null
        } else responseChunks?.push(chunk)
      } else {
        requestBytes += chunk.length
        if (requestBytes > CAPTURE_BYTES) {
          if (requestChunks) oversizedObservations++
          requestChunks = null
        } else requestChunks?.push(chunk)
      }
    }
    const emitObservation = (status) => {
      // The response is already complete. Even custom reporters cannot throw
      // into the forwarding path; the normal reporter is asynchronously bounded.
      try {
        observe(
          req.url,
          req.method,
          req.headers,
          requestChunks,
          responseChunks,
          status,
          performance.now() - began,
        )
      } catch {}
      requestChunks = null
      responseChunks = null
    }
    const outgoingHeaders = headersForHop(req.headers)
    outgoingHeaders.host = upstream.host
    const outgoing = http.request(
      {
        hostname: upstream.hostname,
        port: upstream.port || 80,
        path: req.url,
        method: req.method,
        headers: outgoingHeaders,
        agent,
      },
      (incoming) => {
        upstreamResponse = incoming
        res.writeHead(incoming.statusCode, headersForHop(incoming.headers))
        incoming.on("data", (chunk) => capture(chunk, true))
        incoming.on("end", () => {
          finish()
          setImmediate(() => emitObservation(incoming.statusCode))
        })
        incoming.on("error", () => {
          upstreamFailures++
          finish()
          res.destroy()
        })
        incoming.pipe(res)
      },
    )
    outgoing.on("error", () => {
      upstreamFailures++
      finish()
      if (!res.headersSent) {
        res.writeHead(502, {
          "content-type": "text/plain",
          "cache-control": "no-store",
        })
        res.end("gateway_unavailable")
      } else res.destroy()
      setImmediate(() => emitObservation(502))
    })
    req.on("data", (chunk) => capture(chunk))
    req.on("aborted", () => {
      outgoing.destroy()
      finish()
    })
    req.on("error", () => {
      outgoing.destroy()
      finish()
    })
    res.on("close", () => {
      finish()
      if (!res.writableFinished) {
        outgoing.destroy()
        upstreamResponse?.destroy()
      }
    })
    req.pipe(outgoing)
  })
  server.keepAliveTimeout = 180000
  server.headersTimeout = 185000
  // Existing callbacks may legitimately wait on serialized backend operations.
  // Observation has its own 1s budget and never sets a phone request timeout.
  server.requestTimeout = 300000
  let timer
  server.on("listening", () => {
    probe()
    timer = setInterval(probe, overrides.healthIntervalMs || 30000)
    timer.unref?.()
  })
  server.on("close", () => {
    clearInterval(timer)
    probeRequest?.destroy()
    agent.destroy()
  })
  return server
}

if (require.main === module) {
  const config = readConfig()
  const server = createActivityProxy(config)
  server.listen(config.port, "127.0.0.1", () =>
    console.log("TADAZZ_PHONE_ACTIVITY_PROXY_READY"),
  )
  const shutdown = () => server.close(() => process.exit(0))
  process.on("SIGTERM", shutdown)
  process.on("SIGINT", shutdown)
}

module.exports = { createActivityProxy, readConfig }
