import { describe, expect, it } from "vitest"
import { readNativeEvents } from "./support-chat"

const answer = {
  ok: true,
  handoff: false,
  answer: {
    text: "תשובה מבוססת",
    generated: true,
    uncertain: true,
    verificationRequired: true,
    citations: [{ id: "editor-title", title: "שם המשחק" }],
    navigationTargetIds: [],
    openUi: null,
  },
}
const frame = (event: string, data: unknown) =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
const collect = async (response: Response) => {
  const out = []
  for await (const event of readNativeEvents(response)) {
    out.push(event)
  }

  return out
}
const response = (text: string) =>
  new Response(text, { headers: { "content-type": "text/event-stream" } })
describe("native support event contract", () => {
  it("preserves Hebrew across arbitrary byte chunks and emits only declared progress and one answer", async () => {
    const bytes = new TextEncoder().encode(
      frame("progress", { kind: "compose" }) + frame("answer", answer),
    )
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 3) {
          controller.enqueue(bytes.slice(i, i + 3))
        }
        controller.close()
      },
    })
    expect(
      await collect(
        new Response(stream, {
          headers: { "content-type": "text/event-stream" },
        }),
      ),
    ).toEqual([
      { event: "progress", data: { kind: "compose" } },
      { event: "answer", data: answer },
    ])
  })
  it("rejects incomplete or extra terminal frames and an unavailable upstream", async () => {
    for (const text of [
      frame("progress", { kind: "lookup" }),
      frame("answer", answer) + frame("answer", answer),
      `${frame("answer", answer)}unfinished`,
      frame("progress", { kind: "hidden" }) + frame("answer", answer),
    ]) {
      await expect(collect(response(text))).rejects.toThrow()
    }
    await expect(
      collect(new Response("unavailable", { status: 503 })),
    ).rejects.toThrow()
  })
  it("rejects extra response authority fields, malformed navigation and oversized streams", async () => {
    await expect(
      collect(response(frame("answer", { ...answer, accountId: "other" }))),
    ).rejects.toThrow()
    await expect(
      collect(
        response(
          frame("answer", {
            ...answer,
            navigation: [
              {
                targetId: "editor.title",
                title: "Title",
                kind: "control",
                mode: "bridge",
                href: "https://example.test",
                url: "https://example.test",
              },
            ],
          }),
        ),
      ),
    ).rejects.toThrow()
    await expect(collect(response("x".repeat(32769)))).rejects.toThrow()
  })
  it("cancels and releases the service reader after invalid content", async () => {
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("invalid\n\n"))
      },
      cancel() {
        cancelled = true
      },
    })
    const body = new Response(stream, {
      headers: { "content-type": "text/event-stream" },
    })
    await expect(collect(body)).rejects.toThrow()
    expect(cancelled).toBe(true)
    expect(body.body?.locked).toBe(false)
  })
})
