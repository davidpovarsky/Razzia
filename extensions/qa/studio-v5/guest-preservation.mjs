import assert from "node:assert/strict"
import fs from "node:fs/promises"
import { createHash } from "node:crypto"
const [mode, stateFile, receiptFile] = process.argv.slice(2)
assert(["capture", "verify"].includes(mode) && stateFile && receiptFile)
const origin = "https://studio-review-130-110-238-163.nip.io"
const state = JSON.parse(await fs.readFile(stateFile, "utf8"))
const token = state.origins
  .find((o) => o.origin === origin)
  ?.localStorage.find((v) => v.name === "token")?.value
assert(token, "Own retained review guest session is required")
const canon = (v) => {
  if (!v || typeof v !== "object") {
    return v
  }

  if (Array.isArray(v)) {
    return v.map(canon)
  }

  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .map((k) => [k, canon(v[k])]),
  )
}
const digest = (v) =>
  createHash("sha256")
    .update(JSON.stringify(canon(v)))
    .digest("hex")
async function get(path) {
  const r = await fetch(origin + path, {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert.equal(r.status, 200, `Retained review session request failed: ${path}`)

  return r.json()
}
const marker = await get("/api/review-environment")
assert.equal(marker.review, true)
const list = (await get("/api/quizz")).quizz
assert(list.length >= 6, "Retained guest has its seeded games")
const games = []
for (const game of list) {
  const [native, sidecar] = await Promise.all([
    get(`/api/quizz/${game.id}`),
    get(`/api/extensions/quizzes/${game.id}`),
  ])
  games.push({
    id: game.id,
    nativeSha256: digest(native),
    sidecarSha256: digest(sidecar),
  })
}
games.sort((a, b) => a.id.localeCompare(b.id))
const html = await fetch(`${origin}/studio/games`)
assert.equal(html.status, 200)
const indexSha256 = createHash("sha256")
  .update(Buffer.from(await html.arrayBuffer()))
  .digest("hex")
const receipt = {
  schema: 1,
  at: new Date().toISOString(),
  origin,
  accountSessionRetained: true,
  indexSha256,
  games,
}

if (mode === "capture") {
  await fs.writeFile(receiptFile, JSON.stringify(receipt, null, 2), {
    flag: "wx",
    mode: 0o600,
  })
  console.log(
    JSON.stringify({
      captured: true,
      games: games.length,
      indexSha256,
      receiptFile,
    }),
  )
} else {
  const before = JSON.parse(await fs.readFile(receiptFile, "utf8"))
  assert.equal(before.origin, origin)
  for (const expected of before.games) {
    assert.deepEqual(
      games.find((g) => g.id === expected.id),
      expected,
      "Retained guest game changed",
    )
  }
  const result = {
    ...receipt,
    preservedGames: before.games.length,
    beforeIndexSha256: before.indexSha256,
  }
  await fs.writeFile(
    `${receiptFile}.verified.json`,
    JSON.stringify(result, null, 2),
    { mode: 0o600 },
  )
  console.log(
    JSON.stringify({
      verified: true,
      preservedGames: before.games.length,
      indexSha256,
      receiptFile: `${receiptFile}.verified.json`,
    }),
  )
}
