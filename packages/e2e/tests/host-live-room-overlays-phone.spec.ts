import { TZILA_PILOT_SECRET } from "../utils/constants"
import { test, expect } from "@playwright/test"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
} from "../../../extensions/src/core"
import { getLegacyManagerToken } from "../utils/seed-legacy-manager"
import { skipPlatformOpening, startGame } from "../utils/manager"

test("live overlays preserve paused question, private phone identity, redial and points", async ({
  page: host,
  browser,
  request,
}, info) => {
  test.setTimeout(180000)
  const quiz = {
    subject: `Phone overlay QA ${Date.now()}`,
    gameMode: "quiz" as const,
    questions: [
      {
        type: "single" as const,
        question: "Phone QA",
        answers: ["Correct", "Other"],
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
    id: "tadazz-classic",
    version: "1.0.0",
    overrides: {},
  }
  extras.defaults.advanceMode = "manual"
  extras.defaults.lobby = {
    ...extras.defaults.lobby,
    joinMode: "phone-only",
    showPin: true,
    showQr: false,
    showRoster: false,
    showBothPhoneRegions: true,
    dialNumbers: { il: "+972795550000", uk: "+442079460000" },
  }
  const knownPhone = "+447700900001"
  const guestPhone = "+447700900002"
  extras.roster.participants = [
    {
      rosterPlayerId: "qa-named-phone",
      displayName: "QA Named Caller",
      phoneE164: knownPhone,
    },
    {
      rosterPlayerId: "qa-absent-phone",
      displayName: "QA Not Joined",
      phoneE164: "+447700900003",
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
  await host.goto(`/party/manager/${gameId}?lng=en`)
  await skipPlatformOpening(host)
  const originalUrl = host.url()
  const pin = host.getByTestId("host-room-pin-btn")
  const players = host.getByTestId("host-bottom-players-btn")
  const join = host.getByTestId("host-room-join-overlay")
  const roster = host.getByTestId("host-players-modal")
  const stage = host.getByTestId("tadazz-show")
  const pilot = async (data: Record<string, unknown>) => {
    const response = await request.post("/api/games/pilot-phone", {
      headers: { "x-tada-pilot-secret": TZILA_PILOT_SECRET },
      data,
    })
    expect(response.ok(), await response.text()).toBe(true)

    return (await response.json()) as {
      rosterPlayerId: string
      state: { epoch: number; points: number; acceptingAnswers: boolean }
      accepted?: boolean
    }
  }
  const displayContext = await browser.newContext({
    baseURL: new URL(originalUrl).origin,
  })

  try {
    const display = await displayContext.newPage()
    const publicFrames: string[] = []
    display.on("websocket", (ws) =>
      ws.on("framereceived", ({ payload }) =>
        publicFrames.push(payload.toString()),
      ),
    )
    await display.goto(`/display/${gameId}`)
    await expect(
      display.getByText(inviteCode, { exact: true }).first(),
    ).toBeVisible()
    await players.click()
    await expect(roster.getByTestId("kpi-not-joined")).toContainText("2")
    const known = await pilot({
      action: "join_or_poll",
      inviteCode,
      phone: knownPhone,
      callId: "qa-known-1",
    })
    const guest = await pilot({
      action: "join_or_poll",
      inviteCode,
      phone: guestPhone,
      callId: "qa-guest-1",
    })
    expect(known.rosterPlayerId).toBe("qa-named-phone")
    await expect(roster.getByTestId("kpi-connected")).toContainText("2")
    await expect(roster.getByTestId("kpi-not-joined")).toContainText("1")
    await expect(
      roster.getByTestId("host-player-name-qa-named-phone"),
    ).toHaveText("QA Named Caller")
    await expect(
      roster.getByTestId("host-player-phone-qa-named-phone"),
    ).toContainText(knownPhone)
    await expect(
      roster.getByTestId(`host-player-phone-${guest.rosterPlayerId}`),
    ).toContainText(guestPhone)
    await host.getByTestId("host-players-close-btn").click()
    await startGame(host)
    await expect(stage).toHaveAttribute("data-show-scene", "voting")
    const timer = host.getByTestId("tadazz-timer").filter({ visible: true })
    await expect(timer).toBeVisible()
    await host.getByTestId("host-pause-resume-btn").click()
    await expect(stage).toHaveAttribute("data-game-paused", "true")
    const beforeTimer = await timer.textContent()
    const clockSeconds = (value: string | null) =>
      (value?.match(/\d+/gu) ?? [])
        .map(Number)
        .reduce((acc, part) => acc * 60 + part, 0)
    expect(clockSeconds(beforeTimer)).toBeGreaterThan(0)
    const beforePhone = await pilot({
      action: "join_or_poll",
      gameId,
      rosterPlayerId: known.rosterPlayerId,
      phone: knownPhone,
      callId: "qa-known-1",
    })
    await pin.click()
    await expect(join).toBeVisible()
    await expect(join.getByTestId("tadazz-lobby-pin")).toHaveText(inviteCode)
    await expect(join.getByTestId("tadazz-lobby-phone")).toContainText("+972")
    await expect(join.getByTestId("tadazz-lobby-phone")).toContainText("+44")
    await expect(join.getByTestId("tadazz-lobby-url")).toHaveCount(0)
    await expect(join.locator("[data-qr-url]")).toHaveCount(0)
    // Screenshot must not finish the live stage Web Animations timer.
    await host.waitForTimeout(350)
    await host.screenshot({
      path: info.outputPath("paused-join-two-regions.png"),
    })
    await host.waitForTimeout(1100)
    await expect(timer).toHaveText(beforeTimer ?? "")
    await host.mouse.click(4, 4)
    await expect(join).toHaveCount(0)
    await expect(pin).toBeFocused()
    await players.click()
    await pilot({
      action: "hangup",
      gameId,
      rosterPlayerId: known.rosterPlayerId,
      phone: knownPhone,
      callId: "qa-known-1",
    })
    await expect(roster.getByTestId("kpi-disconnected")).toContainText("1")
    await expect(
      roster
        .getByTestId("host-player-row-qa-named-phone")
        .locator('[data-status="disconnected"]'),
    ).toBeVisible()
    const rebound = await pilot({
      action: "join_or_poll",
      gameId,
      rosterPlayerId: known.rosterPlayerId,
      phone: knownPhone,
      callId: "qa-known-2",
    })
    expect(rebound.rosterPlayerId).toBe(known.rosterPlayerId)
    expect(rebound.state.points).toBe(beforePhone.state.points)
    await expect(roster.getByTestId("kpi-connected")).toContainText("2")
    await expect(
      roster.getByTestId("host-player-row-qa-named-phone"),
    ).toHaveCount(1)
    await expect(
      roster
        .getByTestId("host-player-row-qa-named-phone")
        .locator('[data-status="connected"]'),
    ).toBeVisible()
    await expect(stage).toHaveAttribute("data-game-paused", "true")
    await expect(timer).toHaveText(beforeTimer ?? "")
    // Screenshot must not finish the live stage Web Animations timer.
    await host.waitForTimeout(350)
    await host.screenshot({
      path: info.outputPath("paused-private-roster-redial.png"),
    })
    await host.keyboard.press("Escape")
    await expect(roster).toHaveCount(0)
    await host.getByTestId("host-pause-resume-btn").click()
    await expect(stage).toHaveAttribute("data-game-paused", "false")
    await expect
      .poll(async () => clockSeconds(await timer.textContent()))
      .toBeLessThan(clockSeconds(beforeTimer))
    const polled = await pilot({
      action: "join_or_poll",
      gameId,
      rosterPlayerId: known.rosterPlayerId,
      phone: knownPhone,
      callId: "qa-known-2",
    })
    const voted = await pilot({
      action: "answer",
      gameId,
      rosterPlayerId: known.rosterPlayerId,
      phone: knownPhone,
      callId: "qa-known-2",
      epoch: polled.state.epoch,
      answerIndex: 0,
    })
    expect(voted.accepted).toBe(true)
    await host.getByTestId("host-end-timer-btn").click()
    await expect(stage).toHaveAttribute("data-show-scene", "results")
    await expect
      .poll(
        async () =>
          (
            await pilot({
              action: "join_or_poll",
              gameId,
              rosterPlayerId: known.rosterPlayerId,
              phone: knownPhone,
              callId: "qa-known-2",
            })
          ).state.points,
      )
      .toBeGreaterThan(0)
    const scored = await pilot({
      action: "join_or_poll",
      gameId,
      rosterPlayerId: known.rosterPlayerId,
      phone: knownPhone,
      callId: "qa-known-2",
    })
    await players.click()
    await expect(
      roster.getByTestId("host-player-points-qa-named-phone"),
    ).toContainText(String(scored.state.points))
    await host.getByTestId("host-players-close-btn").click()
    await pin.click()
    await expect(join.getByTestId("tadazz-lobby-pin")).toHaveText(inviteCode)
    await host.getByTestId("host-room-join-close").click()
    expect(
      (
        await pilot({
          action: "join_or_poll",
          gameId,
          rosterPlayerId: known.rosterPlayerId,
          phone: knownPhone,
          callId: "qa-known-2",
        })
      ).state.points,
    ).toBe(scored.state.points)
    await expect(display.getByTestId("host-room-pin-btn")).toHaveCount(0)
    await expect(display.getByTestId("host-bottom-players-btn")).toHaveCount(0)
    expect(publicFrames.join("\n")).not.toContain(knownPhone)
    expect(publicFrames.join("\n")).not.toContain(guestPhone)
    expect(publicFrames.join("\n")).not.toContain("QA Named Caller")
    expect(
      (await display.request.get(`/api/games/${gameId}/roster`)).ok(),
    ).toBe(false)
    expect(host.url()).toBe(originalUrl)
  } finally {
    await displayContext.close()
  }
})
