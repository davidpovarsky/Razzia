// dotLottie ships its worker source as `new Uint8Array([34,117,...])`, about
// 3.5 characters per byte. A Blob built from the same text holds identical
// bytes, which keeps the self-contained widget under the 4 MB host limit.
const inlineWorker = /new Blob\(\[new Uint8Array\(\[([\d,\s]+)\]\)\]/gu

export function compactInlineWorkers(source) {
  return source.replace(inlineWorker, (original, list) => {
    const bytes = Uint8Array.from(list.split(","), Number)
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)

    // Leave real binary data alone: only exact UTF-8 text survives the trip.
    return Buffer.from(text, "utf8").equals(Buffer.from(bytes))
      ? `new Blob([${JSON.stringify(text)}]`
      : original
  })
}
