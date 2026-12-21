import assert from "node:assert/strict"
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  statSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import {
  blockedReviewRequest,
  configureReviewEnvironment,
  createReviewSample,
  initializeReviewState,
  parseReviewArguments,
  reviewResponse,
  validateReviewOptions,
} from "../../../../../extensions/deployment/studio-review-server.ts"

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "studio-review-ops-test-"))
  const siteDist = join(root, "site"),
    stateDir = join(root, "studio-review-private")
  mkdirSync(siteDist)
  writeFileSync(
    join(siteDist, "index.html"),
    "<!doctype html><title>Test</title>",
  )

  return {
    root,
    options: {
      stateDir,
      siteDist,
      publicDir: siteDist,
      origin: "https://studio-review.example.invalid",
      port: 4390,
    },
    cleanup: () => rmSync(root, { recursive: true }),
  }
}
test("preview rejects production origin, mixed private/public storage, noncanonical paths and bad ports", () => {
  const f = fixture()

  try {
    assert.equal(validateReviewOptions(f.options).port, 4390)
    for (const origin of [
      "https://tadazz.com",
      "https://tadazz.com.",
      "https://preview.tadazz.com.",
      "https://preview.tadazz.com",
      "http://studio.example.invalid",
      "https://u:p@studio.example.invalid",
      "https://studio.example.invalid/path",
    ]) {
      assert.throws(() => validateReviewOptions({ ...f.options, origin }))
    }
    assert.throws(() =>
      validateReviewOptions({
        ...f.options,
        stateDir: join(f.options.siteDist, "studio-review-data"),
      }),
    )
    assert.throws(() =>
      validateReviewOptions({
        ...f.options,
        stateDir: `${f.root}/a/../studio-review-x`,
      }),
    )
    assert.throws(() => validateReviewOptions({ ...f.options, port: 80 }))
    assert.throws(() => validateReviewOptions({ ...f.options, port: NaN }))
    const alias = join(f.root, "site-link")
    symlinkSync(f.options.siteDist, alias)
    assert.throws(() =>
      validateReviewOptions({ ...f.options, siteDist: alias }),
    )
  } finally {
    f.cleanup()
  }
})
test("state secrets are random, private, persistent and bound to the chosen origin", () => {
  const f = fixture()

  try {
    const a = initializeReviewState(f.options),
      b = initializeReviewState(f.options)
    assert.equal(a.jwt, b.jwt)
    assert.equal(a.reviewer.password, b.reviewer.password)
    assert.notEqual(a.reviewer.password, a.boundaryReviewer.password)
    assert.ok(a.jwt.length >= 64)
    assert.ok(a.reviewer.password.length >= 24)
    assert.equal(
      statSync(join(f.options.stateDir, "credentials.json")).mode & 0o777,
      0o600,
    )
    assert.throws(() =>
      initializeReviewState({
        ...f.options,
        origin: "https://another.example.invalid",
      }),
    )
  } finally {
    f.cleanup()
  }
})
test("initialization refuses unknown existing data and credential-less retained config", () => {
  const f = fixture()

  try {
    mkdirSync(f.options.stateDir)
    writeFileSync(join(f.options.stateDir, "retained.sqlite"), "not ours")
    assert.throws(() => initializeReviewState(f.options), /unmarked/)
    rmSync(join(f.options.stateDir, "retained.sqlite"))
    initializeReviewState(f.options)
    mkdirSync(join(f.options.stateDir, "config"))
    rmSync(join(f.options.stateDir, "credentials.json"))
    assert.throws(
      () => initializeReviewState(f.options),
      /retained credential receipt/,
    )
  } finally {
    f.cleanup()
  }
})
test("review configuration clears inherited integrations and uses only new isolated secrets", () => {
  const f = fixture(),
    before = { ...process.env }
  const failures: unknown[] = []

  try {
    const secrets = initializeReviewState(f.options)
    process.env.CREEM_API_KEY = "must-not-survive"
    process.env.TADAZZ_GOOGLE_CLIENT_SECRET = "must-not-survive"
    process.env.CONFIG_PATH = "/pretend/production"
    configureReviewEnvironment(f.options, secrets)
    assert.equal(process.env.CREEM_API_KEY, undefined)
    assert.equal(process.env.TADAZZ_GOOGLE_CLIENT_SECRET, undefined)
    assert.equal(process.env.CONFIG_PATH, join(f.options.stateDir, "config"))
    assert.equal(process.env.JWT_SECRET, secrets.jwt)
    assert.equal(process.env.TADAZZ_BILLING_ENABLED, "false")
  } catch (error) {
    failures.push(error)
  } finally {
    try {
      for (const key of Object.keys(process.env)) {
        if (!(key in before)) {
          try {
            if (!Reflect.deleteProperty(process.env, key)) {
              failures.push(
                new TypeError(`Cannot delete review environment key: ${key}`),
              )
            }
          } catch (error) {
            failures.push(error)
          }
        }
      }
    } catch (error) {
      failures.push(error)
    }

    try {
      for (const key of Object.keys(before)) {
        try {
          process.env[key] = before[key]
        } catch (error) {
          failures.push(error)
        }
      }
    } catch (error) {
      failures.push(error)
    }

    try {
      f.cleanup()
    } catch (error) {
      failures.push(error)
    }
  }

  if (failures.length === 1) {
    throw failures[0]
  }

  if (failures.length > 1) {
    throw new AggregateError(
      failures,
      "Review configuration and cleanup failures",
      { cause: failures[0] },
    )
  }
})
test("mail/account-enrollment/provider routes are closed while normal login/save/upload remain available", () => {
  for (const path of [
    "/api/accounts/register",
    "/api/accounts/register/",
    "/api/accounts/%72egister",
    "/api/accounts/reset",
    "/api/accounts/forgot",
    "/api/contact",
    "/api/billing/checkout",
    "/api/telephony/start",
    "/%",
  ]) {
    assert.equal(blockedReviewRequest(path), true, path)
  }
  for (const path of [
    "/api/accounts/login",
    "/api/accounts/me",
    "/api/quizz",
    "/api/extensions/quizzes",
    "/api/media",
    "/api/billing/config",
  ]) {
    assert.equal(blockedReviewRequest(path), false, path)
  }
})
test("review headers identify the environment without exposing credentials", async () => {
  const r = reviewResponse(Response.json({ ok: true }))
  assert.equal(r.headers.get("X-Tadazz-Environment"), "review")
  assert.match(r.headers.get("X-Robots-Tag") ?? "", /noindex/)
  assert.deepEqual(await r.json(), { ok: true })
})
test("six original-theme sample payloads validate and contain all eleven authored screen types", async () => {
  for (const theme of [
    "royal-quiz",
    "neon-arcade",
    "mystery-noir",
    "sports-arena",
    "magic-storybook",
    "retro-tv",
  ]) {
    const sample = await createReviewSample(
      theme,
      theme,
      `/tadazz-show/originals/${theme}/stage.png`,
    )
    const kinds = sample.extras.timeline.map((item) =>
      item.kind === "question"
        ? sample.quizz.questions[
            sample.extras.questionIds.indexOf(item.questionId)
          ].playMode
        : item.kind,
    )
    assert.equal(sample.extras.timeline.length, 11)
    assert.deepEqual(
      new Set(kinds),
      new Set([
        "quiz",
        "survey",
        "transition",
        "animation",
        "media",
        "leaderboard",
        "interimResults",
        "answerRecap",
        "countdown",
        "opening",
        "closing",
      ]),
    )
    assert.equal(sample.extras.defaults.showTheme?.id, theme)
    assert.equal(sample.extras.defaults.showTheme.version, "1.1.0")
    assert.equal(sample.extras.defaults.presentationLocale, "he")
  }
})
test("launcher arguments are explicit and duplicate flags fail closed", () => {
  const f = fixture()

  try {
    const args = [
      "--state-dir",
      f.options.stateDir,
      "--site-dist",
      f.options.siteDist,
      "--origin",
      f.options.origin,
    ]
    assert.equal(parseReviewArguments(args).port, 4390)
    assert.throws(() =>
      parseReviewArguments([...args, "--origin", f.options.origin]),
    )
    assert.throws(() => parseReviewArguments([...args, "--unknown", "x"]))
    assert.throws(() => parseReviewArguments([]))
  } finally {
    f.cleanup()
  }
})
