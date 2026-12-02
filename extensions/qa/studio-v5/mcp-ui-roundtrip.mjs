import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { createHash, X509Certificate } from "node:crypto"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

// Run one real browser against the existing private MCP-created review fixture.
// All content mutations below use actual UI fields and the editor Save button.
// Native HTTP calls are read-only observations; MCP mutations run in the companion.
const repo = path.resolve(process.env.STUDIO_SOURCE_ROOT || process.cwd())
const fixturePath = process.env.STUDIO_ROUNDTRIP_SESSION
const out = process.env.STUDIO_ROUNDTRIP_OUT
const caPath = process.env.NODE_EXTRA_CA_CERTS
const phase = process.env.STUDIO_UI_ROUNDTRIP_PHASE
assert(fixturePath && out && caPath)
assert(["ui-save-ack", "ui-edit", "ui-advanced", "ui-refresh"].includes(phase))
assert.equal((await fs.stat(fixturePath)).mode & 0o777, 0o600)
const fixture = JSON.parse(await fs.readFile(fixturePath, "utf8"))
const { origin, quizId, nativeToken } = fixture
assert.equal(origin, "https://127.0.0.1:4391")
assert.equal(new URL(origin).origin, origin)
assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, "0")
const secrets = [
  nativeToken,
  ...fixture.cookies.map((cookie) => cookie.value),
].filter(Boolean)
const scrub = (text) => {
  let clean = String(text)
  for (const secret of secrets) {
    clean = clean.split(secret).join("[redacted]")
  }

  return clean
}
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const certificate = new X509Certificate(await fs.readFile(caPath))
const certificatePin = createHash("sha256")
  .update(certificate.publicKey.export({ type: "spki", format: "der" }))
  .digest("base64")
const pw = createRequire(path.join(repo, "packages/e2e/package.json"))(
  "@playwright/test",
)
const { expect } = pw
const baseline = JSON.parse(await fs.readFile(fixture.baselineReceipt, "utf8"))
const report = {
  phase,
  startedAt: new Date().toISOString(),
  sourceCommit: fixture.sourceCommit,
  indexSha256: fixture.indexSha256,
  verifierSha256: hash(await fs.readFile(fileURLToPath(import.meta.url))),
  quizId,
  checks: [],
  screenshots: [],
  errors: [],
  passed: false,
  browserCertificatePolicy:
    "Explicit review-certificate SPKI exception; no global certificate bypass",
}
const reportPath = path.join(out, `${phase}.json`)
let browser = undefined
let page = undefined
let context = undefined
let stage = "starting"
await fs.mkdir(out, { recursive: true, mode: 0o700 })
const checkpoint = () =>
  fs.writeFile(reportPath, scrub(JSON.stringify(report, null, 2)), {
    mode: 0o600,
  })
async function check(name, actual, expected) {
  stage = name
  assert.deepEqual(actual, expected, name)
  report.checks.push({ name, actual, expected })
  await checkpoint()
}
async function settle() {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    })
  })
}
async function screenshot(label) {
  await settle()
  const file = `${phase}-${label}.png`
  await page.screenshot({
    path: path.join(out, file),
    animations: "disabled",
    timeout: 20000,
  })
  report.screenshots.push({
    file,
    sha256: hash(await fs.readFile(path.join(out, file))),
  })
  await checkpoint()
}
async function nativeJson(route) {
  const response = await fetch(origin + route, {
    headers: { Authorization: `Bearer ${nativeToken}`, Origin: origin },
    signal: AbortSignal.timeout(20000),
  })
  assert.equal(
    response.status,
    200,
    "Authenticated read-only native observation",
  )

  return response.json()
}
async function verifyPin(label) {
  const response = await fetch(`${origin}/studio/games`, {
    signal: AbortSignal.timeout(20000),
  })
  await check(`${label} HTTP`, response.status, 200)
  await check(
    `${label} compiled index`,
    hash(new Uint8Array(await response.arrayBuffer())),
    fixture.indexSha256,
  )
}
async function setMode(mode) {
  await page.getByTestId(`studio-mode-${mode}`).click()
  await expect(
    page.getByTestId(mode === "simple" ? "simple-editor" : "editor-workspace"),
  ).toBeVisible()
  await settle()
}
async function openPanel(id) {
  await settle()
  const panel = page.getByTestId(`editor-panel-${id}`)

  if (!(await panel.isVisible())) {
    await page.getByTestId(`editor-panel-toggle-${id}`).click()
  }

  await expect(panel).toBeVisible()
}
async function closePanel(id) {
  const panel = page.getByTestId(`editor-panel-${id}`)

  if (
    (await panel.isVisible()) &&
    (await panel.getAttribute("data-docked")) !== "true"
  ) {
    await page.getByTestId(`editor-panel-close-${id}`).click()
    await expect(panel).toBeHidden()
  }
}
async function pickQuiz(mode) {
  if (mode === "simple") {
    const card = page
      .locator('[data-testid="simple-card"][data-screen-kind="quiz"]')
      .first()
    const header = card.getByTestId("simple-card-open")

    if ((await header.getAttribute("aria-expanded")) !== "true") {
      await header.click()
    }

    await expect(card.getByTestId("simple-card-fields")).toBeVisible()

    return
  }

  await openPanel("timeline")
  await page.getByTestId("editor-question-card-0").click()
  await closePanel("timeline")
  await openPanel("edit")
  await settle()
}
async function openEditor(mode) {
  await page.goto(`${origin}/manager/quizz/${quizId}?lng=en`, {
    waitUntil: "domcontentloaded",
  })
  await expect(page.getByTestId("editor-save-btn")).toBeVisible({
    timeout: 30000,
  })
  const recovery = page.getByTestId("studio-draft-recovery")
  assert.equal(
    await recovery.isVisible().catch(() => false),
    false,
    "No unsaved recovery should override the same-game server state",
  )
  await setMode(mode)
  await pickQuiz(mode)
}

