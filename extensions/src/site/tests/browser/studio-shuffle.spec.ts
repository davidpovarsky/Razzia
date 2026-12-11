import { expect, test, type Locator, type Page } from "@playwright/test"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  isQuizExtrasV2,
  preflightShowImport,
  tadaShowV1Schema,
  type QuizExtrasV2,
  type TadaShowV1,
} from "../../../../src/core"
import type { Quizz } from "../../../../../packages/common/src/types/game"
import type { StudioSnapshot } from "../../../../../packages/web/src/features/quizz/components/studio/studio-snapshot"

const evidence = process.env.TQL_STUDIO_EVIDENCE

if (!evidence) {
  throw new Error("Private native Studio evidence directory is required")
}

const mail = fileURLToPath(
  new URL("../../../../.site-test-config/test-mail.json", import.meta.url),
)
const password = "Local-only-test-passphrase-2026"

function authoredFixture(title: string): TadaShowV1 {
  const questions = Array.from({ length: 8 }, (_, index) => ({
    key: `question-${index + 1}`,
    kind: index === 1 ? ("survey" as const) : ("quiz" as const),
    questionType: index === 2 ? ("multi" as const) : ("single" as const),
    question: `Shuffle question ${index + 1}`,
    answers: Array.from({ length: 2 + (index % 3) }, (_value, choice) => ({
      text: `Choice ${choice + 1}`,
    })),
    ...(index === 1 ? {} : { correctAnswers: index === 2 ? [1, 2] : [1] }),
    ...(index === 2 ? { options: { scoringMode: "balanced" as const } } : {}),
    timeSeconds: 20 + index,
    cooldownSeconds: 2,
    maxPoints: 1000 + index * 100,
  }))

  return tadaShowV1Schema.parse({
    format: "tada-show",
    version: 1,
    title,
    defaults: {
      showTheme: { id: "tadazz-classic", version: "1.0.0", overrides: {} },
    },
    cards: [
      {
        key: "opening",
        kind: "transition",
        title: "Keep opening",
        durationMs: 4000,
      },
      ...questions.slice(0, 3),
      {
        key: "round-two",
        kind: "transition",
        title: "Keep round two",
        durationMs: 6000,
        themeAssignment: { round: { id: "tadazz-classic", version: "1.0.0" } },
      },
      ...questions.slice(3, 6),
      {
        key: "checkpoint",
        kind: "leaderboard",
        title: "Keep checkpoint",
        durationMs: 5000,
      },
      {
        key: "memory",
        kind: "media",
        title: "Keep memory prerequisite",
        mediaUrl: "/tadazz-show/second-library/creating-worlds-intro.png",
        mediaType: "image",
        durationMs: 7000,
      },
      ...questions.slice(6),
      {
        key: "closing",
        kind: "transition",
        title: "Keep closing",
        durationMs: 8000,
      },
    ],
  })
}

