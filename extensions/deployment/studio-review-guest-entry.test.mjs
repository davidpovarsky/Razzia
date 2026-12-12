import assert from "node:assert/strict"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
import { renderReviewGuestEntry } from "./studio-review-guest-server.ts"

async function boot({
  requested = null,
  browser = "en-GB",
  saved,
  token,
  fail = false,
} = {}) {
  const html = renderReviewGuestEntry("test-nonce", requested, browser)
  const storage = new Map()

  if (saved) {
    storage.set("i18nextLng", saved)
  }

  if (token) {
    storage.set("token", token)
    storage.set("tadazz-review-guest-v1", "1")
  }

  const elements = Object.fromEntries(
    ["status", "retry", "en", "he"].map((id) => [
      id,
      {
        hidden: id === "retry",
        disabled: false,
        textContent: "",
        addEventListener(_name, handler) {
          this.click = handler
        },
      },
    ]),
  )
  const root = {}
  const calls = []
  const redirects = []
  const script = html.match(
    /<script nonce="test-nonce">([\s\S]*?)<\/script>/u,
  )?.[1]
  assert.ok(script)
  runInNewContext(script, {
    document: { documentElement: root, getElementById: (id) => elements[id] },
    navigator: { languages: [browser], language: browser },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    location: { replace: (path) => redirects.push(path) },
    fetch: (path) =>
      new Promise((resolve) => {
        calls.push(path)

        resolve({
          ok: !fail,
          json: () => Promise.resolve({ token: "new-test-token" }),
        })
      }),
  })
  await new Promise((resolve) => {
    setImmediate(resolve)
  })

  return { root, elements, storage, calls, redirects, html }
}

test("English link overrides Hebrew browser and stored language; reuses existing guest", async () => {
  const x = await boot({
    requested: "en",
    browser: "he-IL",
    saved: "he",
    token: "existing-test-token",
  })
  assert.match(x.html, /lang="en" dir="ltr"/u)
  assert.equal(x.root.lang, "en")
  assert.equal(x.root.dir, "ltr")
  assert.equal(x.storage.get("i18nextLng"), "en")
  assert.equal(x.storage.get("token"), "existing-test-token")
  assert.deepEqual(x.calls, ["/api/quizz"])
  assert.deepEqual(x.redirects, ["/studio/games"])
})

test("Hebrew link normalizes locale and provisions guest in Hebrew", async () => {
  const x = await boot({ requested: "he-IL", browser: "en-GB" })
  assert.equal(x.root.lang, "he")
  assert.equal(x.root.dir, "rtl")
  assert.equal(x.storage.get("i18nextLng"), "he")
  assert.equal(x.storage.get("tadazz-review-guest-v1"), "1")
  assert.deepEqual(x.calls, ["/api/review-guest-session"])
  assert.deepEqual(x.redirects, ["/studio/games"])
})

test("Main entrance offers both languages before opening a new session", async () => {
  const x = await boot({ browser: "he-IL" })
  assert.match(x.html, /id="en"[^>]*>English/u)
  assert.match(x.html, /id="he"[^>]*>עברית/u)
  assert.equal(x.root.lang, "he")
  assert.deepEqual(x.calls, [])
  await x.elements.en.click()
  assert.equal(x.root.lang, "en")
  assert.equal(x.storage.get("i18nextLng"), "en")
  assert.deepEqual(x.redirects, ["/studio/games"])
})

test("Returning guest can choose the other language without replacing its token", async () => {
  const x = await boot({
    browser: "en-GB",
    saved: "en",
    token: "existing-test-token",
  })
  await x.elements.he.click()
  assert.equal(x.storage.get("i18nextLng"), "he")
  assert.equal(x.storage.get("token"), "existing-test-token")
  assert.deepEqual(x.calls, ["/api/quizz"])
})

test("Unsupported query is ignored and retry is localized", async () => {
  const x = await boot({
    requested: "not-a-language",
    browser: "en-GB",
    fail: true,
  })
  assert.deepEqual(x.calls, [])
  await x.elements.en.click()
  assert.match(x.elements.status.textContent, /Unable to open/u)
  assert.equal(x.elements.retry.hidden, false)
  assert.equal(x.elements.en.disabled, false)
  assert.deepEqual(x.redirects, [])
})
