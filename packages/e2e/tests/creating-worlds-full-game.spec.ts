import { expect, test } from "@playwright/test"
import fs from "node:fs"
import { join } from "node:path"
import {
  loginManager,
  next as nextHost,
  skipPlatformOpening,
} from "../utils/manager"
import { joinGame } from "../utils/player"

const title = "Creating Worlds"
const root = join(import.meta.dirname, "../../..")
const basePath = join(
  root,
  "work/creating-worlds-base-rev7-release-20261107.json",
)
const extrasPath = join(root, "work/tzila-repaired-private-20261108.json")
const fixturesPresent = fs.existsSync(basePath) && fs.existsSync(extrasPath)
// oxlint-disable-next-line no-empty-pattern -- Playwright requires an object fixture pattern; this hook only reads testInfo.
test.beforeEach(({}, testInfo) => {
  test.skip(
    !fixturesPresent || testInfo.config.metadata.tzilaRepairCandidate !== true,
    "Requires the isolated release candidate and private owner-supplied roster",
  )
})
const base = fixturesPresent
  ? (JSON.parse(
      fs.readFileSync(
        join(root, "work/creating-worlds-base-rev7-release-20261107.json"),
        "utf8",
      ),
    ) as {
      questions: Array<{ question: string; answers: string[] }>
    })
  : { questions: [] }
const extras = fixturesPresent
  ? (JSON.parse(
      fs.readFileSync(
        join(root, "work/tzila-repaired-private-20261108.json"),
        "utf8",
      ),
    ) as {
      questionIds: string[]
      roster: { participants: Array<{ displayName: string }> }
      perQuestion: Record<
        string,
        { answerVisuals?: Array<{ answerIndex: number; url?: string }> }
      >
    })
  : { questionIds: [], roster: { participants: [] }, perQuestion: {} }

async function expectScene(
  page: import("@playwright/test").Page,
  name: string,
) {
  await expect(page.locator(`[data-v4-scene="${name}"]`)).toBeVisible({
    timeout: 20_000,
  })
}

async function confirmShortcut(
  host: import("@playwright/test").Page,
  key: "ArrowRight" | "ArrowLeft" | "Space" | "Enter" | "r",
) {
  await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
    "data-host-presenting",
    "true",
  )
  await host.keyboard.press(key)
  await host.keyboard.press(key)
}

async function openRoom(page: import("@playwright/test").Page) {
  await loginManager(page)
  await page.getByRole("button", { name: title, exact: true }).click()
  await page.getByRole("button", { name: "Start game", exact: true }).click()
  await page.waitForURL(/\/party\/manager\/[^/]+$/u)
  const roomId = new URL(page.url()).pathname.split("/").at(-1)
  const token = await page.evaluate(() => localStorage.getItem("token"))
  expect(token).toBeTruthy()
  // Enable the web participants in this room only. The saved show defaults to telephone.
  const settings = await page.request.patch(`/api/games/${roomId}/settings`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      endOnAllAnswered: false,
      lobbyPresentation: { joinMode: "both", showPin: true, showQr: true },
    },
  })
  expect(settings.ok()).toBe(true)
}