async function verifySaveAcknowledgement() {
  stage = "edit while an older real autosave acknowledgement is held"
  await openEditor("advanced")
  const timer = page.locator('input[name="questions.0.time"]:visible')
  await expect(timer).toHaveValue("20")
  const routePattern = `**/api/extensions/quizzes/${quizId}`
  let captureResolve = undefined
  let captureReject = undefined
  let captureTimer = undefined
  let releaseOldSave = undefined
  let heldOnce = false
  const captured = new Promise((resolve, reject) => {
    captureResolve = resolve
    captureReject = reject
    captureTimer = setTimeout(
      () => reject(Error("No normal autosave acknowledgement captured")),
      15000,
    )
  })
  await page.route(routePattern, async (route) => {
    const request = route.request()

    if (request.method() !== "PUT" || heldOnce) {
      await route.continue()

      return
    }

    const body = request.postDataJSON()

    if (body.quizz?.questions?.[0]?.time !== 21) {
      await route.continue()

      return
    }

    heldOnce = true

    try {
      const response = await route.fetch()
      const receipt = await response.json()
      const gate = new Promise((resolve) => {
        releaseOldSave = resolve
      })
      clearTimeout(captureTimer)
      captureResolve({
        status: response.status(),
        expectedRevision: body.expectedRevision,
        revision: receipt.revision,
        requestTime: body.quizz.questions[0].time,
      })
      await gate
      await route.fulfill({ response })
    } catch (error) {
      captureReject(error)
      await route.abort().catch(() => undefined)
    }
  })

  try {
    await timer.fill("21")
    await page.keyboard.press("Tab")
    const older = await captured
    report.saveAcknowledgement = { older }
    await check(
      "Held older autosave uses the normal successful API",
      older.status,
      200,
    )
    await check(
      "Saving keeps the existing editor content interactive",
      await page.locator("#studio-content").evaluate((node) => node.inert),
      false,
    )
    await timer.evaluate((node) => {
      globalThis.__studioSaveAckObservedInput = []
      node.addEventListener("input", () => {
        globalThis.__studioSaveAckObservedInput.push(node.value)
      })
    })
    const newer = page.waitForResponse(
      (response) => {
        const request = response.request()

        return (
          new URL(response.url()).pathname ===
            `/api/extensions/quizzes/${quizId}` &&
          request.method() === "PUT" &&
          request.postDataJSON()?.quizz?.questions?.[0]?.time === 23
        )
      },
      { timeout: 15000 },
    )
    await timer.fill("23")
    await check(
      "New input is visible before the older acknowledgement",
      await timer.inputValue(),
      "23",
    )
    await check(
      "A real input event reaches the field during saving",
      await page.evaluate(() =>
        globalThis.__studioSaveAckObservedInput.includes("23"),
      ),
      true,
    )
    releaseOldSave()
    await page.keyboard.press("Tab")
    await expect(timer).toHaveValue("23")
    const newerResponse = await newer
    await check(
      "Newer input is saved through the normal API",
      newerResponse.status(),
      200,
    )
    const newerReceipt = await newerResponse.json()
    await check(
      "Newer save uses the acknowledged next revision",
      newerReceipt.revision,
      older.revision + 1,
    )
    await expect(page.getByTestId("editor-save-status")).toHaveText("Saved", {
      timeout: 20000,
    })
    await check(
      "Acknowledgements preserve the newer visible input",
      await timer.inputValue(),
      "23",
    )
    const observed = await observeNative("Held-ack edit")
    await check(
      "Independent native readback contains the newer input",
      observed.question.timeSeconds,
      23,
    )
    report.saveAcknowledgement.newerRevision = newerReceipt.revision
    await screenshot("newer-input-saved")
  } finally {
    clearTimeout(captureTimer)

    if (releaseOldSave) {
      releaseOldSave()
    }

    await page.unrouteAll({ behavior: "wait" })
  }
}

