import { expect, test, type Page, type Locator } from "@playwright/test"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { tadaShowV1Schema, preflightShowImport } from "../../../../src/core"

const evidence = process.env.TADAZZ_RESPONSIVE_EVIDENCE

if (!evidence) {
  throw new Error("Owned responsive evidence directory required")
}

const mail = fileURLToPath(
  new URL("../../../../.site-test-config/test-mail.json", import.meta.url),
)
const password = "Local-responsive-acceptance-2026"
const cases = [
  {
    name: "chromium-phone-en",
    locale: "en",
    viewport: { width: 390, height: 844 },
  },
  {
    name: "chromium-tablet-he",
    locale: "he",
    viewport: { width: 820, height: 1180 },
  },
  {
    name: "chromium-desktop-en",
    locale: "en",
    viewport: { width: 1440, height: 900 },
  },
  {
    name: "webkit-tablet-portrait-he",
    locale: "he",
    viewport: { width: 768, height: 1024 },
  },
  {
    name: "webkit-tablet-landscape-he",
    locale: "he",
    viewport: { width: 1024, height: 768 },
  },
] as const

async function register(page: Page) {
  const address = `responsive-${Date.now()}-${Math.floor(
    Math.random() * 10000,
  )}@example.invalid`
  await page.goto("/signup")
  await page.getByLabel("Email address", { exact: true }).fill(address)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page
    .getByRole("button", { name: "Create free account", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "Check your inbox." }),
  ).toBeVisible()
  const messages = JSON.parse(readFileSync(mail, "utf8")) as Record<
    string,
    { code: string }
  >
  await page.getByLabel("Six-digit code").fill(messages[address].code)
  await page.getByRole("button", { name: "Verify email", exact: true }).click()
  await expect(
    page.getByText("Email verified. You can now log in.", { exact: true }),
  ).toBeVisible()
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Log in", exact: true }).click()
  await expect(page).toHaveURL(/\/studio$/u)
}

function show(locale: "he" | "en") {
  const he = locale === "he"
  const title = he
    ? "בדיקת תצוגה מלאה של משחק עם כותרת ארוכה במיוחד במסכי הכנה ותצוגה מקדימה"
    : "Responsive rehearsal — A complete round with a deliberately long title for visual review"
  const mediaTitle = he
    ? "בדיקת ניווט בתוך וידאו"
    : "Seek within media acceptance"
  const value = tadaShowV1Schema.parse({
    format: "tada-show",
    version: 1,
    title,
    defaults: {
      showTheme: { id: "tadazz-classic", version: "1.0.0", overrides: {} },
      advanceMode: "manual",
    },
    cards: [
      {
        key: "opening",
        kind: "transition",
        title,
        durationMs: 4000,
        advance: "manual",
      },
      {
        key: "media",
        kind: "media",
        title: mediaTitle,
        mediaType: "video",
        mediaUrl: "/tadazz-show/family-mixup/media/whisk-reveal.mp4",
        durationMs: 10000,
        advance: "manual",
        muted: true,
        showControls: false,
      },
      ...[1, 2, 3].map((number) => ({
        key: `question-${number}`,
        kind: "quiz",
        questionType: "single",
        question: he
          ? `שאלת קבלה ${number}: איזו תשובה נשמרת אחרי תצוגה מקדימה?`
          : `Acceptance question ${
              number
            }: which answer survives a private rehearsal?`,
        answers: [
          { text: he ? "התשובה המקורית" : "The original answer" },
          { text: he ? "תשובה שנייה" : "A second answer" },
        ],
        correctAnswers: [1],
        timeSeconds: 20,
        cooldownSeconds: 3,
      })),
      {
        key: "closing",
        kind: "transition",
        title: he ? "כל הנתונים נשמרו" : "All authored data preserved",
        durationMs: 4000,
        advance: "manual",
      },
    ],
    settings: [],
  })

  return { value, title, mediaTitle }
}

