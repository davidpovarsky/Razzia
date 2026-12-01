/* oxlint-disable no-loop-func -- Each stateful browser check is awaited before its next iteration; the shared page is intentionally serialized. */
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { computeCanonicalBaseDigest } from "../../src/core/digest.ts"
import {
  measureGeometry,
  assertGeometry,
  scrollAllFields,
} from "./geometry.mjs"
const args = new Map()
for (let i = 2; i < process.argv.length; i += 2) {
  assert(
    process.argv[i].startsWith("--") && process.argv[i + 1],
    "--key value pairs",
  )
  args.set(process.argv[i].slice(2), process.argv[i + 1])
}
const repo = path.resolve(
  args.get("repo") ||
    path.join(path.dirname(fileURLToPath(import.meta.url)), "../../.."),
)
const { origin } = new URL(args.get("origin") || "https://127.0.0.1:4391")
assert(
  ["localhost", "127.0.0.1", "studio-review-130-110-238-163.nip.io"].includes(
    new URL(origin).hostname,
  ),
  "Only assigned isolated review runtime",
)
const localTls = origin === "https://127.0.0.1:4391"
assert(
  !args.has("local-ca-file") || localTls,
  "Local certificate allowance cannot target public review",
)

if (localTls) {
  assert(args.has("local-ca-file"), "Loopback certificate receipt required")
}

const candidate = args.get("candidate-index"),
  receipt = args.get("build-receipt")
assert(candidate && receipt, "Exact candidate index and build receipt required")
const out = path.resolve(
  args.get("out") ||
    path.join(
      repo,
      ".studio-v5-evidence",
      new Date().toISOString().replace(/[:.]/g, "-"),
    ),
)
const engine = args.get("browser") || "chromium",
  locale = args.get("locale") || "he"
assert(["chromium", "webkit"].includes(engine))
assert(["en", "he"].includes(locale))
const groups = (
  args.get("groups") ||
  "creation,functional,scalars,mcp,geometry,stress,accessibility"
).split(",")
const allKinds = [
  "quiz",
  "survey",
  "opening",
  "closing",
  "media",
  "animation",
  "transition",
  "countdown",
  "leaderboard",
  "interimResults",
  "answerRecap",
]
const kinds = args.has("kinds") ? args.get("kinds").split(",") : allKinds
assert(kinds.every((k) => allKinds.includes(k)))
const sizeList = [
  [320, 568],
  [375, 667],
  [390, 844],
  [430, 932],
  [600, 960],
  [768, 1024],
  [820, 1180],
  [834, 1194],
  [1024, 768],
  [1180, 820],
  [1280, 800],
  [1366, 768],
  [1440, 900],
  [1714, 1028],
  [1920, 1080],
]
const widths = args.has("widths")
  ? args.get("widths").split(",").map(Number)
  : sizeList.map((s) => s[0])
const viewports = sizeList
  .filter((s) => widths.includes(s[0]))
  .map(([width, height]) => ({
    width,
    height,
    orientation: height > width ? "portrait" : "landscape",
  }))

if (args.get("orientations") !== "primary") {
  for (const [w, h] of sizeList.filter((s) => widths.includes(s[0]))) {
    viewports.push({
      width: w,
      height: w < h ? Math.max(240, Math.round(w * 0.62)) : Math.round(w * 1.3),
      orientation: w < h ? "landscape" : "portrait",
    })
  }
}

const pw = createRequire(
    path.join(args.get("dependencies") || repo, "packages/e2e/package.json"),
  )("@playwright/test"),
  { expect } = pw
const hash = (b) => createHash("sha256").update(b).digest("hex")
const report = {
  schema: 1,
  run: `studio-v5-${randomUUID()}`,
  engine,
  locale,
  origin,
  started: new Date().toISOString(),
  sourceCommit: null,
  candidateIndexSha256: hash(await fs.readFile(candidate)),
  buildReceiptSha256: hash(await fs.readFile(receipt)),
  localCertificateSha256: localTls
    ? hash(await fs.readFile(args.get("local-ca-file")))
    : null,
  tlsValidation: localTls
    ? "Node validates explicit local CA; browser isolated local certificate allowance"
    : "normal public certificate validation",
  groups,
  checks: [],
  errors: [],
  screenshots: [],
  matrix: [],
  blockedRequests: [],
  success: false,
}
const createdIds = []
let browser = undefined,
  context = undefined,
  page = undefined,
  token = undefined,
  seedIds = [],
  seedGames = [],
  themeIds = []
