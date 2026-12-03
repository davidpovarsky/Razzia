#!/usr/bin/env node
/**
 * Focused acceptance for optional editor guidance and Excel import.
 * Uses a pinned compiled site and synthetic native accounts in a loopback review
 * runtime. It never starts a server, builds code, or operates on production.
 */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { readFileSync, mkdirSync, writeFileSync, statSync } from "node:fs"
import https from "node:https"
import { createRequire } from "node:module"
import path from "node:path"

const flags = new Map()
for (let index = 2; index < process.argv.length; index += 2) {
  const key = process.argv[index]
  const value = process.argv[index + 1]
  assert(
    key?.startsWith("--") && value && !flags.has(key),
    "Use unique --flag value pairs",
  )
  flags.set(key, value)
}
function required(key) {
  assert(flags.has(key), `${key} is required`)

  return flags.get(key)
}
const repo = path.resolve(required("--repo"))
const origin = required("--origin")
const url = new URL(origin)
assert.equal(url.origin, origin)
assert.equal(url.protocol, "https:")
assert(
  ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname),
  "Only loopback review origins are accepted",
)
assert(!url.username && !url.password)
const engine = required("--browser")
assert(["chromium", "webkit"].includes(engine))
const locale = required("--locale")
assert(["en", "he"].includes(locale))
const out = path.resolve(required("--out"))
const indexPath = path.resolve(required("--candidate-index"))
const certificate = readFileSync(required("--local-certificate"))
const credentialsPath = path.resolve(required("--credentials-file"))
const credentialsInfo = statSync(credentialsPath)
assert.equal(
  credentialsInfo.mode & 0o077,
  0,
  "Synthetic credentials must be private",
)
const credentials = JSON.parse(readFileSync(credentialsPath, "utf8"))
assert.equal(credentials.format, "tadazz-studio-review-v1")
assert(
  credentials.reviewer?.email?.endsWith("@studio-review.invalid"),
  "Only the isolated reviewer account may be used",
)
assert(
  typeof credentials.reviewer.password === "string" &&
    credentials.reviewer.password.length >= 16,
)
const viewports = {
  desktop: { width: 1440, height: 900, touch: false },
  ipad: { width: 1180, height: 820, touch: true },
  mobile: { width: 390, height: 844, touch: true },
}
const viewportNames = (flags.get("--viewports") || "desktop,ipad,mobile").split(
  ",",
)
assert(
  viewportNames.length && new Set(viewportNames).size === viewportNames.length,
)
for (const name of viewportNames) {
  assert(viewports[name], `Unsupported viewport: ${name}`)
}
const require = createRequire(
  path.join(flags.get("--dependencies") || repo, "packages/e2e/package.json"),
)
const playwright = require("@playwright/test")
const { expect } = playwright
const sha256 = (value) => createHash("sha256").update(value).digest("hex")
const canonical = (value) => {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort((left, right) => String(left).localeCompare(String(right)))
        .map((key) => [key, canonical(value[key])]),
    )
  }

  return value
}
const stable = (value) => JSON.stringify(canonical(value))
const revision = execFileSync(
  "git",
  ["-c", `safe.directory=${repo}`, "-C", repo, "rev-parse", "HEAD"],
  { encoding: "utf8" },
).trim()
mkdirSync(out, { recursive: true })
const report = {
  format: "tadazz-editor-help-excel-acceptance-v1",
  startedAt: new Date().toISOString(),
  revision,
  engine,
  locale,
  origin,
  siteIndexSha256: sha256(readFileSync(indexPath)),
  certificateSha256: sha256(certificate),
  pin: { verified: false },
  cases: [],
  passed: false,
}
let browser = null
let token = ""
function tlsGet(route) {
  return new Promise((resolve, reject) => {
    const request = https.get(
      origin + route,
      { ca: certificate, rejectUnauthorized: true },
      (response) => {
        const chunks = []
        response.on("data", (chunk) => chunks.push(chunk))
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks),
          }),
        )
      },
    )
    request.setTimeout(15000, () =>
      request.destroy(Error("Pinned review request timed out")),
    )
    request.on("error", reject)
  })
}
async function checkPin() {
  const environment = await tlsGet("/api/review-environment")
  assert.equal(environment.status, 200)
  assert.equal(environment.headers["x-tadazz-environment"], "review")
  const metadata = JSON.parse(environment.body)
  assert(
    metadata.review === true || metadata.environment === "review",
    "Missing review metadata",
  )
  const servedIndex = await tlsGet("/")
  assert.equal(servedIndex.status, 200)
  assert.equal(
    sha256(servedIndex.body),
    report.siteIndexSha256,
    "Served site differs from the compiled candidate",
  )
  const html = readFileSync(indexPath, "utf8")
  const assetPaths = [
    ...new Set(
      [
        ...html.matchAll(
          /(?:src|href)=["'](\/assets\/[^"']+\.(?:js|css))["']/gu,
        ),
      ].map((match) => match[1]),
    ),
  ]
  assert(assetPaths.length > 0, "No compiled JavaScript/CSS pins found")
  const assets = []
  for (const asset of assetPaths) {
    const expected = sha256(
      readFileSync(path.join(path.dirname(indexPath), asset.slice(1))),
    )
    const served = await tlsGet(asset)
    assert.equal(served.status, 200)
    assert.equal(
      sha256(served.body),
      expected,
      `Served asset pin mismatch: ${asset}`,
    )
    assets.push({ path: asset, sha256: expected })
  }
  report.pin = { verified: true, assets }
}
async function auth(request) {
  const response = await request.post(`${origin}/api/accounts/login`, {
    data: {
      email: credentials.reviewer.email,
      password: credentials.reviewer.password,
    },
    headers: { Origin: origin },
  })
  assert.equal(response.status(), 200, "Synthetic native account login failed")
  const body = await response.json()
  assert.equal(typeof body.token, "string", "Synthetic login returned no token")

  return body.token
}
async function api(context, route, method = "get") {
  const response = await context.request[method](origin + route, {
    headers: { Authorization: `Bearer ${token}`, Origin: origin },
  })
  assert(
    response.ok(),
    `Native API rejected ${method} ${route} with ${response.status()}`,
  )

  return response.status() === 204 ? undefined : response.json()
}
async function snapshot(context, quizId) {
  const [quizz, extras, authored] = await Promise.all([
    api(context, `/api/quizz/${quizId}`),
    api(context, `/api/extensions/quizzes/${quizId}`),
    api(context, `/api/extensions/studio-games/${quizId}`),
  ])

  return { quizz, extras, authoredShowJson: authored.authoredShowJson }
}
async function gameIds(context) {
  const result = await api(context, "/api/quizz")
  assert(Array.isArray(result.quizz), "Native quiz listing shape changed")

  return result.quizz
    .map((item) => item.id)
    .sort((left, right) => String(left).localeCompare(String(right)))
}
async function geometry(page, locator, label) {
  await expect(locator, label).toBeVisible()
  const box = await locator.boundingBox()
  assert(box && box.width > 0 && box.height > 0, `${label} has no visible area`)
  const viewport = page.viewportSize()
  assert(
    box.x >= -1 &&
      box.y >= -1 &&
      box.x + box.width <= viewport.width + 1 &&
      box.y + box.height <= viewport.height + 1,
    `${label} is clipped by the viewport`,
  )
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    `${label} causes horizontal overflow`,
  )

  return Object.fromEntries(
    Object.entries(box).map(([key, value]) => [
      key,
      Math.round(value * 10) / 10,
    ]),
  )
}
async function screenshot(page, testCase, label) {
  const filename = `${testCase.viewport}-${label}.png`
  const file = path.join(out, filename)
  await page.screenshot({ path: file, fullPage: false })
  testCase.screenshots.push({
    file: filename,
    sha256: sha256(readFileSync(file)),
  })
}
async function download(page, testId, testCase) {
  const pending = page.waitForEvent("download")
  await page.getByTestId(testId).click()
  const item = await pending
  const name = item.suggestedFilename()
  assert(name.endsWith(".xlsx"), `${testId} did not download Excel`)
  const file = path.join(out, `${testCase.viewport}-${testId}.xlsx`)
  await item.saveAs(file)
  const bytes = readFileSync(file)
  assert(
    bytes.length > 500 && bytes.subarray(0, 2).toString() === "PK",
    "Downloaded template is not an Excel archive",
  )
  testCase.downloads.push({
    testId,
    file: path.basename(file),
    bytes: bytes.length,
    sha256: sha256(bytes),
  })

  return file
}
async function openImport(page) {
  await page.goto(`${origin}/studio/create?import=1&lng=${locale}`, {
    waitUntil: "domcontentloaded",
  })
  await expect(page.getByTestId("choose-show-file")).toBeVisible()
  await expect(page.getByTestId("import-file-input")).toHaveCount(1)
}
async function importLayout(page, testCase) {
  const layout = await page
    .getByTestId("show-import-dropzone")
    .evaluate((element) => {
      const drop = getComputedStyle(element)
      const templates = element
        .closest(".studio-import")
        ?.querySelector(".studio-import-templates")

      if (!templates) {
        throw Error("Template card layout is missing")
      }

      const grid = getComputedStyle(templates)

      return {
        display: drop.display,
        borderStyle: drop.borderTopStyle,
        borderWidth: parseFloat(drop.borderTopWidth),
        padding: drop.padding,
        backgroundColor: drop.backgroundColor,
        color: drop.color,
        templateDisplay: grid.display,
        columns: grid.gridTemplateColumns.trim().split(/\s+/u),
      }
    })
  assert.equal(
    layout.display,
    "flex",
    "Import dropzone CSS is not applied in its DOM root",
  )
  assert.equal(layout.borderStyle, "dashed")
  assert(layout.borderWidth > 0, "Import dropzone border is missing")
  assert.equal(layout.templateDisplay, "grid")
  assert.equal(
    layout.columns.length,
    testCase.viewport === "mobile" ? 1 : 2,
    "Template cards have the wrong responsive column count",
  )
  testCase.importLayout = layout
}
async function rejectFile({ page, context, testCase }, upload, label) {
  const before = await gameIds(context)
  await page.getByTestId("import-file-input").setInputFiles(upload)
  await expect(page.getByTestId("show-import-dialog")).toBeVisible()
  await expect(page.getByTestId("show-import-errors")).toBeVisible()
  await geometry(
    page,
    page.getByTestId("show-import-dialog"),
    "Import error dialog",
  )
  const errors = await page.getByTestId("show-import-errors").innerText()
  assert(
    errors.trim().length > 20 && !/extensions:showImport\./u.test(errors),
    "Import error is not a readable localized explanation",
  )
  await expect(page.getByTestId("show-import-commit")).toBeDisabled()
  await screenshot(page, testCase, label)
  assert.deepEqual(
    await gameIds(context),
    before,
    "Rejected file created a native game",
  )
  const escape = label === "simple-blank-rejected"

  if (escape) {
    await page.keyboard.press("Escape")
  } else {
    await page.getByTestId("show-import-cancel").click()
  }

  await expect(page.getByTestId("show-import-dialog")).toBeHidden()
  await expect(page.getByTestId("choose-show-file")).toBeFocused()
  testCase.rejected.push({
    label,
    dismissedBy: escape ? "Escape" : "Cancel",
    focusRestored: true,
  })
}
async function importExample({ page, context, testCase }, file, expectedKind) {
  await openImport(page)

  if (expectedKind === "advanced") {
    const dropzone = page.getByTestId("show-import-dropzone")
    const transfer = await page.evaluateHandle(
      ({ bytes, name }) => {
        const data = new DataTransfer()
        data.items.add(
          new File([new Uint8Array(bytes)], name, {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          }),
        )

        return data
      },
      { bytes: [...readFileSync(file)], name: path.basename(file) },
    )

    try {
      await dropzone.dispatchEvent("dragenter", { dataTransfer: transfer })
      await dropzone.dispatchEvent("dragover", { dataTransfer: transfer })
      await expect(dropzone).toHaveClass(/is-dragging/u)
      await dropzone.dispatchEvent("drop", { dataTransfer: transfer })
      await expect(dropzone).not.toHaveClass(/is-dragging/u)
    } finally {
      await transfer.dispose()
    }
  } else {
    await page.getByTestId("import-file-input").setInputFiles(file)
  }

  const dialog = page.getByTestId("show-import-dialog")
  await expect(dialog).toBeVisible()
  await geometry(page, dialog, "Import preflight dialog")
  await expect(page.getByTestId("show-import-errors")).toHaveCount(0)
  const commit = page.getByTestId("show-import-commit")
  await expect(commit).toBeEnabled()
  await screenshot(page, testCase, `${expectedKind}-preflight`)
  const completion = page.waitForResponse((response) => {
    const responseUrl = new URL(response.url())

    return (
      responseUrl.origin === origin &&
      responseUrl.pathname === "/api/extensions/import" &&
      response.request().method() === "POST"
    )
  })
  await commit.click()
  const response = await completion
  assert.equal(response.status(), 201, "Native workbook commit failed")

  try {
    const imported = await response.json()

    if (
      typeof imported.quizId === "string" &&
      /^[A-Za-z0-9_-]+$/u.test(imported.quizId)
    ) {
      testCase.createdIds.push(imported.quizId)
    }
  } catch {
    // Navigation can release the response body; the resulting editor URL is
    // checked below and remains the authoritative native identifier.
    testCase.importResponseBodyUnavailable = true
  }

  await page.waitForURL(
    (current) => /^\/manager\/quizz\/[^/]+$/u.test(current.pathname),
    { timeout: 30000 },
  )
  const quizId = decodeURIComponent(
    new URL(page.url()).pathname.split("/").at(-1),
  )
  assert(/^[A-Za-z0-9_-]+$/u.test(quizId), "Unsafe imported game identifier")

  if (!testCase.createdIds.includes(quizId)) {
    testCase.createdIds.push(quizId)
  }

  await expect(page.locator("[data-studio-help-root]")).toBeVisible({
    timeout: 30000,
  })
  const saved = await snapshot(context, quizId)
  assert(
    typeof saved.authoredShowJson === "string",
    "Imported game has no authoritative authored document",
  )
  const authored = JSON.parse(saved.authoredShowJson)
  assert.equal(authored.format, "tada-show")
  assert(
    Array.isArray(authored.cards) && authored.cards.length >= 2,
    "Example import lost its cards",
  )
  const kinds = [...new Set(authored.cards.map((card) => card.kind))].sort(
    (left, right) => String(left).localeCompare(String(right)),
  )
  assert(
    kinds.includes("quiz") && kinds.includes("survey"),
    "Example must demonstrate both quiz and survey",
  )

  if (expectedKind === "advanced") {
    assert.equal(
      kinds.length,
      11,
      "Full example must contain all 11 screen kinds",
    )
  } else {
    assert.deepEqual(
      kinds,
      ["quiz", "survey"],
      "Simple example introduced unexpected screens",
    )
  }

  testCase.imports.push({
    kind: expectedKind,
    interaction: expectedKind === "advanced" ? "drop" : "file-input",
    quizId,
    cards: authored.cards.length,
    kinds,
    bundleSha256: sha256(stable(saved)),
  })

  return quizId
}
const topics = [
  "title",
  "timeline",
  "add",
  "canvas",
  "question",
  "answers",
  "timer",
  "media",
  "appearance",
  "layers",
  "design",
  "audio",
  "settings",
  "participants",
  "save",
  "preview",
  "launch",
  "history",
]
const tourTopics = [
  "title",
  "timeline",
  "add",
  "canvas",
  "question",
  "answers",
  "timer",
  "media",
  "design",
  "audio",
  "participants",
  "save",
  "preview",
  "launch",
]
async function selectExistingQuestion(page) {
  const selection = page.getByTestId("editor-question-select").first()
  const toggle = page.getByTestId("editor-panel-toggle-timeline")
  // The workspace shell renders before fetched question cards. A missing card
  // at that instant does not mean the desktop timeline is collapsed.
  await expect
    .poll(
      async () => (await selection.isVisible()) || (await toggle.isVisible()),
      {
        message: "Wait for the question list or its compact drawer control",
        timeout: 15000,
      },
    )
    .toBe(true)

  if (
    !(await selection.isVisible()) &&
    (await toggle.isVisible()) &&
    (await toggle.getAttribute("aria-expanded")) !== "true"
  ) {
    await toggle.click()
  }

  await expect(selection).toBeVisible({ timeout: 15000 })
  await selection.click()
  const close = page.getByTestId("editor-panel-close-timeline")

  if (await close.isVisible()) {
    await close.click()
  }
}
async function verifyExampleImage({ page, context, testCase }) {
  const assetPath = "/tadazz-show/originals/royal-quiz/backdrop.png"
  const response = await context.request.get(origin + assetPath, {
    headers: { Authorization: `Bearer ${token}`, Origin: origin },
  })
  assert.equal(response.status(), 200, "Full example image must be available")
  assert.match(response.headers()["content-type"] || "", /^image\/png(?:;|$)/u)
  const bytes = await response.body()
  const expected = readFileSync(
    path.join(
      repo,
      "packages/web/public/tadazz-show/originals/royal-quiz/backdrop.png",
    ),
  )
  assert.equal(
    sha256(expected),
    "de6b0789fab788d78dae61ea44f490b35500099ee592b5929fcae074ad588f68",
    "Canonical example source image changed",
  )
  assert.equal(
    sha256(bytes),
    sha256(expected),
    "Example image must be the actual reviewed PNG",
  )
  await expect
    .poll(
      async () => {
        const states = await Promise.all(
          page.frames().map(async (frame) => {
            try {
              return await frame.evaluate(
                (asset) =>
                  [...document.images]
                    .filter(
                      (image) =>
                        new URL(image.currentSrc || image.src, location.href)
                          .pathname === asset,
                    )
                    .map((image) => {
                      const rect = image.getBoundingClientRect()

                      return (
                        image.complete &&
                        image.naturalWidth > 0 &&
                        rect.width > 0 &&
                        rect.height > 0 &&
                        rect.bottom > 0 &&
                        rect.right > 0 &&
                        rect.top < innerHeight &&
                        rect.left < innerWidth
                      )
                    }),
                assetPath,
              )
            } catch {
              return []
            }
          }),
        )

        return states.flat().some(Boolean)
      },
      {
        message: "Full example image must decode in the visible editor",
        timeout: 15000,
      },
    )
    .toBe(true)
  testCase.media = {
    path: assetPath,
    sha256: sha256(bytes),
    decodedInEditor: true,
  }
}
async function checkHelp({ page, context, testCase }, quizId) {
  await page.goto(`${origin}/manager/quizz/${quizId}?lng=${locale}`, {
    waitUntil: "domcontentloaded",
  })
  const root = page.locator("[data-studio-help-root]")
  await expect(root).toBeVisible({ timeout: 30000 })
  await selectExistingQuestion(page)
  await verifyExampleImage({ page, context, testCase })
  const trigger = page.getByTestId("studio-help-button")
  await expect(trigger).toBeVisible()
  const dialog = page.getByTestId("studio-help-dialog")
  await expect(dialog).toBeHidden()
  const before = stable(await snapshot(context, quizId))
  const writes = []
  const recordWrite = (request) => {
    const requestUrl = new URL(request.url())

    if (
      requestUrl.origin === origin &&
      requestUrl.pathname.startsWith("/api/") &&
      ["POST", "PUT", "PATCH", "DELETE"].includes(request.method())
    ) {
      writes.push({ method: request.method(), path: requestUrl.pathname })
    }
  }
  page.on("request", recordWrite)

  try {
    await trigger.click()
    await expect(dialog).toHaveAttribute("data-help-mode", "menu")
    await geometry(page, dialog, "Help menu")
    for (const topic of topics) {
      await expect(page.getByTestId(`studio-help-topic-${topic}`)).toHaveCount(
        1,
      )
    }
    await screenshot(page, testCase, "help-menu")
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    await trigger.click()
    await page.getByTestId("studio-help-start").click()
    const visited = []
    for (let index = 0; index < tourTopics.length; index += 1) {
      await expect(dialog).toHaveAttribute("data-help-mode", "tour")
      const current = await dialog.getAttribute("data-help-topic")
      assert.equal(current, tourTopics[index], "Unexpected guided tour order")
      assert(!visited.includes(current), "Tour repeats a topic")
      visited.push(current)
      await geometry(page, dialog, `Tour ${current}`)
      await expect(page.getByTestId("studio-help-spotlight")).toBeVisible()
      await expect(page.getByTestId("studio-help-unavailable")).toHaveCount(0)
      const text = await dialog.innerText()
      assert(
        text.length > 40 && !/extensions:studioHelp\./u.test(text),
        "Tour copy is not translated",
      )

      if (["title", "question", "save"].includes(current)) {
        await screenshot(page, testCase, `tour-${current}`)
      }

      if (index === 1) {
        await page.getByTestId("studio-help-back").click()
        await expect(dialog).toHaveAttribute("data-help-topic", visited[0])
        await page.getByTestId("studio-help-next").click()
        await expect(dialog).toHaveAttribute("data-help-topic", current)
      }

      if (index < tourTopics.length - 1) {
        await page.getByTestId("studio-help-next").click()
        await expect(dialog).not.toHaveAttribute("data-help-topic", current)
      }
    }
    assert.deepEqual(visited, tourTopics, "Tour omits an editor area")
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    await trigger.click()
    await page.getByTestId("studio-help-topic-question").click()
    await expect(dialog).toHaveAttribute("data-help-topic", "question")
    await geometry(page, dialog, "Question help")
    await page.keyboard.press("Escape")
    await trigger.click()
    await page.getByTestId("studio-help-inspect").click()
    await expect(page.getByTestId("studio-help-inspect-bar")).toBeVisible()
    // Save is present at all viewport widths; inspector capture must prevent it from saving.
    const contextualTarget = page.locator('[data-studio-help="save"]').first()
    await expect(contextualTarget).toBeVisible()
    await contextualTarget.click({ position: { x: 12, y: 12 } })
    await expect(dialog).toHaveAttribute("data-help-mode", "explain")
    await geometry(page, dialog, "Context explanation")
    await screenshot(page, testCase, "context-explanation")
    await page.getByTestId("studio-help-pick-another").click()
    await expect(page.getByTestId("studio-help-inspect-bar")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("studio-help-inspect-bar")).toBeHidden()
    await expect(dialog).toBeHidden()
    assert.deepEqual(writes, [], "Guidance triggered a native API mutation")
    assert.equal(
      stable(await snapshot(context, quizId)),
      before,
      "Guidance changed the saved game",
    )
    await page.reload({ waitUntil: "domcontentloaded" })
    await expect(root).toBeVisible()
    await expect(dialog).toBeHidden()
    assert.equal(
      stable(await snapshot(context, quizId)),
      before,
      "Guidance state changed the game after reload",
    )
    testCase.help = {
      optional: true,
      menuTopics: topics,
      tourTopics: visited,
      keyboardDismissal: true,
      focusRestored: true,
      contextual: true,
      noNativeMutation: true,
    }
  } finally {
    page.off("request", recordWrite)
  }

  await page.getByTestId("editor-preview-btn").click()
  await expect(page.getByTestId("editor-native-preview")).toBeVisible()
  const previewModal = page.locator(
    'dialog[data-testid="game-viewer-dialog"][open]',
  )
  await expect(previewModal).toBeVisible()
  await expect(previewModal).not.toHaveAttribute("aria-busy", "true")
  testCase.previewObservation = {
    ready: false,
    statusText: await previewModal
      .locator(".game-preview-message")
      .allTextContents(),
    dismissal: "game-viewer-close",
  }
  const nativePreview = previewModal.locator(
    '[data-native-application-preview][data-preview-ready="true"]',
  )
  await expect(nativePreview).toBeVisible({ timeout: 30000 })
  await expect(previewModal.locator(".game-preview-message")).toHaveCount(0)
  await expect(
    previewModal.getByTestId("game-preview-play-pause"),
  ).toBeVisible()
  await expect(
    previewModal.getByTestId("game-preview-play-pause"),
  ).toBeEnabled()
  const renderedBounds = await nativePreview.boundingBox()
  assert(
    renderedBounds && renderedBounds.width > 0 && renderedBounds.height > 0,
    "Native full preview has no rendered area",
  )
  testCase.previewObservation = {
    ...testCase.previewObservation,
    ready: true,
    statusText: [],
    renderedBounds,
    phase: await nativePreview.getAttribute("data-preview-phase"),
    chapterIndex: await nativePreview.getAttribute(
      "data-preview-chapter-index",
    ),
  }
  await screenshot(page, testCase, "preview-before-close")
  await previewModal.getByTestId("game-viewer-close").click()
  await expect(previewModal).toBeHidden()
  await expect(page.getByTestId("editor-native-preview")).toBeHidden()
  await expect(page.getByTestId("editor-workspace")).toBeVisible()
  await trigger.click()
  await expect(dialog).toHaveAttribute("data-help-mode", "menu")
  await expect(page.getByTestId("editor-workspace")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId("editor-native-preview")).toBeHidden()
  await expect(page.getByTestId("editor-workspace")).toBeVisible()
  assert.equal(
    stable(await snapshot(context, quizId)),
    before,
    "Opening help from Preview changed the game",
  )
  testCase.help.previewWasNotRestarted = true
}
async function runCase(viewportName) {
  const viewport = viewports[viewportName]
  const testCase = {
    viewport: viewportName,
    dimensions: { width: viewport.width, height: viewport.height },
    startedAt: new Date().toISOString(),
    passed: false,
    downloads: [],
    rejected: [],
    imports: [],
    createdIds: [],
    screenshots: [],
    pageErrors: [],
    failedResponses: [],
    cleanup: [],
  }
  report.cases.push(testCase)
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: viewport.touch,
    locale: locale === "he" ? "he-IL" : "en-US",
    ignoreHTTPSErrors: true,
    acceptDownloads: true,
  })

  try {
    if (!token) {
      token = await auth(context.request)
    }

    await context.addInitScript(
      ({ targetOrigin, bearer }) => {
        if (location.origin === targetOrigin && window === window.top) {
          localStorage.setItem("token", bearer)
        }
      },
      { targetOrigin: origin, bearer: token },
    )
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.on("pageerror", (error) => testCase.pageErrors.push(error.message))
    page.on("response", (response) => {
      const current = new URL(response.url())

      if (
        current.origin === origin &&
        response.status() >= 400 &&
        response.request().resourceType() !== "websocket"
      ) {
        testCase.failedResponses.push({
          status: response.status(),
          path: current.pathname,
        })
      }
    })
    await openImport(page)
    await importLayout(page, testCase)
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "Import page overflows",
    )
    await screenshot(page, testCase, "import-entry")
    const simpleTemplate = await download(
      page,
      "download-simple-template",
      testCase,
    )
    const simpleExample = await download(
      page,
      "download-simple-example",
      testCase,
    )
    const advancedTemplate = await download(
      page,
      "download-advanced-template",
      testCase,
    )
    const advancedExample = await download(
      page,
      "download-advanced-example",
      testCase,
    )
    const guide = page.getByTestId("excel-preparation-guide")
    await guide.locator("summary").click()
    await expect(page.getByTestId("simple-excel-guide")).toBeVisible()
    await screenshot(page, testCase, "excel-guide")
    await expect(page.getByTestId("simple-excel-guide")).toContainText(
      "Question",
    )
    await guide.locator('button[aria-pressed="false"]').click()
    await expect(page.getByTestId("advanced-excel-guide")).toBeVisible()
    await expect(page.getByTestId("advanced-excel-guide")).toContainText(
      "questionKey",
    )
    await screenshot(page, testCase, "advanced-excel-guide")
    // Reopening the import page also checks that reading help leaves it usable.
    await openImport(page)
    await rejectFile(
      { page, context, testCase },
      {
        name: "broken.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: Buffer.from("not an Excel workbook"),
      },
      "malformed-rejected",
    )
    await rejectFile(
      { page, context, testCase },
      simpleTemplate,
      "simple-blank-rejected",
    )
    await rejectFile(
      { page, context, testCase },
      advancedTemplate,
      "advanced-blank-rejected",
    )
    await importExample({ page, context, testCase }, simpleExample, "simple")
    const advancedId = await importExample(
      { page, context, testCase },
      advancedExample,
      "advanced",
    )
    await checkHelp({ page, context, testCase }, advancedId)
    assert.deepEqual(
      testCase.pageErrors,
      [],
      "Browser reported a JavaScript error",
    )
    assert.deepEqual(
      testCase.failedResponses,
      [],
      "Browser reported a failed same-origin resource/API response",
    )
    testCase.passed = true
  } catch (error) {
    testCase.failure = error instanceof Error ? error.message : String(error)
    const [page] = context.pages()

    if (page) {
      await screenshot(page, testCase, "failure").catch(() => {
        testCase.screenshotFailure = true
      })
    }

    throw error
  } finally {
    for (const quizId of testCase.createdIds) {
      try {
        await api(context, `/api/extensions/quizzes/${quizId}`, "delete")
        testCase.cleanup.push({ quizId, deleted: true })
      } catch (error) {
        testCase.cleanup.push({
          quizId,
          deleted: false,
          reason: error instanceof Error ? error.message : String(error),
        })
        testCase.passed = false
      }
    }
    testCase.finishedAt = new Date().toISOString()
    await context.close()
  }
}

try {
  await checkPin()
  browser = await playwright[engine].launch({ headless: true })
  for (const viewportName of viewportNames) {
    await runCase(viewportName)
  }
  report.passed =
    report.cases.length === viewportNames.length &&
    report.cases.every(
      (item) => item.passed && item.cleanup.every((entry) => entry.deleted),
    )
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error)
  process.exitCode = 1
} finally {
  await browser?.close()
  report.finishedAt = new Date().toISOString()
  writeFileSync(
    path.join(out, "report.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  )
  console.log(
    JSON.stringify({
      passed: report.passed,
      browser: engine,
      locale,
      completedCases: report.cases.length,
      report: path.join(out, "report.json"),
      failure: report.failure,
    }),
  )

  if (!report.passed) {
    process.exitCode = 1
  }
}
