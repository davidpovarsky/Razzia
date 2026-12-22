/* oxlint-disable eslint/no-await-in-loop -- Ordered browser actions exercise real authoritative rooms. */
import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test"
import {
  createDefaultQuizExtrasV2,
  computeCanonicalBaseDigest,
  TADAZZ_PRODUCT_LOGO_URL,
  createDefaultOverlayAnimation,
} from "../../../extensions/src/core"
import { join } from "node:path"
import { deepStrictEqual } from "node:assert"
import { skipPlatformOpening } from "@razzia/e2e/utils/manager"
import { readSeededLegacyManagerToken } from "../utils/seed-legacy-manager"
import {
  openSceneAdvancedOptions,
  openStudioSettings,
  saveStudioQuiz,
} from "../utils/studio-navigation"
import {
  endRecordedVote,
  observeLiveFlow,
  setManualProgression,
} from "@razzia/e2e/utils/extension-manager"
const SAVED_OVERLAY_POSITION = Object.freeze({ x: 0.37, y: 0.62 })

const families = [
  "tadazz-classic",
  "tadazz-demo-cosmic",
  "tadazz-demo-jade",
  "razzia-original",
]
/* oxlint-disable max-params -- Preserve the existing positional protocol/animation API; changing callers is outside this lint repair. */
async function room(
  request: APIRequestContext,
  page: Page,
  id: string,
  type = "single",
  scene: boolean | "overlay" = false,
  many = false,
  webJoin = false,
) {
  const token = readSeededLegacyManagerToken()
  const questionId = crypto.randomUUID()
  const question = {
    type,
    question: type === "estimation" ? "Pick 50" : "Which answer is correct?",
    answers: (() => {
      if (many) {
        return Array.from(
          {
            length: 5,
          },
          (_, index) => `Option ${index + 1}`,
        )
      }

      if (type === "estimation") {
        return []
      }

      return ["One", "Two", "Three", "Four"]
    })(),
    solutions: (() => {
      if (many) {
        return [4]
      }

      if (type === "estimation") {
        return [50]
      }

      if (type === "multi") {
        return [0, 2]
      }

      return [0]
    })(),
    options:
      type === "estimation"
        ? {
            inputMode: "input",
            min: 0,
            max: 100,
            step: 1,
            margin: 10,
          }
        : undefined,
    time: 120,
    cooldown: 3,
  }
  const quizz = {
    subject: `UI fidelity ${id} ${crypto.randomUUID()}`,
    gameMode: "quiz",
    questions: [question],
  }
  const extras = createDefaultQuizExtrasV2(
    "draft",
    [questionId],
    computeCanonicalBaseDigest(quizz),
  )
  extras.defaults.showTheme = {
    id,
    version: id.startsWith("tadazz-demo-") ? "2.0.0" : "1.0.0",
    overrides: {},
  }

  if (webJoin) {
    extras.defaults.lobby = {
      ...extras.defaults.lobby,
      joinMode: "web-only",
      showPin: true,
      showQr: true,
      showRoster: false,
    }
  }

  extras.scenes = {}
  extras.timeline = [
    {
      id: crypto.randomUUID(),
      kind: "question",
      questionId,
    },
  ]

  if (scene) {
    const sceneId = crypto.randomUUID()
    extras.scenes[sceneId] = {
      id: sceneId,
      kind: "transition",
      title: "Native enhancement scene",
      durationMs: 5000,
      advance: "manual",
    }

    if (scene === "overlay") {
      extras.scenes[sceneId] = {
        id: sceneId,
        kind: "opening",
        title: "Native overlay controls",
        durationMs: 10000,
        advance: "manual",
        mediaUrl: "/media/native-preview.webm",
        mediaType: "video",
        stageLayout: "cinema",
        endBehavior: "holdFrame",
        overlayAnimations: [
          createDefaultOverlayAnimation({
            id: "native-edit-overlay",
            label: "Editable overlay",
            position: SAVED_OVERLAY_POSITION,
            rotationDeg: 15,
            assetUrl: "/media/native-overlay.json",
            timeBase: "scene",
            durationMs: 10000,
            loop: true,
          }),
        ],
      }
      extras.timeline.unshift({
        id: crypto.randomUUID(),
        kind: "opening",
        sceneId,
      })
    } else {
      extras.timeline.unshift({
        id: crypto.randomUUID(),
        kind: "transition",
        sceneId,
      })
    }
  }

  if (type === "multi" || (type === "single" && !scene && !many)) {
    extras.perQuestion[questionId] = {
      answerVisuals: [0, 1, 2, 3].map((answerIndex) => ({
        answerIndex,
        url: "/media/theme-answer.png",
        display: "both",
        alt: `Image ${answerIndex + 1}`,
      })),
    }
  }

  const headers = {
    Authorization: `Bearer ${token}`,
  }
  const saved = await request.post("/api/extensions/quizzes", {
    headers,
    data: {
      quizz,
      extras,
    },
  })
  expect(saved.ok(), await saved.text()).toBe(true)
  const { quizId } = (await saved.json()) as {
    quizId: string
  }
  const created = await request.post("/api/games", {
    headers,
    data: {
      quizzId: quizId,
    },
  })
  expect(created.ok(), await created.text()).toBe(true)
  const game = (await created.json()) as {
    gameId: string
    inviteCode: string
  }
  await page.addInitScript(
    (value) => localStorage.setItem("token", value),
    token,
  )
  const hostWire = observeLiveFlow(page)
  await page.goto(`/party/manager/${game.gameId}`)
  await skipPlatformOpening(page)
  const stage = page.getByTestId("tadazz-show")
  await expect(stage).toHaveCount(1)
  await expect(stage).toHaveAttribute("data-show-theme", id)
  await expect(stage).toHaveAttribute("data-theme-fallback", "false")

  if (id === "razzia-original") {
    await expect(stage).toHaveAttribute("data-native-layout", "true")
  } else {
    await expect(page.locator(".tzv4-stage")).toHaveCount(1)
    await expect(page.getByTestId("native-game-surface")).toHaveCount(0)
  }

  await setManualProgression(page)

  return {
    ...game,
    quizId,
    questionId,
    token,
    hostWire,
    origin: new URL(page.url()).origin,
  }
}
/* oxlint-enable max-params */
/** The Tadazz logo leaves the stage once the game starts. */
async function noGameLogo(page: Page) {
  await expect(
    page
      .getByTestId("tadazz-show")
      .locator(
        `img[src="${TADAZZ_PRODUCT_LOGO_URL}"]:not(.tz-intro-logo):visible`,
      ),
  ).toHaveCount(0)
}

