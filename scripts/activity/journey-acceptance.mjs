/** Complete real native/client/socket journey. No direct activity writes or mocked HTTP. */
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import {
  mkdirSync,
  mkdtempSync,
  createWriteStream,
  writeFileSync,
  readFileSync,
} from "node:fs"
import { resolve, dirname } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { randomUUID } from "node:crypto"
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const output = resolve(
  process.env.ACTIVITY_JOURNEY_OUTPUT ??
    `${root}/../activity-acceptance/journey`,
)
mkdirSync(output, { recursive: true })
const data = mkdtempSync(`${output}/activity-acceptance-fixture-`)
const apiPort = 49481,
  webPort = 49482,
  base = `http://127.0.0.1:${webPort}`,
  api = `http://127.0.0.1:${apiPort}`
const env = {
  ...process.env,
  NODE_ENV: "test",
  CONFIG_PATH: data,
  TADAZZ_SITE_ENABLED: "true",
  SOCKET_PORT: String(apiPort),
  WEB_PORT: String(webPort),
  GAME_SPEED: "10",
  TADAZZ_INLINE_GAME_PREVIEW_ENABLED: "true",
  VITE_TADAZZ_INLINE_GAME_PREVIEW: "true",
  TADAZZ_APPLICATION_PREVIEW_DIR: resolve(
    root,
    "extensions/dist/application-preview",
  ),
}
const children = [],
  sockets = [],
  checks = [],
  pageErrors = []
const start = (name, args, cwd = root) => {
  const log = createWriteStream(resolve(output, `${name}.log`)),
    child = spawn(process.execPath, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    })
  child.stdout.pipe(log)
  child.stderr.pipe(log)
  children.push(child)
}
const until = async (action, label, timeout = 30000) => {
  const deadline = Date.now() + timeout

  async function pollUntil() {
    if (!(Date.now() < deadline)) {
      throw new Error(`Timed out: ${label}`)
    }

    const result = await action()

    if (result) {
      return result
    }

    await new Promise((done) => {
      setTimeout(done, 700)
    })

    return pollUntil()
  }

  return await pollUntil()
}
const ready = (url) =>
  until(
    async () => {
      try {
        return (await fetch(url)).ok
      } catch {
        return false
      }
    },
    url,
    60000,
  )
const mark = (text) => {
  checks.push(text)
  console.log(text)
}
const require = createRequire(
    new URL("../../extensions/package.json", import.meta.url),
  ),
  { chromium, expect } = require("@playwright/test"),
  { io } = require("socket.io-client")
let browser = undefined,
  ownerPage = undefined,
  clientPage = undefined,
  ownerToken = undefined,
  quizId = undefined,
  clientId = undefined,
  room = undefined,
  playerToken = undefined
