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
  "creation,functional,scalars,media,files,mcp,geometry,stress,accessibility,embedded"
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

viewports.sort((a, b) => a.width - b.width || a.height - b.height)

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
  harnessSha256: hash(await fs.readFile(fileURLToPath(import.meta.url))),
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
  failedRequests: [],
  accountTransport: [],
  success: false,
}
const createdIds = [],
  createdMedia = []
let browser = undefined,
  context = undefined,
  page = undefined,
  token = undefined,
  seedIds = [],
  seedGames = [],
  themeIds = []
await fs.mkdir(out, { recursive: true, mode: 0o700 })

let prototypeCss = undefined

if (args.has("prototype-css-file")) {
  assert(
    groups.every((group) => ["short", "profile"].includes(group)),
    "CSS prototypes cannot be used as compiled acceptance or full matrix evidence",
  )
  prototypeCss = await fs.readFile(args.get("prototype-css-file"), "utf8")
  report.prototype = {
    purpose: "diagnostic CSS injection; not compiled product acceptance",
    cssSha256: hash(prototypeCss),
  }
  await fs.writeFile(path.join(out, "prototype.css"), prototypeCss, {
    mode: 0o600,
  })
}

await fs.copyFile(
  fileURLToPath(import.meta.url),
  path.join(out, "harness-browser.mjs"),
)
await fs.copyFile(
  new URL("./geometry.mjs", import.meta.url),
  path.join(out, "harness-geometry.mjs"),
)
const build = JSON.parse(await fs.readFile(receipt, "utf8"))
report.sourceCommit = build.sourceCommit || build.gitHead || build.head || null
async function write() {
  const pending = path.join(out, "report.json.pending")
  await fs.writeFile(pending, JSON.stringify(report, null, 2), { mode: 0o600 })
  await fs.rename(pending, path.join(out, "report.json"))
}
function scrub(e) {
  let s = String(e?.stack || e)

  if (token) {
    s = s.split(token).join("[redacted]")
  }

  return s
}
async function shot(name, meta = {}) {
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
    ...meta,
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
                connected: node.isConnected,
                cardId: node
                  .closest("[data-screen-id]")
                  ?.getAttribute("data-screen-id"),
                ancestors: Array.from(
                  (function* ancestors() {
                    for (let p = node.parentElement; p; p = p.parentElement) {
                      yield {
                        tag: p.tagName,
                        id: p.id,
                        testid: p.getAttribute("data-testid"),
                        cardId: p.getAttribute("data-screen-id"),
                      }
                    }
                  })(),
                ),
                visibleDialogs: Array.from(
                  document.querySelectorAll(
                    '[role="dialog"],[role="alertdialog"]',
                  ),
                )
                  .filter(
                    (element) => element.getBoundingClientRect().height > 0,
                  )
                  .map((element) => ({
                    testid: element.getAttribute("data-testid"),
                    text: element.textContent?.slice(0, 1500),
                  })),
                invalidFields: Array.from(
                  document.querySelectorAll('[aria-invalid="true"]'),
                ).map((element) => ({
                  tag: element.tagName,
                  name: element.getAttribute("name"),
                  id: element.id,
                  text: element.textContent?.slice(0, 100),
                })),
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
async function settleLayout() {
  const expected = page.viewportSize()
  await page.evaluate(async (viewport) => {
    await document.fonts.ready
    const deadline = performance.now() + 15000
    let prior = ""
    let stable = 0

    while (performance.now() < deadline) {
      const workspace = document.querySelector(
        '[data-testid="editor-workspace"]',
      )
      const committedWorkspace =
        !workspace ||
        workspace.dataset.layout ===
          (workspace.clientWidth >= 1100 ? "wide" : "compact")
      const nodes = [
        ...document.querySelectorAll(
          '[data-testid="studio-header"],.editor-primary-row,.studio-main-toolbar,[data-testid="simple-card-fields"],[data-testid="editor-workspace"],[data-testid="editor-panel-edit"],[data-testid="editor-panel-timeline"],[data-testid="editor-workspace-canvas"]',
        ),
      ]
      const sample = JSON.stringify([
        innerWidth,
        innerHeight,
        document.documentElement.clientWidth,
        document.documentElement.scrollWidth,
        nodes.map((node) => {
          const rect = node.getBoundingClientRect()

          return [
            node.getAttribute("data-testid") || node.className,
            node.hidden,
            node.getAttribute("data-layout"),
            node.getAttribute("data-docked"),
            node.clientWidth,
            node.scrollWidth,
            rect.left,
            rect.right,
            rect.top,
            rect.bottom,
          ]
        }),
      ])

      if (
        innerWidth === viewport.width &&
        innerHeight === viewport.height &&
        committedWorkspace &&
        sample === prior
      ) {
        stable += 1

        if (stable >= 2) {
          return
        }
      } else {
        stable = 0
      }

      prior = sample
      await new Promise((resolve) => {
        setTimeout(resolve, 16)
      })
    }

    throw new Error(
      "Responsive DOM bounds did not stabilize at the requested viewport within 15 seconds",
    )
  }, expected)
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
async function setMode(mode, layoutOnly = false) {
  const control = page.getByTestId(`studio-mode-${mode}`)
  await expect(control).toBeVisible()

  if ((await control.getAttribute("aria-pressed")) !== "true") {
    if (layoutOnly) {
      await control.focus()
      await control.press("Enter")
    } else {
      await control.click()
    }
  }

  await expect(
    page.getByTestId(mode === "simple" ? "simple-editor" : "editor-workspace"),
  ).toBeVisible()
  await (layoutOnly ? settleLayout() : settle())
}
async function openPanel(id, waitForLayout = settle) {
  // React breakpoint effects may still reflect the previous viewport immediately
  // after setViewportSize. Observe the committed layout before choosing a toggle.
  await waitForLayout()
  const panel = page.getByTestId(`editor-panel-${id}`)

  if (!(await panel.isVisible())) {
    const toggle = page.getByTestId(`editor-panel-toggle-${id}`)

    if (waitForLayout === settleLayout) {
      await expect(toggle).toBeVisible()
      await toggle.focus()
      await toggle.press("Enter")
    } else {
      await toggle.click()
    }

    await waitForLayout()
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
async function pickCard(kind, mode, layoutOnly = false) {
  if (mode === "simple") {
    // Data-screen-kind is on the card itself, not a descendant.
    const target = page
      .locator(`[data-testid="simple-card"][data-screen-kind="${kind}"]`)
      .first()
    await expect(target).toBeVisible()
    const header = target.getByTestId("simple-card-open")

    if ((await header.getAttribute("aria-expanded")) !== "true") {
      if (layoutOnly) {
        await header.focus()
        await header.press("Enter")
      } else {
        await header.click()
      }
    }

    await expect(target.getByTestId("simple-card-fields")).toBeVisible()

    return target
  }

  await openPanel("timeline", layoutOnly ? settleLayout : settle)

  if (kind === "quiz" || kind === "survey") {
    const target = page.getByTestId(
      `editor-question-card-${kind === "quiz" ? 0 : 1}`,
    )
    const nativeSelect = target.getByTestId("editor-question-select")

    if (await nativeSelect.count()) {
      if (layoutOnly) {
        await nativeSelect.focus()
        await nativeSelect.press("Enter")
      } else {
        await nativeSelect.click()
      }
    } else {
      await target.click()
    }

    await expect(target).toHaveAttribute("data-editor-selected", "true")
  } else {
    const target = page
      .getByTestId("editor-scene-card")
      .filter({
        has: page.locator(`[data-studio-theme-thumbnail="${kind}"]`),
      })
      .first()
      .getByTestId("editor-scene-select")

    if (layoutOnly) {
      await expect(target).toBeVisible()
      await target.focus()
      await target.press("Enter")
    } else {
      await target.click()
    }

    await expect(target).toHaveAttribute("aria-pressed", "true")
  }

  await closePanel("timeline")
  await openPanel("edit", layoutOnly ? settleLayout : settle)
  await (layoutOnly ? settleLayout() : settle())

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

  return [...new Set(ids)].filter(
    (id) => id && id !== "settings" && !id.startsWith("preview"),
  )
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
        await expect(page.getByTestId("editor-save-btn")).toBeVisible({
          timeout: 30000,
        })
        const recovery = page.getByTestId("studio-draft-recovery")

        if (await recovery.isVisible().catch(() => false)) {
          await recovery.getByTestId("studio-draft-discard").click()
          await expect(recovery).toBeHidden()
        }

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
          const cards =
            mode === "simple"
              ? page.getByTestId("simple-card")
              : page.locator(
                  '[data-testid^="editor-question-card-"],[data-testid="editor-scene-card"]',
                )
          const beforeCount = await cards.count()
          const previousSimpleId =
            mode === "simple"
              ? await page
                  .locator('[data-testid="simple-card"][data-expanded="true"]')
                  .getAttribute("data-screen-id")
              : null
          await page.getByTestId("studio-add-card-btn").click()
          await expect(cards).toHaveCount(beforeCount + 1)

          if (mode === "simple") {
            const activeCard = page.locator(
              '[data-testid="simple-card"][data-expanded="true"]',
            )
            await expect(activeCard).not.toHaveAttribute(
              "data-screen-id",
              previousSimpleId,
            )
            await expect(activeCard).toHaveAttribute("data-screen-kind", kind)
          } else {
            await openPanel("edit")
          }

          const field =
            kind === "quiz" || kind === "survey"
              ? page.locator("#editor-question-text")
              : page.locator(
                  '[data-testid="scene-title-input"],[data-testid="simple-scene-title"]',
                )
          await expect(field).toBeVisible()
          const label = `Blank ${mode} ${kind} ${Date.now()}`
          await nameCurrent(label)
          await expect(field).toHaveValue(label)
          const committedTitle =
            mode === "simple"
              ? page.locator(
                  '[data-testid="simple-card"][data-expanded="true"] .studio-simple-card-summary strong',
                )
              : page.getByText(label, { exact: true }).first()

          await expect(committedTitle).toContainText(label)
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
      await expect
        .poll(() =>
          page
            .getByTestId("simple-card")
            .evaluateAll((ns) => ns.map((n) => n.dataset.screenId)),
        )
        .toEqual(prior)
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
      await expect(
        page.locator('input[name="questions.0.time"]:visible'),
      ).toHaveValue("13")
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

async function advanced() {
  const id = await copyGame("advanced-semantic")
  await page.setViewportSize({ width: 1440, height: 900 })
  await openEditor(id, "advanced")
  await pickCard("quiz", "advanced")
  const stage = page.getByTestId("studio-stage-frame")
  const title = stage.locator('[data-studio-element="title"]:visible').first()
  const inspector = page.getByTestId("studio-element-inspector")
  const changed = `V5 semantic title ${locale}`

  report.semanticDiagnostics ||= []
  report.semanticDiagnostics.push(
    await stage.evaluate((root) => {
      const describe = (node) => {
        const r = node.getBoundingClientRect()
        const css = getComputedStyle(node)

        return {
          tag: node.tagName,
          className: String(node.className),
          semantic: node.getAttribute("data-studio-element"),
          testid: node.getAttribute("data-testid"),
          text: node.textContent?.slice(0, 180),
          rect: { x: r.x, y: r.y, width: r.width, height: r.height },
          display: css.display,
          visibility: css.visibility,
          opacity: css.opacity,
          fontSize: css.fontSize,
        }
      }

      return {
        titleNodes: Array.from(
          root.querySelectorAll(
            '[data-studio-element="title"],.og-question-text',
          ),
        ).map((node) => ({
          ...describe(node),
          ancestors: Array.from(
            (function* ancestors() {
              for (
                let p = node.parentElement;
                p && p !== root;
                p = p.parentElement
              ) {
                yield { ...describe(p), text: undefined }
              }
            })(),
          ),
        })),
        previews: Array.from(
          root.querySelectorAll(
            "[data-native-application-preview],[data-editor-preview-renderer],[data-editor-preview-fallback]",
          ),
        ).map((node) => ({
          ...describe(node),
          attributes: Object.fromEntries(
            Array.from(node.attributes)
              .filter((a) => a.name.startsWith("data-"))
              .map((a) => [a.name, a.value]),
          ),
        })),
      }
    }),
  )
  await write()
  await check(
    "Advanced native semantic hit, inline title edit and shared undo/redo",
    async () => {
      await expect(title).toBeVisible()
      const hit = await title.evaluate((node) => {
        const bounds = node.getBoundingClientRect()
        const target = document.elementFromPoint(
          (bounds.left + bounds.right) / 2,
          (bounds.top + bounds.bottom) / 2,
        )

        return target === node || node.contains(target)
      })
      assert(hit, "Real native title receives the visible canvas hit")
      await title.click()
      await expect(inspector).toHaveAttribute("data-selected-element", "title")
      await expect(
        page.getByTestId("studio-screen-form").locator("#editor-question-text"),
      ).toBeVisible()
      const original = await page.locator("#editor-question-text").inputValue()
      await title.dblclick()
      const inline = page.locator("[data-studio-inline] textarea")
      await expect(inline).toBeVisible()
      await inline.fill(changed)
      await inline.press("Enter")
      await expect(page.locator("#editor-question-text")).toHaveValue(changed)
      await page.getByTestId("studio-undo").click()
      await expect(page.locator("#editor-question-text")).toHaveValue(original)
      await page.getByTestId("studio-redo").click()
      await expect(page.locator("#editor-question-text")).toHaveValue(changed)
      await save(id)
      await setMode("simple")
      await pickCard("quiz", "simple")
      await expect(page.locator("#editor-question-text")).toHaveValue(changed)
      await openEditor(id, "advanced")
      await pickCard("quiz", "advanced")
      await expect(title).toContainText(changed)
      await shot(`advanced-semantic-title-${locale}`)

      return {
        nativeHitTest: true,
        inlineEdit: true,
        sharedHistory: true,
        bothModes: true,
      }
    },
  )
  await check(
    "Advanced inspector style scope survives mode/save/reload and reset restores theme",
    async () => {
      await title.click()
      await expect(inspector).toHaveAttribute("data-selected-element", "title")
      const originalSize = await title.evaluate(
        (node) => getComputedStyle(node).fontSize,
      )
      await inspector.getByRole("tab").nth(1).click()
      await inspector.locator("select").first().selectOption("card")
      const size = inspector.locator('input[type="number"]').first()
      await size.fill("47")
      await size.press("Tab")
      await expect
        .poll(() => title.evaluate((node) => getComputedStyle(node).fontSize))
        .toBe("47px")
      const saved = await save(id)
      const [questionId] = saved.extras.questionIds
      assert(
        JSON.stringify(
          saved.extras.perQuestion[questionId].themeOverrides,
        ).includes('"fontSize":47'),
      )
      await setMode("simple")
      await pickCard("quiz", "simple")
      await setMode("advanced")
      await pickCard("quiz", "advanced")
      await expect
        .poll(() => title.evaluate((node) => getComputedStyle(node).fontSize))
        .toBe("47px")
      await openEditor(id, "advanced")
      await pickCard("quiz", "advanced")
      await title.click()
      await inspector.getByRole("tab").nth(1).click()
      await expect(
        inspector.locator('input[type="number"]').first(),
      ).toHaveValue("47")
      await shot(`advanced-inspector-style-${locale}`)
      await inspector.locator("button.studio-reset-element").click()
      await expect
        .poll(() => title.evaluate((node) => getComputedStyle(node).fontSize))
        .toBe(originalSize)
      await save(id)

      return {
        scope: "card",
        fontSize: 47,
        originalFontSize: originalSize,
        persisted: true,
        reset: true,
      }
    },
  )
}

async function forms() {
  const id = await copyGame("visual-forms")
  await openEditor(id)
  await chooseTheme(themeIds[0])
  for (const mode of ["simple", "advanced"]) {
    for (const kind of allKinds) {
      for (const [width, height] of [
        [320, 568],
        [768, 1024],
        [1180, 820],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height })
        await setMode(mode)
        const form = await pickCard(kind, mode)
        const fields = form
          .locator(
            'input:not([type="hidden"]):not([type="file"]),textarea,select',
          )
          .filter({ visible: true })
        await fields.first().scrollIntoViewIfNeeded()
        await settle()
        const result = await measureGeometry(page, { mode, kind })
        assertGeometry(result)
        const meta = {
          mode,
          kind,
          theme: themeIds[0],
          viewport: { width, height },
          activeFormVisible: true,
        }
        await shot(
          `form-top-${mode}-${themeIds[0]}-${kind}-${locale}-${engine}-${width}-${height}`,
          meta,
        )

        if (width === 320 && (kind === "quiz" || kind === "survey")) {
          await form.getByTestId("answer-text-0").scrollIntoViewIfNeeded()
          await shot(
            `form-answers-${mode}-${themeIds[0]}-${kind}-${locale}-${engine}-${width}-${height}`,
            meta,
          )

          if (mode === "simple") {
            await form
              .locator(
                ".studio-simple-fields > details.studio-simple-disclosure > summary",
              )
              .click()
            await form
              .locator(
                ".studio-simple-fields > details.studio-simple-disclosure",
              )
              .scrollIntoViewIfNeeded()
            await shot(
              `form-media-${mode}-${themeIds[0]}-${kind}-${locale}-${engine}-${width}-${height}`,
              meta,
            )
          }
        }
      }
    }
  }
  await check(
    "Form-focused visual evidence captures all11 actual active kinds in both editors",
    () => ({
      kinds: allKinds,
      modes: ["simple", "advanced"],
      widths: [320, 768, 1180, 1440],
    }),
  )
}

async function media() {
  const id = await copyGame("media-ui", (bundle) => {
    delete bundle.quizz.questions[0].media
  })
  await openEditor(id)
  await pickCard("quiz", "simple")
  let uploaded = undefined

  await check(
    "Simple native question image upload and answer media picker roundtrip",
    async () => {
      const form = page.getByTestId("simple-card-fields")
      await form
        .locator(
          ".studio-simple-fields > details.studio-simple-disclosure > summary",
        )
        .click()
      const uploadResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/media" &&
          response.request().method() === "POST",
      )
      await form
        .locator('input[type="file"][accept*="image/png"]')
        .setInputFiles({
          name: `studio-v5-${report.run}.png`,
          mimeType: "image/png",
          buffer: Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAEklEQVR4nGOo9X3/Hx9mGBkKAHk/rgFSu5LWAAAAAElFTkSuQmCC",
            "base64",
          ),
        })
      const response = await uploadResponse
      assert.equal(response.status(), 201)
      uploaded = await response.json()
      assert(uploaded.name && uploaded.url.startsWith("/media/"))
      createdMedia.push(uploaded.name)
      await expect(form.locator(`img[src="${uploaded.url}"]`)).toBeVisible()
      await expect
        .poll(() =>
          form
            .locator(`img[src="${uploaded.url}"]`)
            .evaluate((image) => image.complete && image.naturalWidth > 0),
        )
        .toBe(true)
      await page.getByTestId("answer-mode-0-image").click()
      await page.getByTestId("answer-pick-image-0").click()
      const dialog = page.getByRole("dialog")
      await expect(dialog).toBeVisible()
      await dialog.getByTitle(uploaded.name, { exact: true }).click()
      await expect(dialog).toBeHidden()
      await expect(page.getByTestId("answer-image-preview-0")).toHaveAttribute(
        "src",
        uploaded.url,
      )
      await page
        .getByTestId("answer-alt-input-0")
        .fill("Studio V5 uploaded answer")
      for (const mode of ["image", "both", "text", "both"]) {
        await page.getByTestId(`answer-mode-0-${mode}`).click()
        await expect(form.locator('[data-answer-index="0"]')).toHaveAttribute(
          "data-answer-display",
          mode,
        )
      }

      const stored = await save(id)
      const [questionId] = stored.extras.questionIds
      assert.equal(stored.quizz.questions[0].media.url, uploaded.url)
      assert.equal(stored.quizz.questions[0].media.type, "image")
      const visual = stored.extras.perQuestion[questionId].answerVisuals.find(
        (item) => item.answerIndex === 0,
      )
      assert.deepEqual(
        { display: visual.display, url: visual.url, alt: visual.alt },
        {
          display: "both",
          url: uploaded.url,
          alt: "Studio V5 uploaded answer",
        },
      )
      await openEditor(id, "advanced")
      await pickCard("quiz", "advanced")
      await expect(page.getByTestId("answer-image-preview-0")).toHaveAttribute(
        "src",
        uploaded.url,
      )
      await expect(page.getByTestId("answer-alt-input-0")).toHaveValue(
        "Studio V5 uploaded answer",
      )
      await setMode("simple")
      await pickCard("quiz", "simple")
      await shot(`media-upload-both-${locale}`)

      return {
        nativeUpload: true,
        picker: true,
        displayModes: ["text", "image", "both"],
        nativeMediaUrl: uploaded.url,
        savedAndReopened: true,
      }
    },
  )
  await check(
    "Shared answer add/remove and quiz correctness; survey suppresses correctness",
    async () => {
      await openEditor(id, "simple")
      await pickCard("quiz", "simple")
      const form = page.getByTestId("simple-card-fields")
      const answers = form.locator('[data-testid^="answer-text-"]')
      const count = await answers.count()
      const actions = form.locator(".studio-answer-list + div > button")
      await actions.first().click()
      await expect(answers).toHaveCount(count + 1)
      await answers.nth(count).fill("Temporary appended answer")
      await actions.last().click()
      await expect(answers).toHaveCount(count)
      const correct = form.locator(
        '[data-answer-index="1"] > div:first-child button[aria-pressed]',
      )
      await expect(correct).toHaveCount(1)
      await correct.click()
      await expect(correct).toHaveAttribute("aria-pressed", "true")
      const stored = await save(id)
      assert(stored.quizz.questions[0].solutions.includes(1))
      assert.equal(stored.quizz.questions[0].answers.length, count)
      await pickCard("survey", "simple")
      await expect(
        page
          .getByTestId("simple-card-fields")
          .locator(
            "[data-answer-index] > div:first-child button[aria-pressed]",
          ),
      ).toHaveCount(0)
      const survey = await save(id)
      assert.equal(survey.quizz.questions[1].playMode, "survey")
      assert.equal(survey.quizz.questions[1].solutions?.length || 0, 0)

      return {
        answerCountRestored: count,
        quizCorrectAnswer: 1,
        surveyCorrectnessHidden: true,
      }
    },
  )
}

function normalizedAuthoredShow(source) {
  const show = JSON.parse(source)
  const keys = new Map(
    show.cards.map((card, index) => [card.key, `card-${index}`]),
  )
  const normalize = (value) => {
    if (typeof value === "string") {
      return keys.get(value) || value
    }

    if (Array.isArray(value)) {
      return value.map(normalize)
    }

    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, normalize(item)]),
      )
    }

    return value
  }

  return normalize(show)
}
async function files() {
  const id = await copyGame("file-roundtrip")
  await openEditor(id)
  await pickCard("quiz", "simple")
  const text = `V5 file roundtrip ${locale}`
  await page.locator("#editor-question-text").fill(text)
  await page.locator('input[name="subject"]').fill(`V5 exported ${locale}`)
  await save(id)
  const nativeBefore = await readGame(id)
  const authoredBefore = normalizedAuthoredShow(
    (await json(`/api/extensions/studio-games/${id}`)).authoredShowJson,
  )
  const labels = JSON.parse(
    await fs.readFile(
      path.join(repo, "extensions/src/site/locales", `${locale}.json`),
      "utf8",
    ),
  )

  for (const format of [
    { label: "Enhanced bundle", suffix: ".bundle.json" },
    { label: "TADAZZ JSON", suffix: ".tada.json" },
    { label: "Excel workbook", suffix: ".xlsx" },
  ]) {
    await check(
      `Library UI export/import ${format.label} preserves authored show in both editors`,
      async () => {
        await page.goto(`${origin}/studio/games?lng=${locale}`, {
          waitUntil: "domcontentloaded",
        })
        const card = page.locator(`article[data-game-id="${id}"]`)
        await expect(card).toBeVisible({ timeout: 30000 })

        if (args.get("library-settle") === "true") {
          await page.waitForLoadState("networkidle", { timeout: 30000 })
        }

        await card.locator(".site-game-heading button").click()
        await page
          .getByRole("menuitem", { name: labels.Export, exact: true })
          .click()
        const downloaded = page.waitForEvent("download")
        await page
          .getByRole("menuitem", { name: labels[format.label], exact: true })
          .click()
        const download = await downloaded
        assert(download.suggestedFilename().endsWith(format.suffix))
        const downloadedFile = path.join(
          out,
          `roundtrip-${locale}${format.suffix}`,
        )
        await download.saveAs(downloadedFile)
        const bytes = await fs.readFile(downloadedFile)
        assert(bytes.length > 100)
        await page.goto(`${origin}/studio/create?import=1&lng=${locale}`, {
          waitUntil: "domcontentloaded",
        })
        await page
          .locator('input[type="file"][accept=".json,.xlsx,.tadazz"]')
          .setInputFiles(downloadedFile)
        await expect(page.getByTestId("show-import-dialog")).toBeVisible()
        await expect(page.getByTestId("show-import-errors")).toHaveCount(0)
        await expect(page.getByTestId("show-import-commit")).toBeEnabled()
        const response = page.waitForResponse(
          (r) =>
            new URL(r.url()).pathname === "/api/extensions/import" &&
            r.request().method() === "POST",
        )
        await page.getByTestId("show-import-commit").click()
        const importedResponse = await response
        assert.equal(importedResponse.status(), 201)
        // The successful native import navigates immediately. Its HTTP body may
        // be released by the browser during navigation; the actual destination
        // identifies the imported game, whose authoritative content is read below.
        await page.waitForURL(/\/manager\/quizz\/[^/?#]+(?:\?[^#]*)?$/u)
        const importedId = new URL(page.url()).pathname.split("/").at(-1)
        assert(importedId && importedId !== id && !seedIds.includes(importedId))
        createdIds.push(importedId)
        const nativeAfter = await readGame(importedId)

        if (format.label === "Enhanced bundle") {
          assert.deepEqual(
            nativeAfter.quizz.questions,
            nativeBefore.quizz.questions,
          )
        }

        const authoredAfter = normalizedAuthoredShow(
          (await json(`/api/extensions/studio-games/${importedId}`))
            .authoredShowJson,
        )
        assert.deepEqual(authoredAfter, authoredBefore)
        for (const mode of ["simple", "advanced"]) {
          await openEditor(importedId, mode)
          await pickCard("quiz", mode)
          await expect(page.locator("#editor-question-text")).toHaveValue(text)
          await shot(`imported-${format.suffix}-${mode}-${locale}`, {
            format: format.label,
            mode,
          })
        }

        return {
          bytes: bytes.length,
          sha256: hash(bytes),
          questions: nativeAfter.quizz.questions.length,
          cards: authoredAfter.cards.length,
          distinctImportedGame: true,
        }
      },
    )
  }
}

const geometryKey = (item) =>
  [
    item.engine,
    item.locale,
    item.theme,
    item.mode,
    item.kind,
    item.width,
    item.height,
    item.orientation,
  ].join("|")
async function loadGeometryResume() {
  const completed = new Set()
  const previews = new Set()

  if (!args.has("resume-report")) {
    return { completed, previews }
  }

  const priorPath = path.resolve(args.get("resume-report"))
  const raw = await fs.readFile(priorPath)
  const prior = JSON.parse(raw.toString())
  assert.equal(prior.sourceCommit, report.sourceCommit)
  assert.equal(prior.candidateIndexSha256, report.candidateIndexSha256)
  assert.equal(prior.engine, engine)
  assert.equal(prior.locale, locale)
  for (const item of prior.matrix.filter((entry) => entry.passed)) {
    const key = geometryKey(item)
    assert(
      !completed.has(key),
      "Resume report must not contain duplicate geometry keys",
    )
    completed.add(key)
    report.matrix.push({
      ...item,
      evidenceSource: priorPath,
      harnessSha256: item.harnessSha256 || prior.harnessSha256,
    })
  }
  for (const priorCheck of prior.checks.filter(
    (entry) => entry.passed && entry.name.startsWith("Real paused preview "),
  )) {
    previews.add(priorCheck.name)
    report.checks.push({
      ...priorCheck,
      reusedFrom: priorPath,
      harnessSha256: prior.harnessSha256,
    })
  }
  for (const screenshot of prior.screenshots) {
    const original = path.join(path.dirname(priorPath), screenshot.file)
    const bytes = await fs.readFile(original)
    assert.equal(hash(bytes), screenshot.sha256)
    const file = `reused-${screenshot.file}`
    await fs.writeFile(path.join(out, file), bytes)
    report.screenshots.push({ ...screenshot, file, reusedFrom: priorPath })
  }
  report.reusedEvidence = {
    report: priorPath,
    reportSha256: hash(raw),
    harnessSha256: prior.harnessSha256,
    cases: completed.size,
    previews: previews.size,
    priorFailuresRetained: prior.matrix.filter((entry) => !entry.passed).length,
  }

  return { completed, previews }
}

async function geometry() {
  const { completed, previews } = await loadGeometryResume()
  const id = await copyGame("geometry")
  await openEditor(id)
  const themes = args.has("themes") ? args.get("themes").split(",") : themeIds
  for (const theme of themes) {
    if (
      report.matrix.filter((item) => item.theme === theme).length ===
      2 * kinds.length * viewports.length
    ) {
      continue
    }

    await page.setViewportSize({ width: 1440, height: 900 })
    await setMode("simple", true)
    await chooseTheme(theme)
    for (const mode of ["simple", "advanced"]) {
      await setMode(mode, true)
      for (const kind of kinds) {
        if (
          viewports.every((viewport) =>
            completed.has(
              geometryKey({ engine, locale, theme, mode, kind, ...viewport }),
            ),
          )
        ) {
          continue
        }

        await page.setViewportSize({ width: 1440, height: 900 })
        await pickCard(kind, mode, true)
        const previewName = `Real paused preview ${theme} ${mode} ${kind}`

        if (!previews.has(previewName)) {
          await check(previewName, () => verifyRenderer(mode, theme, kind))
        }

        for (const v of viewports) {
          if (
            completed.has(
              geometryKey({ engine, locale, theme, mode, kind, ...v }),
            )
          ) {
            continue
          }

          const started = performance.now()
          await page.setViewportSize({ width: v.width, height: v.height })

          if (mode === "advanced") {
            await openPanel("edit", settleLayout)
          } else {
            await settleLayout()
          }

          const layoutSettled = performance.now()
          const result = await measureGeometry(page, { mode, kind })
          const item = {
            harnessSha256: report.harnessSha256,
            readiness:
              "matching viewport, committed ResizeObserver mode, three stable essential DOM rectangles",
            layoutMs: layoutSettled - started,
            measurementMs: performance.now() - layoutSettled,
            theme,
            mode,
            kind,
            ...v,
            engine,
            locale,
            passed: result.problems.length === 0,
            fieldCount: result.fieldCount,
            criticalReachabilityChecks: result.reachability.length,
            allCriticalFieldsReachable: result.reachability.every(
              (field) => field.usable,
            ),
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
              [
                mode,
                theme,
                kind,
                locale,
                engine,
                v.orientation,
                v.width,
                v.height,
              ].join("-"),
              {
                theme,
                mode,
                kind,
                locale,
                engine,
                ...v,
                representativeTheme: true,
              },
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
      assert.equal(
        new Set(report.matrix.map(geometryKey)).size,
        themes.length * 2 * kinds.length * viewports.length,
        "Coverage counts distinct case keys only",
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
async function profile() {
  const id = await copyGame("resize-profile")
  const timings = []
  await openEditor(id)

  for (const mode of ["simple", "advanced"]) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setMode(mode)
    await pickCard("quiz", mode)
    for (const width of [320, 1180, 1440, 820, 320, 1180, 1440, 820]) {
      const a = performance.now()
      await page.setViewportSize({ width, height: 820 })
      const b = performance.now()
      await settleLayout()
      const c = performance.now()

      if (mode === "advanced") {
        await openPanel("edit", settleLayout)
      }

      const d = performance.now()
      const result = await measureGeometry(page, { mode, kind: "quiz" })
      const e = performance.now()
      assertGeometry(result)
      const timing = {
        mode,
        width,
        resizeMs: b - a,
        settleMs: c - b,
        panelMs: d - c,
        measureMs: e - d,
        totalMs: e - a,
      }
      timings.push(timing)
      console.log(`PROFILE ${JSON.stringify(timing)}`)
    }
  }
  await check(
    "Resize timing diagnostic; full geometry assertions retained",
    () => ({ timings }),
  )
}

async function embedded() {
  const id = await copyGame("embedded")
  const hostPage = await context.newPage()
  await hostPage.setViewportSize({ width: 1440, height: 1000 })
  await hostPage.goto(`${origin}/studio/games?lng=${locale}`, {
    waitUntil: "domcontentloaded",
  })

  try {
    for (const width of [320, 600, 820]) {
      const height = width === 320 ? 568 : 820
      await hostPage.setContent(
        `<!doctype html><html><head><title>Studio V5 same-origin embedded QA</title></head><body style="margin:0;background:#e5e7eb;padding:20px"><iframe title="Embedded Studio editor" style="display:block;border:0;width:${width}px;height:${height}px" src="${origin}/manager/quizz/${id}?lng=${locale}"></iframe></body></html>`,
      )
      const element = await hostPage.locator("iframe").elementHandle()
      const frame = await element.contentFrame()
      assert(frame, "Embedded native editor frame mounted")
      await expect(frame.getByTestId("editor-save-btn")).toBeVisible({
        timeout: 30000,
      })

      for (const mode of ["simple", "advanced"]) {
        await check(
          `${mode} embedded ${width}px form and primary actions remain reachable`,
          async () => {
            await frame.getByTestId(`studio-mode-${mode}`).click()

            if (mode === "simple") {
              const card = frame
                .locator('[data-testid="simple-card"][data-screen-kind="quiz"]')
                .first()
              const open = card.getByTestId("simple-card-open")

              if ((await open.getAttribute("aria-expanded")) !== "true") {
                await open.click()
              }

              await expect(card.getByTestId("simple-card-fields")).toBeVisible()
            } else {
              await expect(frame.getByTestId("editor-workspace")).toBeVisible()
              await frame.evaluate(
                () =>
                  new Promise((resolve) => {
                    requestAnimationFrame(() => requestAnimationFrame(resolve))
                  }),
              )
              const panel = frame.getByTestId("editor-panel-edit")

              if (!(await panel.isVisible())) {
                await frame.getByTestId("editor-panel-toggle-edit").click()
              }

              await expect(panel).toBeVisible()
            }

            await frame.evaluate(async () => {
              await document.fonts.ready
              await new Promise((resolve) => {
                requestAnimationFrame(() => requestAnimationFrame(resolve))
              })
            })
            const measured = await measureGeometry(frame, {
              mode,
              kind: "quiz",
            })
            assert.equal(measured.viewport.width, width)
            assertGeometry(measured)
            const reachable = await scrollAllFields(
              frame,
              mode === "simple"
                ? '[data-testid="simple-card-fields"]'
                : '[data-testid="editor-panel-edit"]',
            )
            const filename = `embedded-${mode}-${locale}-${engine}-${width}-${height}.png`
            await hostPage.screenshot({ path: path.join(out, filename) })
            const bytes = await fs.readFile(path.join(out, filename))
            report.screenshots.push({
              file: filename,
              sha256: hash(bytes),
              bytes: bytes.length,
              mode,
              viewport: { width, height },
              outerViewport: hostPage.viewportSize(),
              embedded: true,
            })

            return {
              innerWidth: width,
              outerWidth: 1440,
              reachable,
              sameOriginNativeIframe: true,
              physicalWebView: false,
            }
          },
        )
      }
    }
  } finally {
    await hostPage.close()
  }
}

async function pointer() {
  const id = await copyGame("native-pointer")
  await openEditor(id, "advanced")
  report.pointerDiagnostics = []
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 320, height: 568 },
    { width: 1180, height: 820 },
  ]) {
    await page.setViewportSize(viewport)
    for (const kind of allKinds) {
      await check(
        `Actual pointer selects ${kind} at ${viewport.width}`,
        async () => {
          await openPanel("timeline")
          const question = kind === "quiz" || kind === "survey"
          const target = question
            ? page.getByTestId(
                `editor-question-card-${kind === "quiz" ? 0 : 1}`,
              )
            : page
                .getByTestId("editor-scene-card")
                .filter({
                  has: page.locator(`[data-studio-theme-thumbnail="${kind}"]`),
                })
                .first()
                .getByTestId("editor-scene-select")
          await target.scrollIntoViewIfNeeded()
          await settleLayout()
          const detail = await target.evaluate((node) => {
            const r = node.getBoundingClientRect()
            const x = Math.max(
              0,
              Math.min(innerWidth - 1, (r.left + r.right) / 2),
            )
            const y = Math.max(
              0,
              Math.min(innerHeight - 1, (r.top + r.bottom) / 2),
            )
            const describe = (n) =>
              n
                ? {
                    tag: n.tagName,
                    testid: n.getAttribute("data-testid"),
                    className: String(n.className),
                    role: n.getAttribute("role"),
                  }
                : null
            const hit = document.elementFromPoint(x, y)
            const ancestors = []
            for (let p = node.parentElement; p; p = p.parentElement) {
              const css = getComputedStyle(p)

              if (
                /(auto|scroll|hidden|clip)/.test(
                  css.overflow + css.overflowX + css.overflowY,
                )
              ) {
                const bounds = p.getBoundingClientRect()
                ancestors.push({
                  ...describe(p),
                  overflow: css.overflow,
                  overflowX: css.overflowX,
                  overflowY: css.overflowY,
                  scrollTop: p.scrollTop,
                  scrollLeft: p.scrollLeft,
                  clientHeight: p.clientHeight,
                  scrollHeight: p.scrollHeight,
                  rect: {
                    x: bounds.x,
                    y: bounds.y,
                    width: bounds.width,
                    height: bounds.height,
                  },
                })
              }
            }

            return {
              target: describe(node),
              hit: describe(hit),
              hitIsTargetOrDescendant: hit === node || node.contains(hit),
              point: { x, y },
              rect: { x: r.x, y: r.y, width: r.width, height: r.height },
              viewport: { width: innerWidth, height: innerHeight },
              ancestors,
            }
          })
          report.pointerDiagnostics.push({ kind, viewport, ...detail })
          await write()

          if (kind === "closing") {
            await shot(
              `pointer-before-closing-${engine}-${locale}-${viewport.width}`,
              { pointerDiagnostic: true, kind },
            )
          }

          assert(
            detail.hitIsTargetOrDescendant,
            `Visible card center is covered by ${JSON.stringify(detail.hit)}`,
          )
          await target.click()
          await expect(target).toHaveAttribute(
            question ? "data-editor-selected" : "aria-pressed",
            "true",
          )
          await closePanel("timeline")
          await openPanel("edit")
          await expect(page.getByTestId("editor-panel-edit")).toBeVisible()
          await closePanel("edit")

          return { selected: true, actualMouseClick: true, pointer: detail }
        },
      )
    }
  }
}

async function focus() {
  const id = await copyGame("delete-focus-diagnostic")
  await page.setViewportSize({ width: 1440, height: 900 })
  await openEditor(id, "simple")
  for (const kind of [
    "survey",
    "survey",
    "survey",
    ...allKinds.filter((k) => !["quiz", "survey"].includes(k)),
  ]) {
    await selectAddKind(kind)
    const count = await page.getByTestId("simple-card").count()
    await page.getByTestId("studio-add-card-btn").click()
    await expect(page.getByTestId("simple-card")).toHaveCount(count + 1)
    await nameCurrent(`Focus fixture ${kind} ${count}`)
  }
  await save(id)
  report.focusDiagnostics = []
  for (let cycle = 0; cycle < 3; cycle += 1) {
    await check(
      `Delete Cancel, Escape and Confirm focus trace cycle ${cycle}`,
      async () => {
        await save(id)
        const card = await pickCard("quiz", "simple")
        const count = await page.getByTestId("simple-card").count()
        const autosaveAck = page
          .waitForResponse(
            (response) =>
              new URL(response.url()).pathname ===
                `/api/extensions/quizzes/${id}` &&
              response.request().method() === "PUT",
            { timeout: 15000 },
          )
          .then(
            (response) => ({ status: response.status(), at: Date.now() }),
            (error) => ({ failure: scrub(error) }),
          )
        await card.getByTestId("simple-card-duplicate").click()
        await expect(page.getByTestId("simple-card")).toHaveCount(count + 1)
        await page.getByTestId("studio-undo").click()
        await expect(page.getByTestId("simple-card")).toHaveCount(count)
        await page.getByTestId("studio-redo").click()
        await expect(page.getByTestId("simple-card")).toHaveCount(count + 1)
        const selected = page.locator(
          '[data-testid="simple-card"][data-expanded="true"]',
        )
        const selectedId = await selected.getAttribute("data-screen-id")
        await page.evaluate(() => {
          const history = []
          const describe = (node) => ({
            at: performance.now(),
            tag: node?.tagName,
            testid: node?.getAttribute?.("data-testid"),
            connected: node?.isConnected,
            cardId: node
              ?.closest?.("[data-screen-id]")
              ?.getAttribute("data-screen-id"),
          })
          const onFocus = (event) =>
            history.push({
              event: event.type,
              ...describe(event.target),
              related: describe(event.relatedTarget),
            })
          document.addEventListener("focusin", onFocus)
          document.addEventListener("focusout", onFocus)
          const frames = []
          let active = true
          const frame = (time) => {
            frames.push(time)

            if (active) {
              requestAnimationFrame(frame)
            }
          }
          requestAnimationFrame(frame)
          window.__v5FocusObservation = {
            history,
            frames,
            finish() {
              active = false
              document.removeEventListener("focusin", onFocus)
              document.removeEventListener("focusout", onFocus)

              return {
                history,
                frames,
                active: describe(document.activeElement),
              }
            },
          }
        })
        let observation = undefined
        let phase = "cancel"
        let acknowledgement = undefined

        try {
          await selected.getByTestId("simple-card-delete").click()
          const dialog = page.getByRole("alertdialog")
          await expect(dialog).toBeVisible()
          await dialog.getByRole("button").first().click()
          await expect(dialog).toBeHidden()
          await expect(selected.getByTestId("simple-card-delete")).toBeFocused()
          phase = "escape"
          await selected.getByTestId("simple-card-delete").press("Enter")
          await expect(dialog).toBeVisible()
          await page.keyboard.press("Escape")
          await expect(dialog).toBeHidden()
          await expect(selected.getByTestId("simple-card-delete")).toBeFocused()
          phase = "focus-through-autosave"
          acknowledgement = await autosaveAck
          assert.equal(
            acknowledgement.status,
            200,
            JSON.stringify(acknowledgement),
          )
          await settle()
          await expect(selected.getByTestId("simple-card-delete")).toBeFocused()
          phase = "cancel-and-escape-survived-save"
        } finally {
          observation = await page.evaluate(() =>
            window.__v5FocusObservation.finish(),
          )
          report.focusDiagnostics.push({
            cycle,
            phase,
            acknowledgement,
            selectedId,
            expandedId: await selected.getAttribute("data-screen-id"),
            ...observation,
          })
          await write()
        }

        const deletionAck = page
          .waitForResponse(
            (response) =>
              new URL(response.url()).pathname ===
                `/api/extensions/quizzes/${id}` &&
              response.request().method() === "PUT",
            { timeout: 15000 },
          )
          .then(
            (response) => ({ status: response.status(), at: Date.now() }),
            (error) => ({ failure: scrub(error) }),
          )
        await selected.getByTestId("simple-card-delete").click()
        await page.getByTestId("simple-card-delete-confirm").click()
        await expect(page.getByTestId("simple-card")).toHaveCount(count)
        const survivingHeader = page
          .locator('[data-testid="simple-card"][data-expanded="true"]')
          .getByTestId("simple-card-open")
        await expect(survivingHeader).toBeFocused()
        const deletionAcknowledgement = await deletionAck
        assert.equal(
          deletionAcknowledgement.status,
          200,
          JSON.stringify(deletionAcknowledgement),
        )
        await settle()
        await expect(survivingHeader).toBeFocused()

        return {
          selectedId,
          acknowledgement,
          deletionAcknowledgement,
          focusSurvivedBothAutosaves: true,
          frameCount: observation.frames.length,
          focusEvents: observation.history.length,
        }
      },
    )
  }
}

async function keyboard() {
  const id = await copyGame("advanced-native-keyboard")
  await page.setViewportSize({ width: 1180, height: 820 })
  await openEditor(id, "advanced")
  for (const [index, key] of [
    [1, "Enter"],
    [0, "Space"],
    [1, "Space"],
    [0, "Enter"],
  ]) {
    await check(
      `Advanced native question selection ${index} with ${key}`,
      async () => {
        await openPanel("timeline")
        const card = page.getByTestId(`editor-question-card-${index}`)
        const control = card.getByTestId("editor-question-select")
        await expect(control).toHaveCount(1)
        assert.equal(await control.evaluate((node) => node.tagName), "BUTTON")
        await control.focus()
        await expect(control).toBeFocused()
        await control.press(key)
        await expect(control).toHaveAttribute("aria-pressed", "true")
        await expect(card).toHaveAttribute("data-editor-selected", "true")
        assert.equal(
          await control.locator("button,input,textarea,select").count(),
          0,
        )

        return {
          nativeButton: true,
          selectedIndex: index,
          key,
          nestedControls: false,
        }
      },
    )
  }

  await check(
    "Advanced question child actions remain independent native controls",
    async () => {
      await openPanel("timeline")
      const cards = page.locator('[data-testid^="editor-question-card-"]')
      const initialCount = await cards.count()
      const card = page.getByTestId("editor-question-card-0")
      await card.getByTestId("editor-question-select").focus()
      await page.keyboard.press("Enter")
      await expect(card).toHaveAttribute("data-editor-selected", "true")
      const duplicate = card
        .locator('button:not([data-testid="editor-question-select"])')
        .first()
      await duplicate.scrollIntoViewIfNeeded()
      const receivesPointer = await duplicate.evaluate((node) => {
        const r = node.getBoundingClientRect()
        const hit = document.elementFromPoint(
          (r.left + r.right) / 2,
          (r.top + r.bottom) / 2,
        )

        return hit === node || node.contains(hit)
      })
      assert(
        receivesPointer,
        "Duplicate action is above the card selection hit area",
      )
      await duplicate.click()
      await expect(cards).toHaveCount(initialCount + 1)
      const selected = page.locator(
        '[data-testid^="editor-question-card-"][data-editor-selected="true"]',
      )
      const remove = selected
        .locator('button:not([data-testid="editor-question-select"])')
        .last()
      await remove.focus()
      await page.keyboard.press("Enter")
      const dialog = page.getByRole("alertdialog")
      await expect(dialog).toBeVisible()
      await dialog.getByRole("button").first().click()
      await expect(dialog).toBeHidden()
      await expect(cards).toHaveCount(initialCount + 1)
      await remove.focus()
      await page.keyboard.press("Enter")
      await expect(dialog).toBeVisible()
      await dialog.getByRole("button").last().focus()
      await page.keyboard.press("Enter")
      await expect(dialog).toBeHidden()
      await expect(cards).toHaveCount(initialCount)
      await save(id)

      return {
        nativeDuplicateHit: true,
        keyboardDelete: true,
        cancelPreserved: true,
        confirmationRemovedOnlyClone: true,
      }
    },
  )
}

async function shortGestures(mode, viewport) {
  const shell = page.locator(".native-editor-shell.studio-next")
  const fields =
    mode === "simple"
      ? '[data-testid="simple-card-fields"]'
      : '[data-testid="editor-panel-edit"]'
  const startControl =
    mode === "simple"
      ? page.getByTestId("editor-save-btn")
      : page.getByTestId("editor-panel-close-edit")
  await startControl.focus()
  await shell.evaluate((node) => {
    node.scrollTop = 0
  })

  if (mode === "advanced") {
    await page
      .getByTestId("editor-panel-edit")
      .locator(".editor-workspace-panel-body")
      .evaluate((node) => {
        node.scrollTop = 0
      })
  }

  const initial = await shell.evaluate((node) => ({
    top: node.scrollTop,
    overflowY: getComputedStyle(node).overflowY,
    headerTop: document
      .querySelector("[data-testid=studio-header]")
      .getBoundingClientRect().top,
  }))
  assert(
    ["auto", "scroll"].includes(initial.overflowY),
    "Short-height shell must be user scrollable",
  )
  await page.mouse.move(viewport.width / 2, viewport.height - 10)
  const wheelTrace = []
  const scrollState = () =>
    page.evaluate(() => ({
      outer: document.querySelector(".native-editor-shell.studio-next")
        .scrollTop,
      inner:
        document.querySelector(
          '[data-testid="editor-panel-edit"] .editor-workspace-panel-body',
        )?.scrollTop || 0,
    }))
  for (let gesture = 0; gesture < 4; gesture += 1) {
    const prior = await scrollState()
    await page.mouse.wheel(0, viewport.height * 2)
    await expect
      .poll(async () => {
        const next = await scrollState()

        return next.outer + next.inner
      })
      .toBeGreaterThan(prior.outer + prior.inner)
    const next = await scrollState()
    wheelTrace.push({ gesture, prior, next })

    if (next.outer > 0) {
      break
    }
  }
  const afterWheel = await shell.evaluate((node) => node.scrollTop)
  assert(
    afterWheel > 0,
    "Wheel chains from panel boundary into the surrounding shell",
  )
  await startControl.focus()
  await shell.evaluate((node) => {
    node.scrollTop = 0
  })

  if (mode === "advanced") {
    await page
      .getByTestId("editor-panel-edit")
      .locator(".editor-workspace-panel-body")
      .evaluate((node) => {
        node.scrollTop = 0
      })
  }

  let focused = undefined
  let tabCount = 0

  while (tabCount < 100) {
    await page.keyboard.press("Tab")
    tabCount += 1
    focused = await page.evaluate((selector) => {
      const node = document.activeElement

      if (
        !(node instanceof HTMLElement) ||
        !node.closest(selector) ||
        !["INPUT", "TEXTAREA", "SELECT"].includes(node.tagName)
      ) {
        return null
      }

      const r = node.getBoundingClientRect()
      const hit = document.elementFromPoint(
        (r.left + r.right) / 2,
        (r.top + r.bottom) / 2,
      )

      return {
        testid: node.getAttribute("data-testid"),
        name: node.getAttribute("name"),
        top: r.top,
        bottom: r.bottom,
        viewportHeight: innerHeight,
        receivesPointer: hit === node || node.contains(hit),
      }
    }, fields)

    if (focused) {
      break
    }
  }

  assert(focused, "Native Tab must reach a real card field")
  const immediateFocusGeometry = focused
  // Native WebKit focus scrolling can commit after the key acknowledgement.
  // Observe that natural reveal; never synthesize a scroll for this assertion.
  await expect
    .poll(
      async () => {
        focused = await page.evaluate(() => {
          const node = document.activeElement

          if (!(node instanceof HTMLElement)) {
            return null
          }

          const r = node.getBoundingClientRect()
          const hit = document.elementFromPoint(
            (r.left + r.right) / 2,
            (r.top + r.bottom) / 2,
          )

          return {
            testid: node.getAttribute("data-testid"),
            name: node.getAttribute("name"),
            top: r.top,
            bottom: r.bottom,
            viewportHeight: innerHeight,
            receivesPointer: hit === node || node.contains(hit),
          }
        })

        return Boolean(
          focused &&
          focused.testid === immediateFocusGeometry.testid &&
          focused.name === immediateFocusGeometry.name &&
          focused.top >= -1 &&
          focused.bottom <= viewport.height + 1 &&
          focused.receivesPointer,
        )
      },
      { message: JSON.stringify(immediateFocusGeometry), timeout: 5000 },
    )
    .toBe(true)

  return {
    initial,
    afterWheel,
    wheelTrace,
    nativeWheel: true,
    nativeTab: true,
    immediateFocusGeometry,
    tabCount,
    focused,
  }
}

async function short() {
  const id = await copyGame("short-landscape")
  await openEditor(id)
  for (const mode of (args.get("short-modes") || "simple,advanced").split(
    ",",
  )) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await setMode(mode)
    await pickCard("quiz", mode)
    for (const viewport of [
      { width: 320, height: 240 },
      { width: 375, height: 240 },
      { width: 600, height: 372 },
    ].filter((value) => widths.includes(value.width))) {
      await check(
        `${mode} short landscape ${viewport.width}x${viewport.height} all fields and primary actions reachable`,
        async () => {
          await page.setViewportSize(viewport)
          await settleLayout()

          if (mode === "advanced") {
            await openPanel("edit", settleLayout)
          }

          const gestures = await shortGestures(mode, viewport)
          report.shortGestureDiagnostics ||= []
          report.shortGestureDiagnostics.push({ mode, viewport, ...gestures })
          await write()
          const measurement = await measureGeometry(page, {
            mode,
            kind: "quiz",
          })
          const layout = await page.evaluate(() => {
            const selectors = [
              "[data-testid=studio-header]",
              ".studio-next-main-row",
              ".studio-simple-toolbar",
              "[data-testid=editor-workspace]",
              "[data-testid=editor-panel-edit]",
              ".editor-workspace-panel-body",
              "[data-testid=simple-editor]",
              "[data-testid=simple-card-fields]",
              "[data-testid=studio-card-type-select]",
            ]
            const rect = (node) => {
              const r = node.getBoundingClientRect()
              const style = getComputedStyle(node)

              return {
                tag: node.tagName,
                className: String(node.className),
                top: r.top,
                bottom: r.bottom,
                left: r.left,
                right: r.right,
                width: r.width,
                height: r.height,
                clientHeight: node.clientHeight,
                scrollHeight: node.scrollHeight,
                scrollTop: node.scrollTop,
                overflow: style.overflow,
                position: style.position,
              }
            }

            return selectors.map((selector) => ({
              selector,
              nodes: Array.from(document.querySelectorAll(selector)).map(rect),
            }))
          })
          report.shortDiagnostics ||= []
          report.shortDiagnostics.push({ mode, viewport, measurement, layout })
          await write()
          assertGeometry(measurement)
          const fieldCount = await scrollAllFields(
            page,
            mode === "simple"
              ? '[data-testid="simple-card-fields"]'
              : '[data-testid="editor-panel-edit"]',
          )
          const primary = []
          for (const testid of [
            "editor-save-btn",
            "editor-exit-btn",
            "studio-mode-simple",
            "studio-mode-advanced",
          ]) {
            const control = page.getByTestId(testid)
            await control.scrollIntoViewIfNeeded()
            const measured = await control.evaluate((node) => {
              const r = node.getBoundingClientRect()
              const hit = document.elementFromPoint(
                (r.left + r.right) / 2,
                (r.top + r.bottom) / 2,
              )

              return {
                top: r.top,
                bottom: r.bottom,
                left: r.left,
                right: r.right,
                viewportHeight: innerHeight,
                hit: hit?.getAttribute("data-testid") || hit?.tagName,
                receivesPointer: hit === node || node.contains(hit),
              }
            })
            assert(
              measured.top >= -1 &&
                measured.bottom <= viewport.height + 1 &&
                measured.receivesPointer,
              JSON.stringify({ testid, ...measured }),
            )
            primary.push({ testid, ...measured })
          }
          await shot(
            `short-${mode}-${engine}-${locale}-${viewport.width}-${viewport.height}`,
            { shortLandscape: true, mode },
          )

          return { fieldCount, primary, viewport }
        },
      )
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

  if (prototypeCss) {
    await context.addInitScript(
      ({ css, expectedOrigin }) => {
        document.addEventListener(
          "DOMContentLoaded",
          () => {
            if (location.origin !== expectedOrigin) {
              return
            }

            const style = document.createElement("style")
            style.dataset.v5DiagnosticPrototype = "true"
            style.textContent = css
            document.head.append(style)
          },
          { once: true },
        )
      },
      { css: prototypeCss, expectedOrigin: origin },
    )
  }

  page = await context.newPage()
  page.setDefaultTimeout(15000)

  if (args.get("lifecycle") === "true") {
    report.navigationLifecycle = []
    report.previewTransport = []
    const observed = (request) => {
      const u = new URL(request.url())

      return (
        u.origin === origin &&
        (u.pathname.startsWith("/api/extensions/preview/") ||
          u.protocol === "blob:" ||
          request.isNavigationRequest())
      )
    }
    const describeRequest = (request) => {
      let frameUrl = null

      try {
        frameUrl = request.frame().url()
      } catch {
        /* A finished frame can be unavailable. */
      }

      return {
        at: new Date().toISOString(),
        path: new URL(request.url()).pathname,
        resourceType: request.resourceType(),
        navigation: request.isNavigationRequest(),
        frameUrl,
        documentUrl: page.url(),
        group: report.activeGroup,
        phase: report.diagnosticPhase,
      }
    }
    page.on("framenavigated", (frame) =>
      report.navigationLifecycle.push({
        at: new Date().toISOString(),
        url: frame.url(),
        main: frame === page.mainFrame(),
        group: report.activeGroup,
        phase: report.diagnosticPhase,
      }),
    )
    page.on("request", (request) => {
      if (observed(request)) {
        report.previewTransport.push({
          event: "request",
          ...describeRequest(request),
        })
      }
    })
    page.on("requestfinished", (request) => {
      if (observed(request)) {
        report.previewTransport.push({
          event: "finished",
          ...describeRequest(request),
        })
      }
    })
    page.on("requestfailed", (request) => {
      if (observed(request)) {
        report.previewTransport.push({
          event: "failed",
          ...describeRequest(request),
          failure: request.failure()?.errorText,
        })
      }
    })
    page.on("response", (response) => {
      if (observed(response.request())) {
        report.previewTransport.push({
          event: "response",
          status: response.status(),
          ...describeRequest(response.request()),
        })
      }
    })
  }

  report.libraryDeparture =
    args.get("library-settle") === "true"
      ? "diagnostic network-settled departure; not acceptance of fast navigation"
      : "normal departure after visible library and account"

  page.on("pageerror", (e) =>
    report.errors.push({
      type: "pageerror",
      at: new Date().toISOString(),
      documentUrl: page.url(),
      group: report.activeGroup,
      message: scrub(e),
    }),
  )
  page.on("requestfailed", (request) => {
    const url = new URL(request.url())

    if (url.origin === origin) {
      report.failedRequests.push({
        at: new Date().toISOString(),
        path: url.pathname,
        method: request.method(),
        navigation: request.isNavigationRequest(),
        error: request.failure()?.errorText,
        group: report.activeGroup,
      })
    }
  })
  page.on("request", (request) => {
    const url = new URL(request.url())

    if (url.origin === origin && url.pathname === "/api/accounts/me") {
      const headers = request.headers()
      report.accountTransport.push({
        at: new Date().toISOString(),
        event: "request",
        documentUrl: page.url(),
        originHeader: headers.origin,
        authorizationPresent: Boolean(headers.authorization),
        cookiePresent: Boolean(headers.cookie),
      })
    }
  })
  page.on("response", (r) => {
    const u = new URL(r.url())

    if (u.origin === origin && u.pathname === "/api/accounts/me") {
      report.accountTransport.push({
        at: new Date().toISOString(),
        event: "response",
        status: r.status(),
        documentUrl: page.url(),
      })
    }

    if (
      u.origin === origin &&
      r.status() >= 400 &&
      !u.pathname.endsWith("/favicon.ico")
    ) {
      report.errors.push({ type: "http", path: u.pathname, status: r.status() })
    }
  })
  const guardPattern =
    args.get("intercept-local") === "true"
      ? "**/*"
      : (url) => url.origin !== origin
  report.networkGuard =
    args.get("intercept-local") === "true"
      ? "diagnostic: all requests intercepted"
      : "external-origin requests only; non-GET blocked"
  await context.route(guardPattern, (route) => {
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
      const accountReady =
        args.get("account-ready") === "true"
          ? page.waitForResponse(
              (response) =>
                new URL(response.url()).pathname === "/api/accounts/me",
              { timeout: 30000 },
            )
          : null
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

      if (accountReady) {
        assert.equal((await accountReady).status(), 200)
        await expect(page.locator("article.game-card").first()).toBeVisible({
          timeout: 30000,
        })

        if (args.get("library-settle") === "true") {
          await page.waitForLoadState("networkidle", { timeout: 30000 })
        }
      }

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
      media,
      advanced,
      forms,
      files,
      mcp,
      geometry,
      stress,
      accessibility,
      embedded,
      profile,
      pointer,
      focus,
      keyboard,
      short,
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

  if (token && context) {
    for (const name of createdMedia) {
      try {
        const response = await api(
          `/api/media/${encodeURIComponent(name)}`,
          "DELETE",
        )
        assert([200, 204].includes(response.status()))
      } catch (error) {
        report.errors.push({ mediaCleanup: name, message: scrub(error) })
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
