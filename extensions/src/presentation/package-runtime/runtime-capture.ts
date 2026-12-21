import {
  RUNTIME_CAPTURE_TIMEOUT_MS,
  runtimeCapturePngDimensions,
  runtimeCaptureRequestSchema,
  runtimeCaptureResponseSchema,
  sameRuntimeCaptureIdentity,
  type RuntimeCaptureIdentity,
  type RuntimeCaptureRequest,
  type RuntimeCaptureResponse,
} from "../../core/packages/capture-protocol"

export type RuntimeCaptureContext = Omit<
  RuntimeCaptureIdentity,
  "v" | "captureId"
>

export type RuntimeCaptureResult = Extract<
  RuntimeCaptureResponse,
  { type: "CAPTURE_RESULT" }
>

type CaptureRequest = Extract<
  RuntimeCaptureRequest,
  { type: "CAPTURE_REQUEST" }
>
interface PendingCapture {
  request: CaptureRequest
  finish: (result: RuntimeCaptureResult | Error) => void
}

/** A capture is bound to one live frame, independently of the renderer SDK counter. */
export class RuntimePosterCapture {
  private pending: PendingCapture | null = null

  private readonly send: (message: RuntimeCaptureRequest) => void

  constructor(send: (message: RuntimeCaptureRequest) => void) {
    this.send = send
  }

  request(
    context: RuntimeCaptureContext,
    viewport: { width: number; height: number },
    signal: AbortSignal,
  ): Promise<RuntimeCaptureResult> {
    signal.throwIfAborted()

    if (this.pending) {
      return Promise.reject(new Error("Preview capture already in progress"))
    }

    const captureId = Array.from(
      crypto.getRandomValues(new Uint8Array(32)),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("")
    const parsed = runtimeCaptureRequestSchema.parse({
      ...context,
      v: 1,
      captureId,
      type: "CAPTURE_REQUEST",
      ...viewport,
    })

    if (parsed.type !== "CAPTURE_REQUEST") {
      throw new Error("Invalid preview capture request")
    }

    return new Promise((resolve, reject) => {
      const finish = (result: RuntimeCaptureResult | Error) => {
        if (this.pending?.request !== parsed) {
          return
        }

        this.pending = null
        clearTimeout(timeout)
        signal.removeEventListener("abort", cancel)

        if (result instanceof Error) {
          try {
            const { width: _width, height: _height, ...identity } = parsed
            this.send({ ...identity, type: "CAPTURE_CANCEL" })
          } catch {
            // The document may already have left; local cleanup is complete.
          }

          reject(result)
        } else {
          resolve(result)
        }
      }
      const cancel = () =>
        finish(
          signal.reason instanceof Error
            ? signal.reason
            : new DOMException("Preview capture cancelled", "AbortError"),
        )
      const timeout = setTimeout(
        () =>
          finish(new DOMException("Preview capture timed out", "TimeoutError")),
        RUNTIME_CAPTURE_TIMEOUT_MS,
      )
      this.pending = { request: parsed, finish }
      signal.addEventListener("abort", cancel, { once: true })

      try {
        this.send(parsed)
      } catch (error) {
        finish(
          error instanceof Error
            ? error
            : new Error("Preview capture failed", { cause: error }),
        )
      }
    })
  }

  accept(input: unknown, context: RuntimeCaptureContext): boolean {
    if (
      typeof input !== "object" ||
      input === null ||
      !("type" in input) ||
      (input.type !== "CAPTURE_RESULT" && input.type !== "CAPTURE_ERROR")
    ) {
      return false
    }

    const { pending } = this

    if (!pending) {
      return true
    }

    const expected = pending.request

    if (
      !sameRuntimeCaptureIdentity(expected, {
        ...context,
        v: 1,
        captureId: expected.captureId,
      })
    ) {
      this.reset()

      return true
    }

    const parsed = runtimeCaptureResponseSchema.safeParse(input)

    if (!parsed.success || !sameRuntimeCaptureIdentity(expected, parsed.data)) {
      return true
    }

    const result = parsed.data

    if (result.type === "CAPTURE_ERROR") {
      pending.finish(new Error(`Preview capture failed: ${result.code}`))

      return true
    }

    const dimensions = runtimeCapturePngDimensions(result.dataUrl)

    if (
      !dimensions ||
      result.width !== expected.width ||
      result.height !== expected.height ||
      dimensions.width !== expected.width ||
      dimensions.height !== expected.height
    ) {
      pending.finish(new Error("Preview capture PNG dimensions do not match"))

      return true
    }

    pending.finish(result)

    return true
  }

  reset() {
    this.pending?.finish(
      new DOMException("Preview frame changed", "AbortError"),
    )
  }
}

type CaptureFrame = (signal: AbortSignal) => Promise<RuntimeCaptureResult>
const frames = new WeakMap<HTMLIFrameElement, CaptureFrame>()

export function registerRuntimeCapture(
  frame: HTMLIFrameElement,
  capture: CaptureFrame,
) {
  frames.set(frame, capture)

  return () => {
    if (frames.get(frame) === capture) {
      frames.delete(frame)
    }
  }
}

export function captureRuntimeFrame(
  frame: HTMLIFrameElement,
  signal: AbortSignal,
) {
  const capture = frames.get(frame)

  if (!capture || !frame.isConnected) {
    throw new Error("Preview frame has no admitted capture owner")
  }

  return capture(signal)
}