const questionField = () =>
  page.locator('[data-testid="editor-question-text"],#editor-question-text')
async function saveUi(label) {
  stage = label
  const committed = page.waitForResponse(
    (candidate) =>
      new URL(candidate.url()).pathname ===
        `/api/extensions/quizzes/${quizId}` &&
      candidate.request().method() === "PUT",
    { timeout: 30000 },
  )
  await page.getByTestId("editor-save-btn").click()
  const response = await committed
  await check(`${label} actual UI PUT status`, response.status(), 200)
  await expect(page.getByTestId("editor-save-status")).toHaveText("Saved", {
    timeout: 20000,
  })
  const native = await nativeJson(`/api/extensions/export/${quizId}`)
  await check(`${label} native quiz identity`, native.extras.quizId, quizId)

  return native
}
async function observeNative(label) {
  const data = await nativeJson(`/api/extensions/studio-games/${quizId}`)
  const authored = JSON.parse(data.authoredShowJson)
  const question = authored.cards.find(
    (card) => card.key === fixture.firstQuizCardKey,
  )
  assert(question)
  const native = await nativeJson(`/api/extensions/export/${quizId}`)
  await check(
    `${label} stable card/public IDs`,
    data.cardRefs,
    baseline.cardRefs,
  )
  await check(
    `${label} native timeline IDs`,
    native.extras.timeline,
    baseline.nativeTimeline,
  )
  await check(
    `${label} native question IDs`,
    native.extras.questionIds,
    baseline.nativeQuestionIds,
  )
  await check(
    `${label} advanced override`,
    authored.defaults.showTheme.overrides.elements.title,
    { color: "#6D28D9", fontSize: 42, offsetX: 4 },
  )
  report.revision = data.revision
  report.baseDigest = data.baseDigest
  report.cardRefs = data.cardRefs
  report.question = question.question
  report.answers = question.answers.map((answer) => answer.text)
  report.timeSeconds = question.timeSeconds
  report.advancedOverride = authored.defaults.showTheme.overrides.elements.title

  return { data, question, native }
}

