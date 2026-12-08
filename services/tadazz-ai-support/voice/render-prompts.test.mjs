import { test } from "node:test"
import assert from "node:assert/strict"
import { pcmToWav, render } from "./render-prompts.mjs"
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
