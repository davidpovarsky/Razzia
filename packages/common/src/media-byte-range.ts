export type MediaByteRange =
  { status: 200 | 206; start: number; end: number } | { status: 416 }

/** Shared single-byte-range contract for finite stored media. */
export function resolveMediaByteRange(
  range: string | undefined,
  byteLength: number,
): MediaByteRange {
  if (!range) {
    return { status: 200, start: 0, end: byteLength - 1 }
  }

  const match = /^bytes=(\d*)-(\d*)$/u.exec(range)
  let start = 0
  let end = byteLength - 1

  if (match && (match[1] || match[2])) {
    if (!match[1]) {
      start = Math.max(0, byteLength - Number(match[2]))
    } else {
      start = Number(match[1])

      if (match[2]) {
        end = Math.min(end, Number(match[2]))
      }
    }
  }

  if (
    !match ||
    (!match[1] && !match[2]) ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start > end ||
    start >= byteLength
  ) {
    return { status: 416 }
  }

  return { status: 206, start, end }
}
