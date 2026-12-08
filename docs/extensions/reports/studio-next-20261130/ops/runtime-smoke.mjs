import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { setTimeout as delay } from "node:timers/promises"
import { computeCanonicalBaseDigest } from "../../../../../extensions/src/core/digest.ts"

const root = process.cwd()
const [, , siteDist] = process.argv

if (!siteDist) {
  throw Error(
    "Supply an existing accepted compiled site; this runner never builds",
  )
}

const stateParent = mkdtempSync(join(tmpdir(), "studio-review-ops-"))
const stateDir = join(stateParent, "studio-review-state")
const sourcePath = join(root, "extensions/deployment/studio-review-server.ts")
const reportPath = join(
  root,
  "docs/extensions/reports/studio-next-20261130/ops/runtime-smoke.json",
)
const hash = (body) => createHash("sha256").update(body).digest("hex")
const sourceHash = hash(readFileSync(sourcePath))
const base = "http://127.0.0.1:4390"
const checks = []
const report = {
  startedAt: new Date().toISOString(),
  scope: "review-runtime-only",
  siteDist,
  reusedSiteIndexSha256: hash(readFileSync(join(siteDist, "index.html"))),
  launcherSha256: sourceHash,
  siteBuildPerformed: false,
  publicDeploymentPerformed: false,
  checks,
  success: false,
}
let child = undefined,
  log = ""
