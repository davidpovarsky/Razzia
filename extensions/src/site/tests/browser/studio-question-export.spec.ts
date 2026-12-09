import { expect, test, type Page, type Locator } from "@playwright/test"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  getSimpleQuestionExportIssue,
  generateSimpleShowWorkbookTemplate,
  isQuizExtrasV2,
  parseTadaShowWorkbook,
  preflightShowImport,
  simpleQuestionExportContent,
  tadaShowV1Schema,
  type QuizExtrasV2,
  type SimpleQuestionCard,
} from "../../../../src/core"
import type { Quizz } from "../../../../../packages/common/src/types/game"
import type { StudioSnapshot } from "../../../../../packages/web/src/features/quizz/components/studio/studio-snapshot"
import type { QuestionLibraryEntry } from "../../../../../packages/web/src/features/quizz/components/studio/studio-question-library-export"

const evidence = process.env.TQL_STUDIO_EVIDENCE

if (!evidence) {
  throw new Error("Private native Studio evidence directory is required")
}

const mail = fileURLToPath(
  new URL("../../../../.site-test-config/test-mail.json", import.meta.url),
)
const password = "Local-only-test-passphrase-2026"

async function register(page: Page) {
  const address = `question-export-${Date.now()}-${Math.floor(Math.random() * 10000)}@example.invalid`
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

// Same read-only original context observation used by the accepted provenance
// packet. Follow React's current root so an alternate fiber cannot report an
// old order. Never call a mutation or replace any product/transport behavior.
//
async function observedSnapshot(
  page: Page,
): Promise<StudioSnapshot & { extras: QuizExtrasV2 }> {
  const snapshot = await page
    .getByTestId("studio-question-library-button")
    .first()
    .evaluate((node) => {
      interface Fiber {
        return?: Fiber | null
        child?: Fiber | null
        sibling?: Fiber | null
        stateNode?: { current?: Fiber }
        memoizedProps?: { value?: { captureStudioSnapshot?: () => unknown } }
      }
      const key = Object.keys(node).find((value) =>
        value.startsWith("__reactFiber$"),
      )

      if (!key) {
        throw new Error("Original React tree is unavailable")
      }

      let root = (node as unknown as Record<string, Fiber>)[key]

      while (root.return) {
        root = root.return
      }

      const stack = [root.stateNode?.current ?? root]
      for (let count = 0; stack.length && count < 100000; count += 1) {
        const fiber = stack.pop()!
        const capture = fiber.memoizedProps?.value?.captureStudioSnapshot

        if (typeof capture === "function") {
          return JSON.stringify(capture())
        }

        if (fiber.sibling) {
          stack.push(fiber.sibling)
        }

        if (fiber.child) {
          stack.push(fiber.child)
        }
      }
      throw new Error("Original Studio snapshot provider is unavailable")
    })

  if (!snapshot) {
    throw new Error("Native snapshot is not ready")
  }

  const result = JSON.parse(snapshot) as StudioSnapshot
  expect(isQuizExtrasV2(result.extras)).toBe(true)

  return result as StudioSnapshot & { extras: QuizExtrasV2 }
}

async function save(page: Page) {
  await page.getByTestId("editor-save-btn").click()
  await expect(page.getByTestId("editor-save-status")).toHaveText(
    /^(?:Saved|נשמר)$/u,
  )
}
async function persisted(page: Page, quizId: string) {
  const token = await page.evaluate(() => localStorage.getItem("token"))

  if (!token) {
    throw new Error("Original account session is required")
  }

  const headers = { Authorization: `Bearer ${token}` }
  const base = await page.request.get(`/api/quizz/${quizId}`, { headers })
  const sidecar = await page.request.get(`/api/extensions/quizzes/${quizId}`, {
    headers,
  })
  expect(base.ok()).toBe(true)
  expect(sidecar.ok()).toBe(true)
  const quizz = (await base.json()) as Quizz & { id: string }
  const composite = (await sidecar.json()) as {
    quizId: string
    exists: boolean
    extras: QuizExtrasV2
  }
  expect(composite.quizId).toBe(quizId)
  expect(composite.exists).toBe(true)
  expect(isQuizExtrasV2(composite.extras)).toBe(true)

  return { quizz, extras: composite.extras }
}

function authoredFixture(title: string) {
  return tadaShowV1Schema.parse({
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
        title: "Keep opening",
        durationMs: 4000,
      },
      ...parseTadaShowWorkbook(generateSimpleShowWorkbookTemplate()).cards,
      {
        key: "closing",
        kind: "transition",
        title: "Keep closing",
        durationMs: 7000,
      },
    ],
    settings: [],
  })
}