test("runs the complete Creating Worlds show with real assets, results, tie and finale", async ({
  page: host,
  browser,
}, testInfo) => {
  const browserErrors: string[] = []
  host.on("pageerror", (error) => browserErrors.push(error.message))
  await openRoom(host)
  const platform = host.getByTestId("platform-game-opening")
  await expect(platform).toHaveAttribute(
    "data-platform-opening-stage",
    "standby",
  )
  await expect(host.getByTestId("platform-opening-logo")).toBeVisible()
  const opening = host.getByTestId("tadazz-opening")
  await expect(opening).toHaveCount(0)
  await expect(host.getByTestId("tadazz-opening-video")).toHaveCount(0)
  await host.getByTestId("platform-opening-start").click()
  await expect(platform).toHaveAttribute(
    "data-platform-opening-stage",
    "opening",
  )
  await expect(opening).toHaveAttribute("data-opening-phase", "brand")
  await expect(host.getByTestId("tadazz-opening-event-artwork")).toHaveCount(0)
  await expect(host.getByTestId("tadazz-opening-video")).toBeVisible()
  await host.getByTestId("platform-opening-skip").click()

  await expect(
    host.getByTestId("tadazz-full-directory").locator(".table-unit"),
  ).toHaveCount(31)
  await expect(host.getByTestId("tadazz-lobby-count")).toHaveText(
    "0 / 31 TABLES CONNECTED",
  )
  await expect(host.locator(".table-unit.connected")).toHaveCount(0)
  await expect(host.getByTestId("tadazz-lobby-qr")).toBeVisible()
  await expect(host.getByTestId("tadazz-lobby-phone")).toBeVisible()
  await expect(host.getByTestId("tadazz-lobby-phone")).toHaveText(
    "0330 613 1984",
  )
  await expect(host.getByTestId("tadazz-lobby-pin")).toHaveText(/^\d{6}$/u)
  await host.screenshot({ path: testInfo.outputPath("00-lobby-zero.png") })

  // The original at-least-one-player restriction remains in force.
  await host.getByRole("button", { name: "Start", exact: true }).click()
  await expect(host.getByTestId("tadazz-screen-lobby")).toBeVisible()

  const code = (await host.getByTestId("tadazz-lobby-pin").textContent())!
  const gameId = /manager\/([^/?#]+)/u.exec(host.url())?.[1]
  expect(gameId).toBeTruthy()

  const displayContext = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    reducedMotion: "reduce",
  })
  const display = await displayContext.newPage()
  await display.goto(`/display/${gameId}`)

  const playerContexts = await Promise.all(
    Array.from({ length: 4 }, () =>
      browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: "reduce",
      }),
    ),
  )
  const players = await Promise.all(
    playerContexts.map((context) => context.newPage()),
  )
  for (let index = 0; index < players.length; index += 1) {
    await joinGame(
      players[index],
      code,
      extras.roster.participants[index].displayName,
    )
  }
  await expect(host.getByTestId("tadazz-lobby-count")).toHaveText(
    "3 / 31 TABLES CONNECTED",
  )
  await expect(host.locator(".table-unit.connected")).toHaveCount(3)
  for (const table of [1, 2, 3]) {
    await expect(
      host.locator(`[data-table="${table}"].connected`),
    ).toBeVisible()
  }

  await host.getByRole("button", { name: "Start", exact: true }).click()
  await expectScene(host, "round-one")
  await expectScene(display, "round-one")
  await expect(host.locator('[data-v4-scene="company-opening"]')).toHaveCount(0)
  await expect(
    host.locator('[data-v4-scene="representative-directory"]'),
  ).toHaveCount(0)
  await expect(host.locator('[data-v4-scene="interimResults"]')).toHaveCount(0)

  await host.getByTestId("host-present-from-host-btn").click()
  await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
    "data-host-presenting",
    "true",
  )
  await expect(host.getByTestId("manager-control-toolbar")).toHaveCount(0)
  await expect(host.getByTestId("tadazz-host-controls")).toHaveCount(0)
  // Observe the first frame before advancing. Inspecting four player pages can take several seconds.
  await host.evaluate(() => {
    const samples: Array<{ value: string; at: number }> = []
    Object.assign(window, { __tzTimerSamples: samples })
    const attach = () => {
      const timer = document.querySelector(".countdown-value")
      if (!timer) return
      finder.disconnect()

      const sample = () => {
        const value = timer.textContent ?? ""
        if (/^00:\d{2}$/u.test(value) && value !== samples.at(-1)?.value) {
          samples.push({ value, at: performance.now() })
        }
        if (value === "00:00") observer.disconnect()
      }
      const observer = new MutationObserver(sample)
      observer.observe(timer, {
        childList: true,
        characterData: true,
        subtree: true,
      })
      sample()
    }
    const finder = new MutationObserver(attach)
    finder.observe(document.body, { childList: true, subtree: true })
    attach()
  })
  await confirmShortcut(host, "ArrowRight")
  await expect(host.locator(".countdown-value")).toBeVisible()

  const observedQuestions: string[] = []
  for (let questionIndex = 0; questionIndex < 10; questionIndex += 1) {
    const question = base.questions[questionIndex]
    const questionId = extras.questionIds[questionIndex]
    const expectedImages = [
      ...(extras.perQuestion[questionId]?.answerVisuals ?? []),
    ]
      .sort((a, b) => a.answerIndex - b.answerIndex)
      .map((visual) => visual.url)

    await expect(
      players[0].getByRole("group").getByRole("button").first(),
    ).toBeVisible({
      timeout: 30_000,
    })
    await expect(host.locator(".tzv4-stage .q-text")).toContainText(
      question.question,
    )
    await Promise.all(
      players.map(async (player) => {
        await expect(player.getByRole("group").getByRole("button")).toHaveCount(
          5,
        )
        await expect(player.getByRole("heading", { level: 2 })).toContainText(
          question.question,
        )
      }),
    )
    await expect(host.locator(".tzv4-stage .answer-card")).toHaveCount(5)
    await expect(host.locator(".tzv4-stage .answer-card-badge")).toHaveCount(0)
    const imageSources = await host
      .locator(".tzv4-stage .answer-image")
      .evaluateAll((images) =>
        images.map((image) => (image as HTMLImageElement).getAttribute("src")),
      )
    expect(imageSources).toEqual(expectedImages)
    observedQuestions.push(question.question)

    const choices =
      questionIndex === 1
        ? [0, 0, 1, 1]
        : [
            questionIndex % 5,
            questionIndex % 5,
            questionIndex % 5,
            (questionIndex + 1) % 5,
          ]
    await Promise.all(
      players.map((player, index) =>
        player
          .getByRole("group")
          .getByRole("button")
          .nth(choices[index])
          .click(),
      ),
    )

    await expect(
      host.locator(".tzv4-stage .result-percentage").first(),
    ).toBeVisible({
      timeout: 30_000,
    })
    await expect(
      display.locator(".tzv4-stage .result-percentage").first(),
    ).toBeVisible()
    await expect(host.locator('[data-v4-scene="interimResults"]')).toHaveCount(
      0,
    )
    const expectedPercentages = Array.from({ length: 5 }, (_, index) => {
      const count = choices.filter((choice) => choice === index).length

      return `${Math.round((count / choices.length) * 100)}%`
    })
    await expect
      .poll(
        () => host.locator(".tzv4-stage .result-percentage").allTextContents(),
        { timeout: 4_000 },
      )
      .toEqual(expectedPercentages)
    await host.screenshot({
      path: testInfo.outputPath(
        `result-${String(questionIndex + 1).padStart(2, "0")}.png`,
      ),
    })

    if (questionIndex === 0) {
      const timing = await host.evaluate(
        () =>
          (window as unknown as { __tzTimerSamples: unknown })
            .__tzTimerSamples as Array<{
            value: string
            at: number
          }>,
      )
      expect.soft(timing[0]?.value).toBe("00:20")
      expect.soft(timing.at(-1)?.value).toBe("00:00")
      expect
        .soft(timing.map((sample) => Number(sample.value.slice(3))))
        .toEqual(Array.from({ length: 21 }, (_, index) => 20 - index))
      const twenty = timing.find((sample) => sample.value === "00:20")
      const nineteen = timing.find((sample) => sample.value === "00:19")
      const zero = timing.find((sample) => sample.value === "00:00")
      const elapsed = nineteen && zero ? zero.at - nineteen.at : Number.NaN
      const timingReport = JSON.stringify(
        {
          samples: timing,
          twentyToNineteenMs:
            twenty && nineteen ? nineteen.at - twenty.at : null,
          nineteenToZeroMs: elapsed,
        },
        null,
        2,
      )
      fs.writeFileSync(
        testInfo.outputPath("countdown-timestamps.json"),
        timingReport,
      )
      expect.soft(elapsed).toBeGreaterThanOrEqual(18_700)
      expect.soft(elapsed).toBeLessThanOrEqual(19_300)
      await testInfo.attach("countdown-timestamps.json", {
        body: timingReport,
        contentType: "application/json",
      })
      await host.keyboard.press("Escape")
      await expect(host.getByTestId("manager-control-toolbar")).toBeVisible()
    }

    let winnerIndex = questionIndex % 5

    if (questionIndex === 1) {
      await expectScene(host, "tie-break")
      await host.getByTestId("host-resolve-tie-1").click()
      winnerIndex = 1
      await nextHost(host)
    }

    await expectScene(host, "top-pick")
    await expect(host.getByTestId("tadazz-top-pick-name")).toHaveText(
      question.answers[winnerIndex],
    )
    await nextHost(host)

    if (questionIndex === 4) {
      await expectScene(host, "round-recap")
      await expect(host.locator(".recap-answers .answer-card")).toHaveCount(5)
      await nextHost(host)
      await expect(host.getByTestId("tadazz-v4-wipe-layer")).toBeVisible()
      await expect(host.getByTestId("tadazz-v4-wipe-layer")).toHaveCount(0, {
        timeout: 10_000,
      })
      await expectScene(host, "round-two")
      await nextHost(host)
    }

    if (questionIndex === 9) {
      await expectScene(host, "round-recap")
      await expect(host.locator(".recap-answers .answer-card")).toHaveCount(5)
      await nextHost(host)
    }
  }

  expect(observedQuestions).toEqual(
    base.questions.map((question) => question.question),
  )
  await expectScene(host, "grand-finale")
  await expectScene(display, "grand-finale")
  await host.waitForTimeout(9_300)
  const closing = host.getByTestId("platform-game-closing")
  await expect(closing).toHaveAttribute("data-curtain-progress", "1")
  for (const side of ["left", "right"]) {
    const curtain = closing.locator(`img[src$="/curtain-${side}.png"]`)
    await expect(curtain).toBeVisible()
    await expect
      .poll(() => curtain.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
  }
  await host.screenshot({ path: testInfo.outputPath("99-grand-finale.png") })

  for (const context of playerContexts) {
    await context.close()
  }
  await displayContext.close()
  expect(browserErrors).toEqual([])
})

