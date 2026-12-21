import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { chromium, expect } from "@playwright/test"
import { seedSynthetic } from "./tds-site-fixture.ts"

const origin = process.env.TQL_PRODUCT_ORIGIN
const candidateRoot = process.env.TQL_CANDIDATE_ROOT
const revision = process.env.TQL_EXPECTED_REVISION
const output = process.env.TQL_PRODUCT_EVIDENCE_DIR
assert(
  origin && candidateRoot && output && /^[a-f0-9]{40}$/u.test(revision ?? ""),
)
assert(["127.0.0.1", "localhost"].includes(new URL(origin).hostname))
mkdirSync(output, { recursive: false })
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const head = () =>
  execFileSync("git", ["-C", candidateRoot, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim()
assert.equal(head(), revision)
const manifestPath = path.join(
  candidateRoot,
  "extensions/src/core/show-library/application-preview-build.json",
)
const manifestSha256 = hash(readFileSync(manifestPath))
const definitions = [
  [
    "account-register-mailtrap-login",
    "Original signup, isolated intercepted email code, verification and login reach the account studio.",
  ],
  [
    "editor-second-selection",
    "Selecting the second slide changes the edit field and original native canvas to that slide.",
  ],
  [
    "editor-save-native-200",
    "Original Save returns200 and persists only the edited second question/answer.",
  ],
  [
    "editor-reload-data-and-reselection",
    "A full page reload retains saved data; explicitly reselecting slide2 shows that data.",
  ],
  [
    "native-room-launch-original-ui",
    "An authenticated native room opens and its original platform introduction can be advanced to the lobby.",
  ],
  [
    "join-invalid-pin-validation",
    "An invalid PIN produces actual404/Game not found and leaves the submit control usable.",
  ],
  [
    "join-valid-pin-and-username",
    "The original PIN and username buttons admit a player to the real room and receive native Socket.IO events.",
  ],
  [
    "reconnect-existing-room",
    "Saved room reference shows Reconnect; its original button returns the same player to the same room.",
  ],
  [
    "reconnect-dismiss-clears-reference",
    "The original Close control removes only the saved game references and hides the reconnect card after reload.",
  ],
  [
    "browser-console-and-http",
    "No page exception, unexpected HTTP error or server500 occurs in these journeys.",
  ],
]
const result = {
  candidate: revision,
  at: new Date().toISOString(),
  claim:
    "Original production site build and actual local account/API/Socket.IO implementations; synthetic accounts/data and intercepted email only. Not final combined release or production acceptance.",
  manifestSha256,
  cases: definitions.map(([id, expected]) => ({
    id,
    expected,
    status: "NOT_RUN",
  })),
  pageErrors: [],
  httpErrors: [],
  expectedHttpErrors: [],
  sockets: [],
}
const persist = () =>
  writeFileSync(
    path.join(output, "results.json"),
    JSON.stringify(result, null, 2),
  )
const browser = await chromium.launch({ headless: true })
result.browser = browser.version()
const contexts = []
let activeCase = "setup"
async function newPage(role, viewport = { width: 1440, height: 1000 }) {
  const context = await browser.newContext({
    baseURL: origin,
    viewport,
    locale: "en-US",
  })
  contexts.push(context)
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.setDefaultNavigationTimeout(25000)
  page.on("pageerror", (error) =>
    result.pageErrors.push({ role, case: activeCase, error: String(error) }),
  )
  page.on("response", (response) => {
    if (response.status() < 400) {
      return
    }

    const { pathname } = new URL(response.url())

    if (pathname === "/branding/theme.json") {
      return
    }

    const item = {
      role,
      case: activeCase,
      path: pathname,
      status: response.status(),
    }

    if (
      activeCase === "join-invalid-pin-validation" &&
      pathname === "/api/games/check" &&
      response.status() === 404
    ) {
      result.expectedHttpErrors.push({
        ...item,
        classification: "intentional-invalid-pin",
      })
    } else if (
      role === "manager" &&
      pathname === "/api/review-environment" &&
      response.request().method() === "GET" &&
      response.status() === 404
    )
    // The studio-next-ui.tsx provider explicitly treats this optional review-only wrapper
    // metadata as absent on the original app. No other HTTP error is waived.
    {
      result.expectedHttpErrors.push({
        ...item,
        classification: "optional-review-metadata-absent",
      })
    } else {
      result.httpErrors.push(item)
    }
  })
  page.on("websocket", (socket) => {
    const item = {
      role,
      path: new URL(socket.url()).pathname,
      receivedEvents: [],
      sentEvents: [],
      closed: false,
    }
    result.sockets.push(item)
    const observe = (frame, target) => {
      const payload =
        typeof frame.payload === "string"
          ? frame.payload
          : frame.payload.toString()

      if (!payload.startsWith("42")) {
        return
      }

      try {
        const [event] = JSON.parse(payload.slice(2))

        if (typeof event === "string" && !target.includes(event)) {
          target.push(event)
        }
      } catch {
        // Non-JSON Socket.IO control frames do not contain a named event.
      }
    }
    socket.on("framereceived", (frame) => observe(frame, item.receivedEvents))
    socket.on("framesent", (frame) => observe(frame, item.sentEvents))
    socket.on("close", () => {
      item.closed = true
    })
  })

  return page
}
async function runCase(id, page, action) {
  const item = result.cases.find((entry) => entry.id === id)
  activeCase = id
  item.startedAt = new Date().toISOString()

  try {
    item.observed = await action()
    item.status = "PASS"
  } catch (error) {
    item.status = "FAIL"
    item.error = String(error)

    if (page) {
      item.visibleText = (
        await page
          .locator("body")
          .innerText()
          .catch(() => "")
      ).slice(-5000)
      await page
        .screenshot({
          path: path.join(output, `${id}-failure.png`),
          timeout: 5000,
        })
        .catch((screenshotError) => {
          item.screenshotError = String(screenshotError)
        })
    }
  }

  item.finishedAt = new Date().toISOString()
  persist()

  return item.status === "PASS"
}
const block = (ids, reason) => {
  for (const id of ids) {
    const item = result.cases.find((entry) => entry.id === id)

    if (item.status === "NOT_RUN") {
      Object.assign(item, { status: "BLOCKED", reason })
    }
  }
  persist()
}
async function panel(page, id) {
  const locator = page.getByTestId(`editor-panel-${id}`)

  if (!(await locator.isVisible())) {
    await page.getByTestId(`editor-panel-toggle-${id}`).click()
  }

  await expect(locator).toBeVisible()

  return locator
}
function buttonGeometry(button) {
  return button.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)

    return {
      width: rect.width,
      height: rect.height,
      type: element.getAttribute("type"),
      color: style.color,
      backgroundColor: style.backgroundColor,
      content: element.textContent,
    }
  })
}
const manager = await newPage("manager")
let game = null
let headers = null
let launched = null

