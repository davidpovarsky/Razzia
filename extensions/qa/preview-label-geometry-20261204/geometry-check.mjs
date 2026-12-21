import assert from "node:assert/strict"
import { chromium, webkit } from "@playwright/test"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"
const here = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(here, "../../..")
const full =
  "/mnt/development/projects/tadazz-rich-media-picker-20261203/extensions/qa/full-preview-acceptance-20261204"
const current = JSON.parse(
  await readFile(path.join(full, "candidate-server.json"), "utf8"),
)
const baseline = JSON.parse(
  await readFile(path.join(here, "baseline/candidate-server.json"), "utf8"),
)
const initial = JSON.parse(
  await readFile(path.join(full, "sweep-chromium-initial.json"), "utf8"),
)
const engine = process.env.QA_BROWSER || "chromium",
  attempt = process.env.QA_ATTEMPT || "initial"
const label = `geometry-${engine}-${attempt}`
const patch = await readFile(path.join(here, "scoped-layout-patch.css"), "utf8")
const sourceCss = await readFile(
  path.join(
    root,
    "extensions/src/presentation/original-themes/approved-theme.css",
  ),
  "utf8",
)
const hash = (value) => createHash("sha256").update(value).digest("hex")
const inside = (a, b, tolerance = 2) =>
  a.x >= b.x - tolerance &&
  a.y >= b.y - tolerance &&
  a.right <= b.right + tolerance &&
  a.bottom <= b.bottom + tolerance
const overlap = (a, b) =>
  Math.min(a.right, b.right) - Math.max(a.x, b.x) > 2 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 2
const report = {
  startedAt: new Date().toISOString(),
  engine,
  attempt,
  revision: current.revision,
  renderer: current.renderer,
  baselineRevision: baseline.revision,
  baselineRenderer: baseline.renderer,
  qualification:
    "Actual unmodified pinned0bb and6aea renderers reproduce the inherited defect. After checks use the exact6aea renderer with only two scoped CSS rules derived verbatim from the isolated product patch. No source data edits; final compiled revision must subsequently repeat acceptance.",
  patchSha256: hash(patch),
  sourceCssSha256: hash(sourceCss),
  baseline: [],
  checks: [],
  failures: [],
  screenshots: [],
  pageErrors: [],
  blockedRequests: [],
  complete: false,
}
const affectedFiles = [
  "extensions/src/presentation/original-themes/approved-theme.css",
  "extensions/src/presentation/original-themes/original-themes.css",
  "extensions/src/presentation/original-themes/OriginalThemeScene.tsx",
  "extensions/src/presentation/stage-fit-text.tsx",
]
report.inheritedSource = affectedFiles.map((file) => {
  const old = execFileSync("git", ["show", `${baseline.revision}:${file}`], {
    cwd: root,
  })
  const now = execFileSync("git", ["show", `${current.revision}:${file}`], {
    cwd: root,
  })
  assert.equal(hash(old), hash(now))

  return { file, baselineSha256: hash(old), candidateSha256: hash(now) }
})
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
await mkdir(path.join(here, "screenshots", label), { recursive: true })
const save = () =>
  new Promise((resolve) => {
    resolve(
      writeFile(
        path.join(here, `${label}.json`),
        JSON.stringify(report, null, 2),
      ),
    )
  })
