import { spawnSync } from "node:child_process"
import { test, expect, type Page, type Locator } from "@playwright/test"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import { tadaShowV1Schema } from "../../../../src/core"

const evidenceInput = process.env.TQL_COVER_EVIDENCE

if (!evidenceInput?.includes("opening-cover-e17-20261209")) {
  throw new Error("Owned evidence path required")
}

const evidence = evidenceInput
const ids = [
  "perfect-pair",
  "birthday-spotlight",
  "through-the-years",
  "the-big-12",
]
const mail = fileURLToPath(
  new URL("../../../../.site-test-config/test-mail.json", import.meta.url),
)
const measures: unknown[] = []
const publicPreviewSchema = z.object({ show: tadaShowV1Schema })
const testMailSchema = z.record(z.string(), z.object({ code: z.string() }))

function openingScene(show: z.infer<typeof tadaShowV1Schema>) {
  const card = show.cards.find((candidate) => candidate.kind === "opening")

  if (!card) {
    throw new Error("Public fixture must include an opening scene")
  }

  return card
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  })
}
async function capture(page: Page, name: string, cover?: Locator) {
  await settle(page)
  await page.screenshot({
    path: join(evidence, "screenshots", `${name}.png`),
    fullPage: true,
  })

  if (cover) {
    await cover.screenshot({
      path: join(evidence, "screenshots", `${name}-stage.png`),
    })
    const geometry = await cover.evaluate((node) => {
      const rect = node.getBoundingClientRect()

      return {
        width: rect.width,
        height: rect.height,
        top: rect.top,
        left: rect.left,
        viewport: { width: innerWidth, height: innerHeight },
        page: {
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        },
        text: Array.from(node.querySelectorAll("[data-studio-element]"))
          .filter((el) => el.tagName !== "IMG")
          .map((el) => ({
            role: el.getAttribute("data-studio-element"),
            text: el.textContent,
            bounds: (() => {
              const r = el.getBoundingClientRect()

              return {
                left: r.left,
                top: r.top,
                right: r.right,
                bottom: r.bottom,
              }
            })(),
            fitOverflow: el.querySelector('[data-fit-overflow="true"]')
              ? "true"
              : "false",
          })),
      }
    })
    measures.push({ name, ...geometry })
    writeFileSync(
      join(evidence, "cover-geometry.json"),
      JSON.stringify(measures, null, 2),
    )
    expect(geometry.width).toBeGreaterThan(150)
    expect(geometry.height).toBeGreaterThan(70)
    expect(geometry.text.some((x) => x.fitOverflow === "true")).toBe(false)
  }
}
async function opening(page: Page) {
  const stage = page
    .locator('[data-native-application-preview][data-preview-ready="true"]')
    .first()
  await expect(stage).toBeVisible({ timeout: 30000 })
  const preview = page.getByRole("dialog").filter({ has: stage })
  const playback = preview.getByTestId("game-preview-play-pause")
  const pauseLabel = /^(?:Pause|השהיה)$/u

  if (
    (await playback.count()) &&
    pauseLabel.test((await playback.getAttribute("aria-label")) ?? "")
  ) {
    await playback.click()
    await expect(playback).not.toHaveAttribute("aria-label", pauseLabel)
  }

  const chapters = preview
    .locator('.game-preview-timeline input[type="range"]')
    .first()
  await expect(chapters).toBeEnabled()
  // The public quick preview can advance while artwork and fonts are loading.
  // Seek to the opening by its position rather than advancing from that frame.
  await chapters.press("Home")
  await expect(chapters).toHaveValue("0")
  const cover = stage.getByTestId("theme-opening-cover")
  await expect(cover).toBeVisible()
  await expect(cover).toHaveAttribute("data-artwork-state", "ready")

  return cover
}

