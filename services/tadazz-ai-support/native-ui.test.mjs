import test from "node:test"
import assert from "node:assert/strict"
import { validNativeUi } from "./native-ui.mjs"
import { groundedResponder, retrieveSupportFacts } from "./answers.mjs"
import { mockSupportAnswer } from "./test-support.mjs"

test("native UI admits the original declarative components and only supplied target and fact IDs", () => {
  const source =
    'root = SupportCard("Title", [t, s, c, n, f, q, x])\nt = Text("Current help")\ns = Steps("Steps", ["First", "Second"])\nc = Checklist("Check", ["Preview"])\nn = Navigate("editor.title")\nf = LiveFact("room.status")\nq = Choice("How do I preview?")\nx = Comparison("Choices", ["A", "B"], [["one", "two"]])'
  assert.equal(validNativeUi(source, ["editor.title"], ["room.status"]), true)
  assert.equal(validNativeUi(source, [], ["room.status"]), false)
  assert.equal(validNativeUi(source, ["editor.title"], []), false)
})
test("native UI rejects malformed, cyclic, oversized and nonregistered structures", () => {
  for (const source of [
    'root = SupportCard("T", [Missing("x")])',
    'root = SupportCard("T", [n])\nn = n',
    'root = SupportCard("T", [n])',
    'root = SupportCard("T", [Text("<b>markup</b>")])',
    'root = SupportCard("T", [Text("https://example.test")])',
    'unused = Text("unused")\nroot = SupportCard("T", [])',
    'root = SupportCard("T", [Comparison("T", ["A", "B"], [["one"]])])',
    `root = SupportCard("T", [Text("${"x".repeat(6100)}")])`,
  ]) {
    assert.equal(validNativeUi(source, []), false)
  }
})
test("native responder generates a grounded JSON answer plus optional actual OpenUI Lang within the original reservation", async () => {
  const requests = []
  const respond = groundedResponder(
    { enabled: true, key: "synthetic", model: "gpt-test" },
    (_url, init) =>
      new Promise((resolve) => {
        const request = JSON.parse(init.body),
          input = JSON.parse(request.input)
        requests.push(request)
        const answer = {
          ...mockSupportAnswer(input.question, { evidence: input.evidence }),
          openUi:
            'root = SupportCard("Game title", [Steps("Edit", ["Change the title"])])',
        }

        resolve(
          new Response(
            JSON.stringify({
              status: "completed",
              usage: { input_tokens: 100, output_tokens: 50 },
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
  const answer = await respond("game title", {
    native: true,
    evidence: retrieveSupportFacts("game title"),
  })
  assert.ok(answer)
  assert.equal(validNativeUi(answer.openUi), true)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].max_output_tokens, 768)
  assert.deepEqual(requests[0].tools, [])
  assert.match(requests[0].instructions, /SupportCard/)
  assert.ok(requests[0].text.format.schema.required.includes("openUi"))
})
test("invalid optional UI keeps the valid grounded text instead of making a second model call", async () => {
  let calls = 0
  const respond = groundedResponder(
    { enabled: true, key: "synthetic", model: "gpt-test" },
    (_url, init) =>
      new Promise((resolve) => {
        calls += 1
        const input = JSON.parse(JSON.parse(init.body).input)
        const answer = {
          ...mockSupportAnswer(input.question, { evidence: input.evidence }),
          openUi: 'root = SupportCard("T", [Navigate("unknown.target")])',
        }

        resolve(
          new Response(
            JSON.stringify({
              status: "completed",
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
  const answer = await respond("game title", {
    native: true,
    evidence: retrieveSupportFacts("game title"),
  })
  assert.ok(answer?.text)
  assert.equal(answer.openUi, null)
  assert.equal(calls, 1)
})

test("native UI rejects every raw C0 code point inside quoted tokens", () => {
  for (let code = 0; code < 32; code += 1) {
    const value = `a${String.fromCodePoint(code)}b`
    const sources = [
      `root = SupportCard("Title", [Text("${value}")])`,
      `root = SupportCard("Title", [t])\nt = Text("${value}")`,
      `root = SupportCard("Title", [Navigate("${value}")])`,
      `root = SupportCard("Title", [LiveFact("${value}")])`,
    ]

    for (const source of sources) {
      assert.equal(
        validNativeUi(source, [value], [value]),
        false,
        `Raw C0 code point ${code} must not be accepted`,
      )
    }
  }
})

test("native UI preserves JSON-escaped controls and supplied opaque IDs", () => {
  for (let code = 0; code < 32; code += 1) {
    const value = `a${String.fromCodePoint(code)}b`
    const escaped = `a\\u${code.toString(16).padStart(4, "0")}b`
    assert.equal(
      validNativeUi(`root = SupportCard("Title", [Text("${escaped}")])`),
      code !== 0,
      `Escaped C0 code point ${code} must retain the display-text rule`,
    )

    const source = `root = SupportCard("Title", [Navigate("${escaped}"), LiveFact("${escaped}")])`
    assert.equal(validNativeUi(source, [value], [value]), true)
    assert.equal(validNativeUi(source, [], [value]), false)
    assert.equal(validNativeUi(source, [value], []), false)
  }

  for (const escaped of [
    '\\"',
    "\\\\",
    "\\/",
    "\\b",
    "\\f",
    "\\n",
    "\\r",
    "\\t",
  ]) {
    assert.equal(
      validNativeUi(`root = SupportCard("Title", [Text("a${escaped}b")])`),
      true,
      `Legal JSON escape ${escaped} must remain accepted`,
    )
  }
})
