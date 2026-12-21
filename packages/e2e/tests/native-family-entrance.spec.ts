import { test, expect, type Page, type APIResponse } from "@playwright/test"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

interface MotionWindow {
  __familyAnimations?: Animation[]
  __familyCsp?: string[]
}
interface FamilyGame {
  extras: {
    defaults: {
      showTheme: {
        id: string
        version: string
        overrides?: { answerEntrance?: string }
      }
    }
  }
}
async function json<T>(response: APIResponse): Promise<T> {
  expect(response.ok(), await response.text()).toBe(true)

  return (await response.json()) as T
}
function observeNativeMotion() {
  const animations: Animation[] = []
  const csp: string[] = []
  Object.assign(window, { __familyAnimations: animations, __familyCsp: csp })
  window.addEventListener("securitypolicyviolation", (event) => {
    csp.push(event.effectiveDirective)
  })
  // oxlint-disable-next-line typescript/unbound-method -- Observation invokes the native method with its original element.
  const { animate } = Element.prototype
  Element.prototype.animate = function record(this: Element, ...args) {
    const animation = animate.apply(this, args)
    animations.push(animation)

    return animation
  }
}
async function entrances(page: Page) {
  return page.evaluate(() =>
    ((window as unknown as MotionWindow).__familyAnimations ?? [])
      .filter((animation) => animation.id === "tadazz-answer-entrance")
      .map((animation) => {
        const effect = animation.effect as KeyframeEffect | null
        const timing = effect?.getTiming()

        return {
          answer: effect?.target?.getAttribute("data-v4-choice"),
          delay: timing?.delay,
          duration: timing?.duration,
          firstTransform: effect?.getKeyframes().at(0)?.transform,
          state: animation.playState,
        }
      }),
  )
}

