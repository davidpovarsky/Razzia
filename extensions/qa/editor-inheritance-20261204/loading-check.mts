import { chromium, expect } from "@playwright/test"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { resolve } from "node:path"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import assert from "node:assert/strict"
const root = resolve(import.meta.dirname, "../../..")
const locale = process.env.QA_LOCALE ?? "en"
const label = process.env.QA_LABEL ?? `loading-neutral-${locale}`
const out = resolve(root, ".presentation-themes-evidence/editor-qa", label)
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
const liveSource = await readFile(
  resolve(
    root,
    "extensions/src/presentation/show-library-preview/live-editor-stage.tsx",
  ),
  "utf8",
)
const browser = await chromium.launch({
  executablePath: "/opt/credit-monitor/browser/chrome",
  headless: true,
  args: ["--no-sandbox"],
})
const page = await browser.newPage({
  baseURL: "http://127.0.0.1:3390",
  viewport: { width: 1440, height: 1000 },
  locale: locale === "he" ? "he-IL" : "en-US",
})
const errors: string[] = []
page.on("pageerror", (error) => errors.push(String(error.stack ?? error)))
page.on("console", (message) => {
  if (
    message.type() === "error" &&
    !message.text().startsWith("Failed to load resource")
  ) {
    errors.push(message.text())
  }
})
let release: () => void = () => undefined
const gate = new Promise<void>((fulfil) => {
  release = fulfil
})
let blocked = 0,
  modulePath = "",
  during: unknown = undefined,
  after: unknown = undefined,
  failure: string | undefined = undefined
await page.route(/\/application-preview-stage\.tsx(?:\?|$)/u, async (route) => {
  blocked += 1
  modulePath = new URL(route.request().url()).pathname
  console.log(
    JSON.stringify({
      step: "native module deliberately held",
      path: modulePath,
      at: new Date().toISOString(),
    }),
  )
  await gate
  await route.continue().catch(() => undefined)
})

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
  await page.addInitScript(
    ({ token, locale: selectedLocale }) => {
      localStorage.setItem("token", token)
      localStorage.setItem("i18nextLng", selectedLocale)
    },
    { token: session.token, locale },
  )
  await page.goto(`/manager/quizz/${quizId}`, {
    waitUntil: "domcontentloaded",
  })
  await page
    .getByTestId("editor-save-btn")
    .waitFor({ state: "visible", timeout: 120000 })
  await expect.poll(() => blocked, { timeout: 30000 }).toBeGreaterThan(0)
  const preview = page.getByTestId("question-preview-native-stage")
  await expect(preview).toBeVisible()
  await expect
    .poll(async () => (await preview.innerText()).length, { timeout: 10000 })
    .toBeGreaterThan(0)
  during = await preview.evaluate((previewElement) => ({
    loading:
      previewElement
        .querySelector("[data-editor-preview-loading]")
        ?.textContent.trim() ?? null,
    fallbackReason:
      previewElement
        .querySelector("[data-editor-preview-fallback]")
        ?.getAttribute("data-editor-preview-fallback-reason") ?? null,
    legacyNodes: previewElement.querySelectorAll(
      "[data-testid=native-game-surface]",
    ).length,
    nativeNodes: previewElement.querySelectorAll(".tzv4-stage").length,
    text: previewElement.textContent.trim().slice(0, 1000),
  }))
  await page.screenshot({ path: resolve(out, "while-module-held.png") })
  release()
  await expect(preview.locator(".tzv4-stage")).toHaveAttribute(
    "data-original-family",
    "family-mixup",
    { timeout: 60000 },
  )
  after = await preview.evaluate((previewElement) => ({
    loading: previewElement.querySelectorAll("[data-editor-preview-loading]")
      .length,
    fallback: previewElement.querySelectorAll("[data-editor-preview-fallback]")
      .length,
    native: previewElement
      .querySelector(".tzv4-stage")
      ?.getAttribute("data-original-family"),
  }))
  await page.screenshot({ path: resolve(out, "after-module-ready.png") })
  const state = during as {
    loading: string | null
    fallbackReason: string | null
    legacyNodes: number
    nativeNodes: number
  }
  assert(
    state.loading,
    "Valid native preview must show a localized loading status while its module is pending",
  )
  assert.equal(
    state.fallbackReason,
    null,
    "Loading must not be mislabeled renderer-unavailable",
  )
  assert.equal(
    state.legacyNodes,
    0,
    "Valid selected theme must not flash generic legacy stage",
  )
  assert.equal(state.nativeNodes, 0)

  if (locale === "he") {
    assert(/[\u0590-\u05ff]/u.test(state.loading), "Hebrew loading status")
  }

  assert.deepEqual(after, { loading: 0, fallback: 0, native: "family-mixup" })
  assert.deepEqual(errors, [])
} catch (error) {
  failure = String((error as Error).stack ?? error)
  await page
    .screenshot({ path: resolve(out, "failure.png") })
    .catch(() => undefined)
} finally {
  release()
  await browser.close()
}

const receipt = {
  at: new Date().toISOString(),
  status: failure ? "failed" : "passed",
  locale,
  source: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  liveEditorSourceSha256: createHash("sha256").update(liveSource).digest("hex"),
  quizId,
  blocked,
  modulePath,
  during,
  after,
  errors,
  failure,
}
await writeFile(resolve(out, "receipt.json"), JSON.stringify(receipt, null, 2))
console.log(JSON.stringify(receipt))

if (failure) {
  process.exitCode = 1
}
