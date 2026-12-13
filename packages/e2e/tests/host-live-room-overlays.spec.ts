import { test, expect, type Locator } from "@playwright/test"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  RAZZIA_THEME_ID,
} from "../../../extensions/src/core"
import { getLegacyManagerToken } from "../utils/seed-legacy-manager"
import { skipPlatformOpening, startGame } from "../utils/manager"
import { joinGame } from "../utils/player"

async function compact(panel: Locator, viewportHeight: number) {
  const bounds = await panel.boundingBox()
  expect(bounds).not.toBeNull()
  expect(bounds!.height).toBeLessThan(viewportHeight * 0.81)
  expect(bounds!.y).toBeGreaterThan(0)
  expect(bounds!.y + bounds!.height).toBeLessThan(viewportHeight)
}

for (const variant of [
  {
    theme: "tadazz-classic",
    language: "en",
    width: 1280,
    height: 900,
    mode: "both" as const,
  },
  {
    theme: RAZZIA_THEME_ID,
    language: "he",
    width: 390,
    height: 844,
    mode: "phone-only" as const,
  },
]) {
  test(`live host overlays ${variant.theme} / ${variant.language}`, async ({
    page: host,
    browser,
    request,
  }, info) => {
    await host.setViewportSize({ width: variant.width, height: variant.height })
    const quiz = {
      subject: `Overlay QA ${Date.now()}`,
      gameMode: "quiz" as const,
      questions: [
        {
          type: "single" as const,
          question: "QA question",
          answers: ["One", "Two"],
          solutions: [0],
          cooldown: 3,
          time: 120,
        },
      ],
    }
    const extras = createDefaultQuizExtrasV2(
      "draft",
      [crypto.randomUUID()],
      computeCanonicalBaseDigest(quiz),
    )
    extras.defaults.showTheme = {
      id: variant.theme,
      version: "1.0.0",
      overrides: {},
    }
    extras.defaults.advanceMode = "manual"
    extras.defaults.lobby = {
      ...extras.defaults.lobby,
      joinMode: variant.mode,
      showPin: true,
      showQr: variant.mode === "both",
      showRoster: false,
    }
    extras.roster.participants = [
      {
        rosterPlayerId: "qa-web",
        displayName: "Registered QA",
        phoneE164: null,
      },
      {
        rosterPlayerId: "qa-phone",
        displayName: "Absent QA",
        phoneE164: "+447700900001",
      },
    ]
    const token = await getLegacyManagerToken(request)
    const headers = { Authorization: `Bearer ${token}` }
    const saved = await request.post("/api/extensions/quizzes", {
      headers,
      data: { quizz: quiz, extras },
    })
    expect(saved.ok(), await saved.text()).toBe(true)
    const { quizId } = (await saved.json()) as { quizId: string }
    const created = await request.post("/api/games", {
      headers,
      data: { quizzId: quizId },
    })
    expect(created.ok(), await created.text()).toBe(true)
    const { gameId, inviteCode } = (await created.json()) as {
      gameId: string
      inviteCode: string
    }
    await host.addInitScript(
      (value) => localStorage.setItem("token", value),
      token,
    )
    await host.goto(`/party/manager/${gameId}?lng=${variant.language}`)
    const url = host.url()
    const pin = host.getByTestId("host-room-pin-btn")
    const players = host.getByTestId("host-bottom-players-btn")
    const join = host.getByTestId("host-room-join-overlay")
    const roster = host.getByTestId("host-players-modal")

    await expect(pin).toContainText(inviteCode)
    await pin.click()
    await expect(join).toBeVisible()
    await expect(join.getByTestId("tadazz-lobby-pin")).toHaveText(inviteCode)
    await expect(join.getByTestId("tadazz-lobby-phone")).toBeVisible()
    await compact(join, variant.height)
    await expect(join.locator("[data-qr-url]")).toHaveCount(
      variant.mode === "both" ? 1 : 0,
    )
    await expect(join.getByTestId("tadazz-lobby-url")).toHaveCount(
      variant.mode === "both" ? 1 : 0,
    )
    await host.screenshot({ path: info.outputPath("opening-join.png") })
    await host.keyboard.press("Escape")
    await expect(join).toHaveCount(0)
    await expect(pin).toBeFocused()
    expect(host.url()).toBe(url)

    await skipPlatformOpening(host)
    await expect(pin).toContainText(inviteCode)
    await players.click()
    await expect(roster).toBeVisible()
    await expect(roster.getByTestId("kpi-not-joined")).toContainText("2")
    await expect(roster.getByTestId("host-player-name-qa-phone")).toHaveText(
      "Absent QA",
    )
    await expect(
      roster.getByTestId("host-player-phone-qa-phone"),
    ).toContainText(/900001|900 001|9000 01|9000-01/u)
    await compact(roster, variant.height)
    await host.screenshot({ path: info.outputPath("lobby-roster.png") })

    const displayContext = await browser.newContext({
      baseURL: new URL(url).origin,
    })
    const display = await displayContext.newPage()

    try {
      await display.goto(`/display/${gameId}`)
      await expect(
        display.getByText(inviteCode, { exact: true }).first(),
      ).toBeVisible()
      await expect(display.getByTestId("host-room-pin-btn")).toHaveCount(0)
      await expect(display.getByTestId("host-bottom-players-btn")).toHaveCount(
        0,
      )
      await expect(display.getByText("Absent QA", { exact: true })).toHaveCount(
        0,
      )
      await expect(display.getByText(/7700.*900001/u)).toHaveCount(0)
      const denied = await display.request.get(`/api/games/${gameId}/roster`)
      expect([401, 403]).toContain(denied.status())

      if (variant.mode === "both") {
        const playerContext = await browser.newContext({
          baseURL: new URL(url).origin,
          locale: "en-US",
        })

        try {
          const player = await playerContext.newPage()
          await joinGame(player, inviteCode, "Registered QA")
          await expect(roster.getByTestId("kpi-connected")).toContainText("1")
          await expect(roster.getByTestId("kpi-not-joined")).toContainText("1")
          await roster
            .getByTestId("host-modal-filter")
            .selectOption("connected")
          await expect(
            roster.getByTestId("host-player-row-qa-web"),
          ).toBeVisible()
          await expect(
            roster.getByTestId("host-player-row-qa-phone"),
          ).toHaveCount(0)
          await roster.getByTestId("host-modal-filter").selectOption("all")
          await host.getByTestId("host-players-close-btn").click()
          await expect(roster).toHaveCount(0)
          await startGame(host)
          const stage = host.getByTestId("tadazz-show")
          await expect(stage).toHaveAttribute("data-show-scene", "voting")
          const timer = host
            .getByTestId("tadazz-timer")
            .filter({ visible: true })
          await expect(timer).toBeVisible()
          const remaining = async () => {
            const value = (await timer.textContent()) ?? ""
            const parts = value.match(/\d+/gu)?.map(Number) ?? []

            return parts.reduce((total, part) => total * 60 + part, 0)
          }
          const initial = await remaining()
          expect(initial).toBeGreaterThan(0)
          await pin.click()
          await expect(join).toBeVisible()
          await expect(join.getByTestId("tadazz-lobby-pin")).toHaveText(
            inviteCode,
          )
          await expect.poll(remaining, { timeout: 10000 }).toBeLessThan(initial)
          await expect(stage).toHaveAttribute("data-show-scene", "voting")
          expect(host.url()).toBe(url)
          await host.screenshot({
            path: info.outputPath("live-question-join.png"),
          })
          await host.keyboard.press("Escape")
          await players.click()
          await expect(roster.getByTestId("kpi-connected")).toContainText("1")
          await player.close()
          await expect(roster.getByTestId("kpi-disconnected")).toContainText(
            "1",
          )
          await expect(stage).toHaveAttribute("data-show-scene", "voting")
          await host.screenshot({
            path: info.outputPath("live-question-disconnected.png"),
          })
          await host.getByTestId("host-players-close-btn").click()
        } finally {
          await playerContext.close()
        }
      } else {
        await expect(host.locator("html")).toHaveAttribute("dir", "rtl")
        await host.getByTestId("host-players-close-btn").click()
        await pin.click()
        await expect(join).toBeVisible()
        await expect(join.getByTestId("tadazz-lobby-pin")).toHaveText(
          inviteCode,
        )
        await expect(join.getByTestId("tadazz-lobby-url")).toHaveCount(0)
        await expect(join.locator("[data-qr-url]")).toHaveCount(0)
        await host.getByTestId("host-room-join-close").click()
      }

      expect(host.url()).toBe(url)
    } finally {
      await displayContext.close()
    }
  })
}
