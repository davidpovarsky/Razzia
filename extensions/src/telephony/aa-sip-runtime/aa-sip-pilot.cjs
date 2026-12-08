"use strict"

const { createHash, timingSafeEqual } = require("node:crypto")
const { readFileSync } = require("node:fs")
const http = require("node:http")
const { createActivityReporter } = require("./tada-activity.cjs")
const {
  createCallAdapter,
  E164,
  HANGUP,
  readCallFrame,
} = require("./aa-sip-adapter.cjs")

const BIND_HOST = "127.0.0.1"
const BIND_PORT = 3187
const CALL_PATH = "/v1/aa-sip/call"
const PILOT_PATH = "/api/games/pilot-phone"
const BACKEND_TIMEOUT_MS = 1_200
const MAX_BODY_BYTES = 1_024
const MAINTENANCE_INTERVAL_MS = 15_000

function readSecret(env, key) {
  const file = env[key + "_FILE"]

  if (file && env[key]) {
    throw new Error("Conflicting secret configuration for " + key)
  }

  let secret

  try {
    secret = file ? readFileSync(file, "utf8").replace(/\r?\n$/, "") : env[key]
  } catch {
    throw new Error("Unable to read " + key + "_FILE")
  }

  if (
    typeof secret !== "string" ||
    secret.trim() !== secret ||
    !/^[!-~]{32,256}$/.test(secret)
  ) {
    throw new Error("Missing or malformed secret for " + key)
  }

  return secret
}

function readConfig(env = process.env) {
  if (env.TADA_AA_SIP_ENABLED !== "1") {
    return null
  }

  if (env.TADA_ACTIVE_GAME_ID) {
    throw new Error(
      "TADA_ACTIVE_GAME_ID conflicts with SIP invite-code routing",
    )
  }

  const did = env.TADA_AA_SIP_DID

  if (typeof did !== "string" || did.trim() !== did || !E164.test(did)) {
    throw new Error("TADA_AA_SIP_DID must be an E.164 number")
  }

  let url

  try {
    url = new URL(
      env.TADA_RAZZIA_API_URL || "http://" + BIND_HOST + ":3000" + PILOT_PATH,
    )
  } catch {
    throw new Error("TADA_RAZZIA_API_URL must be a local pilot-phone URL")
  }

  if (
    url.protocol !== "http:" ||
    url.hostname !== BIND_HOST ||
    url.pathname !== PILOT_PATH ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("TADA_RAZZIA_API_URL must be a local pilot-phone URL")
  }

  const token = readSecret(env, "TADA_AA_SIP_TOKEN")
  const pilotSecret = readSecret(env, "TADA_PILOT_SECRET")

  if (token === pilotSecret) {
    throw new Error("The SIP token and pilot secret must be distinct")
  }

  return {
    did,
    token,
    pilotSecret,
    url: url.href,
    activityEnabled: env.TADAZZ_ACTIVITY_ENABLED === "true",
    activityLineId:
      env.TADAZZ_ACTIVITY_SIP_LINE_ID === "sip-uk" ? "sip-uk" : undefined,
    activityLanguage: ["en", "he"].includes(env.TADAZZ_ACTIVITY_SIP_LANGUAGE)
      ? env.TADAZZ_ACTIVITY_SIP_LANGUAGE
      : "unknown",
  }
}

function createBackend({ url, pilotSecret }) {
  return async (payload) => {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-tada-pilot-secret": pilotSecret,
        },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      })

      return {
        status: res.status,
        ok: res.ok,
        data: await res.json().catch(() => null),
      }
    } catch {
      return { status: 0, ok: false, data: null }
    }
  }
}

function hashAuthorization(value) {
  return createHash("sha256").update(value).digest()
}

function reply(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  })
  res.end(JSON.stringify(body))
}

async function parseBody(req) {
  const length = req.headers["content-length"]

  if (length !== undefined && Number(length) > MAX_BODY_BYTES) {
    req.resume()

    return { status: 413 }
  }

  const chunks = []
  let count = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    count += chunk.length

    if (count > MAX_BODY_BYTES) {
      req.resume()

      return { status: 413 }
    }

    chunks.push(chunk)
  }

  try {
    return {
      status: 200,
      data: JSON.parse(Buffer.concat(chunks).toString("utf8")),
    }
  } catch {
    return { status: 400 }
  }
}