const screenshot = async (page, name, evidence) => {
  const file = path.join(here, "screenshots", label, `${name}.jpg`)
  await page.screenshot({ path: file, type: "jpeg", quality: 82 })
  const bytes = await readFile(file)
  const item = {
    ...evidence,
    file: path.relative(here, file),
    sha256: hash(bytes),
    bytes: bytes.length,
  }
  report.screenshots.push(item)

  return item.file
}
async function open(server, game, viewport) {
  const page = await browser.newPage({
    viewport: { width: viewport.width, height: viewport.height },
  })
  page.setDefaultTimeout(90_000)
  page.on("pageerror", (error) =>
    report.pageErrors.push({ game, error: String(error) }),
  )
  await page.route("**/*", (route) => {
    const req = route.request()

    if (
      !["GET", "HEAD"].includes(req.method()) ||
      new URL(req.url()).origin !== server.origin
    ) {
      report.blockedRequests.push({ method: req.method(), url: req.url() })

      return route.abort()
    }

    return route.continue()
  })
  await page.goto(`${server.origin}/?game=${game}`, {
    waitUntil: "domcontentloaded",
    timeout: 120_000,
  })
  await page.waitForFunction(
    () => document.getElementById("status")?.dataset.ready === "true",
    null,
    { timeout: 120_000 },
  )

  return page
}
async function seek(page, index) {
  await page.evaluate(
    (targetIndex) => window.fullPreviewQA.seek(targetIndex),
    index,
  )
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      }),
  )
  await page.waitForFunction(
    (targetIndex) => {
      const view = window.fullPreviewQA.inspect()

      return (
        view.index === targetIndex &&
        view.native?.ready === "true" &&
        view.images.every((image) => image.complete && image.width > 0)
      )
    },
    index,
    { timeout: 30_000 },
  )
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      }),
  )
}
function state(page) {
  return new Promise((resolve) => {
    resolve(
      page.evaluate(() => {
        const viewState = window.fullPreviewQA.inspect(),
          shadow = document.querySelector("#stage").shadowRoot
        const box = (element) => {
          const r = element.getBoundingClientRect()

          return {
            x: r.x,
            y: r.y,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          }
        }

        return {
          ...viewState,
          badges: [...shadow.querySelectorAll(".answer-result-badge")]
            .filter(
              (element) => getComputedStyle(element).visibility !== "hidden",
            )
            .map((element) => ({
              text: element.textContent,
              rect: box(element),
            })),
          numbers: [
            ...shadow.querySelectorAll(
              ".og-choice-number,.fm-answer-index,.answer-index",
            ),
          ]
            .filter((element) => element.getBoundingClientRect().height > 0)
            .map((element) => ({
              text: element.textContent,
              rect: box(element),
            })),
          fitOverflow: [
            ...shadow.querySelectorAll('[data-fit-overflow="true"]'),
          ].map((element) => element.textContent),
        }
      }),
    )
  })
}
function issues(value) {
  const result = []

  if (value.native?.ready !== "true") {
    result.push("stage not committed")
  }

  if (value.choices.length !== value.expected.answers.length) {
    result.push("answer count changed")
  }

  for (const run of value.textRuns) {
    if (
      run.text &&
      (!inside(run.rect, value.stageRect) ||
        (run.container && !inside(run.rect, run.container, 3)))
    ) {
      result.push(`clipped authored text: ${run.text}`)
    }
  }
  for (const choice of value.choices) {
    if (!inside(choice.rect, value.stageRect)) {
      result.push(`card outside stage: ${choice.index}`)
    }

    if (value.question && overlap(choice.rect, value.question.rect)) {
      result.push(`card overlaps question: ${choice.index}`)
    }
  }
  for (const badge of value.badges) {
    if (!inside(badge.rect, value.stageRect)) {
      result.push("result badge outside stage")
    }

    if (value.question && overlap(badge.rect, value.question.rect)) {
      result.push("result badge overlaps question")
    }

    if (value.numbers.some((number) => overlap(badge.rect, number.rect))) {
      result.push("result badge overlaps answer number")
    }

    if (value.images.some((image) => overlap(badge.rect, image.rect))) {
      result.push("result badge overlaps answer image")
    }

    if (
      value.textRuns.some((run) => run.text && overlap(run.rect, badge.rect))
    ) {
      result.push("result badge overlaps answer text")
    }
  }

  if (
    value.numbers.length !== value.choices.length ||
    value.numbers.some((item, index) => Number(item.text.trim()) !== index + 1)
  ) {
    result.push("answer numbering changed")
  }

  for (const number of value.numbers) {
    if (!inside(number.rect, value.stageRect)) {
      result.push("answer number outside stage")
    }

    if (
      value.textRuns.some((run) => run.text && overlap(number.rect, run.rect))
    ) {
      result.push("answer number overlaps authored text")
    }
  }

  if (value.fitOverflow.length) {
    result.push(
      `text fitter reports overflow: ${value.fitOverflow.join(" | ")}`,
    )
  }

  if (value.images.some((image) => !image.complete || image.width <= 0)) {
    result.push("image did not decode")
  }

  return result
}
const failing = initial.failures.filter((item) =>
  item.issues?.some((issue) => issue.includes("fits its panel")),
)

