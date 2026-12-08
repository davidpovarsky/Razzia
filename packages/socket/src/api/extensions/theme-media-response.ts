/* oxlint-disable typescript/no-non-null-assertion -- Regex group is read only after the explicit successful range match. */
import type { Context } from "hono"
import { resolveMediaByteRange } from "@razzia/common/media-byte-range"
import type { ShowThemeDefinition } from "@razzia/extensions/core"
const mime: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  webm: "video/webm",
  json: "application/json",
  lottie: "application/zip",
}

export function themeMediaResponse(
  c: Context,
  media: { asset: ShowThemeDefinition["assets"][number]; bytes: Buffer },
) {
  const { asset, bytes } = media
  c.header(
    "Content-Type",
    mime[asset.url.split(".").at(-1)!] ?? "application/octet-stream",
  )
  c.header("Cache-Control", "private, no-store")
  c.header("X-Content-Type-Options", "nosniff")
  c.header("Cross-Origin-Resource-Policy", "same-origin")
  c.header("Content-Security-Policy", "default-src 'none'; sandbox")

  return byteRangeResponse(c, bytes)
}

/** Send exact stored bytes without changing the caller's authorization or MIME/security headers. */
export function byteRangeResponse(c: Context, bytes: Uint8Array) {
  c.header("Accept-Ranges", "bytes")
  const range = resolveMediaByteRange(c.req.header("Range"), bytes.length)

  if (range.status === 416) {
    c.header("Content-Range", `bytes */${bytes.length}`)

    return c.body(null, 416)
  }

  const chunk = bytes.subarray(range.start, range.end + 1)
  c.header("Content-Length", String(chunk.length))

  if (range.status === 206) {
    c.header(
      "Content-Range",
      `bytes ${range.start}-${range.end}/${bytes.length}`,
    )
  }

  return c.body(Uint8Array.from(chunk).buffer, range.status)
}