let captureFailed = false
const capture = async (page, path) => {
  try {
    let foregroundDeadline = undefined

    try {
      await Promise.race([
        page.bringToFront(),
        new Promise((_, reject) => {
          foregroundDeadline = setTimeout(
            () => reject(new Error("Screenshot foreground timed out")),
            10000,
          )
        }),
      ])
    } finally {
      clearTimeout(foregroundDeadline)
    }

    await page.screenshot({
      path,
      fullPage: false,
      animations: "disabled",
      timeout: 15000,
    })
  } catch (error) {
    captureFailed = true
    throw error
  }
}
const call = async (
  path,
  body,
  { method = body === undefined ? "GET" : "POST", token = ownerToken } = {},
) => {
  const response = await fetch(`${api}/api${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      Origin: api,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const result = await response.json().catch(() => null)

  if (!response.ok) {
    throw new Error(
      `${method} ${path} ${response.status}: ${JSON.stringify(result)}`,
    )
  }

  return result
}
const events = async (actorClass = "all") => {
  const query = new URLSearchParams({
    from: new Date(Date.now() - 3_600_000).toISOString(),
    to: new Date(Date.now() + 60_000).toISOString(),
    timezone: "UTC",
    actorClass,
    mode: "all",
    source: "all",
    limit: "200",
  })

  return (await call(`/activity/events?${query}`)).items
}
const expectEvent = (name, predicate = () => true) =>
  until(
    async () =>
      (await events()).find((event) => event.name === name && predicate(event)),
    name,
  )
const login = async (page) => {
  await page.goto(`${base}/login?returnTo=/studio/activity&lng=en`)
  await page
    .getByLabel("Email address", { exact: true })
    .fill("activity-admin@example.test")
  await page
    .getByLabel("Password", { exact: true })
    .fill("Activity-Acceptance-2026!")
  await page.getByRole("button", { name: "Log in", exact: true }).click()
  await page
    .getByRole("heading", { name: "Activity intelligence", exact: true })
    .waitFor()
}

try {
  start("api", [
    "--import",
    resolve(root, "extensions/node_modules/tsx/dist/loader.mjs"),
    "scripts/activity/serve-test-fixture.ts",
  ])
  await ready(`${api}/api/activity/collect`)
  start(
    "vite",
    [
      "--experimental-strip-types",
      "node_modules/vite/bin/vite.js",
      "--config",
      "../../extensions/site.vite.config.ts",
      "--host",
      "127.0.0.1",
      "--port",
      String(webPort),
    ],
    resolve(root, "packages/web"),
  )
  await ready(base)
  let launch = { headless: true }

  if (process.env.ACTIVITY_BROWSER_MODULE) {
    const { default: runtime } = await import(
      pathToFileURL(resolve(process.env.ACTIVITY_BROWSER_MODULE)).href
    )
    launch = {
      ...launch,
      executablePath: await runtime.executablePath(),
      args: runtime.args.filter((arg) => arg !== "--disable-web-security"),
    }
  } else if (process.env.ACTIVITY_BROWSER_EXECUTABLE) {
    launch.executablePath = process.env.ACTIVITY_BROWSER_EXECUTABLE
  }

  browser = await chromium.launch(launch)
  const owner = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: "en-US",
    timezoneId: "Asia/Jerusalem",
  })
  ownerPage = await owner.newPage()
  ownerPage.setDefaultTimeout(20000)
  ownerPage.on("pageerror", (error) => pageErrors.push(error.message))
  await login(ownerPage)
  await ownerPage
    .getByRole("button", { name: "Allow optional measurement", exact: true })
    .click()
  ownerToken = await ownerPage.evaluate(() => localStorage.getItem("token"))
  expect((await call("/activity/capabilities")).environment).toBe("test")
  const defaults = await call("/activity/overview")
  expect(defaults.filters.environment).toBe("test")
  expect(defaults.filters.actorClass).toBe("customer")
  const content = {
    gameMode: "quiz",
    subject: "SYNTHETIC Activity Journey",
    questions: [
      {
        type: "single",
        question: "SYNTHETIC_PRIVATE_QUESTION_7B92",
        answers: ["One", "Two"],
        solutions: [0],
        cooldown: 2,
        time: 30,
      },
    ],
  }
  const created = await call("/quizz", content)
  quizId = created.id
  const saved = await call(
    `/quizz/${quizId}`,
    { ...content, subject: "SYNTHETIC Activity Journey Saved" },
    { method: "PATCH" },
  )
  expect(saved.id).toBe(quizId)
  expect((await call(`/quizz/${quizId}`)).subject).toBe(
    "SYNTHETIC Activity Journey Saved",
  )
  await expectEvent("editor.created", (event) => event.quizId === quizId)
  await expectEvent("editor.saved", (event) => event.quizId === quizId)
  mark(
    "Native authenticated quiz create, edit, save and readback; real persisted producer events",
  )
  const assigned = await call("/managed-clients", {
    name: "SYNTHETIC_PRIVATE_CLIENT_7B92",
    gameIds: [quizId],
    requestId: randomUUID(),
  })
  clientId = assigned.client.id
  await expectEvent(
    "client.game.assigned",
    (event) => event.clientId === clientId && event.quizId === quizId,
  )
  const client = await browser.newContext({
    viewport: { width: 1100, height: 900 },
    locale: "en-US",
    timezoneId: "Asia/Jerusalem",
  })
  clientPage = await client.newPage()
  clientPage.setDefaultTimeout(20000)
  clientPage.on("pageerror", (error) => pageErrors.push(error.message))
  await clientPage.goto(`${base}/client?lng=en`)
  await clientPage
    .getByRole("heading", { name: "Open your games", exact: true })
    .waitFor()
  await clientPage
    .getByRole("button", { name: "Allow optional measurement", exact: true })
    .click()
  const opened = await expectEvent("client.link.opened")
  expect(
    (await events()).some((event) => event.name === "client.code.redeemed"),
  ).toBe(false)
  expect((await events()).some((event) => event.name === "room.created")).toBe(
    false,
  )
  expect(opened.clientId).toBeNull()
  mark(
    "Client entry opened with consent; no accepted-code or room-success event inferred from a page view",
  )
  await clientPage
    .getByLabel("Six-digit access code", { exact: true })
    .fill(assigned.code)
  await clientPage
    .getByRole("button", { name: "Continue", exact: true })
    .click()
  await clientPage
    .getByRole("heading", { name: "Your games", exact: true })
    .waitFor()
  await expect(
    clientPage.getByRole("heading", {
      name: "SYNTHETIC Activity Journey Saved",
      exact: true,
    }),
  ).toBeVisible()
  const redeemed = await expectEvent(
    "client.code.redeemed",
    (event) => event.clientId === clientId,
  )
  expect(redeemed.evidence).toBe("server_confirmed")
  expect(redeemed.actorClass).toBe("automated_test")
  expect(redeemed.sessionId).toBe(opened.sessionId)
  expect((await events()).some((event) => event.name === "room.created")).toBe(
    false,
  )
  mark(
    "Real browser code redemption, assigned library and consent-session continuity",
  )
  await ownerPage.goto(`${base}/studio/games?lng=en`)
  await ownerPage
    .locator(`[data-game-id="${quizId}"]`)
    .getByRole("button", { name: "Preview", exact: true })
    .click()
  const preview = await expectEvent(
    "editor.previewed",
    (event) =>
      event.source === "browser" && event.metadata.previewKind === "owned",
  )
  expect(preview.mode).toBe("preview")
  expect(preview.evidence).toBe("browser_observed")
  const previewSource = await expectEvent(
    "editor.previewed",
    (event) => event.source === "server" && event.quizId === quizId,
  )
  expect(previewSource.outcome).toBe("observed")
  expect((await events()).some((event) => event.name === "room.created")).toBe(
    false,
  )
  await capture(ownerPage, resolve(output, "synthetic-owned-preview.png"))
  mark(
    "Original owned preview reaches ready renderer; source retrieval and browser viewing remain separate from live rooms",
  )
  const launchRequest = clientPage
    .waitForRequest(
      (request) =>
        request.url().includes(`/api/client-access/games/${quizId}/launch`) &&
        request.method() === "POST",
    )
    .then((request) => request.postDataJSON())
  await clientPage
    .getByRole("button", { name: "Open game", exact: true })
    .click()
  const request = await launchRequest
  await clientPage.waitForURL(/\/party\/manager\/[^?]+\?client=1$/u)
  // A real idempotent retry also proves that the redirect cannot duplicate a room.
  room = await clientPage.evaluate(
    async ({ quizId: launchedQuizId, request: launchPayload }) => {
      const response = await fetch(
        `/api/client-access/games/${launchedQuizId}/launch`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Tadazz-Session": "managed-client",
          },
          body: JSON.stringify(launchPayload),
        },
      )

      if (response.status !== 201) {
        throw new Error(`launch retry ${response.status}`)
      }

      return response.json()
    },
    { quizId, request },
  )
  expect(clientPage.url()).toContain(`/party/manager/${room.gameId}?client=1`)
  await expectEvent("room.created", (event) => event.roomId === room.gameId)
  await expectEvent("game.launched", (event) => event.roomId === room.gameId)
  await expectEvent(
    "client.game.opened",
    (event) => event.roomId === room.gameId,
  )
  // Use the existing native host connection, so another test socket cannot displace it.
  const cookie = (await client.cookies())
    .map((value) => `${value.name}=${value.value}`)
    .join("; ")
  await clientPage.waitForFunction(
    () => window.__socket?.connected,
    undefined,
    { timeout: 30000 },
  )
  await clientPage.evaluate(
    (gameId) =>
      new Promise((done, fail) => {
        const timer = setTimeout(
          () => fail(new Error("host reconnect timeout")),
          10000,
        )
        window.__socket.once("manager:successReconnect", (value) => {
          clearTimeout(timer)
          done(value)
        })
        window.__socket.emit("manager:reconnect", { gameId })
      }),
    room.gameId,
  )
  const session = await call(
    "/auth/session",
    {},
    { method: "POST", token: null },
  )
  playerToken = session.token
  const join = await call(
    "/games/join",
    {
      inviteCode: room.inviteCode,
      username: "Synthetic participant",
      source: "web",
    },
    { method: "POST", token: playerToken },
  )
  expect(join.gameId).toBe(room.gameId)
  const player = io(api, {
    path: "/ws",
    transports: ["websocket"],
    auth: { token: playerToken },
    reconnection: false,
  })
  sockets.push(player)
  const playerStatuses = []
  player.on("game:status", (value) => playerStatuses.push(value.name))
  await new Promise((done, fail) => {
    player.once("connect", done)
    player.once("connect_error", fail)
  })
  const joined = new Promise((done, fail) => {
    const timer = setTimeout(
      () => fail(new Error("participant join timeout")),
      10000,
    )
    player.once("game:successJoin", (value) => {
      clearTimeout(timer)
      done(value)
    })
    player.once("game:reset", fail)
  })
  player.emit("player:login", { ticket: join.ticket })
  await joined
  await expectEvent("player.joined", (event) => event.roomId === room.gameId)
  mark(
    "Client launches exactly one real room; an authenticated participant joins through admission ticket and Socket.IO",
  )
  {
    async function sendStartAttempt(index) {
      if (!(index < 12)) {
        return
      }

      await clientPage.evaluate((gameId) => {
        window.__socket.emit("manager:startGame", { gameId })
      }, room.gameId)
      await new Promise((done) => {
        setTimeout(done, 350)
      })

      if (
        (await events()).some(
          (event) =>
            event.name === "room.started" && event.roomId === room.gameId,
        )
      ) {
        return
      }

      return sendStartAttempt(index + 1)
    }
    await sendStartAttempt(0)
  }
  await expectEvent("room.started", (event) => event.roomId === room.gameId)
  await until(
    () => playerStatuses.includes("SELECT_ANSWER"),
    "real question opened for participant",
    30000,
  )
  const answer = await new Promise((done) => {
    player.emit(
      "player:selectedAnswer",
      { gameId: room.gameId, data: { answerKeys: [0] } },
      done,
    )
  })
  expect(answer.accepted).toBe(true)
  {
    async function sendAdvanceAttempt(index) {
      if (!(index < 20)) {
        return
      }

      await clientPage.evaluate((gameId) => {
        window.__socket.emit("manager:advance", { gameId })
      }, room.gameId)
      await new Promise((done) => {
        setTimeout(done, 350)
      })

      if (
        (await events()).some(
          (event) =>
            event.name === "room.ended" && event.roomId === room.gameId,
        )
      ) {
        return
      }

      return sendAdvanceAttempt(index + 1)
    }
    await sendAdvanceAttempt(0)
  }
  const ended = await expectEvent(
    "room.ended",
    (event) => event.roomId === room.gameId,
  )
  expect(ended.metadata.peakParticipants).toBeGreaterThanOrEqual(1)
  expect(ended.metadata.durationMs).toBeGreaterThan(0)
  await until(
    () => playerStatuses.includes("FINISHED"),
    "real final game result",
  )
  mark(
    "Real room start, participant answer, host progression and final result; started/ended metrics verified",
  )
  const all = await events(),
    selected = all.filter(
      (event) =>
        event.quizId === quizId ||
        event.clientId === clientId ||
        event.roomId === room.gameId,
    )
  expect(selected.every((event) => event.actorClass === "automated_test")).toBe(
    true,
  )
  for (const name of [
    "room.created",
    "room.started",
    "room.ended",
    "game.launched",
    "client.game.opened",
    "client.code.redeemed",
  ]) {
    expect(selected.filter((event) => event.name === name)).toHaveLength(1)
  }
  expect(
    (await events("customer")).some(
      (event) =>
        event.quizId === quizId ||
        event.clientId === clientId ||
        event.roomId === room.gameId,
    ),
  ).toBe(false)
  const serialized = JSON.stringify(all)
  for (const forbidden of [
    assigned.code,
    "SYNTHETIC_PRIVATE_CLIENT_7B92",
    "SYNTHETIC_PRIVATE_QUESTION_7B92",
    "Synthetic participant",
    ownerToken,
    playerToken,
    cookie,
  ]) {
    expect(serialized).not.toContain(forbidden)
  }
  mark(
    "All journey business events marked automated_test, excluded from customer totals, emitted once and free of code/content/credentials",
  )
  await ownerPage.goto(`${base}/studio/activity?lng=en`)
  await ownerPage
    .getByLabel("Activity type", { exact: true })
    .selectOption("automated_test")
  await ownerPage.getByRole("tab", { name: "Customers", exact: true }).click()
  await ownerPage
    .getByLabel("Search customer name, email or ID", { exact: true })
    .fill("SYNTHETIC_PRIVATE_CLIENT_7B92")
  await expect(
    ownerPage.getByRole("button", { name: "View timeline", exact: true }),
  ).toHaveCount(1)
  await ownerPage
    .getByRole("button", { name: "View timeline", exact: true })
    .click()
  await expect(
    ownerPage.getByRole("button", { name: "Details: Room ended", exact: true }),
  ).toBeVisible()
  await ownerPage
    .getByRole("button", { name: "Details: Room ended", exact: true })
    .scrollIntoViewIfNeeded()
  await capture(ownerPage, resolve(output, "synthetic-client-timeline.png"))
  mark(
    "Admin authorized directory name search and client timeline render the actual completed game",
  )
  expect(pageErrors).toEqual([])
  writeFileSync(
    resolve(output, "result.json"),
    JSON.stringify(
      {
        mode: "synthetic_acceptance_real_journey",
        completedAt: new Date().toISOString(),
        checks,
        quizId,
        clientId,
        roomId: room.gameId,
        events: selected.map(
          ({
            name,
            source,
            evidence,
            outcome,
            actorClass,
            mode,
            metadata,
          }) => ({
            name,
            source,
            evidence,
            outcome,
            actorClass,
            mode,
            metadata,
          }),
        ),
        pageErrors,
        fixture: JSON.parse(
          readFileSync(resolve(data, "fixture.json"), "utf8"),
        ),
      },
      null,
      2,
    ),
  )
  console.log(JSON.stringify({ passed: checks.length, output }))
} catch (error) {
  process.exitCode = 1
  writeFileSync(
    resolve(output, "failure.json"),
    JSON.stringify(
      {
        error: String(error),
        stack: error.stack,
        checks,
        pageErrors,
        captureFailed,
        quizId,
        clientId,
        roomId: room?.gameId,
      },
      null,
      2,
    ),
  )
  console.error(error)

  // Persist the failure first. A failed capture is never retried or treated as a pass.
  if (!captureFailed) {
    const failureCaptures = [
      [ownerPage, "synthetic-owner-failure.png"],
      [clientPage, "synthetic-client-failure.png"],
    ]
    async function captureNextFailure(captureIndex) {
      if (captureIndex >= failureCaptures.length) {
        return
      }

      const [page, name] = failureCaptures[captureIndex]

      if (!page) {
        return captureNextFailure(captureIndex + 1)
      }

      try {
        await page.screenshot({
          path: resolve(output, name),
          fullPage: false,
          animations: "disabled",
          timeout: 3000,
        })
      } catch {
        // The original failure receipt is already durable; stop diagnostic captures.
        return
      }

      return captureNextFailure(captureIndex + 1)
    }
    await captureNextFailure(0)
  }
} finally {
  for (const socket of sockets) {
    socket.disconnect()
  }
  for (const child of children) {
    child.kill("SIGTERM")
  }
  await browser?.close()
}
