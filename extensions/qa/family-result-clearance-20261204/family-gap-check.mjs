import { chromium, webkit } from "@playwright/test"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { createHash } from "node:crypto"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const server = JSON.parse(
  await readFile(process.env.QA_SERVER_MANIFEST, "utf8"),
)
const rule = await readFile(path.join(here, "scoped-rule.css"), "utf8")
const engine = process.env.QA_BROWSER || "chromium"
const label = `family-gap-${engine}`
const report = {
  startedAt: new Date().toISOString(),
  baseRevision: server.revision,
  renderer: server.renderer,
  engine,
  ruleSha256: createHash("sha256").update(rule).digest("hex"),
  scope:
    "The exact a3 native renderer with a single test-injected CSS rule that is byte-for-byte present in the isolated source patch. Every Family results/recap state plus all question subphases of affected picture/image-answer cards, at desktop and mobile. The baseline and changed rule are measured separately; this is focused source-CSS acceptance, not a claim of a newly compiled runtime.",
  checks: [],
  failures: [],
  pageErrors: [],
  blocked: [],
  screenshots: [],
  complete: false,
}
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
const screenshotDir = path.join(here, "screenshots", label)
await mkdir(screenshotDir, { recursive: true })
const persist = () =>
  writeFile(path.join(here, `${label}.json`), JSON.stringify(report, null, 2))
const overlaps = (a, b) =>
  Math.min(a.right, b.right) - Math.max(a.x, b.x) > 2 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 2
const inside = (a, b) =>
  a.x >= b.x - 2 &&
  a.y >= b.y - 2 &&
  a.right <= b.right + 2 &&
  a.bottom <= b.bottom + 2
const same = (a, b, tolerance = 0.2) =>
  ["x", "y", "width", "height"].every(
    (key) => Math.abs(a[key] - b[key]) <= tolerance,
  )
const capture = async (page, name) => {
  const file = path.join(screenshotDir, `${name}.jpg`)
  await page.screenshot({ path: file, type: "jpeg", quality: 84 })
  const bytes = await readFile(file)
  const value = {
    file: path.relative(here, file),
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  }
  report.screenshots.push(value)

  return value
}
const read = (page) =>
  new Promise((resolve) => {
    resolve(
      page.evaluate(() => {
        const state = window.fullPreviewQA.inspect()
        const grid = document
          .getElementById("stage")
          .shadowRoot.querySelector(".fm-answers")

        return {
          ...state,
          grid: grid
            ? {
                gap: getComputedStyle(grid).rowGap,
                images: grid.dataset.images,
                count: grid.dataset.count,
                scoped: Boolean(
                  grid.matches(
                    '.fm-world.fm-with-picture .fm-answers[data-images="true"]:not([data-count="5"])',
                  ),
                ),
              }
            : null,
        }
      }),
    )
  })