async function shot(page: Page, name: string) {
  await expect(page.locator("body")).not.toContainText(
    /(?:extensions:)?studio\.questionImport\.export\./u,
  )
  await page.screenshot({
    path: join(evidence!, "screenshots", `${name}.png`),
    fullPage: true,
  })
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  )
  expect(overflow).toBe(false)
}

// Actual wheel interaction in the rotated viewport; no DOM scroll mutation.
async function reachRotatedAction(
  page: Page,
  library: Locator,
  button: Locator,
) {
  const samples: unknown[] = []

  for (let attempt = 0; attempt < 9; attempt += 1) {
    const box = await button.boundingBox()
    const surface = await library.boundingBox()
    const viewport = page.viewportSize()!
    const visible =
      box &&
      surface &&
      box.x >= Math.max(0, surface.x) &&
      box.y >= Math.max(0, surface.y) &&
      box.x + box.width <=
        Math.min(viewport.width, surface.x + surface.width) + 1 &&
      box.y + box.height <=
        Math.min(viewport.height, surface.y + surface.height) + 1
    samples.push({
      attempt,
      box,
      dialogBox: surface,
      viewport,
      documentScroll: await page.evaluate(() => ({ x: scrollX, y: scrollY })),
    })

    if (visible) {
      break
    }

    if (!surface) {
      throw new Error("Original library dialog is not rendered")
    }

    const left = Math.max(0, surface.x),
      right = Math.min(viewport.width, surface.x + surface.width)
    const top = Math.max(0, surface.y),
      bottom = Math.min(viewport.height, surface.y + surface.height)

    if (right - left < 24 || bottom - top < 24) {
      throw new Error("Library dialog has no visible wheel target")
    }

    await page.mouse.move(right - 8, top + (bottom - top) / 2)
    await page.mouse.wheel(0, 350)
    await page.waitForTimeout(100)
  }

  await expect(button).toBeInViewport({ ratio: 1 })
  await expect(button).toBeEnabled()

  return samples
}

test.beforeAll(() =>
  mkdirSync(join(evidence, "screenshots"), { recursive: true }),
)