async function captureAuthoredFill(page: Page, name: string) {
  const stage = page
    .getByTestId("studio-scene-preview-stage")
    .getByTestId("tadazz-stage")
  const intro = stage.getByTestId("tadazz-intro-screen")
  await expect(intro.locator("[data-backdrop-fill=solid]")).toHaveCount(1)
  await settle(page)
  const png = await stage.screenshot({
    path: join(evidence, "screenshots", `${name}-stage.png`),
  })
  const decoded = spawnSync(
    "/usr/bin/ffmpeg",
    [
      "-v",
      "error",
      "-threads",
      "1",
      "-i",
      "pipe:0",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "pipe:1",
    ],
    { input: png, maxBuffer: 16 * 1024 * 1024 },
  )
  expect(decoded.status, decoded.stderr.toString()).toBe(0)
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  const samples = [
    [0.08, 0.08],
    [0.92, 0.08],
    [0.92, 0.92],
  ].map(([x, y]) => {
    const at = (Math.floor(y * height) * width + Math.floor(x * width)) * 3
    const rgb = Array.from(decoded.stdout.subarray(at, at + 3))
    expect(rgb).toEqual([18, 76, 89])

    return { x, y, rgb }
  })
  writeFileSync(
    join(evidence, `${name}-painted-pixels.json`),
    JSON.stringify({ width, height, samples }, null, 2),
  )
  await capture(page, name)
}