async function register(page: Page) {
  const address = `shuffle-${Date.now()}-${Math.floor(Math.random() * 10000)}@example.invalid`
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
    .getByTestId("studio-question-shuffle-button")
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

async function activate(control: Locator, touch: boolean) {
  await expect(control).toBeVisible()

  if (touch) {
    await control.tap()
  } else {
    await control.click()
  }
}

async function openTimeline(page: Page, touch: boolean) {
  const panel = page.getByTestId("editor-panel-timeline")
  const toggle = page.getByTestId("editor-panel-toggle-timeline")
  await expect(panel.or(toggle).filter({ visible: true }).first()).toBeVisible()

  if (!(await panel.isVisible())) {
    await activate(toggle, touch)
    await expect(toggle).toHaveAttribute("aria-expanded", "true")
  }

  await expect(panel).toBeVisible()
}

async function closeTimelineDrawer(page: Page, touch: boolean) {
  const panel = page.getByTestId("editor-panel-timeline")

  if ((await panel.getAttribute("aria-modal")) === "true") {
    await activate(page.getByTestId("editor-panel-close-timeline"), touch)
    await expect(panel).toBeHidden()
  }
}

async function selectQuestion(page: Page, touch: boolean) {
  await openTimeline(page, touch)
  const card = page.getByTestId("editor-question-card-1")
  await activate(card, touch)
  await expect(card).toHaveAttribute("data-editor-selected", "true")
}

async function changeHistory(
  page: Page,
  action: "undo" | "redo",
  touch: boolean,
) {
  await closeTimelineDrawer(page, touch)
  await activate(page.getByTestId("studio-navigation-menu"), touch)
  await activate(page.getByTestId(`studio-${action}`), touch)
}

async function save(page: Page, quizId: string, touch: boolean) {
  await closeTimelineDrawer(page, touch)
  const status = page.getByTestId("editor-save-status")
  await expect(status).toHaveText(/^(?:Saved|נשמר)$/u)
  const response = page.waitForResponse(
    (candidate) =>
      candidate.request().method() === "PUT" &&
      new URL(candidate.url()).pathname === `/api/extensions/quizzes/${quizId}`,
  )
  await activate(page.getByTestId("editor-save-btn"), touch)
  expect((await response).ok()).toBe(true)
  await expect(status).toHaveText(/^(?:Saved|נשמר)$/u)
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
function invariant(
  before: StudioSnapshot & { extras: QuizExtrasV2 },
  after: StudioSnapshot & { extras: QuizExtrasV2 },
) {
  expect(after.questionIds).not.toEqual(before.questionIds)
  for (const [start, end] of [
    [0, 3],
    [3, 6],
  ]) {
    expect(after.questionIds.slice(start, end).sort()).toEqual(
      before.questionIds.slice(start, end).sort(),
    )
    expect(after.questionIds.slice(start, end)).not.toEqual(
      before.questionIds.slice(start, end),
    )
  }
  expect(after.questionIds.slice(6)).toEqual(before.questionIds.slice(6))
  before.extras.timeline.forEach((item, index) => {
    if (item.kind !== "question") {
      expect(after.extras.timeline[index]).toEqual(item)
    }
  })
  const originals = new Map(
    before.questionIds.map((id, index) => [id, before.values.questions[index]]),
  )
  after.questionIds.forEach((id, index) => {
    expect(after.values.questions[index]).toEqual(originals.get(id))
  })
  expect(after.extras.scenes).toEqual(before.extras.scenes)
  expect(after.extras.defaults).toEqual(before.extras.defaults)
  expect(after.extras.audio).toEqual(before.extras.audio)
  expect(after.extras.perQuestion).toEqual(before.extras.perQuestion)
  expect(after.selectedTimelineId).toBe(before.selectedTimelineId)
  expect(after.questionIds[after.currentIndex]).toBe(
    before.questionIds[before.currentIndex],
  )
}
async function shot(page: Page, label: string) {
  await page.screenshot({
    path: join(evidence!, "screenshots", `${label}.png`),
    fullPage: true,
  })
  const controls = await page
    .locator(
      '[data-testid="studio-question-library-button"], [data-testid="studio-question-import-button"], [data-testid="studio-question-shuffle-button"], [data-testid="studio-question-more-actions"]',
    )
    .evaluateAll((nodes) =>
      nodes
        .map((node) => {
          const rect = node.getBoundingClientRect()

          return {
            testId: node.getAttribute("data-testid"),
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          }
        })
        .filter((rect) => rect.width > 0 && rect.height > 0),
    )
  const { width } = page.viewportSize()!
  for (const box of controls) {
    expect(box.x).toBeGreaterThanOrEqual(-1)
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1)
  }
  for (let index = 0; index < controls.length; index += 1) {
    for (let other = index + 1; other < controls.length; other += 1) {
      const a = controls[index],
        b = controls[other]
      const overlapX =
        Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
      const overlapY =
        Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
      expect(overlapX > 2 && overlapY > 2).toBe(false)
    }
  }
  await expect(page.locator("body")).not.toContainText(
    /(?:extensions:)?studio\.questionShuffle\./u,
  )
  writeFileSync(
    join(evidence!, `${label}-controls.json`),
    JSON.stringify(controls, null, 2),
  )
}

const fixtureReadiness = preflightShowImport(
  Buffer.from(JSON.stringify(authoredFixture("Native Shuffle preparation"))),
  "shuffle.tada.json",
)

if (!fixtureReadiness.ok) {
  throw new Error(
    `Original authored-show fixture preflight failed: ${JSON.stringify(
      fixtureReadiness.issues,
    )}`,
  )
}

test.beforeAll(() =>
  mkdirSync(join(evidence, "screenshots"), { recursive: true }),
)

for (const scenario of [
  {
    name: "desktop",
    locale: "en",
    viewport: { width: 1440, height: 900 },
    rotated: { width: 1920, height: 1080 },
  },
  {
    name: "ipad",
    locale: "he",
    viewport: { width: 1024, height: 768 },
    rotated: { width: 768, height: 1024 },
  },
  {
    name: "mobile",
    locale: "en",
    viewport: { width: 390, height: 844 },
    rotated: { width: 844, height: 390 },
  },
] as const) {
  test.describe(scenario.name, () => {
    test.use({ viewport: scenario.viewport })
    test("native Shuffle preserves rounds, undo, saved identity and export", async ({
      page,
    }) => {
      const touch = scenario.name !== "desktop"
      const errors: string[] = []
      page.on("pageerror", (error) => errors.push(error.message))
      await register(page)
      const title = `Native Shuffle ${scenario.name}`
      const bytes = Buffer.from(JSON.stringify(authoredFixture(title)))
      const input = preflightShowImport(bytes, "shuffle.tada.json")
      expect(input.ok).toBe(true)
      await page.goto("/studio/create?import=1")
      await page.getByLabel("Import game file", { exact: true }).setInputFiles({
        name: "shuffle.tada.json",
        mimeType: "application/json",
        buffer: bytes,
      })
      await expect(page.getByTestId("show-import-commit")).toBeEnabled()
      await page.getByTestId("show-import-commit").click()
      await expect(page).toHaveURL(/\/manager\/quizz\/[^/]+$/u)
      await expect(
        page.getByTestId("studio-question-shuffle-button"),
      ).toBeEnabled()
      const quizId = new URL(page.url()).pathname.split("/").at(-1)!
      await expect(page.getByTestId("editor-save-status")).toHaveText("Saved")
      await selectQuestion(page, touch)
      const before = await observedSnapshot(page)
      expect(before.questionIds).toHaveLength(8)
      expect(before.extras.timeline).toHaveLength(13)
      await shot(page, `${scenario.name}-before`)

      if (scenario.locale === "he") {
        await page.evaluate(() => localStorage.setItem("i18nextLng", "he"))
        await page.reload()
        await selectQuestion(page, touch)
      }

      const initial = await observedSnapshot(page)
      const scroller = page.locator(".studio-next-timeline-scroll")

      if (scenario.name === "desktop") {
        await scroller.hover()
        await page.mouse.wheel(0, 140)
        await expect
          .poll(() => scroller.evaluate((node) => node.scrollTop))
          .toBeGreaterThan(0)
      }

      const priorScroll = await scroller.evaluate((node) => node.scrollTop)
      const expectedName =
        scenario.locale === "he" ? "ערבוב שאלות" : "Shuffle questions"
      const button = page.getByTestId("studio-question-shuffle-button")
      await expect(button).toHaveAccessibleName(expectedName)

      if (touch) {
        expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44)
        await activate(button, touch)
      } else {
        await button.focus()
        await button.press("Enter")
      }

      await expect
        .poll(async () => (await observedSnapshot(page)).questionIds)
        .not.toEqual(initial.questionIds)
      const shuffled = await observedSnapshot(page)
      invariant(initial, shuffled)
      expect(await scroller.evaluate((node) => node.scrollTop)).toBe(
        priorScroll,
      )
      await changeHistory(page, "undo", touch)
      await expect
        .poll(async () => (await observedSnapshot(page)).questionIds)
        .toEqual(initial.questionIds)
      await changeHistory(page, "redo", touch)
      await expect
        .poll(async () => (await observedSnapshot(page)).questionIds)
        .toEqual(shuffled.questionIds)
      await expect(
        page.getByTestId("question-preview-native-stage"),
      ).toContainText(initial.values.questions[initial.currentIndex].question)
      await expect(page.locator("[data-preview-admission]")).toHaveCount(0)
      await openTimeline(page, touch)
      await shot(page, `${scenario.name}-after`)
      await closeTimelineDrawer(page, touch)
      await save(page, quizId, touch)
      const saved = await persisted(page, quizId)
      expect(saved.extras.questionIds).toEqual(shuffled.questionIds)
      expect(saved.extras.timeline).toEqual(shuffled.extras.timeline)
      expect(saved.quizz.questions).toEqual(shuffled.values.questions)
      await page.reload()
      await openTimeline(page, touch)
      await expect(button).toBeEnabled()
      const reopened = await persisted(page, quizId)
      expect(reopened).toEqual(saved)
      expect((await observedSnapshot(page)).questionIds).toEqual(
        shuffled.questionIds,
      )
      await shot(page, `${scenario.name}-reopened`)
      await activate(page.getByTestId("studio-question-more-actions"), touch)
      const menuItem = page.getByTestId("studio-question-shuffle-menu-item")
      await expect(menuItem).toContainText(expectedName)
      await activate(menuItem, touch)
      await closeTimelineDrawer(page, touch)
      await expect
        .poll(async () => (await observedSnapshot(page)).questionIds)
        .not.toEqual(shuffled.questionIds)
      await changeHistory(page, "undo", touch)
      await expect
        .poll(async () => (await observedSnapshot(page)).questionIds)
        .toEqual(shuffled.questionIds)
      await page.setViewportSize(scenario.rotated)
      await openTimeline(page, touch)
      await shot(page, `${scenario.name}-rotated`)

      await page.evaluate(
        (locale) => localStorage.setItem("i18nextLng", locale),
        scenario.locale === "he" ? "en" : "he",
      )
      await page.reload()
      await openTimeline(page, touch)
      await expect(button).toHaveAccessibleName(
        scenario.locale === "he" ? "Shuffle questions" : "ערבוב שאלות",
      )
      expect((await observedSnapshot(page)).questionIds).toEqual(
        shuffled.questionIds,
      )
      await shot(page, `${scenario.name}-other-language`)

      if (scenario.name === "desktop") {
        await page.evaluate(() => localStorage.setItem("i18nextLng", "en"))
        await page.goto("/studio")
        await page.getByRole("link", { name: "My Games", exact: true }).click()
        const card = page.locator(`[data-game-id="${quizId}"]`)
        await card
          .getByRole("button", {
            name: `More actions for ${title}`,
            exact: true,
          })
          .click()
        await page
          .getByRole("menuitem", { name: "Export", exact: true })
          .hover()
        const downloadPromise = page.waitForEvent("download")
        await page
          .getByRole("menuitem", { name: "Excel workbook", exact: true })
          .click()
        const download = await downloadPromise
        const path = join(evidence, "native-shuffled-export.xlsx")
        await download.saveAs(path)
        const exported = preflightShowImport(
          readFileSync(path),
          download.suggestedFilename(),
        )
        expect(exported.ok).toBe(true)
        const quizz = exported.normalizedBundleDraft?.quizz as Quizz | undefined
        // An import draft can have optional own keys with undefined values.
        // Compare the same JSON representation that is saved to the server.
        expect(JSON.parse(JSON.stringify(quizz?.questions))).toEqual(
          saved.quizz.questions,
        )
      }

      writeFileSync(
        join(evidence, `${scenario.name}-native-acceptance.json`),
        JSON.stringify(
          { quizId, before: initial, shuffled, saved, reopened, errors },
          null,
          2,
        ),
      )
      expect(errors).toEqual([])
    })
  })
}
