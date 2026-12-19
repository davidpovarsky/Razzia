import { execFile } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { hostname } from "node:os"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { expect, test, type Page, type Route } from "@playwright/test"

const releaseTool = fileURLToPath(new URL(
  "../../../../../deploy/continuous/release.py", import.meta.url,
))
const run = promisify(execFile)

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing staged rollout fixture setting ${name}`)
  return value
}

function isSave(url: string): boolean {
  return /^\/api\/extensions\/quizzes\/[^/]+$/u.test(new URL(url).pathname)
}

function assetFingerprint(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex")
}

async function saveAcrossRouteChange(
  page: Page,
  nextTitle: string,
  changeRoute: () => Promise<void>,
): Promise<void> {
  const title = page.getByPlaceholder("Quizz title...")
  const releaseResponse = Promise.withResolvers<void>()
  let submittedStatus: number | undefined
  let writes = 0
  const handler = async (route: Route) => {
    if (route.request().method() !== "PUT" || !isSave(route.request().url())) {
      await route.continue()
      return
    }
    writes += 1
    try {
      const result = await route.fetch()
      submittedStatus = result.status()
      // Hold the actual response. The authenticated request reaches the real
      // staged app, and the old tab still has an unacknowledged save at promotion.
      await releaseResponse.promise
      await route.fulfill({ response: result })
    } catch {
      submittedStatus = 0
      await route.abort().catch(() => undefined)
    }
  }
  const match = (url: URL) => isSave(url.href)
  await page.route(match, handler)
  const document = page.url()
  try {
    await title.fill(nextTitle)
    await expect(title).toHaveValue(nextTitle)
    if (writes === 0) {
      // Auto-save can disable this button while the fixture is holding the
      // response. Do not wait for a second click in that state.
      await page.getByTestId("editor-save-btn").evaluate((element) => {
        if (element instanceof HTMLButtonElement && !element.disabled) element.click()
      })
    }
    await expect.poll(() => submittedStatus).toBe(200)
    await changeRoute()
    await expect(page).toHaveURL(document)
    await expect(title).toHaveValue(nextTitle)
    const response = page.waitForResponse((result) => (
      result.request().method() === "PUT" && isSave(result.url())
    ))
    releaseResponse.resolve()
    expect((await response).status()).toBe(200)
    expect(writes).toBe(1)
  } finally {
    releaseResponse.resolve()
    if (!page.isClosed()) await page.unroute(match, handler)
  }
}

test("a live authenticated editor preserves pending saves and assets across promotion and rollback", async ({ browser }) => {
  test.skip(!process.env.TADAZZ_RELEASE_E2E_ORIGIN, "Requires an isolated dual-generation Tadazz fixture")
  test.setTimeout(90_000)
  expect(hostname()).toBe("development-server")
  const origin = new URL(required("TADAZZ_RELEASE_E2E_ORIGIN"))
  if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1" || origin.username || origin.password) {
    throw new Error("The staged browser rollout fixture must use the development loopback gateway")
  }
  const editor = new URL(required("TADAZZ_RELEASE_E2E_EDITOR"), origin)
  expect(editor.origin).toBe(origin.origin)
  const state = required("TADAZZ_RELEASE_E2E_STATE")
  const receipt = required("TADAZZ_RELEASE_E2E_RECEIPT")
  const storageState = required("TADAZZ_RELEASE_E2E_STORAGE_STATE")
  const context = await browser.newContext({ storageState })
  const old = await context.newPage()
  const errors: string[] = []
  const recordError = (message: Error) => errors.push(message.message)
  old.on("pageerror", recordError)
  try {
    expect((await old.goto(editor.href))?.status()).toBe(200)
    await expect(old.getByPlaceholder("Quizz title...")).toHaveValue(
      required("TADAZZ_RELEASE_E2E_SEED_TITLE"),
    )
    const oldScripts = await old.locator("script[src]").evaluateAll((scripts) => (
      scripts.map((script) => (script as HTMLScriptElement).src)
    ))
    const asset = oldScripts.find((url) => new URL(url).origin === origin.origin && /\.js(?:\?|$)/u.test(url))
    if (!asset) throw new Error("The real editor did not load a same-origin JavaScript asset")
    const priorAsset = await context.request.get(asset)
    expect(priorAsset.ok()).toBe(true)
    const oldAssetDigest = assetFingerprint(await priorAsset.body())

    const firstTitle = `Release acceptance ${randomUUID()}`
    await saveAcrossRouteChange(old, firstTitle, async () => {
      await run("python3", [releaseTool, "promote", "--state", state, "--receipt", receipt], { timeout: 15_000 })
      const [home, health, oldAsset] = await Promise.all([
        context.request.get(new URL("/", origin).href),
        context.request.get(new URL("/api/health", origin).href),
        context.request.get(asset),
      ])
      expect(home.status()).toBe(200)
      expect(health.status()).toBe(200)
      expect(oldAsset.status()).toBe(200)
      expect(assetFingerprint(await oldAsset.body())).toBe(oldAssetDigest)
    })

    const fresh = await context.newPage()
    fresh.on("pageerror", recordError)
    expect((await fresh.goto(editor.href))?.status()).toBe(200)
    await expect(fresh.getByPlaceholder("Quizz title...")).toHaveValue(firstTitle)

    const nextTitle = `Release rollback acceptance ${randomUUID()}`
    await saveAcrossRouteChange(fresh, nextTitle, async () => {
      await run("python3", [releaseTool, "rollback", "--state", state], { timeout: 15_000 })
    })
    expect((await old.reload())?.status()).toBe(200)
    await expect(old.getByPlaceholder("Quizz title...")).toHaveValue(nextTitle)
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
})
