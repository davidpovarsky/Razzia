import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import https from "node:https"
import { computeCanonicalBaseDigest } from "../../../../../extensions/src/core/digest.ts"

const root = process.cwd()
const [origin, stateDir, expectedIndexHash] = process.argv.slice(2)
assert.equal(
  origin,
  "https://studio-review-130-110-238-163.nip.io",
  "Only the authorized review origin is accepted",
)
assert.equal(
  stateDir,
  "/mnt/development/runtime/studio-review-20261130",
  "Only this task's private review state is accepted",
)
assert.match(
  expectedIndexHash ?? "",
  /^[a-f0-9]{64}$/u,
  "An exact compiled index hash is required",
)
assert.equal(
  JSON.parse(readFileSync(join(stateDir, ".studio-review.json"), "utf8"))
    .origin,
  origin,
)
const credentials = JSON.parse(
  readFileSync(join(stateDir, "credentials.json"), "utf8"),
)
const seedReceipt = JSON.parse(
  readFileSync(join(stateDir, "sample-games.json"), "utf8"),
)
const runtime = JSON.parse(readFileSync(join(stateDir, "runtime.json"), "utf8"))
assert.equal(runtime.siteIndexSha256, expectedIndexHash)
const run = `${new Date()
  .toISOString()
  .replace(/[:.]/gu, "-")}-${randomUUID().slice(0, 8)}`
const reportPath = join(
  root,
  "docs/extensions/reports/studio-next-20261130/ops",
  `public-api-smoke-${run}.json`,
)
const hash = (value) => createHash("sha256").update(value).digest("hex")
const report = {
  scope: "public-review-native-API-only",
  run,
  origin,
  startedAt: new Date().toISOString(),
  expectedIndexHash,
  launcherSha256: hash(
    readFileSync(join(root, "extensions/deployment/studio-review-server.ts")),
  ),
  runtimeSiteDist: runtime.siteDist,
  checks: [],
  cleanup: [],
  success: false,
}
let token = undefined,
  boundaryToken = undefined,
  ownGameId = undefined,
  ownMediaName = undefined,
  originalSeedHash = undefined
const seedId = seedReceipt.games[0].quizId
const request = (path, bearer, { body, method } = {}) =>
  fetch(origin + path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15000),
  })