await fs.mkdir(out, { recursive: true, mode: 0o700 })
const build = JSON.parse(await fs.readFile(receipt, "utf8"))
report.sourceCommit = build.sourceCommit || build.gitHead || build.head || null
async function write() {
  await fs.writeFile(
    path.join(out, "report.json"),
    JSON.stringify(report, null, 2),
    { mode: 0o600 },
  )
}
function scrub(e) {
  let s = String(e?.stack || e)

  if (token) {
    s = s.split(token).join("[redacted]")
  }

  return s
}
async function shot(name) {
  await settle()
  const file = `${name.replace(/[^A-Za-z0-9._-]/g, "-")}.png`
  await page.screenshot({
    path: path.join(out, file),
    animations: "allow",
    timeout: 15000,
  })
  const bytes = await fs.readFile(path.join(out, file))
  report.screenshots.push({
    file,
    sha256: hash(bytes),
    bytes: bytes.length,
    viewport: page.viewportSize(),
  })
}
async function check(name, fn, meta) {
  const t = Date.now()

  try {
    const detail = await fn()
    report.checks.push({
      name,
      passed: true,
      elapsedMs: Date.now() - t,
      ...(meta ? { meta } : {}),
      ...(detail ? { detail } : {}),
    })
    console.log(`PASS ${name}`)

    return true
  } catch (e) {
    report.checks.push({
      name,
      passed: false,
      elapsedMs: Date.now() - t,
      ...(meta ? { meta } : {}),
      failure: scrub(e),
      activeElement: await page
        .evaluate(() => {
          const node = document.activeElement

          return node
            ? {
                tag: node.tagName,
                testid: node.getAttribute("data-testid"),
                id: node.id,
                label: node.getAttribute("aria-label"),
              }
            : null
        })
        .catch(() => null),
    })
    console.log(`FAIL ${name}: ${scrub(e).split("\n")[0]}`)
    await shot(`failure-${report.checks.length}`).catch(() => {
      /* Keep the primary assertion if screenshot capture fails. */
    })

    return false
  } finally {
    await write()
  }
}
async function settle() {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((r) => {
      requestAnimationFrame(() => requestAnimationFrame(r))
    })
  })
}
// oxlint-disable-next-line max-params -- Explicit HTTP test tuple: route, verb, body, and optional boundary token.
function api(url, method = "GET", data = undefined, otherToken = token) {
  return context.request.fetch(origin + url, {
    method,
    headers: otherToken ? { Authorization: `Bearer ${otherToken}` } : {},
    ...(data === undefined ? {} : { data }),
  })
}
async function json(url) {
  const r = await api(url)
  assert.equal(r.status(), 200, `${url}: ${(await r.text()).slice(0, 600)}`)

  return r.json()
}
async function readGame(id) {
  const [native, side] = await Promise.all([
    json(`/api/quizz/${id}`),
    json(`/api/extensions/quizzes/${id}`),
  ])
  const { id: _id, ...quizz } = native

  return { quizz, extras: side.extras }
}
async function copyGame(label, transform) {
  const bundle = await readGame(seedGames[0].id)
  bundle.quizz.subject = `Studio V5 QA ${report.run} ${label}`
  bundle.extras.quizId = "temp-new"
  bundle.extras.revision = 1

  if (transform) {
    transform(bundle)
  }

  bundle.extras.baseDigest = computeCanonicalBaseDigest(bundle.quizz)
  const r = await api("/api/extensions/quizzes", "POST", bundle)
  assert.equal(r.status(), 201, (await r.text()).slice(0, 1500))
  const id = (await r.json()).quizId
  assert(id && !seedIds.includes(id))
  createdIds.push(id)

  return id
}
async function openEditor(id, mode = "simple") {
  await page.goto(`${origin}/manager/quizz/${id}?lng=${locale}`, {
    waitUntil: "domcontentloaded",
  })
  await expect(page.getByTestId("editor-save-btn")).toBeVisible({
    timeout: 30000,
  })
  const recovery = page.getByTestId("studio-draft-recovery")

  if (await recovery.isVisible().catch(() => false)) {
    await recovery.getByTestId("studio-draft-discard").click()
  }

  await setMode(mode)
  await settle()
}
async function setMode(mode) {
  const control = page.getByTestId(`studio-mode-${mode}`)
  await expect(control).toBeVisible()
  await control.click()
  await expect(
    page.getByTestId(mode === "simple" ? "simple-editor" : "editor-workspace"),
  ).toBeVisible()
  await settle()
}
async function openPanel(id) {
  // React breakpoint effects may still reflect the previous viewport immediately
  // after setViewportSize. Observe the committed layout before choosing a toggle.
  await settle()
  const panel = page.getByTestId(`editor-panel-${id}`)

  if (!(await panel.isVisible())) {
    await page.getByTestId(`editor-panel-toggle-${id}`).click()
  }

  await expect(panel).toBeVisible()
}
async function closePanel(id) {
  const p = page.getByTestId(`editor-panel-${id}`)

  if (
    (await p.isVisible()) &&
    (await p.getAttribute("data-docked")) !== "true"
  ) {
    await page.getByTestId(`editor-panel-close-${id}`).click()
    await expect(p).toBeHidden()
  }
}
async function pickCard(kind, mode) {
  if (mode === "simple") {
    // Data-screen-kind is on the card itself, not a descendant.
    const target = page
      .locator(`[data-testid="simple-card"][data-screen-kind="${kind}"]`)
      .first()
    await expect(target).toBeVisible()
    const header = target.getByTestId("simple-card-open")

    if ((await header.getAttribute("aria-expanded")) !== "true") {
      await header.click()
    }

    await expect(target.getByTestId("simple-card-fields")).toBeVisible()

    return target
  }

  await openPanel("timeline")

  if (kind === "quiz" || kind === "survey") {
    await page
      .getByTestId(`editor-question-card-${kind === "quiz" ? 0 : 1}`)
      .click()
  } else {
    await page
      .getByTestId("editor-scene-card")
      .filter({
        has: page.locator(`[data-studio-theme-thumbnail="${kind}"]`),
      })
      .first()
      .getByTestId("editor-scene-select")
      .click()
  }

  await closePanel("timeline")
  await openPanel("edit")
  await settle()

  return page.getByTestId("editor-panel-edit")
}
async function save(id) {
  const promise = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === `/api/extensions/quizzes/${id}` &&
      r.request().method() === "PUT",
  )
  await page.getByTestId("editor-save-btn").click()
  const r = await promise
  assert.equal(r.status(), 200, (await r.text()).slice(0, 1500))
  await expect(page.getByTestId("editor-save-status")).toHaveText(
    locale === "he" ? "נשמר" : "Saved",
    { timeout: 15000 },
  )

  return readGame(id)
}
async function chooseTheme(id) {
  await page.getByTestId("studio-tab-design").click()
  const card = page.getByTestId(`show-theme-${id}`)
  await expect(card).toBeVisible()
  const button = card.getByRole("button").first()

  if (await button.isDisabled()) {
    await page.getByTestId("studio-tab-questions").click()
  } else {
    await button.click()
    const dialog = page.getByRole("alertdialog")

    if (await dialog.isVisible()) {
      await dialog.getByRole("button").last().click()
    }
  }

  await expect(page.getByTestId("studio-tab-questions")).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await settle()
}
async function discoverThemes() {
  await page.getByTestId("studio-tab-design").click()
  await expect(
    page.locator('[data-testid^="show-theme-"]').first(),
  ).toBeVisible()
  const ids = await page
    .locator('[data-testid^="show-theme-"]')
    .evaluateAll((ns) => ns.map((n) => n.dataset.testid.slice(11)))
  await page.getByTestId("studio-tab-questions").click()

  return [...new Set(ids)].filter((id) => id && !id.startsWith("preview"))
}
async function selectAddKind(kind) {
  const select = page.getByTestId("studio-add-kind-select")

  if ((await select.evaluate((n) => n.tagName)) === "SELECT") {
    await select.selectOption(kind)
  } else {
    await select.click()
    await page.getByTestId(`studio-add-kind-${kind}`).click()
  }
}
async function nameCurrent(label) {
  const title = page.locator(
    '[data-testid="editor-question-text"],#editor-question-text',
  )

  if (await title.isVisible()) {
    await title.fill(label)
  } else {
    const scene = page.locator(
      '[data-testid="scene-title-input"],[data-testid="simple-scene-title"]',
    )

    if (await scene.isVisible()) {
      await scene.fill(label)
    }
  }

  const answers = page.locator('[data-testid^="answer-text-"]')
  for (let i = 0; i < (await answers.count()); i += 1) {
    if (await answers.nth(i).isVisible()) {
      await answers
        .nth(i)
        .fill((locale === "he" ? "תשובה " : "Answer ") + (i + 1))
    }
  }
}
async function creation() {
  for (const mode of ["simple", "advanced"]) {
    await check(
      `Create blank ${
        mode
      } game, all eleven types and twenty-question sequence`,
      async () => {
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.goto(`${origin}/studio/create?lng=${locale}`, {
          waitUntil: "domcontentloaded",
        })
        await page.waitForURL((u) => /^\/manager\/quizz\/?$/.test(u.pathname), {
          timeout: 30000,
        })
        await expect(page.getByTestId("editor-save-btn")).toBeVisible()
        await setMode(mode)
        await page
          .locator('input[name="subject"]')
          .fill(`Studio V5 blank ${mode} ${report.run}`)

        if (mode === "advanced") {
          await openPanel("edit")
        }

        await nameCurrent("First blank question")
        for (const kind of [...allKinds, ...Array(20).fill("quiz")]) {
          if (mode === "advanced") {
            await openPanel("timeline")
          }

          await selectAddKind(kind)
          await page.getByTestId("studio-add-card-btn").click()

          if (mode === "advanced") {
            await openPanel("edit")
          }

          await nameCurrent(`Blank ${mode} ${kind} ${Date.now()}`)
        }
        const response = page.waitForResponse(
          (r) =>
            new URL(r.url()).pathname === "/api/extensions/quizzes" &&
            r.request().method() === "POST",
        )
        await page.getByTestId("editor-save-btn").click()
        const r = await response
        assert.equal(r.status(), 201, (await r.text()).slice(0, 1000))
        const id = (await r.json()).quizId
        assert(id && !seedIds.includes(id))
        createdIds.push(id)
        const saved = await readGame(id)
        assert(saved.quizz.questions.length >= 22)
        assert.equal(
          new Set(saved.extras.questionIds).size,
          saved.extras.questionIds.length,
        )
        assert.equal(
          new Set(saved.quizz.questions.map((q) => q.question)).size,
          saved.quizz.questions.length,
        )
        for (const kind of allKinds.filter(
          (x) => !["quiz", "survey"].includes(x),
        )) {
          assert(saved.extras.timeline.some((t) => t.kind === kind))
        }
        assert(saved.quizz.questions.some((q) => q.playMode === "survey"))
        await openEditor(id, mode)
        await shot(`blank-created-${mode}-${locale}`)

        return {
          questionCount: saved.quizz.questions.length,
          cardCount: saved.extras.timeline.length,
        }
      },
    )
  }
}

