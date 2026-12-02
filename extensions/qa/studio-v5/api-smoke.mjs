import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import https from "node:https"
import { computeCanonicalBaseDigest } from "../../src/core/digest.ts"
const [origin, out, indexHash] = process.argv.slice(2)
assert(
  origin && out && /^[a-f0-9]{64}$/.test(indexHash || ""),
  "origin out index-sha256 required",
)
const host = new URL(origin).hostname
assert(
  ["127.0.0.1", "localhost", "studio-review-130-110-238-163.nip.io"].includes(
    host,
  ),
  "Isolated review only",
)
const hash = (x) => createHash("sha256").update(x).digest("hex")
const report = {
  schema: 1,
  run: `studio-v5-api-${randomUUID()}`,
  origin,
  started: new Date().toISOString(),
  indexSha256: indexHash,
  checks: [],
  cleanup: [],
  success: false,
}
let tokenA = undefined,
  tokenB = undefined,
  gameId = undefined,
  mediaName = undefined,
  seedId = undefined
await fs.mkdir(out, { recursive: true, mode: 0o700 })
// oxlint-disable-next-line max-params -- Explicit HTTP fixture tuple preserves existing caller order.
function request(p, token, body, method) {
  return fetch(origin + p, {
    method: method || (body === undefined ? "GET" : "POST"),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(p === "/api/review-guest-session" ? { Origin: origin } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15000),
  })
}
async function check(name, fn) {
  try {
    const detail = await fn()
    report.checks.push({ name, passed: true, detail })
    console.log(`PASS ${name}`)
  } catch (e) {
    let s = String(e)
    for (const t of [tokenA, tokenB]) {
      if (t) {
        s = s.split(t).join("[redacted]")
      }
    }
    report.checks.push({ name, passed: false, failure: s })
    console.log(`FAIL ${name}: ${s}`)
    throw e
  } finally {
    await fs.writeFile(
      path.join(out, "api-report.json"),
      JSON.stringify(report, null, 2),
      { mode: 0o600 },
    )
  }
}
async function json(p, token = tokenA) {
  const r = await request(p, token)
  assert.equal(r.status, 200, p)

  return r.json()
}
async function bundle(id, token = tokenA) {
  const [q, e] = await Promise.all([
    json(`/api/quizz/${id}`, token),
    json(`/api/extensions/quizzes/${id}`, token),
  ])
  const { id: _, ...quizz } = q

  return { quizz, extras: e.extras }
}
async function guest() {
  const r = await request("/api/review-guest-session", null, {})
  assert.equal(r.status, r.status === 201 ? 201 : 200)
  const d = await r.json()
  assert.equal(typeof d.token, "string")

  return { token: d.token, cookie: r.headers.get("set-cookie") || "" }
}
function websocket() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      `${origin.replace(/^http/, "ws")}/ws/?EIO=4&transport=websocket`,
    )
    const timer = setTimeout(() => {
      ws.close()
      reject(Error("WebSocket opening timed out"))
    }, 12000)
    ws.addEventListener(
      "error",
      () => {
        clearTimeout(timer)
        reject(Error("WebSocket transport failed"))
      },
      { once: true },
    )
    ws.addEventListener(
      "message",
      (event) => {
        clearTimeout(timer)

        try {
          assert.match(String(event.data), /^0\{/)
          const d = JSON.parse(String(event.data).slice(1))
          assert.equal(typeof d.sid, "string")
          ws.close(1000)
          resolve({ engineProtocol: 4, openPacket: true })
        } catch (e) {
          ws.close()
          reject(e)
        }
      },
      { once: true },
    )
  })
}