function createServer(config, backend = createBackend(config), options = {}) {
  const expected = hashAuthorization("Bearer " + config.token)
  const expectedStatus = hashAuthorization(config.pilotSecret)
  const adapter = createCallAdapter({ backend })
  const reporter =
    options.report ||
    createActivityReporter({
      endpoint: config.url.replace(/\/?$/, "/activity"),
      secret: config.pilotSecret,
      enabled: config.activityEnabled,
    })
  const report = (frame, event) => {
    if (!config.activityEnabled) {
      return
    }

    try {
      reporter({
        callId: "aa-sip:" + frame.callId,
        provider: "sip",
        ...(config.activityLineId ? { lineId: config.activityLineId } : {}),
        language: config.activityLanguage || "unknown",
        ...adapter.activityContext(frame.callId),
        ...event,
      })
    } catch {
      /* Analytics cannot affect a phone directive. */
    }
  }
  const server = http.createServer(
    {
      headersTimeout: 5_000,
      requestTimeout: 5_000,
      connectionsCheckingInterval: 1_000,
      maxHeaderSize: 8_192,
    },
    async (req, res) => {
      if (req.socket.remoteAddress !== BIND_HOST) {
        return reply(res, 403, HANGUP)
      }

      if (req.url === "/health" && req.method === "GET") {
        return reply(res, 200, { status: "ready" })
      }

      if (req.url === "/activity/status" && req.method === "GET") {
        const credential = hashAuthorization(
          String(req.headers["x-tada-pilot-secret"] || ""),
        )

        if (!timingSafeEqual(credential, expectedStatus)) {
          return reply(res, 404, HANGUP)
        }

        return reply(res, 200, {
          service: "tadazz-aa-sip-adapter",
          schemaVersion: 1,
          telemetryEnabled: Boolean(config.activityEnabled),
          ...adapter.snapshot(),
        })
      }

      if (req.url !== CALL_PATH || req.method !== "POST") {
        return reply(res, 404, HANGUP)
      }

      const credential = hashAuthorization(req.headers.authorization ?? "")

      if (!timingSafeEqual(credential, expected)) {
        return reply(res, 401, HANGUP)
      }

      const mediaType = req.headers["content-type"]
        ?.split(";", 1)[0]
        .trim()
        .toLowerCase()

      if (mediaType !== "application/json") {
        return reply(res, 415, HANGUP)
      }

      try {
        const body = await parseBody(req)

        if (body.status !== 200) {
          return reply(res, body.status, HANGUP)
        }

        const frame = readCallFrame(body.data, config.did)

        if (!frame) {
          return reply(res, 400, HANGUP)
        }

        if (frame.event === "start") {
          report(frame, { name: "phone.inbound" })
        }

        const directive = await adapter.handle(frame)
        reply(res, directive ? 200 : 503, directive ?? HANGUP)
        // These are instructions handed to FastAGI. The transport has no
        // provider playback receipt, so caller hearing is never asserted.

        if (directive?.cues?.includes("000")) {
          report(frame, {
            name: "phone.playback",
            asset: "greeting",
            verification: "requested",
            occurrence: "greeting",
          })
        }

        if (directive?.cues?.includes("001")) {
          report(frame, {
            name: "phone.playback",
            asset: "join_music",
            verification: "requested",
            occurrence: "join_music",
          })
        }

        return
      } catch {
        if (!res.destroyed) {
          reply(res, 503, HANGUP)
        }
      }
    },
  )

  const maintenance = setInterval(adapter.reap, MAINTENANCE_INTERVAL_MS)
  maintenance.unref()
  server.once("close", () => clearInterval(maintenance))

  return server
}

if (require.main === module) {
  try {
    const config = readConfig()

    if (config) {
      createServer(config).listen(BIND_PORT, BIND_HOST)
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { createServer, readConfig }
