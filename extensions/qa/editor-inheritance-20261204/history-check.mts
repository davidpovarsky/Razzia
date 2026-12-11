import { chromium, expect } from "@playwright/test"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { resolve } from "node:path"
import { execFileSync } from "node:child_process"
import assert from "node:assert/strict"
import { quizExtrasV2Schema } from "../../src/core/index.ts"

const root = resolve(import.meta.dirname, "../../..")
const out = resolve(root, ".presentation-themes-evidence/editor-qa/history")
await mkdir(out, { recursive: true })
const fixture: unknown = JSON.parse(
  await readFile(
    resolve(
      root,
      ".presentation-themes-evidence/editor-qa/chromium-scope-fixed/receipt.json",
    ),
    "utf8",
  ),
)
assert(
  typeof fixture === "object" &&
    fixture !== null &&
    "status" in fixture &&
    "quizId" in fixture &&
    typeof fixture.quizId === "string",
)
assert.equal(fixture.status, "passed")
const { quizId } = fixture
const bootstrap = await readFile(
  resolve(root, "scripts/qa/start-package-server.ts"),
  "utf8",
)
const password = /const password = "([^"]+)"/.exec(bootstrap)?.[1]
assert(password)
const browser = await chromium.launch({
  executablePath: "/opt/credit-monitor/browser/chrome",
  headless: true,
  args: ["--no-sandbox"],
})
const page = await browser.newPage({
  baseURL: "http://127.0.0.1:3390",
  viewport: { width: 1440, height: 1000 },
  locale: "en-US",
})
const checks: string[] = [],
  errors: string[] = [],
  observations: unknown[] = []
page.on("pageerror", (error) => errors.push(String(error.stack ?? error)))
page.on("console", (message) => {
  if (
    message.type() === "error" &&
    !message.text().startsWith("Failed to load resource")
  ) {
    errors.push(message.text())
  }
})
let failure: string | undefined = undefined

try {
  const login = await page.request.post("/api/accounts/login", {
    data: { email: "package-author@example.invalid", password },
  })
  assert.equal(login.status(), 200)
  const session: unknown = await login.json()
  assert(
    typeof session === "object" &&
      session !== null &&
      "token" in session &&
      typeof session.token === "string",
  )
  await page.addInitScript((token) => {
    localStorage.setItem("token", token)
    localStorage.setItem("i18nextLng", "en")
  }, session.token)
  const headers = { Authorization: `Bearer ${session.token}` }
  const extras = async () => {
    const response = await page.request.get(
      `/api/extensions/quizzes/${quizId}`,
      { headers },
    )
    assert(response.ok())

    const body: unknown = await response.json()
    assert(typeof body === "object" && body !== null && "extras" in body)
    const parsedExtras = quizExtrasV2Schema.parse(body.extras)
    assert.deepEqual(parsedExtras, body.extras)

    return parsedExtras
  }
  const open = async () => {
    await page.goto(`/manager/quizz/${quizId}`, {
      waitUntil: "domcontentloaded",
    })
    await page
      .getByTestId("editor-save-btn")
      .waitFor({ state: "visible", timeout: 120000 })
    await expect(
      page
        .getByTestId("editor-question-card-0")
        .locator("[data-preview-ready=true]"),
    ).toHaveCount(1, { timeout: 40000 })
  }
  const theme = (id: string) =>
    expect(
      page
        .getByTestId("editor-question-card-0")
        .locator("[data-preview-theme]"),
    ).toHaveAttribute("data-preview-theme", id, { timeout: 40000 })
  const history = async (action: "undo" | "redo") => {
    await page.getByTestId("studio-navigation-menu").click()
    await expect(page.getByTestId(`studio-${action}`)).toBeEnabled()
    await page.getByTestId(`studio-${action}`).click()
  }
  await open()
  await theme("family-mixup")
  await page.getByTestId("studio-navigation-menu").click()
  await page.getByTestId("studio-tab-design").click()
  await page
    .getByTestId("show-theme-royal-quiz")
    .getByRole("button", { name: "Use this theme", exact: true })
    .click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Use this theme", exact: true })
    .click()
  await theme("royal-quiz")
  await history("undo")
  await theme("family-mixup")
  await history("redo")
  await theme("royal-quiz")
  await history("undo")
  await theme("family-mixup")
  checks.push(
    "original Undo and Redo controls restore game theme and native thumbnails in both directions",
  )
  await page
    .getByTestId("editor-scene-card")
    .filter({ hasText: "Inherited transition title" })
    .getByTestId("editor-scene-select")
    .first()
    .click()
  const duration = page.getByTestId("scene-duration-seconds-input")
  const title = page.getByTestId("scene-title-input")
  await expect(duration).toHaveValue("7")
  await duration.fill("9")
  await expect(duration).toHaveValue("9")
  await history("undo")
  await expect(duration).toHaveValue("7")
  await expect(title).toHaveValue("Inherited transition title")
  await history("redo")
  await expect(duration).toHaveValue("9")
  await expect(title).toHaveValue("Inherited transition title")
  checks.push("scene duration Undo and Redo retain the independent scene title")
  await page.getByTestId("editor-save-btn").click()
  await expect
    .poll(
      async () =>
        Object.values((await extras()).scenes).some(
          (scene) =>
            scene.kind === "transition" &&
            scene.durationMs === 9000 &&
            scene.title === "Inherited transition title",
        ),
      { timeout: 25000 },
    )
    .toBe(true)
  await open()
  const persisted = await extras()
  assert(persisted.defaults.showTheme)
  assert.equal(persisted.defaults.showTheme.id, "family-mixup")
  const scene = Object.values(persisted.scenes).find(
    (value) => value.kind === "transition",
  )
  assert(scene)
  assert.equal(scene.durationMs, 9000)
  assert.equal(scene.title, "Inherited transition title")
  observations.push({ theme: persisted.defaults.showTheme, scene })
  checks.push("redo result persists through native Save and full editor reload")
  await page
    .getByTestId("editor-scene-card")
    .filter({ hasText: "Inherited transition title" })
    .getByTestId("editor-scene-select")
    .first()
    .click()
  await expect(duration).toHaveValue("9")
  await expect(title).toHaveValue("Inherited transition title")
  await page.screenshot({ path: resolve(out, "scene-redo.png") })
  assert.deepEqual(errors, [])
} catch (error) {
  failure = String((error as Error).stack ?? error)
  await page
    .screenshot({ path: resolve(out, "failure.png") })
    .catch(() => undefined)
  observations.push({
    dom: (await page.locator("body").innerText()).slice(0, 12000),
  })
} finally {
  await browser.close()
}

const receipt = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  source: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  quizId,
  checks,
  errors,
  observations,
  failure,
}
await writeFile(resolve(out, "receipt.json"), JSON.stringify(receipt, null, 2))
console.log(JSON.stringify({ status: receipt.status, checks, errors, failure }))

if (failure) {
  process.exitCode = 1
}
