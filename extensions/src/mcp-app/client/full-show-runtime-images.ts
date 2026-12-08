import type { RuntimeSnapshot } from "../../core/packages/protocol.ts"
import {
  applyFullShowRuntimeImages,
  fullShowRuntimeImageSchema,
  type FullShowRuntimeImage,
} from "../contracts/runtime-frame.ts"

const IMAGE_BYTES = 5_000_000
const SNAPSHOT_BYTES = 8_000_000
const imageTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
])

export interface PreparedFullShowRuntimeImages {
  readonly snapshot: RuntimeSnapshot
  readonly bindings: readonly FullShowRuntimeImage[]
}

function bounded(snapshot: RuntimeSnapshot) {
  if (
    new TextEncoder().encode(JSON.stringify(snapshot)).length > SNAPSHOT_BYTES
  ) {
    throw new Error("full-show:runtime-image-budget")
  }

  return snapshot
}

/** A refreshed capability may reuse only the same verified bytes within its existing card owner. */
export function reuseFullShowRuntimeImages(
  snapshot: RuntimeSnapshot,
  bindings: readonly FullShowRuntimeImage[],
  previous?: PreparedFullShowRuntimeImages,
) {
  const verified = bindings.map((binding) =>
    fullShowRuntimeImageSchema.parse(binding),
  )
  const byHash = new Map<string, string>()

  if (previous) {
    for (const binding of previous.bindings) {
      if (!binding.sha256) {
        continue
      }

      let node: unknown = previous.snapshot
      for (const part of binding.path) {
        node =
          node && typeof node === "object" && Object.hasOwn(node, part)
            ? Reflect.get(node, part)
            : undefined
      }

      if (typeof node === "string" && node.startsWith("data:image/")) {
        byHash.set(binding.sha256, node)
      }
    }
  }

  const images = Object.create(null) as Record<string, string>
  const reused = verified.filter((binding) => {
    const data = binding.sha256 && byHash.get(binding.sha256)

    if (!data) {
      return false
    }

    images[binding.url] = data

    return true
  })

  return {
    snapshot: bounded(
      reused.length
        ? applyFullShowRuntimeImages(snapshot, reused, images)
        : snapshot,
    ),
    missing: verified.filter((binding) => !reused.includes(binding)),
  }
}

/** Downloads only server-issued bitmap capabilities, with the same frame budget as the host. */
export async function hydrateFullShowRuntimeImages(
  snapshot: RuntimeSnapshot,
  bindings: readonly FullShowRuntimeImage[],
  {
    signal,
    fetchImage = fetch,
    previous,
  }: {
    signal: AbortSignal
    fetchImage?: typeof fetch
    previous?: PreparedFullShowRuntimeImages
  },
): Promise<RuntimeSnapshot> {
  signal.throwIfAborted()
  const reused = reuseFullShowRuntimeImages(snapshot, bindings, previous)
  const urls = [...new Set(reused.missing.map((binding) => binding.url))]
  const images = Object.create(null) as Record<string, string>
  let next = 0
  let downloaded = 0
  async function download(url: string) {
    const response = await fetchImage(url, {
      signal,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    })
    const type = response.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase()

    if (
      !response.ok ||
      !type ||
      !imageTypes.has(type) ||
      Number(response.headers.get("content-length")) > IMAGE_BYTES
    ) {
      await response.body?.cancel()
      throw new Error("full-show:runtime-image-unavailable")
    }

    const reader = response.body?.getReader()

    if (!reader) {
      throw new Error("full-show:runtime-image-unavailable")
    }

    const chunks: Uint8Array[] = []
    let length = 0

    try {
      for (;;) {
        signal.throwIfAborted()
        // Each stream read must complete before requesting the next chunk.
        // oxlint-disable-next-line no-await-in-loop
        const { value, done } = await reader.read()

        if (done) {
          break
        }

        length += value.byteLength
        downloaded += value.byteLength

        if (length > IMAGE_BYTES || downloaded > SNAPSHOT_BYTES) {
          // Finish cancellation before rejecting an oversized image.
          // oxlint-disable-next-line no-await-in-loop
          await reader.cancel()
          throw new Error("full-show:runtime-image-budget")
        }

        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }

    if (!length) {
      throw new Error("full-show:runtime-image-unavailable")
    }

    const bytes = new Uint8Array(length)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    const expected = new Set(
      reused.missing
        .filter((binding) => binding.url === url && binding.sha256)
        .map((binding) => binding.sha256),
    )

    if (expected.size) {
      const actual = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (byte) => byte.toString(16).padStart(2, "0"),
      ).join("")

      if (expected.size !== 1 || !expected.has(actual)) {
        throw new Error("full-show:runtime-image-integrity")
      }
    }

    const text: string[] = []
    for (let index = 0; index < bytes.length; index += 16384) {
      text.push(String.fromCharCode(...bytes.subarray(index, index + 16384)))
    }
    images[url] = `data:${type};base64,${btoa(text.join(""))}`
  }
  async function downloadNext(): Promise<void> {
    signal.throwIfAborted()
    const url = urls.at(next)

    if (url === undefined) {
      return
    }

    next += 1
    await download(url)

    return downloadNext()
  }
  await Promise.all(
    Array.from({ length: Math.min(4, urls.length) }, downloadNext),
  )
  signal.throwIfAborted()

  return bounded(
    applyFullShowRuntimeImages(reused.snapshot, reused.missing, images),
  )
}