async function stop() {
  if (!child || child.exitCode !== null) {
    return
  }

  child.kill("SIGTERM")
  {
    async function waitForExit(i) {
      if (!(i < 100 && child.exitCode === null)) {
        return
      }

      await delay(100)

      return waitForExit(i + 1)
    }
    await waitForExit(0)
  }

  if (child.exitCode === null) {
    child.kill("SIGKILL")
    await delay(100)
    throw Error("Review child did not drain in ten seconds")
  }

  child = undefined
}
async function start() {
  log = ""
  child = spawn(
    process.execPath,
    [
      join(root, "packages/socket/node_modules/tsx/dist/cli.mjs"),
      "--tsconfig",
      join(root, "tsconfig.json"),
      sourcePath,
      "--state-dir",
      stateDir,
      "--site-dist",
      siteDist,
      "--origin",
      "https://studio-review-runtime.example.invalid",
      "--port",
      "4390",
    ],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
  )
  child.stdout.on("data", (chunk) => {
    log = (log + chunk.toString()).slice(-10000)
  })
  child.stderr.on("data", (chunk) => {
    log = (log + chunk.toString()).slice(-10000)
  })
  {
    async function probeReadiness(i) {
      if (!(i < 250)) {
        return false
      }

      if (child.exitCode !== null) {
        throw Error(`Review child exited before readiness: ${log.slice(-1800)}`)
      }

      if (log.includes('"ready":true')) {
        const r = await fetch(`${base}/api/health`)
        assert.equal(r.status, 200)

        return true
      }

      await delay(100)

      return probeReadiness(i + 1)
    }

    if (await probeReadiness(0)) {
      return
    }
  }
  throw Error(`Review child readiness timed out: ${log.slice(-1800)}`)
}
const call = (path, token, { body, method } = {}) =>
  fetch(base + path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
async function login(credentials) {
  const r = await call("/api/accounts/login", null, { body: credentials })
  assert.equal(r.status, 200, "normal account login")
  const data = await r.json()
  assert.equal(typeof data.token, "string")

  return data.token
}

try {
  try {
    const r = await fetch(`${base}/api/health`)
    throw Error(`Reserved test port is already serving HTTP ${r.status}`)
  } catch (e) {
    if (!String(e).includes("fetch failed")) {
      throw e
    }
  }

  await start()
  checks.push("real native host startup with verified local artwork")
  const creds = JSON.parse(
    readFileSync(join(stateDir, "credentials.json"), "utf8"),
  )
  const seeded = JSON.parse(
    readFileSync(join(stateDir, "sample-games.json"), "utf8"),
  )
  assert.equal(seeded.games.length, 6)
  const metadata = await fetch(`${base}/api/review-environment`)
  assert.equal(metadata.headers.get("x-tadazz-environment"), "review")
  assert.deepEqual(Object.keys(await metadata.json()).sort(), [
    "label",
    "review",
  ])
  assert.equal((await call("/api/quizz")).status, 401)
  assert.equal(
    (await call("/api/accounts/register", null, { body: creds.reviewer }))
      .status,
    403,
  )
  assert.equal(
    (
      await call("/api/accounts/login", null, {
        body: {
          ...creds.reviewer,
          password: "a deliberately wrong password",
        },
      })
    ).status,
    401,
  )
  const token = await login(creds.reviewer),
    other = await login(creds.boundaryReviewer)
  checks.push(
    "metadata, anonymous private-read denial, closed enrollment and normal password authentication",
  )
  const list = await (await call("/api/quizz", token)).json()
  assert.equal(list.quizz.length, 6)
  const otherList = await (await call("/api/quizz", other)).json()
  assert.equal(otherList.quizz.length, 0)
  const gameId = seeded.games[0].quizId
  assert.equal((await call(`/api/quizz/${gameId}`, other)).status, 404)
  const baseQuiz = await (await call(`/api/quizz/${gameId}`, token)).json()
  const sidecar = await (
    await call(`/api/extensions/quizzes/${gameId}`, token)
  ).json()
  assert.equal(sidecar.extras.timeline.length, 11)
  assert.equal(sidecar.extras.defaults.showTheme.id, "royal-quiz")
  checks.push(
    "six original-theme games, eleven screen types and account isolation",
  )
  const { id: _id, ...quizz } = baseQuiz
  quizz.questions[0].question = "שאלת בדיקת שמירה אמיתית"
  quizz.questions[0].time = 42
  const countdown = Object.values(sidecar.extras.scenes).find(
    (scene) => scene.kind === "countdown",
  )
  countdown.durationSeconds = 12
  sidecar.extras.baseDigest = computeCanonicalBaseDigest(quizz)
  const save = await call(`/api/extensions/quizzes/${gameId}`, token, {
    body: {
      expectedRevision: sidecar.extras.revision,
      quizz,
      extras: sidecar.extras,
    },
    method: "PUT",
  })
  assert.equal(save.status, 200, "native composite save")
  checks.push(
    "native composite save updates question text, timer and countdown",
  )
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jO1cAAAAASUVORK5CYII=",
    "base64",
  )
  const form = new FormData()
  form.append(
    "file",
    new File([png], "review-smoke.png", { type: "image/png" }),
  )
  const uploaded = await fetch(`${base}/api/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })
  assert.equal(uploaded.status, 201, "native media upload")
  const media = await uploaded.json()
  const mediaPath =
    typeof media.url === "string" ? media.url : `/media/${media.name}`
  assert.ok(mediaPath.startsWith("/media/") && !mediaPath.includes("undefined"))
  assert.equal((await fetch(base + mediaPath)).status, 401)
  const image = await fetch(base + mediaPath, {
    headers: { Cookie: `tdz_media_auth=${token}` },
  })
  assert.equal(image.status, 200)
  assert.equal(hash(Buffer.from(await image.arrayBuffer())), hash(png))
  const denied = await fetch(base + mediaPath, {
    headers: { Cookie: `tdz_media_auth=${other}` },
  })
  assert.equal(denied.status, 404)
  const range = await fetch(base + mediaPath, {
    headers: { Cookie: `tdz_media_auth=${token}`, Range: "bytes=0-7" },
  })
  assert.equal(range.status, 206)
  assert.equal((await range.arrayBuffer()).byteLength, 8)
  assert.equal(
    (await fetch(`${base}/__private_media/test/media/file.png`)).status,
    404,
  )
  checks.push(
    "uploaded media exact bytes, private cookie boundary, range seeking and private-path denial",
  )
  const engine = await fetch(`${base}/ws/?EIO=4&transport=polling`)
  assert.equal(engine.status, 200)
  assert.match(await engine.text(), /^0\{/u)
  checks.push("Socket.IO engine handshake uses the same isolated listener")
  await stop()
  await start()
  const restartedCreds = JSON.parse(
    readFileSync(join(stateDir, "credentials.json"), "utf8"),
  )
  assert.equal(restartedCreds.reviewer.password, creds.reviewer.password)
  const restartedToken = await login(creds.reviewer)
  const persisted = await (
    await call(`/api/quizz/${gameId}`, restartedToken)
  ).json()
  assert.equal(persisted.questions[0].question, quizz.questions[0].question)
  assert.equal(persisted.questions[0].time, 42)
  const persistedExtras = await (
    await call(`/api/extensions/quizzes/${gameId}`, restartedToken)
  ).json()
  assert.equal(
    Object.values(persistedExtras.extras.scenes).find(
      (scene) => scene.kind === "countdown",
    ).durationSeconds,
    12,
  )
  assert.equal(
    (await (await call("/api/quizz", restartedToken)).json()).quizz.length,
    6,
  )
  const retained = await fetch(base + mediaPath, {
    headers: { Cookie: `tdz_media_auth=${restartedToken}` },
  })
  assert.equal(retained.status, 200)
  assert.equal(hash(Buffer.from(await retained.arrayBuffer())), hash(png))
  checks.push(
    "process restart preserves credentials, sample identities, edits and uploaded media",
  )
  report.success = true
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error)
  process.exitCode = 1
} finally {
  try {
    await stop()
  } catch (error) {
    report.success = false
    report.stopFailure = String(error)
    process.exitCode = 1
  }

  report.finishedAt = new Date().toISOString()
  report.childStopped = !child || child.exitCode !== null
  assert.equal(
    hash(readFileSync(sourcePath)),
    sourceHash,
    "runtime source changed during check",
  )

  if (report.success) {
    rmSync(stateParent, { recursive: true })
  } else {
    report.retainedPrivateFixture = stateParent
  }

  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`)
  console.log(
    JSON.stringify({
      success: report.success,
      checks,
      reportPath,
      failure: report.failure,
      childStopped: report.childStopped,
      ...(report.success ? {} : { retainedPrivateFixture: stateParent }),
    }),
  )
}
