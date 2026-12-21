import { afterEach, describe, expect, it, vi } from "vitest"
import type { RuntimeCaptureRequest } from "../../core/packages/capture-protocol"
import {
  RuntimePosterCapture,
  type RuntimeCaptureContext,
} from "./runtime-capture"

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=="
const context: RuntimeCaptureContext = {
  channel: "a".repeat(64),
  roomId: "preview",
  questionId: "question",
  role: "spectator",
  epoch: 4,
}

function harness() {
  const sent: RuntimeCaptureRequest[] = []
  const owner = new RuntimePosterCapture((message) => sent.push(message))
  const signal = new AbortController()
  const begin = () =>
    owner.request(context, { width: 1, height: 1 }, signal.signal)
  const reply = () => {
    const request = sent.find((message) => message.type === "CAPTURE_REQUEST")

    if (request?.type !== "CAPTURE_REQUEST") {
      throw new Error("Capture request is missing")
    }

    return { ...request, type: "CAPTURE_RESULT" as const, dataUrl: png }
  }

  return { owner, sent, signal, begin, reply }
}

afterEach(() => vi.useRealTimers())

describe("trusted frame poster capture owner", () => {
  it("accepts the exact current request and checks actual PNG dimensions", async () => {
    const { owner, sent, begin, reply } = harness()
    const result = begin()
    const response = reply()
    expect(owner.accept(response, context)).toBe(true)
    await expect(result).resolves.toEqual(response)
    expect(sent).toHaveLength(1)
    expect(owner.accept(response, context)).toBe(true)
  })

  it.each([
    { channel: "b".repeat(64) },
    { captureId: "b".repeat(64) },
    { roomId: "other" },
    { questionId: "other" },
    { role: "manager" },
    { epoch: 3 },
  ])(
    "does not let a mismatched identity settle an active capture: %j",
    async (mismatch) => {
      const { owner, begin, reply } = harness()
      const result = begin()
      const response = reply()
      owner.accept({ ...response, ...mismatch }, context)
      owner.accept(response, context)
      await expect(result).resolves.toEqual(response)
    },
  )

  it("rejects a PNG header whose dimensions disagree with the admitted viewport", async () => {
    const { owner, begin, reply } = harness()
    const result = begin()
    const rejected = expect(result).rejects.toThrow(
      "PNG dimensions do not match",
    )
    const bytes = Uint8Array.from(atob(png.slice(22)), (character) =>
      character.charCodeAt(0),
    )
    bytes[19] = 2
    const dataUrl = `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`
    owner.accept({ ...reply(), dataUrl }, context)
    await rejected
  })

  it("ignores non-PNG and extra authority fields without consuming the pending request", async () => {
    const { owner, begin, reply } = harness()
    const result = begin()
    const response = reply()
    owner.accept(
      { ...response, dataUrl: "data:image/svg+xml;base64,PHN2Zy8+" },
      context,
    )
    owner.accept({ ...response, accountId: "foreign" }, context)
    owner.accept(response, context)
    await expect(result).resolves.toEqual(response)
  })

  it.each(["abort", "reset", "timeout"])(
    "cancels and releases its pending waiter on %s",
    async (mode) => {
      vi.useFakeTimers()
      const { owner, signal, sent, begin } = harness()
      const result = begin()
      const rejected = expect(result).rejects.toMatchObject({
        name: mode === "timeout" ? "TimeoutError" : "AbortError",
      })

      if (mode === "abort") {
        signal.abort()
      } else if (mode === "reset") {
        owner.reset()
      } else {
        await vi.advanceTimersByTimeAsync(5000)
      }

      await rejected
      expect(
        sent.filter((message) => message.type === "CAPTURE_CANCEL"),
      ).toHaveLength(1)
      owner.reset()
      expect(
        sent.filter((message) => message.type === "CAPTURE_CANCEL"),
      ).toHaveLength(1)
    },
  )

  it("limits each frame to one pending capture and preserves the original waiter", async () => {
    const { owner, begin, reply } = harness()
    const first = begin()
    await expect(begin()).rejects.toThrow("already in progress")
    const response = reply()
    owner.accept(response, context)
    await expect(first).resolves.toEqual(response)
  })

  it("invalidates a capture when the current question changes before a reply", async () => {
    const { owner, begin, reply } = harness()
    const result = begin()
    const rejected = expect(result).rejects.toMatchObject({
      name: "AbortError",
    })
    owner.accept(reply(), { ...context, questionId: "next-question" })
    await rejected
  })

  it("rejects an explicit child capture failure without authorizing a gameplay action", async () => {
    const { owner, begin, reply } = harness()
    const result = begin()
    const rejected = expect(result).rejects.toThrow("FAILED")
    const {
      width: _width,
      height: _height,
      dataUrl: _data,
      ...identity
    } = reply()
    owner.accept(
      { ...identity, type: "CAPTURE_ERROR", code: "FAILED" },
      context,
    )
    await rejected
    expect(owner.accept({ type: "ANSWER_INTENT" }, context)).toBe(false)
  })
})
