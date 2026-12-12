import { test } from "node:test"
import assert from "node:assert/strict"
import { voiceSynthesizer, validReplyWav } from "./voice-synthesis.mjs"

const configuration = {
  enabled: true,
  approved: true,
  key: "synthetic-key",
  model: "gpt-test-tts",
  voices: { he: "reviewed-he", en: "reviewed-en" },
}

test("dynamic speech requires explicit enablement and approved configured language voice", async () => {
  let calls = 0
  const fetcher = async () => {
    calls += 1
    throw Error("no provider call expected")
  }
  for (const config of [
    { ...configuration, enabled: false },
    { ...configuration, approved: false },
    { ...configuration, model: undefined },
    { ...configuration, voices: {} },
  ]) {
    assert.equal(
      await voiceSynthesizer(config, fetcher)("synthetic answer", {
        lang: "he",
      }),
      null,
    )
  }
  assert.equal(calls, 0)
})

test("dynamic speech passes fresh text and explicit language voice through existing PCM converter", async () => {
  const requests = []
  const synthesize = voiceSynthesizer(configuration, async (_url, options) => {
    requests.push(JSON.parse(options.body))
    return new Response(Buffer.alloc(4800))
  })
  const first = await synthesize("תשובה חדשה מתוך הידע.", { lang: "he" })
  const second = await synthesize("A different answer for this turn.", {
    lang: "en",
  })
  assert.ok(validReplyWav(first))
  assert.ok(validReplyWav(second))
  assert.equal(first.readUInt32LE(24), 8000)
  assert.equal(requests[0].voice, "reviewed-he")
  assert.equal(requests[1].voice, "reviewed-en")
  assert.equal(requests[0].input, "תשובה חדשה מתוך הידע.")
  assert.notEqual(requests[0].input, requests[1].input)
  assert.equal(requests[0].response_format, "pcm")
})

test("aborted, malformed or oversized speech yields no playback audio", async () => {
  let calls = 0
  const aborted = voiceSynthesizer(configuration, async () => {
    calls += 1
    return new Response(Buffer.alloc(4800))
  })
  assert.equal(
    await aborted("answer", { lang: "en", signal: AbortSignal.abort() }),
    null,
  )
  assert.equal(calls, 0)
  for (const response of [
    new Response(Buffer.alloc(3)),
    new Response("", { status: 503 }),
    new Response(Buffer.alloc(41 * 48000)),
  ]) {
    const synthesize = voiceSynthesizer(configuration, async () => response)
    assert.equal(await synthesize("answer", { lang: "en" }), null)
  }
})