async function functional() {
  const id = await copyGame("functional")
  await openEditor(id)
  const before = await readGame(id)
  await check(
    "Simple is distinct content view; eleven kinds and collapsed inactive forms",
    async () => {
      await expect(page.getByTestId("simple-editor")).toBeVisible()
      await expect(page.getByTestId("editor-workspace")).toHaveCount(0)
      const rendered = await page
        .getByTestId("simple-card")
        .evaluateAll((ns) => ns.map((n) => n.dataset.screenKind))
      for (const kind of allKinds) {
        assert(rendered.includes(kind), `Missing ${kind}`)
      }
      assert.equal(await page.getByTestId("simple-card-fields").count(), 1)
      assert.equal(
        await page.getByTestId("studio-element-inspector").count(),
        0,
      )
      await shot(`simple-default-${locale}`)
    },
  )
  await check(
    "Editing then changing mode preserves native values, stable IDs and advanced settings",
    async () => {
      await pickCard("quiz", "simple")
      const title = `V5 ${locale} ${report.run}`
      await page
        .locator('[data-testid="editor-question-text"],#editor-question-text')
        .fill(title)
      await page.getByTestId("answer-text-0").fill("V5 first answer")
      await setMode("advanced")
      await pickCard("quiz", "advanced")
      await expect(
        page.locator(
          '[data-testid="editor-question-text"],#editor-question-text',
        ),
      ).toHaveValue(title)
      await page.getByTestId("answer-text-1").fill("V5 second answer")
      await closePanel("edit")
      await setMode("simple")
      await pickCard("quiz", "simple")
      await expect(page.getByTestId("answer-text-1")).toHaveValue(
        "V5 second answer",
      )
      const saved = await save(id)
      assert.equal(saved.quizz.questions[0].question, title)
      assert.deepEqual(saved.extras.questionIds, before.extras.questionIds)
      assert.deepEqual(
        saved.extras.timeline.map((t) => t.id),
        before.extras.timeline.map((t) => t.id),
      )
      assert.deepEqual(
        saved.extras.defaults.showTheme,
        before.extras.defaults.showTheme,
      )
      await openEditor(id, "simple")
      await pickCard("quiz", "simple")
      await expect(
        page.locator(
          '[data-testid="editor-question-text"],#editor-question-text',
        ),
      ).toHaveValue(title)
      await shot(`simple-roundtrip-${locale}`)
    },
  )
  await check(
    "Type choice does not add and separate Plus repeats selected type",
    async () => {
      const count = await page.getByTestId("simple-card").count()
      await selectAddKind("survey")
      assert.equal(await page.getByTestId("simple-card").count(), count)
      for (let i = 0; i < 3; i += 1) {
        await page.getByTestId("studio-add-card-btn").click()
        await expect(page.getByTestId("simple-card")).toHaveCount(count + i + 1)
        await nameCurrent(`V5 poll ${i}`)
      }
      const saved = await save(id)
      assert.equal(
        saved.quizz.questions.length,
        before.quizz.questions.length + 3,
      )
      assert(
        saved.quizz.questions
          .slice(-3)
          .every((q) => q.playMode === "survey" && q.solutions.length === 0),
      )
      const selected = await page
        .getByTestId("studio-add-kind-select")
        .inputValue()
        .catch(() => null)

      if (selected) {
        assert.equal(selected, "survey")
      }
    },
  )
  await check(
    "Every scene kind creates a real minimal editable form",
    async () => {
      for (const kind of allKinds.filter(
        (k) => !["quiz", "survey"].includes(k),
      )) {
        const count = await page.getByTestId("simple-card").count()
        await selectAddKind(kind)
        assert.equal(await page.getByTestId("simple-card").count(), count)
        await page.getByTestId("studio-add-card-btn").click()
        await expect(page.getByTestId("simple-card")).toHaveCount(count + 1)
        await nameCurrent(`V5 new ${kind}`)
        const active = page.getByTestId("simple-card-fields")
        await expect(active).toBeVisible()
        assert((await active.locator("input,textarea,select").count()) > 0)
      }
      const saved = await save(id)
      for (const kind of allKinds.filter(
        (k) => !["quiz", "survey"].includes(k),
      )) {
        assert(saved.extras.timeline.some((t) => t.kind === kind))
      }
    },
  )
  await check(
    "Duplicate has new stable ID; delete confirmation and undo/redo preserve card data",
    async () => {
      const card = await pickCard("quiz", "simple"),
        old = await page
          .getByTestId("simple-card")
          .evaluateAll((ns) => ns.map((n) => n.dataset.screenId))
      await card.getByTestId("simple-card-duplicate").click()
      await expect(page.getByTestId("simple-card")).toHaveCount(old.length + 1)
      const duplicated = await page
        .getByTestId("simple-card")
        .evaluateAll((ns) => ns.map((n) => n.dataset.screenId))
      assert.equal(new Set(duplicated).size, duplicated.length)
      await page.getByTestId("studio-undo").click()
      await expect(page.getByTestId("simple-card")).toHaveCount(old.length)
      await page.getByTestId("studio-redo").click()
      await expect(page.getByTestId("simple-card")).toHaveCount(old.length + 1)
      const selected = page
        .getByTestId("simple-card")
        .filter({ has: page.getByTestId("simple-card-fields") })
      await selected.getByTestId("simple-card-delete").click()
      const dialog = page.getByRole("alertdialog")
      await expect(dialog).toBeVisible()
      await dialog.getByRole("button").first().click()
      await expect(page.getByTestId("simple-card")).toHaveCount(old.length + 1)
      await expect(selected.getByTestId("simple-card-delete")).toBeFocused()
      await selected.getByTestId("simple-card-delete").click()
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await expect(selected.getByTestId("simple-card-delete")).toBeFocused()
      await selected.getByTestId("simple-card-delete").click()
      await page.getByTestId("simple-card-delete-confirm").click()
      await expect(page.getByTestId("simple-card")).toHaveCount(old.length)
      await expect(
        page
          .locator('[data-testid="simple-card"][data-expanded="true"]')
          .getByTestId("simple-card-open"),
      ).toBeFocused()
      await nameCurrent("V5 after safe deletion")
      await save(id)
    },
  )
  await check(
    "Keyboard reorder changes timeline order without changing stable IDs",
    async () => {
      const c = await pickCard("quiz", "simple")
      const id0 = await c.getAttribute("data-screen-id")
      const prior = await page
        .getByTestId("simple-card")
        .evaluateAll((ns) => ns.map((n) => n.dataset.screenId))
      await c.getByTestId("simple-card-move-down").focus()
      await page.keyboard.press("Enter")
      const next = await page
        .getByTestId("simple-card")
        .evaluateAll((ns) => ns.map((n) => n.dataset.screenId))
      assert.equal(next.indexOf(id0), prior.indexOf(id0) + 1)
      assert.deepEqual(
        [...next].sort((a, b) => a.localeCompare(b)),
        [...prior].sort((a, b) => a.localeCompare(b)),
      )
      await page.getByTestId("studio-undo").click()
      assert.deepEqual(
        await page
          .getByTestId("simple-card")
          .evaluateAll((ns) => ns.map((n) => n.dataset.screenId)),
        prior,
      )
      await nameCurrent("V5 after reorder undo")
      await save(id)
    },
  )
  await check(
    "Design selection returns to same editor mode and preserves content across repeated theme changes",
    async () => {
      const prior = await readGame(id)
      for (const t of themeIds) {
        await chooseTheme(t)
        await expect(page.getByTestId("simple-editor")).toBeVisible()
      }
      const saved = await save(id)
      assert.deepEqual(saved.quizz, prior.quizz)
      await setMode("advanced")
      await chooseTheme(themeIds[0])
      await expect(page.getByTestId("editor-workspace")).toBeVisible()
      await save(id)
      await shot(`advanced-theme-return-${locale}`)
    },
  )
}
async function scalars() {
  const id = await copyGame("scalar-history")
  await page.setViewportSize({ width: 1440, height: 900 })
  await openEditor(id, "simple")
  await check(
    "Fractional Simple time commits integer seconds across mode/save",
    async () => {
      await pickCard("quiz", "simple")
      await page.getByTestId("simple-question-timed").check()
      await page.getByTestId("simple-question-time").fill("12.5")
      await page.keyboard.press("Tab")
      await expect(page.getByTestId("simple-question-time")).toHaveValue("13")
      await setMode("advanced")
      await pickCard("quiz", "advanced")
      await expect(page.locator('input[name="questions.0.time"]')).toHaveValue(
        "13",
      )
      const saved = await save(id)
      assert.equal(saved.quizz.questions[0].time, 13)
    },
  )
  async function estimation(kind) {
    await setMode("advanced")
    await pickCard(kind, "advanced")
    const details = page
      .getByTestId("editor-panel-edit")
      .locator("details")
      .filter({ has: page.getByTestId("question-config") })

    if ((await details.getAttribute("open")) === null) {
      await details.locator("summary").click()
    }

    await page.getByTestId("answer-type-estimation").click()
    const dialog = page.getByRole("alertdialog")

    if (await dialog.isVisible()) {
      await dialog.getByRole("button").last().click()
    }

    await setMode("simple")
    await pickCard(kind, "simple")
  }
  await check(
    "Estimation correct-answer bubble follows undo/redo shared state",
    async () => {
      await estimation("quiz")
      const bubble = page
        .getByTestId("simple-card-fields")
        .locator('.bg-correct input[type="number"]')
      await expect(bubble).toBeVisible()
      const original = await bubble.inputValue()
      const edited = original === "7" ? "8" : "7"
      await bubble.fill(edited)
      await page.keyboard.press("Tab")
      await expect(bubble).toHaveValue(edited)
      await settle()
      await page.getByTestId("studio-undo").click()
      await expect(bubble).toHaveValue(original)
      await page.getByTestId("studio-redo").click()
      await expect(bubble).toHaveValue(edited)
      const saved = await save(id)
      assert.equal(saved.quizz.questions[0].type, "estimation")
      assert.equal(saved.quizz.questions[0].solutions[0], Number(edited))
    },
  )
  await check(
    "Estimation survey has numeric range and no correctness bubble",
    async () => {
      await estimation("survey")
      await expect(
        page
          .getByTestId("simple-card-fields")
          .locator('.bg-correct input[type="number"]'),
      ).toHaveCount(0)
      assert(
        (await page
          .getByTestId("simple-card-fields")
          .locator('input[type="number"]')
          .count()) > 0,
      )
      const saved = await save(id)
      assert.equal(saved.quizz.questions[1].type, "estimation")
      assert.equal(saved.quizz.questions[1].playMode, "survey")
      assert(
        saved.quizz.questions[1].solutions.length <= 1,
        "Native survey estimation permits a neutral numeric placeholder",
      )
    },
  )
}

