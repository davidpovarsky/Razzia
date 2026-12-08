import { describe, expect, it } from "vitest"
import { resolveMediaByteRange } from "./media-byte-range"

describe("stored media byte ranges", () => {
  it.each([
    [undefined, 100, { status: 200, start: 0, end: 99 }],
    ["bytes=0-", 100, { status: 206, start: 0, end: 99 }],
    ["bytes=0-0", 100, { status: 206, start: 0, end: 0 }],
    ["bytes=20-31", 100, { status: 206, start: 20, end: 31 }],
    ["bytes=95-500", 100, { status: 206, start: 95, end: 99 }],
    ["bytes=-5", 100, { status: 206, start: 95, end: 99 }],
    ["bytes=-500", 100, { status: 206, start: 0, end: 99 }],
    [undefined, 0, { status: 200, start: 0, end: -1 }],
  ] as const)("resolves %s for %d bytes", (range, size, expected) => {
    expect(resolveMediaByteRange(range, size)).toEqual(expected)
  })

  it.each([
    "bytes=100-",
    "bytes=20-19",
    "bytes=-0",
    "bytes=-",
    "bytes=0-1,3-4",
    "bytes=9007199254740992-",
    "items=0-1",
    "bytes=x-y",
  ])("rejects unsatisfiable or unsupported range %s", (range) => {
    expect(resolveMediaByteRange(range, 100)).toEqual({ status: 416 })
  })

  it("rejects a byte range against an empty representation", () => {
    expect(resolveMediaByteRange("bytes=0-", 0)).toEqual({ status: 416 })
  })
})
