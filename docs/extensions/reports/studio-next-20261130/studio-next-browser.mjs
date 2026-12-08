/**
 * Final integrated Studio acceptance, against the separately deployed review host.
 * Adapted from the real native-host/login harnesses in extensions/qa and
 * docs/extensions/reports/ux-release-20261130/combined-browser.mjs.
 *
 * No app mock, renderer substitution, production request, dependency install or
 * build is performed here. Mutations use disposable copies in the review account.
 * A candidate index and build receipt are mandatory; served assets are hash-bound.
 *
 * node studio-next-browser.mjs --origin http://127.0.0.1:4390 \
 *   --candidate-index /absolute/candidate/web/index.html \
 *   --build-receipt /absolute/candidate/build-receipt.json \
 *   --state-dir /mnt/development/runtime/studio-review-20261130 \
 *   --run integrated-v1 [--groups catalogue,editor,add,styles,layouts,portals,readonly,stress]
 */
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const argv = new Map()
for (let i = 2; i < process.argv.length; i += 2) {
  assert(
    process.argv[i].startsWith("--") && process.argv[i + 1],
    "Arguments are --key value pairs",
  )
  argv.set(process.argv[i].slice(2), process.argv[i + 1])
}
const root =
  argv.get("repo") ??
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
const { origin } = new URL(argv.get("origin") ?? "http://127.0.0.1:4390")
const host = new URL(origin).hostname
assert(
  ["127.0.0.1", "localhost", "studio-review-130-110-238-163.nip.io"].includes(
    host,
  ),
  "Only the assigned separate review host is allowed",
)
assert(
  !/(^|\.)tadazz\./iu.test(host),
  "Production is outside this harness scope",
)
const candidateIndex = argv.get("candidate-index")
const receiptFile = argv.get("build-receipt")
assert(
  candidateIndex && receiptFile,
  "Root must pin the exact candidate index and build receipt before execution",
)
const stateDir =
  argv.get("state-dir") ?? "/mnt/development/runtime/studio-review-20261130"
const run =
  argv.get("run") ??
  `integrated-${new Date().toISOString().replace(/[:.]/gu, "-")}`
assert(/^[A-Za-z0-9._-]+$/u.test(run), "Safe evidence run name")
const out = argv.get("out") ?? path.join(stateDir, "evidence", run)
const groupNames = [
  "catalogue",
  "editor",
  "add",
  "styles",
  "layouts",
  "portals",
  "readonly",
  "stress",
]
const groups = argv.has("groups") ? argv.get("groups").split(",") : groupNames
assert(
  groups.length && groups.every((x) => groupNames.includes(x)),
  "Unknown acceptance group",
)
const hash = (value) => createHash("sha256").update(value).digest("hex")
const require = createRequire(path.join(root, "extensions/package.json"))
const { chromium, expect } = require("@playwright/test")
const checks = [],
  errors = [],
  screenshots = [],
  metrics = [],
  createdIds = [],
  blockedRequests = []
const report = {
  run,
  origin,
  started: new Date().toISOString(),
  groups,
  success: false,
  candidateIndexSha256: hash(await fs.readFile(candidateIndex)),
  buildReceiptSha256: hash(await fs.readFile(receiptFile)),
  checks,
  errors,
  screenshots,
  metrics,
  blockedRequests,
}
await fs.mkdir(out, { recursive: true, mode: 0o700 })
const credentials = JSON.parse(
  await fs.readFile(path.join(stateDir, "credentials.json"), "utf8"),
).reviewer
assert(
  credentials?.email && credentials?.password,
  "Assigned review credentials must exist",
)
const seeds = JSON.parse(
  await fs.readFile(path.join(stateDir, "sample-games.json"), "utf8"),
).games
assert(
  seeds?.length >= 6 && seeds.every((g) => g.themeId && g.quizId),
  "Six seeded, persisted themed shows are required",
)
const kinds = [
  "quiz",
  "survey",
  "media",
  "animation",
  "transition",
  "opening",
  "closing",
  "countdown",
  "leaderboard",
  "interimResults",
  "answerRecap",
]
const expectedSemantic = {
  quiz: ["title", "timer", "answer:0"],
  survey: ["title", "timer", "answer:0"],
  media: ["media"],
  animation: ["animation|title"],
  transition: ["title"],
  opening: ["title"],
  closing: ["title"],
  countdown: ["timer"],
  leaderboard: ["leaderboard"],
  interimResults: ["leaderboard|results"],
  answerRecap: ["results|title"],
}
let browser = undefined,
  context = undefined,
  token = undefined,
  page = undefined