async function mcp() {
  const id = await copyGame("mcp-roundtrip")
  await openEditor(id, "simple")
  await check(
    "UI save → authenticated MCP authoring read/patch → both editors → MCP readback",
    async () => {
      await pickCard("quiz", "simple")
      await page
        .locator('[data-testid="editor-question-text"],#editor-question-text')
        .fill(`V5 UI before MCP ${locale}`)
      const baseline = await save(id)
      const capabilities = await json("/api/extensions/studio-capabilities")
      assert(capabilities)
      const before = await json(`/api/extensions/studio-games/${id}`)
      const card = before.cardRefs.find((c) => c.kind === "quiz")
      assert(card?.cardKey)
      const patched = `V5 MCP changed ${locale}`
      const r = await api(`/api/extensions/studio-games/${id}/edit`, "POST", {
        expectedRevision: before.revision,
        idempotencyKey: `v5-browser-${randomUUID()}`,
        patch: {
          kind: "update-card",
          cardKey: card.cardKey,
          changesJson: JSON.stringify({ question: patched, timeSeconds: 27 }),
        },
      })
      assert.equal(r.status(), 200, (await r.text()).slice(0, 1500))
      const after = await readGame(id)
      assert.equal(after.quizz.questions[0].question, patched)
      assert.equal(after.quizz.questions[0].time, 27)
      assert.deepEqual(after.extras.questionIds, baseline.extras.questionIds)
      assert.deepEqual(
        after.extras.timeline.map((t) => t.id),
        baseline.extras.timeline.map((t) => t.id),
      )
      assert.deepEqual(
        after.extras.defaults.showTheme,
        baseline.extras.defaults.showTheme,
      )
      for (const mode of ["simple", "advanced"]) {
        await openEditor(id, mode)
        await pickCard("quiz", mode)
        await expect(
          page.locator(
            '[data-testid="editor-question-text"],#editor-question-text',
          ),
        ).toHaveValue(patched)
      }
      await page
        .locator('[data-testid="editor-question-text"],#editor-question-text')
        .fill(`V5 UI after MCP ${locale}`)
      await save(id)
      const readback = await json(`/api/extensions/studio-games/${id}`)
      assert(readback.revision > before.revision)
      assert(
        JSON.stringify(readback.authoredShowJson).includes(
          `V5 UI after MCP ${locale}`,
        ),
      )
      await shot(`mcp-roundtrip-${locale}`)

      return {
        nativeQuizIdStable: true,
        cardKey: card.cardKey,
        advancedOverridesPreserved: true,
      }
    },
  )
}