try {
  for (const viewport of [
    { name: "desktop", width: 1280, height: 820 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    for (const game of current.publicSources) {
      if (
        attempt !== "initial" &&
        ["great-guessoff", "family-mixup"].includes(game.id)
      ) {
        continue
      }

      const known = failing.filter((item) => item.game === game.id)

      if (
        attempt === "initial" &&
        known.length &&
        ["royal-quiz", "neon-arcade", "retro-tv"].includes(game.id)
      ) {
        const page = await open(baseline, game.id, viewport)

        try {
          const [{ index }] = known
          await seek(page, index)
          const before = await state(page),
            failed = issues(before)
          const record = {
            game: game.id,
            viewport: viewport.name,
            index,
            chapterId: before.chapter.id,
            reproduced: failed.some((issue) =>
              issue.startsWith("clipped authored text"),
            ),
            issues: failed,
            state: before,
          }
          record.screenshot = await screenshot(
            page,
            `${game.id}-${viewport.name}-baseline0bb`,
            { game: game.id, viewport: viewport.name, index, baseline: true },
          )
          report.baseline.push(record)
        } finally {
          await page.close()
        }
      }

      const page = await open(current, game.id, viewport)

      try {
        const inventory = await page.evaluate(() => ({
          chapters: window.fullPreviewQA.session.chapters,
          cards: window.fullPreviewQA.draft.show.cards,
        }))
        const questions = inventory.cards.filter((card) =>
          ["quiz", "survey"].includes(card.kind),
        )
        const chosenCards = new Set(
          [
            questions[0]?.key,
            questions.find((card) =>
              card.answers.some((answer) => answer.imageUrl),
            )?.key,
            questions.find((card) => card.answers.length === 5)?.key,
            [...questions].sort(
              (a, b) =>
                Math.max(...b.answers.map((answer) => answer.text.length)) -
                Math.max(...a.answers.map((answer) => answer.text.length)),
            )[0]?.key,
          ].filter(Boolean),
        )
        const indices = new Set(
          attempt === "initial" ? known.map((item) => item.index) : [],
        )
        inventory.chapters.forEach((chapter, index) => {
          if (
            attempt === "initial"
              ? chosenCards.has(chapter.authoredKey) &&
                ["answerCards", "results"].includes(chapter.phase)
              : chapter.phase === "results" &&
                questions.some(
                  (card) =>
                    card.key === chapter.authoredKey &&
                    card.answers.some((answer) => answer.imageUrl),
                )
          ) {
            indices.add(index)
          }
        })
        await page.evaluate((css) => {
          const shadow = document.querySelector("#stage").shadowRoot
          const element = document.createElement("style")
          element.id = "scoped-product-layout-patch"
          element.textContent = css
          shadow.append(element)
        }, patch)
        for (const index of [...indices].sort((a, b) => a - b)) {
          await seek(page, index)
          const value = await state(page),
            errors = issues(value)
          const record = {
            game: game.id,
            viewport: viewport.name,
            index,
            chapterId: value.chapter.id,
            phase: value.chapter.phase,
            passed: errors.length === 0,
            issues: errors,
            answerCount: value.choices.length,
            images: value.images.length,
            badges: value.badges.length,
            numbers: value.numbers.map((item) => item.text),
            textRuns: value.textRuns,
          }

          if (errors.length) {
            record.state = value
            report.failures.push(record)
          } else {
            report.checks.push(record)
          }

          if (
            errors.length ||
            (known.length && index === known[0].index) ||
            index === Math.min(...indices)
          ) {
            record.screenshot = await screenshot(
              page,
              `${game.id}-${viewport.name}-${index}-${errors.length ? "failure" : "fixed"}`,
              { game: game.id, viewport: viewport.name, index, patched: true },
            )
          }

          console.log(
            JSON.stringify({
              game: game.id,
              viewport: viewport.name,
              index,
              passed: record.passed,
              issues: errors,
            }),
          )
        }
      } finally {
        await page.close()
        await save()
      }
    }
  }
  report.complete =
    report.failures.length === 0 &&
    (attempt !== "initial" ||
      (report.baseline.filter((item) => item.viewport === "desktop").length ===
        3 &&
        report.baseline
          .filter((item) => item.viewport === "desktop")
          .every((item) => item.reproduced))) &&
    report.pageErrors.length === 0 &&
    report.blockedRequests.length === 0
} catch (error) {
  report.error = String(error)
} finally {
  await browser.close()
  report.finishedAt = new Date().toISOString()
  await save()
}

console.log(
  JSON.stringify({
    complete: report.complete,
    passed: report.checks.length,
    failed: report.failures.length,
    baseline: report.baseline.map((item) => ({
      game: item.game,
      viewport: item.viewport,
      reproduced: item.reproduced,
    })),
    error: report.error,
  }),
)

if (!report.complete) {
  process.exitCode = 1
}