try {
  const servedIndex = await manager.request.get("/")
  assert.equal(servedIndex.status(), 200)
  result.siteIndexSha256 = hash(await servedIndex.body())
  assert.equal(
    result.siteIndexSha256,
    hash(
      readFileSync(path.join(candidateRoot, "packages/web/dist/index.html")),
    ),
  )
  const accountReady = await runCase(
    "account-register-mailtrap-login",
    manager,
    async () => {
      const address = `tql-canonical-${Date.now()}@example.invalid`
      const password = "Synthetic-only-product-passphrase"
      await manager.goto("/signup?lng=en")
      await manager.getByLabel("Email address", { exact: true }).fill(address)
      await manager.getByLabel("Password", { exact: true }).fill(password)
      await manager
        .getByRole("button", { name: "Create free account", exact: true })
        .click()
      await expect(manager.getByLabel("Six-digit code")).toBeVisible()
      const mail = JSON.parse(
        readFileSync(
          path.join(
            candidateRoot,
            "extensions/.site-test-config/test-mail.json",
          ),
          "utf8",
        ),
      )
      assert(/^\d{6}$/u.test(mail[address]?.code))
      await manager.getByLabel("Six-digit code").fill(mail[address].code)
      await manager
        .getByRole("button", { name: "Verify email", exact: true })
        .click()
      await expect(
        manager.getByText("Email verified. You can now log in.", {
          exact: true,
        }),
      ).toBeVisible()
      await manager.getByLabel("Password", { exact: true }).fill(password)
      await manager.getByRole("button", { name: "Log in", exact: true }).click()
      await manager.waitForURL(/\/studio(?:\/games)?(?:[?#].*)?$/u)
      const token = await manager.evaluate(() => localStorage.getItem("token"))
      assert(token)
      headers = { Authorization: `Bearer ${token}` }
      game = await seedSynthetic(
        manager,
        headers,
        `TQL canonical control ${randomUUID()}`,
      )

      return {
        syntheticEmail: address,
        quizId: game.id,
        landingPath: new URL(manager.url()).pathname,
        emailTransport: "isolated test outbox; no email sent",
      }
    },
  )

  if (accountReady) {
    const selected = await runCase(
      "editor-second-selection",
      manager,
      async () => {
        await manager.goto(`/manager/quizz/${game.id}?lng=en`)
        await expect(manager.getByTestId("editor-save-btn")).toBeEnabled({
          timeout: 30000,
        })
        await expect(manager.getByTestId("studio-review-notice")).toHaveCount(0)
        await panel(manager, "timeline")
        await manager.getByTestId("editor-question-card-1").click()
        const edit = await panel(manager, "edit")
        await expect(edit.locator('[name$=".question"]')).toHaveValue(
          "Second fixture?",
        )
        await expect(
          manager.getByTestId("question-preview-native-stage"),
        ).toContainText("Second fixture?")
        await expect(
          manager.getByTestId("question-preview-native-stage"),
        ).not.toContainText("First fixture?")

        return {
          selectedOrdinal: 2,
          editValue: "Second fixture?",
          nativeCanvasValue: "Second fixture?",
        }
      },
    )

    if (selected) {
      const saved = await runCase(
        "editor-save-native-200",
        manager,
        async () => {
          const edit = await panel(manager, "edit")
          await edit
            .locator('[name$=".question"]')
            .fill("Second question independently edited?")
          await manager
            .getByTestId("answer-text-0")
            .fill("Correct second answer")
          await expect(
            manager.getByTestId("question-preview-native-stage"),
          ).toContainText("Second question independently edited?")
          const pending = manager.waitForResponse(
            (response) =>
              new URL(response.url()).pathname ===
                `/api/extensions/quizzes/${game.id}` &&
              response.request().method() === "PUT",
          )
          await manager.getByTestId("editor-save-btn").click()
          const response = await pending
          expect(response.status()).toBe(200)
          const storedResponse = await manager.request.get(
            `/api/quizz/${game.id}`,
            { headers },
          )
          expect(storedResponse.status()).toBe(200)
          const stored = await storedResponse.json()
          expect(stored.questions.map((question) => question.question)).toEqual(
            ["First fixture?", "Second question independently edited?"],
          )
          expect(stored.questions[1].answers[0]).toBe("Correct second answer")

          return {
            method: "PUT",
            status: response.status(),
            storedQuestions: stored.questions.map(
              (question) => question.question,
            ),
            storedSecondAnswer: stored.questions[1].answers[0],
          }
        },
      )

      if (saved) {
        await runCase(
          "editor-reload-data-and-reselection",
          manager,
          async () => {
            await manager.goto(`/manager/quizz/${game.id}?lng=en`)
            await expect(manager.getByTestId("editor-save-btn")).toBeEnabled()
            await panel(manager, "timeline")
            await manager.getByTestId("editor-question-card-1").click()
            const edit = await panel(manager, "edit")
            await expect(edit.locator('[name$=".question"]')).toHaveValue(
              "Second question independently edited?",
            )
            await expect(manager.getByTestId("answer-text-0")).toHaveValue(
              "Correct second answer",
            )
            await expect(
              manager.getByTestId("question-preview-native-stage"),
            ).toContainText("Second question independently edited?")
            await manager.screenshot({
              path: path.join(output, "editor-second-slide-reloaded.png"),
              timeout: 5000,
            })

            return {
              selectedOrdinal: 2,
              explicitlyReselectedAfterReload: true,
              answer: "Correct second answer",
            }
          },
        )
      } else {
        block(["editor-reload-data-and-reselection"], "Save failed")
      }
    } else {
      block(
        ["editor-save-native-200", "editor-reload-data-and-reselection"],
        "Editor selection failed",
      )
    }

    const roomReady = await runCase(
      "native-room-launch-original-ui",
      manager,
      async () => {
        const response = await manager.request.post("/api/games", {
          headers,
          data: { quizzId: game.id, requestId: randomUUID() },
        })
        expect(response.status(), await response.text()).toBe(201)
        launched = await response.json()
        assert(/^\d{6}$/u.test(launched.inviteCode))
        await manager.goto(`/party/manager/${launched.gameId}?lng=en`)
        const opening = manager.getByTestId("platform-game-opening")
        const start = manager.getByTestId("platform-opening-start")
        const skip = manager.getByTestId("platform-opening-skip")
        await expect(opening).toBeVisible({ timeout: 20000 })
        await expect(start.or(skip).first()).toBeVisible({ timeout: 20000 })

        if (await start.isVisible()) {
          await start.click()
        }

        await expect(skip).toBeVisible({ timeout: 20000 })
        await skip.click()
        await expect(opening).toHaveCount(0, { timeout: 20000 })
        await expect(
          manager.getByText(launched.inviteCode, { exact: true }).first(),
        ).toBeVisible({ timeout: 20000 })

        return {
          gameId: launched.gameId,
          launchStatus: 201,
          nativeLobbyVisible: true,
        }
      },
    )

    if (roomReady) {
      const player = await newPage("player", { width: 390, height: 844 })
      await runCase("join-invalid-pin-validation", player, async () => {
        await player.goto("/game?lng=en")
        const button = player.getByRole("button", {
          name: "Join game",
          exact: true,
        })
        await expect(button).toHaveAttribute("type", "submit")
        const invalid = launched.inviteCode === "000000" ? "999999" : "000000"
        for (let index = 0; index < 6; index += 1) {
          await player
            .getByLabel(`PIN digit ${index + 1}`, { exact: true })
            .fill(invalid[index])
        }
        const pending = player.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/api/games/check" &&
            response.request().method() === "POST",
        )
        await button.focus()
        await expect(button).toBeFocused()
        await player.keyboard.press("Enter")
        const response = await pending
        expect(response.status()).toBe(404)
        await expect(
          player.getByText("Game not found", { exact: true }),
        ).toBeVisible()
        await expect(button).toBeEnabled()
        const geometry = await buttonGeometry(button)
        assert(geometry.height >= 44)
        await player.screenshot({
          path: path.join(output, "join-invalid-pin.png"),
          timeout: 5000,
        })

        return {
          responseStatus: 404,
          submitViaKeyboard: true,
          button: geometry,
        }
      })
      const joined = await runCase(
        "join-valid-pin-and-username",
        player,
        async () => {
          await player.goto("/game?lng=en")
          for (let index = 0; index < 6; index += 1) {
            await player
              .getByLabel(`PIN digit ${index + 1}`, { exact: true })
              .fill(launched.inviteCode[index])
          }
          await player
            .getByRole("button", { name: "Join game", exact: true })
            .click()
          await player
            .getByPlaceholder("Username here")
            .fill("TQL Control Player")
          const submit = player.getByRole("button", {
            name: "Submit",
            exact: true,
          })
          await expect(submit).toHaveAttribute("type", "button")
          const geometry = await buttonGeometry(submit)
          assert(geometry.height >= 44)
          await submit.click()
          await player.waitForURL(`**/party/${launched.gameId}`)
          await expect(
            player.getByText("Waiting for players", { exact: true }),
          ).toBeVisible()
          await expect
            .poll(() =>
              result.sockets.some(
                (socket) =>
                  socket.role === "player" && socket.receivedEvents.length > 0,
              ),
            )
            .toBe(true)
          const saved = await player.evaluate(() => ({
            pin: localStorage.getItem("game_pin"),
            gameId: localStorage.getItem("game_id"),
          }))
          expect(saved).toEqual({
            pin: launched.inviteCode,
            gameId: launched.gameId,
          })
          await player.screenshot({
            path: path.join(output, "joined-waiting.png"),
            timeout: 5000,
          })

          return {
            gameId: launched.gameId,
            button: geometry,
            nativeSocketEvents: result.sockets
              .filter((socket) => socket.role === "player")
              .flatMap((socket) => socket.receivedEvents),
          }
        },
      )

      if (joined) {
        await runCase("reconnect-existing-room", player, async () => {
          await player.goto("/game?lng=en")
          await expect(
            player.getByText("You were in a game", { exact: true }),
          ).toBeVisible()
          const button = player.getByRole("button", {
            name: "Reconnect",
            exact: true,
          })
          const geometry = await buttonGeometry(button)
          assert(geometry.height >= 44)
          await button.focus()
          await expect(button).toBeFocused()
          await player.screenshot({
            path: path.join(output, "reconnect-card.png"),
            timeout: 5000,
          })
          await player.keyboard.press("Enter")
          await player.waitForURL(`**/party/${launched.gameId}`)
          await expect(
            player.getByText("Waiting for players", { exact: true }),
          ).toBeVisible()

          return {
            gameId: launched.gameId,
            sameSavedRoom: true,
            activatedViaKeyboard: true,
            button: geometry,
          }
        })
        await runCase(
          "reconnect-dismiss-clears-reference",
          player,
          async () => {
            await player.goto("/game?lng=en")
            await expect(
              player.getByRole("button", { name: "Reconnect", exact: true }),
            ).toBeVisible()
            const close = player.getByRole("button", {
              name: "Close",
              exact: true,
            })
            await expect(close).toHaveAttribute("type", "button")
            await close.click()
            await expect(
              player.getByRole("button", { name: "Reconnect", exact: true }),
            ).toHaveCount(0)
            const saved = await player.evaluate(() => ({
              pin: localStorage.getItem("game_pin"),
              gameId: localStorage.getItem("game_id"),
            }))
            expect(saved).toEqual({ pin: null, gameId: null })
            await player.reload()
            await expect(
              player.getByRole("button", { name: "Join game", exact: true }),
            ).toBeVisible()
            await expect(
              player.getByRole("button", { name: "Reconnect", exact: true }),
            ).toHaveCount(0)

            return { persistedReferences: saved, noReconnectAfterReload: true }
          },
        )
      } else {
        block(
          ["reconnect-existing-room", "reconnect-dismiss-clears-reference"],
          "Player did not join",
        )
      }
    } else {
      block(
        [
          "join-invalid-pin-validation",
          "join-valid-pin-and-username",
          "reconnect-existing-room",
          "reconnect-dismiss-clears-reference",
        ],
        "Native room setup failed",
      )
    }
  } else {
    block(
      definitions.slice(1, -1).map(([id]) => id),
      "Account setup failed",
    )
  }

  await runCase("browser-console-and-http", manager, () => {
    expect(result.pageErrors).toEqual([])
    expect(result.httpErrors).toEqual([])

    return {
      pageErrors: 0,
      unexpectedHttpErrors: 0,
      expectedInvalidPinResponses: result.expectedHttpErrors.filter(
        (item) => item.classification === "intentional-invalid-pin",
      ).length,
      expectedReviewMetadataAbsent: result.expectedHttpErrors.filter(
        (item) => item.classification === "optional-review-metadata-absent",
      ).length,
    }
  })
  assert.equal(head(), revision)
  assert.equal(hash(readFileSync(manifestPath)), manifestSha256)
  result.status = result.cases.every((item) => item.status === "PASS")
    ? "PASS"
    : "FAIL"
} catch (error) {
  result.status = "FAIL"
  result.fatal = String(error)
} finally {
  result.finishedAt = new Date().toISOString()
  persist()
  for (const context of contexts) {
    await context.close()
  }
  await browser.close()
}

if (result.status !== "PASS") {
  process.exitCode = 1
}
