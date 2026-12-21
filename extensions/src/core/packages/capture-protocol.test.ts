import { describe, expect, it } from "vitest"
import {
  runtimeCaptureIdentitySchema,
  runtimeCaptureRequestSchema,
  runtimeCaptureResponseSchema,
  runtimeCapturePngDimensions,
  sameRuntimeCaptureIdentity,
  RUNTIME_CAPTURE_MAX_DATA_LENGTH,
} from "./capture-protocol"

const identity = {
  v: 1 as const,
  channel: "a".repeat(64),
  captureId: "b".repeat(64),
  roomId: "poster-room",
  questionId: "poster-question",
  role: "spectator" as const,
  epoch: 7,
}
const request = {
  ...identity,
  type: "CAPTURE_REQUEST",
  width: 960,
  height: 540,
}
const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=="

describe("isolated frame capture protocol", () => {
  it("uses a separate request identity without changing the renderer sequence", () => {
    expect(runtimeCaptureRequestSchema.parse(request)).toEqual(request)
    expect(
      runtimeCaptureRequestSchema.parse({ ...identity, type: "CAPTURE_CANCEL" })
        .type,
    ).toBe("CAPTURE_CANCEL")
    expect(
      runtimeCaptureRequestSchema.safeParse({ ...request, sequence: 8 })
        .success,
    ).toBe(false)
  })
  it.each([
    { width: 0 },
    { height: 0 },
    { width: 1921 },
    { height: 1081 },
    { width: 1.5 },
    { height: Number.POSITIVE_INFINITY },
  ])("rejects invalid dimensions %j", (change) => {
    expect(
      runtimeCaptureRequestSchema.safeParse({ ...request, ...change }).success,
    ).toBe(false)
  })
  it("requires exact channel, capture, room, question, role and epoch", () => {
    expect(sameRuntimeCaptureIdentity(identity, { ...identity })).toBe(true)
    for (const change of [
      { channel: "c".repeat(64) },
      { captureId: "c".repeat(64) },
      { roomId: "another" },
      { questionId: "another" },
      { role: "player" as const },
      { epoch: 8 },
    ]) {
      expect(
        sameRuntimeCaptureIdentity(identity, { ...identity, ...change }),
      ).toBe(false)
    }
    expect(
      runtimeCaptureIdentitySchema.safeParse({
        ...identity,
        captureId: "b".repeat(63),
      }).success,
    ).toBe(false)
  })
  it("accepts only bounded PNG responses and fixed failure codes", () => {
    const response = {
      ...identity,
      type: "CAPTURE_RESULT",
      width: 1,
      height: 1,
      dataUrl: png,
    }
    expect(runtimeCaptureResponseSchema.parse(response)).toEqual(response)
    expect(
      runtimeCaptureResponseSchema.safeParse({
        ...response,
        dataUrl: png.replace("image/png", "image/svg+xml"),
      }).success,
    ).toBe(false)
    expect(
      runtimeCaptureResponseSchema.safeParse({
        ...response,
        dataUrl: `data:image/png;base64,${"A".repeat(RUNTIME_CAPTURE_MAX_DATA_LENGTH)}`,
      }).success,
    ).toBe(false)
    expect(
      runtimeCaptureResponseSchema.safeParse({
        ...response,
        url: "https://example.com/private",
      }).success,
    ).toBe(false)
    expect(
      runtimeCaptureResponseSchema.safeParse({
        ...identity,
        type: "CAPTURE_ERROR",
        code: "FAILED",
      }).success,
    ).toBe(true)
    expect(
      runtimeCaptureResponseSchema.safeParse({
        ...identity,
        type: "CAPTURE_ERROR",
        code: "READ_PARENT_DOCUMENT",
      }).success,
    ).toBe(false)
  })
  it("reads PNG dimensions independently of claimed response dimensions", () => {
    expect(runtimeCapturePngDimensions(png)).toEqual({ width: 1, height: 1 })
    const bytes = Buffer.from(png.slice(22), "base64")
    bytes.writeUInt32BE(1921, 16)
    expect(
      runtimeCapturePngDimensions(
        `data:image/png;base64,${bytes.toString("base64")}`,
      ),
    ).toBeNull()
  })
  it("rejects invalid signatures, base64 and incomplete headers", () => {
    expect(runtimeCapturePngDimensions("data:image/png;base64,AAAA")).toBeNull()
    expect(
      runtimeCapturePngDimensions(`data:image/png;base64,${"!".repeat(44)}`),
    ).toBeNull()
    expect(
      runtimeCapturePngDimensions(`data:text/plain;base64,${png.slice(22)}`),
    ).toBeNull()
    const bytes = Buffer.from(png.slice(22), "base64")
    bytes[12] = 0
    expect(
      runtimeCapturePngDimensions(
        `data:image/png;base64,${bytes.toString("base64")}`,
      ),
    ).toBeNull()
  })
})