try {
  await checkpoint()
  await verifyPin("before browser chain")
  browser = await pw.chromium.launch({
    headless: true,
    args: [`--ignore-certificate-errors-spki-list=${certificatePin}`],
  })
  report.browserVersion = browser.version()
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: "en-GB",
    reducedMotion: "reduce",
    ignoreHTTPSErrors: false,
  })
  await context.addCookies(fixture.cookies)
  await context.addInitScript(
    ({ token, allowedOrigin }) => {
      if (location.origin === allowedOrigin) {
        localStorage.setItem("token", token)
        localStorage.setItem("i18nextLng", "en")
      }
    },
    { token: nativeToken, allowedOrigin: origin },
  )
  page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on("pageerror", (error) =>
    report.errors.push({ type: "pageerror", message: scrub(error.message) }),
  )
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())

    if (
      ["http:", "https:"].includes(url.protocol) &&
      url.origin !== origin &&
      route.request().method() !== "GET"
    ) {
      return route.abort("blockedbyclient")
    }

    return route.continue()
  })

  if (phase === "ui-save-ack") {
    await verifySaveAcknowledgement()
  } else if (phase === "ui-edit" || phase === "ui-advanced") {
    stage = "open MCP-created game in Simple"
    await openEditor("simple")
    await check(
      "MCP-created 11-card game opens in Simple",
      await page.getByTestId("simple-card").count(),
      11,
    )

    if (phase === "ui-edit") {
      await expect(questionField()).toHaveValue("V5 MCP initial question")
      await questionField().fill("V5 UI Simple final integration")
      await page.getByTestId("answer-text-0").fill("V5 UI answer A")
      await page.keyboard.press("Tab")
      const simpleSave = await saveUi("Simple save")
      await check(
        "Simple persisted prompt",
        simpleSave.quizz.questions[0].question,
        "V5 UI Simple final integration",
      )
      await screenshot("simple-saved")
    } else {
      await expect(questionField()).toHaveValue(
        "V5 UI Simple final integration",
      )
      await expect(page.getByTestId("answer-text-0")).toHaveValue(
        "V5 UI answer A",
      )
      report.priorSimpleUiReceiptSha256 = hash(
        await fs.readFile(path.join(out, "ui-edit.json")),
      )
      await screenshot("simple-prior-save")
    }

    stage = "edit existing game in Advanced"
    await setMode("advanced")
    await pickQuiz("advanced")
    await expect(questionField()).toHaveValue("V5 UI Simple final integration")
    await expect(page.getByTestId("answer-text-0")).toHaveValue(
      "V5 UI answer A",
    )
    await page.getByTestId("answer-text-1").fill("V5 UI Advanced answer B")
    const timer = page.locator('input[name="questions.0.time"]:visible')
    await expect(timer).toBeVisible()
    await timer.fill("29")
    await page.keyboard.press("Tab")
    await expect(timer).toHaveValue("29")
    const advancedSave = await saveUi("Advanced save")
    await check(
      "Advanced persisted timer",
      advancedSave.quizz.questions[0].time,
      29,
    )
    await screenshot("advanced-saved")
    const observed = await observeNative("Both UI saves")
    await check(
      "UI prompt persisted before SDK read",
      observed.question.question,
      "V5 UI Simple final integration",
    )
    await check(
      "Both UI answers persisted before SDK read",
      observed.question.answers.map((answer) => answer.text),
      ["V5 UI answer A", "V5 UI Advanced answer B"],
    )
    await check(
      "Advanced timer persisted before SDK read",
      observed.question.timeSeconds,
      29,
    )
  } else {
    const returnedPath = process.env.STUDIO_MCP_RETURN_RECEIPT
    assert(returnedPath)
    const returned = JSON.parse(await fs.readFile(returnedPath, "utf8"))
    assert.equal(returned.passed, true)
    assert.equal(returned.quizId, quizId)
    stage = "refresh Simple after real MCP return"
    await openEditor("simple")
    await expect(questionField()).toHaveValue("V5 MCP final return")
    await expect(page.getByTestId("answer-text-0")).toHaveValue(
      "V5 UI answer A",
    )
    await expect(page.getByTestId("answer-text-1")).toHaveValue(
      "V5 UI Advanced answer B",
    )
    await expect(page.getByTestId("simple-question-time")).toHaveValue("31")
    await check(
      "Simple reflects real SDK return",
      await questionField().inputValue(),
      "V5 MCP final return",
    )
    await screenshot("simple-refreshed")
    stage = "refresh Advanced after real MCP return"
    await openEditor("advanced")
    await expect(questionField()).toHaveValue("V5 MCP final return")
    await expect(page.getByTestId("answer-text-0")).toHaveValue(
      "V5 UI answer A",
    )
    await expect(page.getByTestId("answer-text-1")).toHaveValue(
      "V5 UI Advanced answer B",
    )
    await expect(
      page.locator('input[name="questions.0.time"]:visible'),
    ).toHaveValue("31")
    await check(
      "Advanced reflects real SDK return",
      await questionField().inputValue(),
      "V5 MCP final return",
    )
    await screenshot("advanced-refreshed")
    const observed = await observeNative("Refreshed both modes")
    await check(
      "UI refresh preserves acknowledged MCP revision",
      observed.data.revision,
      returned.revision,
    )
    await check(
      "UI refresh preserves acknowledged native digest",
      observed.data.baseDigest,
      returned.baseDigest,
    )
  }

  await check("Browser has no uncaught page errors", report.errors, [])
  await verifyPin("after browser chain")
  report.passed = true
  report.completedAt = new Date().toISOString()
} catch (error) {
  report.failedStage = stage
  report.error = scrub(error.stack || error).slice(0, 3500)

  if (page) {
    await screenshot("failure").catch(() => undefined)
    report.visibleFields = await page
      .locator("input,textarea")
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.getClientRects().length)
          .map((node) => ({
            name: node.name,
            testid: node.getAttribute("data-testid"),
            type: node.type,
            value: node.type === "password" ? "[redacted]" : node.value,
          })),
      )
      .catch(() => [])
  }

  process.exitCode = 1
} finally {
  if (browser) {
    await browser.close()
  }

  await checkpoint()
  console.log(
    JSON.stringify({
      phase,
      passed: report.passed,
      checks: report.checks.length,
      failedStage: report.failedStage,
      report: reportPath,
      quizId,
    }),
  )
}