async function noOverflow(page: Page, cinematic = false) {
  await expect(page.locator('[data-control-source="standalone"]')).toHaveCount(
    0,
  )
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true)
  await expect(page.getByTestId("tadazz-show")).toHaveCount(1)
  const surface = cinematic
    ? page.getByTestId("tadazz-show")
    : page.getByTestId("native-game-surface")
  const box = await surface.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.width).toBeGreaterThan(
    (await page.evaluate(() => innerWidth)) * 0.95,
  )

  if (cinematic) {
    await expect(page.locator(".tzv4-stage")).toHaveCount(1)
    await expect(page.getByTestId("native-game-surface")).toHaveCount(0)
  } else {
    await expect(page.locator(".tzv4-stage")).toHaveCount(0)
  }

  const scene = await page
    .getByTestId("tadazz-show")
    .getAttribute("data-show-scene")

  if (scene !== "lobby") {
    await noGameLogo(page)
  }
}
for (const family of families) {
  test(`${family}: native operator, responsive iPad, fixed brand and projector`, async ({
    page,
    browser,
    request,
  }, info) => {
    const game = await room(request, page, family)
    const ctx = await browser.newContext({
      viewport: {
        width: 1024,
        height: 768,
      },
      isMobile: true,
      hasTouch: true,
      locale: "en-US",
    })
    const player = await ctx.newPage()
    const displayBrowser = await browser.browserType().launch()

    try {
      await player.goto(`${game.origin}/game?pin=${game.inviteCode}`)
      await player.getByPlaceholder("Username here").fill("Responsive iPad")
      await player
        .getByRole("button", {
          name: "Submit",
          exact: true,
        })
        .click()
      await expect(page.getByTestId("host-connected-counter")).toHaveText(
        "1 / 1",
      )
      await page.bringToFront()
      await page
        .getByRole("button", {
          name: "Start",
          exact: true,
        })
        .click()
      await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
        "data-voting-open",
        "true",
      )
      await expect(
        player.getByRole("button", {
          name: /One/,
        }),
      ).toBeVisible()
      await noOverflow(page, family !== "razzia-original")
      await noOverflow(player)
      await expect(page.getByTestId("host-audio-controls")).toHaveAttribute(
        "data-platform-scope",
        "platform.host",
      )
      expect(
        await page
          .getByTestId("host-toggle-audio-mute")
          .evaluate((element) => getComputedStyle(element).fontFamily),
      ).toContain("Rubik Variable")
      expect(
        await page
          .getByTestId("host-toggle-audio-mute")
          .evaluate((element) => getComputedStyle(element).borderRadius),
        // Approved TDS v1 button radius: docs/extensions/plans/tds-tokens.json.
      ).toBe("999px")
      await page.getByTestId("host-pause-resume-btn").click()
      await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
        "data-game-paused",
        "true",
      )
      await expect(
        player.getByRole("button", {
          name: /One/,
        }),
      ).toBeDisabled()
      await player.screenshot({
        path: join(info.outputDir, "ipad-landscape.png"),
      })
      await player.setViewportSize({
        width: 768,
        height: 1024,
      })
      await noOverflow(player)
      await player.screenshot({
        path: join(info.outputDir, "ipad-portrait.png"),
      })
      await page.getByTestId("host-bottom-players-btn").click()
      await expect(page.getByRole("dialog")).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(page.getByRole("dialog")).toHaveCount(0)
      await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
        "data-game-paused",
        "true",
      )
      await page.getByTestId("host-pause-resume-btn").click()
      await player.bringToFront()
      await player
        .getByRole("button", {
          name: /One/,
        })
        .click()
      await expect(
        player.getByText("Waiting for the players to answer", {
          exact: true,
        }),
      ).toBeVisible()
      const display = await displayBrowser.newPage({
        viewport: {
          width: 1280,
          height: 720,
        },
        locale: "en-US",
      })
      await display.goto(`${game.origin}/display/${game.gameId}`)
      await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
        "data-show-theme",
        family,
      )
      await expect(display.getByTestId("manager-control-toolbar")).toHaveCount(
        0,
      )
      await expect(display.getByTestId("host-audio-controls")).toHaveCount(0)

      if (family === "razzia-original") {
        await expect(display.locator(".tzv4-stage")).toHaveCount(0)
        await expect(display.getByTestId("native-game-surface")).toBeVisible()
      } else {
        await expect(display.locator(".tzv4-stage")).toHaveCount(1)
      }

      await noGameLogo(display)

      await page.bringToFront()
      await endRecordedVote(page, game.hostWire, {
        questionId: game.questionId,
        count: 1,
      })
      await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
        "data-show-scene",
        "results",
      )
      await expect(
        player.getByText("Nice!", {
          exact: true,
        }),
      ).toBeVisible()
      await page.screenshot({
        path: join(info.outputDir, "native-host.png"),
      })
      await display.screenshot({
        path: join(info.outputDir, "projector.png"),
      })
    } finally {
      await ctx.close()
      await displayBrowser.close()
    }
  })
}
for (const type of ["multi", "estimation"]) {
  test(`native ${type} retains scoring, picture cards and confirmation`, async ({
    page,
    browser,
    request,
  }) => {
    const game = await room(request, page, "razzia-original", type)
    const ctx = await browser.newContext({
      viewport: {
        width: 1024,
        height: 768,
      },
      hasTouch: true,
      isMobile: true,
      locale: "en-US",
    })

    try {
      const player = await ctx.newPage()
      await player.goto(`${game.origin}/game?pin=${game.inviteCode}`)
      await player.getByPlaceholder("Username here").fill("Native Types")
      await player
        .getByRole("button", {
          name: "Submit",
          exact: true,
        })
        .click()
      await expect(page.getByTestId("host-connected-counter")).toHaveText(
        "1 / 1",
      )
      await page.bringToFront()
      await page
        .getByRole("button", {
          name: "Start",
          exact: true,
        })
        .click()
      await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
        "data-voting-open",
        "true",
      )
      await player.bringToFront()

      if (type === "multi") {
        await expect(
          player.locator('img[src="/media/theme-answer.png"]').first(),
        ).toBeVisible()
        await player
          .getByRole("button", {
            name: /One/,
          })
          .click()
        await player
          .getByRole("button", {
            name: /Three/,
          })
          .click()
      } else {
        await player.getByRole("spinbutton").fill("50")
      }

      await player
        .getByRole("button", {
          name: "Confirm",
          exact: true,
        })
        .click()
      await page.bringToFront()
      await endRecordedVote(page, game.hostWire, {
        questionId: game.questionId,
        count: 1,
      })
      await expect(
        player.getByText("Nice!", {
          exact: true,
        }),
      ).toBeVisible()
    } finally {
      await ctx.close()
    }
  })
}
test("native game keeps timeline scenes and original editor remains outside game styles", async ({
  page,
  request,
  browser,
}) => {
  const game = await room(request, page, "razzia-original", "single", true)
  const context = await browser.newContext()
  const participant = await context.newPage()
  await participant.goto(`${game.origin}/game?pin=${game.inviteCode}`)
  await participant.getByPlaceholder("Username here").fill("Scene QA")
  await participant
    .getByRole("button", {
      name: "Submit",
      exact: true,
    })
    .click()
  await expect(page.getByTestId("host-connected-counter")).toHaveText("1 / 1")
  await page.bringToFront()
  await page
    .getByRole("button", {
      name: "Start",
      exact: true,
    })
    .click()
  await expect(page.getByTestId("studio-scene-presenter")).toBeVisible()
  await expect(page.locator('[data-control-source="standalone"]')).toHaveCount(
    0,
  )
  await expect(
    page.getByText("Native enhancement scene", {
      exact: true,
    }),
  ).toBeVisible()
  await page.getByTestId("host-next-screen-btn").click()
  await expect(page.getByTestId("game-question-title")).toBeVisible()
  await page.goto(`/manager/quizz/${game.quizId}`)
  await openStudioSettings(page)
  for (const id of families) {
    await expect(page.getByTestId(`show-theme-${id}`)).toBeVisible()
  }
  await expect(page.getByTestId("tadazz-show")).toHaveCount(0)
  expect(
    await page
      .getByTestId("editor-save-btn")
      .evaluate((element) => getComputedStyle(element).fontFamily),
  ).toContain("Rubik Variable")
  await context.close()
})
test("operator projection preserves native audio preferences and can return to responsive controls", async ({
  page,
  request,
  browserName,
}) => {
  await room(request, page, "tadazz-demo-cosmic")
  const stage = page.getByTestId("tadazz-show")
  const originalStage = await stage.elementHandle()

  await page.getByTestId("host-toggle-audio-mute").click()
  await expect(page.getByTestId("host-toggle-audio-mute")).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await page.getByTestId("host-audio-volume").fill("0.37")
  await page.getByTestId("host-toggle-audio-pause").click()

  if (browserName === "webkit") {
    await page.evaluate(() => {
      HTMLElement.prototype.requestFullscreen = () =>
        Promise.reject(new Error("Fullscreen denial fixture"))
    })
  }

  await page.getByTestId("host-present-from-host-btn").click()

  if (browserName === "webkit") {
    await expect(page.getByTestId("manager-control-toolbar")).toBeVisible()
    await expect(page.getByTestId("host-toggle-audio-mute")).toHaveAttribute(
      "aria-pressed",
      "true",
    )

    await expect(page.getByTestId("host-audio-volume")).toHaveValue("0.37")
    await expect(page.getByTestId("host-toggle-audio-pause")).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    expect(await originalStage.evaluate((element) => element.isConnected)).toBe(
      true,
    )
    await expect(stage).toHaveCount(1)
    await expect(page.locator(".tzv4-stage")).toHaveCount(1)

    return
  }

  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-host-presenting",
    "true",
  )
  await expect(page.getByTestId("manager-control-toolbar")).toHaveCount(0)
  await expect(page.getByTestId("host-audio-controls")).toHaveCount(0)
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.fullscreenElement?.getAttribute("data-testid"),
      ),
    )
    .toBe("game-viewport")
  await page.keyboard.press("Escape")
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true)
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-host-presenting",
    "false",
  )
  expect(await originalStage.evaluate((element) => element.isConnected)).toBe(
    true,
  )
  await expect(stage).toHaveCount(1)
  await expect(stage).toHaveAttribute("data-show-theme", "tadazz-demo-cosmic")
  await expect(page.locator(".tzv4-stage")).toHaveCount(1)
  await expect(page.getByTestId("native-game-surface")).toHaveCount(0)
  await expect(page.getByTestId("host-toggle-audio-mute")).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await expect(page.getByTestId("host-audio-volume")).toHaveValue("0.37")
  await expect(page.getByTestId("host-toggle-audio-pause")).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await page.getByTestId("host-present-from-host-btn").click()
  await expect(stage).toHaveAttribute("data-host-presenting", "true")
  expect(await originalStage.evaluate((element) => element.isConnected)).toBe(
    true,
  )
  await page.keyboard.press("Escape")
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true)
  expect(await originalStage.evaluate((element) => element.isConnected)).toBe(
    true,
  )
  await expect(stage).toHaveCount(1)
  await expect(stage).toHaveAttribute("data-show-theme", "tadazz-demo-cosmic")
  await expect(page.locator(".tzv4-stage")).toHaveCount(1)
  await expect(page.getByTestId("native-game-surface")).toHaveCount(0)
})
test("native iPad keeps the upstream five choices reachable and scores the last choice", async ({
  page,
  request,
  browser,
}) => {
  const game = await room(
    request,
    page,
    "razzia-original",
    "single",
    false,
    true,
  )
  const context = await browser.newContext({
    viewport: {
      width: 1024,
      height: 768,
    },
    isMobile: true,
    hasTouch: true,
    locale: "en-US",
  })

  try {
    const player = await context.newPage()
    await player.goto(`${game.origin}/game?pin=${game.inviteCode}`)
    await player.getByPlaceholder("Username here").fill("Long list QA")
    await player
      .getByRole("button", {
        name: "Submit",
        exact: true,
      })
      .click()
    await expect(page.getByTestId("host-connected-counter")).toHaveText("1 / 1")
    await page.bringToFront()
    await page
      .getByRole("button", {
        name: "Start",
        exact: true,
      })
      .click()
    await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
      "data-voting-open",
      "true",
    )
    await player.bringToFront()
    expect(
      await player.evaluate(() => getComputedStyle(document.body).touchAction),
    ).toBe("pan-y")
    await player
      .getByRole("button", {
        name: /Option 5/,
      })
      .click()
    await page.bringToFront()
    await endRecordedVote(page, game.hostWire, {
      questionId: game.questionId,
      count: 1,
    })
    await expect(
      player.getByText("Nice!", {
        exact: true,
      }),
    ).toBeVisible()
  } finally {
    await context.close()
  }
})
test("native public lobby reuses the Razzia invitation and QR without management controls", async ({
  page,
  request,
  browser,
}) => {
  // QR is a per-show web-join choice; the approved default is phone-only.
  const game = await room(
    request,
    page,
    "razzia-original",
    "single",
    false,
    false,
    true,
  )
  const context = await browser.newContext({
    locale: "en-US",
  })

  try {
    const display = await context.newPage()
    await display.goto(`${game.origin}/display/${game.gameId}`)
    await expect(
      display.getByText(game.inviteCode, {
        exact: true,
      }),
    ).toBeVisible()
    const qrTrigger = display.getByRole("button", {
      name: "Show QR code",
      exact: true,
    })
    await expect(qrTrigger).toBeVisible()
    const joinUrl = `${game.origin}/game?pin=${game.inviteCode}`
    await expect(qrTrigger.getByRole("img")).toHaveAttribute(
      "data-qr-url",
      joinUrl,
    )
    await qrTrigger.click()
    const enlargedQr = display.getByRole("alertdialog")
    await expect(enlargedQr.getByRole("img")).toHaveAttribute(
      "data-qr-url",
      joinUrl,
    )
    await enlargedQr.getByRole("button", { name: "Close", exact: true }).click()
    await expect(enlargedQr).toBeHidden()
    await expect(display.getByTestId("manager-control-toolbar")).toHaveCount(0)
    await expect(display.getByTestId("host-bottom-players-btn")).toHaveCount(0)
    await expect(display.getByTestId("product-logo")).toHaveAttribute(
      "src",
      TADAZZ_PRODUCT_LOGO_URL,
    )
  } finally {
    await context.close()
  }
})
test("native overlays preserve saved geometry while allowing selection, style edits and saving", async ({
  page,
  request,
}, info) => {
  const game = await room(request, page, "razzia-original", "single", "overlay")
  const closeDrawer = async () => {
    const drawer = page.locator("[data-editor-drawer-close]:visible")
    const count = await drawer.count()
    expect(count).toBeLessThanOrEqual(1)

    if (count === 1) {
      await drawer.click()
    }
  }
  const openPanel = async (id: "timeline" | "edit") => {
    await closeDrawer()
    const panel = page.getByTestId(`editor-panel-${id}`)
    const toggle = page.getByTestId(`editor-panel-toggle-${id}`)

    // Reload can finish before the responsive workspace has hydrated. An
    // absent desktop panel is not evidence that its hidden mobile toggle opens it.
    await expect
      .poll(async () => (await panel.isVisible()) || (await toggle.isVisible()))
      .toBe(true)

    if (!(await panel.isVisible())) {
      await toggle.click()
    }

    await expect(panel).toBeVisible()

    if (id === "edit") {
      await openSceneAdvancedOptions(
        page,
        page.getByTestId("studio-scene-preview-controls"),
      )
    }
  }
  const selectSavedOverlay = async () => {
    await openPanel("timeline")
    const openingCard = page
      .getByTestId("editor-timeline")
      .getByTestId("editor-scene-card")
      .filter({
        has: page.getByRole("button", {
          name: "Native overlay controls",
          exact: true,
        }),
      })
    await expect(openingCard).toHaveCount(1)
    await expect(openingCard).toHaveAttribute("data-scene-kind", "opening")
    await openingCard.getByTestId("editor-scene-select").click()
    await openPanel("edit")
    await expect(page.getByTestId("scene-title-input")).toHaveValue(
      "Native overlay controls",
    )
    await page.getByTestId("scene-preview-mode-layers").click()
    const track = page.getByTestId("studio-preview-track-native-edit-overlay")
    await expect(track).toHaveJSProperty("tagName", "BUTTON")
    await track.click()
    await page.getByTestId("studio-preview-scrub-slider").fill("1000")
    await closeDrawer()
  }
  const readSavedOverlay = async () => {
    const saved = await request.get(`/api/extensions/quizzes/${game.quizId}`, {
      headers: { Authorization: `Bearer ${game.token}` },
    })
    expect(saved.status()).toBe(200)
    const { extras } = (await saved.json()) as {
      extras: import("../../../extensions/src/core").QuizExtrasV2
    }
    const scenes = extras.scenes as Record<
      string,
      {
        kind: string
        overlayAnimations?: Array<
          import("../../../extensions/src/core").CinematicOverlayAnimation
        >
      }
    >
    const overlays = Object.values(scenes)
      .filter((scene) => scene.kind === "opening")
      .flatMap((scene) => scene.overlayAnimations ?? [])
      .filter((item) => item.id === "native-edit-overlay")
    expect(overlays).toHaveLength(1)
    const [savedOverlay] = overlays

    return savedOverlay
  }
  // Studio V5 approval 1221110857236226 item 7 removes every position
  // authoring path while preserving geometry already stored in old games.
  await page.goto(`/manager/quizz/${game.quizId}`)
  await selectSavedOverlay()
  const stage = page.getByTestId("scene-preview-opening")
  await expect(stage).toHaveCount(1)
  const overlay = stage.getByTestId("cinematic-overlay-native-edit-overlay")
  await expect(overlay).toHaveCount(1)
  await expect(overlay).toBeVisible()
  await expect(overlay).toHaveJSProperty("tagName", "BUTTON")
  await expect(overlay).toHaveAttribute("data-control-source", "razzia")
  const expectRetainedPosition = async () => {
    await expect
      .poll(() =>
        overlay.evaluate((element) => ({
          left: element.style.left,
          top: element.style.top,
        })),
      )
      .toEqual({ left: "37%", top: "62%" })
  }
  await expectRetainedPosition()
  await overlay.focus()
  await overlay.press("ArrowRight")
  await overlay.press("Shift+ArrowDown")
  await expectRetainedPosition()
  const plane = await stage
    .getByTestId("cinematic-layer-stack-opening")
    .boundingBox()
  const box = await overlay.boundingBox()
  expect(plane).not.toBeNull()
  expect(box).not.toBeNull()
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(
    plane!.x + plane!.width * 0.65,
    plane!.y + plane!.height * 0.45,
    { steps: 5 },
  )
  await page.mouse.up()
  await expectRetainedPosition()
  // Releasing on the canvas background intentionally clears selection.
  // Select the original native button with Enter before editing its style.
  await overlay.focus()
  await overlay.press("Enter")
  await expect(
    overlay.getByTestId("cinematic-overlay-handle-native-edit-overlay"),
  ).toBeVisible()
  await expect(overlay).not.toHaveClass(/cursor-move/u)
  await openPanel("edit")
  for (const id of ["x", "y", "reset-center"]) {
    await expect(
      page.getByTestId(`studio-overlay-${id}-native-edit-overlay`),
    ).toHaveCount(0)
  }
  const label = page.getByTestId("studio-overlay-label-native-edit-overlay")
  const width = page.getByTestId("studio-overlay-width-native-edit-overlay")
  const opacity = page.getByTestId("studio-overlay-opacity-native-edit-overlay")
  const rotation = page.getByTestId(
    "studio-overlay-rotation-native-edit-overlay",
  )
  await expect(width).toHaveValue("28")
  await expect(rotation).toHaveValue("15")
  await label.fill("Geometry preserved layer")
  await width.fill("42")
  await expect(opacity).toHaveValue("100")
  await opacity.fill("")
  await expect(opacity).toHaveValue("100")
  await opacity.fill("0")
  await expect(opacity).toHaveValue("0")
  await closeDrawer()
  await expectRetainedPosition()
  // A selected hidden layer is intentionally shown as an editor ghost.
  // Deselect using the native canvas before asserting actual transparency.
  await stage.getByTestId("cinematic-layer-stack-opening").click({
    position: { x: 8, y: 8 },
  })
  await expect(overlay).toHaveCSS("opacity", "0")
  await saveStudioQuiz(page, game.quizId)
  const transparentOverlay = await readSavedOverlay()
  expect(transparentOverlay.opacity).toBe(0)
  expect(transparentOverlay.position).toEqual(SAVED_OVERLAY_POSITION)
  expect(transparentOverlay.rotationDeg).toBe(15)
  await page.reload()
  await selectSavedOverlay()
  await expectRetainedPosition()
  await stage.getByTestId("cinematic-layer-stack-opening").click({
    position: { x: 8, y: 8 },
  })
  await expect(overlay).toHaveCSS("opacity", "0")
  await openPanel("edit")
  await expect(opacity).toHaveValue("0")
  await expect(width).toHaveValue("42")
  await opacity.fill("70")
  await closeDrawer()
  await expectRetainedPosition()
  await expect
    .poll(() => overlay.evaluate((element) => element.style.width))
    .toBe("42%")
  await expect(overlay).toHaveCSS("opacity", "0.7")
  await expect(page.locator('[data-control-source="standalone"]')).toHaveCount(
    0,
  )
  await saveStudioQuiz(page, game.quizId)
  const savedOverlay = await readSavedOverlay()
  const assertSavedPosition = (position: unknown) =>
    deepStrictEqual(
      position,
      SAVED_OVERLAY_POSITION,
      "Saved overlay geometry must remain unchanged",
    )
  assertSavedPosition(savedOverlay.position)
  expect(savedOverlay.widthPct).toBe(42)
  expect(savedOverlay.opacity).toBe(0.7)
  expect(savedOverlay.rotationDeg).toBe(15)
  expect(savedOverlay.label).toBe("Geometry preserved layer")
  // These isolated response mutations prove this exact saved-position oracle
  // rejects movement, silent recentering and loss; they do not mutate a server.
  for (const mutatedPosition of [
    { x: 0.38, y: 0.62 },
    { x: 0.5, y: 0.5 },
    undefined,
  ]) {
    expect(() => assertSavedPosition(mutatedPosition)).toThrow()
  }
  await page.reload()
  await selectSavedOverlay()
  await expectRetainedPosition()
  await openPanel("edit")
  await expect(label).toHaveValue("Geometry preserved layer")
  await expect(width).toHaveValue("42")
  await expect(opacity).toHaveValue("70")
  await expect(rotation).toHaveValue("15")
  await closeDrawer()
  await expectRetainedPosition()
  await page.screenshot({
    path: info.outputPath("native-overlay-controls.png"),
  })
  await info.attach("native-overlay-geometry.json", {
    body: JSON.stringify(
      {
        authorityTask: "1221110857236226",
        authorityItem: 7,
        savedPosition: savedOverlay.position,
        savedWidthPct: savedOverlay.widthPct,
        savedOpacity: savedOverlay.opacity,
        savedRotationDeg: savedOverlay.rotationDeg,
        keyboardAndPointerMovedGeometry: false,
        actualSaveAndReload: true,
        zeroOpacitySavedAndReloaded: true,
        zeroOpacityObserved: transparentOverlay.opacity,
        emptyOpacityInputDefaultsToPercent: 100,
        serializedPositionNegativeControlsDetected: 3,
        physicalSafari: false,
      },
      null,
      2,
    ),
    contentType: "application/json",
  })
})
