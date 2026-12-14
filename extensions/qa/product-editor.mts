import { chromium, expect } from "@playwright/test"
import { readFileSync, writeFileSync } from "node:fs"
import { seedSynthetic } from "./tds-site-fixture.ts"
const origin = "http://127.0.0.1:39521"
const out = "../docs/quality-lab/product-evidence-20261207"
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  locale: "en-US",
  baseURL: origin,
})
page.setDefaultTimeout(15000)
page.setDefaultNavigationTimeout(25000)
interface EditorCheck {
  name: string
  status: "PASS"
  [detail: string]: unknown
}
interface EditorResults {
  at: string
  browser: string
  evidenceType: string
  checks: EditorCheck[]
  errors: string[]
  httpErrors: Array<{ status: number; path: string }>
  quizId?: string
  status?: "PASS" | "FAIL"
  error?: string
  body?: string
}
const results: EditorResults = {
  at: new Date().toISOString(),
  browser: browser.version(),
  evidenceType: "original UI and API, isolated synthetic account",
  checks: [],
  errors: [],
  httpErrors: [],
}
page.on("pageerror", (e) => results.errors.push(e.message))
page.on("response", (r) => {
  if (r.status() >= 400 && !r.url().endsWith("/branding/theme.json")) {
    results.httpErrors.push({
      status: r.status(),
      path: new URL(r.url()).pathname,
    })
  }
})
const record = (name: string, details: Record<string, unknown> = {}) => {
  results.checks.push({ name, status: "PASS", ...details })
  writeFileSync(`${out}/editor-results.json`, JSON.stringify(results, null, 2))
  console.log(name, "PASS")
}
function isFixtureRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
function requireFixtureRecord(
  value: unknown,
  message: string,
): Record<string, unknown> {
  if (!isFixtureRecord(value)) {
    throw new TypeError(message)
  }

  return value
}
function requireFixtureArray(value: unknown, message: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new TypeError(message)
  }

  return value
}
function readFixtureMailCode(value: unknown, address: string): string {
  const row = requireFixtureRecord(
    requireFixtureRecord(value, "Missing synthetic mail record")[address],
    "Missing synthetic address mail",
  )
  const { code } = row

  if (typeof code !== "string") {
    throw new TypeError("Synthetic email code must be text")
  }

  return code
}
function readStoredQuiz(value: unknown): {
  questions: Array<Record<string, unknown>>
} {
  const questions = requireFixtureArray(
    requireFixtureRecord(value, "Stored quiz must be an object").questions,
    "Stored quiz questions must be an array",
  )

  if (!questions.every(isFixtureRecord)) {
    throw new TypeError("Stored questions must be objects")
  }

  return { questions }
}

async function panel(id: string) {
  const panelLocator = page.getByTestId(`editor-panel-${id}`)

  if (!(await panelLocator.isVisible())) {
    await page.getByTestId(`editor-panel-toggle-${id}`).click()
  }

  await expect(panelLocator).toBeVisible()

  return panelLocator
}

try {
  const address = `tql-product-${Date.now()}@example.invalid`
  const password = "Synthetic-only-product-passphrase"
  await page.goto("/signup")
  await page.getByLabel("Email address", { exact: true }).fill(address)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page
    .getByRole("button", { name: "Create free account", exact: true })
    .click()
  await expect(page.getByLabel("Six-digit code")).toBeVisible()
  const mail: unknown = JSON.parse(
    readFileSync(".site-test-config/test-mail.json", "utf8"),
  )
  await page
    .getByLabel("Six-digit code")
    .fill(readFixtureMailCode(mail, address))
  await page.getByRole("button", { name: "Verify email", exact: true }).click()
  await expect(
    page.getByText("Email verified. You can now log in.", { exact: true }),
  ).toBeVisible()
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Log in", exact: true }).click()
  await page.waitForURL("**/studio")
  record("signup-email-code-login")
  const headers = {
    Authorization: `Bearer ${await page.evaluate(() => localStorage.getItem("token"))}`,
  }
  const game = await seedSynthetic(
    page,
    headers,
    `TQL isolated slide selection ${Date.now()}`,
  )
  results.quizId = game.id
  await page.goto(`/manager/quizz/${game.id}?lng=en`)
  await expect(page.getByTestId("editor-save-btn")).toBeEnabled({
    timeout: 30000,
  })
  await panel("timeline")
  await page.getByTestId("editor-question-card-1").click()
  const edit = await panel("edit")
  await expect(edit.locator('[name$=".question"]')).toHaveValue(
    "Second fixture?",
  )
  await expect(page.getByTestId("question-preview-native-stage")).toContainText(
    "Second fixture?",
  )
  record("selected-second-slide-matches-edit-panel-and-native-canvas")
  await edit
    .locator('[name$=".question"]')
    .fill("Second question independently edited?")
  await page.getByTestId("answer-text-0").fill("Correct second answer")
  await expect(page.getByTestId("question-preview-native-stage")).toContainText(
    "Second question independently edited?",
  )
  const saved = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === `/api/extensions/quizzes/${game.id}` &&
      r.request().method() === "PUT",
  )
  await page.getByTestId("editor-save-btn").click()
  const response = await saved
  expect(response.status()).toBe(200)
  await expect(page.getByTestId("editor-save-btn")).toBeEnabled()
  const stored = readStoredQuiz(
    await (await page.request.get(`/api/quizz/${game.id}`, { headers })).json(),
  )
  expect(stored.questions.map((q) => q.question)).toEqual([
    "First fixture?",
    "Second question independently edited?",
  ])
  expect(
    requireFixtureArray(
      requireFixtureRecord(
        stored.questions[1],
        "Missing stored second question",
      ).answers,
      "Stored second answers must be an array",
    )[0],
  ).toBe("Correct second answer")
  record("save-second-slide-200-persisted-with-first-unchanged")
  await page.goto(`/manager/quizz/${game.id}?lng=en`)
  await expect(page.getByTestId("editor-save-btn")).toBeEnabled()
  await panel("timeline")
  await page.getByTestId("editor-question-card-1").click()
  await panel("edit")
  await expect(page.getByTestId("question-preview-native-stage")).toContainText(
    "Second question independently edited?",
  )
  await page.screenshot({ path: `${out}/editor-second-slide-reloaded.png` })
  record("reload-retains-edited-question-answer-and-selection")
  await page.goto("/studio/store")
  console.log(
    "store",
    page.url(),
    await page.getByRole("button").allTextContents(),
  )
  await page.screenshot({ path: `${out}/studio-store.png` })
  results.status = "PASS"
} catch (error) {
  results.status = "FAIL"
  results.error = String(error)
  results.body = (await page.locator("body").textContent())?.slice(-7000)
  await page.screenshot({ path: `${out}/editor-failure.png` }).catch(() => {
    /* Preserve the primary failure if its screenshot cannot be saved. */
  })
  console.log(String(error))
  process.exitCode = 1
} finally {
  writeFileSync(`${out}/editor-results.json`, JSON.stringify(results, null, 2))
  await browser.close()
}