test("fits the 16:9 stage across projector and laptop viewports", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openRoom(page)
  await skipPlatformOpening(page)
  await expect(page.getByTestId("tadazz-screen-lobby")).toBeVisible()

  const viewports = [
    { name: "full-hd", width: 1920, height: 1080 },
    { name: "laptop", width: 1366, height: 768 },
    { name: "hd", width: 1280, height: 720 },
    { name: "four-three", width: 1024, height: 768 },
    { name: "wide", width: 2560, height: 1080 },
    { name: "standard", width: 1440, height: 900 },
  ]

  const assertFit = async (
    width: number,
    height: number,
    expectMaximum = false,
  ) => {
    const maximumScale = Math.min(width / 1920, height / 1080)
    const maximumWidth = 1920 * maximumScale
    const maximumHeight = 1080 * maximumScale
    await expect
      .poll(async () => {
        const box = await page.getByTestId("tadazz-stage").boundingBox()

        return Boolean(
          box &&
          box.x >= -1 &&
          box.y >= -1 &&
          box.x + box.width <= width + 1 &&
          box.y + box.height <= height + 1 &&
          (!expectMaximum ||
            (Math.abs(box.width - maximumWidth) <= 2 &&
              Math.abs(box.height - maximumHeight) <= 2)),
        )
      })
      .toBe(true)
    const show = await page.getByTestId("tadazz-show").boundingBox()
    const stage = await page.getByTestId("tadazz-stage").boundingBox()
    expect(show).not.toBeNull()
    expect(stage).not.toBeNull()
    console.log(
      "STAGE_BOUNDS",
      JSON.stringify({ viewport: { width, height }, show, stage }),
    )
    expect(Math.round(show!.width)).toBe(width)
    expect(Math.round(show!.height)).toBe(height)
    expect(stage!.x).toBeGreaterThanOrEqual(-1)
    expect(stage!.y).toBeGreaterThanOrEqual(-1)
    expect(stage!.x + stage!.width).toBeLessThanOrEqual(width + 1)
    expect(stage!.y + stage!.height).toBeLessThanOrEqual(height + 1)
    expect(stage!.width / stage!.height).toBeCloseTo(16 / 9, 2)
    const overflow = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth - window.innerWidth,
      y: document.documentElement.scrollHeight - window.innerHeight,
    }))
    expect(overflow.x).toBeLessThanOrEqual(0)
    expect(overflow.y).toBeLessThanOrEqual(0)
  }

  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    await assertFit(viewport.width, viewport.height)
  }

  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    await page.getByTestId("host-present-from-host-btn").click()
    await expect(page.getByTestId("manager-control-toolbar")).toHaveCount(0)
    await expect(page.getByTestId("tadazz-host-controls")).toHaveCount(0)
    await assertFit(viewport.width, viewport.height, true)
    await page.screenshot({
      path: testInfo.outputPath(`present-${viewport.name}.png`),
    })
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("manager-control-toolbar")).toBeVisible()
  }
})

