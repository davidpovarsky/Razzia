import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import {
  loadSupportKnowledge,
  retrieveSupportKnowledge,
  groundedAnswerer,
  validateSupportAnswer,
  projectSupportFacts,
  supportHistory,
} from "./grounded-answer.mjs"
const path = new URL("./support-catalog.json", import.meta.url)
const digest = createHash("sha256").update(readFileSync(path)).digest("hex")
const knowledge = loadSupportKnowledge(path, digest)
const config = {
  key: "synthetic-not-a-provider-key",
  model: "gpt-5.4-nano",
  knowledge,
  inputRate: 1,
  outputRate: 4,
  reserve: 10000,
}
const answer = (e, targetIds = []) => ({
  text: "Set the response duration in the selected question.",
  evidenceIds: [e],
  targetIds,
  steps: ["Select the question", "Open timing"],
  checklist: [],
  choices: [],
  handoff: false,
})
const response = (v, usage = { input_tokens: 1000, output_tokens: 120 }) =>
  new Response(
    JSON.stringify({
      status: "completed",
      usage,
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(v) }],
        },
      ],
    }),
    { status: 200 },
  )
test("catalog approval and source-backed bilingual retrieval", () => {
  assert.equal(knowledge.length, 77)
  assert.throws(() => loadSupportKnowledge(path, "0".repeat(64)), /Unapproved/)
  assert.ok(
    retrieveSupportKnowledge(knowledge, "איך משנים את הטיימר?", "he").some(
      (e) => e.id === "editor-timer",
    ),
  )
  assert.ok(
    retrieveSupportKnowledge(knowledge, "import an Excel workbook", "en").some(
      (e) => e.id === "excel-import",
    ),
  )
  assert.ok(
    retrieveSupportKnowledge(
      knowledge,
      "איפה זה",
      "he",
      "איך משנים את הטיימר",
    ).some((e) => e.id === "editor-timer"),
  )
})
test("approved reservation rejects expensive models before any call", () => {
  let calls = 0
  assert.throws(
    () =>
      groundedAnswerer({ ...config, inputRate: 10 }, () => {
        calls++
        throw Error()
      }),
    /budget/,
  )
  assert.equal(calls, 0)
})
test("new grounded answer uses evidence and approved target, no account identifiers or raw logs", async () => {
  let calls = 0,
    actual
  const generate = groundedAnswerer(config, async (_url, init) => {
    calls++
    const request = JSON.parse(init.body),
      input = JSON.parse(request.input)
    assert.equal(request.store, false)
    assert.ok(request.max_output_tokens <= 480)
    assert.ok(input.evidence.some((e) => e.id === "editor-timer"))
    assert.ok(input.allowedTargets.includes("editor.timer"))
    assert.equal(input.allowedTargets.includes("editor.save"), false)
    assert.equal(JSON.stringify(input).includes("accountId"), false)
    assert.equal(JSON.stringify(input).includes("source_paths"), false)
    return response(answer("editor-timer", ["editor.timer"]))
  })
  const result = await generate({
    text: "How do I change the timer?",
    lang: "en",
    facts: { available: false },
    allowedTargets: ["editor.timer"],
    onUsage: (n) => (actual = n),
  })
  assert.equal(calls, 1)
  assert.equal(actual, 1480)
  assert.equal(result.text, answer("editor-timer").text)
  assert.deepEqual(result.targetIds, ["editor.timer"])
})
test("unknown evidence, unapproved navigation and arbitrary URLs are rejected", () => {
  const ev = [{ id: "editor-timer" }]
  assert.equal(validateSupportAnswer(answer("unknown"), ev, []), null)
  assert.equal(
    validateSupportAnswer(answer("editor-timer", ["editor.timer"]), ev, []),
    null,
  )
  assert.equal(
    validateSupportAnswer(
      { ...answer("editor-timer"), text: "Visit https://example.invalid" },
      ev,
      [],
    ),
    null,
  )
  assert.equal(
    validateSupportAnswer(
      { ...answer("editor-timer"), evidenceIds: [] },
      ev,
      [],
    ),
    null,
  )
})
test("provider failure, invalid result and reservation overrun do not produce a canned answer", async () => {
  for (const fetcher of [
    async () => new Response("", { status: 503 }),
    async () => response(answer("unknown")),
    async () =>
      response(answer("editor-timer"), {
        input_tokens: 10001,
        output_tokens: 1,
      }),
  ]) {
    const generate = groundedAnswerer(config, fetcher)
    assert.equal(
      await generate({
        text: "timer duration",
        lang: "en",
        facts: { available: false },
      }),
      null,
    )
  }
})
test("caller-ID facts exclude live private details; verified facts are minimized", () => {
  const a = {
    entitlement: { accountId: "private" },
    diagnostic: {
      available: true,
      liveRooms: 2,
      observedWindowMinutes: 15,
      coverageComplete: true,
      failures: { phone: 3, other: 999 },
      recentErrors: [{ code: "private" }],
    },
  }
  assert.deepEqual(projectSupportFacts(a, "caller_id_general"), {
    available: false,
  })
  assert.deepEqual(projectSupportFacts(a, "verified_web"), {
    available: true,
    windowMinutes: 15,
    coverageComplete: false,
    liveRooms: 2,
    failures: { phone: 3 },
  })
})
test("history is bounded, redacted and expires without persistent transcript", () => {
  let now = 0
  const h = supportHistory({ clock: () => now, ttl: 100, max: 2 })
  h.add("a", "email example@example.invalid", "first")
  assert.match(h.get("a")[0].user, /\[email\]/)
  h.add("a", "two", "two")
  h.add("a", "three", "three")
  assert.equal(h.get("a").length, 2)
  assert.deepEqual(h.get("b"), [])
  now = 101
  assert.deepEqual(h.get("a"), [])
})