async function verifyRenderer(mode, theme, kind) {
  let preview = undefined

  if (mode === "simple") {
    preview = page.getByTestId("simple-card-preview")
    await expect(preview).toBeVisible()

    if ((await preview.getAttribute("open")) === null) {
      await preview.locator("summary").click()
    }

    await preview.scrollIntoViewIfNeeded()
    await expect(
      preview.locator("[data-studio-thumbnail-mounted=true]"),
    ).toBeVisible({ timeout: 15000 })
  } else {
    preview = page.getByTestId("studio-stage-frame")
    await preview.scrollIntoViewIfNeeded()
  }

  const renderer = preview
    .locator('[data-editor-preview-renderer="application-native"]')
    .first()
  await expect(renderer).toBeVisible({ timeout: 15000 })
  await expect(
    preview.locator(
      "[data-editor-preview-fallback],[data-studio-thumbnail-unavailable],[data-testid=package-runtime-fallback]",
    ),
  ).toHaveCount(0, { timeout: 15000 })
  await settle()
  const detail = await renderer.evaluate((n) => ({
    renderer: n.dataset.editorPreviewRenderer,
    staticPreview: n.dataset.editorPreviewStatic === "true",
    text: n.textContent?.trim().slice(0, 200),
    loadedImages: [...n.querySelectorAll("img")].filter(
      (i) => i.complete && i.naturalWidth > 0,
    ).length,
    viewport: {
      width: n.getBoundingClientRect().width,
      height: n.getBoundingClientRect().height,
    },
  }))
  assert(
    detail.text?.length || detail.loadedImages > 0,
    "Real renderer has no content",
  )

  if (mode === "simple") {
    assert.equal(detail.staticPreview, true)
  }

  if (engine === "chromium" && locale === "he") {
    const name = `${["renderer", mode, theme, kind].join("-")}.png`
    await preview.screenshot({
      path: path.join(out, name),
      animations: "allow",
    })
    const bytes = await fs.readFile(path.join(out, name))
    report.screenshots.push({
      file: name,
      sha256: hash(bytes),
      bytes: bytes.length,
      viewport: page.viewportSize(),
      theme,
      mode,
      kind,
    })
  }

  if (mode === "simple") {
    await preview.locator("summary").click()
    await page
      .getByTestId("simple-card-fields")
      .locator("input,textarea,select")
      .first()
      .scrollIntoViewIfNeeded()
  }

  return detail
}

