import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { pcmToWav, render, renderTts } from "./render-prompts.mjs"
import { validWav } from "../model.mjs"
test("fixed prompt PCM converts to bounded mono telephone WAV", () => {
  const b = Buffer.alloc(48000)
  assert.ok(validWav(pcmToWav(b)))
  assert.throws(() => pcmToWav(Buffer.alloc(5)))
})
test("synthetic realtime render protocol uses fixed prompt and completes", async () => {
  class Fake extends EventTarget {
    constructor() {
      super()
      setTimeout(() => this.emit({ type: "session.created" }), 0)
    }
    emit(o) {
      this.dispatchEvent(
        new MessageEvent("message", { data: JSON.stringify(o) }),
      )
    }
    send(raw) {
      const v = JSON.parse(raw)

      if (v.type === "session.update") {
        assert.deepEqual(v.session.tools, [])
        queueMicrotask(() => this.emit({ type: "session.updated" }))
      }

      if (v.type === "response.create") {
        assert.equal(
          v.response.input[0].content[0].text,
          "Read this exact text aloud: Approved fixed text.",
        )
        queueMicrotask(() => {
          this.emit({
            type: "response.output_audio.delta",
            delta: Buffer.alloc(48000).toString("base64"),
          })
          this.emit({
            type: "response.output_audio_transcript.done",
            transcript: "Approved fixed text.",
          })
          this.emit({
            type: "response.done",
            response: { status: "completed" },
          })
        })
      }
    }
    close() {
      this.readyState = 3
    }
  }

  const result = await render("Approved fixed text.", "synthetic", (_, o) => {
    assert.equal(o.headers.Authorization, "Bearer synthetic")

    return new Fake()
  })
  assert.ok(validWav(result.wav))
  assert.equal(result.transcript, "Approved fixed text.")
})

test("fixed prompt validation and socket construction reject through promises", async () => {
  let constructed = 0
  const factory = () => {
    constructed += 1
    throw Error("synthetic construction failure")
  }
  const invalid = render(null, "synthetic", factory)
  assert.ok(invalid instanceof Promise)
  await assert.rejects(invalid, /Invalid fixed prompt/)
  assert.equal(constructed, 0)
  const failed = render("Approved fixed text.", "synthetic", factory)
  assert.ok(failed instanceof Promise)
  await assert.rejects(failed, /synthetic construction failure/)
  assert.equal(constructed, 1)
})

test("renderTts uses gpt-4o-mini-tts HTTP PCM endpoint and outputs valid 8kHz mono WAV", async () => {
  let seenUrl = null
  let seenBody = null
  function arrayBuffer() {
    return new Promise((resolveBuffer) => {
      const buf = Buffer.alloc(48002)

      resolveBuffer(
        buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      )
    })
  }

  function fetcher(url, init) {
    return new Promise((resolveResponse) => {
      seenUrl = url
      assert.equal(init.method, "POST")
      assert.equal(init.headers.Authorization, "Bearer synthetic-key")
      seenBody = JSON.parse(init.body)

      resolveResponse({
        ok: true,
        status: 200,
        arrayBuffer,
      })
    })
  }

  const result = await renderTts("Approved fixed text.", "synthetic-key", {
    model: "gpt-4o-mini-tts",
    lang: "he",
    fetcher,
  })
  assert.equal(seenUrl, "https://api.openai.com/v1/audio/speech")
  assert.equal(seenBody.model, "gpt-4o-mini-tts")
  assert.equal(seenBody.response_format, "pcm")
  assert.equal(seenBody.input, "Approved fixed text.")
  assert.ok(
    typeof seenBody.instructions === "string" &&
      seenBody.instructions.includes("Hebrew"),
  )
  assert.ok(validWav(result.wav))
  assert.equal(result.transcript, "Approved fixed text.")
})

test("prompts.json contains all 20 bilingual topics including shared-line topics", () => {
  const prompts = JSON.parse(
    readFileSync(new URL("./prompts.json", import.meta.url), "utf8"),
  )
  const expectedShared = [
    "lang_select",
    "shared_menu",
    "support_greeting",
    "extra_verify",
    "return_to_game",
  ]
  assert.equal(Object.keys(prompts.en).length, 20)
  assert.equal(Object.keys(prompts.he).length, 20)
  assert.deepEqual(
    Object.keys(prompts.en).sort(),
    Object.keys(prompts.he).sort(),
  )
  for (const topic of expectedShared) {
    assert.ok(
      typeof prompts.en[topic] === "string" && prompts.en[topic].length > 5,
    )
    assert.ok(
      typeof prompts.he[topic] === "string" && prompts.he[topic].length > 5,
    )
  }
})