async function persisted(page: Page, quizId: string) {
  const token = await page.evaluate(() => localStorage.getItem("token"))

  if (!token) {
    throw new Error("Original synthetic account session required")
  }

  const headers = { Authorization: `Bearer ${token}` }
  const base = await page.request.get(`/api/quizz/${quizId}`, { headers })
  const sidecar = await page.request.get(`/api/extensions/quizzes/${quizId}`, {
    headers,
  })
  expect(base.ok()).toBe(true)
  expect(sidecar.ok()).toBe(true)

  const quizz: unknown = await base.json()
  const extras: unknown = await sidecar.json()

  return { quizz, extras }
}

async function geometry(locator: Locator) {
  return locator.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const element = node as HTMLElement
    const parent = element.parentElement!.getBoundingClientRect()

    return {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      right: box.right,
      bottom: box.bottom,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      parentRight: parent.right,
      parentLeft: parent.left,
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
    }
  })
}
async function screenshot(page: Page, name: string) {
  const path = join(evidence!, "screenshots", `${name}.png`)
  await page.screenshot({ path, fullPage: false })

  return {
    path,
    sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
  }
}
async function settledGeometry(locator: Locator, label: string) {
  const samples: Array<Awaited<ReturnType<typeof geometry>>> = []
  let stable = 0
  await expect
    .configure({ soft: true })
    .poll(
      async () => {
        const current = await geometry(locator)
        const previous = samples.at(-1)
        samples.push(current)
        const same =
          previous &&
          (["x", "y", "width", "height"] as const).every(
            (key) => Math.abs(current[key] - previous[key]) < 0.5,
          )
        stable = same ? stable + 1 : 0

        return (
          stable >= 2 &&
          current.x >= -1 &&
          current.y >= -1 &&
          current.right <= current.viewportWidth + 1 &&
          current.bottom <= current.viewportHeight + 1
        )
      },
      {
        message: `${label} settles inside viewport`,
        timeout: 2500,
        intervals: [100],
      },
    )
    .toBe(true)

  return samples
}
async function inViewport(locator: Locator, label: string) {
  await expect(locator, label).toBeVisible()
  const box = await geometry(locator)
  expect.soft(box.x, `${label} left`).toBeGreaterThanOrEqual(-1)
  expect
    .soft(box.right, `${label} right`)
    .toBeLessThanOrEqual(box.viewportWidth + 1)
  expect.soft(box.y, `${label} top`).toBeGreaterThanOrEqual(-1)
  expect
    .soft(box.bottom, `${label} bottom`)
    .toBeLessThanOrEqual(box.viewportHeight + 1)

  return box
}
test.beforeAll(() =>
  mkdirSync(join(evidence, "screenshots"), { recursive: true }),
)

