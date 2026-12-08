import "./capture-csp-admission"
import { number, enum as enumeration, type infer as Infer } from "zod"
import {
  RUNTIME_CAPTURE_MAX_DATA_LENGTH,
  RUNTIME_CAPTURE_TIMEOUT_MS,
  runtimeCaptureIdentitySchema,
  runtimeCapturePngDimensions,
  runtimeCaptureRequestSchema,
  type RuntimeCaptureIdentity,
  type RuntimeCaptureRequest,
  type RuntimeCaptureResponse,
  sameRuntimeCaptureIdentity,
} from "../../core/packages/capture-protocol"
import { rasterizePreview, captureBlobDataUrl } from "./capture-raster"

const captureIdentitySchema = runtimeCaptureIdentitySchema.strip()
const parentContextSchema = runtimeCaptureIdentitySchema
  .omit({ captureId: true })
  .extend({
    sequence: number().int().positive(),
    type: enumeration(["BOOTSTRAP", "STATE_SNAPSHOT", "DISPOSE"]),
  })
  .strip()
type Binding = Infer<typeof parentContextSchema> & { origin: string }
type Capture = Extract<RuntimeCaptureRequest, { type: "CAPTURE_REQUEST" }>
type CaptureFailure = Extract<
  RuntimeCaptureResponse,
  { type: "CAPTURE_ERROR" }
>["code"]

function readyRoot(root: HTMLElement, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let paint = 0
    let scheduled = false
    const observer = new MutationObserver(check)
    const finish = (error?: Error) => {
      observer.disconnect()
      cancelAnimationFrame(paint)
      signal.removeEventListener("abort", cancel)

      if (error) {
        reject(error)
      } else {
        resolve()
      }
    }
    const cancel = () =>
      finish(new DOMException("Capture cancelled", "AbortError"))
    function check() {
      if (signal.aborted) {
        cancel()

        return
      }

      if (!scheduled && root.childNodes.length) {
        scheduled = true
        void document.fonts.ready.then(
          () => {
            if (signal.aborted) {
              cancel()

              return
            }

            paint = requestAnimationFrame(() => {
              paint = requestAnimationFrame(() => finish())
            })
          },
          () => finish(new Error("Capture fonts unavailable")),
        )
      }
    }
    signal.addEventListener("abort", cancel, { once: true })
    observer.observe(root, { childList: true })
    check()
  })
}

