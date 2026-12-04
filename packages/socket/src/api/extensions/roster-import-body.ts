import { MAX_ROSTER_IMPORT_BYTES } from "@razzia/extensions/core"
import { apiFactory } from "@razzia/socket/api/factory"
import { StatusCodes } from "http-status-codes"

// Base64 for the existing 5 MiB file allowance plus a 255-character filename
// (including worst-case JSON escaping), both flags and the JSON envelope.
export const MAX_ROSTER_IMPORT_REQUEST_BYTES =
  4 * Math.ceil(MAX_ROSTER_IMPORT_BYTES / 3) + 2048

const BLOCK_BYTES = 64 * 1024
const tooLarge = { error: "errors:extensions.fileTooLarge" } as const

/**
 * Mount after requireRoomHost and before zValidator. Content-Length is only an
 * early rejection hint: the actual stream must fit even when that hint is false.
 */
export const rosterImportBodyLimit = apiFactory.createMiddleware(
  async (c, next) => {
    const declared = c.req.header("content-length")

    if (
      declared !== undefined &&
      Number(declared) > MAX_ROSTER_IMPORT_REQUEST_BYTES
    ) {
      return c.json(tooLarge, StatusCodes.REQUEST_TOO_LONG)
    }

    const reader = c.req.raw.body?.getReader()

    if (!reader) {
      return next()
    }

    const blocks: Uint8Array[] = []
    let tail: Uint8Array | undefined = undefined
    let tailSize = 0
    let size = 0
    let buffered = 0

    try {
      for (;;) {
        // oxlint-disable-next-line no-await-in-loop -- Read sequentially so overflow stops the next network chunk.
        const { value, done } = await reader.read()

        if (done) {
          break
        }

        size += value.byteLength

        if (size > MAX_ROSTER_IMPORT_REQUEST_BYTES) {
          void reader.cancel().catch(() => undefined)

          return c.json(tooLarge, StatusCodes.REQUEST_TOO_LONG)
        }

        // Coalesce tiny network chunks: array/object overhead must be bounded
        // too. Copy only after admission, in at most 107 bounded blocks.
        let offset = 0

        while (offset < value.byteLength) {
          if (!tail || tailSize === tail.byteLength) {
            tail = new Uint8Array(
              Math.min(BLOCK_BYTES, MAX_ROSTER_IMPORT_REQUEST_BYTES - buffered),
            )
            blocks.push(tail)
            tailSize = 0
          }

          const length = Math.min(
            value.byteLength - offset,
            tail.byteLength - tailSize,
          )
          tail.set(value.subarray(offset, offset + length), tailSize)
          offset += length
          tailSize += length
          buffered += length
        }
      }
    } catch {
      void reader.cancel().catch(() => undefined)

      return c.json({ error: "errors:invalidRequest" }, StatusCodes.BAD_REQUEST)
    } finally {
      reader.releaseLock()
    }

    if (tail) {
      blocks[blocks.length - 1] = tail.subarray(0, tailSize)
    }

    const requestInit = {
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          for (const block of blocks) {
            controller.enqueue(block)
          }

          controller.close()
        },
      }),
      duplex: "half",
    }
    c.req.raw = new Request(c.req.raw, requestInit)

    return next()
  },
)
