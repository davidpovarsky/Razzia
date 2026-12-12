import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { initializeReviewState } from "./studio-review-server.ts"

function fixture(context) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "studio-review-state-")))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const site = join(root, "site")
  mkdirSync(site)
  writeFileSync(
    join(site, "index.html"),
    "<!doctype html><title>Review</title>",
  )

  return {
    stateDir: join(root, "studio-review-fixture"),
    siteDist: site,
    publicDir: site,
    origin: "https://review.example.invalid",
    port: 38888,
  }
}

function fingerprint(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

test("valid persisted review credentials are reused without rotation", (context) => {
  const options = fixture(context)
  const original = initializeReviewState(options)
  const path = join(options.stateDir, "credentials.json")
  const before = fingerprint(path)
  const reused = initializeReviewState(options)
  assert.equal(fingerprint(path), before)
  assert.equal(reused.jwt, original.jwt)
  assert.equal(reused.keyId, original.keyId)
})

test("malformed persisted credential shapes fail before review startup", (context) => {
  const options = fixture(context)
  const original = initializeReviewState(options)
  const path = join(options.stateDir, "credentials.json")
  for (const value of [
    null,
    { ...original, jwt: [] },
    { ...original, reviewer: null },
    { ...original, boundaryReviewer: { email: "fixture", password: [] } },
  ]) {
    writeFileSync(path, JSON.stringify(value), { mode: 0o600 })
    const before = fingerprint(path)
    assert.throws(
      () => initializeReviewState(options),
      /Stored review credentials are invalid/u,
    )
    assert.equal(fingerprint(path), before)
  }
})

test("a malformed retained state marker rejects reuse without rewriting credentials", (context) => {
  const options = fixture(context)
  initializeReviewState(options)
  const credentials = join(options.stateDir, "credentials.json")
  const before = fingerprint(credentials)
  writeFileSync(join(options.stateDir, ".studio-review.json"), "null", {
    mode: 0o600,
  })
  assert.throws(
    () => initializeReviewState(options),
    /Review state marker does not match/u,
  )
  assert.equal(fingerprint(credentials), before)
})
