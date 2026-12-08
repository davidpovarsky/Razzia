import { captureRuntimeFrame } from "../package-runtime/runtime-capture"
import {
  rasterizePreview,
  untilAborted,
} from "../package-runtime/capture-raster"

const replacementAttribute = "data-tadazz-poster-replacement"
const allowedAssets = /^\/(?:assets|branding|media|tadazz-show)\//u

function fetchPosterAsset(url: string): Promise<string | false> {
  const asset = new URL(url, window.location.href)
  const local =
    asset.origin === window.location.origin &&
    (asset.protocol === "blob:" || allowedAssets.test(asset.pathname))

  return Promise.resolve(
    local || asset.protocol === "data:"
      ? false
      : "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  )
}

function previewFrames(root: ParentNode): HTMLIFrameElement[] {
  const frames = [...root.querySelectorAll<HTMLIFrameElement>("iframe")]
  for (const element of root.querySelectorAll("*")) {
    if (element.shadowRoot) {
      frames.push(...previewFrames(element.shadowRoot))
    }
  }

  return frames
}

/** Compose actual sandbox pixels with this document's managed media and overlays. */
export async function captureApplicationPoster(
  element: HTMLElement,
  caller: AbortSignal,
): Promise<Blob> {
  caller.throwIfAborted()
  const abort = new AbortController()
  const cancel = () => abort.abort(caller.reason)
  const timeout = setTimeout(
    () =>
      abort.abort(
        new DOMException("Preview capture timed out", "TimeoutError"),
      ),
    10_000,
  )
  caller.addEventListener("abort", cancel, { once: true })
  const { signal } = abort
  const placeholders: HTMLImageElement[] = []
  const decoded: HTMLImageElement[] = []
  const substitutions = new Map<string, { dataUrl: string; style: string }>()
  const frames = previewFrames(element)

  try {
    if (frames.length > 32) {
      throw new Error("Preview capture frame limit exceeded")
    }

    await Promise.all(
      frames.map(async (frame, index) => {
        const result = await captureRuntimeFrame(frame, signal)
        signal.throwIfAborted()
        const image = element.ownerDocument.createElement("img")
        decoded.push(image)
        image.src = result.dataUrl
        await untilAborted(image.decode(), signal)
        signal.throwIfAborted()

        if (
          image.naturalWidth !== result.width ||
          image.naturalHeight !== result.height
        ) {
          throw new Error("Preview capture decoded dimensions do not match")
        }

        const owner = frame.ownerDocument.defaultView

        if (!owner || !frame.parentNode) {
          throw new Error("Preview frame is detached")
        }

        const style = owner.getComputedStyle(frame)
        const copy = element.ownerDocument.createElement("img")
        for (const name of style) {
          copy.style.setProperty(
            name,
            style.getPropertyValue(name),
            style.getPropertyPriority(name),
          )
        }

        const id = String(index)
        substitutions.set(id, {
          dataUrl: result.dataUrl,
          style: copy.style.cssText,
        })
        const placeholder = element.ownerDocument.createElement("img")
        placeholder.hidden = true
        placeholder.style.setProperty("display", "none", "important")
        placeholder.setAttribute(replacementAttribute, id)
        placeholders.push(placeholder)
        frame.before(placeholder)
      }),
    )
    signal.throwIfAborted()
    const capturedFrames = new Set<Node>(frames)

    return await rasterizePreview(
      element,
      {
        type: "image/webp",
        quality: 0.82,
        scale: 0.75,
        timeout: 5000,
        fetchFn: fetchPosterAsset,
        fetch: {
          requestInit: {
            credentials: "same-origin",
            cache: "no-store",
            redirect: "error",
            signal,
          },
        },
        filter: (node) => !capturedFrames.has(node),
        onCloneEachNode: (node) => {
          if (node.nodeType !== 1) {
            return
          }

          const clone = node as Element
          const id = clone.getAttribute(replacementAttribute)

          if (id === null) {
            return
          }

          const replacement = substitutions.get(id)

          if (!replacement || clone.tagName !== "IMG") {
            throw new Error("Preview capture replacement unavailable")
          }

          const image = clone as HTMLImageElement
          image.removeAttribute(replacementAttribute)
          image.hidden = false
          image.style.cssText = replacement.style
          image.src = replacement.dataUrl
        },
      },
      signal,
    )
  } finally {
    abort.abort()
    clearTimeout(timeout)
    caller.removeEventListener("abort", cancel)
    for (const placeholder of placeholders) {
      placeholder.remove()
    }
    for (const image of decoded) {
      image.removeAttribute("src")
    }
    substitutions.clear()
  }
}