for (const scenario of [
  {
    name: "desktop",
    locale: "en",
    scope: "selected",
    viewport: { width: 1440, height: 900 },
    rotated: { width: 1920, height: 1080 },
  },
  {
    name: "mobile",
    locale: "en",
    scope: "game",
    viewport: { width: 390, height: 844 },
    rotated: { width: 844, height: 390 },
  },
  {
    name: "ipad",
    locale: "he",
    scope: "all",
    viewport: { width: 1024, height: 768 },
    rotated: { width: 768, height: 1024 },
  },
] as const) {
  test.describe(scenario.name, () => {
    test.use({ viewport: scenario.viewport })
    test("real question-library download, append, save and reopen preserve original game", async ({
      page,
    }, testInfo) => {
      const errors: string[] = []
      page.on("pageerror", (error) => errors.push(error.message))
      await register(page)
      const title = `Question export ${scenario.name}`
      const fixture = Buffer.from(JSON.stringify(authoredFixture(title)))
      expect(preflightShowImport(fixture, "export-target.tada.json").ok).toBe(
        true,
      )
      await page.goto("/studio/create?import=1")
      await page.getByLabel("Import game file", { exact: true }).setInputFiles({
        name: "export-target.tada.json",
        mimeType: "application/json",
        buffer: fixture,
      })
      await expect(page.getByTestId("show-import-commit")).toBeEnabled()
      await page.getByTestId("show-import-commit").click()
      await expect(page).toHaveURL(/\/manager\/quizz\/[^/]+$/u)
      const quizId = new URL(page.url()).pathname.split("/").at(-1)!
      await save(page)

      if (scenario.locale === "he") {
        await page.evaluate(() => localStorage.setItem("i18nextLng", "he"))
        await page.reload()
      }

      await expect(
        page.getByTestId("studio-question-library-button"),
      ).toBeEnabled()
      const before = await observedSnapshot(page)
      const savedBefore = await persisted(page, quizId)

      if (
        !(await page.getByTestId("studio-question-library-button").isVisible())
      ) {
        await page
          .getByRole("button", {
            name: scenario.locale === "he" ? "שאלות" : "Questions",
            exact: true,
          })
          .click()
      }

      await expect(
        page.getByTestId("studio-question-library-button"),
      ).toBeVisible()
      const response = page.waitForResponse(
        (result) =>
          result.url().endsWith("/api/extensions/catalogue/questions") &&
          result.request().method() === "GET",
      )
      await page.getByTestId("studio-question-library-button").click()
      const libraryResponse = await response
      expect(libraryResponse.ok()).toBe(true)
      const entries = (
        (await libraryResponse.json()) as { questions: QuestionLibraryEntry[] }
      ).questions
      const compatible = entries.filter(
        (entry) =>
          !entry.reason &&
          entry.card &&
          !getSimpleQuestionExportIssue(entry.card),
      )
      expect(compatible.length).toBeGreaterThan(1)
      const [first] = compatible
      const second = compatible.find((entry) => entry.gameId !== first.gameId)
      expect(second).toBeDefined()
      const selected = [first, second!]
      const library = page.getByTestId("studio-question-library")
      await expect(library).toBeVisible()
      for (const entry of selected) {
        await library.locator("select").first().selectOption(entry.gameId)
        await library.getByRole("textbox").fill(entry.question)
        await library
          .locator(`[data-question-library-id=${JSON.stringify(entry.id)}]`)
          .getByRole("checkbox")
          .check()
        await library.getByRole("textbox").fill("")
      }
      await library.locator("select").first().selectOption(first.gameId)
      await expect(
        library
          .locator(`[data-question-library-id=${JSON.stringify(first.id)}]`)
          .getByRole("checkbox"),
      ).toBeChecked()
      await library.getByTestId("studio-question-export-toggle").click()
      await library
        .getByTestId("studio-question-export-scope")
        .selectOption(scenario.scope)
      const requested =
        scenario.scope === "selected"
          ? selected
          : entries.filter(
              (entry) =>
                scenario.scope === "all" || entry.gameId === first.gameId,
            )
      const ready = requested.filter(
        (entry) =>
          !entry.reason &&
          entry.card &&
          !getSimpleQuestionExportIssue(entry.card),
      )
      await expect(
        library.getByTestId("studio-question-export-counts"),
      ).toHaveAttribute("data-ready-count", String(ready.length))
      await expect(
        library.getByTestId("studio-question-export-counts"),
      ).toHaveAttribute("data-total-count", String(requested.length))
      await shot(page, `${scenario.name}-export-review`)
      await page.setViewportSize(scenario.rotated)
      await shot(page, `${scenario.name}-export-rotated`)
      const exportButton = library.getByTestId(
        "studio-question-export-download",
      )
      const rotatedScroll = await reachRotatedAction(
        page,
        library,
        exportButton,
      )
      await page.screenshot({
        path: join(
          evidence,
          "screenshots",
          `${scenario.name}-export-rotated-actions.png`,
        ),
        fullPage: false,
      })
      const downloaded = page.waitForEvent("download")
      await exportButton.click()
      const download = await downloaded
      expect(download.suggestedFilename()).toMatch(/_Questions\.xlsx$/u)
      const workbookPath = testInfo.outputPath(download.suggestedFilename())
      await download.saveAs(workbookPath)
      const workbook = readFileSync(workbookPath)
      const parsed = parseTadaShowWorkbook(
        workbook,
        download.suggestedFilename(),
      )
      expect(
        parsed.cards.map((card) =>
          simpleQuestionExportContent(card as SimpleQuestionCard),
        ),
      ).toEqual(ready.map((entry) => simpleQuestionExportContent(entry.card!)))
      const imported = preflightShowImport(
        workbook,
        download.suggestedFilename(),
      )
      expect(imported.ok).toBe(true)
      const untouched = await observedSnapshot(page)
      expect(untouched).toEqual(before)
      expect(await persisted(page, quizId)).toEqual(savedBefore)
      const reviewButton = library.getByRole("button", {
        name: scenario.locale === "he" ? /^בדיקה \(/u : /^Review \(/u,
      })
      const rotatedReviewScroll = await reachRotatedAction(
        page,
        library,
        reviewButton,
      )
      await page.screenshot({
        path: join(
          evidence,
          "screenshots",
          `${scenario.name}-export-rotated-review-footer.png`,
        ),
        fullPage: false,
      })
      writeFileSync(
        join(evidence, `${scenario.name}-export-rotated-actions.json`),
        JSON.stringify(
          {
            viewport: scenario.rotated,
            exportScroll: rotatedScroll,
            reviewScroll: rotatedReviewScroll,
            realWorkbookDownloaded: true,
            originalWorkbookParserPassed: true,
            authoredDataUnchanged: true,
          },
          null,
          2,
        ),
      )
      await library.locator("select").first().selectOption(second!.gameId)
      await expect(
        library
          .locator(`[data-question-library-id=${JSON.stringify(second!.id)}]`)
          .getByRole("checkbox"),
      ).toBeChecked()
      await page.keyboard.press("Escape")
      await expect(library).toBeHidden()
      await expect(
        page.getByTestId("studio-question-library-button"),
      ).toBeEnabled()
      await expect(
        page.getByTestId("studio-question-library-button"),
      ).toBeFocused()
      await page.screenshot({
        path: join(
          evidence,
          "screenshots",
          `${scenario.name}-export-rotated-return-focus.png`,
        ),
        fullPage: false,
      })
      await page.setViewportSize(scenario.viewport)
      await page
        .getByTestId("studio-question-import-input")
        .setInputFiles(workbookPath)
      await expect(page.getByTestId("show-import-commit")).toBeEnabled()
      await shot(page, `${scenario.name}-import-review`)
      await page.getByTestId("show-import-commit").click()
      await expect
        .poll(async () => (await observedSnapshot(page)).questionIds.length)
        .toBe(before.questionIds.length + ready.length)
      await save(page)
      const after = await persisted(page, quizId)
      expect(
        after.quizz.questions.slice(0, savedBefore.quizz.questions.length),
      ).toEqual(savedBefore.quizz.questions)
      expect(
        after.extras.questionIds.slice(0, before.questionIds.length),
      ).toEqual(before.questionIds)
      expect(after.extras.defaults).toEqual(savedBefore.extras.defaults)
      expect(after.extras.scenes).toEqual(savedBefore.extras.scenes)
      const oldTimeline = new Set(
        savedBefore.extras.timeline.map((item) => item.id),
      )
      expect(
        after.extras.timeline.filter((item) => oldTimeline.has(item.id)),
      ).toEqual(savedBefore.extras.timeline)
      const nativeImported = imported.normalizedBundleDraft!.quizz as Quizz
      expect(
        after.quizz.questions.slice(savedBefore.quizz.questions.length),
      ).toEqual(JSON.parse(JSON.stringify(nativeImported.questions)))
      await page.reload()
      await expect(
        page.getByTestId("studio-question-library-button"),
      ).toBeEnabled()
      await expect(
        page
          .locator('[data-editor-preview-renderer="application-native"]')
          .first(),
      ).toBeVisible()
      await expect(page.locator("[data-editor-preview-loading]")).toHaveCount(0)
      await expect(
        page
          .locator('[data-editor-preview-renderer="application-native"]')
          .first()
          .getByText("Keep opening", { exact: true })
          .first(),
      ).toBeVisible()
      expect(await persisted(page, quizId)).toEqual(after)
      await shot(page, `${scenario.name}-saved-reopened`)
      expect(errors).toEqual([])
      writeFileSync(
        join(evidence, `${scenario.name}-export-roundtrip.json`),
        JSON.stringify(
          {
            scope: scenario.scope,
            locale: scenario.locale,
            rotatedExportViewport: scenario.rotated,
            rotatedScroll,
            rotatedReviewScroll,
            landscapeDownloadPerformed:
              scenario.rotated.width > scenario.rotated.height,
            returnedFocusToLibraryTrigger: true,
            quizId,
            requested: requested.length,
            downloaded: ready.length,
            excluded: requested.length - ready.length,
            selectedIds: selected.map((entry) => entry.id),
            exportedIds: ready.map((entry) => entry.id),
            filename: download.suggestedFilename(),
            bytes: workbook.length,
            sha256: createHash("sha256").update(workbook).digest("hex"),
            before: savedBefore,
            after,
            errors,
          },
          null,
          2,
        ),
      )
    })
  })
}