test("survives skip, restart, pause, timer end, rapid input, and refresh", async ({
  page: host,
  browser,
}) => {
  await host.emulateMedia({ reducedMotion: "reduce" })
  await openRoom(host)
  await skipPlatformOpening(host)
  const code = (await host.getByTestId("tadazz-lobby-pin").textContent())!

  const playerContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  })
  const player = await playerContext.newPage()
  await joinGame(player, code, extras.roster.participants[0].displayName)
  await expect(host.getByTestId("tadazz-lobby-count")).toHaveText(
    "1 / 31 TABLES CONNECTED",
  )
  await host.getByRole("button", { name: "Start", exact: true }).click()
  await expectScene(host, "round-one")
  await host.getByTestId("host-present-from-host-btn").click()
  await confirmShortcut(host, "ArrowRight")

  await expect(host.locator(".tzv4-stage .q-text")).toContainText(
    base.questions[0].question,
  )
  await expect(player.getByRole("heading", { level: 2 })).toContainText(
    base.questions[0].question,
  )

  await confirmShortcut(host, "Space")
  await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "true",
  )
  await confirmShortcut(host, "ArrowRight")
  await expect(host.locator(".tzv4-stage .q-text")).toContainText(
    base.questions[0].question,
  )
  await confirmShortcut(host, "Space")
  await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "false",
  )

  await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
    "data-voting-open",
    "true",
  )
  await confirmShortcut(host, "ArrowRight")
  await expect(host.locator(".tzv4-stage .q-text")).toContainText(
    base.questions[1].question,
    { timeout: 20_000 },
  )

  // Previous walks the authored timeline one screen at a time, including the skipped result.
  await confirmShortcut(host, "ArrowLeft")
  await expectScene(host, "top-pick")
  // The no-vote tie screen can resolve straight back to top-pick.
  // Jump to the first question after the opening slide to reopen voting explicitly.
  await host.keyboard.press("Escape")
  await host.getByTestId("host-jump-to-slide").click()
  await host.getByTestId("host-jump-target").selectOption("1")
  await host
    .getByRole("dialog")
    .getByRole("button", { name: "Jump to slide", exact: true })
    .click()
  await expect(host.locator(".tzv4-stage .q-text")).toContainText(
    base.questions[0].question,
    { timeout: 20_000 },
  )

  await host.reload()
  await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
    "data-show-scene",
    "voting",
  )
  await expect(host.locator(".tzv4-stage .q-text")).toContainText(
    base.questions[0].question,
  )
  await host.getByTestId("host-present-from-host-btn").click()
  await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
    "data-voting-open",
    "true",
  )
  await confirmShortcut(host, "Space")
  await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "true",
  )
  const heldClock = await host.locator(".countdown-value").textContent()
  await host.waitForTimeout(2100)
  await expect(host.locator(".countdown-value")).toHaveText(heldClock!)
  await confirmShortcut(host, "Space")
  await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "false",
  )
  await confirmShortcut(host, "Enter")
  await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
    "data-show-scene",
    "results",
    { timeout: 20_000 },
  )
  await host.keyboard.press("Escape")
  await expect(host.getByTestId("manager-control-toolbar")).toBeVisible()
  await expectScene(host, "top-pick")
  await expect(host.locator('[data-v4-scene="tie-break"]')).toHaveCount(0)
  await nextHost(host)
  await host.getByTestId("host-present-from-host-btn").click()
  for (let index = 1; index < 5; index += 1) {
    await expect(host.locator(".tzv4-stage .q-text")).toContainText(
      base.questions[index].question,
    )
    await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
      "data-voting-open",
      "true",
    )
    await confirmShortcut(host, "ArrowRight")
  }
  await expectScene(host, "round-recap")
  await expect(host.locator(".recap-answers .answer-card")).toHaveCount(5)
  await playerContext.close()
})
