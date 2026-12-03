/* oxlint-disable require-await, no-await-in-loop -- Synthetic transports return promises; environment fixtures must execute sequentially. */
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  createReviewFetch,
  isolateReviewEnvironment,
} from "./studio-review-isolation.ts"

const options = { origin: "https://review.example.invalid", port: 38888 }

test("review environment keeps runtime settings and drops all inherited authority", () => {
  const env = {
    PATH: "/usr/bin",
    HOME: "/home/review",
    LANG: "he_IL.UTF-8",
    LC_ALL: "C",
    STRIPE_SECRET_KEY: "fixture-only",
    TADA_PILOT_SECRET: "fixture-only",
    AWS_ACCESS_KEY_ID: "fixture-only",
    CUSTOM_FUTURE_PROVIDER_TOKEN: "fixture-only",
    JWT_SECRET: "fixture-only",
    HTTP_PROXY: "http://proxy.invalid",
    NODE_OPTIONS: "--require attack",
    TADAZZ_BILLING_ENABLED: "true",
    RESEND_API_KEY: "fixture-only",
  }
  isolateReviewEnvironment(env)
  assert.deepEqual(env, {
    PATH: "/usr/bin",
    HOME: "/home/review",
    LANG: "he_IL.UTF-8",
    LC_ALL: "C",
  })
})

test("provider destinations including dotted aliases are blocked before transport", async () => {
  let calls = 0
  const guarded = createReviewFetch(async () => {
    calls += 1

    return new Response("unexpected")
  }, options)
  for (const url of [
    "https://api.stripe.com/v1/refunds",
    "https://api.stripe.com./v1/refunds",
    "https://www.call2all.co.il/ym/api/UploadFile",
    "https://api.resend.com/emails",
    "https://api.creem.io/v1/checkouts",
    "https://api.paddle.com/transactions",
    "https://api.twilio.com/Calls",
    "https://tadazz.com/api/games/check",
  ]) {
    await assert.rejects(guarded(url), /disabled/u)
  }
  assert.equal(calls, 0)
})

test("redirects cannot bypass the provider boundary", async () => {
  const visited = []
  const guarded = createReviewFetch(async (request) => {
    visited.push(request.url)

    return new Response(null, {
      status: 302,
      headers: { location: "https://api.stripe.com/v1/refunds" },
    })
  }, options)
  await assert.rejects(
    guarded("https://artwork.example.invalid/image.png"),
    /disabled/u,
  )
  assert.equal(visited.length, 1)
})

test("remote mutations are closed but own-origin API writes remain available", async () => {
  const visited = []
  const guarded = createReviewFetch(async (request) => {
    visited.push({ url: request.url, body: await request.text() })

    return new Response("ok")
  }, options)
  await assert.rejects(
    guarded("https://unknown-provider.invalid/action", {
      method: "POST",
      body: "no",
    }),
    /disabled/u,
  )
  await guarded("http://127.0.0.1:38888/api/quizz", {
    method: "POST",
    body: "retained",
  })
  assert.deepEqual(visited, [
    { url: "http://127.0.0.1:38888/api/quizz", body: "retained" },
  ])
})

test("public artwork redirects still work and do not forward cross-origin credentials", async () => {
  const visited = []
  const guarded = createReviewFetch(async (request) => {
    visited.push({
      url: request.url,
      authorization: request.headers.get("authorization"),
      cookie: request.headers.get("cookie"),
    })

    return visited.length === 1
      ? new Response(null, {
          status: 302,
          headers: { location: "https://cdn.example.invalid/image.png" },
        })
      : new Response("image")
  }, options)
  assert.equal(
    await (
      await guarded("https://artwork.example.invalid/image.png", {
        headers: { authorization: "Bearer fixture", cookie: "fixture=value" },
      })
    ).text(),
    "image",
  )
  assert.equal(visited[1].authorization, null)
  assert.equal(visited[1].cookie, null)
})

test("manual redirects stay manual and redirect:error is honored", async () => {
  let calls = 0
  const guarded = createReviewFetch(async () => {
    calls += 1

    return new Response(null, { status: 302, headers: { location: "/next" } })
  }, options)
  assert.equal(
    (await guarded(options.origin, { redirect: "manual" })).status,
    302,
  )
  await assert.rejects(
    guarded(options.origin, { redirect: "error" }),
    /redirect/u,
  )
  assert.equal(calls, 2)
})

test("a same-origin 307 preserves a review POST body", async () => {
  const bodies = []
  const guarded = createReviewFetch(async (request) => {
    bodies.push(await request.text())

    return bodies.length === 1
      ? new Response(null, { status: 307, headers: { location: "/next" } })
      : new Response("saved")
  }, options)
  assert.equal(
    await (
      await guarded(`${options.origin}/save`, {
        method: "POST",
        body: "original",
      })
    ).text(),
    "saved",
  )
  assert.deepEqual(bodies, ["original", "original"])
})

test("both real review launchers apply the isolated environment", async () => {
  const saved = { ...process.env }

  try {
    for (const name of [
      "studio-review-server.ts",
      "studio-review-guest-server.ts",
    ]) {
      process.env.STRIPE_SECRET_KEY = "fixture"
      process.env.TADA_PILOT_SECRET = "fixture"
      process.env.NEW_PROVIDER_SECRET = "fixture"
      process.env.PATH = "/usr/bin"
      const { configureReviewEnvironment } = await import(`./${name}`)
      configureReviewEnvironment(
        {
          stateDir: "/tmp/synthetic-review",
          siteDist: "/tmp/synthetic-site",
          ...options,
        },
        {
          jwt: "synthetic-jwt",
          managerPassword: "synthetic-password",
        },
      )
      assert.equal(process.env.STRIPE_SECRET_KEY, undefined)
      assert.equal(process.env.TADA_PILOT_SECRET, undefined)
      assert.equal(process.env.NEW_PROVIDER_SECRET, undefined)
      assert.equal(process.env.PATH, "/usr/bin")
      assert.equal(process.env.TADAZZ_BILLING_ENABLED, "false")
      assert.equal(process.env.JWT_SECRET, "synthetic-jwt")
    }
  } finally {
    for (const name of Object.keys(process.env)) {
      delete process.env[name]
    }
    Object.assign(process.env, saved)
  }
})