async function geometry() {
  const id = await copyGame("geometry")
  await openEditor(id)
  const themes = args.has("themes") ? args.get("themes").split(",") : themeIds
  for (const theme of themes) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setMode("simple")
    await chooseTheme(theme)
    for (const mode of ["simple", "advanced"]) {
      await setMode(mode)
      for (const kind of kinds) {
        await page.setViewportSize({ width: 1440, height: 900 })
        await pickCard(kind, mode)
        await check(`Real paused preview ${theme} ${mode} ${kind}`, () =>
          verifyRenderer(mode, theme, kind),
        )
        for (const v of viewports) {
          await page.setViewportSize({ width: v.width, height: v.height })
          await settle()

          if (mode === "advanced") {
            await openPanel("edit")
          }

          await settle()
          const result = await measureGeometry(page, { mode, kind })
          const item = {
            theme,
            mode,
            kind,
            ...v,
            engine,
            locale,
            passed: result.problems.length === 0,
            fieldCount: result.fieldCount,
            problems: result.problems,
          }
          report.matrix.push(item)

          if (!item.passed) {
            console.log(`GEOMETRY_FAIL ${JSON.stringify(item)}`)

            if (
              report.screenshots.filter((s) =>
                s.file.startsWith("geometry-fail"),
              ).length < 50
            ) {
              await shot(`geometry-fail-${report.matrix.length}`)
            }
          } else if (
            theme === themes[0] &&
            [320, 768, 1180, 1440].includes(v.width) &&
            sizeList.some((s) => s[0] === v.width && s[1] === v.height)
          ) {
            await shot(
              [mode, kind, locale, engine, v.width, v.height].join("-"),
            )
          }

          if (report.matrix.length % 100 === 0) {
            console.log(
              `MATRIX ${report.matrix.length} failures=${
                report.matrix.filter((x) => !x.passed).length
              }`,
            )
            await write()
          }
        }

        if (mode === "advanced") {
          await closePanel("edit")
        }
      }
    }
  }
  await check(
    "Full requested mode/language/kind/theme/viewport geometry matrix",
    () => {
      assert.equal(
        report.matrix.length,
        themes.length * 2 * kinds.length * viewports.length,
      )
      const failures = report.matrix.filter((x) => !x.passed)
      assert.equal(
        failures.length,
        0,
        `${failures.length} geometry cases failed`,
      )

      return { cases: report.matrix.length, themes, kinds, viewports }
    },
  )
}
async function accessibility() {
  const id = await copyGame("accessibility")
  await openEditor(id)
  for (const mode of ["simple", "advanced"]) {
    await setMode(mode)
    for (const [width, height] of [
      [320, 568],
      [768, 1024],
      [1180, 820],
    ]) {
      await page.setViewportSize({ width, height })
      await pickCard("quiz", mode)
      await check(
        `${mode} ${width} all fields reachable, labels and focus`,
        async () => {
          const selector =
            mode === "simple"
              ? '[data-testid="simple-card-fields"]'
              : '[data-testid="editor-panel-edit"]'
          const reachable = await scrollAllFields(page, selector)
          const unlabeled = await page.locator(selector).evaluate((root) =>
            [...root.querySelectorAll("input,select,textarea")]
              .filter(
                (n) =>
                  n.type !== "hidden" &&
                  n.getClientRects().length &&
                  !n.closest("details:not([open])"),
              )
              .filter(
                (n) =>
                  !(
                    n.getAttribute("aria-label") ||
                    n.getAttribute("aria-labelledby") ||
                    n.labels?.length
                  ),
              )
              .map((n) => n.name || n.type),
          )
          assert.deepEqual(unlabeled, [])

          if (
            mode === "advanced" &&
            (await page
              .getByTestId("editor-panel-edit")
              .getAttribute("data-docked")) !== "true"
          ) {
            await page.getByTestId("editor-panel-close-edit").focus()
            for (let i = 0; i < 20; i += 1) {
              await page.keyboard.press(i % 3 === 0 ? "Shift+Tab" : "Tab")
              assert(
                await page
                  .getByTestId("editor-panel-edit")
                  .evaluate((n) => n.contains(document.activeElement)),
              )
            }
            await page.getByTestId("editor-panel-close-edit").focus()
            await page.keyboard.press("Escape")
            await expect(page.getByTestId("editor-panel-edit")).toBeHidden()
            await expect(
              page.getByTestId("editor-panel-toggle-edit"),
            ).toBeFocused()
          }

          return { reachable }
        },
      )
    }
    for (const zoom of [1.25, 2]) {
      await page.setViewportSize({ width: 1180, height: 820 })
      await pickCard("quiz", mode)
      await page.evaluate((z) => {
        document.documentElement.style.zoom = String(z)
      }, zoom)
      await check(`${mode} CSS zoom ${zoom} bounded form`, async () => {
        await settle()

        if (mode === "advanced") {
          await openPanel("edit")
        }

        const r = await measureGeometry(page, { mode, kind: "quiz" })
        assertGeometry(r)
        await shot(`${mode}-css-zoom-${zoom}-${locale}`)

        return { emulation: "CSS zoom; not native iPad pinch/keyboard", zoom }
      })
      await page.evaluate(() => {
        document.documentElement.style.zoom = ""
      })
    }
  }
}
async function stress() {
  const id = await copyGame("100-cards", (b) => {
    const [base] = b.quizz.questions
    const [baseId] = b.extras.questionIds
    b.quizz.questions = Array.from({ length: 100 }, (_, i) => ({
      ...structuredClone(base),
      question: `V5 stress ${i + 1}`,
    }))
    b.extras.questionIds = Array.from({ length: 100 }, () => randomUUID())
    b.extras.timeline = b.extras.questionIds.map((questionId) => ({
      id: randomUUID(),
      kind: "question",
      questionId,
    }))
    const p = b.extras.perQuestion?.[baseId] || {}
    b.extras.perQuestion = Object.fromEntries(
      b.extras.questionIds.map((qid) => [qid, structuredClone(p)]),
    )
    b.extras.scenes = {}
  })
  await check(
    "100-card content editor mounts one form and bounded preview resources",
    async () => {
      const start = Date.now()
      await openEditor(id, "simple")
      await expect(page.getByTestId("simple-card")).toHaveCount(100)
      assert.equal(await page.getByTestId("simple-card-fields").count(), 1)
      const rendered = await page.getByTestId("tadazz-stage").count()
      assert(
        rendered <= 3,
        `Paused renderer count ${rendered} grows with collapsed cards`,
      )
      const last = page.getByTestId("simple-card").last()
      await last.getByTestId("simple-card-open").click()
      await expect(
        page.locator(
          '[data-testid="editor-question-text"],#editor-question-text',
        ),
      ).toHaveValue("V5 stress 100")
      await page
        .locator('[data-testid="editor-question-text"],#editor-question-text')
        .fill("V5 stress last saved")
      const saved = await save(id)
      assert.equal(saved.quizz.questions.length, 100)
      assert.equal(saved.quizz.questions[99].question, "V5 stress last saved")
      await openEditor(id, "advanced")
      await expect(page.getByTestId("editor-question-card-99")).toHaveCount(1)
      await setMode("simple")
      await shot(`stress100-${locale}`)

      return { elapsedMs: Date.now() - start, renderedPreviewCount: rendered }
    },
  )
}

