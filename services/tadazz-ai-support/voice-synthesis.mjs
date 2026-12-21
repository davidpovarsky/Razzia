// Dynamic support speech uses the existing provider and PCM conversion.
// No voice/model default or paid-call activation is inferred from this source.
import { renderTts } from "./voice/render-prompts.mjs"

export function validReplyWav(wav) {
  return (
    Buffer.isBuffer(wav) &&
    wav.length >= 46 &&
    wav.length <= 640044 &&
    wav.toString("ascii", 0, 4) === "RIFF" &&
    wav.readUInt32LE(4) + 8 === wav.length &&
    wav.toString("ascii", 8, 16) === "WAVEfmt " &&
    wav.readUInt32LE(16) === 16 &&
    wav.readUInt16LE(20) === 1 &&
    wav.readUInt16LE(22) === 1 &&
    wav.readUInt32LE(24) === 8000 &&
    wav.readUInt32LE(28) === 16000 &&
    wav.readUInt16LE(32) === 2 &&
    wav.readUInt16LE(34) === 16 &&
    wav.toString("ascii", 36, 40) === "data" &&
    wav.readUInt32LE(40) === wav.length - 44 &&
    (wav.length - 44) % 2 === 0
  )
}

export function voiceSynthesizer(
  { enabled, approved, key, model, voices },
  fetcher = fetch,
) {
  return async (text, { lang, signal } = {}) => {
    if (
      enabled !== true ||
      approved !== true ||
      signal?.aborted ||
      !key ||
      !model ||
      !["he", "en"].includes(lang) ||
      !voices?.[lang] ||
      typeof text !== "string" ||
      !text.trim() ||
      text.length > 500
    ) {
      return null
    }

    try {
      const { wav } = await renderTts(text, key, {
        model,
        voice: voices[lang],
        lang,
        fetcher,
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(13000)])
          : AbortSignal.timeout(13000),
      })

      return validReplyWav(wav) ? wav : null
    } catch {
      return null
    }
  }
}
