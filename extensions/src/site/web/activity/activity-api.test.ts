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
    expect(activityFrames(first.remainder + '"bad"}\n\n').messages).toEqual([])
  })
  it("rejects token-bearing non-activity URLs and attaches bearer only as a header", async () => {
    const request = vi.fn().mockResolvedValue(new Response("", { status: 200 }))
    vi.stubGlobal("fetch", request)
    await expect(
      rawActivityRequest("https://example.test/api/activity/events"),
    ).rejects.toThrow()
    await rawActivityRequest("/api/activity/stream?after=42")
    expect(request.mock.calls[0][0]).toBe("/api/activity/stream?after=42")
    expect(request.mock.calls[0][1].headers.get("Authorization")).toBe(
      "Bearer synthetic-test-token",
    )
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
