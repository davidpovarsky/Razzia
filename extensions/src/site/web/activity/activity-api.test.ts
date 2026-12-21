import { describe, expect, it, vi } from "vitest"
import type {
  ActivityEvent,
  ActivityFilters,
} from "@razzia/common/types/activity"
vi.mock("../../adapters/client", () => ({
  SiteApiError: class extends Error {},
  siteKey: (...values: unknown[]) => values,
  siteRequest: vi.fn(),
}))
vi.mock("@razzia/web/lib/session", () => ({
  getToken: () => "synthetic-test-token",
}))
import {
  activityChunks,
  activityFrames,
  activityQuery,
  calendarDateUtc,
  currencyAmount,
  dateInZone,
  mergeActivityEvents,
  rawActivityRequest,
} from "./activity-api"

describe("activity date and numeric integrity", () => {
  it("converts an Israeli calendar day to UTC without changing the displayed date", () => {
    expect(calendarDateUtc("2026-12-04", "Asia/Jerusalem")).toBe(
      "2026-12-03T22:00:00.000Z",
    )
    expect(calendarDateUtc("2026-12-04", "Asia/Jerusalem", true)).toBe(
      "2026-12-04T21:59:59.999Z",
    )
    expect(
      dateInZone(new Date("2026-12-03T22:00:00.000Z"), "Asia/Jerusalem"),
    ).toBe("2026-12-04")
  })
  it("handles a 23-hour DST day and a 25-hour DST day", () => {
    const duration = (date: string) =>
      Date.parse(calendarDateUtc(date, "America/New_York", true)) -
      Date.parse(calendarDateUtc(date, "America/New_York")) +
      1
    expect(duration("2026-03-08")).toBe(23 * 3600_000)
    expect(duration("2026-11-01")).toBe(25 * 3600_000)
  })
  it("rejects invalid dates and zones", () => {
    expect(() => calendarDateUtc("2026-02-30", "UTC")).toThrow()
    expect(() => calendarDateUtc("2026-12-04", "unknown-zone")).toThrow()
    expect(() => calendarDateUtc("12/04/26", "UTC")).toThrow()
  })
  it("does not divide zero-decimal currencies by 100 or combine currencies", () => {
    expect(currencyAmount(1250, "USD", "en-US")).toBe("$12.50")
    expect(currencyAmount(1250, "JPY", "en-US")).toBe("¥1,250")
    expect(currencyAmount(1250, "KWD", "en-US")).toContain("1.250")
  })
})

describe("durable live feed", () => {
  const event = (eventId: string, sequence: number) =>
    ({ eventId, sequence }) as ActivityEvent
  it("deduplicates retries and sorts by durable cursor with bounded memory", () => {
    expect(
      mergeActivityEvents(
        [event("a", 1), event("b", 2)],
        [event("b", 2), event("c", 4)],
        2,
      ).map((item) => item.eventId),
    ).toEqual(["c", "b"])
  })
  it("preserves incomplete standard SSE chunks and ignores malformed frames", () => {
    const message = {
      type: "heartbeat",
      cursor: "42",
      generatedAt: "2026-12-04T00:00:00.000Z",
    }
    const first = activityFrames(
      `: comment\r\n\r\nevent: activity\r\ndata: ${JSON.stringify(message)}\r\n\r\ndata: {"type":`,
    )
    expect(first.messages).toEqual([message])
    expect(first.remainder).toBe('data: {"type":')
    expect(activityFrames(`${first.remainder}"bad"}\n\n`).messages).toEqual([])
  })
  it("rejects token-bearing non-activity URLs and attaches bearer only as a header", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("", { status: 200 }))
    vi.stubGlobal("fetch", request)
    await expect(
      rawActivityRequest("https://example.test/api/activity/events"),
    ).rejects.toThrow()
    await rawActivityRequest("/api/activity/stream?after=42")
    expect(request.mock.calls[0][0]).toBe("/api/activity/stream?after=42")
    expect(
      new Headers(request.mock.calls[0][1]?.headers).get("Authorization"),
    ).toBe("Bearer synthetic-test-token")
    vi.unstubAllGlobals()
  })
  it("serializes the full scoped filter set and excludes missing values", () => {
    const filters: ActivityFilters = {
      from: "2026-12-04T00:00:00.000Z",
      to: "2026-12-04T23:59:59.999Z",
      timezone: "UTC",
      actorClass: "customer",
      mode: "all",
      source: "all",
      limit: 50,
      tenantId: "synthetic-owner",
      q: "a&b",
    }
    const query = new URLSearchParams(
      activityQuery(filters, { cursor: "51", ignored: undefined }),
    )
    expect(query.get("q")).toBe("a&b")
    expect(query.get("tenantId")).toBe("synthetic-owner")
    expect(query.get("cursor")).toBe("51")
    expect(query.has("ignored")).toBe(false)
  })
})

