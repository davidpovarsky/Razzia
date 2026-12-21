import {
  literal,
  string,
  number,
  enum as enumeration,
  strictObject,
  discriminatedUnion,
  type infer as Infer,
} from "zod"

export const RUNTIME_CAPTURE_MAX_WIDTH = 1920

export const RUNTIME_CAPTURE_MAX_HEIGHT = 1080

export const RUNTIME_CAPTURE_MAX_DATA_LENGTH = 6_000_000

export const RUNTIME_CAPTURE_TIMEOUT_MS = 5000

const identity = {
  v: literal(1),
  channel: string().regex(/^[a-f0-9]{64}$/u),
  captureId: string().regex(/^[a-f0-9]{64}$/u),
  roomId: string().max(1000),
  questionId: string().max(1000),
  role: enumeration(["manager", "player", "spectator"]),
  epoch: number().int().nonnegative(),
}
const dimensions = {
  width: number().int().min(1).max(RUNTIME_CAPTURE_MAX_WIDTH),
  height: number().int().min(1).max(RUNTIME_CAPTURE_MAX_HEIGHT),
}

export const runtimeCaptureIdentitySchema = strictObject(identity)

export const runtimeCaptureRequestSchema = discriminatedUnion("type", [
  strictObject({
    ...identity,
    type: literal("CAPTURE_REQUEST"),
    ...dimensions,
  }),
  strictObject({ ...identity, type: literal("CAPTURE_CANCEL") }),
])

export const runtimeCaptureResponseSchema = discriminatedUnion("type", [
  strictObject({
    ...identity,
    type: literal("CAPTURE_RESULT"),
    ...dimensions,
    dataUrl: string()
      .min(66)
      .max(RUNTIME_CAPTURE_MAX_DATA_LENGTH)
      .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/u),
  }),
  strictObject({
    ...identity,
    type: literal("CAPTURE_ERROR"),
    code: enumeration([
      "NOT_READY",
      "BUSY",
      "FAILED",
      "CANCELLED",
      "TIMEOUT",
      "LIMIT",
    ]),
  }),
])

export type RuntimeCaptureIdentity = Infer<typeof runtimeCaptureIdentitySchema>

export type RuntimeCaptureRequest = Infer<typeof runtimeCaptureRequestSchema>

export type RuntimeCaptureResponse = Infer<typeof runtimeCaptureResponseSchema>

/** Identity is bound to one admitted parent/renderer channel and current frame. */
export function sameRuntimeCaptureIdentity(
  a: RuntimeCaptureIdentity,
  b: RuntimeCaptureIdentity,
) {
  return (
    a.channel === b.channel &&
    a.captureId === b.captureId &&
    a.roomId === b.roomId &&
    a.questionId === b.questionId &&
    a.role === b.role &&
    a.epoch === b.epoch
  )
}

/** Read only the PNG signature and IHDR; the parent also decodes the bounded image. */
export function runtimeCapturePngDimensions(
  dataUrl: string,
): { width: number; height: number } | null {
  if (
    !dataUrl.startsWith("data:image/png;base64,") ||
    dataUrl.length > RUNTIME_CAPTURE_MAX_DATA_LENGTH
  ) {
    return null
  }

  try {
    const head = atob(dataUrl.slice(22, 66))

    if (
      head.length < 33 ||
      [137, 80, 78, 71, 13, 10, 26, 10].some(
        (n, i) => head.charCodeAt(i) !== n,
      ) ||
      head.slice(12, 16) !== "IHDR" ||
      head.charCodeAt(11) !== 13 ||
      head.charCodeAt(8) !== 0 ||
      head.charCodeAt(9) !== 0 ||
      head.charCodeAt(10) !== 0
    ) {
      return null
    }

    const read = (offset: number) =>
      head.charCodeAt(offset) * 0x1000000 +
      head.charCodeAt(offset + 1) * 0x10000 +
      head.charCodeAt(offset + 2) * 0x100 +
      head.charCodeAt(offset + 3)
    const width = read(16),
      height = read(20)

    return width > 0 &&
      width <= RUNTIME_CAPTURE_MAX_WIDTH &&
      height > 0 &&
      height <= RUNTIME_CAPTURE_MAX_HEIGHT
      ? { width, height }
      : null
  } catch {
    return null
  }
}