async function writeReport() {
  report.updated = new Date().toISOString()
  await fs.writeFile(
    path.join(out, "report.json"),
    JSON.stringify(report, null, 2),
    { mode: 0o600 },
  )
}
function safeError(error) {
  let text = String(error?.stack ?? error)
  for (const secret of [credentials.password, credentials.email, token]) {
    if (secret) {
      text = text.split(secret).join("[redacted]")
    }
  }

  return text
}
async function check(name, fn) {
  const started = Date.now()

  try {
    const detail = await fn()
    checks.push({
      name,
      passed: true,
      elapsedMs: Date.now() - started,
      ...(detail ? { detail } : {}),
    })
    console.log(`PASS ${name}`)
    await writeReport()

    return true
  } catch (error) {
    const failure = safeError(error)
    checks.push({
      name,
      passed: false,
      elapsedMs: Date.now() - started,
      failure,
    })
    console.log(`FAIL ${name}: ${failure.split("\n")[0]}`)

    if (page && !page.isClosed()) {
      await shot(page, `failure-${checks.length}`).catch(() => undefined)
    }

    await writeReport()

    return false
  }
}
async function settle(p = page) {
  await p.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    })
  })
}
async function shot(p, name) {
  await settle(p)
  const file = `${name}.jpg`
  await p.screenshot({
    path: path.join(out, file),
    type: "jpeg",
    quality: 86,
    animations: "disabled",
  })
  screenshots.push({
    file,
    sha256: hash(await fs.readFile(path.join(out, file))),
    viewport: p.viewportSize(),
  })
}
async function read(url) {
  const response = await context.request.get(origin + url, {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert.equal(response.status(), 200, `Read ${url}`)

  return response.json()
}
async function readGame(id) {
  const [native, sidecar] = await Promise.all([
    read(`/api/quizz/${id}`),
    read(`/api/extensions/quizzes/${id}`),
  ])
  const { id: _id, ...quizz } = native
  assert(
    Array.isArray(quizz.questions) && sidecar.extras?.schemaVersion === 2,
    "Real native quiz and v2 sidecar",
  )

  return { quizz, extras: sidecar.extras }
}
async function createCopy(seed, label, transform) {
  const bundle = await readGame(seed.quizId)
  bundle.quizz.subject = `Studio review QA ${run} ${label}`
  bundle.extras.quizId = "temp-new"
  bundle.extras.revision = 1
  bundle.extras.defaults.presentationLocale = "he"

  // The launcher seeds synthetic examples; only those review-account games are copied.
  if (transform) {
    transform(bundle)
  }

  const response = await context.request.post(
    `${origin}/api/extensions/quizzes`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: bundle,
    },
  )
  assert.equal(
    response.status(),
    201,
    `Create disposable ${label}: ${await response.text()}`,
  )
  const result = await response.json()
  assert(
    result.quizId && !seeds.some((s) => s.quizId === result.quizId),
    "Server minted a separate disposable id",
  )
  createdIds.push(result.quizId)

  return { id: result.quizId, seed, initial: await readGame(result.quizId) }
}
async function newPage() {
  if (page && !page.isClosed()) {
    await page.close()
  }

  page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on("pageerror", (error) =>
    errors.push({ message: safeError(error), group: report.activeGroup }),
  )
  page.on("response", (response) => {
    const url = new URL(response.url())

    if (
      token &&
      url.origin === origin &&
      response.status() >= 400 &&
      !url.pathname.endsWith("/favicon.ico")
    ) {
      errors.push({
        httpStatus: response.status(),
        path: url.pathname,
        group: report.activeGroup,
      })
    }
  })
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /maximum update depth|uncaught|hydration failed/iu.test(message.text())
    ) {
      errors.push({ message: message.text(), group: report.activeGroup })
    }
  })

  return page
}
async function openEditor(id, p = page) {
  await p.goto(`${origin}/manager/quizz/${encodeURIComponent(id)}?lng=he`, {
    waitUntil: "domcontentloaded",
  })
  const draft = p.getByTestId("studio-draft-recovery")

  if (await draft.isVisible().catch(() => false)) {
    await draft.getByTestId("studio-draft-discard").click()
  }

  await expect(p.getByTestId("editor-save-btn")).toBeEnabled({ timeout: 30000 })
  await expect(p.getByTestId("editor-workspace")).toBeVisible()
  await expect(p.getByTestId("studio-review-notice")).toContainText(
    "סביבת בדיקה",
  )
  await settle(p)
}
const panel = (id) => page.getByTestId(`editor-panel-${id}`)
async function openPanel(id) {
  if (!(await panel(id).isVisible())) {
    await page.getByTestId(`editor-panel-toggle-${id}`).click()
  }

  await expect(panel(id)).toBeVisible()
}
async function closePanel(id, assertFocus = true) {
  if (
    !(await panel(id).isVisible()) ||
    (await panel(id).getAttribute("data-docked")) === "true"
  ) {
    return
  }

  // Draft fields consume Escape to cancel; drawer dismissal starts from its close control.
  await page.getByTestId(`editor-panel-close-${id}`).focus()
  await page.keyboard.press("Escape")
  await expect(panel(id)).toBeHidden()

  if (assertFocus) {
    await expect(page.getByTestId(`editor-panel-toggle-${id}`)).toBeFocused()
  }
}
const inspector = () => page.getByTestId("studio-element-inspector")
const canvas = () => page.getByTestId("studio-canvas-editor")
const stageElement = (id) =>
  canvas()
    .locator(`[data-studio-element="${id}"]`)
    .filter({ visible: true })
    .first()
