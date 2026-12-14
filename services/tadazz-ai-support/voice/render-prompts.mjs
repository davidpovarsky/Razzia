// Offline prompt CLI requires explicit one-time charge approval and an empty,
// operator-controlled directory. The exported TTS transport is also reused by
// the separately gated dynamic voice adapter with explicit voice and deadline.
import {
  readFileSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  renameSync,
  rmSync,
} from "node:fs"
import { join, resolve } from "node:path"
import { createHash } from "node:crypto"
const entries = JSON.parse(
  readFileSync(new URL("./prompts.json", import.meta.url), "utf8"),
)

const DEFAULT_TTS_MODEL = "gpt-4o-mini-tts"
const DEFAULT_TTS_VOICE = "coral"
const SAFE_MODEL = /^[a-z0-9][a-z0-9._-]{1,63}$/
const SAFE_VOICE = /^[a-z0-9][a-z0-9._-]{1,31}$/

export function pcmToWav(pcm) {
  if (
    !Buffer.isBuffer(pcm) ||
    pcm.length % 6 ||
    pcm.length < 6 ||
    pcm.length > 60 * 48000
  ) {
    throw Error("Invalid bounded PCM")
  }

  const size = pcm.length / 3,
    wav = Buffer.alloc(44 + size)
  wav.write("RIFF")
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(16000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(size, 40)
  for (let i = 0, j = 44; i < pcm.length; i += 6, j += 2) {
    wav.writeInt16LE(
      Math.round(
        (pcm.readInt16LE(i) + pcm.readInt16LE(i + 2) + pcm.readInt16LE(i + 4)) /
          3,
      ),
      j,
    )
  }

  return wav
}

export async function renderTts(
  text,
  key,
  {
    model = DEFAULT_TTS_MODEL,
    voice = DEFAULT_TTS_VOICE,
    lang = "en",
    fetcher = fetch,
    signal,
  } = {},
) {
  if (
    typeof text !== "string" ||
    text.length === 0 ||
    text.length > 700 ||
    !key
  ) {
    throw Error("Invalid fixed prompt")
  }

  if (typeof model !== "string" || !SAFE_MODEL.test(model)) {
    throw Error("Invalid TTS model")
  }

  if (typeof voice !== "string" || !SAFE_VOICE.test(voice)) {
    throw Error("Invalid TTS voice")
  }

  const instructions =
    lang === "he"
      ? "Speak clearly in natural, fluent Israeli Hebrew at a calm, helpful customer support pace. Pronounce 'טאדאז' and 'Tadazz' smoothly as Ta-dazz."
      : "Speak clearly in natural, warm, friendly English at a calm, helpful customer support pace. Pronounce any Hebrew phrase clearly in natural Israeli Hebrew."

  const payload = {
    model,
    voice,
    input: text,
    response_format: "pcm",
  }

  if (model.includes("gpt-4o-mini-tts")) {
    payload.instructions = instructions
  }

  const res = await fetcher("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(45000)])
      : AbortSignal.timeout(45000),
  })

  if (!res.ok) {
    throw Error(`Voice TTS provider rejected request (${res.status})`)
  }

  const pcm = Buffer.from(await res.arrayBuffer())

  if (pcm.length < 6 || pcm.length > 60 * 48000) {
    throw Error("Voice prompt PCM out of bounds")
  }

  return {
    wav: pcmToWav(pcm.subarray(0, pcm.length - (pcm.length % 6))),
    transcript: text,
  }
}