try {
  for (const viewport of [
    { name: "desktop", width: 1280, height: 820 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    const page = await browser.newPage({
      viewport: { width: viewport.width, height: viewport.height },
    })
    page.on("pageerror", (error) =>
      report.pageErrors.push({ viewport: viewport.name, error: String(error) }),
    )
    await page.route("**/*", (route) => {
      const request = route.request()

      if (
        !["GET", "HEAD"].includes(request.method()) ||
        new URL(request.url()).origin !== server.origin
      ) {
        report.blocked.push({ method: request.method(), url: request.url() })

        return route.abort()
      }

      return route.continue()
    })

    try {
      await page.goto(`${server.origin}/?game=family-mixup`, {
        waitUntil: "domcontentloaded",
        timeout: 120_000,
      })
      await page.waitForFunction(
        () => document.getElementById("status")?.dataset.ready === "true",
        null,
        { timeout: 120_000 },
      )
      const cases = await page.evaluate(() =>
        window.fullPreviewQA.session.chapters
          .map((chapter, index) => {
            const card = window.fullPreviewQA.draft.show.cards.find(
              (candidateCard) => candidateCard.key === chapter.authoredKey,
            )
            const affected =
              ["quiz", "survey"].includes(card.kind) &&
              card.media?.type === "image" &&
              card.answers.length !== 5 &&
              card.answers.some(
                (answer) =>
                  answer.imageUrl && ["image", "both"].includes(answer.display),
              )

            return { index, chapter, affected }
          })
          .filter(
            (item) =>
              ["results", "answerRecap"].includes(item.chapter.phase) ||
              item.affected,
          ),
      )
      for (const item of cases) {
        await page.evaluate(() =>
          document
            .getElementById("stage")
            .shadowRoot.getElementById("qa-family-gap")
            ?.remove(),
        )
        await page.evaluate(
          (index) => window.fullPreviewQA.seek(index),
          item.index,
        )
        await page.waitForFunction(
          (index) => {
            const s = window.fullPreviewQA.inspect()

            return (
              s.index === index &&
              s.native?.index === String(index) &&
              s.images.every((image) => image.complete && image.width > 0)
            )
          },
          item.index,
          { timeout: 45_000 },
        )
        await page.evaluate(
          () =>
            new Promise((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(resolve))
            }),
        )
        const before = await read(page)
        const knownFailure = [33, 210].includes(item.index)
        const beforeOverlaps = before.badges.flatMap((badge) =>
          before.numbers
            .filter((number) => overlaps(badge.rect, number.rect))
            .map((number) => ({ badge: badge.text, number: number.text })),
        )
        const beforeScreenshot = knownFailure
          ? await capture(page, `${viewport.name}-${item.index}-before`)
          : null
        await page.evaluate((css) => {
          const style = document.createElement("style")
          style.id = "qa-family-gap"
          style.textContent = css
          document.getElementById("stage").shadowRoot.append(style)
        }, rule)
        await page.evaluate(
          () =>
            new Promise((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(resolve))
            }),
        )
        const after = await read(page)
        const errors = []

        if (knownFailure && beforeOverlaps.length === 0) {
          errors.push("Expected native pre-fix overlap was not reproduced")
        }

        if (
          JSON.stringify(before.expected) !== JSON.stringify(after.expected)
        ) {
          errors.push("Authored question/answer/media changed")
        }

        if (
          JSON.stringify(
            before.numbers.map((answerNumber) => answerNumber.text),
          ) !==
          JSON.stringify(after.numbers.map((answerNumber) => answerNumber.text))
        ) {
          errors.push("Answer numbering changed")
        }

        if (
          before.plays !== 0 ||
          after.plays !== 0 ||
          !after.snapshot.clock.paused
        ) {
          errors.push("Paused gallery started media")
        }

        if (after.fitOverflow.length) {
          errors.push("Visible fitted text overflows")
        }

        for (const choice of after.choices) {
          if (!inside(choice.rect, after.stageRect)) {
            errors.push("Choice leaves the stage")
          }
        }
        for (const number of after.numbers) {
          if (!inside(number.rect, after.stageRect)) {
            errors.push("Number plate leaves the stage")
          }
        }
        for (const badge of after.badges) {
          if (!inside(badge.rect, after.stageRect)) {
            errors.push("Badge leaves the stage")
          }

          if (after.question && overlaps(badge.rect, after.question.rect)) {
            errors.push("Badge overlaps question")
          }

          if (
            after.numbers.some((number) => overlaps(badge.rect, number.rect))
          ) {
            errors.push("Badge overlaps number")
          }

          if (
            after.images
              .filter((image) => image.choice !== undefined)
              .some((image) => overlaps(badge.rect, image.rect))
          ) {
            errors.push("Badge overlaps answer image")
          }
        }

        if (!before.grid?.scoped) {
          if (JSON.stringify(before.grid) !== JSON.stringify(after.grid)) {
            errors.push("Unrelated grid setting changed")
          }

          if (
            before.choices.some(
              (choice, index) => !same(choice.rect, after.choices[index].rect),
            )
          ) {
            errors.push("Unrelated choice geometry changed")
          }
        } else if (after.grid.gap !== "64px") {
          errors.push("Committed row clearance did not apply")
        }

        const afterScreenshot =
          knownFailure || errors.length
            ? await capture(page, `${viewport.name}-${item.index}-after`)
            : null
        const record = {
          viewport: viewport.name,
          index: item.index,
          chapterId: item.chapter.id,
          phase: item.chapter.phase,
          affected: item.affected,
          knownFailure,
          beforeOverlaps,
          beforeGrid: before.grid,
          afterGrid: after.grid,
          beforeNumbers: before.numbers,
          afterNumbers: after.numbers,
          beforeBadges: before.badges,
          afterBadges: after.badges,
          beforeScreenshot,
          afterScreenshot,
          errors,
          passed: errors.length === 0,
        }

        if (record.passed) {
          report.checks.push(record)
        } else {
          report.failures.push(record)
        }

        if (knownFailure || errors.length) {
          console.log(
            JSON.stringify({
              viewport: viewport.name,
              index: item.index,
              passed: record.passed,
              errors,
              beforeOverlaps,
            }),
          )
        }
      }
    } finally {
      await page.close()
      await persist()
    }
  }
  report.complete =
    report.checks.filter((item) => item.knownFailure).length === 4 &&
    report.failures.length === 0 &&
    report.pageErrors.length === 0 &&
    report.blocked.length === 0
} catch (error) {
  report.error = String(error)
} finally {
  await browser.close()
  report.finishedAt = new Date().toISOString()
  await persist()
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
