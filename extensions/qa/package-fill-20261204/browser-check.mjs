import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { dirname, resolve } from "node:path"
import { mkdir, writeFile, readFile } from "node:fs/promises"
import { createHash } from "node:crypto"

const qa = dirname(fileURLToPath(import.meta.url))
const root = resolve(qa, "../../..")
const deps = createRequire(
  "/mnt/development/projects/tadazz-calm-interims-20261203/packages/web/package.json",
)
const browserDeps = createRequire(
  "/mnt/development/projects/tadazz-calm-interims-20261203/extensions/package.json",
)
const { createServer } = await import(pathToFileURL(deps.resolve("vite")).href)
const { chromium } = browserDeps("@playwright/test")
const evidence = resolve(root, ".wave-evidence/package-fill/browser")
await mkdir(evidence, { recursive: true })
const receipts = []
const errors = []
const blocked = []
let server = undefined,
  browser = undefined
const assert = (value, message) => {
  if (!value) {
    throw new Error(message)
  }
}
const check = async (name, run) => {
  const started = Date.now()
  const detail = await run()
  receipts.push({
    name,
    passed: true,
    milliseconds: Date.now() - started,
    ...(detail ? { detail } : {}),
  })
}
const files = [
  "extensions/src/presentation/package-runtime/background-fill-image.ts",
  "extensions/src/presentation/package-runtime/use-package-background-fill.ts",
  "extensions/src/presentation/package-runtime/projection.ts",
  "extensions/src/presentation/package-runtime/scene-continuity.ts",
  "extensions/src/presentation/show-library-preview/package-application-stage.tsx",
  "packages/web/src/features/game/components/tadazz-show/PackageStage.tsx",
]
const inputHashes = await Promise.all(
  files.map(async (path) => ({
    path,
    sha256: createHash("sha256")
      .update(await readFile(resolve(root, path)))
      .digest("hex"),
  })),
)
let success = false