async function selectQuestion(index) {
  await openPanel("timeline")
  await page.getByTestId(`editor-question-card-${index}`).click()
  await expect(page.getByTestId("question-live-preview")).toBeVisible()

  if (
    (await panel("timeline").isVisible()) &&
    (await panel("timeline").getAttribute("data-docked")) !== "true"
  ) {
    await closePanel("timeline", false)
  }

  const answers = page.getByTestId("question-preview-phase-answers")

  if (await answers.isVisible()) {
    await answers.click()
  }

  await expect(stageElement("title")).toBeVisible({ timeout: 20000 })
  await settle()
}
async function selectScene(kind) {
  await openPanel("timeline")
  await page
    .getByTestId("editor-scene-card")
    .filter({ has: page.locator(`[data-studio-theme-thumbnail="${kind}"]`) })
    .first()
    .getByTestId("editor-scene-select")
    .click()
  await expect(page.getByTestId("studio-scene-preview-stage")).toBeVisible()
  await settle()
}
async function selectElement(id, byLayer = false) {
  if (byLayer) {
    await openPanel("edit")
    const list = inspector().locator(".studio-layer-list")

    if ((await list.getAttribute("open")) === null) {
      await list.locator("summary").click()
    }

    const labels = {
      title: "כותרת",
      timer: "טיימר",
      answers: "תשובות",
      results: "תוצאות",
      leaderboard: "טבלת מובילים",
      background: "רקע הבמה",
    }
    await list
      .getByRole("button", {
        name: new RegExp(`^${labels[id] ?? id}(?:\\s|$)`, "u"),
      })
      .click()
  } else {
    await stageElement(id).click()
  }

  await expect(inspector()).toHaveAttribute("data-selected-element", id)
}
async function inlineEdit(id, value, { cancel = false } = {}) {
  await stageElement(id).dblclick()
  const field = canvas().locator(
    "[data-studio-inline] input, [data-studio-inline] textarea",
  )
  await expect(field).toBeVisible()
  await expect(field).toBeFocused()
  await field.fill(String(value))
  await field.press(cancel ? "Escape" : "Enter")
  await expect(canvas().locator("[data-studio-inline]")).toHaveCount(0)
}
async function save(id) {
  const response = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === `/api/extensions/quizzes/${id}` &&
      r.request().method() === "PUT",
  )
  await page.getByTestId("editor-save-btn").click()
  const result = await response
  assert.equal(
    result.status(),
    200,
    `Composite UI save: ${await result.text()}`,
  )
  await page.waitForURL((url) => url.pathname === "/studio/games", {
    timeout: 20000,
  })

  return readGame(id)
}
async function chooseTheme(id, { capture = false } = {}) {
  await page.getByTestId("studio-tab-design").click()
  const card = page.getByTestId(`show-theme-${id}`)
  await expect(card).toBeVisible()
  const button = card.getByRole("button").first()

  if (await button.isDisabled()) {
    await page.getByTestId("studio-tab-questions").click()

    return
  }

  await button.click()
  const dialog = page.getByRole("alertdialog")

  if (await dialog.isVisible()) {
    if (capture) {
      await checkChrome(dialog, `theme-confirm-${id}`)
      await shot(page, `theme-confirm-${id}`)
    }

    await dialog.getByRole("button").last().click()
  }

  await expect(page.getByTestId("editor-workspace")).toBeVisible()
  await settle()
}
async function design(id = "title", scope = "card") {
  await selectElement(id)
  await inspector().getByRole("tab", { name: "עיצוב", exact: true }).click()
  await inspector()
    .getByLabel("החלת העיצוב", { exact: true })
    .selectOption(scope)
}
async function fontSize(value) {
  const field = inspector().getByLabel("גודל טקסט", { exact: true })
  await field.fill(String(value))
  await field.press("Enter")
  await expect
    .poll(() =>
      stageElement("title").evaluate((node) =>
        parseFloat(getComputedStyle(node).fontSize),
      ),
    )
    .toBe(value)
}
async function assertBounds(locator, label) {
  await expect(locator).toBeVisible()
  const value = await locator.evaluate((node) => {
    const r = node.getBoundingClientRect()
    const clip = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
    for (let p = node.parentElement; p; p = p.parentElement) {
      const style = getComputedStyle(p),
        b = p.getBoundingClientRect()

      if (/(hidden|clip|auto|scroll)/u.test(style.overflowX)) {
        clip.left = Math.max(clip.left, b.left)
        clip.right = Math.min(clip.right, b.right)
      }

      if (/(hidden|clip|auto|scroll)/u.test(style.overflowY)) {
        clip.top = Math.max(clip.top, b.top)
        clip.bottom = Math.min(clip.bottom, b.bottom)
      }
    }

    return {
      x: r.x,
      y: r.y,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
      clip,
    }
  })
  assert(value.width > 0 && value.height > 0, `${label} has a visible target`)
  assert(
    value.x >= value.clip.left - 1 &&
      value.right <= value.clip.right + 1 &&
      value.y >= value.clip.top - 1 &&
      value.bottom <= value.clip.bottom + 1,
    `${label} clipped: ${JSON.stringify(value)}`,
  )

  return value
}
async function checkChrome(scope, label) {
  const sample = await scope.evaluate((scopeRoot) => {
    const visible = (node) => {
      const r = node.getBoundingClientRect(),
        s = getComputedStyle(node)

      return (
        r.width && r.height && s.visibility !== "hidden" && s.display !== "none"
      )
    }
    const color = (v) => {
      const a = v.match(/[\d.]+/gu)?.map(Number)

      return a?.length >= 3 ? a : [0, 0, 0, 0]
    }
    const luminance = (c) =>
      c
        .slice(0, 3)
        .map((x) => x / 255)
        .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
        .reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i], 0)

    return Array.from(
      scopeRoot.querySelectorAll(
        'button, [role="tab"], input:not([type="color"]):not([type="checkbox"]), textarea, select',
      ),
    )
      .filter(
        (node) =>
          visible(node) &&
          !node.disabled &&
          !node.closest(
            '[data-studio-theme-thumbnail],.studio-canvas-rendered,[data-testid="show-theme-preview"]',
          ),
      )
      .map((node) => {
        const s = getComputedStyle(node),
          foreground = color(s.color)
        let parent = node,
          background = [255, 255, 255]

        while (parent) {
          const c = color(getComputedStyle(parent).backgroundColor)

          if (c[3] !== 0) {
            background = c

            break
          }

          parent = parent.parentElement
        }

        const a = luminance(foreground),
          b = luminance(background)

        return {
          tag: node.tagName,
          text: (node.getAttribute("aria-label") || node.innerText || "")
            .trim()
            .slice(0, 70),
          foreground: s.color,
          background: s.backgroundColor,
          font: s.fontFamily,
          radius: s.borderRadius,
          contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          fontSize: parseFloat(s.fontSize),
          textLength: (node.innerText || node.value || "").trim().length,
        }
      })
  })
  metrics.push({ kind: "chrome", label, sample })
  assert(sample.length, `${label} contains actual controls`)
  const legacy = sample.filter((s) =>
    /rgb\(229, 255, 55\)|rgb\(237, 148, 51\)|rgb\(255, 164, 28\)/u.test(
      s.background,
    ),
  )
  assert.equal(
    legacy.length,
    0,
    `${label} retains old accent controls: ${JSON.stringify(legacy)}`,
  )
  const unreadable = sample.filter(
    (s) => s.textLength && s.contrast < (s.fontSize >= 24 ? 3 : 4.5) - 0.05,
  )
  assert.equal(
    unreadable.length,
    0,
    `${label} text contrast: ${JSON.stringify(unreadable)}`,
  )

  return sample
}
async function auditIdle(label, duration = 2200) {
  const begin = await page.evaluate(() => ({
    ...window.__studioAudit,
    activeIntervals: window.__studioAudit.activeIntervals.size,
  }))
  const staticTimers = await page
    .locator(
      '[data-studio-theme-thumbnail][data-studio-thumbnail-mounted="true"] [data-studio-element="timer"]',
    )
    .allTextContents()
  await page.waitForTimeout(duration)
  const end = await page.evaluate(() => ({
    ...window.__studioAudit,
    activeIntervals: window.__studioAudit.activeIntervals.size,
    playing: Array.from(document.querySelectorAll("audio,video")).filter(
      (m) => !m.paused && !m.muted && m.volume > 0,
    ).length,
  }))
  const laterTimers = await page
    .locator(
      '[data-studio-theme-thumbnail][data-studio-thumbnail-mounted="true"] [data-studio-element="timer"]',
    )
    .allTextContents()
  const value = {
    label,
    duration,
    activeIntervals: end.activeIntervals,
    intervalTicks: end.intervalTicks - begin.intervalTicks,
    rafTicks: end.rafTicks - begin.rafTicks,
    audiblePlayAttempts: end.audiblePlayAttempts,
    audioResumes: end.audioResumes,
    playing: end.playing,
  }
  metrics.push({ kind: "idle-audit", ...value })
  assert.equal(
    end.audiblePlayAttempts,
    0,
    `${label} attempted unmuted playback`,
  )
  assert.equal(end.audioResumes, 0, `${label} resumed audio`)
  assert.equal(end.playing, 0, `${label} plays sound`)
  assert.deepEqual(
    laterTimers,
    staticTimers,
    `${label} static thumbnail timers ticked`,
  )
  assert(
    end.activeIntervals <= 8,
    `${label} unbounded interval owners: ${end.activeIntervals}`,
  )
  assert(
    value.intervalTicks <= 120,
    `${label} interval callback storm: ${value.intervalTicks}`,
  )
  assert(
    value.rafTicks <= 700,
    `${label} animation callback storm: ${value.rafTicks}`,
  )

  return value
}

