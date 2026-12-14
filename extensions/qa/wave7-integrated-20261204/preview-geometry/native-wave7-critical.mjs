import assert from "node:assert/strict"
import { chromium, webkit } from "@playwright/test"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { createHash } from "node:crypto"
import path from "node:path"
import { fileURLToPath } from "node:url"
const here = path.dirname(fileURLToPath(import.meta.url))
const server = JSON.parse(
  await readFile(process.env.QA_SERVER_MANIFEST, "utf8"),
)
assert.equal(server.revision, process.env.QA_EXPECT_REVISION)
const previous = JSON.parse(
  await readFile(
    "/mnt/development/projects/tadazz-preview-label-geometry-20261204/extensions/qa/preview-label-geometry-20261204/geometry-chromium-initial.json",
    "utf8",
  ),
)
const engine = process.env.QA_BROWSER || "chromium"
const name = `native-wave7-critical-${server.revision.slice(0, 8)}-${engine}`
const report = {
  startedAt: new Date().toISOString(),
  revision: server.revision,
  renderer: server.renderer,
  engine,
  scope:
    "The exact newly built application runtime, with no injected CSS or renderer/source replacements, revisits every reproduced desktop caption defect, every original image-badge failure, and both Family result-number overlap chapters at both viewports.",
  checks: [],
  failures: [],
  pageErrors: [],
  blocked: [],
  screenshots: [],
  complete: false,
}
const cases = [
  ...new Map(
    [
      ...previous.baseline.filter((item) => item.viewport === "desktop"),
      ...previous.failures.filter((item) => item.viewport === "desktop"),
    ].map((item) => [
      `${item.game}/${item.index}`,
      { game: item.game, index: item.index },
    ]),
  ).values(),
]
cases.push(
  { game: "family-mixup", index: 33 },
  { game: "family-mixup", index: 210 },
)
assert.equal(cases.length, 8)
const browser = await (engine === "webkit" ? webkit : chromium).launch(
  engine === "webkit"
    ? { headless: true }
    : {
        headless: true,
        executablePath: "/opt/credit-monitor/browser/chrome",
        args: ["--no-sandbox"],
      },
)
report.browser = browser.version()
await mkdir(path.join(here, "screenshots", name), { recursive: true })
const inside = (a, b, tolerance = 3) =>
  a.x >= b.x - tolerance &&
  a.y >= b.y - tolerance &&
  a.right <= b.right + tolerance &&
  a.bottom <= b.bottom + tolerance
const overlaps = (a, b) =>
  Math.min(a.right, b.right) - Math.max(a.x, b.x) > 2 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 2

try {
  for (const viewport of [
    { name: "desktop", width: 1280, height: 820 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    for (const game of [...new Set(cases.map((item) => item.game))]) {
      const page = await browser.newPage({
        viewport: { width: viewport.width, height: viewport.height },
      })
      page.on("pageerror", (error) =>
        report.pageErrors.push({ game, error: String(error) }),
      )
      await page.route("**/*", (route) => {
        const req = route.request()

        if (
          !["GET", "HEAD"].includes(req.method()) ||
          new URL(req.url()).origin !== server.origin
        ) {
          report.blocked.push({ method: req.method(), url: req.url() })

          return route.abort()
        }

        return route.continue()
      })

      try {
        await page.goto(`${server.origin}/?game=${game}`, {
          waitUntil: "domcontentloaded",
          timeout: 120_000,
        })
        await page.waitForFunction(
          () => document.getElementById("status")?.dataset.ready === "true",
          null,
          { timeout: 120_000 },
        )
        for (const item of cases.filter(
          (candidateCase) => candidateCase.game === game,
        )) {
          await page.evaluate(
            (index) => window.fullPreviewQA.seek(index),
            item.index,
          )
          await page.evaluate(
            () =>
              new Promise((resolve) => {
                requestAnimationFrame(() => requestAnimationFrame(resolve))
              }),
          )
          await page.waitForFunction(
            (index) => {
              const value = window.fullPreviewQA.inspect()

              return (
                value.index === index &&
                value.native?.ready === "true" &&
                value.images.every((image) => image.complete && image.width > 0)
              )
            },
            item.index,
            { timeout: 30_000 },
          )
          const state = await page.evaluate(() =>
            window.fullPreviewQA.inspect(),
          )
          const errors = []

          if (state.fitOverflow.length) {
            errors.push(
              `fit overflow: ${state.fitOverflow
                .map((overflowEntry) => overflowEntry.text)
                .join(" | ")}`,
            )
          }

          for (const run of state.textRuns) {
            if (
              run.text &&
              (!inside(run.rect, state.stageRect) ||
                (run.container &&
                  (!inside(run.rect, run.container) ||
                    (run.ink && !inside(run.ink, run.container)))))
            ) {
              errors.push(`clipped text: ${run.text}`)
            }
          }
          for (const badge of state.badges) {
            if (!inside(badge.rect, state.stageRect)) {
              errors.push("badge outside stage")
            }

            if (state.question && overlaps(badge.rect, state.question.rect)) {
              errors.push("badge overlaps question")
            }

            if (
              state.numbers.some((number) => overlaps(badge.rect, number.rect))
            ) {
              errors.push("badge overlaps number")
            }

            if (
              state.images
                .filter((image) => image.choice !== undefined)
                .some((image) => overlaps(badge.rect, image.rect))
            ) {
              errors.push("badge overlaps answer image")
            }
          }

          if (
            state.numbers.length !== state.expected.answers.length ||
            state.numbers.some((number, i) => Number(number.text) !== i + 1)
          ) {
            errors.push("answer numbering changed")
          }

          if (
            state.plays ||
            state.renderedMedia.some((media) => !media.paused && !media.ended)
          ) {
            errors.push("muted paused preview started playback")
          }

          const record = {
            game,
            viewport: viewport.name,
            index: item.index,
            chapterId: state.chapter.id,
            passed: errors.length === 0,
            errors,
            state,
          }
          const file = path.join(
            here,
            "screenshots",
            name,
            `${game}-${viewport.name}-${item.index}.jpg`,
          )
          await page.screenshot({ path: file, type: "jpeg", quality: 82 })
          const bytes = await readFile(file)
          report.screenshots.push({
            path: path.relative(here, file),
            sha256: createHash("sha256").update(bytes).digest("hex"),
            bytes: bytes.length,
          })
          record.screenshot = path.relative(here, file)

          if (record.passed) {
            report.checks.push(record)
          } else {
            report.failures.push(record)
          }

          console.log(
            JSON.stringify({
              game,
              viewport: viewport.name,
              index: item.index,
              passed: record.passed,
              errors,
            }),
          )
        }
      } finally {
        await page.close()
        await writeFile(
          path.join(here, `${name}.json`),
          JSON.stringify(report, null, 2),
        )
      }
    }
  }
  report.expectedCases = cases.length * 2
  report.complete =
    report.checks.length === report.expectedCases &&
    report.failures.length === 0 &&
    report.pageErrors.length === 0 &&
    report.blocked.length === 0
} catch (error) {
  report.error = String(error)
} finally {
  await browser.close()
  report.finishedAt = new Date().toISOString()
  await writeFile(
    path.join(here, `${name}.json`),
    JSON.stringify(report, null, 2),
  )
}

console.log(
  JSON.stringify({
    engine,
    complete: report.complete,
    checks: report.checks.length,
    failures: report.failures.length,
    error: report.error,
  }),
)

if (!report.complete) {
  process.exitCode = 1
}
