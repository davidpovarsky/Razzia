import { test, expect, type Page } from "@playwright/test"
import { randomUUID } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { skipPlatformOpening, next, startGame } from "../utils/manager"
import { answer, confirm, expectPoints, joinGame } from "../utils/player"
import { t } from "../utils/i18n"
import { CONFIG_PATH } from "../utils/constants"
import { join } from "node:path"

// Independent acceptance oracle: these expected scores come from the rules,
// never from the scoring implementation or a response that is being checked.
const expectedPoints = [500, 1000, 800, 1550]
interface Wire {
  direction: string
  payload: string
  at: number
}
function capture(page: Page, wire: Wire[]) {
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) =>
      wire.push({
        direction: "received",
        payload: payload.toString(),
        at: Date.now(),
      }),
    )
    socket.on("framesent", ({ payload }) =>
      wire.push({
        direction: "sent",
        payload: payload.toString(),
        at: Date.now(),
      }),
    )
  })
}

async function manualCompletion(host: Page) {
  await host.getByRole("button", { name: t("game:settings.title") }).click()
  const dialog = host.getByRole("dialog")
  const all = dialog.getByTestId("settings-end-on-all-answered")

  if ((await all.getAttribute("aria-checked")) === "true") {
    await all.click()
  }

  await expect(all).toHaveAttribute("aria-checked", "false")
  const auto = dialog.getByRole("switch", {
    name: t("game:settings.autoAdvance.label"),
    exact: true,
  })

  if ((await auto.getAttribute("aria-checked")) === "true") {
    await auto.click()
  }

  await expect(auto).toHaveAttribute("aria-checked", "false")
  await dialog
    .getByRole("button", { name: t("common:save"), exact: true })
    .click()
  await expect(dialog).toBeHidden()
}

test("TQL-07 independent all-type score oracle, host/display agreement and reload recovery", async ({
  page: host,
  browser,
  request,
}, info) => {
  const wire: Wire[] = []
  capture(host, wire)
  const address = `tql-golden-${randomUUID()}@example.invalid`
  const password = "Isolated-TQL-Golden-Passphrase"
  await host.goto("/signup")
  await host.getByLabel("Email address", { exact: true }).fill(address)
  await host.getByLabel("Password", { exact: true }).fill(password)
  await host
    .getByRole("button", { name: "Create free account", exact: true })
    .click()
  await expect(host.getByLabel("Six-digit code")).toBeVisible()
  const mail = JSON.parse(
    readFileSync(join(CONFIG_PATH, "test-mail.json"), "utf8"),
  ) as Record<string, { code: string }>
  await host.getByLabel("Six-digit code").fill(mail[address].code)
  await host.getByRole("button", { name: "Verify email", exact: true }).click()
  await expect(
    host.getByText("Email verified. You can now log in.", { exact: true }),
  ).toBeVisible()
  await host.getByLabel("Password", { exact: true }).fill(password)
  await host.getByRole("button", { name: "Log in", exact: true }).click()
  await expect(host).toHaveURL(/\/studio$/u)
  const token = await host.evaluate(() => localStorage.getItem("token"))
  expect(token).toBeTruthy()
  const title = `TQL independent scoring ${randomUUID()}`
  const questions = [
    {
      type: "single",
      question: "TQL single worth 500",
      answers: ["Right", "Wrong"],
      solutions: [0],
      cooldown: 3,
      time: -1,
      maxPoints: 500,
    },
    {
      type: "multi",
      question: "TQL balanced partial credit",
      answers: ["Red", "Blue", "Green"],
      solutions: [0, 1],
      cooldown: 3,
      time: -1,
      options: { scoringMode: "balanced" },
    },
    {
      type: "multi",
      question: "TQL strict partial answer loses 200",
      answers: ["Red", "Blue", "Green"],
      solutions: [0, 1],
      cooldown: 3,
      time: -1,
      penalty: 200,
      options: { scoringMode: "strict" },
    },
    {
      type: "estimation",
      question: "TQL estimate 50 within margin 10",
      answers: [],
      solutions: [50],
      cooldown: 3,
      time: -1,
      options: { inputMode: "input", min: 0, max: 100, step: 1, margin: 10 },
    },
  ]
  const saved = await request.post("/api/quizz", {
    headers: { Authorization: `Bearer ${token}` },
    data: { id: randomUUID(), subject: title, gameMode: "quiz", questions },
  })
  expect(saved.ok(), await saved.text()).toBeTruthy()
  const { id: quizId } = (await saved.json()) as { id: string }
  expect(quizId).toBeTruthy()
  const launch = await request.post("/api/games", {
    headers: { Authorization: `Bearer ${token}` },
    data: { quizzId: quizId, requestId: randomUUID() },
  })
  expect(launch.status(), await launch.text()).toBe(201)
  const { gameId, inviteCode: pin } = (await launch.json()) as {
    gameId: string
    inviteCode: string
  }
  await host.goto(`/party/manager/${gameId}`)
  await skipPlatformOpening(host)
  await manualCompletion(host)
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "en-US",
  })
  const player = await ctx.newPage()
  const display = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    locale: "en-US",
  })
  capture(player, wire)
  capture(display, wire)
  const errors: string[] = []
  for (const page of [host, player, display]) {
    page.on("pageerror", (e) => errors.push(e.message))
  }

  try {
    await joinGame(player, pin, "TQL Alice")
    await display.goto(`/display/${gameId}`)
    await startGame(host)
    for (let index = 0; index < 4; index += 1) {
      await test.step(`Question ${index + 1}: independently expected total ${expectedPoints[index]}`, async () => {
        if (index === 0) {
          await answer(player, "Right")
        }
        else if (index < 3) {
          await answer(player, "Red")
          await confirm(player)
        } else {
          await player.getByLabel(t("game:estimation.yourAnswer")).fill("55")
          await confirm(player)
        }

        const end = host.getByTestId("host-end-timer-btn")
        await expect(end).toBeEnabled()
        await end.click()
        await expectPoints(player, expectedPoints[index])

        if (index === 0) {
          await player.reload()
          await expectPoints(player, 500)
          await display.reload()
          await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
            "data-show-scene",
            "results",
          )
          await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
            "data-show-scene",
            "results",
          )
        }

        await player.screenshot({
          path: info.outputPath(`player-question-${index + 1}.png`),
        })
        await next(host)
      })
    }
    await expect(
      player.getByText(t("game:rank", { count: 1, ordinal: true })),
    ).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    const artifact = info.outputPath("native-wire-and-oracle.json")
    writeFileSync(
      artifact,
      JSON.stringify({ expectedPoints, title, gameId, errors, wire }, null, 2),
    )
    await info.attach("native-wire-and-oracle", {
      path: artifact,
      contentType: "application/json",
    })
    await display.close()
    await ctx.close()
  }
})
