import { test } from "node:test"
import assert from "node:assert/strict"
import { SupportPolicy } from "./policy.mjs"
import { ChannelStore } from "./channel-store.mjs"
import { SupportRuntime } from "./runtime.mjs"
import { groundedResponder } from "./answers.mjs"
import { mockSupportAnswer } from "./test-support.mjs"

const NOW = Date.UTC(2026, 11, 10)
const principal = {
  verified: true,
  accountId: "usage-test-account",
  gameId: "usage-test-game",
}

function fixture(t, usage, config = {}) {
  const clock = () => NOW
  const policy = new SupportPolicy(
    ":memory:",
    { enabled: true, ...config },
    clock,
  )
  t.after(() => policy.close())
  const store = new ChannelStore(
    policy,
    "synthetic-usage-test-key-0123456789012345",
    clock,
  )
  let calls = 0
  const respond = groundedResponder(
    { enabled: true, key: "synthetic-provider-key", model: "gpt-test" },
    (_url, options) =>
      new Promise((resolve) => {
        calls += 1
        const input = JSON.parse(JSON.parse(options.body).input)
        const answer = mockSupportAnswer(input.question, {
          evidence: input.evidence,
          lang: input.lang,
        })

        resolve(
          new Response(
            JSON.stringify({
              status: "completed",
              usage,
              output: [
                {
                  type: "message",
                  content: [
                    { type: "output_text", text: JSON.stringify(answer) },
                  ],
                },
              ],
            }),
            { status: 200 },
          ),
        )
      }),
  )
  const runtime = new SupportRuntime({
    policy,
    store,
    clock,
    flags: { web: true },
    authority: () =>
      new Promise((resolve) => {
        resolve({
          entitlement: {
            ...principal,
            active: true,
            checkedAt: NOW,
            expiresAt: NOW + 3600000,
          },
          diagnostic: { available: true, liveRooms: 0, failures: {} },
        })
      }),
    respond,
  })
  assert.equal(
    store.bind({
      channel: "web",
      actor: "usage-test-conversation",
      principal,
      expiresAt: NOW + 3600000,
    }),
    true,
  )

  return {
    policy,
    calls: () => calls,
    turn: (eventId) =>
      runtime.handle({
        channel: "web",
        actor: "usage-test-conversation",
        eventId,
        text: "How do I join the game?",
        lang: "en",
      }),
    reservations: () =>
      policy.db
        .prepare(
          "SELECT micro_usd, settled FROM usage_reservations WHERE text_turns=1",
        )
        .all(),
  }
}

test("incomplete or invalid provider usage keeps the conservative reservation", async (t) => {
  const unknownUsage = [
    undefined,
    null,
    {},
    { input_tokens: 100 },
    { output_tokens: 25 },
    { input_tokens: null, output_tokens: 25 },
    { input_tokens: 100, output_tokens: null },
    { input_tokens: "100", output_tokens: 25 },
    { input_tokens: 100, output_tokens: false },
    { input_tokens: 1.5, output_tokens: 25 },
    { input_tokens: 100, output_tokens: -1 },
    { input_tokens: Number.MAX_SAFE_INTEGER + 1, output_tokens: 0 },
    { input_tokens: Number.MAX_SAFE_INTEGER, output_tokens: 1 },
  ]

  const checkUsage = async (index, usage) => {
    const f = fixture(t, usage)
    assert.equal((await f.turn("turn-1")).topic, "join")
    assert.equal(f.calls(), 1)
    const rows = f.reservations()
    assert.equal(rows.length, 1)
    assert.equal(
      rows[0].micro_usd,
      f.policy.config.textReserveMicroUsdPerTurn,
      `usage case ${index} must retain its reservation`,
    )
    assert.equal(rows[0].settled, 0)
  }

  await unknownUsage.reduce(
    (previous, usage, index) => previous.then(() => checkUsage(index, usage)),
    Promise.resolve(),
  )
})

test("complete integer usage settles once at the unchanged estimate", async (t) => {
  const completeUsage = [
    [{ input_tokens: 100, output_tokens: 25 }, 200],
    [{ input_tokens: 0, output_tokens: 0 }, 1],
  ]
  const checkUsage = async ([usage, expected]) => {
    const f = fixture(t, usage)
    assert.equal((await f.turn("turn-1")).topic, "join")
    const rows = f.reservations()
    assert.equal(rows.length, 1)
    assert.equal(rows[0].micro_usd, expected)
    assert.equal(rows[0].settled, 1)
    assert.equal(await f.turn("turn-1"), null)
    assert.equal(f.calls(), 1)
    assert.deepEqual(f.reservations(), rows)
  }

  await completeUsage.reduce(
    (previous, usageCase) => previous.then(() => checkUsage(usageCase)),
    Promise.resolve(),
  )
})

test("unknown usage reaches the local budget cap before another model call", async (t) => {
  const f = fixture(
    t,
    {},
    {
      globalDailyMicroUsd: 25000,
      emergencyDailyReserveMicroUsd: 5000,
    },
  )
  assert.equal((await f.turn("turn-1")).topic, "join")
  assert.equal((await f.turn("turn-2")).topic, "join")
  assert.equal((await f.turn("turn-3")).topic, "limit")
  assert.equal(f.calls(), 2)
  assert.equal(f.reservations().length, 2)
  assert.equal(
    f.policy.rollingUsage(86400000, NOW, principal.accountId).cost,
    20000,
  )
})
