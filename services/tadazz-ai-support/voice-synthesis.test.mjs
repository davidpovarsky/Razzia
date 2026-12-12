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
  const fetcher = () =>
    new Promise(() => {
      calls += 1
      throw Error("no provider call expected")
    })
  const [disabled, unapproved, missingModel, missingVoice] = [
    { ...configuration, enabled: false },
    { ...configuration, approved: false },
    { ...configuration, model: undefined },
    { ...configuration, voices: {} },
  ]

  async function checkDisabledConfiguration(config) {
    assert.equal(
      await voiceSynthesizer(config, fetcher)("synthetic answer", {
        lang: "he",
      }),
      null,
    )
  }

  await checkDisabledConfiguration(disabled)
  await checkDisabledConfiguration(unapproved)
  await checkDisabledConfiguration(missingModel)
  await checkDisabledConfiguration(missingVoice)
  assert.equal(calls, 0)
})

test("dynamic speech passes fresh text and explicit language voice through existing PCM converter", async () => {
  const requests = []
  const synthesize = voiceSynthesizer(
    configuration,
    (_url, options) =>
      new Promise((resolveResponse) => {
        requests.push(JSON.parse(options.body))

        resolveResponse(new Response(Buffer.alloc(4800)))
      }),
  )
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
  const aborted = voiceSynthesizer(
    configuration,
    () =>
      new Promise((resolveResponse) => {
        calls += 1

        resolveResponse(new Response(Buffer.alloc(4800)))
      }),
  )
  assert.equal(
    await aborted("answer", { lang: "en", signal: AbortSignal.abort() }),
    null,
  )
  assert.equal(calls, 0)
  const [malformedPcm, rejectedProvider, oversizedPcm] = [
    new Response(Buffer.alloc(3)),
    new Response("", { status: 503 }),
    new Response(Buffer.alloc(41 * 48000)),
  ]

  async function checkUnusableResponse(response) {
    const synthesize = voiceSynthesizer(
      configuration,
      () =>
        new Promise((resolveResponse) => {
          resolveResponse(response)
        }),
    )
    assert.equal(await synthesize("answer", { lang: "en" }), null)
  }

  await checkUnusableResponse(malformedPcm)
  await checkUnusableResponse(rejectedProvider)
  await checkUnusableResponse(oversizedPcm)
})