/** First-party document service, independent of the immutable package's SDK version. */
export function installPackageCaptureBridge(allowedParents: readonly string[]) {
  const origins = new Set(
    allowedParents.filter((origin) => {
      try {
        const url = new URL(origin)

        return (
          ["http:", "https:"].includes(url.protocol) && url.origin === origin
        )
      } catch {
        return false
      }
    }),
  )
  let binding: Binding | null = null
  let disposed = false
  let active: {
    request: Capture
    abort: AbortController
    timeout: ReturnType<typeof setTimeout>
  } | null = null
  const post = (value: RuntimeCaptureResponse, origin: string) => {
    if (!disposed) {
      window.parent.postMessage(value, origin)
    }
  }
  const fail = (request: Capture, origin: string, code: CaptureFailure) => {
    const identity: RuntimeCaptureIdentity =
      captureIdentitySchema.parse(request)
    post({ ...identity, type: "CAPTURE_ERROR", code }, origin)
  }
  const identityMatches = (request: RuntimeCaptureIdentity) =>
    binding &&
    request.channel === binding.channel &&
    request.roomId === binding.roomId &&
    request.questionId === binding.questionId &&
    request.role === binding.role &&
    request.epoch === binding.epoch
  const capture = async (
    request: Capture,
    origin: string,
    abort: AbortController,
  ) => {
    const { signal } = abort
    const root = document.getElementById("root")

    if (
      !root ||
      Math.abs(window.innerWidth - request.width) > 1 ||
      Math.abs(window.innerHeight - request.height) > 1
    ) {
      fail(request, origin, "NOT_READY")

      return
    }

    if (root.querySelectorAll("*").length > 10_000) {
      fail(request, origin, "LIMIT")

      return
    }

    await readyRoot(root, signal)
    const blob = await rasterizePreview(
      document.documentElement,
      {
        width: request.width,
        height: request.height,
        scale: 1,
        type: "image/png",
        timeout: RUNTIME_CAPTURE_TIMEOUT_MS,
        fetchFn: (url) => {
          signal.throwIfAborted()

          if (
            /^data:(?:image\/(?:png|jpeg|webp|gif|svg\+xml)|font\/[^;,]+|application\/font-[^;,]+)[;,]/iu.test(
              url,
            )
          ) {
            return Promise.resolve(url)
          }

          return Promise.reject(new Error("Capture asset is not embedded"))
        },
        fetch: {
          requestInit: { signal, credentials: "omit", redirect: "error" },
        },
      },
      signal,
    )
    signal.throwIfAborted()

    if (
      blob.type !== "image/png" ||
      blob.size > Math.floor(RUNTIME_CAPTURE_MAX_DATA_LENGTH * 0.75) - 32
    ) {
      fail(request, origin, "LIMIT")

      return
    }

    const dataUrl = await captureBlobDataUrl(blob, signal)
    const dimensions = runtimeCapturePngDimensions(dataUrl)

    if (
      !dimensions ||
      dimensions.width !== request.width ||
      dimensions.height !== request.height
    ) {
      fail(request, origin, "FAILED")

      return
    }

    if (
      !signal.aborted &&
      identityMatches(request) &&
      active?.request === request
    ) {
      const identity = captureIdentitySchema.parse(request)
      post(
        {
          ...identity,
          type: "CAPTURE_RESULT",
          width: request.width,
          height: request.height,
          dataUrl,
        },
        origin,
      )
    }
  }
  const dispose = () => {
    disposed = true
    active?.abort.abort(new DOMException("Capture cancelled", "AbortError"))
    window.removeEventListener("message", onMessage)
    window.removeEventListener("pagehide", dispose)
  }
  const onMessage = (event: MessageEvent) => {
    if (
      disposed ||
      event.source !== window.parent ||
      !origins.has(event.origin)
    ) {
      return
    }

    const context = parentContextSchema.safeParse(event.data)

    if (context.success) {
      const value = context.data

      if (!binding && value.type !== "BOOTSTRAP") {
        return
      }

      if (
        binding &&
        (value.channel !== binding.channel ||
          event.origin !== binding.origin ||
          value.sequence <= binding.sequence ||
          value.epoch < binding.epoch)
      ) {
        return
      }

      active?.abort.abort(new DOMException("Frame changed", "AbortError"))
      binding = { ...value, origin: event.origin }

      if (value.type === "DISPOSE") {
        dispose()
      }

      return
    }

    const parsed = runtimeCaptureRequestSchema.safeParse(event.data)

    if (
      !parsed.success ||
      !binding ||
      event.origin !== binding.origin ||
      !identityMatches(parsed.data)
    ) {
      return
    }

    const request = parsed.data

    if (request.type === "CAPTURE_CANCEL") {
      if (active && sameRuntimeCaptureIdentity(active.request, request)) {
        active.abort.abort(new DOMException("Capture cancelled", "AbortError"))
      }

      return
    }

    if (active) {
      fail(request, event.origin, "BUSY")

      return
    }

    const abort = new AbortController()
    const timeout = setTimeout(
      () => abort.abort(new DOMException("Capture timed out", "TimeoutError")),
      RUNTIME_CAPTURE_TIMEOUT_MS,
    )
    active = { request, abort, timeout }
    void capture(request, event.origin, abort)
      .catch(() => {
        let code: CaptureFailure = "FAILED"

        if (abort.signal.aborted) {
          code = "CANCELLED"

          if (
            abort.signal.reason instanceof DOMException &&
            abort.signal.reason.name === "TimeoutError"
          ) {
            code = "TIMEOUT"
          }
        }

        fail(request, event.origin, code)
      })
      .finally(() => {
        clearTimeout(timeout)

        if (active?.request === request) {
          active = null
        }
      })
  }
  window.addEventListener("message", onMessage)
  window.addEventListener("pagehide", dispose, { once: true })

  return dispose
}