for (const scenario of cases) {
  test.describe(scenario.name, () => {
    test.use({ viewport: scenario.viewport, deviceScaleFactor: 1 })
    test("actual editor, preparation and owned rehearsal remain usable and preserve authored data", async ({
      page,
    }, testInfo) => {
      const errors: string[] = [],
        images: unknown[] = [],
        observations: Record<string, unknown> = {}
      page.on("pageerror", (error) => errors.push(error.message))
      await register(page)
      const fixture = show(scenario.locale)
      const bytes = Buffer.from(JSON.stringify(fixture.value))
      expect(preflightShowImport(bytes, "responsive.tada.json").ok).toBe(true)
      await page.goto("/studio/create?import=1")
      await page.getByLabel("Import game file", { exact: true }).setInputFiles({
        name: "responsive.tada.json",
        mimeType: "application/json",
        buffer: bytes,
      })
      await expect(page.getByTestId("show-import-commit")).toBeEnabled()
      await page.getByTestId("show-import-commit").click()
      await expect(page).toHaveURL(/\/manager\/quizz\/[^/]+$/u)
      const quizId = new URL(page.url()).pathname.split("/").at(-1)!
      await page.getByTestId("editor-save-btn").click()
      await expect(page.getByTestId("editor-save-status")).toHaveText(
        /^(?:Saved|נשמר)$/u,
      )

      if (scenario.locale === "he") {
        await page.evaluate(() => localStorage.setItem("i18nextLng", "he"))
        await page.reload()
      }

      await expect(
        page.locator(
          "[data-editor-preview-renderer=application-native]:not([data-editor-preview-static])",
        ),
      ).toBeVisible()
      await expect(page.locator("[data-editor-preview-loading]")).toHaveCount(0)
      const before = await persisted(page, quizId)
      const time = page.getByTestId("studio-preview-time-readout")
      const timeBox = await geometry(time)
      observations.nativeTime = timeBox
      images.push(await screenshot(page, `${scenario.name}-native-editor`))
      expect
        .soft(timeBox.right, "native editor time fits its parent")
        .toBeLessThanOrEqual(timeBox.parentRight + 1)
      expect
        .soft(timeBox.x, "native editor time fits its parent left")
        .toBeGreaterThanOrEqual(timeBox.parentLeft - 1)
      expect
        .soft(timeBox.scrollWidth, "native time text is not internally clipped")
        .toBeLessThanOrEqual(timeBox.clientWidth + 1)
      const nativeSeek = page.getByTestId("studio-preview-scrub-bar")
      observations.nativeSeekLabel = await nativeSeek.getAttribute("aria-label")
      await page.goto(`/studio/prepare?quiz=${encodeURIComponent(quizId)}`)
      const panel = page.locator(".site-prepare-fields")
      await expect(panel).toBeVisible()
      await expect(panel.locator(".ux-preflight h3")).toHaveText(fixture.title)
      const poster = panel.locator(".game-preview-poster")
      const trigger = panel.locator(".game-preview-trigger")
      await expect(trigger).toBeEnabled()
      const posterBox = await geometry(poster),
        triggerBox = await geometry(trigger)
      observations.poster = posterBox
      observations.trigger = triggerBox
      observations.prepareScrollWidth = await page.evaluate(
        () => document.documentElement.scrollWidth,
      )
      images.push(await screenshot(page, `${scenario.name}-prepare`))
      expect
        .soft(triggerBox.y, "preview action below cover without overlay")
        .toBeGreaterThanOrEqual(posterBox.bottom - 1)
      expect
        .soft(observations.prepareScrollWidth, "prepare page horizontal fit")
        .toBeLessThanOrEqual(scenario.viewport.width + 1)
      await trigger.click()
      const dialog = page
        .getByTestId("game-viewer-dialog")
        .filter({ visible: true })
      await expect(dialog).toBeVisible()
      await expect(dialog).not.toHaveAttribute("aria-busy", "true")
      await expect(
        dialog.locator(".game-preview-stage > *").first(),
      ).toBeVisible()
      await expect(dialog.locator(".game-preview-message")).toHaveCount(0)
      images.push(await screenshot(page, `${scenario.name}-owned-preview`))
      observations.dialog = await inViewport(dialog, "owned preview dialog")
      const stageBox = await inViewport(
        dialog.locator(".game-viewer-stage"),
        "native stage",
      )
      observations.stage = stageBox
      expect
        .soft(stageBox.width / stageBox.height, "native stage 16:9")
        .toBeCloseTo(16 / 9, 1)
      const controls = [
        "game-preview-previous",
        "game-preview-next",
        "game-preview-play-pause",
        "game-preview-replay",
        "game-preview-sound",
      ]
      for (const id of controls) {
        observations[id] = await inViewport(dialog.getByTestId(id), id)
      }
      const next = dialog.getByTestId("game-preview-next"),
        previous = dialog.getByTestId("game-preview-previous")
      await expect(next).toBeEnabled()
      await next.click()
      await expect(previous).toBeEnabled()
      await previous.click()
      const play = dialog.getByTestId("game-preview-play-pause")
      const label = await play.getAttribute("aria-label")
      await expect(play).toBeEnabled()
      await play.click()
      await expect(play).not.toHaveAttribute("aria-label", label!)
      await play.click()
      const replay = dialog.getByTestId("game-preview-replay")
      await expect(replay).toBeEnabled()
      await replay.click()
      const sound = dialog.getByTestId("game-preview-sound")
      await expect(sound).toBeEnabled()
      const soundLabel = await sound.getAttribute("aria-label")
      await sound.click()
      await expect(sound).not.toHaveAttribute("aria-label", soundLabel!)
      await sound.click()
      const chapters = dialog.getByRole("slider", {
        name: scenario.locale === "he" ? "שלבים" : "Chapters",
        exact: true,
      })
      await expect(chapters).toBeEnabled()
      await chapters.focus()
      await chapters.press("End")
      await expect
        .poll(async () => Number(await chapters.inputValue()))
        .toBe(Number(await chapters.getAttribute("max")))
      await chapters.press("Home")
      await expect(chapters).toHaveValue("0")
      const picker = dialog.getByTestId("game-preview-slide-picker")
      expect
        .soft(await picker.count(), "owned game has explicit slide picker")
        .toBe(1)

      if (await picker.count()) {
        await expect(picker).toBeEnabled()
        const option = picker
          .locator("option")
          .filter({ hasText: fixture.mediaTitle })
        const value = await option.getAttribute("value")
        expect(value).not.toBeNull()
        await picker.selectOption(value)
        const seek = dialog.getByRole("slider", {
          name:
            scenario.locale === "he"
              ? "מעבר למיקום בסרטון הזה"
              : "Seek within this video",
          exact: true,
        })
        await expect(
          seek,
          "actual local video exposes seek range",
        ).toBeVisible()
        const chapterLabel = await chapters.getAttribute("aria-label"),
          mediaLabel = await seek.getAttribute("aria-label")
        observations.sliderLabels = { chapterLabel, mediaLabel }
        expect.soft(chapterLabel).toBeTruthy()
        expect.soft(mediaLabel).toBeTruthy()
        expect.soft(mediaLabel).not.toBe(chapterLabel)
        const mediaMeaning = dialog.locator(
          ".game-preview-media-position > span",
        )
        expect
          .soft(await mediaMeaning.count(), "visible within-video seek label")
          .toBe(1)

        if (await mediaMeaning.count()) {
          await expect(mediaMeaning).toHaveText(mediaLabel!)
        }

        observations.mediaSeekSamples = await settledGeometry(
          seek,
          "media seek",
        )
        observations.mediaSeek = await inViewport(seek, "media seek")
        const mediaBox = await geometry(seek)
        const mediaDialog = await geometry(dialog)
        expect
          .soft(mediaBox.bottom, "media seek clear of dialog lower edge")
          .toBeLessThanOrEqual(mediaDialog.bottom - 6)
        await seek.focus()
        await seek.press("ArrowRight")
        await expect(dialog).not.toHaveAttribute("aria-busy", "true")
        observations.mediaSeekAfterInteractionSamples = await settledGeometry(
          seek,
          "media seek after keyboard interaction",
        )
        observations.mediaSeekAfterInteraction = await inViewport(
          seek,
          "media seek after keyboard interaction",
        )
        images.push(await screenshot(page, `${scenario.name}-media-controls`))
      }

      await dialog.getByTestId("game-viewer-close").click()
      await expect(dialog).toBeHidden()
      expect(
        await persisted(page, quizId),
        "rehearsal did not mutate authored data",
      ).toEqual(before)
      await page.goto(`/manager/quizz/${encodeURIComponent(quizId)}`)
      await expect(
        page.locator(
          "[data-editor-preview-renderer=application-native]:not([data-editor-preview-static])",
        ),
      ).toBeVisible()
      await expect(page.locator("[data-editor-preview-loading]")).toHaveCount(0)
      expect(await persisted(page, quizId)).toEqual(before)
      expect.soft(errors).toEqual([])
      const result = {
        scenario,
        mode: process.env.TADAZZ_RESPONSIVE_MODE ?? "after",
        head: process.env.TADAZZ_RESPONSIVE_HEAD,
        evidenceType: "actual isolated application with native source renderer",
        physicalDevice: false,
        quizId,
        observations,
        errors,
        images,
        authoredDataPreserved: true,
        assertionFailures: testInfo.errors.length,
      }
      writeFileSync(
        join(evidence, `${scenario.name}-acceptance.json`),
        JSON.stringify(result, null, 2),
      )
    })
  })
}

