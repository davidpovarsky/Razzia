import { z } from "zod"

const targetId = z.string().regex(/^[a-z][a-z0-9.-]{1,100}$/u)

export const nativeAnswer = z.strictObject({
  text: z.string().min(1).max(700),
  generated: z.boolean(),
  uncertain: z.boolean(),
  verificationRequired: z.boolean(),
  citations: z
    .array(
      z.strictObject({
        id: targetId,
        title: z.string().min(1).max(240),
      }),
    )
    .max(4),
  navigationTargetIds: z.array(targetId).max(3),
  openUi: z.string().max(6000).nullable(),
})

export const nativeNavigation = z.strictObject({
  targetId,
  title: z.string().min(1).max(240),
  kind: z.enum(["page", "tab", "control", "panel", "dialog"]),
  mode: z.enum(["route", "bridge"]),
  href: z.string().max(500).startsWith("/"),
  url: z.string().max(550),
})

export const nativeResult = z.strictObject({
  ok: z.boolean(),
  code: z
    .enum(["unavailable", "invalid-request", "busy", "no-answer"])
    .optional(),
  handoff: z.boolean().optional(),
  answer: nativeAnswer.optional(),
  navigation: z.array(nativeNavigation).max(3).optional(),
})

export const nativeState = z.strictObject({
  ok: z.boolean(),
  code: z.enum(["unavailable"]).optional(),
  handoff: z.boolean().optional(),
  history: z
    .array(
      z.strictObject({
        role: z.enum(["user", "assistant"]),
        text: z.string().max(400),
      }),
    )
    .max(4)
    .optional(),
})

const progress = z.strictObject({
  kind: z.enum(["diagnostic", "lookup", "compose", "handoff"]),
})

export type NativeEvent =
  | { event: "progress"; data: z.infer<typeof progress> }
  | { event: "answer"; data: z.infer<typeof nativeResult> }

// Signed service events are still untrusted at the public boundary. No raw
// upstream text/headers, provider output, identities or private reasoning leaks.
export async function* readNativeEvents(
  response: Response,
): AsyncGenerator<NativeEvent> {
  if (
    !response.ok ||
    !response.headers.get("content-type")?.startsWith("text/event-stream") ||
    !response.body
  ) {
    throw Error("Support stream unavailable")
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  const chunks: AsyncIterable<Uint8Array> = {
    [Symbol.asyncIterator]: () => ({
      next: async (): Promise<IteratorResult<Uint8Array>> => {
        const chunk = await reader.read()

        return chunk.done
          ? { done: true, value: undefined }
          : { done: false, value: chunk.value }
      },
    }),
  }
  let pending = "",
    bytes = 0,
    count = 0,
    answered = false

  try {
    for await (const value of chunks) {
      bytes += value.byteLength

      if (bytes > 32768) {
        throw Error("Large support stream")
      }

      pending += decoder.decode(value, { stream: true })

      let boundary = pending.indexOf("\n\n")

      while (boundary !== -1) {
        const frame = pending.slice(0, boundary)

        pending = pending.slice(boundary + 2)
        count += 1

        if (count > 8 || answered) {
          throw Error("Invalid support stream")
        }

        const match = /^event: (progress|answer)\ndata: ([^\n]+)$/u.exec(frame)

        if (!match) {
          throw Error("Invalid support event")
        }

        const data: unknown = JSON.parse(match[2])

        if (match[1] === "progress") {
          yield { event: "progress", data: progress.parse(data) }
        } else {
          answered = true
          yield { event: "answer", data: nativeResult.parse(data) }
        }

        boundary = pending.indexOf("\n\n")
      }
    }

    pending += decoder.decode()

    if (!answered || pending.trim()) {
      throw Error("Incomplete support stream")
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