try {
  await check(
    "Trusted HTTPS/review marker and exact compiled index",
    async () => {
      const [meta, html] = await Promise.all([
        request("/api/review-environment"),
        request("/studio/games"),
      ])
      assert.equal(meta.status, 200)
      assert.equal((await meta.json()).review, true)
      assert.equal(meta.headers.get("x-tadazz-environment"), "review")
      assert.match(meta.headers.get("x-robots-tag") || "", /noindex/)
      assert.equal(html.status, 200)
      assert.equal(hash(Buffer.from(await html.arrayBuffer())), indexHash)

      if (origin.startsWith("https:")) {
        return await new Promise((resolve, reject) => {
          const q = https.get(origin, (r) => {
            assert(r.socket.authorized)
            const c = r.socket.getPeerCertificate()
            r.resume()
            resolve({
              authorized: true,
              issuer: c.issuer?.CN,
              validTo: c.valid_to,
              fingerprint256: c.fingerprint256,
            })
          })
          q.on("error", reject)
          q.setTimeout(15000, () => q.destroy(Error("TLS timeout")))
        })
      }

      return { loopback: true, publicTLS: false }
    },
  )
  await check(
    "Distinct passwordless guests and preserved native authorization boundary",
    async () => {
      assert.equal((await request("/api/quizz")).status, 401)
      const a = await guest(),
        b = await guest()
      tokenA = a.token
      tokenB = b.token
      assert.notEqual(tokenA, tokenB)
      const [ga, gb] = await Promise.all([
        json("/api/quizz", tokenA),
        json("/api/quizz", tokenB),
      ])
      assert(ga.quizz.length >= 6 && gb.quizz.length >= 6)
      assert(!ga.quizz.some((q) => gb.quizz.some((r) => r.id === q.id)))
      seedId = ga.quizz[0].id
      assert.equal((await request(`/api/quizz/${seedId}`, tokenB)).status, 404)
      assert.equal(
        (await request(`/api/extensions/quizzes/${seedId}`, tokenB)).status,
        404,
      )

      if (origin.startsWith("https:")) {
        assert.match(a.cookie, /Secure/i)
        assert.match(a.cookie, /HttpOnly/i)
      }

      return {
        guestASeedCount: ga.quizz.length,
        guestBSeedCount: gb.quizz.length,
        independentGames: true,
      }
    },
  )
  let sourceHash = undefined
  await check(
    "Composite save, exact readback, stable IDs and stale revision atomicity",
    async () => {
      const source = await bundle(seedId)
      sourceHash = hash(JSON.stringify(source))
      const copy = structuredClone(source)
      copy.quizz.subject = report.run
      copy.extras.quizId = "temp-new"
      copy.extras.revision = 1
      copy.extras.baseDigest = computeCanonicalBaseDigest(copy.quizz)
      const created = await request("/api/extensions/quizzes", tokenA, copy)
      assert.equal(created.status, 201)
      gameId = (await created.json()).quizId
      assert(gameId && gameId !== seedId)
      const before = await bundle(gameId)
      const { revision } = before.extras
      before.quizz.questions[0].question = "Studio V5 actual API save — בדיקה"
      before.quizz.questions[0].time = 43
      const countdown = Object.values(before.extras.scenes).find(
        (x) => x.kind === "countdown",
      )
      assert(countdown)
      countdown.durationSeconds = 13
      before.extras.baseDigest = computeCanonicalBaseDigest(before.quizz)
      const payload = { expectedRevision: revision, ...before }
      const write = await request(
        `/api/extensions/quizzes/${gameId}`,
        tokenA,
        payload,
        "PUT",
      )
      assert.equal(write.status, 200)
      const saved = await bundle(gameId)
      assert.equal(
        saved.quizz.questions[0].question,
        before.quizz.questions[0].question,
      )
      assert.equal(saved.quizz.questions[0].time, 43)
      assert.deepEqual(saved.extras.questionIds, before.extras.questionIds)
      assert(saved.extras.revision > revision)
      const stale = await request(
        `/api/extensions/quizzes/${gameId}`,
        tokenA,
        payload,
        "PUT",
      )
      assert.equal(stale.status, 409)
      assert.deepEqual(await bundle(gameId), saved)
      assert.equal(
        (
          await request(
            `/api/extensions/quizzes/${gameId}`,
            tokenB,
            payload,
            "PUT",
          )
        ).status,
        404,
      )

      return { nativeSave: true, stableIds: true, staleRevisionStatus: 409 }
    },
  )
  await check(
    "Uploaded bytes, range, cross-guest denial and private-path denial",
    async () => {
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jO1cAAAAASUVORK5CYII=",
        "base64",
      )
      const form = new FormData()
      form.append(
        "file",
        new File([png], "studio-v5-api.png", { type: "image/png" }),
      )
      const r = await fetch(`${origin}/api/media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}` },
        body: form,
        signal: AbortSignal.timeout(15000),
      })
      assert.equal(r.status, 201)
      const m = await r.json()
      mediaName = m.name
      assert(mediaName && !mediaName.includes("/"))
      assert(m.url.startsWith("/media/"))
      assert.equal((await request(m.url)).status, 401)
      const own = await fetch(origin + m.url, {
        headers: { Cookie: `tdz_media_auth=${tokenA}` },
      })
      assert.equal(own.status, 200)
      assert.equal(hash(Buffer.from(await own.arrayBuffer())), hash(png))
      const other = await fetch(origin + m.url, {
        headers: { Cookie: `tdz_media_auth=${tokenB}` },
      })
      assert.equal(other.status, 404)
      const ranged = await fetch(origin + m.url, {
        headers: { Cookie: `tdz_media_auth=${tokenA}`, Range: "bytes=0-7" },
      })
      assert.equal(ranged.status, 206)
      assert.equal((await ranged.arrayBuffer()).byteLength, 8)
      assert.equal(
        (await request("/__private_media/test/media/file.png")).status,
        404,
      )
      const b = await bundle(gameId)
      const scene = Object.values(b.extras.scenes).find(
        (s) => s.kind === "media",
      )
      assert(scene)
      scene.mediaUrl = m.url
      b.extras.baseDigest = computeCanonicalBaseDigest(b.quizz)
      const saved = await request(
        `/api/extensions/quizzes/${gameId}`,
        tokenA,
        { expectedRevision: b.extras.revision, ...b },
        "PUT",
      )
      assert.equal(saved.status, 200)
      assert.equal(
        Object.values((await bundle(gameId)).extras.scenes).find(
          (s) => s.kind === "media",
        ).mediaUrl,
        m.url,
      )

      return {
        exactMediaBytes: true,
        range: true,
        tenantIsolation: true,
        persistedSceneMedia: true,
      }
    },
  )
  await check("Real WebSocket Engine.IO opening", websocket)
  await check("Seed data preserved", async () => {
    assert.equal(hash(JSON.stringify(await bundle(seedId))), sourceHash)

    return { unchanged: true }
  })
  report.success = true
} catch (e) {
  let message = String(e)
  for (const t of [tokenA, tokenB]) {
    if (t) {
      message = message.split(t).join("[redacted]")
    }
  }
  report.failure = message
  process.exitCode = 1
} finally {
  if (gameId && tokenA) {
    try {
      assert(gameId !== seedId)
      const r = await request(
        `/api/extensions/quizzes/${gameId}`,
        tokenA,
        undefined,
        "DELETE",
      )
      assert.equal(r.status, 204)
      report.cleanup.push({ kind: "own-game", deleted: true })
    } catch (e) {
      report.cleanup.push({
        kind: "own-game",
        deleted: false,
        error: String(e),
      })
      report.success = false
    }
  }

  if (mediaName && tokenA) {
    try {
      const r = await request(
        `/api/media/${encodeURIComponent(mediaName)}`,
        tokenA,
        undefined,
        "DELETE",
      )
      assert.equal(r.status, 204)
      report.cleanup.push({ kind: "own-media", deleted: true })
    } catch (e) {
      report.cleanup.push({
        kind: "own-media",
        deleted: false,
        error: String(e),
      })
      report.success = false
    }
  }

  report.finished = new Date().toISOString()
  await fs.writeFile(
    path.join(out, "api-report.json"),
    JSON.stringify(report, null, 2),
    { mode: 0o600 },
  )
  console.log(
    JSON.stringify({
      success: report.success,
      checks: report.checks.length,
      report: path.join(out, "api-report.json"),
    }),
  )

  if (!report.success) {
    process.exitCode = 1
  }
}
