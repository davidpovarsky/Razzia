/* oxlint-disable no-await-in-loop -- Real preview chapter and account transitions are sequential. */
import type { readAccountPreviewSource } from "../../../extensions/src/server/api/account-preview-source"
import type { QuizzWithId } from "../../common/src/types/game"
import type { PublicFullShowData } from "../../../extensions/src/core/studio-timeline-schema"
import { test, expect, type Page, type TestInfo } from "@playwright/test"
import { observeAdvancingPreviewAudio } from "../fixtures/observe-preview-audio"
import { EXTENSION_EVENTS } from "../../../extensions/src/core/constants"
import { createPackageFixture } from "../../../extensions/src/testkit/package-fixtures"
import { packageSha } from "../../../extensions/src/server/packages/archive"
import { inspectPackage } from "../../../extensions/src/server/packages"
import { readFileSync } from "node:fs"
import { join } from "node:path"
type PreviewSource = ReturnType<typeof readAccountPreviewSource>
interface LaunchedRoom {
  gameId: string
  inviteCode: string
}
interface PackagePreviewSource extends PreviewSource {
  packageContext: NonNullable<PreviewSource["packageContext"]>
}
interface RuntimeClaim {
  scope: string
  theme?: string
  exp: number
}
const managed = { "X-Tadazz-Session": "managed-client" }
type LobbyPresentation = Pick<
  PublicFullShowData,
  "joinMode" | "showPin" | "pinRequired" | "dialNumber"
