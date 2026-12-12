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
    (url, options) =>
      new Promise((resolve) => {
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

        resolve(
          new Response(
            JSON.stringify({
              status: "completed",
              usage: { input_tokens: 100, output_tokens: 25 },
              output: [
                {
                  type: "message",
                  content: [
                    { type: "output_text", text: JSON.stringify(answer) },
                  ],
                },
              ],
            }),
          ),
        )
      }),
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
  const checkMutation = async (mutate) => {
    const f = fixture(mutate)
    assert.equal(
      await f.responder("game title", {
        evidence: retrieveSupportFacts("game title"),
      }),
      null,
    )
    assert.equal(f.requests.length, 1)
  }

  await mutations.reduce(
    (previous, mutate) => previous.then(() => checkMutation(mutate)),
    Promise.resolve(),
  )
})

test("live snapshot citations require explicit uncertainty and verification", () => {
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
    () =>
      new Promise(() => {
        disabledCalls += 1
        throw Error("must not call")
      }),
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
      text: `user@example.test ${"x".repeat(800)}`,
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
  const responses = [
    new Response("", { status: 503 }),
    new Response("{broken"),
    new Response(JSON.stringify({ status: "incomplete", output: [] })),
  ]
  const checkResponse = async (response) => {
    const answer = groundedResponder(
      { enabled: true, key: "synthetic", model: "gpt-test" },
      () =>
        new Promise((resolve) => {
          resolve(response)
        }),
    )
    assert.equal(
      await answer("game title", {
        evidence: retrieveSupportFacts("game title"),
      }),
      null,
    )
  }

  await responses.reduce(
    (previous, response) => previous.then(() => checkResponse(response)),
    Promise.resolve(),
  )
})

test("answer validation rejects only NUL among C0 controls and preserves other text guards", () => {
  const evidence = retrieveSupportFacts("game title")
  const answer = mockSupportAnswer("game title", { evidence })

  for (const options of [{}, { channel: "voice" }, { native: true }]) {
    const value = options.native ? { ...answer, openUi: null } : answer

    assert.equal(validSupportAnswer(value, evidence, options), true)

    for (let code = 0; code < 32; code += 1) {
      const control = String.fromCodePoint(code)

      for (const text of [
        `${control}answer`,
        `an${control}swer`,
        `answer${control}`,
      ]) {
        assert.equal(
          validSupportAnswer({ ...value, text }, evidence, options),
          code !== 0,
          `C0 ${code}`,
        )
      }
    }

    for (const text of ["\\0", "\\u0000", "\\x00", "<1", "www"]) {
      assert.equal(
        validSupportAnswer({ ...value, text }, evidence, options),
        true,
      )
    }

    for (const text of ["HTTP:", "HtTpS:", "WwW.", "<A", "</Z", "<ſ", "</K"]) {
      assert.equal(
        validSupportAnswer({ ...value, text }, evidence, options),
        false,
      )
    }
  }
})

test("answer validation preserves native string coercion at the existing text read", () => {
  const evidence = retrieveSupportFacts("game title")
  const answer = mockSupportAnswer("game title", { evidence })
  const makeAnswer = (textValue) => {
    let reads = 0

    return {
      value: {
        ...answer,
        get text() {
          reads += 1

          return reads < 4 ? answer.text : textValue
        },
      },
      reads: () => reads,
    }
  }

  for (const [coerced, expected] of [
    ["ordinary answer", true],
    ["before\0after", false],
    ["HtTpS:", false],
    [42, true],
    [null, true],
    [false, true],
    [Symbol("answer"), TypeError],
    [{}, TypeError],
  ]) {
    const hints = []
    const input = makeAnswer({
      [Symbol.toPrimitive](hint) {
        hints.push(hint)

        return coerced
      },
    })

    if (expected === TypeError) {
      assert.throws(() => validSupportAnswer(input.value, evidence), TypeError)
    } else {
      assert.equal(validSupportAnswer(input.value, evidence), expected)
    }

    assert.equal(input.reads(), 4)
    assert.deepEqual(hints, ["string"])
  }

  const symbolInput = makeAnswer(Symbol("direct answer"))

  assert.throws(
    () => validSupportAnswer(symbolInput.value, evidence),
    TypeError,
  )
  assert.equal(symbolInput.reads(), 4)

  const failure = new Error("synthetic string conversion failure")
  const throwingInput = makeAnswer({
    [Symbol.toPrimitive]() {
      throw failure
    },
  })

  assert.throws(
    () => validSupportAnswer(throwingInput.value, evidence),
    (error) => error === failure,
  )
  assert.equal(throwingInput.reads(), 4)
})
