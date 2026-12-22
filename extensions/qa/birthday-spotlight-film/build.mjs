/**
 * Builds the Birthday Spotlight round-four film, "In the Spotlight".
 *
 *   node extensions/qa/birthday-spotlight-film/build.mjs
 *   node extensions/qa/birthday-spotlight-film/build.mjs --stills 0,40 --out /tmp/x
 *
 * Needs only Node and ffmpeg. The result is deterministic, and every movement
 * returns to its start in the four seconds, so the loop has no seam.
 *
 * The source is the supplied text-free reference frame beside this file. Use
 * --frame for a better copy of it; scene.mjs lists the outlines it relies on.
 */
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { availableParallelism } from "node:os"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  isMainThread,
  parentPort,
  Worker,
  workerData,
} from "node:worker_threads"
import { FPS, FRAMES, H, SH, SW, W, createScene } from "./scene.mjs"

const option = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`)

  return index < 0 ? fallback : process.argv[index + 1]
}

function decode(path, width, height) {
  const run = spawnSync(
    "ffmpeg",
    [
      ...["-v", "error", "-i", path],
      ...["-vf", `scale=${width}:${height}:flags=lanczos`],
      ...["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"],
    ],
    { maxBuffer: 2 ** 28 },
  )

  if (run.status !== 0 || run.stdout.length !== width * height * 4) {
    throw new Error(`Cannot decode ${path}: ${run.stderr}`)
  }

  return new Uint8Array(run.stdout)
}

if (isMainThread) {
  const out = option(
    "out",
    fileURLToPath(
      new URL(
        "../../../packages/web/public/tadazz-show/celebrations/birthday-spotlight/1.2.0/motion",
        import.meta.url,
      ),
    ),
  )
  const name = "04-in-the-spotlight"
  const stills = option("stills")
  const source = {
    frame: decode(
      option(
        "frame",
        fileURLToPath(new URL("in-the-spotlight.png", import.meta.url)),
      ),
      SW,
      SH,
    ),
  }
  const frames = stills
    ? stills.split(",").map(Number)
    : Array.from({ length: FRAMES }, (_, index) => index)
  mkdirSync(out, { recursive: true })

  const raw = ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`]
  const still = (buffer, path, quality) => {
    const run = spawnSync(
      "ffmpeg",
      [
        ...["-v", "error", "-y", ...raw, "-i", "-", "-frames:v", "1"],
        ...quality,
        path,
      ],
      { input: buffer },
    )

    if (run.status !== 0) {
      throw new Error(String(run.stderr))
    }
  }
  const encoder = stills
    ? undefined
    : spawn(
        "ffmpeg",
        [
          ...["-v", "error", "-y", ...raw, "-r", String(FPS), "-i", "-", "-an"],
          ...[
            "-vf",
            "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
          ],
          ...["-c:v", "libx264", "-profile:v", "high", "-level", "4.0"],
          ...["-preset", "slow", "-crf", "17", "-threads", "4"],
          ...["-maxrate", "8M", "-bufsize", "8M"],
          ...["-colorspace", "bt709", "-color_primaries", "bt709"],
          ...["-color_trc", "bt709", "-color_range", "tv"],
          ...["-map_metadata", "-1", "-movflags", "+faststart"],
          resolve(out, `${name}.mp4`),
        ],
        { stdio: ["pipe", "inherit", "inherit"] },
      )
  const count = Math.min(
    Number(option("workers", Math.min(4, availableParallelism()))),
    frames.length,
  )
  const done = new Map()
  let next = 0
  let written = 0
  const flush = () => {
    while (done.has(written)) {
      const buffer = done.get(written)
      done.delete(written)

      if (stills) {
        still(buffer, resolve(out, `still-${frames[written]}.png`), [])
      } else {
        if (written === 0) {
          still(buffer, resolve(out, `${name}.jpg`), ["-q:v", "2"])
        }

        encoder.stdin.write(buffer)
      }

      written += 1
    }
  }

  await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise((finish, fail) => {
          const worker = new Worker(fileURLToPath(import.meta.url), {
            workerData: source,
          })
          const give = () => {
            if (next < frames.length) {
              worker.postMessage([next, frames[next]])
              next += 1
            } else {
              void worker.terminate().then(finish)
            }
          }
          worker.on("error", fail)
          worker.on("message", (message) => {
            if (message !== "ready") {
              done.set(message[0], Buffer.from(message[1]))
              flush()
            }

            give()
          })
        }),
    ),
  )

  if (encoder) {
    encoder.stdin.end()
    const code = await new Promise((finish) => encoder.on("close", finish))

    if (code !== 0) {
      throw new Error("ffmpeg could not write the film")
    }
  }

  console.log(`${stills ? "Stills" : name} written to ${out}`)
} else {
  const render = createScene(workerData)
  parentPort.on("message", ([slot, frame]) => {
    const { buffer } = render(frame)
    parentPort.postMessage([slot, buffer], [buffer])
  })
  parentPort.postMessage("ready")
}