function controlledActivityStream() {
  const state: {
    controller?: ReadableStreamDefaultController<Uint8Array>
  } = {}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      state.controller = controller
    },
  })
  const { controller } = state

  if (!controller) {
    throw new Error("The controlled activity stream did not start")
  }

  return { controller, reader: stream.getReader() }
}

describe("activity byte-stream lifecycle", () => {
  it("reads only on demand and exposes stream completion without another chunk", async () => {
    const { controller, reader } = controlledActivityStream()
    const owner = new AbortController()
    const read = vi.spyOn(reader, "read")
    const iterator = activityChunks(reader, owner.signal)[
      Symbol.asyncIterator
    ]()
    const firstChunk = Uint8Array.of(1)
    const secondChunk = Uint8Array.of(2)
    const first = iterator.next()

    expect(read).toHaveBeenCalledTimes(1)
    controller.enqueue(firstChunk)
    await expect(first).resolves.toEqual({ done: false, value: firstChunk })
    expect(read).toHaveBeenCalledTimes(1)
    controller.enqueue(secondChunk)
    expect(read).toHaveBeenCalledTimes(1)
    await expect(iterator.next()).resolves.toEqual({
      done: false,
      value: secondChunk,
    })
    expect(read).toHaveBeenCalledTimes(2)
    controller.close()
    await expect(iterator.next()).resolves.toEqual({
      done: true,
      value: undefined,
    })
    expect(read).toHaveBeenCalledTimes(3)
  })

  it("does not start a read for an already aborted stream owner", async () => {
    const { controller, reader } = controlledActivityStream()
    const owner = new AbortController()
    const read = vi.spyOn(reader, "read")
    const received: Uint8Array[] = []
    owner.abort()

    for await (const chunk of activityChunks(reader, owner.signal)) {
      received.push(chunk)
    }

    expect(received).toEqual([])
    expect(read).not.toHaveBeenCalled()
    controller.close()
  })

  it("delivers an already pending chunk once after abort and starts no further read", async () => {
    const { controller, reader } = controlledActivityStream()
    const owner = new AbortController()
    const read = vi.spyOn(reader, "read")
    const received: Uint8Array[] = []
    const chunk = Uint8Array.of(7)
    const finished = (async () => {
      for await (const value of activityChunks(reader, owner.signal)) {
        received.push(value)
      }
    })()

    expect(read).toHaveBeenCalledTimes(1)
    controller.enqueue(chunk)
    owner.abort()
    await finished
    expect(received).toEqual([chunk])
    expect(read).toHaveBeenCalledTimes(1)
    controller.close()
  })

  it("propagates the original reader failure without a replacement read", async () => {
    const { controller, reader } = controlledActivityStream()
    const owner = new AbortController()
    const read = vi.spyOn(reader, "read")
    const iterator = activityChunks(reader, owner.signal)[
      Symbol.asyncIterator
    ]()
    const failure = new Error("controlled activity read failure")
    const failedRead = expect(iterator.next()).rejects.toBe(failure)
    controller.error(failure)

    await failedRead
    expect(read).toHaveBeenCalledTimes(1)
  })

  it("preserves UTF-8 and unfinished SSE frames across byte-chunk boundaries", async () => {
    const { controller, reader } = controlledActivityStream()
    const owner = new AbortController()
    const heartbeat = {
      type: "heartbeat",
      cursor: "40",
      generatedAt: "2026-12-04T00:00:00.000Z",
    }
    const event = {
      type: "event",
      cursor: "41",
      generatedAt: "2026-12-04T00:00:01.000Z",
      event: { eventId: "שלום", sequence: 41 },
    }
    const unfinished = 'data: {"type":'
    const wire = new TextEncoder().encode(
      `data: ${JSON.stringify(heartbeat)}\r\n\r\ndata: ${JSON.stringify(event)}\n\n${unfinished}`,
    )
    const insideUtf8 = wire.findIndex((byte) => byte > 127) + 1
    expect(insideUtf8).toBeGreaterThan(0)
    controller.enqueue(wire.subarray(0, insideUtf8))
    controller.enqueue(wire.subarray(insideUtf8, -1))
    controller.enqueue(wire.subarray(-1))
    controller.close()
    const decoder = new TextDecoder()
    const messages: ReturnType<typeof activityFrames>["messages"] = []
    let remainder = ""

    for await (const chunk of activityChunks(reader, owner.signal)) {
      const { remainder: nextRemainder, messages: completeMessages } =
        activityFrames(`${remainder}${decoder.decode(chunk, { stream: true })}`)
      remainder = nextRemainder
      messages.push(...completeMessages)
    }

    expect(messages).toEqual([heartbeat, event])
    expect(messages.map((message) => message.cursor)).toEqual(["40", "41"])
    expect(remainder).toBe(unfinished)
  })
})
