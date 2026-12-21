/* oxlint-disable no-await-in-loop -- Real preview chapter and account transitions are sequential. */
import type { readAccountPreviewSource } from "../../../extensions/src/server/api/account-preview-source"
import type { QuizzWithId } from "../../common/src/types/game"
import type { CompositeStorageService } from "../../../extensions/src/server/storage/service"
import { test, expect, type Page } from "@playwright/test"
import { observeAdvancingPreviewAudio } from "../fixtures/observe-preview-audio"
import { EXTENSION_EVENTS } from "../../../extensions/src/core/constants"
import {
  createDefaultQuizExtrasV2,
  computeCanonicalBaseDigest,
} from "../../../extensions/src/core"
import { join } from "node:path"
type PreviewSource = ReturnType<typeof readAccountPreviewSource>
interface LaunchedRoom {
  gameId: string
  inviteCode: string
}
interface CreatedQuizReceipt extends ReturnType<
  CompositeStorageService["createCompositeQuiz"]
> {
  quizz?: Pick<QuizzWithId, "id">
  id?: string
}
const managed = { "X-Tadazz-Session": "managed-client" }
interface LiveState {
  phase: string
  pause?: {
    paused: boolean
  }
  extras: {
    resultPlayback?: {
      elapsedMs: number
      sampledAt: number
    }
  }
}
async function observeStates(page: Page) {
  const states: LiveState[] = []
  await page.exposeFunction("__qaExtensionReceived", (state: LiveState) =>
    states.push(state),
  )
  const install = (eventName: string) => {
    interface ObservableSocket {
      on: (
        event: string,
        listener: (value: {
          phase: string
          epoch: number
          seq: number
          pause?: {
            paused: boolean
          }
          extras: {
            resultPlayback?: {
              elapsedMs: number
              sampledAt: number
            }
            defaults?: {
              showTheme?: {
                id: string
                version: string
              }
            }
          }
        }) => void,
      ) => void
    }
    const scope = window as unknown as {
      __socket?: ObservableSocket
      __qaExtensionReceived: (value: unknown) => Promise<void>
    }
    let current = scope.__socket
    const observed = new WeakSet<ObservableSocket>()
    const attach = (socket?: ObservableSocket) => {
      if (!socket || observed.has(socket)) {
        return
      }

      observed.add(socket)
      socket.on(eventName, (value) => {
        void scope.__qaExtensionReceived({
          phase: value.phase,
          epoch: value.epoch,
          seq: value.seq,
          pause: value.pause,
          extras: { resultPlayback: value.extras.resultPlayback },
          theme: value.extras.defaults?.showTheme,
        })
      })
    }
    attach(current)
    Object.defineProperty(window, "__socket", {
      configurable: true,
      get: () => current,
      set: (socket: ObservableSocket) => {
        current = socket
        attach(socket)
      },
    })
  }
  await page.addInitScript(install, EXTENSION_EVENTS.STATE)
  await page.evaluate(install, EXTENSION_EVENTS.STATE)

  return states
}
test("assigned client rehearses a built-in native game with private audio, then pauses and reconnects its live room", async ({
  browser,
  request,
  browserName,
  baseURL,
}, info) => {
  test.setTimeout(300000)
  const auth = await request.post("/api/accounts/login", {
    data: {
      email: "package-author@example.invalid",
      password: "Package-QA-only-password-2026",
    },
  })
  expect(auth.ok()).toBe(true)
  const owner = (await auth.json()) as {
    token: string
  }
  const headers = { Authorization: `Bearer ${owner.token}` }
  const samples = 24000
  const wav = Buffer.alloc(44 + samples * 2)
  wav.write("RIFF", 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(16000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i += 1) {
    wav.writeInt16LE(
      Math.round(Math.sin((i * 2 * Math.PI * 220) / 8000) * 1800),
      44 + i * 2,
    )
  }
  const uploaded = await request.post("/api/media", {
    headers,
    multipart: {
      file: {
        name: "client-native-preview.wav",
        mimeType: "audio/wav",
        buffer: wav,
      },
    },
  })
  expect(uploaded.ok(), await uploaded.text()).toBe(true)
  const privateAudio = (await uploaded.json()) as {
    url: string
  }
  const ids: string[] = []
  for (const title of [
    "Assigned native Preview QA",
    "Unassigned native Preview QA",
  ]) {
    const quizz = {
      gameMode: "quiz",
      subject: title,
      questions: [
        {
          type: "single",
          question: "Which answer is correct?",
          answers: ["One", "Two", "Three", "Four", "Five"],
          solutions: [1],
          cooldown: 2,
          time: 120,
        },
        {
          type: "single",
          question: "Second synthetic question",
          answers: ["Yes", "No"],
          solutions: [0],
          cooldown: 2,
          time: 120,
        },
      ],
    }
    const extras = createDefaultQuizExtrasV2(
      crypto.randomUUID(),
      quizz.questions.map(() => crypto.randomUUID()),
      computeCanonicalBaseDigest(quizz),
    )
    extras.defaults.motionKit = "tadazz-v4"
    extras.defaults.advanceMode = "manual"
    extras.defaults.showTheme = {
      id: "family-mixup",
      version: "1.0.0",
      legacyPolicy: "theme-defaults",
      overrides: {
        audio: { answersMusic: { mediaUrl: privateAudio.url, volume: 0.55 } },
      },
    }
    const save = await request.post("/api/extensions/quizzes", {
      headers,
      data: { quizz, extras },
    })
    expect(save.ok(), await save.text()).toBe(true)
    const saved = (await save.json()) as CreatedQuizReceipt
    ids.push(saved.quizz?.id ?? saved.id ?? saved.quizId)
    expect(ids.at(-1)).toBeTruthy()
  }
  const [quizId, unassignedId] = ids
  const sourcePath = `/api/extensions/preview/quizzes/${quizId}`
  const ownedPreview = await request.get(sourcePath, { headers })
  expect(ownedPreview.ok(), await ownedPreview.text()).toBe(true)
  const ownedSource = (await ownedPreview.json()) as PreviewSource
  expect(ownedSource.packageContext).toBeUndefined()
  const original = (await (
    await request.get(`/api/quizz/${quizId}`, { headers })
  ).json()) as QuizzWithId
  const originalSidecar: unknown = await (
    await request.get(`/api/extensions/quizzes/${quizId}`, { headers })
  ).json()
  const create = await request.post("/api/managed-clients", {
    headers,
    data: {
      name: "Synthetic native Preview QA",
      gameIds: [quizId],
      requestId: crypto.randomUUID(),
    },
  })
  expect(create.status()).toBe(201)
  const created = (await create.json()) as {
    code: string
    client: {
      id: string
    }
  }
  const context = await browser.newContext({
    baseURL,
    ignoreHTTPSErrors: true,
    isMobile: browserName === "webkit",
    hasTouch: browserName === "webkit",
    reducedMotion: browserName === "webkit" ? "reduce" : "no-preference",
    viewport:
      browserName === "webkit"
        ? { width: 768, height: 1024 }
        : { width: 1440, height: 900 },
  })
  let hostReceipts: LiveState[] = []

  try {
    await context.addCookies([
      {
        name: "tdz_theme_preview",
        value: "retired-synthetic-owner-preview",
        domain: "127.0.0.1",
        path: "/media",
        httpOnly: true,
        sameSite: "Lax",
      },
    ])
    await context.addInitScript((token) => {
      if (window !== window.top || !/^https?:$/u.test(location.protocol)) {
        return
      }

      localStorage.setItem("token", token)
      localStorage.setItem("i18nextLng", "en")
      const observed: HTMLMediaElement[] = []
      Object.defineProperty(window, "__qaPreviewAudio", { value: observed })
      const { play } = HTMLMediaElement.prototype as {
        play: (this: HTMLMediaElement) => Promise<void>
      }
      HTMLMediaElement.prototype.play = function observePreviewAudioPlay(
        this: HTMLMediaElement,
      ) {
        if (!observed.includes(this)) {
          observed.push(this)
        }

        return play.call(this)
      }
    }, owner.token)
    const page = await context.newPage()
    const hostStates = await observeStates(page)
    hostReceipts = hostStates
    const errors: string[] = []
    await info.attach("initial-live-state-observer", {
      body: "Observes real Socket.IO events before connect, including polling transport.",
      contentType: "text/plain",
    })
    const leaks: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    context.on("request", (req) => {
      if (
        new URL(req.url()).pathname.startsWith("/api/") &&
        req.headers().authorization
      ) {
        leaks.push(new URL(req.url()).pathname)
      }
    })
    await page.goto("/client")
    await page
      .getByLabel("Six-digit access code", { exact: true })
      .fill(created.code)
    await page.getByRole("button", { name: "Continue", exact: true }).click()
    await expect(page.getByTestId("client-game-card")).toHaveCount(1)
    expect(
      (await context.cookies()).some(
        (cookie) => cookie.name === "tdz_theme_preview",
      ),
    ).toBe(false)
    await expect(
      page.getByRole("button", {
        name: `Preview: ${original.subject}`,
        exact: true,
      }),
    ).toBeVisible()
    const sourceResponse = await context.request.get(
      `/api/client-access/games/${quizId}/preview`,
      { headers: managed },
    )
    expect(sourceResponse.status()).toBe(200)
    const clientSource = (await sourceResponse.json()) as PreviewSource
    expect(clientSource).toEqual(ownedSource)
    expect(
      (
        await context.request.get(
          `/api/client-access/games/${unassignedId}/preview`,
          { headers: managed },
        )
      ).status(),
    ).toBe(404)
    await page
      .getByRole("button", {
        name: `Preview: ${original.subject}`,
        exact: true,
      })
      .click()
    const native = page.locator(
      "[data-native-application-preview][data-preview-phase]",
    )
    await expect(native).toBeVisible()
    console.info("QA checkpoint: canonical native preview mounted")
    const viewer = page.getByRole("dialog")
    await expect(viewer.getByTestId("tadazz-stage")).toHaveAttribute(
      "data-original-theme",
      "family-mixup",
    )
    const controls = viewer.getByTestId("game-preview-play-pause")

    if ((await controls.getAttribute("aria-label")) === "Pause") {
      await controls.click()
    }

    await expect(controls).toHaveAttribute("aria-label", "Resume")
    const timeline = viewer.getByRole("slider", {
      name: "Chapters",
      exact: true,
    })
    const seek = async (target: number | "last") => {
      await timeline.press(target === "last" ? "End" : "Home")
      await expect(timeline).toHaveAttribute("aria-busy", "false")

      if (target !== "last") {
        for (let i = 0; i < target; i += 1) {
          await timeline.press("ArrowRight")
          await expect(timeline).toHaveValue(String(i + 1))
          await expect(timeline).toHaveAttribute("aria-busy", "false")
        }
      }
    }
    const max = Number(await timeline.getAttribute("max"))
    const visited: string[] = []
    for (let i = 0; i <= max; i += 1) {
      await seek(i)
      visited.push(
        (await native.getAttribute("data-preview-phase")) ?? "unknown",
      )

      if (visited.at(-1) === "voting") {
        break
      }
    }
    expect(visited).toContain("voting")
    const sound = viewer.getByTestId("game-preview-sound")

    if ((await sound.getAttribute("aria-pressed")) !== "true") {
      await sound.click()
    }

    await expect(sound).toHaveAttribute("aria-pressed", "true")
    await controls.click()
    await expect(controls).toHaveAttribute("aria-label", "Pause")
    const expectedAudio = clientSource.assets.find((asset: { url: string }) =>
      /\.(?:wav|mp3|ogg)$/u.test(asset.url),
    )
    expect(expectedAudio).toBeDefined()
    const firstAudio = await observeAdvancingPreviewAudio(
      page,
      expectedAudio!.url,
    )
    expect(
      firstAudio,
      "the assigned real media element advances while audible",
    ).not.toBeNull()
    console.info("QA checkpoint: actual HTML audio decoded and progressing")
    await controls.click()
    await page.screenshot({
      path: join(info.outputDir, "assigned-client-native-preview.png"),
      fullPage: true,
    })
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true)
    const audioAsset = clientSource.assets.find((asset: { url: string }) =>
      /\.(?:wav|mp3|ogg)$/u.test(asset.url),
    )
    expect(audioAsset).toBeDefined()
    const decoded = await page.evaluate(async (url: string) => {
      const response = await fetch(url, { credentials: "same-origin" })
      const bytes = await response.arrayBuffer()
      const audio = new AudioContext()

      try {
        const buffer = await audio.decodeAudioData(bytes.slice(0))

        return {
          status: response.status,
          duration: buffer.duration,
          channels: buffer.numberOfChannels,
          rate: buffer.sampleRate,
        }
      } finally {
        await audio.close()
      }
    }, audioAsset!.url)
    expect(decoded.status).toBe(200)
    expect(decoded.duration).toBeGreaterThan(0.5)
    expect(decoded.channels).toBeGreaterThan(0)
    await viewer.getByTestId("game-viewer-close").click()
    console.info("QA checkpoint: private media decoded; closing preview")
    await expect(native).toHaveCount(0)
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as unknown as {
              __qaPreviewAudio: HTMLMediaElement[]
            }
          ).__qaPreviewAudio.every((audio) => audio.paused),
        ),
      )
      .toBe(true)
    expect(
      await (await request.get(`/api/quizz/${quizId}`, { headers })).json(),
    ).toEqual(original)
    expect(
      await (
        await request.get(`/api/extensions/quizzes/${quizId}`, { headers })
      ).json(),
    ).toEqual(originalSidecar)
    let launchedRoom: LaunchedRoom | undefined = undefined
    await page.route(
      `**/api/client-access/games/${quizId}/launch`,
      async (route) => {
        const response = await route.fetch()
        launchedRoom = (await response.json()) as LaunchedRoom
        await route.fulfill({ response })
      },
      { times: 1 },
    )
    const launched = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith(`/games/${quizId}/launch`),
    )
    await page.getByRole("button", { name: "Open game", exact: true }).click()
    console.info("QA checkpoint: launching original assigned room")
    expect((await launched).status()).toBe(201)
    await page.getByTestId("platform-opening-start").click({ timeout: 60000 })
    await page.getByTestId("platform-opening-skip").click()
    await page
      .getByRole("button", { name: "Game settings", exact: true })
      .click()
    const settings = page.getByRole("dialog")
    const allAnswered = settings.getByTestId("settings-end-on-all-answered")

    if ((await allAnswered.getAttribute("aria-checked")) === "true") {
      await allAnswered.click()
    }

    await expect(allAnswered).toHaveAttribute("aria-checked", "false")
    const advance = settings.getByRole("switch", {
      name: "Auto-advance",
      exact: true,
    })

    if ((await advance.getAttribute("aria-checked")) === "true") {
      await advance.click()
    }

    await expect(advance).toHaveAttribute("aria-checked", "false")
    await settings.getByRole("button", { name: "Save", exact: true }).click()
    await expect(settings).toBeHidden()
    await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
      "data-show-theme",
      "family-mixup",
    )
    await expect(page.getByTestId("tadazz-stage")).toHaveAttribute(
      "data-original-theme",
      "family-mixup",
    )
    const guestJoin = page.getByTestId("host-guest-join-toggle")

    if ((await guestJoin.getAttribute("aria-checked")) !== "true") {
      await guestJoin.click()
    }

    await expect(guestJoin).toHaveAttribute("aria-checked", "true")
    const popup = page.waitForEvent("popup")
    await page.getByTestId("host-open-display-btn").click()
    const display = await popup
    const displayStates = await observeStates(display)
    await display.waitForLoadState("domcontentloaded", { timeout: 60000 })
    display.on("pageerror", (error) => errors.push(error.message))
    await display.setViewportSize({ width: 1280, height: 720 })
    await expect(display.getByTestId("audience-display")).toHaveAttribute(
      "data-role",
      "spectator",
    )
    await expect(display.getByTestId("tadazz-stage")).toHaveAttribute(
      "data-original-theme",
      "family-mixup",
    )
    const participantContext = await browser.newContext({
      baseURL,
      ignoreHTTPSErrors: true,
      isMobile: browserName === "webkit",
      hasTouch: browserName === "webkit",
      reducedMotion: browserName === "webkit" ? "reduce" : "no-preference",
      viewport: { width: 390, height: 844 },
    })
    let capturingEmbargo = true
    const prematureVerdicts: Array<{
      kind: string
    }> = []
    await participantContext.exposeBinding(
      "__qaObservedVerdict",
      (
        _source,
        value: {
          kind: string
        },
      ) => {
        if (capturingEmbargo) {
          prematureVerdicts.push(value)
        }
      },
    )
    await participantContext.addInitScript(() => {
      const observed = window as unknown as {
        __qaObservedVerdict: (value: { kind: string }) => Promise<void>
      }
      let painted = false
      const observePaint = () => {
        if (
          !painted &&
          document.querySelector(
            '[data-testid="native-razzia-player-result"], [data-testid="tadazz-screen-player-result"]',
          )
        ) {
          painted = true
          void observed.__qaObservedVerdict({ kind: "native-verdict-painted" })
        }

        requestAnimationFrame(observePaint)
      }
      requestAnimationFrame(observePaint)
      window.addEventListener("message", (event) => {
        const message = event.data as
          | {
              type?: string
              snapshot?: {
                personalResult?: unknown
              }
            }
          | undefined

        if (
          (message?.type === "BOOTSTRAP" ||
            message?.type === "STATE_SNAPSHOT") &&
          message.snapshot?.personalResult
        ) {
          void observed.__qaObservedVerdict({ kind: "package-personal-result" })
        }
      })
      window.addEventListener("tadazz:sfx", (event) => {
        const { detail } = event as CustomEvent<
          | {
              name?: string
            }
          | undefined
        >

        if (detail?.name === "personal-correct") {
          void observed.__qaObservedVerdict({ kind: "personal-correct-cue" })
        }
      })
    })
    let nativeResultGeometry:
      | {
          position: string
          labelFits: boolean
          overlaps: string[]
          winnerFont: number
          siblingFont: number
        }
      | undefined = undefined
    let pausedResultMs: number | undefined = undefined

    try {
      const player = await participantContext.newPage()
      const playerStates = await observeStates(player)
      player.on("pageerror", (error) => errors.push(error.message))
      await player.goto(`/game?pin=${launchedRoom!.inviteCode}`)
      await player.getByPlaceholder("Username here").fill("Preview participant")
      await player.getByRole("button", { name: "Submit", exact: true }).click()
      console.info("QA checkpoint: synthetic participant submitted native join")
      await expect(page.getByTestId("host-connected-counter")).toHaveText(
        /^1(?: \/ \d+)?$/u,
      )
      await page.getByRole("button", { name: "Start", exact: true }).click()
      await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
        "data-voting-open",
        "true",
        { timeout: 40000 },
      )
      await expect(
        player
          .getByRole("button")
          .filter({ has: player.locator("[data-testid^=answer-badge-]") }),
      ).toHaveCount(5)
      await page.getByTestId("host-pause-resume-btn").click()
      for (const surface of [page, display, player]) {
        await expect(surface.getByTestId("tadazz-show")).toHaveAttribute(
          "data-game-paused",
          "true",
        )
      }
      await expect(
        player
          .getByRole("button")
          .filter({ has: player.locator("[data-testid^=answer-badge-]") })
          .first(),
      ).toBeDisabled()
      await page.getByTestId("host-pause-resume-btn").click()
      await player
        .getByRole("button")
        .filter({ has: player.locator("[data-testid^=answer-badge-]") })
        .nth(1)
        .click()
      // Keep the pre-reveal pause boundary inside the browser event loop; a
      // remote assertion round trip can exceed 3 s on a busy shared QA host.
      await page.evaluate((eventName) => {
        const socket = (
          window as unknown as {
            __socket: {
              on: (
                event: string,
                cb: (state: { phase: string }) => void,
              ) => void
              off: (
                event: string,
                cb: (state: { phase: string }) => void,
              ) => void
            }
          }
        ).__socket
        const pauseAtResponses = (state: { phase: string }) => {
          if (state.phase !== "responses") {
            return
          }

          socket.off(eventName, pauseAtResponses)
          document
            .querySelector<HTMLButtonElement>(
              '[data-testid="host-pause-resume-btn"]',
            )
            ?.click()
        }
        socket.on(eventName, pauseAtResponses)
      }, EXTENSION_EVENTS.STATE)
      await page.getByTestId("host-end-timer-btn").click()
      await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
        "data-show-scene",
        "results",
      )
      for (const states of [hostStates, displayStates, playerStates]) {
        await expect.poll(() => states.at(-1)?.pause?.paused).toBe(true)
        const result = states.at(-1)
        expect(result?.phase).toBe("responses")
        expect(result?.extras.resultPlayback?.elapsedMs).toBeLessThan(3000)

        if (pausedResultMs === undefined) {
          pausedResultMs = result?.extras.resultPlayback?.elapsedMs
        } else {
          expect(result?.extras.resultPlayback?.elapsedMs).toBe(pausedResultMs)
        }
      }
      await expect(display.locator(".is-correct")).toHaveCount(0)
      await Promise.all([display.reload(), player.reload()])
      await expect(player.getByTestId("tadazz-show")).toHaveAttribute(
        "data-game-paused",
        "true",
      )
      await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
        "data-show-scene",
        "results",
      )
      await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
        "data-game-paused",
        "true",
      )
      await display.waitForTimeout(3200)
      console.info(
        "QA checkpoint: verifying frozen reveal across projector reload",
      )
      await expect(
        player.getByTestId("native-razzia-player-result"),
      ).toHaveCount(0)
      await expect(
        player.getByTestId("tadazz-screen-player-result"),
      ).toHaveCount(0)
      await expect(display.locator(".is-correct")).toHaveCount(0)
      expect(displayStates.at(-1)?.extras.resultPlayback?.elapsedMs).toBe(
        pausedResultMs,
      )
      expect(playerStates.at(-1)?.extras.resultPlayback?.elapsedMs).toBe(
        pausedResultMs,
      )
      expect(prematureVerdicts).toEqual([])
      capturingEmbargo = false
      await page.getByTestId("host-pause-resume-btn").click()
      await expect(display.locator(".is-correct")).toHaveCount(1, {
        timeout: 8000,
      })
      nativeResultGeometry = await display.evaluate(() => {
        const winner = document.querySelector<HTMLElement>(
          '[data-v4-choice="1"]',
        )!
        const badge = winner.querySelector<HTMLElement>(".answer-result-badge")!
        const label = winner.querySelector<HTMLElement>(".answer-result-label")!
        const title = winner.querySelector<HTMLElement>(
          ".answer-title .stage-fit-text",
        )!
        const siblingTitle = document.querySelector<HTMLElement>(
          '[data-v4-choice="0"] .answer-title .stage-fit-text',
        )!
        const rect = badge.getBoundingClientRect()
        const textRect = label.getBoundingClientRect()
        const overlaps = [
          ".answer-title",
          ".result-percentage",
          ".result-track",
          ".answer-index",
        ].filter((selector) => {
          const element = winner.querySelector(selector)

          if (!element) {
            return true
          }

          const other = element.getBoundingClientRect()

          return (
            Math.min(rect.right, other.right) -
              Math.max(rect.left, other.left) >
              0.5 &&
            Math.min(rect.bottom, other.bottom) -
              Math.max(rect.top, other.top) >
              0.5
          )
        })

        return {
          position: getComputedStyle(badge).position,
          labelFits:
            textRect.left >= rect.left - 0.5 &&
            textRect.right <= rect.right + 0.5 &&
            textRect.top >= rect.top - 0.5 &&
            textRect.bottom <= rect.bottom + 0.5,
          overlaps,
          winnerFont: Number.parseFloat(getComputedStyle(title).fontSize),
          siblingFont: Number.parseFloat(
            getComputedStyle(siblingTitle).fontSize,
          ),
        }
      })
      expect(nativeResultGeometry.position).toBe("absolute")
      expect(nativeResultGeometry.labelFits).toBe(true)
      expect(nativeResultGeometry.overlaps).toEqual([])
      expect(nativeResultGeometry.winnerFont).toBeGreaterThanOrEqual(
        nativeResultGeometry.siblingFont - 0.5,
      )
      expect(
        await display.evaluate(
          () =>
            document.documentElement.scrollHeight <= innerHeight + 1 &&
            document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true)
      await display.screenshot({
        path: join(info.outputDir, "assigned-client-projector-results.png"),
      })
      await expect(
        player.locator(
          '[data-testid="native-razzia-player-result"], [data-testid="tadazz-screen-player-result"]',
        ),
      ).toHaveCount(1)
      await player.screenshot({
        path: join(info.outputDir, "assigned-client-player-results.png"),
      })
    } finally {
      await participantContext.close()
      await display.close()
    }

    await page.getByTestId("host-exit-btn").click()
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Exit", exact: true })
      .click()
    await expect(page.getByTestId("client-game-library")).toBeVisible()
    await page.getByRole("button", { name: "Sign out", exact: true }).click()
    await expect(
      page.getByLabel("Six-digit access code", { exact: true }),
    ).toBeVisible()
    expect(
      (
        await context.request.get(
          `/api/client-access/games/${quizId}/preview`,
          { headers: managed },
        )
      ).status(),
    ).toBe(401)
    expect([401, 403, 404]).toContain(
      (await context.request.get(privateAudio.url)).status(),
    )
    expect(leaks).toEqual([])
    expect(errors).toEqual([])
    await info.attach("native-preview-evidence", {
      body: JSON.stringify(
        {
          browser: browserName,
          sourceParity: true,
          sourceUnchanged: true,
          pausedLiveResultMs: pausedResultMs,
          nativeResultGeometry,
          prematureVerdicts,
          playerReconnectedWhilePaused: true,
          liveRoles: ["host", "spectator", "player"],
          privateAudio: { ...decoded, observedPlayback: firstAudio },
          previewPhases: visited,
          credentialLeaks: leaks,
          errors,
        },
        null,
        2,
      ),
      contentType: "application/json",
    })
  } finally {
    const observed = await context
      .pages()[0]
      ?.evaluate(() => ({
        theme: document
          .querySelector("[data-show-theme]")
          ?.getAttribute("data-show-theme"),
        role: document.querySelector("[data-role]")?.getAttribute("data-role"),
      }))
      .catch(() => null)
    await info.attach("last-live-ui", {
      body: JSON.stringify(observed ?? null),
      contentType: "application/json",
    })
    await info.attach("host-state-receipts", {
      body: JSON.stringify(hostReceipts),
      contentType: "application/json",
    })
    await context.close()
  }
})