export async function render(
  text,
  key,
  makeSocket = (url, options) => new WebSocket(url, options),
) {
  if (typeof text !== "string" || text.length > 700 || !key) {
    throw Error("Invalid fixed prompt")
  }

  return await new Promise((ok, fail) => {
    const ws = makeSocket(
      "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini",
      { headers: { Authorization: `Bearer ${key}` } },
    )
    let state = "connect",
      bytes = 0,
      settled = false,
      transcript = ""
    const chunks = []
    const finish = (err, val) => {
      if (settled) {
        return
      }

      settled = true
      clearTimeout(timer)

      try {
        ws.close()
      } catch {
        // Settlement must still complete when closing the socket fails.
      }

      if (err) {
        fail(err)
      } else {
        ok(val)
      }
    }
    const timer = setTimeout(
      () => finish(Error("Voice rendering timed out")),
      45000,
    )
    const send = (obj) => ws.send(JSON.stringify(obj))
    ws.addEventListener("error", () =>
      finish(Error("Voice provider connection failed")),
    )
    ws.addEventListener("close", () => {
      if (!settled) {
        finish(Error("Voice provider closed before completion"))
      }
    })
    ws.addEventListener("message", (ev) => {
      try {
        const e = JSON.parse(ev.data)

        if (e.type === "error") {
          return finish(Error("Voice provider rejected request"))
        }

        if (e.type === "session.created" && state === "connect") {
          state = "configure"
          send({
            type: "session.update",
            session: {
              type: "realtime",
              instructions:
                "Read the supplied approved text aloud verbatim. No additions, explanations or conversation.",
              output_modalities: ["audio"],
              audio: {
                output: {
                  format: { type: "audio/pcm", rate: 24000 },
                  voice: "marin",
                },
              },
              tools: [],
            },
          })
        } else if (e.type === "session.updated" && state === "configure") {
          state = "render"
          send({
            type: "response.create",
            response: {
              conversation: "none",
              output_modalities: ["audio"],
              max_output_tokens: 2048,
              input: [
                {
                  type: "message",
                  role: "user",
                  content: [
                    {
                      type: "input_text",
                      text: `Read this exact text aloud: ${text}`,
                    },
                  ],
                },
              ],
            },
          })
        } else if (
          e.type === "response.output_audio.delta" &&
          state === "render"
        ) {
          const b = Buffer.from(e.delta, "base64")
          bytes += b.length

          if (bytes > 60 * 48000) {
            return finish(Error("Voice prompt too long"))
          }

          chunks.push(b)
        } else if (
          e.type === "response.output_audio_transcript.done" &&
          state === "render"
        ) {
          transcript = String(e.transcript ?? "").slice(0, 1000)
        } else if (e.type === "response.done" && state === "render") {
          if (e.response?.status !== "completed" || !bytes) {
            return finish(Error("Incomplete voice prompt"))
          }

          const pcm = Buffer.concat(chunks)
          finish(null, {
            wav: pcmToWav(pcm.subarray(0, pcm.length - (pcm.length % 6))),
            transcript,
          })
        }
      } catch {
        finish(Error("Invalid voice provider response"))
      }
    })
  })
}

function parseArgValue(argv, flag, fallback) {
  const idx = argv.indexOf(flag)

  if (idx !== -1 && idx + 1 < argv.length) {
    return argv[idx + 1]
  }

  const prefix = `${flag}=`
  const eq = argv.find((a) => a.startsWith(prefix))

  return eq ? eq.slice(prefix.length) : fallback
}

async function main() {
  if (!process.argv.includes("--approved-one-time-render")) {
    throw Error("Explicit one-time render approval is required")
  }

  const target = resolve(process.argv[2] ?? "")

  if (existsSync(target)) {
    throw Error("Output directory must not already exist")
  }

  const key = process.env.TAS_OPENAI_KEY

  if (!key) {
    throw Error("OpenAI credential unavailable")
  }

  const useRealtime = process.argv.includes("--realtime")
  const ttsModel = parseArgValue(process.argv, "--tts-model", DEFAULT_TTS_MODEL)
  const ttsVoice = parseArgValue(process.argv, "--voice", DEFAULT_TTS_VOICE)

  const temp = `${target}.partial`

  if (existsSync(temp)) {
    throw Error("Partial output exists; inspect first")
  }

  mkdirSync(temp, { mode: 0o700 })
  const manifest = []

  try {
    await eachSeries(Object.entries(entries), async ([lang, topics]) => {
      mkdirSync(join(temp, lang), { mode: 0o700 })
      await eachSeries(Object.entries(topics), async ([topic, text]) => {
        const { wav, transcript } = useRealtime
          ? await render(text, key)
          : await renderTts(text, key, {
              model: ttsModel,
              voice: ttsVoice,
              lang,
            })
        writeFileSync(join(temp, lang, `${topic}.wav`), wav, {
          mode: 0o600,
          flag: "wx",
        })
        manifest.push({
          lang,
          topic,
          sha256: createHash("sha256").update(wav).digest("hex"),
          transcript,
          text,
        })
      })
    })
    writeFileSync(
      join(temp, "review-manifest.json"),
      JSON.stringify(
        {
          approved: false,
          engine: useRealtime ? "realtime" : ttsModel,
          voice: useRealtime ? "marin" : ttsVoice,
          files: manifest,
        },
        null,
        2,
      ),
      { mode: 0o600, flag: "wx" },
    )
    renameSync(temp, target)
    console.log(
      `Fixed prompts rendered (${manifest.length} files); human audio and transcript review required before routing.`,
    )
  } catch (e) {
    rmSync(temp, { recursive: true, force: true })
    throw e
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === new URL(import.meta.url).pathname
) {
  main().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
}

async function eachSeries(items, action, index = 0) {
  if (index >= items.length) {
    return
  }

  await action(items[index])
  await eachSeries(items, action, index + 1)
}