async function register(page: Page) {
  const address = `cover-${Date.now()}@example.invalid`
  const password = "Local-only-cover-test-2026"
  await page.goto("/signup")
  await page.getByLabel("Email address", { exact: true }).fill(address)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page
    .getByRole("button", { name: "Create free account", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "Check your inbox." }),
  ).toBeVisible()
  const messages = testMailSchema.parse(JSON.parse(readFileSync(mail, "utf8")))
  await page.getByLabel("Six-digit code").fill(messages[address].code)
  await page.getByRole("button", { name: "Verify email", exact: true }).click()
  await expect(
    page.getByText("Email verified. You can now log in.", { exact: true }),
  ).toBeVisible()
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Log in", exact: true }).click()
  await expect(page).toHaveURL(/\/studio$/u)
}
async function importShow(page: Page, show: unknown) {
  await page.goto("/studio/create?import=1")
  await page.getByLabel("Import game file", { exact: true }).setInputFiles({
    name: "cover-acceptance.tada.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(show)),
  })
  await expect(page.getByTestId("show-import-commit")).toBeEnabled()
  await page.getByTestId("show-import-commit").click()
  await expect(page).toHaveURL(/\/manager\/quizz\/[^/]+$/u)
  await page
    .locator('[data-testid="editor-scene-card"][data-scene-kind="opening"]')
    .first()
    .getByTestId("editor-scene-select")
    .click()
}
test.beforeAll(() =>
  mkdirSync(join(evidence, "screenshots"), { recursive: true }),
)
for (const scenario of [
  { name: "desktop-en", locale: "en", viewport: { width: 1440, height: 1000 } },
  { name: "ipad-he", locale: "he", viewport: { width: 1024, height: 768 } },
  { name: "phone-en", locale: "en", viewport: { width: 390, height: 844 } },
]) {
  test(`public original application openings ${scenario.name}`, async ({
    page,
  }) => {
    await page.setViewportSize(scenario.viewport)
    await page.addInitScript(
      (locale) => localStorage.setItem("i18nextLng", locale),
      scenario.locale,
    )
    const errors: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    for (const id of ids) {
      const response = await page.request.get(
        `/api/extensions/preview/public/${id}`,
      )
      expect(response.ok()).toBe(true)
      const payload = publicPreviewSchema.parse(await response.json())
      await page.goto(`/?view=preview&game=${id}`, {
        waitUntil: "domcontentloaded",
      })
      const cover = await opening(page)
      await expect(cover).toHaveAttribute("data-opening-theme", id)
      await expect(cover).toHaveAttribute("data-opening-version", "1.1.0")
      await expect(cover.locator('[data-studio-element="title"]')).toHaveText(
        openingScene(payload.show).title,
      )
      await capture(page, `public-${id}-${scenario.name}`, cover)
    }
    expect(errors).toEqual([])
  })
}
test("real editor imported cover, title edit, save, reopen and native play", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "en"))
  await register(page)
  const response = await page.request.get(
    "/api/extensions/preview/public/perfect-pair",
  )
  expect(response.ok()).toBe(true)
  const { show } = publicPreviewSchema.parse(await response.json())
  show.title = "Cover acceptance — isolated"
  await importShow(page, show)
  const viewport = page.getByTestId("studio-scene-preview-stage")
  const cover = viewport.getByTestId("theme-opening-cover").first()
  await expect(cover).toBeVisible({ timeout: 30000 })
  await expect(cover).toHaveAttribute("data-artwork-state", "ready")
  await capture(page, "editor-original-perfect-pair", cover)

  if (!(await page.getByTestId("scene-title-input").isVisible())) {
    await page.getByTestId("editor-panel-toggle-edit").click()
  }

  const title = "חתונת משפחות כהן ולוי"
  await page.getByTestId("scene-title-input").fill(title)
  await expect(cover.locator('[data-studio-element="title"]')).toHaveText(title)
  await page.getByTestId("editor-save-btn").click()
  await expect(page.getByTestId("editor-save-status")).toHaveText("Saved")
  await page.reload()
  await page
    .locator('[data-testid="editor-scene-card"][data-scene-kind="opening"]')
    .first()
    .getByTestId("editor-scene-select")
    .click()
  await expect(cover.locator('[data-studio-element="title"]')).toHaveText(title)
  await capture(page, "editor-saved-custom-he-title", cover)
  await page.getByTestId("editor-preview-btn").click()
  const dialog = page.getByRole("dialog", { name: "Game preview", exact: true })
  const chapters = dialog.getByRole("combobox", {
    name: "Chapters",
    exact: true,
  })
  const playback = dialog.getByTestId("game-preview-play-pause")
  await expect(playback).toBeEnabled()

  if ((await playback.getAttribute("aria-label")) === "Pause") {
    await playback.click()
  }

  await expect(playback).toBeEnabled()
  await expect(playback).toHaveAttribute("aria-label", "Resume")
  await expect(chapters).toBeEnabled()
  await chapters.selectOption({ index: 0 })
  await expect(playback).toBeEnabled()
  await expect(playback).toHaveAttribute("aria-label", "Resume")
  await playback.click()
  await expect(playback).toHaveAttribute("aria-label", "Pause")
  await expect(playback).toBeEnabled()
  await playback.click()
  await expect(playback).toBeEnabled()
  await expect(playback).toHaveAttribute("aria-label", "Resume")
  const previewCover = await opening(page)
  await expect(
    previewCover.locator('[data-studio-element="title"]'),
  ).toHaveText(title)
  await capture(page, "private-native-play-custom-he-title", previewCover)
})
test("real editor preserves authored background on imported opening", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.addInitScript(() => localStorage.setItem("i18nextLng", "en"))
  await register(page)
  const response = await page.request.get(
    "/api/extensions/preview/public/the-big-12",
  )
  const { show } = publicPreviewSchema.parse(await response.json())
  show.title = "Custom background — isolated"
  const first = openingScene(show)
  first.title = "Authored background stays"
  first.background = {
    fill: { kind: "solid", color: "#124c59" },
    fit: "cover",
    position: "center",
    overlayOpacity: 0,
  }
  await importShow(page, show)
  const viewport = page.getByTestId("studio-scene-preview-stage")
  await expect(
    viewport.locator('[data-editor-preview-renderer="application-native"]'),
  ).toBeVisible({ timeout: 30000 })
  await expect(viewport.getByTestId("theme-opening-cover")).toHaveCount(0)
  await expect(viewport).toContainText("Authored background stays")
  await captureAuthoredFill(page, "editor-authored-background")
  await page.getByTestId("editor-save-btn").click()
  await expect(page.getByTestId("editor-save-status")).toHaveText("Saved")
  await page.reload()
  await page
    .locator('[data-testid="editor-scene-card"][data-scene-kind="opening"]')
    .first()
    .getByTestId("editor-scene-select")
    .click()
  await expect(viewport).toContainText("Authored background stays")
  await expect(viewport.getByTestId("theme-opening-cover")).toHaveCount(0)
  await captureAuthoredFill(page, "editor-authored-background-reopened")
})