test("native Family default runs sequential entrances in a real three-role room", async ({
  page,
  context,
  browser,
}, info) => {
  const checks: Record<string, boolean> = {}
  const pageErrors: string[] = []
  const proof: Record<string, unknown> = {
    passed: false,
    scope: "real account API, public Family installation and live socket room",
    checks,
    pageErrors,
  }
  mkdirSync(info.outputDir, { recursive: true })
  const save = () =>
    writeFileSync(
      join(info.outputDir, "family-entrance-proof.json"),
      JSON.stringify(proof, null, 2),
    )
  page.on("pageerror", (error) => pageErrors.push(error.name))
  await context.addInitScript(observeNativeMotion)
  const author = await json<{ token: string }>(
    await context.request.post("/api/accounts/login", {
      data: {
        email: "parity-author@example.invalid",
        password: "External-parity-synthetic-only-2026",
      },
    }),
  )
  const headers = { Authorization: `Bearer ${author.token}` }
  await context.addInitScript((token) => {
    if (location.origin === "http://127.0.0.1:3290") {
      localStorage.setItem("token", token)
    }
  }, author.token)
  const installed = await json<{ quizzId: string }>(
    await context.request.post(
      "/api/extensions/catalogue/family-mixup/install",
      { headers },
    ),
  )
  const saved = await json<FamilyGame>(
    await context.request.get(`/api/extensions/quizzes/${installed.quizzId}`, {
      headers,
    }),
  )
  expect(saved.extras.defaults.showTheme.id).toBe("family-mixup")
  expect(
    saved.extras.defaults.showTheme.overrides?.answerEntrance,
  ).toBeUndefined()
  proof.theme = {
    id: saved.extras.defaults.showTheme.id,
    version: saved.extras.defaults.showTheme.version,
    explicitEntranceOverride: false,
    catalogueId: "family-mixup",
  }
  checks.actualFamilyCatalogueAndDefault = true
  const room = await json<{ gameId: string; inviteCode: string }>(
    await context.request.post("/api/games", {
      headers,
      data: { quizzId: installed.quizzId },
    }),
  )
  await json(
    await context.request.patch(`/api/games/${room.gameId}/settings`, {
      headers,
      data: {
        endOnAllAnswered: false,
        lobbyPresentation: { joinMode: "web-only" },
        autoAdvance: { enable: false, responsesDelay: 5, leaderboardDelay: 5 },
      },
    }),
  )
  await json(
    await context.request.patch(`/api/games/${room.gameId}/roster/settings`, {
      headers,
      data: { allowUnregisteredPlayers: true },
    }),
  )
  const playerContext = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 844 },
    locale: "en-US",
  })
  const displayContext = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1024, height: 768 },
    locale: "en-US",
  })
  await playerContext.addInitScript(observeNativeMotion)
  await displayContext.addInitScript(observeNativeMotion)
  const player = await playerContext.newPage()
  const display = await displayContext.newPage()
  player.on("pageerror", (error) => pageErrors.push(error.name))
  display.on("pageerror", (error) => pageErrors.push(error.name))

  try {
    await page.goto(`/party/manager/${room.gameId}?lng=en`)
    await page.getByTestId("platform-opening-start").click()
    await page.getByTestId("platform-opening-skip").click()
    await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
      "data-show-theme",
      "family-mixup",
    )
    await player.goto("http://127.0.0.1:3290/game?lng=en")
    await player
      .getByRole("textbox", { name: "PIN digit 1", exact: true })
      .click()
    await player.keyboard.type(room.inviteCode)
    await player.getByRole("button", { name: "Join game", exact: true }).click()
    await player.getByPlaceholder("Username here").fill("Family Player")
    await player.getByRole("button", { name: "Submit", exact: true }).click()
    await expect(page.getByTestId("host-connected-counter")).toHaveText(
      /1\s*\/\s*1/u,
    )
    await display.goto(`http://127.0.0.1:3290/display/${room.gameId}?lng=en`)
    await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
      "data-role",
      "spectator",
    )
    await page.getByRole("button", { name: "Start", exact: true }).click()
    const hostShow = page.getByTestId("tadazz-show")
    const playerShow = player.getByTestId("tadazz-show")
    const playerAnswer = player.locator(
      'button[data-studio-element="answer:0"]',
    )
    await expect(hostShow).toHaveAttribute("data-voting-open", "true", {
      timeout: 45000,
    })
    await expect(hostShow.locator(".fm-answers .fm-choice")).toHaveCount(4)
    await expect(playerAnswer).toBeEnabled()
    await expect(playerShow).toHaveAttribute("data-show-theme", "family-mixup")
    await expect.poll(async () => (await entrances(display)).length).toBe(4)
    await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
      "data-show-theme",
      "family-mixup",
    )
    expect(await page.locator('iframe[src*="/render?"]').count()).toBe(0)
    const tracks = await entrances(page)
    const displayTracks = await entrances(display)
    expect(tracks).toHaveLength(4)
    expect(displayTracks).toHaveLength(4)
    const delays = tracks
      .map((track) => Number(track.delay))
      .sort((a, b) => a - b)
    expect(
      delays.map((delay, index) => delay - delays[0] - index * 620),
    ).toEqual([0, 0, 0, 0])
    expect(tracks.every((track) => track.duration === 1000)).toBe(true)
    expect(
      new Set(tracks.map((track) => track.firstTransform)).size,
    ).toBeGreaterThan(1)
    proof.answerTracks = tracks
    checks.nativeSequentialCascadeWithDifferentDirections = true
    checks.managerPlayerSpectatorUseNativeFamily = true
    save()
    await page.getByTestId("host-pause-resume-btn").click()
    await expect(hostShow).toHaveAttribute("data-game-paused", "true")
    await expect(playerShow).toHaveAttribute("data-voting-open", "false")
    await expect(playerAnswer).toBeDisabled()
    await page.getByTestId("host-pause-resume-btn").click()
    await expect(playerShow).toHaveAttribute("data-voting-open", "true")
    await expect(playerAnswer).toBeEnabled()
    expect(await entrances(page)).toHaveLength(4)
    checks.pauseAndResumePreserveEntrance = true
    await playerAnswer.click()
    await expect(
      player.locator('button[data-studio-element="answer:0"]:enabled'),
    ).toHaveCount(0)
    await page.getByTestId("host-end-timer-btn").click()
    await expect(hostShow).toHaveAttribute("data-show-scene", "results")
    await expect(hostShow.locator(".fm-answers")).toHaveAttribute(
      "data-results",
      "true",
    )
    await expect(hostShow.locator(".result-percentage").first()).toHaveText(
      "100%",
      { timeout: 15000 },
    )
    expect(await entrances(page)).toHaveLength(4)
    checks.realVoteAndNativeSurveyResults = true
    checks.resultsDoNotReplayEntrance = true
    const csp = await Promise.all(
      [page, player, display].map((surface) =>
        surface.evaluate(
          () => (window as unknown as MotionWindow).__familyCsp ?? [],
        ),
      ),
    )
    expect(pageErrors).toEqual([])
    expect(csp.flat()).toEqual([])
    proof.cspViolations = csp.flat()
    proof.passed = true
  } finally {
    save()
    await playerContext.close()
    await displayContext.close()
  }
})