async function json(path, bearer) {
  const response = await request(path, bearer)
  assert.equal(response.status, 200, `Read ${path}`)

  return response.json()
}
async function login(account) {
  const response = await request("/api/accounts/login", null, { body: account })
  assert.equal(response.status, 200, "Normal native password login")
  const cookie = response.headers.get("set-cookie") ?? ""
  assert.match(cookie, /tdz_media_auth=/u)
  assert.match(cookie, /Secure/iu)
  assert.match(cookie, /HttpOnly/iu)
  const value = await response.json()
  assert.equal(typeof value.token, "string")

  return value.token
}
async function readGame(id) {
  const [native, sidecar] = await Promise.all([
    json(`/api/quizz/${id}`, token),
    json(`/api/extensions/quizzes/${id}`, token),
  ])
  const { id: _id, ...quizz } = native

  return { quizz, extras: sidecar.extras }
}
async function certificate() {
  return await new Promise((accept, reject) => {
    const req = https.get(`${origin}/api/review-environment`, (response) => {
      const { socket } = response
      const cert = socket.getPeerCertificate()
      response.resume()

      if (!socket.authorized) {
        reject(Error("Public TLS was not authorized"))

        return
      }

      accept({
        authorized: true,
        subject: cert.subject?.CN,
        issuer: cert.issuer?.CN,
        validFrom: cert.valid_from,
        validTo: cert.valid_to,
        fingerprint256: cert.fingerprint256,
      })
    })
    req.setTimeout(15000, () =>
      req.destroy(Error("Public TLS inspection timed out")),
    )
    req.on("error", reject)
  })
}
async function websocketHandshake() {
  return await new Promise((accept, reject) => {
    const socket = new WebSocket(
      `${origin.replace(/^https:/u, "wss:")}/ws/?EIO=4&transport=websocket`,
    )
    const timeout = setTimeout(() => {
      socket.close()
      reject(Error("Public WebSocket handshake timed out"))
    }, 12000)
    socket.addEventListener(
      "error",
      () => {
        clearTimeout(timeout)
        reject(Error("Public WebSocket transport failed"))
      },
      { once: true },
    )
    socket.addEventListener(
      "message",
      (event) => {
        try {
          const text = String(event.data)
          assert.match(text, /^0\{/u, "Engine.IO opening packet")
          const opening = JSON.parse(text.slice(1))
          assert.equal(typeof opening.sid, "string")
          clearTimeout(timeout)
          socket.close(1000)
          accept({ transport: "wss", engineProtocol: 4, openPacket: true })
        } catch (error) {
          clearTimeout(timeout)
          socket.close()
          reject(error)
        }
      },
      { once: true },
    )
  })
}

try {
  const [metadata, home, tls] = await Promise.all([
    request("/api/review-environment"),
    request("/studio/games"),
    certificate(),
  ])
  assert.equal(metadata.status, 200)
  assert.equal(metadata.headers.get("x-tadazz-environment"), "review")
  assert.match(metadata.headers.get("x-robots-tag") ?? "", /noindex/u)
  assert.equal((await metadata.json()).review, true)
  assert.equal(home.status, 200)
  assert.equal(
    hash(Buffer.from(await home.arrayBuffer())),
    expectedIndexHash,
    "Public served HTML matches the integrated artifact",
  )
  report.tls = tls
  report.checks.push(
    "Trusted public HTTPS certificate, review metadata and exact compiled HTML hash",
  )
  assert.equal((await request("/api/quizz")).status, 401)
  assert.equal(
    (
      await request("/api/accounts/login", null, {
        body: {
          email: credentials.reviewer.email,
          password: "intentionally incorrect review QA password",
        },
      })
    ).status,
    401,
  )
  assert.equal(
    (
      await request("/api/accounts/register", null, {
        body: credentials.reviewer,
      })
    ).status,
    403,
  )
  token = await login(credentials.reviewer)
  boundaryToken = await login(credentials.boundaryReviewer)
  assert.equal(
    (await request(`/api/quizz/${seedId}`, boundaryToken)).status,
    404,
  )
  report.checks.push(
    "Native password login and Secure/HttpOnly media cookie; anonymous/wrong-password/enrollment/tenant denials",
  )
  const seed = await readGame(seedId)
  originalSeedHash = hash(JSON.stringify(seed))
  const bundle = structuredClone(seed)
  bundle.quizz.subject = `Studio OPS API QA ${run}`
  bundle.extras.quizId = "temp-new"
  bundle.extras.revision = 1
  bundle.extras.baseDigest = computeCanonicalBaseDigest(bundle.quizz)
  const created = await request("/api/extensions/quizzes", token, {
    body: bundle,
  })
  assert.equal(created.status, 201, "Create only this run's disposable copy")
  ownGameId = (await created.json()).quizId
  assert.ok(
    ownGameId && !seedReceipt.games.some((game) => game.quizId === ownGameId),
  )
  report.disposableGameId = ownGameId
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jO1cAAAAASUVORK5CYII=",
    "base64",
  )
  const form = new FormData()
  form.append(
    "file",
    new File([png], `studio-ops-api-${run}.png`, { type: "image/png" }),
  )
  const upload = await fetch(`${origin}/api/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
    signal: AbortSignal.timeout(15000),
  })
  assert.equal(upload.status, 201, "Native upload through public reverse proxy")
  const media = await upload.json()
  ownMediaName = media.name
  assert.equal(typeof ownMediaName, "string")
  assert.ok(!ownMediaName.includes("/") && ownMediaName.length > 0)
  const mediaPath = media.url
  assert.ok(typeof mediaPath === "string" && mediaPath.startsWith("/media/"))
  const copy = await readGame(ownGameId)
  const oldRevision = copy.extras.revision
  copy.quizz.questions[0].question = "בדיקת שמירה דרך כתובת הבדיקה הנפרדת"
  copy.quizz.questions[0].time = 43
  Object.values(copy.extras.scenes).find(
    (scene) => scene.kind === "countdown",
  ).durationSeconds = 13
  Object.values(copy.extras.scenes).find(
    (scene) => scene.kind === "media",
  ).mediaUrl = mediaPath
  copy.extras.baseDigest = computeCanonicalBaseDigest(copy.quizz)
  const payload = {
    expectedRevision: oldRevision,
    quizz: copy.quizz,
    extras: copy.extras,
  }
  assert.equal(
    (
      await request(`/api/extensions/quizzes/${ownGameId}`, token, {
        body: payload,
        method: "PUT",
      })
    ).status,
    200,
  )
  assert.equal(
    (
      await request(`/api/extensions/quizzes/${ownGameId}`, token, {
        body: payload,
        method: "PUT",
      })
    ).status,
    409,
    "An obsolete revision must fail without overwriting a saved edit",
  )
  const reloaded = await readGame(ownGameId)
  assert.equal(
    reloaded.quizz.questions[0].question,
    copy.quizz.questions[0].question,
  )
  assert.equal(reloaded.quizz.questions[0].time, 43)
  assert.equal(
    Object.values(reloaded.extras.scenes).find(
      (scene) => scene.kind === "countdown",
    ).durationSeconds,
    13,
  )
  assert.equal(
    Object.values(reloaded.extras.scenes).find(
      (scene) => scene.kind === "media",
    ).mediaUrl,
    mediaPath,
  )
  assert.equal(
    (await request(`/api/quizz/${ownGameId}`, boundaryToken)).status,
    404,
  )
  report.checks.push(
    "Disposable copy save/reload, question timer, countdown, uploaded-media reference and stale-revision protection",
  )
  assert.equal((await request(mediaPath)).status, 401)
  const authorizedImage = await fetch(origin + mediaPath, {
    headers: { Cookie: `tdz_media_auth=${token}` },
    signal: AbortSignal.timeout(15000),
  })
  assert.equal(authorizedImage.status, 200)
  assert.equal(
    hash(Buffer.from(await authorizedImage.arrayBuffer())),
    hash(png),
  )
  assert.equal(
    (
      await fetch(origin + mediaPath, {
        headers: { Cookie: `tdz_media_auth=${boundaryToken}` },
        signal: AbortSignal.timeout(15000),
      })
    ).status,
    404,
  )
  const range = await fetch(origin + mediaPath, {
    headers: { Cookie: `tdz_media_auth=${token}`, Range: "bytes=0-7" },
    signal: AbortSignal.timeout(15000),
  })
  assert.equal(range.status, 206)
  assert.equal((await range.arrayBuffer()).byteLength, 8)
  assert.equal(
    (await request("/__private_media/test/media/file.png")).status,
    404,
  )
  report.checks.push(
    "Public upload exact bytes, Secure-cookie media auth, account boundary, byte range and direct-private-path denial",
  )
  report.websocket = await websocketHandshake()
  report.checks.push(
    "Actual WSS Engine.IO upgrade and opening packet through Caddy",
  )
  assert.equal(hash(JSON.stringify(await readGame(seedId))), originalSeedHash)
  report.checks.push("Original sample game unchanged")
  report.success = true
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error)
  process.exitCode = 1
} finally {
  if (ownGameId && token) {
    try {
      assert.ok(!seedReceipt.games.some((game) => game.quizId === ownGameId))
      const response = await request(
        `/api/extensions/quizzes/${ownGameId}`,
        token,
        { body: undefined, method: "DELETE" },
      )
      assert.equal(response.status, 204)
      report.cleanup.push({
        kind: "own-disposable-game",
        id: ownGameId,
        deleted: true,
      })
    } catch (error) {
      report.success = false
      process.exitCode = 1
      report.cleanup.push({
        kind: "own-disposable-game",
        id: ownGameId,
        deleted: false,
        error: String(error),
      })
    }
  }

  if (ownMediaName && token) {
    try {
      const response = await request(
        `/api/media/${encodeURIComponent(ownMediaName)}`,
        token,
        { body: undefined, method: "DELETE" },
      )
      assert.equal(response.status, 204)
      report.cleanup.push({ kind: "own-upload", deleted: true })
    } catch (error) {
      report.success = false
      process.exitCode = 1
      report.cleanup.push({
        kind: "own-upload",
        name: ownMediaName,
        deleted: false,
        error: String(error),
      })
    }
  }

  report.finishedAt = new Date().toISOString()
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`)
  writeFileSync(
    join(
      root,
      "docs/extensions/reports/studio-next-20261130/ops/public-api-smoke.json",
    ),
    `${JSON.stringify(report, null, 2)}\n`,
  )
  console.log(
    JSON.stringify({
      success: report.success,
      reportPath,
      checks: report.checks,
      cleanup: report.cleanup,
      ...(report.failure ? { failure: report.failure } : {}),
    }),
  )
}