>
interface LiveState {
  phase: string
  pause?: {
    paused: boolean
  }
  extras: {
    lobbyFullShow?: LobbyPresentation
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
            lobbyFullShow?: LobbyPresentation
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
          extras: {
            resultPlayback: value.extras.resultPlayback,
            lobbyFullShow: value.extras.lobbyFullShow
              ? {
                  joinMode: value.extras.lobbyFullShow.joinMode,
                  showPin: value.extras.lobbyFullShow.showPin,
                  pinRequired: value.extras.lobbyFullShow.pinRequired,
                  dialNumber: value.extras.lobbyFullShow.dialNumber,
                }
              : undefined,
          },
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
async function expectInstalledPhoneLobby({
  page,
  hostStates,
  roomPin,
  style,
  role,
  info,
}: {
  page: Page
  hostStates: LiveState[]
  roomPin: string
  style: string
  role: "host" | "spectator"
  info: TestInfo
}) {
  // This unchanged fixture defaults to phone-only; mode comes from its real host state.
  const readLobby = () =>
    hostStates.findLast(
      ({ phase, extras }) => phase === "lobby" && extras.lobbyFullShow,
    )?.extras.lobbyFullShow
  await expect.poll(readLobby).toMatchObject({
    joinMode: "phone-only",
    showPin: true,
  })
  const lobby = readLobby()

  if (!lobby) {
    throw new Error("Missing authoritative public lobby presentation")
  }

  const runtime = page.getByTestId("package-runtime-frame")
  await expect(runtime).toHaveCount(1)
  await expect(runtime).toBeVisible()
  await expect(runtime).toHaveAttribute("data-runtime-metadata", "3")
  await expect(runtime).toHaveAttribute("aria-busy", "false")
  const frame = page.frameLocator('[data-testid="package-runtime-frame"]')
  const stage = frame.locator("main[data-theme-layout]")
  await expect(stage).toHaveAttribute("data-theme-layout", style)
  await expect(stage).toHaveAttribute("data-phase", "lobby")
  const roomJoin = stage.locator("[data-tadazz-room-join]")
  await expect(roomJoin).toBeVisible()
  const pin = roomJoin.locator("[data-tadazz-join-code]")
  await expect(pin).toHaveText(roomPin)
  await expect(pin).toHaveAttribute("dir", "ltr")
  await expect(roomJoin.locator("svg")).toHaveCount(0)
  await expect(roomJoin.locator("a")).toHaveCount(0)
  const phone = roomJoin.locator("[data-tadazz-join-phone]")

  if (lobby.dialNumber) {
    await expect(phone).toBeVisible()
    await expect(phone).toHaveText(lobby.dialNumber)
  } else {
    await expect(phone).toHaveCount(0)
  }

  const screenshot = info.outputPath(`installed-${role}-lobby.png`)
  await page.screenshot({ path: screenshot, fullPage: true })
  await info.attach(`installed-${role}-lobby`, {
    path: screenshot,
    contentType: "image/png",
  })
  await info.attach(`installed-${role}-lobby-contract`, {
    body: JSON.stringify({
      role,
      authoritativeStateRole: "host",
      lobby,
      launchedRoomPin: roomPin,
      renderedPin: await pin.textContent(),
      renderedPhone: await phone.allTextContents(),
      layout: await stage.getAttribute("data-theme-layout"),
      phase: await stage.getAttribute("data-phase"),
      metadataVersion: await runtime.getAttribute("data-runtime-metadata"),
    }),
    contentType: "application/json",
  })
}
test("assigned client rehearses the canonical installed game with native private media, then opens its real room", async ({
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
  // Optional immutable, previously sandbox-built synthetic fixture also covers
  // backward compatibility. The ordinary server upload/build/installation
  // validation below is identical for fresh and cached source archives.
  const cachedSource = process.env.TADAZZ_MANAGED_PREVIEW_PACKAGE
  const fallbackStyle = `${browserName}-client-preview`
  const fixture = cachedSource
    ? (() => {
        const bytes = readFileSync(cachedSource)

        return { ...inspectPackage(bytes).pkg, bytes }
      })()
    : createPackageFixture("complete", fallbackStyle, `1.0.${Date.now()}`)
  const themeContent = fixture.manifest.contents.find(
    (item) => item.kind === "sandboxed-react-theme",
  )
  expect(themeContent).toBeDefined()
  const style = themeContent!.id.replace(/^fixture-/u, "")
  const upload = await request.post("/api/packages/uploads", {
    headers: { ...headers, "Idempotency-Key": packageSha(fixture.bytes) },
    data: fixture.bytes,
  })
  expect(upload.ok(), await upload.text()).toBe(true)
  const { uploadId } = (await upload.json()) as {
    uploadId: string
  }
  interface PackageReceipt {
    phase: string
    revision: number
    installedGames: string[]
  }
  const readReceipt = async () =>
    (await (
      await request.get(`/api/packages/uploads/${uploadId}`, { headers })
    ).json()) as PackageReceipt
  let receipt = await readReceipt()

  if (receipt.phase !== "installed") {
    if (receipt.phase !== "preview-ready") {
      expect(
        (
          await request.post(`/api/packages/uploads/${uploadId}/build`, {
            headers,
          })
        ).ok(),
      ).toBe(true)
      await expect
        .poll(async () => (await readReceipt()).phase, { timeout: 120000 })
        .toBe("preview-ready")
      receipt = await readReceipt()
    }

    const installation = await request.post(
      `/api/packages/uploads/${uploadId}/install`,
      {
        headers,
        data: {
          expectedRevision: receipt.revision,
          selected: fixture.manifest.contents.map((item) => item.id),
        },
      },
    )
    expect(installation.ok(), await installation.text()).toBe(true)
    receipt = await readReceipt()
  }

  expect(receipt.phase).toBe("installed")
  const [quizId, unassignedId] = receipt.installedGames
  const sourcePath = `/api/extensions/preview/quizzes/${quizId}`
  const ownedPreview = await request.get(sourcePath, { headers })
  expect(ownedPreview.ok(), await ownedPreview.text()).toBe(true)
  const ownedSource = (await ownedPreview.json()) as PackagePreviewSource
  expect(ownedSource.packageContext.definitions).toHaveLength(1)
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
  const protocolReceipts: unknown[] = []
  await context.exposeBinding(
    "__qaPackageProtocol",
    (_source, value: unknown) => protocolReceipts.push(value),
  )
  await context.addInitScript(() => {
    window.addEventListener("message", (event) => {
      const data = event.data as
        | {
            type?: string
            code?: string
            snapshot?: unknown
            snapshotMetadataVersion?: number
            runtimeApi?: number
          }
        | undefined

      if (
        !data ||
        ![
          "BOOTSTRAP",
          "STATE_SNAPSHOT",
          "READY",
          "RENDER_HEALTH",
          "RUNTIME_ERROR",
          "RUNTIME_CAPABILITIES",
        ].includes(data.type ?? "")
      ) {
        return
      }

      const scope = window as unknown as {
        __qaPackageProtocol: (value: unknown) => Promise<void>
      }
      void scope
        .__qaPackageProtocol({
          type: data.type,
          code: data.code,
          snapshotMetadataVersion: data.snapshotMetadataVersion,
          runtimeApi: data.runtimeApi,
          snapshotKeys:
            data.snapshot && typeof data.snapshot === "object"
              ? Object.keys(data.snapshot)
              : [],
          ...(data.type === "BOOTSTRAP" ? { snapshot: data.snapshot } : {}),
        })
        .catch(() => undefined)
    })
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
    const clientSource = (await sourceResponse.json()) as PackagePreviewSource
    const scopedRuntime = new URL(
      Object.values(clientSource.packageContext.runtimeUrls)[0],
    )
    const runtimeClaim = JSON.parse(
      Buffer.from(
        scopedRuntime.searchParams.get("ticket")!.split(".")[0],
        "base64url",
      ).toString(),
    ) as RuntimeClaim
    expect(runtimeClaim.scope).toBe("theme")
    expect(runtimeClaim.theme).toBe(
      clientSource.packageContext.definitions[0].id,
    )
    expect(runtimeClaim.exp - Date.now()).toBeGreaterThan(0)
    expect(runtimeClaim.exp - Date.now()).toBeLessThanOrEqual(300000)
    const withoutTickets = (value: typeof clientSource) => ({
      ...value,
      packageContext: { ...value.packageContext, runtimeUrls: {} },
    })
    expect(withoutTickets(clientSource)).toEqual(withoutTickets(ownedSource))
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
    const native = page.locator("[data-native-application-preview]")
    await expect(native).toBeVisible()
    console.info("QA checkpoint: canonical native preview mounted")
    const viewer = page.getByRole("dialog")
    const frame = viewer.frameLocator("iframe")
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
    for (const [phase, chapter] of [
      ["opening", 0],
      ["voting", 3],
      ["results", 5],
      ["closing", "last"],
    ] as const) {
      await seek(chapter)
      await expect(native).toBeVisible()

      if (phase === "voting" || phase === "results") {
        await expect(frame.locator("main")).toHaveAttribute("data-phase", phase)
        await expect(frame.locator("main")).toHaveAttribute(
          "data-theme-layout",
          style,
        )
      } else {
        await expect(native).toHaveAttribute("data-preview-phase", phase)
      }
    }
    await seek(3)
    await expect
      .poll(() =>
        frame
          .locator("img")
          .evaluateAll((images) =>
            images.every(
              (image) =>
                image instanceof HTMLImageElement &&
                image.complete &&
                image.naturalWidth > 0,
            ),
          ),
      )
      .toBe(true)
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
    const audioAsset = clientSource.packageContext.assets.find(
      (asset: { url: string }) => /\.(?:wav|mp3|ogg)$/u.test(asset.url),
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
    let launchedRoom = undefined as LaunchedRoom | undefined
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
    const roomPin = launchedRoom?.inviteCode ?? ""
    expect(roomPin).toMatch(/^\d{6}$/u)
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
      `fixture-${style}`,
    )
    // Installed v3 themes render the server-owned lobby contract through the SDK.
    await expectInstalledPhoneLobby({
      page,
      hostStates,
      roomPin,
      style,
      role: "host",
      info,
    })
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
    await expectInstalledPhoneLobby({
      page: display,
      hostStates,
      roomPin,
      style,
      role: "spectator",
      info,
    })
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
    let pausedResultMs: number | undefined = undefined

    try {
      const player = await participantContext.newPage()
      const playerStates = await observeStates(player)
      player.on("pageerror", (error) => errors.push(error.message))
      await player.goto(`/game?pin=${roomPin}`)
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
      // The original live question must admit the installed renderer on every
      // role; a native fallback cannot satisfy this package acceptance test.
      for (const surface of [page, display, player]) {
        const stage = surface
          .frameLocator("[data-testid=package-runtime-frame]")
          .locator("main")
        await expect(stage).toHaveAttribute("data-theme-layout", style)
        await expect(stage).toHaveAttribute("data-phase", "voting")
      }
      await expect(
        player.frameLocator("iframe").locator(".answers button"),
      ).toHaveCount(5)
      await page.getByTestId("host-pause-resume-btn").click()
      for (const surface of [page, display, player]) {
        await expect(surface.getByTestId("tadazz-show")).toHaveAttribute(
          "data-game-paused",
          "true",
        )
      }
      await expect(
        player.frameLocator("iframe").locator(".answers button").first(),
      ).toBeDisabled()
      await page.getByTestId("host-pause-resume-btn").click()
      await player
        .frameLocator("iframe")
        .locator(".answers button")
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
      await expect(
        display.frameLocator("iframe").locator("main"),
      ).toHaveAttribute("data-phase", "results")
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
      await expect(
        display.frameLocator("iframe").locator("[data-correct=true]"),
      ).toHaveCount(0)
      await Promise.all([display.reload(), player.reload()])
      await expect(player.getByTestId("tadazz-show")).toHaveAttribute(
        "data-game-paused",
        "true",
      )
      await expect(
        display.frameLocator("iframe").locator("main"),
      ).toHaveAttribute("data-phase", "results")
      await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
        "data-game-paused",
        "true",
      )
      await display.waitForTimeout(3200)
      console.info(
        "QA checkpoint: verifying frozen reveal across projector reload",
      )
      await expect(
        display.frameLocator("iframe").locator("[data-correct=true]"),
      ).toHaveCount(0)
      expect(displayStates.at(-1)?.extras.resultPlayback?.elapsedMs).toBe(
        pausedResultMs,
      )
      expect(playerStates.at(-1)?.extras.resultPlayback?.elapsedMs).toBe(
        pausedResultMs,
      )
      expect(prematureVerdicts).toEqual([])
      capturingEmbargo = false
      await page.getByTestId("host-pause-resume-btn").click()
      await expect(
        display.frameLocator("iframe").locator("[data-correct=true]"),
      ).toHaveCount(1, { timeout: 8000 })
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
    const deniedMedia = await context.request.get(audioAsset!.url)
    expect([401, 403, 404]).toContain(deniedMedia.status())
    const replayedMedia = await context.request.get(audioAsset!.url, {
      headers: {
        cookie: `tdz_theme_preview=pkg.${scopedRuntime.searchParams.get("ticket")}`,
      },
    })
    expect([401, 403, 404]).toContain(replayedMedia.status())
    expect(leaks).toEqual([])
    expect(errors).toEqual([])
    await info.attach("native-preview-evidence", {
      body: JSON.stringify(
        {
          browser: browserName,
          sourceParity: true,
          sourceUnchanged: true,
          pausedLiveResultMs: pausedResultMs,
          prematureVerdicts,
          playerReconnectedWhilePaused: true,
          liveRoles: ["host", "spectator", "player"],
          privateAudio: { ...decoded, observedPlayback: firstAudio },
          phases: ["opening", "voting", "results", "closing"],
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
    await info.attach("package-protocol-receipts", {
      body: JSON.stringify(protocolReceipts),
      contentType: "application/json",
    })
    await context.close()
  }
})