try {
  server = await createServer({
    configFile: false,
    envFile: false,
    root: qa,
    publicDir: false,
    cacheDir: resolve(evidence, "vite-cache"),
    server: {
      host: "127.0.0.1",
      port: 4483,
      strictPort: true,
      fs: {
        allow: [
          root,
          "/mnt/development/projects/tadazz-calm-interims-20261203",
        ],
      },
    },
    esbuild: { jsx: "automatic" },
  })
  await server.listen()
  browser = await chromium.launch({
    executablePath: "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
  })
  const page = await browser.newPage({
    viewport: { width: 1200, height: 900 },
    deviceScaleFactor: 1,
  })
  page.on("pageerror", (error) => errors.push(String(error)))
  await page.route("**/*", (route) => {
    const url = route.request().url()

    if (url.startsWith("http://127.0.0.1:4483/")) {
      return route.continue()
    }

    blocked.push(url)

    return route.abort()
  })
  await page.goto("http://127.0.0.1:4483/", { waitUntil: "networkidle" })
  await page.waitForFunction(
    () => typeof window.packageFillQa?.snapshot === "function",
  )
  const state = () => page.evaluate(() => window.packageFillQa.snapshot())
  const ready = async () => {
    await page.waitForFunction(
      () => window.packageFillQa.snapshot().status === "ready",
    )
    await page
      .locator('[data-testid="png-projection"]')
      .evaluate((image) => image.decode())
  }
  const compare = async (name) => {
    const css = await page
      .locator('[data-testid="css-reference"]')
      .screenshot({ animations: "disabled" })
    const projected = await page
      .locator('[data-testid="package-box"]')
      .screenshot({ animations: "disabled" })
    await writeFile(resolve(evidence, `${name}-css.png`), css)
    await writeFile(resolve(evidence, `${name}-package.png`), projected)
    const result = await page.evaluate(
      async ({ css: cssSource, projected: projectedSource }) => {
        async function pixels(source) {
          const image = new Image()
          image.src = source
          await image.decode()
          const canvas = document.createElement("canvas")
          canvas.width = image.width
          canvas.height = image.height
          const ctx = canvas.getContext("2d")
          ctx.drawImage(image, 0, 0)

          return {
            width: image.width,
            height: image.height,
            data: ctx.getImageData(0, 0, image.width, image.height).data,
          }
        }
        const a = await pixels(cssSource),
          b = await pixels(projectedSource)

        if (a.width !== b.width || a.height !== b.height) {
          throw new Error("Screenshot geometry differs")
        }

        let max = 0,
          sum = 0,
          count = 0
        for (let y = 2; y < a.height - 2; y += 7) {
          for (let x = 2; x < a.width - 2; x += 7) {
            for (let channel = 0; channel < 3; channel += 1) {
              const at = (y * a.width + x) * 4 + channel
              const delta = Math.abs(a.data[at] - b.data[at])
              max = Math.max(max, delta)
              sum += delta
              count += 1
            }
          }
        }

        return {
          width: a.width,
          height: a.height,
          maximumChannelDifference: max,
          meanChannelDifference: sum / count,
        }
      },
      {
        css: `data:image/png;base64,${css.toString("base64")}`,
        projected: `data:image/png;base64,${projected.toString("base64")}`,
      },
    )
    assert(
      result.maximumChannelDifference <= 3 && result.meanChannelDifference <= 1,
      `CSS/PNG gradient differs: ${JSON.stringify(result)}`,
    )

    return result
  }

  await check(
    "mount without fill allocates no canvas and keeps the existing protocol",
    async () => {
      const current = await state()
      assert(
        current.status === "none" &&
          current.draws === 0 &&
          current.protocolAccepted &&
          !current.leaksTypedFill,
        JSON.stringify(current),
      )
    },
  )
  await check(
    "solid fill decodes as a real bounded PNG and enters the existing backgroundImage field",
    async () => {
      await page.evaluate(() =>
        window.packageFillQa.fill({ kind: "solid", color: "#16335a" }),
      )
      await ready()
      const current = await state()
      assert(
        current.width === 512 &&
          current.height === 288 &&
          current.protocolAccepted &&
          current.protocolImageMatches &&
          !current.leaksTypedFill,
        "Solid projection contract",
      )

      return compare("solid")
    },
  )
  await check(
    "sixty real React clock renders do not rerasterize or replace the PNG",
    async () => {
      const before = await state()
      await page.evaluate(async () => {
        for (let tick = 0; tick < 60; tick += 1) {
          window.packageFillQa.tick()
          await new Promise(requestAnimationFrame)
        }
      })
      const after = await state()
      assert(
        after.clock === 60 &&
          before.image === after.image &&
          before.draws === after.draws,
        "Clock recreated background",
      )
    },
  )
  await check("equivalent fill objects use the same cache entry", async () => {
    const before = await state()
    await page.evaluate(() =>
      window.packageFillQa.fill({ kind: "solid", color: "#16335A" }),
    )
    await ready()
    const after = await state()
    assert(
      before.draws === after.draws && before.image === after.image,
      "Equivalent fill rerasterized",
    )
  })
  for (const angle of [0, 90, 135]) {
    await check(
      `landscape native CSS and package PNG agree at ${angle} degrees`,
      async () => {
        await page.evaluate(
          (gradientAngle) =>
            window.packageFillQa.fill({
              kind: "linear-gradient",
              from: "#112233",
              to: "#abcdef",
              angle: gradientAngle,
            }),
          angle,
        )
        await ready()

        return compare(`landscape-${angle}`)
      },
    )
  }
  await check(
    "portrait geometry agrees with native CSS instead of stretching a 16:9 gradient",
    async () => {
      await page.evaluate(() =>
        window.packageFillQa.size({ width: 288, height: 512 }),
      )
      await page.waitForFunction(() => {
        const s = window.packageFillQa.snapshot()

        return s.width === 288 && s.height === 512
      })
      await ready()

      return compare("portrait")
    },
  )
  await check(
    "real resized portrait box is sampled proportionally within the pixel bound",
    async () => {
      await page.evaluate(() =>
        window.packageFillQa.size({ width: 360, height: 800 }),
      )
      await page.waitForFunction(() => {
        const s = window.packageFillQa.snapshot()

        return s.width === 230 && s.height === 512
      })
      await ready()

      return compare("portrait-resized")
    },
  )
  await check("large stage remains bounded to 512 by 288", async () => {
    await page.evaluate(() =>
      window.packageFillQa.size({ width: 3840, height: 2160 }),
    )
    await page.waitForFunction(() => {
      const s = window.packageFillQa.snapshot()

      return s.width === 512 && s.height === 288
    })
    await ready()
  })
  await check(
    "reset removes the fill without creating an image or retaining typed data",
    async () => {
      const before = await state()
      await page.evaluate(() => window.packageFillQa.fill(undefined))
      await page.waitForFunction(
        () => window.packageFillQa.snapshot().status === "none",
      )
      assert(
        (await page.locator('[data-testid="png-projection"]').count()) === 0,
        "Reset retained image",
      )
      assert((await state()).draws === before.draws, "Reset drew an image")
    },
  )
  await check(
    "invalid raw CSS fails explicitly without a canvas or network request",
    async () => {
      const before = await state()
      await page.evaluate(() =>
        window.packageFillQa.fill({
          kind: "solid",
          color: "url(https://example.com/private)",
        }),
      )
      await page.waitForFunction(
        () => window.packageFillQa.snapshot().status === "unavailable",
      )
      const after = await state()
      assert(
        after.reason === "BACKGROUND_FILL_INVALID" &&
          after.draws === before.draws,
        "Invalid fill was not rejected",
      )
    },
  )
  await check(
    "encoder failure is recorded and a later explicit valid selection recovers",
    async () => {
      await page.evaluate(() => {
        HTMLCanvasElement.prototype.toDataURL = function toDataURL() {
          throw new Error("Synthetic encoding denial")
        }
        window.packageFillQa.fill({ kind: "solid", color: "#908070" })
      })
      await page.waitForFunction(
        () =>
          window.packageFillQa.snapshot().reason ===
          "BACKGROUND_FILL_ENCODING_UNAVAILABLE",
      )
      assert(
        (await page
          .locator(
            '[data-runtime-error="BACKGROUND_FILL_ENCODING_UNAVAILABLE"]',
          )
          .count()) === 1,
        "Failure reason missing",
      )
      await page.evaluate(() => {
        window.restorePackageEncoder()
        window.packageFillQa.fill(undefined)
      })
      await page.waitForFunction(
        () => window.packageFillQa.snapshot().status === "none",
      )
      await page.evaluate(() =>
        window.packageFillQa.fill({ kind: "solid", color: "#908070" }),
      )
      await ready()
    },
  )
  await check("unmount disconnects the viewport observer", async () => {
    await page.evaluate(() => window.packageFillQa.unmount())
    await page.locator('[data-testid="unmounted"]').waitFor()
    await page.waitForFunction(() => window.packageFillObservers === 0)
  })
  assert(errors.length === 0, errors.join("\n"))
  assert(blocked.length === 0, "Unexpected non-loopback request")
  success = true
} catch (error) {
  errors.push(String(error?.stack ?? error))
} finally {
  await browser?.close()
  await server?.close()
  const unchanged = await Promise.all(
    inputHashes.map(async (item) => ({
      ...item,
      unchanged:
        item.sha256 ===
        createHash("sha256")
          .update(await readFile(resolve(root, item.path)))
          .digest("hex"),
    })),
  )

  if (unchanged.some((item) => !item.unchanged)) {
    success = false
    errors.push("Tested source changed during browser run")
  }

  await writeFile(
    resolve(evidence, "result.json"),
    JSON.stringify(
      {
        success,
        receipts,
        errors,
        blocked,
        source: unchanged,
        scope:
          "Actual trusted raster helper, viewport hook, native canvas decode, CSS/PNG pixels and existing snapshot projection. Synthetic component fixture; no production, private customer, complete package renderer or PSTN acceptance.",
      },
      null,
      2,
    ),
  )
}

console.log(
  JSON.stringify({ success, groups: receipts.length, evidence, errors }),
)

if (!success) {
  process.exitCode = 1
}