const tasks = {
  async catalogue() {
    // Cover every seeded original theme, then actual native/classic if not seeded.
    const themes = [
      ...seeds,
      ...["razzia-original", "tadazz-classic"]
        .filter((id) => !seeds.some((s) => s.themeId === id))
        .map((themeId) => ({ ...seeds[0], themeId, switchFromSeed: true })),
    ]
    {
      const themesToCheck = themes
      async function checkNextTheme(themeIndex) {
        if (themeIndex >= themesToCheck.length) {
          return
        }

        const theme = themesToCheck[themeIndex]

        await check(
          `catalogue ${theme.themeId}: all 11 real screens`,
          async () => {
            await newPage()
            const game = theme.switchFromSeed
              ? await createCopy(seeds[0], theme.themeId)
              : { id: theme.quizId }
            await openEditor(game.id)

            if (theme.switchFromSeed) {
              await chooseTheme(theme.themeId)
            }

            await page.getByTestId("studio-catalogue-open").click()
            const dialog = page.getByTestId("studio-next-catalogue")
            await expect(dialog).toBeVisible()
            await expect(
              dialog.locator(".studio-next-catalogue-tile"),
            ).toHaveCount(11)
            const observed = []
            {
              const kindsToCheck = kinds
              async function checkNextKind(kindIndex) {
                if (kindIndex >= kindsToCheck.length) {
                  return
                }

                const kind = kindsToCheck[kindIndex]

                await check(
                  `catalogue ${theme.themeId}/${kind}: rendered semantic components`,
                  async () => {
                    const tile = dialog
                      .locator(".studio-next-catalogue-tile")
                      .filter({
                        has: page.locator(
                          `[data-studio-theme-thumbnail="${kind}"]`,
                        ),
                      })
                    await tile.getByRole("button").click()
                    const stage = dialog.locator(".studio-next-catalogue-stage")
                    await stage.scrollIntoViewIfNeeded()
                    const thumb = stage.locator(
                      `[data-studio-theme-thumbnail="${kind}"]`,
                    )
                    await expect(thumb).toHaveAttribute(
                      "data-studio-thumbnail-mounted",
                      "true",
                    )
                    await expect(
                      thumb.locator(
                        '[data-editor-preview-renderer="application-native"]',
                      ),
                    ).toBeVisible({ timeout: 20000 })
                    await expect(
                      thumb.locator("[data-preview-theme]").first(),
                    ).toHaveAttribute("data-preview-theme", theme.themeId, {
                      timeout: 20000,
                    })
                    await expect(
                      thumb.locator('[data-preview-ready="true"]').first(),
                    ).toBeVisible({ timeout: 20000 })
                    await expect(
                      thumb.locator(
                        "[data-editor-preview-fallback], [data-studio-thumbnail-unavailable]",
                      ),
                    ).toHaveCount(0)
                    {
                      const semanticsToCheck = expectedSemantic[kind]
                      async function checkNextSemantic(semanticIndex) {
                        if (semanticIndex >= semanticsToCheck.length) {
                          return
                        }

                        const semantic = semanticsToCheck[semanticIndex]

                        const selectors = semantic
                          .split("|")
                          .map((id) => `[data-studio-element="${id}"]`)
                          .join(",")
                        await expect(
                          thumb
                            .locator(selectors)
                            .filter({ visible: true })
                            .first(),
                        ).toBeVisible()

                        return checkNextSemantic(semanticIndex + 1)
                      }
                      await checkNextSemantic(0)
                    }
                    const actual = await thumb.evaluate((node) => {
                      function studioElementId(element) {
                        return element.getAttribute("data-studio-element")
                      }
                      function readyImage(image) {
                        return image.complete && image.naturalWidth > 0
                      }

                      return {
                        theme: node
                          .querySelector("[data-preview-theme]")
                          ?.getAttribute("data-preview-theme"),
                        elements: [
                          ...new Set(
                            Array.from(
                              node.querySelectorAll("[data-studio-element]"),
                            ).map(studioElementId),
                          ),
                        ],
                        actualNodes: node.querySelectorAll("*").length,
                        images: Array.from(node.querySelectorAll("img")).filter(
                          readyImage,
                        ).length,
                      }
                    })
                    assert(
                      actual.actualNodes > 8,
                      `${kind} is a rendered component tree`,
                    )
                    observed.push({ kind, ...actual })

                    if (kind === "quiz") {
                      await shot(page, `catalogue-${theme.themeId}`)
                    }

                    return actual
                  },
                )

                return checkNextKind(kindIndex + 1)
              }
              await checkNextKind(0)
            }
            assert.equal(
              observed.length,
              kinds.length,
              "Every catalogue screen must succeed",
            )
            await auditIdle(`catalogue-${theme.themeId}`)
            await page.keyboard.press("Escape")
            await expect(dialog).toBeHidden()
            await expect(
              page.getByTestId("studio-catalogue-open"),
            ).toBeFocused()

            return observed
          },
        )

        return checkNextTheme(themeIndex + 1)
      }
      await checkNextTheme(0)
    }
  },
  async editor() {
    await newPage()
    const game = await createCopy(seeds[0], "direct-edit", (bundle) => {
      bundle.quizz.questions[0].time = 20
    })
    await openEditor(game.id)
    await selectQuestion(0)
    await check(
      "direct timer edit → inspector → undo/redo → save/reload",
      async () => {
        await inlineEdit("timer", 30)
        await expect(inspector()).toHaveAttribute(
          "data-selected-element",
          "timer",
        )
        const duration = inspector().getByLabel("משך מוגדר בשניות", {
          exact: true,
        })
        await expect(duration).toHaveValue("30")
        await page.getByTestId("studio-undo").click()
        await expect(duration).toHaveValue("20")
        await page.getByTestId("studio-redo").click()
        await expect(duration).toHaveValue("30")
        await canvas().focus()
        await page.keyboard.press("Control+z")
        await expect(duration).toHaveValue("20")
        await page.keyboard.press("Control+Shift+z")
        await expect(duration).toHaveValue("30")
        await shot(page, "timer-inspector-30")
        const stored = await save(game.id)
        assert.equal(stored.quizz.questions[0].time, 30)
        await openEditor(game.id)
        await selectQuestion(0)
        await selectElement("timer")
        await expect(
          inspector().getByLabel("משך מוגדר בשניות", { exact: true }),
        ).toHaveValue("30")

        return { savedConfiguredDuration: stored.quizz.questions[0].time }
      },
    )
    await check(
      "title and answer live editing with Escape cancellation",
      async () => {
        const before = await readGame(game.id)
        const title = `כותרת חיה לבדיקת הסטודיו ${run}`
        const answer = "תשובה חיה שנשמרת באמת"
        await inlineEdit("title", "אסור לשמור ביטול", { cancel: true })
        await expect(stageElement("title")).toContainText(
          before.quizz.questions[0].question,
        )
        await inlineEdit("title", title)
        await expect(stageElement("title")).toContainText(title)
        await inlineEdit("answer:0", "תשובה מבוטלת", { cancel: true })
        await expect(stageElement("answer:0")).toContainText(
          before.quizz.questions[0].answers[0],
        )
        await inlineEdit("answer:0", answer)
        await expect(stageElement("answer:0")).toContainText(answer)
        const stored = await save(game.id)
        assert.equal(stored.quizz.questions[0].question, title)
        assert.equal(stored.quizz.questions[0].answers[0], answer)
        assert.equal(stored.quizz.questions[0].time, 30)
        await openEditor(game.id)
        await selectQuestion(0)
        await expect(stageElement("title")).toContainText(title)
        await expect(stageElement("answer:0")).toContainText(answer)
        await shot(page, "direct-title-answer-saved")
      },
    )
  },
  async add() {
    await newPage()
    const game = await createCopy(seeds[0], "repeated-add")
    await openEditor(game.id)
    const beforeQuestions = game.initial.quizz.questions.length
    const beforeCards = game.initial.extras.timeline.length
    await check(
      "selector changes do not add; separate Plus repeats survey 3×",
      async () => {
        await openPanel("timeline")
        const selector = page.getByTestId("studio-add-kind-select")
        await selector.click()
        await page.getByTestId("studio-add-kind-survey").click()
        await expect(page.locator(".studio-next-timeline-card")).toHaveCount(
          beforeCards,
        )
        const chosen = await selector.innerText()
        {
          async function addNextSurvey(i) {
            if (!(i < 3)) {
              return
            }

            await page.getByTestId("studio-add-card-btn").click()
            await expect(
              page.locator(".studio-next-timeline-card"),
            ).toHaveCount(beforeCards + i + 1)
            await expect(page.getByTestId("studio-add-kind-select")).toHaveText(
              chosen,
            )
            await openPanel("edit")
            const settings = inspector().locator(".studio-full-settings")

            if ((await settings.getAttribute("open")) === null) {
              await settings.locator("summary").click()
            }

            await panel("edit")
              .locator('input[name$=".question"]')
              .fill(`סקר שנוסף בלחיצה ${i + 1}`)
            await page.getByTestId("answer-text-0").fill("אפשרות ראשונה")
            await page.getByTestId("answer-text-1").fill("אפשרות שנייה")

            return addNextSurvey(i + 1)
          }
          await addNextSurvey(0)
        }
      },
    )
    await check(
      "same Plus repeats countdown 3× and preserves the choice on reload",
      async () => {
        await page.getByTestId("studio-add-kind-select").click()
        await page.getByTestId("studio-add-kind-countdown").click()
        const chosen = await page
          .getByTestId("studio-add-kind-select")
          .innerText()
        await expect(page.locator(".studio-next-timeline-card")).toHaveCount(
          beforeCards + 3,
        )
        {
          async function addNextCountdown(i) {
            if (!(i < 3)) {
              return
            }

            await page.getByTestId("studio-add-card-btn").click()
            await expect(
              page.locator(".studio-next-timeline-card"),
            ).toHaveCount(beforeCards + 4 + i)
            await expect(page.getByTestId("studio-add-kind-select")).toHaveText(
              chosen,
            )

            return addNextCountdown(i + 1)
          }
          await addNextCountdown(0)
        }
        await selectElement("timer")
        const duration = inspector().getByLabel("משך מוגדר בשניות", {
          exact: true,
        })
        const initialDuration = await duration.inputValue()
        assert.notEqual(
          initialDuration,
          "30",
          "The countdown edit must change an authored value",
        )
        await inlineEdit("timer", 30)
        await expect(duration).toHaveValue("30")
        await page.getByTestId("studio-undo").click()
        await expect(duration).toHaveValue(initialDuration)
        await page.getByTestId("studio-redo").click()
        await expect(duration).toHaveValue("30")
        const actions = canvas().locator(".studio-selection-actions")
        const editAction = actions.getByRole("button", {
          name: "עריכת הרכיב",
          exact: true,
        })
        await editAction.focus()
        await editAction.press("Enter")
        const inline = canvas().locator("[data-studio-inline] input")
        await expect(inline).toBeFocused()
        await expect(inline).toHaveValue("30")
        await inline.press("Escape")
        await expect(canvas().locator("[data-studio-inline]")).toHaveCount(0)
        const moveAction = actions.getByRole("button", {
          name: "מצב הזזת רכיב",
          exact: true,
        })
        await moveAction.focus()
        await moveAction.press("Enter")
        await expect(moveAction).toHaveAttribute("aria-pressed", "true")
        await expect(canvas().locator("[data-studio-inline]")).toHaveCount(0)
        await moveAction.focus()
        await moveAction.press("Enter")
        await expect(moveAction).toHaveAttribute("aria-pressed", "false")
        const clearAction = actions.getByRole("button", {
          name: "ביטול בחירה",
          exact: true,
        })
        await clearAction.focus()
        await clearAction.press("Enter")
        await expect(inspector()).toHaveAttribute("data-selected-element", "")
        await expect(canvas().locator("[data-studio-inline]")).toHaveCount(0)
        const stored = await save(game.id)
        assert.equal(stored.quizz.questions.length, beforeQuestions + 3)
        assert.equal(
          stored.quizz.questions.filter((q) =>
            q.question.startsWith("סקר שנוסף"),
          ).length,
          3,
        )
        assert(
          stored.quizz.questions
            .filter((q) => q.question.startsWith("סקר שנוסף"))
            .every((q) => q.playMode === "survey"),
        )
        assert.equal(stored.extras.timeline.length, beforeCards + 6)
        const originalIds = new Set(
          game.initial.extras.timeline.map((t) => t.id),
        )
        assert.equal(
          stored.extras.timeline.filter(
            (t) => !originalIds.has(t.id) && t.kind === "countdown",
          ).length,
          3,
        )
        const newCountdowns = stored.extras.timeline.filter(
          (t) => !originalIds.has(t.id) && t.kind === "countdown",
        )
        assert.equal(
          newCountdowns.filter(
            (t) => stored.extras.scenes[t.sceneId].durationSeconds === 30,
          ).length,
          1,
          "Direct countdown edit persisted once",
        )
        await openEditor(game.id)
        await expect(page.getByTestId("studio-add-kind-select")).toHaveText(
          chosen,
        )
        await shot(page, "persistent-plus-adds")
      },
    )
  },
  async styles() {
    await newPage()
    const game = await createCopy(seeds[0], "scope-history")
    await openEditor(game.id)
    await selectQuestion(0)
    await check(
      "element style scope: local card, whole show, reset, undo/redo",
      async () => {
        await design("title", "card")
        await fontSize(67)
        await inspector()
          .getByRole("tab", { name: "מיקום", exact: true })
          .click()
        const offset = inspector().getByLabel("הזזה אופקית (%)", {
          exact: true,
        })
        const beforeOffset = Number(await offset.inputValue())
        assert(beforeOffset < 38, "Fixture leaves room for two movement steps")
        const move = canvas()
          .locator(".studio-selection-actions")
          .getByRole("button", { name: "מצב הזזת רכיב", exact: true })
        await move.focus()
        await move.press("Enter")
        await expect(move).toHaveAttribute("aria-pressed", "true")
        await expect(canvas()).toBeFocused()
        await page.keyboard.press("ArrowRight")
        await expect(offset).toHaveValue(String(beforeOffset + 1))
        await expect(move).toHaveAttribute("aria-pressed", "true")
        await expect(canvas()).toBeFocused()
        await page.keyboard.press("ArrowRight")
        await expect(offset).toHaveValue(String(beforeOffset + 2))
        await expect(move).toHaveAttribute("aria-pressed", "true")
        await expect(canvas()).toBeFocused()
        await move.click()
        await expect(move).toHaveAttribute("aria-pressed", "false")
        await selectQuestion(1)
        assert.notEqual(
          await stageElement("title").evaluate((node) =>
            parseFloat(getComputedStyle(node).fontSize),
          ),
          67,
        )
        await design("title", "game")
        await fontSize(52)
        await selectQuestion(0)
        await expect
          .poll(() =>
            stageElement("title").evaluate((node) =>
              parseFloat(getComputedStyle(node).fontSize),
            ),
          )
          .toBe(67)
        await design("title", "card")
        await inspector()
          .getByRole("button", { name: "איפוס לערכת הנושא", exact: true })
          .click()
        await expect
          .poll(() =>
            stageElement("title").evaluate((node) =>
              parseFloat(getComputedStyle(node).fontSize),
            ),
          )
          .toBe(52)
        await page.getByTestId("studio-undo").click()
        await expect
          .poll(() =>
            stageElement("title").evaluate((node) =>
              parseFloat(getComputedStyle(node).fontSize),
            ),
          )
          .toBe(67)
        await page.getByTestId("studio-redo").click()
        await expect
          .poll(() =>
            stageElement("title").evaluate((node) =>
              parseFloat(getComputedStyle(node).fontSize),
            ),
          )
          .toBe(52)
        await fontSize(67)
        const stored = await save(game.id)
        assert.equal(
          stored.extras.defaults.showTheme.overrides.elements.title.fontSize,
          52,
        )
        assert.equal(
          stored.extras.perQuestion[stored.extras.questionIds[0]].themeOverrides
            .overrides.elements.title.fontSize,
          67,
        )
        assert(
          !stored.extras.perQuestion[stored.extras.questionIds[1]]
            ?.themeOverrides?.overrides?.elements?.title?.fontSize,
        )
        await openEditor(game.id)
        await selectQuestion(0)
      },
    )
    await check(
      "theme switch archives appearance and restores local and global designs",
      async () => {
        const original = game.initial.extras.defaults.showTheme.id
        const other =
          original === "tadazz-classic" ? "razzia-original" : "tadazz-classic"
        await chooseTheme(other, { capture: true })
        await selectQuestion(0)
        assert.notEqual(
          await stageElement("title").evaluate((node) =>
            parseFloat(getComputedStyle(node).fontSize),
          ),
          67,
        )
        await chooseTheme(original)
        await selectQuestion(0)
        await expect
          .poll(() =>
            stageElement("title").evaluate((node) =>
              parseFloat(getComputedStyle(node).fontSize),
            ),
          )
          .toBe(67)
        const stored = await save(game.id)
        assert.equal(stored.extras.defaults.showTheme.id, original)
        assert.equal(
          stored.extras.defaults.showTheme.overrides.elements.title.fontSize,
          52,
        )
        assert(stored.extras.defaults.themeHistory.some((t) => t.id === other))
        assert.equal(
          stored.extras.perQuestion[stored.extras.questionIds[0]].themeOverrides
            .themeId,
          original,
        )
        await openEditor(game.id)
        await selectQuestion(0)
        await expect
          .poll(() =>
            stageElement("title").evaluate((node) =>
              parseFloat(getComputedStyle(node).fontSize),
            ),
          )
          .toBe(67)
        await shot(page, "theme-history-restored")
      },
    )
  },
  async layouts() {
    await newPage()
    const game = await createCopy(seeds[0], "layouts")
    await openEditor(game.id)
    await selectQuestion(0)
    {
      const layoutSizes = [
        [1440, 900],
        [1366, 768],
        [768, 1024],
        [390, 844],
      ]
      async function checkNextLayout(layoutIndex) {
        if (layoutIndex >= layoutSizes.length) {
          return
        }

        const [width, height] = layoutSizes[layoutIndex]

        await check(
          `Hebrew RTL ${width}×${height}: bounded controls, canvas and drawer focus`,
          async () => {
            await page.setViewportSize({ width, height })
            await expect(page.getByTestId("editor-workspace")).toHaveAttribute(
              "data-layout",
              width >= 1100 ? "wide" : "compact",
            )
            await expect(page.locator("html")).toHaveAttribute("dir", "rtl")
            await settle()
            const doc = await page.evaluate(() => ({
              width: document.documentElement.scrollWidth,
              height: document.documentElement.scrollHeight,
              viewportWidth: innerWidth,
              viewportHeight: innerHeight,
            }))
            assert(
              doc.width <= width + 1 && doc.height <= height + 1,
              `Document overflow ${JSON.stringify(doc)}`,
            )
            {
              const toolbarIds = [
                "editor-save-btn",
                "studio-catalogue-open",
                "studio-tab-questions",
                "studio-tab-design",
                "studio-tab-settings",
                "studio-undo",
                "studio-redo",
              ]
              async function checkNextToolbarControl(toolbarIndex) {
                if (toolbarIndex >= toolbarIds.length) {
                  return
                }

                const id = toolbarIds[toolbarIndex]
                await assertBounds(page.getByTestId(id), `${id} ${width}`)

                return checkNextToolbarControl(toolbarIndex + 1)
              }
              await checkNextToolbarControl(0)
            }
            await assertBounds(canvas(), `canvas ${width}`)
            {
              const phaseIds = [
                "question-preview-phase-question",
                "question-preview-phase-answers",
                "question-preview-phase-results",
              ]
              async function checkNextPreviewPhase(phaseIndex) {
                if (phaseIndex >= phaseIds.length) {
                  return
                }

                const id = phaseIds[phaseIndex]
                await assertBounds(page.getByTestId(id), `${id} ${width}`)

                return checkNextPreviewPhase(phaseIndex + 1)
              }
              await checkNextPreviewPhase(0)
            }

            if (width >= 1100) {
              await assertBounds(
                page.getByTestId("studio-add-kind-select"),
                `type selector ${width}`,
              )
              await assertBounds(
                page.getByTestId("studio-add-card-btn"),
                `Plus ${width}`,
              )
            } else {
              {
                const drawerIds = ["timeline", "edit"]
                async function checkNextDrawer(drawerIndex) {
                  if (drawerIndex >= drawerIds.length) {
                    return
                  }

                  const id = drawerIds[drawerIndex]

                  await openPanel(id)
                  await expect(panel(id)).toHaveAttribute("role", "dialog")
                  await expect(
                    page.getByTestId(`editor-panel-close-${id}`),
                  ).toBeFocused()
                  await assertBounds(panel(id), `drawer ${id} ${width}`)
                  {
                    async function pressNextFocusKey(i) {
                      if (!(i < 12)) {
                        return
                      }

                      await page.keyboard.press(
                        i % 3 === 0 ? "Shift+Tab" : "Tab",
                      )
                      assert(
                        await panel(id).evaluate((node) =>
                          node.contains(document.activeElement),
                        ),
                        `${id} focus escaped`,
                      )

                      return pressNextFocusKey(i + 1)
                    }
                    await pressNextFocusKey(0)
                  }

                  if (id === "timeline") {
                    await page
                      .getByTestId("studio-add-controls")
                      .scrollIntoViewIfNeeded()
                    await assertBounds(
                      page.getByTestId("studio-add-kind-select"),
                      `drawer type selector ${width}`,
                    )
                    await assertBounds(
                      page.getByTestId("studio-add-card-btn"),
                      `drawer Plus ${width}`,
                    )
                    await shot(page, `timeline-drawer-${width}x${height}`)
                  }

                  await closePanel(id)

                  return checkNextDrawer(drawerIndex + 1)
                }
                await checkNextDrawer(0)
              }
              await stageElement("timer").click()
              await expect(panel("edit")).toBeVisible()
              await expect(inspector()).toHaveAttribute(
                "data-selected-element",
                "timer",
              )
              await shot(page, `timer-drawer-${width}x${height}`)
              await closePanel("edit", false)
              assert(
                await page.evaluate(
                  () =>
                    document.activeElement?.matches(
                      '[data-testid="studio-canvas-editor"]',
                    ) ||
                    document.activeElement?.matches(
                      '[data-testid="editor-panel-toggle-edit"]',
                    ),
                ),
                "Direct selection returns focus to a useful editor target",
              )
            }

            await shot(page, `workspace-${width}x${height}`)
            metrics.push({ kind: "layout", width, height, ...doc })
          },
        )

        return checkNextLayout(layoutIndex + 1)
      }
      await checkNextLayout(0)
    }
  },
  async portals() {
    await newPage()
    const game = await createCopy(seeds[0], "chrome-portals", (bundle) => {
      delete bundle.quizz.questions[0].media
    })
    await openEditor(game.id)
    await selectQuestion(0)
    await check(
      "advanced settings and media library use readable unified chrome",
      async () => {
        await openPanel("edit")
        const settings = inspector().locator(".studio-full-settings")

        if ((await settings.getAttribute("open")) === null) {
          await settings.locator("summary").click()
        }

        const extra = settings.locator(
          ".native-editor-fields > details.ux-advanced-options",
        )
        await extra.nth(1).locator("summary").click()
        await expect(extra.nth(1)).toHaveAttribute("open", "")
        await checkChrome(extra.nth(1), "advanced-settings")
        await shot(page, "advanced-settings")
        await extra.nth(0).locator("summary").click()
        const libraryButton = extra
          .nth(0)
          .getByRole("button", { name: /ספריית|library/iu })
        await libraryButton.click()
        const dialog = page.getByRole("dialog")
        await expect(dialog).toBeVisible()
        await checkChrome(dialog, "media-library")
        await assertBounds(dialog, "media-library")
        await shot(page, "media-library-desktop")
        await page.setViewportSize({ width: 390, height: 844 })
        await assertBounds(dialog, "media-library-phone")
        await shot(page, "media-library-phone")
        await page.keyboard.press("Escape")
        await expect(dialog).toBeHidden()
        await expect(libraryButton).toBeFocused()
      },
    )
    await check(
      "catalogue controls are functional, accessible and visually consistent",
      async () => {
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.getByTestId("studio-catalogue-open").click()
        const dialog = page.getByTestId("studio-next-catalogue")
        await dialog
          .locator("button")
          .filter({ hasText: /^רכיבי הממשק$/u })
          .click()
        const primary = dialog.getByRole("button", {
          name: "פעולה ראשית",
          exact: true,
        })
        await primary.click()
        await primary.click()
        await expect(dialog.locator("output")).toHaveText("מספר הפעלות: 2")
        await dialog.getByRole("button", { name: "איפוס", exact: true }).click()
        await expect(dialog.locator("output")).toHaveText("מספר הפעלות: 0")
        await expect(
          dialog.getByRole("button", { name: "לא זמין", exact: true }),
        ).toBeDisabled()
        const duration = dialog.getByLabel("משך זמן בשניות", { exact: true })
        await duration.fill("3")
        await expect(duration).toHaveAttribute("aria-invalid", "true")
        await expect(
          dialog.locator("#studio-next-catalogue-duration-error"),
        ).toBeVisible()
        await duration.fill("30")
        await expect(duration).toHaveAttribute("aria-invalid", "false")
        await dialog.getByRole("switch").click()
        await expect(dialog).toContainText("הטיימר מוסתר")
        await checkChrome(dialog, "catalogue-controls")
        await shot(page, "catalogue-controls-desktop")
        await page.setViewportSize({ width: 390, height: 844 })
        await assertBounds(dialog, "catalogue-controls-phone")
        await shot(page, "catalogue-controls-phone")
        await page.keyboard.press("Escape")
        await expect(dialog).toBeHidden()
        await expect(page.getByTestId("studio-catalogue-open")).toBeFocused()
      },
    )
  },
  async readonly() {
    await newPage()
    const game = await createCopy(seeds[0], "read-only-runtime")
    await openEditor(game.id)
    await selectQuestion(0)
    await check(
      "layers select real elements and runtime results remain read-only",
      async () => {
        await selectElement("title", true)
        await expect(
          inspector().getByLabel("תוכן הרכיב", { exact: true }),
        ).toHaveValue(game.initial.quizz.questions[0].question)
        await selectElement("timer", true)
        await expect(
          inspector().getByLabel("משך מוגדר בשניות", { exact: true }),
        ).toHaveValue(String(game.initial.quizz.questions[0].time))
        await page.getByTestId("question-preview-phase-results").click()
        await selectElement("results")
        const content = inspector().getByRole("tabpanel")
        await expect(content).toContainText("מחושבים")
        await expect(
          content.locator('input,textarea,[contenteditable="true"]'),
        ).toHaveCount(0)
        await canvas().focus()
        await page.keyboard.press("Enter")
        await expect(canvas().locator("[data-studio-inline]")).toHaveCount(0)
        await selectScene("leaderboard")
        await selectElement("leaderboard")
        await expect(inspector().getByRole("tabpanel")).toContainText("מחושבים")
        await expect(
          inspector()
            .getByRole("tabpanel")
            .locator('input,textarea,[contenteditable="true"]'),
        ).toHaveCount(0)
        await shot(page, "runtime-leaderboard-read-only")
        const stored = await save(game.id)
        assert.deepEqual(stored.quizz.questions, game.initial.quizz.questions)
        assert.deepEqual(stored.extras.scenes, game.initial.extras.scenes)
      },
    )
  },
  async stress() {
    await newPage()
    const game = await createCopy(seeds[0], "100-cards", (bundle) => {
      const question =
        bundle.quizz.questions.find((q) => q.playMode !== "survey") ??
        bundle.quizz.questions[0]
      bundle.quizz.questions = Array.from({ length: 100 }, (_, i) => ({
        ...structuredClone(question),
        question: `שאלת עומס ${i + 1}`,
        time: 20,
      }))
      bundle.extras.questionIds = Array.from({ length: 100 }, () =>
        randomUUID(),
      )
      bundle.extras.timeline = bundle.extras.questionIds.map((questionId) => ({
        id: randomUUID(),
        kind: "question",
        questionId,
      }))
      bundle.extras.scenes = {}
      bundle.extras.perQuestion = {}
    })
    await check(
      "100-card show keeps live thumbnail work bounded, silent and responsive",
      async () => {
        const start = Date.now()
        await openEditor(game.id)
        await expect(page.locator(".studio-next-timeline-card")).toHaveCount(
          100,
        )
        await selectQuestion(0)
        await settle()
        const mountedBefore = await page
          .locator(
            '[data-studio-theme-thumbnail][data-studio-thumbnail-mounted="true"]',
          )
          .count()
        assert(
          mountedBefore > 0 && mountedBefore < 20,
          `100-card mounted stages: ${mountedBefore}`,
        )
        const selectionStart = Date.now()
        await selectQuestion(99)
        await expect(stageElement("title")).toContainText("שאלת עומס 100")
        const selectionMs = Date.now() - selectionStart
        assert(selectionMs < 6000, `100-card selection took ${selectionMs}ms`)
        const mountedAfter = await page
          .locator(
            '[data-studio-theme-thumbnail][data-studio-thumbnail-mounted="true"]',
          )
          .count()
        assert(
          mountedAfter > 0 && mountedAfter < 20,
          `Scrolled mounted stages: ${mountedAfter}`,
        )
        await auditIdle("100-card-show", 3000)
        const performance = await page.evaluate(() => ({
          nodes: document.querySelectorAll("*").length,
          heap: performance.memory?.usedJSHeapSize ?? null,
        }))
        await shot(page, "100-card-stress")

        return {
          mountedBefore,
          mountedAfter,
          openMs: Date.now() - start,
          selectionMs,
          ...performance,
        }
      },
    )
  },
}

