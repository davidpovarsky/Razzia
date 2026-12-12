import { test } from "node:test"
import assert from "node:assert/strict"
import {
  retrieveSupportFacts,
  groundedResponder,
  validSupportAnswer,
} from "./answers.mjs"
import { mockSupportAnswer } from "./test-support.mjs"

function fixture(transform = (value) => value) {
  const requests = []
  const responder = groundedResponder(
    { enabled: true, key: "synthetic-key", model: "gpt-test" },
    async (url, options) => {
      const body = JSON.parse(options.body)
      const input = JSON.parse(body.input)
      requests.push({ url, body, input, options })
      const answer = transform(
        mockSupportAnswer(input.question, {
          evidence: input.evidence,
          lang: input.lang,
        }),
        input,
      )
      return new Response(
        JSON.stringify({
          status: "completed",
          usage: { input_tokens: 100, output_tokens: 25 },
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: JSON.stringify(answer) }],
            },
          ],
        }),
      )
    },
  )
  return { requests, responder }
}

test("knowledge retrieval uses original bilingual facts and excludes internal paths and routes", () => {
  for (const [text, lang, id] of [
    ["Game title", "en", "editor-title"],
    ["שם המשחק", "he", "editor-title"],
  ]) {
    const facts = retrieveSupportFacts(text, lang)
    assert.equal(facts[0].id, id)
    assert.ok(facts[0].facts.length)
    assert.ok(!JSON.stringify(facts).includes("source_paths"))
    assert.ok(!JSON.stringify(facts).includes("packages/"))
    assert.ok(facts.every((fact) => !Object.hasOwn(fact, "route")))
  }
  assert.deepEqual(retrieveSupportFacts("weather in Antarctica"), [])
  assert.deepEqual(retrieveSupportFacts("I tried that"), [])
  assert.deepEqual(retrieveSupportFacts("זה לא עבד"), [])
  assert.ok(
    retrieveSupportFacts("saving").some((entry) => entry.id === "editor-save"),
  )
})

test("generated answer uses current question and bounded evidence without a topic selector", async () => {
  const f = fixture()
  let usage = null
  const first = await f.responder("How do I change the game title?", {
    evidence: retrieveSupportFacts("game title"),
    lang: "en",
    onUsage: (cost) => {
      usage = cost
    },
  })
  const second = await f.responder("איך משנים את שם המשחק?", {
    evidence: retrieveSupportFacts("שם המשחק", "he"),
    lang: "he",
  })
  assert.ok(first && second)
  assert.notEqual(first.text, second.text)
  assert.match(second.text, /תשובה/)
  assert.equal(usage, 200)
  assert.equal(f.requests.length, 2)
  assert.equal(f.requests[0].body.store, false)
  assert.deepEqual(f.requests[0].body.tools, [])
  assert.equal(f.requests[0].body.text.format.name, "grounded_support_answer")
  assert.equal(f.requests[0].options.redirect, "error")
})

test("invalid citation, extra authority field, URL, or arbitrary navigation cannot reach a customer", async () => {
  const mutations = [
    (value) => ({ ...value, sourceIds: ["not-in-retrieved-evidence"] }),
    (value) => ({ ...value, accountId: "other-tenant" }),
    (value) => ({ ...value, text: "Open https://untrusted.example/" }),
    (value) => ({ ...value, navigationTargetIds: ["admin.delete-everything"] }),
    (value) => ({ ...value, sourceIds: [] }),
  ]
  for (const mutate of mutations) {
    const f = fixture(mutate)
    assert.equal(
      await f.responder("game title", {
        evidence: retrieveSupportFacts("game title"),
      }),
      null,
    )
    assert.equal(f.requests.length, 1)
  }
})

test("live snapshot citations require explicit uncertainty and verification", async () => {
  const evidence = retrieveSupportFacts("phone-join")
  assert.ok(evidence.some((entry) => entry.verificationRequired))
  const answer = mockSupportAnswer("telephone", {
    evidence: evidence.filter((entry) => entry.verificationRequired),
  })
  assert.equal(validSupportAnswer(answer, evidence), true)
  assert.equal(
    validSupportAnswer({ ...answer, uncertain: false }, evidence),
    false,
  )
  assert.equal(
    validSupportAnswer({ ...answer, verificationRequired: false }, evidence),
    false,
  )
})

test("empty knowledge, disabled provider, aborted request and insufficient reservation spend nothing", async () => {
  const f = fixture()
  const evidence = retrieveSupportFacts("game title")
  assert.equal(await f.responder("game title", { evidence: [] }), null)
  assert.equal(
    await f.responder("game title", { evidence, signal: AbortSignal.abort() }),
    null,
  )
  assert.equal(
    await f.responder("game title", { evidence, maxCostMicroUsd: 100 }),
    null,
  )
  let disabledCalls = 0
  const disabled = groundedResponder(
    { enabled: false, key: "synthetic", model: "gpt-test" },
    async () => {
      disabledCalls += 1
      throw Error("must not call")
    },
  )
  assert.equal(await disabled("game title", { evidence }), null)
  assert.equal(disabledCalls, 0)
  assert.equal(f.requests.length, 0)
})

test("provider request redacts identifiers and bounds conversation without account or game state", async () => {
  const f = fixture()
  const evidence = retrieveSupportFacts("game title")
  const answer = await f.responder("game title user@example.test 12345678901", {
    evidence,
    history: Array.from({ length: 10 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      text: "user@example.test " + "x".repeat(800),
    })),
  })
  assert.ok(answer)
  const payload = f.requests[0].body.input
  assert.ok(!payload.includes("user@example.test"))
  assert.ok(!payload.includes("12345678901"))
  assert.ok(f.requests[0].input.conversation.length <= 4)
  assert.ok(
    f.requests[0].input.conversation.every((turn) => turn.text.length <= 400),
  )
  assert.ok(!Object.hasOwn(f.requests[0].input, "accountId"))
  assert.ok(!Object.hasOwn(f.requests[0].input, "gameId"))
})

test("provider failure never falls back to a prepared knowledge answer", async () => {
  for (const response of [
    new Response("", { status: 503 }),
    new Response("{broken"),
    new Response(JSON.stringify({ status: "incomplete", output: [] })),
  ]) {
    const answer = groundedResponder(
      { enabled: true, key: "synthetic", model: "gpt-test" },
      async () => response,
    )
    assert.equal(
      await answer("game title", {
        evidence: retrieveSupportFacts("game title"),
      }),
      null,
    )
  }
})
