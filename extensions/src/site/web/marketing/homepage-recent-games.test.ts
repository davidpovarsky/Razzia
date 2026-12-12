import assert from "node:assert/strict"
import { test } from "vitest"
import {
  HomepageAccountChangedError,
  homepageGameLinks,
  homepageRecentGames,
  readForHomepageAccount,
} from "./homepage-recent-games"

test("empty and single-game accounts do not gain synthetic cards", () => {
  assert.deepEqual(homepageRecentGames([]), [])
  const game = { id: "one", subject: "One", updatedAt: "2026-12-01" }
  assert.deepEqual(homepageRecentGames([game]), [game])
  assert.equal(homepageRecentGames([game])[0], game)
})

test("only the three most recently edited games survive a larger library", () => {
  const games = [
    { id: "oldest", subject: "Oldest", updatedAt: "2026-01-01" },
    { id: "third", subject: "Third", updatedAt: "2026-10-01" },
    { id: "newest", subject: "Newest", updatedAt: "2026-12-09" },
    { id: "second", subject: "Second", updatedAt: "2026-12-08" },
  ]
  assert.deepEqual(
    homepageRecentGames(games).map((game) => game.id),
    ["newest", "second", "third"],
  )
  assert.equal(games[0].id, "oldest")
})

test("native ordering remains stable for equal, absent and malformed timestamps", () => {
  const games = Object.freeze([
    Object.freeze({ id: "first", subject: "First", updatedAt: "bad-date" }),
    Object.freeze({ id: "second", subject: "Second" }),
    Object.freeze({ id: "new", subject: "New", updatedAt: "2026-12-09" }),
    Object.freeze({ id: "tie", subject: "Tie", updatedAt: "2026-12-09" }),
  ])
  assert.deepEqual(
    homepageRecentGames(games).map((game) => game.id),
    ["new", "tie", "first"],
  )
  assert.equal(games[0].id, "first")
})

test("edit and hosting links retain the native routes and encode the whole game id", () => {
  const id = "quiz/אב?owner=a&room=paid#frag"
  const links = homepageGameLinks(id)
  assert.equal(links.edit, `/manager/quizz/${encodeURIComponent(id)}`)
  const target = new URL(links.prepare, "https://example.test")
  assert.equal(target.pathname, "/studio/prepare")
  assert.equal(target.searchParams.get("quiz"), id)
  assert.deepEqual([...target.searchParams.keys()], ["quiz"])
  assert.equal(target.hash, "")
})

test("a verified account receives the original response without reshaping customer data", async () => {
  const response = Object.freeze({ quizz: [{ id: "one", subject: "שלום" }] })
  assert.equal(
    await readForHomepageAccount(
      "account-a",
      () => "account-a",
      () => Promise.resolve(response),
    ),
    response,
  )
})

test("logged-out requests are rejected before invoking the API", async () => {
  let called = false
  await assert.rejects(
    readForHomepageAccount(
      "",
      () => "",
      () => {
        called = true

        return Promise.resolve()
      },
    ),
    HomepageAccountChangedError,
  )
  assert.equal(called, false)
})

test("a different account cannot start a request using an old account's cache key", async () => {
  let called = false
  await assert.rejects(
    readForHomepageAccount(
      "account-a",
      () => "account-b",
      () => {
        called = true

        return Promise.resolve()
      },
    ),
    HomepageAccountChangedError,
  )
  assert.equal(called, false)
})

for (const nextAccount of ["account-b", ""]) {
  test(`a pending response is discarded after ${nextAccount ? "account switch" : "logout"}`, async () => {
    let current = "account-a"
    const { promise: response, resolve: finish } = Promise.withResolvers<{
      privateTitle: string
    }>()
    const request = readForHomepageAccount(
      "account-a",
      () => current,
      () => response,
    )
    current = nextAccount
    finish({ privateTitle: "Previous account game" })
    await assert.rejects(request, HomepageAccountChangedError)
  })
}

test("service failures keep the original error for the retry state", async () => {
  const failure = new Error("service unavailable")
  await assert.rejects(
    readForHomepageAccount(
      "account-a",
      () => "account-a",
      () => Promise.reject(failure),
    ),
    (error) => error === failure,
  )
})
