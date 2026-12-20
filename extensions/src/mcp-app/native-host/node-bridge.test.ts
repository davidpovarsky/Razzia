import { createServer, type Server } from "node:http"
import { afterEach, describe, expect, it } from "vitest"
import { runNativeNodeRequest } from "./node-bridge"

const servers: Server[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })))
})

async function listen(dispatch: (request: Request) => Promise<Response>) {
  const inFlight = new Set<Promise<void>>()
  const server = createServer((req, res) => {
    runNativeNodeRequest({ req, res, dispatch, inFlight, timeoutMs: 100 })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Missing test port")
  return `http://127.0.0.1:${address.port}`
}

function delayedStream() {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("data: first\n\n"))
      setTimeout(() => {
        try {
          controller.enqueue(new TextEncoder().encode("data: last\n\n"))
          controller.close()
        } catch {
          // The ordinary response deadline may have closed the socket.
        }
      }, 350).unref()
    },
  }), { headers: { "content-type": "text/event-stream; charset=utf-8" } })
}

describe("native activity stream response deadline", () => {
  it("allows an established activity SSE past the ordinary response deadline", async () => {
    const origin = await listen(async () => delayedStream())
    const response = await fetch(origin + "/api/activity/stream?after=3")
    expect(response.status).toBe(200)
    expect(await response.text()).toContain("data: last")
  })

  it.each([
    ["/api/activity/stream", "POST"],
    ["/api/activity/stream/", "GET"],
    ["/api/activity/other", "GET"],
    ["/api/activity/%73tream", "GET"],
  ])("keeps the ordinary deadline for %s %s", async (path, method) => {
    const origin = await listen(async () => delayedStream())
    await expect((async () => {
      const response = await fetch(origin + path, { method })
      await response.text()
    })()).rejects.toThrow()
  })

  it("keeps the ordinary dispatch deadline before a stream is established", async () => {
    const origin = await listen(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350))
      return delayedStream()
    })
    await expect(fetch(origin + "/api/activity/stream")).rejects.toThrow()
  })

  it("keeps the ordinary deadline for non-SSE responses on the activity path", async () => {
    const origin = await listen(async () => {
      const response = delayedStream()
      return new Response(response.body, { headers: { "content-type": "application/json" } })
    })
    await expect((async () => {
      const response = await fetch(origin + "/api/activity/stream")
      await response.text()
    })()).rejects.toThrow()
  })
})