test.describe("chromium-public-preview-he", () => {
  test("published preview keeps the phone CTA and navigation reachable", async ({
    page,
  }, testInfo) => {
    const images: unknown[] = [],
      measurements: unknown[] = []
    const errors: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.addInitScript(() => localStorage.setItem("i18nextLng", "he"))
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto("/?view=preview&game=great-guessoff&lng=he")
      const dialog = page
        .getByTestId("game-viewer-dialog")
        .filter({ visible: true })
      await expect(dialog).toBeVisible()
      await expect(dialog).not.toHaveAttribute("aria-busy", "true")
      await expect(
        dialog.locator(".game-preview-stage > *").first(),
      ).toBeVisible()
      await expect(dialog.locator(".game-preview-message")).toHaveCount(0)
      const chapters = dialog.getByRole("slider", {
        name: "שלבים",
        exact: true,
      })
      await expect(chapters).toBeEnabled()
      await chapters.focus()
      await chapters.press("Home")
      const cta = dialog.getByTestId("catalogue-play-sample")
      await expect(cta).toBeVisible()
      const timelineSamples = await settledGeometry(
        chapters,
        `public chapter slider ${width}`,
      )
      const ctaBox = await geometry(cta),
        timelineBox = await geometry(chapters)
      const chapterOutput = dialog.locator(".game-preview-timeline output")
      await expect(chapterOutput).toBeVisible()
      const outputBox = await inViewport(
        chapterOutput,
        `public chapter label ${width}`,
      )
      const dialogBox = await geometry(dialog)
      expect
        .soft(
          outputBox.bottom,
          `chapter label clear of dialog lower edge ${width}`,
        )
        .toBeLessThanOrEqual(dialogBox.bottom - 6)
      const previous = dialog.getByTestId("game-preview-previous")
      const previousVisible = await previous.isVisible()
      const previousBox = await geometry(previous)
      images.push(await screenshot(page, `chromium-public-he-${width}`))
      expect
        .soft(ctaBox.right, `public CTA right ${width}`)
        .toBeLessThanOrEqual(width + 1)
      expect
        .soft(ctaBox.x, `public CTA left ${width}`)
        .toBeGreaterThanOrEqual(-1)
      expect
        .soft(ctaBox.bottom, `public CTA bottom ${width}`)
        .toBeLessThanOrEqual(845)
      expect
        .soft(ctaBox.scrollWidth, `public CTA own text clipping ${width}`)
        .toBeLessThanOrEqual(ctaBox.clientWidth + 1)
      expect
        .soft(previousVisible, `previous control remains visible at ${width}`)
        .toBe(true)
      expect
        .soft(timelineBox.width, `chapter navigation has usable width ${width}`)
        .toBeGreaterThan(100)
      expect.soft(timelineBox.right).toBeLessThanOrEqual(width + 1)
      expect.soft(timelineBox.x).toBeGreaterThanOrEqual(-1)
      expect.soft(timelineBox.bottom).toBeLessThanOrEqual(845)
      const next = dialog.getByTestId("game-preview-next")
      await expect(next).toBeEnabled()
      await next.click()

      if (previousVisible) {
        await expect(previous).toBeEnabled()
        await previous.click()
      }

      await cta.click({ trial: true })
      measurements.push({
        width,
        ctaBox,
        timelineBox,
        timelineSamples,
        outputBox,
        dialogBox,
        previousVisible,
        previousBox,
      })
      await dialog.getByTestId("game-viewer-close").click()
    }
    expect.soft(errors).toEqual([])
    writeFileSync(
      join(evidence, "public-phone-acceptance.json"),
      JSON.stringify(
        {
          mode: process.env.TADAZZ_RESPONSIVE_MODE ?? "after",
          type: "actual locally served published preview",
          locale: "he",
          physicalDevice: false,
          measurements,
          images,
          errors,
          assertionFailures: testInfo.errors.length,
        },
        null,
        2,
      ),
    )
  })
})