try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] })
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: "he-IL",
    reducedMotion: "no-preference",
  })
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())

    if (["data:", "blob:"].includes(url.protocol) || url.origin === origin) {
      return route.continue()
    }

    blockedRequests.push({
      method: route.request().method(),
      origin: url.origin,
      pathname: url.pathname,
    })

    return route.abort("blockedbyclient")
  })
  await context.addInitScript(() => {
    localStorage.setItem("i18nextLng", "he")
    const audit = {
      audiblePlayAttempts: 0,
      audioResumes: 0,
      intervalTicks: 0,
      rafTicks: 0,
      activeIntervals: new Set(),
    }
    window.__studioAudit = audit
    const { play } = HTMLMediaElement.prototype
    HTMLMediaElement.prototype.play = function recordAudiblePlay(...args) {
      if (!this.muted && this.volume > 0) {
        audit.audiblePlayAttempts += 1
      }

      return Reflect.apply(play, this, args)
    }
    for (const AudioCtor of [window.AudioContext, window.webkitAudioContext]) {
      if (
        !AudioCtor?.prototype?.resume ||
        AudioCtor.prototype.resume.__studioWrapped
      ) {
        continue
      }

      const { resume } = AudioCtor.prototype
      function wrapped(...args) {
        audit.audioResumes += 1

        return Reflect.apply(resume, this, args)
      }
      wrapped.__studioWrapped = true
      AudioCtor.prototype.resume = wrapped
    }
    const set = window.setInterval,
      clear = window.clearInterval,
      raf = window.requestAnimationFrame
    window.setInterval = function setInterval(fn, delay, ...args) {
      const id = set(
        typeof fn === "function"
          ? (...a) => {
              audit.intervalTicks += 1

              return fn(...a)
            }
          : fn,
        delay,
        ...args,
      )
      audit.activeIntervals.add(id)

      return id
    }
    window.clearInterval = function clearInterval(id) {
      audit.activeIntervals.delete(id)

      return clear(id)
    }
    window.requestAnimationFrame = function requestAnimationFrame(fn) {
      return raf((time) => {
        audit.rafTicks += 1
        fn(time)
      })
    }
  })
  await newPage()
  const verified = await check(
    "review boundary and exact served compiled candidate",
    async () => {
      const env = await context.request.get(`${origin}/api/review-environment`)
      assert.equal(env.status(), 200)
      const metadata = await env.json()
      assert.equal(metadata.review, true)
      assert(metadata.label.includes("סביבת בדיקה"))
      const response = await context.request.get(`${origin}/index.html`)
      assert.equal(response.status(), 200)
      const html = await response.text(),
        candidateHtml = await fs.readFile(candidateIndex, "utf8")
      assert.equal(
        hash(html),
        report.candidateIndexSha256,
        "Runtime must serve the pinned candidate index",
      )
      const assets = [
        ...candidateHtml.matchAll(
          /(?:src|href)=["']([^"']+\.(?:js|css))["']/gu,
        ),
      ]
        .map((m) => m[1])
        .filter((p) => p.startsWith("/assets/"))
      assert(assets.length >= 2, "Compiled main JS and CSS exist")
      const bound = []
      {
        const assetsToCheck = assets
        async function checkNextAsset(assetIndex) {
          if (assetIndex >= assetsToCheck.length) {
            return
          }

          const asset = assetsToCheck[assetIndex]

          const actual = await context.request.get(origin + asset)
          assert.equal(actual.status(), 200, asset)
          const expected = await fs.readFile(
            path.join(path.dirname(candidateIndex), asset),
          )
          assert.equal(
            hash(await actual.body()),
            hash(expected),
            `Served candidate asset ${asset}`,
          )
          bound.push({ asset, sha256: hash(expected) })

          return checkNextAsset(assetIndex + 1)
        }
        await checkNextAsset(0)
      }

      return { review: true, assets: bound }
    },
  )
  assert(verified, "Candidate gate failed; no account mutation performed")
  const loggedIn = await check("normal reviewer UI login", async () => {
    await page.goto(`${origin}/login?lng=he&returnTo=%2Fstudio%2Fgames`, {
      waitUntil: "domcontentloaded",
    })
    await page.locator('input[type="email"]').fill(credentials.email)
    await page.locator('input[type="password"]').fill(credentials.password)
    const response = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/accounts/login" &&
        r.request().method() === "POST",
    )
    await page.locator('form button[type="submit"]').click()
    assert.equal((await response).status(), 200)
    await page.waitForURL((url) => url.pathname.startsWith("/studio"), {
      timeout: 30000,
    })
    token = await page.evaluate(() => localStorage.getItem("token"))
    assert(token, "Normal login stored its session token")
  })
  assert(loggedIn, "Normal login failed")
  {
    const groupsToRun = groups
    async function runNextGroup(groupIndex) {
      if (groupIndex >= groupsToRun.length) {
        return
      }

      const name = groupsToRun[groupIndex]

      report.activeGroup = name
      console.log(`GROUP ${name}`)
      const first = checks.length

      try {
        await tasks[name]()
      } catch (error) {
        checks.push({
          name: `${name}: group setup or dependency`,
          passed: false,
          failure: safeError(error),
        })
        console.log(`FAIL ${name}: ${safeError(error).split("\n")[0]}`)

        if (page && !page.isClosed()) {
          await shot(page, `failure-group-${name}`).catch(() => undefined)
        }
      }

      assert(checks.length > first, `${name} must record an actual outcome`)
      await writeReport()

      return runNextGroup(groupIndex + 1)
    }
    await runNextGroup(0)
  }
  await check("no browser runtime errors", () => {
    assert.deepEqual(errors, [])
  })
  report.success = checks.every((c) => c.passed)
} catch (error) {
  report.fatal = safeError(error)
  console.log(`FATAL ${report.fatal.split("\n")[0]}`)
} finally {
  if (context && token) {
    const copiesToDelete = createdIds
    async function deleteNextCopy(copyIndex) {
      if (copyIndex >= copiesToDelete.length) {
        return
      }

      const id = copiesToDelete[copyIndex]

      try {
        const response = await context.request.delete(
          `${origin}/api/extensions/quizzes/${encodeURIComponent(id)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        )

        if (response.status() !== 204) {
          errors.push({ cleanup: id, status: response.status() })
        }
      } catch (error) {
        errors.push({ cleanup: id, message: safeError(error) })
      }

      return deleteNextCopy(copyIndex + 1)
    }
    await deleteNextCopy(0)
  }

  report.finished = new Date().toISOString()
  delete report.activeGroup
  report.disposableCopiesCreated = createdIds.length
  report.success = report.success && errors.length === 0 && !report.fatal
  await writeReport()

  if (browser) {
    await browser.close()
  }

  console.log(
    JSON.stringify({
      success: report.success,
      passed: checks.filter((c) => c.passed).length,
      failed: checks.filter((c) => !c.passed).length,
      errors: errors.length,
      report: path.join(out, "report.json"),
      screenshots: screenshots.length,
    }),
  )

  if (!report.success) {
    process.exitCode = 1
  }
}
