import assert from "node:assert/strict"
import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { chromium } from "@playwright/test"

const root = fileURLToPath(new URL("../../", import.meta.url))
const assets = path.join(root, "packages/web/public")
const renderer = path.join(root, "extensions/dist/application-preview")
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost")

  if (url.pathname === "/") {
    res.setHeader("Content-Type", "text/html")
    res.end(
      '<html><body style="margin:0"><div id="surface" style="width:100vw;height:100vh"></div></body></html>',
    )

    return
  }

  const base = ["/renderer.mjs", "/renderer.css"].includes(url.pathname)
    ? renderer
    : assets
  const file = path.resolve(base, `.${decodeURIComponent(url.pathname)}`)

  if (!file.startsWith(base + path.sep)) {
    res.writeHead(403).end()

    return
  }

  try {
    const mime = {
      ".mjs": "text/javascript",
      ".css": "text/css",
      ".webp": "image/webp",
      ".png": "image/png",
      ".woff2": "font/woff2",
    }
    res.setHeader(
      "Content-Type",
      mime[path.extname(file)] ?? "application/octet-stream",
    )
    res.end(await readFile(file))
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})
let browser = undefined

try {
  browser = await chromium.launch({
    executablePath:
      process.env.TADAZZ_QA_CHROMIUM ?? "/opt/credit-monitor/browser/chrome",
    headless: true,
    args: ["--no-sandbox"],
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  const evidence = await page.evaluate(async () => {
    const { mount } = await import("/renderer.mjs")
    const css = await fetch("/renderer.css").then((r) => r.text())
    const surface = document.getElementById("surface")
    let unavailable = 0
    const runtime = mount(surface, css, () => {
      const previous = unavailable
      unavailable += 1

      return previous
    })
    const deepFreeze = (value) => {
      if (value && typeof value === "object") {
        Object.values(value).forEach(deepFreeze)
        Object.freeze(value)
      }

      return value
    }
    const show = deepFreeze({
      format: "tada-show",
      version: 1,
      title: "Synthetic Family clock regression",
      baseGameMode: "quiz",
      settings: [],
      defaults: {
        showTheme: { id: "family-mixup", version: "1.0.0", overrides: {} },
      },
      cards: [
        {
          key: "Q01",
          kind: "quiz",
          question: "Pick a picture",
          questionType: "single",
          timeSeconds: 20,
          answers: [1, 2, 3, 4].map((i) => ({
            text: `Choice ${i}`,
            imageUrl:
              "/tadazz-show/family-mixup/family-emblem-jewish-20261203.webp",
            display: "both",
            alt: "Synthetic image",
          })),
          correctAnswers: [1],
        },
      ],
    })
    const update = (chapterIndex, epoch, { sequence, elapsedMs }) =>
      runtime.update({
        show,
        chapterIndex,
        role: "spectator",
        locale: "en",
        reducedMotion: false,
        soundEnabled: false,
        audioContext: "gameplay",
        mediaRevealed: false,
        scopeIds: { Q01: "12345678-1234-4234-8234-123456789abc" },
        clock: {
          epoch,
          sequence,
          elapsedMs,
          deadlineMs: chapterIndex === 2 ? 20000 : null,
          paused: false,
        },
      })

    try {
      await update(1, 1, { sequence: 1, elapsedMs: 0 })
    } catch (e) {
      throw new Error(JSON.stringify(e.issues ?? e.message))
    }

    const shadow = surface.shadowRoot
    const cards = () => [
      ...shadow.querySelectorAll("[data-testid^='tadazz-card-']"),
    ]
    const initial = cards()

    if (initial.length !== 4) {
      throw new Error(
        `Expected four actual Family answer cards, received ${initial.length}`,
      )
    }

    const stage = shadow.querySelector("[data-testid=tadazz-stage]")
    let completions = 0
    stage.addEventListener("tadazz:animation-complete", () => {
      const previous = completions
      completions += 1

      return previous
    })
    let stable = true
    for (let tick = 2; tick <= 36; tick += 1) {
      await new Promise((resolve) => {
        setTimeout(resolve, 80)
      })
      await update(1, 1, { sequence: tick, elapsedMs: tick * 80 })
      stable &&= cards().every((node, index) => node === initial[index])
    }
    const afterEntrance = completions
    for (let tick = 37; tick <= 47; tick += 1) {
      await new Promise((resolve) => {
        setTimeout(resolve, 80)
      })
      await update(1, 1, { sequence: tick, elapsedMs: tick * 80 })
    }
    const result = {
      cards: initial.length,
      stable,
      completionCount: completions,
      afterEntrance,
      unavailable,
      finalOpacity: initial.map((node) => getComputedStyle(node).opacity),
      family: Boolean(shadow.querySelector(".fm-answers")),
    }
    runtime.dispose()

    return result
  })
  console.log(JSON.stringify(evidence, null, 2))
  assert.equal(evidence.cards, 4)
  assert.equal(evidence.family, true)
  assert.equal(evidence.stable, true)
  assert.equal(evidence.unavailable, 0)
  assert.equal(evidence.completionCount, 1)
  assert.equal(evidence.afterEntrance, evidence.completionCount)
  assert.deepEqual(evidence.finalOpacity, ["1", "1", "1", "1"])
} finally {
  await browser?.close()
  await new Promise((resolve) => {
    server.close(resolve)
  })
}