try {
  browser = await pw[engine].launch({ headless: true })
  report.browserVersion = browser.version()
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: locale === "he" ? "he-IL" : "en-GB",
    reducedMotion: "reduce",
    hasTouch: args.get("touch") === "true",
    ignoreHTTPSErrors: localTls,
  })
  await context.addInitScript(
    (l) => localStorage.setItem("i18nextLng", l),
    locale,
  )
  page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on("pageerror", (e) =>
    report.errors.push({ type: "pageerror", message: scrub(e) }),
  )
  page.on("response", (r) => {
    const u = new URL(r.url())

    if (
      u.origin === origin &&
      r.status() >= 400 &&
      !u.pathname.endsWith("/favicon.ico")
    ) {
      report.errors.push({ type: "http", path: u.pathname, status: r.status() })
    }
  })
  await context.route("**/*", (route) => {
    const u = new URL(route.request().url())

    if (
      ["http:", "https:"].includes(u.protocol) &&
      u.origin !== origin &&
      route.request().method() !== "GET"
    ) {
      report.blockedRequests.push({
        method: route.request().method(),
        origin: u.origin,
        path: u.pathname,
      })

      return route.abort("blockedbyclient")
    }

    return route.continue()
  })
  const pinned = await check(
    "Review marker and exact compiled asset hashes",
    async () => {
      // Node must trust the explicit local certificate through NODE_EXTRA_CA_CERTS.
      // The browser-only allowance is never applied to the public review origin.
      if (localTls) {
        const trusted = await fetch(`${origin}/api/review-environment`)
        assert.equal(trusted.status, 200)
      }

      const env = await context.request.get(`${origin}/api/review-environment`)
      assert.equal(env.status(), 200)
      assert.equal((await env.json()).review, true)
      const html = await context.request.get(`${origin}/studio/games`)
      assert.equal(html.status(), 200)
      assert.equal(hash(await html.body()), report.candidateIndexSha256)
      const body = await fs.readFile(candidate, "utf8"),
        assets = [
          ...body.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css))["']/g),
        ]
          .map((m) => m[1])
          .filter((p) => p.startsWith("/assets/"))
      assert(assets.length >= 2)
      for (const asset of assets) {
        const r = await context.request.get(origin + asset)
        assert.equal(r.status(), 200)
        assert.equal(
          hash(await r.body()),
          hash(await fs.readFile(path.join(path.dirname(candidate), asset))),
        )
      }

      return { assets: assets.length }
    },
  )
  assert(pinned, "Candidate pin failed; no guest was created")
  const guest = await check(
    "Fresh passwordless per-browser guest entry",
    async () => {
      await page.goto(`${origin}/?lng=${locale}`, {
        waitUntil: "domcontentloaded",
      })
      await page.waitForURL("**/studio/games", { timeout: 45000 })
      token = await page.evaluate(() => localStorage.getItem("token"))
      assert(token, "Guest did not create native session")
      const data = await json("/api/quizz")
      seedGames = data.quizz
      assert(seedGames.length >= 6)
      seedIds = seedGames.map((g) => g.id)

      return { seedCount: seedIds.length, loginRequired: false }
    },
  )
  assert(guest, "Guest entry failed")
  const first = await copyGame("theme-discovery")
  await page.goto(`${origin}/manager/quizz/${first}?lng=${locale}`, {
    waitUntil: "domcontentloaded",
  })
  await check("Fresh session defaults to true Simple view", async () => {
    await expect(page.getByTestId("simple-editor")).toBeVisible({
      timeout: 30000,
    })
    await expect(page.getByTestId("editor-workspace")).toHaveCount(0)
  })
  themeIds = await discoverThemes()
  assert(themeIds.length >= 6)
  report.installedThemes = themeIds
  for (const group of groups) {
    report.activeGroup = group
    const task = {
      creation,
      functional,
      scalars,
      mcp,
      geometry,
      stress,
      accessibility,
    }[group]
    assert(task, `Unknown group ${group}`)

    try {
      await task()
    } catch (e) {
      report.checks.push({
        name: `${group} setup`,
        passed: false,
        failure: scrub(e),
      })
      console.log(`FAIL ${group} setup ${scrub(e).split("\n")[0]}`)
      await shot(`${group}-fatal`).catch(() => {
        /* Keep the primary assertion if screenshot capture fails. */
      })
    }

    await write()
  }
  await check("No runtime or unexpected network errors", () => {
    assert.deepEqual(report.errors, [])
    assert.deepEqual(report.blockedRequests, [])
  })
  report.success =
    report.checks.every((c) => c.passed) && report.matrix.every((c) => c.passed)
} catch (e) {
  report.fatal = scrub(e)
  console.log(`FATAL ${report.fatal.split("\n")[0]}`)
} finally {
  if (token && context) {
    for (const id of createdIds) {
      try {
        const r = await api(`/api/extensions/quizzes/${id}`, "DELETE")

        if (r.status() !== 204) {
          report.errors.push({ cleanup: id, status: r.status() })
        }
      } catch (e) {
        report.errors.push({ cleanup: id, message: scrub(e) })
      }
    }
  }

  report.finished = new Date().toISOString()
  delete report.activeGroup
  report.disposableCopiesCreated = createdIds.length
  report.success = report.success && !report.fatal && report.errors.length === 0
  await write()
  await browser?.close()
  console.log(
    JSON.stringify({
      success: report.success,
      passed: report.checks.filter((c) => c.passed).length,
      failed: report.checks.filter((c) => !c.passed).length,
      matrixCases: report.matrix.length,
      matrixFailures: report.matrix.filter((c) => !c.passed).length,
      screenshots: report.screenshots.length,
      report: path.join(out, "report.json"),
    }),
  )

  if (!report.success) {
    process.exitCode = 1
  }
}
