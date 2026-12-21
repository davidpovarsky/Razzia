/* oxlint-disable no-await-in-loop -- Authored scene and persisted revision transitions are sequential. */
import {
  test,
  expect,
  type FrameLocator,
  type Page,
  type APIRequestContext,
  type APIResponse,
  type BrowserContext,
} from "@playwright/test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { createExternalParityFixture } from "../../../extensions/src/testkit/external-parity-fixture"
import { getApplicationShowLibrary } from "../../../extensions/src/core/show-library/application-library"
import {
  parseBuilderDocument,
  type BuilderDocument,
} from "../../../extensions/src/components/theme-builder/document"
import type { RuntimeSnapshot } from "../../../extensions/src/core/packages/protocol"
import type { ShowThemeDefinition } from "../../../extensions/src/core/show-themes/definition"

interface ParityProof {
  passed: boolean
  phase: string
  checks: Record<string, boolean>
  [key: string]: unknown
}

interface SavedBuilderDocument {
  document: BuilderDocument
  revision: number
}

async function readJson<T>(response: APIResponse): Promise<T> {
  return (await response.json()) as T
}

async function generatedPosterPixels(image: HTMLElement | SVGElement) {
  if (!(image instanceof HTMLImageElement)) {
    throw new Error("Generated poster is not an image")
  }

  await image.decode()
  const canvas = document.createElement("canvas")
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const drawing = canvas.getContext("2d", { willReadFrequently: true })

  if (!drawing || canvas.width === 0 || canvas.height === 0) {
    throw new Error("Generated poster could not be decoded")
  }

  drawing.drawImage(image, 0, 0)
  const { width, height } = canvas
  const { data } = drawing.getImageData(0, 0, width, height)
  let tealCardRuns = 0
  let amberPixels = 0
  let inspectedPixels = 0
  for (
    let y = Math.floor(height * 0.64);
    y <= Math.floor(height * 0.8);
    y += Math.max(1, Math.floor(height * 0.02))
  ) {
    let currentRun = 0
    let broadRuns = 0
    for (let x = 0; x <= width; x += 1) {
      const offset = (y * width + x) * 4
      const teal =
        x < width &&
        Math.abs(data[offset] - 33) <= 12 &&
        Math.abs(data[offset + 1] - 68) <= 12 &&
        Math.abs(data[offset + 2] - 82) <= 12

      if (teal) {
        currentRun += 1
      } else {
        if (currentRun >= width * 0.06) {
          broadRuns += 1
        }

        currentRun = 0
      }

      if (x < width) {
        inspectedPixels += 1

        if (
          Math.abs(data[offset] - 243) <= 12 &&
          Math.abs(data[offset + 1] - 173) <= 12 &&
          Math.abs(data[offset + 2] - 67) <= 12
        ) {
          amberPixels += 1
        }
      }
    }

    tealCardRuns = Math.max(tealCardRuns, broadRuns)
  }

  const gutterY = Math.floor(height * 0.55)
  const left = (gutterY * width + Math.floor(width * 0.01)) * 4
  const right = (gutterY * width + Math.floor(width * 0.99)) * 4

  return {
    width,
    height,
    tealCardRuns,
    amberPixelRatio: amberPixels / inspectedPixels,
    nativeBackdropRedDelta: data[right] - data[left],
  }
}

async function openQuestionTimeline(page: Page) {
  await expect(page.getByTestId("editor-workspace")).toBeVisible()
  const toggle = page.getByTestId("editor-panel-toggle-timeline")

  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute("aria-expanded")) === "false"
  ) {
    await toggle.click()
  }

  await expect(page.getByTestId("editor-timeline")).toBeVisible()
}

async function closeCompactEditorPanel(page: Page, panel: "timeline" | "edit") {
  const close = page.getByTestId(`editor-panel-close-${panel}`)

  if (await close.isVisible()) {
    await close.click()
    await expect(close).toBeHidden()
  }
}

async function selectFirstQuestion(page: Page) {
  await openQuestionTimeline(page)
  await page.getByTestId("editor-question-card-0").click()
  await closeCompactEditorPanel(page, "timeline")
}

async function login(request: APIRequestContext, role = "author") {
  const response = await request.post("/api/accounts/login", {
    data: {
      email: `parity-${role}@example.invalid`,
      password: "External-parity-synthetic-only-2026",
    },
  })
  expect(response.ok(), await response.text()).toBe(true)

  return response.json() as Promise<{ token: string; clientId: string }>
}
async function runtime(page: Page): Promise<FrameLocator> {
  const preview = page.getByTestId("package-preview")
  const scope = (await preview.isVisible().catch(() => false)) ? preview : page
  const iframe = scope.locator('iframe[src*="/render?"]').first()
  await expect(iframe).toBeVisible()
  const frame = iframe.contentFrame()
  await expect(
    frame.locator('[data-theme-layout="external-parity"]'),
  ).toBeVisible()
  await expect(
    frame.locator('[data-theme-layout="external-parity"]'),
  ).toHaveAttribute("data-sdk-capability", "3")

  return frame
}
async function snapshot(frame: FrameLocator) {
  return frame
    .locator("html")
    .evaluate(
      () =>
        (window as unknown as { __paritySnapshot: RuntimeSnapshot })
          .__paritySnapshot,
    )
}
function observeMotion() {
  const effects: Animation[] = []
  Object.assign(window, { __parityEffects: effects })
  // oxlint-disable-next-line typescript/unbound-method -- The intercepted method is invoked with its original element below.
  const { animate } = Element.prototype
  Element.prototype.animate = function recordAnimation(this: Element, ...args) {
    const animation = animate.apply(this, args)
    effects.push(animation)

    return animation
  }
}
function observeCsp() {
  window.addEventListener("securitypolicyviolation", (event) => {
    const report = (
      window as unknown as {
        __reportParityCsp?: (value: unknown) => Promise<void>
      }
    ).__reportParityCsp

    if (!report) {
      return
    }

    const source = event.sourceFile
      ? new URL(event.sourceFile, location.href)
      : undefined
    void report({
      directive: event.effectiveDirective,
      blockedURI: event.blockedURI.replace(/\?.*$/u, ""),
      source: source ? source.origin + source.pathname : "",
      line: event.lineNumber,
      styles: Array.from(document.querySelectorAll("style")).map((style) => ({
        hasNonce: Boolean(style.nonce),
        prefix: style.textContent.slice(0, 120),
      })),
    }).catch(() => undefined)
  })
}

async function answerEffects(frame: FrameLocator) {
  return frame.locator("html").evaluate(() =>
    (
      (window as unknown as { __parityEffects?: Animation[] })
        .__parityEffects ?? []
    )
      .filter(
        (effect) =>
          effect.id === "tadazz-sdk-motion" &&
          /^answer:[0-9]+$/u.test(
            (effect.effect as KeyframeEffect | null)?.target?.getAttribute(
              "data-studio-element",
            ) ?? "",
          ),
      )
      .map((effect) => ({
        target: (effect.effect as KeyframeEffect | null)?.target?.getAttribute(
          "data-studio-element",
        ),
        state: effect.playState,
        time: effect.currentTime,
        delay: effect.effect?.getTiming().delay,
      })),
  )
}
async function finishQuestion(page: Page, host: FrameLocator) {
  await page.getByTestId("host-end-timer-btn").click()
  await expect(host.locator(".parity")).toHaveAttribute("data-phase", "results")
}
async function nextQuestion(page: Page, title: string) {
  const frame = await runtime(page)
  const next = page.getByTestId("host-next-screen-btn")
  const identity = (state: RuntimeSnapshot) =>
    JSON.stringify([
      state.questionId,
      state.phase,
      state.cardKind,
      state.cardTitle,
    ])
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if ((await frame.locator("h1").innerText()) === title) {
      return frame
    }

    const before = identity(await snapshot(frame))
    await expect(next).toBeVisible()
    await expect(next).toBeEnabled()
    await next.click()
    await expect
      .poll(
        async () => {
          const current = await snapshot(frame).catch(() => undefined)

          if (!current) {
            return false
          }

          if (
            (await frame
              .locator("h1")
              .textContent()
              .catch(() => "")) === title
          ) {
            return true
          }

          return (
            identity(current) !== before &&
            (await next.isVisible()) &&
            (await next.isEnabled())
          )
        },
        { timeout: 40000 },
      )
      .toBe(true)
  }

  if ((await frame.locator("h1").innerText()) === title) {
    return frame
  }

  throw new Error(`Did not reach authored question: ${title}`)
}

test("external package creation, editing, publication and real three-role game parity", async ({
  page,
  context,
  request,
  browser,
  browserName,
}, info) => {
  const proof: ParityProof = {
    passed: false,
    phase: "login",
    checks: {},
  }
  const save = (phase: string) => {
    proof.phase = phase
    writeFileSync(
      join(info.outputDir, "parity-proof.json"),
      `${JSON.stringify(proof, null, 2)}\n`,
    )
  }
  // Playwright creates the output directory before test artifacts are attached.
  const { mkdirSync } = await import("node:fs")
  mkdirSync(info.outputDir, { recursive: true })
  const errors: string[] = []
  const cspViolations: unknown[] = []
  proof.pageErrors = errors
  proof.cspViolations = cspViolations
  const trackCsp = async (trackedContext: BrowserContext) => {
    await trackedContext.exposeBinding(
      "__reportParityCsp",
      (_source, violation: unknown) => {
        cspViolations.push(violation)
      },
    )
    await trackedContext.addInitScript(observeCsp)
  }
  page.on("pageerror", (error) => errors.push(error.message))
  await trackCsp(context)
  await context.addInitScript(observeMotion)
  const author = await login(context.request)
  expect(
    (await context.cookies()).some(
      (cookie) => cookie.name === "tdz_media_auth" && cookie.path === "/media",
    ),
  ).toBe(true)
  const stranger = await login(request, "stranger")
  const headers = { Authorization: `Bearer ${author.token}` }
  await context.addInitScript((token) => {
    if (window === window.top && location.origin === "http://127.0.0.1:3290") {
      localStorage.setItem("token", token)
    }
  }, author.token)
  const version = `1.0.${Date.now()}`
  const fixture = createExternalParityFixture(version)
  save("upload-and-build")
  await page.goto("/studio/games?lng=en")
  await page.getByTestId("package-tools-toggle").click()
  await page.getByTestId("package-file-input").setInputFiles({
    name: "external-parity.tadazz",
    mimeType: "application/zip",
    buffer: fixture.bytes,
  })
  await expect(page.getByTestId("package-preflight")).toContainText(
    fixture.manifest.displayName,
  )
  await page.getByRole("button", { name: "Build preview", exact: true }).click()
  await expect(page.getByTestId("package-preflight")).toContainText(
    "Ready for preview",
    { timeout: 120000 },
  )
  const catalogue = await readJson<{
    packages: Array<{ package_id: string; version: string; upload: string }>
  }>(await request.get("/api/packages", { headers }))
  const uploadId =
    catalogue.packages.find(
      (item) =>
        item.package_id === fixture.manifest.id && item.version === version,
    )?.upload ??
    catalogue.packages.find((item) => item.package_id === fixture.manifest.id)
      ?.upload
  expect(uploadId).toBeTruthy()

  if (!uploadId) {
    throw new Error("Built package is absent from its account catalog")
  }

  const uploadPath = `/api/packages/uploads/${uploadId}`
  const built = await readJson<{ sourceDigest: string; buildDigest: string }>(
    await request.get(uploadPath, { headers }),
  )
  expect(built.buildDigest).toMatch(/^[a-f0-9]{64}$/u)
  expect(
    (
      await request.get(uploadPath, {
        headers: { Authorization: `Bearer ${stranger.token}` },
      })
    ).status(),
  ).toBe(404)
  proof.package = {
    uploadId,
    version,
    sourceDigest: built.sourceDigest,
    buildDigest: built.buildDigest,
  }
  proof.checks.realUploadBuild = true
  save("preinstall-preview")
  await page
    .getByTestId("package-preflight")
    .getByRole("button", { name: "Preview", exact: true })
    .click()
  const preview = page.getByTestId("package-preview")
  const playback = preview.getByTestId("game-preview-play-pause")

  if ((await playback.getAttribute("aria-label")) === "Pause") {
    await playback.click()
  }

  const chapters = preview.getByRole("slider", {
    name: "Chapters",
    exact: true,
  })
  await chapters.press("Home")
  await expect(chapters).toHaveAttribute("aria-busy", "false")
  let previewFrame = await runtime(page)
  await expect(previewFrame.locator(".parity")).toHaveAttribute(
    "data-phase",
    "opening",
  )
  await expect(
    previewFrame.locator('[data-testid="sdk-media-slot"]'),
  ).toBeVisible()
  for (let chapter = 1; chapter <= 3; chapter += 1) {
    await chapters.press("ArrowRight")
    await expect(chapters).toHaveValue(String(chapter))
    await expect(chapters).toHaveAttribute("aria-busy", "false")
  }
  previewFrame = await runtime(page)
  await expect(previewFrame.locator(".parity")).toHaveAttribute(
    "data-phase",
    "voting",
  )
  await expect(previewFrame.locator("[data-choice-id]")).toHaveCount(5)
  await expect
    .poll(() =>
      previewFrame
        .locator(".answers img")
        .evaluateAll((images) =>
          images.every(
            (image) =>
              (image as HTMLImageElement).complete &&
              (image as HTMLImageElement).naturalWidth > 0,
          ),
        ),
    )
    .toBe(true)
  await chapters.press("End")
  await expect(chapters).toHaveAttribute("aria-busy", "false")
  previewFrame = await runtime(page)
  await expect(previewFrame.locator(".parity")).toHaveAttribute(
    "data-phase",
    "closing",
  )

  // WebKit screenshot synchronization injects an inline stylesheet without a nonce.
  // Keep capture tooling outside that engine's strict CSP acceptance run.
  if (browserName === "chromium") {
    await preview.screenshot({
      path: join(info.outputDir, "external-preview-closing.png"),
      caret: "initial",
    })
  }

  await preview.getByTestId("game-viewer-close").click()
  proof.checks.preinstallOpeningQuestionClosing = true
  save("install")
  await page.getByTestId("package-install-selected").click()
  await expect(page.getByTestId("package-preflight")).toContainText(
    "Installed privately",
  )
  const installed = await readJson<{ installedGames: string[] }>(
    await request.get(uploadPath, { headers }),
  )
  expect(installed.installedGames).toHaveLength(1)
  const [quizId] = installed.installedGames
  proof.quizId = quizId
  const cover = page.locator(
    `[data-game-id="${quizId}"] img.site-game-cover[data-cover-source="manifest"]`,
  )
  await expect(cover).toBeVisible()
  await expect
    .poll(() =>
      cover.evaluate(
        (image) =>
          (image as HTMLImageElement).complete &&
          (image as HTMLImageElement).naturalWidth > 0,
      ),
    )
    .toBe(true)
  proof.checks.authenticatedGalleryCoverDecoded = true
  await page.goto("/studio/themes?lng=en")
  const installedDesign = page
    .getByTestId("studio-theme-designs")
    .locator(
      `[data-theme-preview="${fixture.themeId}"][data-theme-version="${version}"][data-theme-source="installed"]`,
    )
  await expect(installedDesign).toBeVisible()
  await installedDesign.scrollIntoViewIfNeeded()
  await expect
    .poll(() =>
      installedDesign
        .locator("img")
        .evaluate(
          (image) =>
            (image as HTMLImageElement).complete &&
            (image as HTMLImageElement).naturalWidth > 0,
        ),
    )
    .toBe(true)
  proof.checks.installedThemeVisibleInGallery = true
  const builderBase = `/api/themes/builder/${author.clientId}`
  const familyResponse = await request.get(`${builderBase}/catalog`, {
    headers,
  })
  expect(familyResponse.ok(), await familyResponse.text()).toBe(true)
  const families = await readJson<{ definitions: ShowThemeDefinition[] }>(
    familyResponse,
  )
  const definition = families.definitions.find(
    (item) => item.id === fixture.themeId && item.version === version,
  )
  expect(definition).toBeDefined()

  if (!definition) {
    throw new Error("Installed exact theme definition is absent")
  }

  expect(definition.runtime?.buildDigest).toBe(built.buildDigest)
  expect(definition.editableElements).toHaveLength(2)
  const beforeSource = await readJson<unknown>(
    await request.get(`/api/extensions/quizzes/${quizId}`, { headers }),
  )
  const temporary = await request.post(
    `/api/extensions/preview/quizzes/${quizId}/theme`,
    { headers, data: { id: fixture.themeId, version } },
  )
  expect(temporary.ok(), await temporary.text()).toBe(true)
  const afterSource = await readJson<unknown>(
    await request.get(`/api/extensions/quizzes/${quizId}`, { headers }),
  )
  expect(afterSource).toEqual(beforeSource)
  proof.checks.readOnlyExternalPreview = true
  save("studio-edit-save-and-publication")
  const library = structuredClone(getApplicationShowLibrary())
  const documentId = `parity-${Date.now()}`
  const documentName = `Parity composition ${documentId}`
  const ref = { id: definition.id, version: definition.version }
  const document = parseBuilderDocument({
    format: "tadazz-theme-builder-draft",
    formatVersion: 1,
    id: documentId,
    name: documentName,
    registry: library,
    themeDefinition: definition,
    content: {
      format: "tadazz-show-composition",
      schemaVersion: 1,
      selection: {
        ...ref,
        overrides: {
          answerEntrance: "cascade-drop",
          elements: {
            "theme:emblem": { color: "#fdf0db", backgroundColor: "#245c6a" },
          },
        },
      },
      scopes: [],
      editableElements: definition.editableElements,
      composition: {
        schemaVersion: 1,
        id: documentId,
        version: "1.0.0",
        baseTheme: ref,
        registry: { id: library.id, version: library.version },
        sections: {},
        roles: {},
        scopes: [],
      },
    },
  })
  const documentPath = `${builderBase}/documents/${documentId}`
  const initialSave = await request.put(documentPath, {
    headers,
    data: { expectedRevision: 0, document },
  })
  expect(initialSave.ok(), await initialSave.text()).toBe(true)
  await page
    .getByRole("link", { name: "Advanced theme authoring", exact: true })
    .click()
  await expect(page).toHaveURL(/\/studio\/theme-builder(?:\?|$)/u)
  await page
    .locator("select")
    .filter({ has: page.locator(`option[value="${documentId}"]`) })
    .selectOption(documentId)
  await expect(page.getByTestId("builder-editable-elements")).toContainText(
    "Emblem",
  )
  const entrance = page.getByLabel("Answer entrance", { exact: true })
  await entrance.selectOption("snap-build")
  await entrance.selectOption("magnetic-flip")
  await page
    .getByTestId("theme-builder")
    .getByRole("button", { name: "Undo", exact: true })
    .click()
  await expect(entrance).toHaveValue("snap-build")
  const savedResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith(documentPath) &&
      response.request().method() === "PUT",
  )
  await page
    .getByTestId("theme-builder")
    .getByRole("button", { name: "Save draft", exact: true })
    .click()
  expect((await savedResponse).ok()).toBe(true)
  const saved = await readJson<SavedBuilderDocument>(
    await request.get(documentPath, { headers }),
  )
  expect(saved.document.content.selection.overrides.answerEntrance).toBe(
    "snap-build",
  )
  expect(saved.document.themeDefinition).toEqual(definition)
  const publish = await request.post(`${documentPath}/publish`, {
    headers,
    data: {
      expectedRevision: saved.revision,
      expectedHeadRevision: 0,
      version: "1.0.0",
    },
  })
  expect(publish.ok(), await publish.text()).toBe(true)
  const published = await readJson<{
    document: BuilderDocument
    admission: { rendererBuildSha256: string }
    digest: string
  }>(await request.get(`${documentPath}/published/1.0.0`, { headers }))
  expect(published.admission.rendererBuildSha256).toBe(
    definition.runtime?.buildDigest,
  )
  expect(published.document.content.selection.overrides.answerEntrance).toBe(
    "snap-build",
  )
  expect(
    (
      await request.get(documentPath, {
        headers: { Authorization: `Bearer ${stranger.token}` },
      })
    ).status(),
  ).toBe(404)
  proof.checks.externalStudioEditingUndoSavePublish = true
  proof.composition = {
    documentId,
    digest: published.digest,
    rendererBuildSha256: published.admission.rendererBuildSha256,
  }
  save("apply-publication-and-edit-real-canvas")
  await page.goto(`/manager/quizz/${quizId}?lng=en`)
  await openQuestionTimeline(page)
  await closeCompactEditorPanel(page, "timeline")
  await page.getByTestId("studio-navigation-menu").click()
  await page.getByTestId("studio-tab-design").click()
  await page
    .getByTestId("show-theme-settings")
    .locator("details.ux-advanced-options > summary")
    .click()
  await page
    .getByRole("combobox", { name: "Published theme", exact: true })
    .click()
  await page
    .getByRole("option", { name: `${documentName} · 1.0.0`, exact: true })
    .click()
  await selectFirstQuestion(page)
  const canvasElement = page
    .getByRole("region", { name: "Live preview", exact: true })
    .frameLocator("iframe")
    .locator('[data-studio-element="theme:emblem"]')
  await expect
    .poll(() =>
      canvasElement.evaluate(
        () =>
          (
            window as unknown as {
              __paritySnapshot?: { presentation?: { editing?: boolean } }
            }
          ).__paritySnapshot?.presentation?.editing,
      ),
    )
    .toBe(true)
  await canvasElement.click()
  const inspector = page.getByTestId("studio-element-inspector")
  await expect(inspector).toHaveAttribute(
    "data-selected-element",
    "theme:emblem",
  )
  await inspector.getByRole("tab", { name: "Design", exact: true }).click()
  await inspector
    .getByRole("spinbutton", { name: "Opacity", exact: true })
    .fill("0.7")
  await inspector
    .getByRole("spinbutton", { name: "Opacity", exact: true })
    .press("Tab")
  await expect(canvasElement).toHaveCSS("opacity", "0.7")
  await closeCompactEditorPanel(page, "edit")
  const gameSaved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      new URL(response.url()).pathname === `/api/extensions/quizzes/${quizId}`,
  )
  await page.getByTestId("editor-save-btn").click()
  expect((await gameSaved).ok()).toBe(true)
  await expect(page.getByTestId("editor-save-status")).toHaveText("Saved")
  await page.reload()
  await selectFirstQuestion(page)
  await expect(canvasElement).toHaveCSS("opacity", "0.7")
  await expect(canvasElement).toHaveCSS("color", "rgb(253, 240, 219)")
  proof.checks.publishedCompositionAppliedAndCanvasEditSaved = true
  save("generated-external-poster")
  const gameMetadataResponse = await request.get("/api/quizz", { headers })
  expect(gameMetadataResponse.ok(), await gameMetadataResponse.text()).toBe(
    true,
  )
  const gameMetadata = await readJson<{
    quizz: Array<{ id: string; posterUrl?: string }>
  }>(gameMetadataResponse)
  const posterMetadata = gameMetadata.quizz.find((game) => game.id === quizId)
  expect(posterMetadata).toBeDefined()
  expect(posterMetadata?.posterUrl).toBeUndefined()
  const posterPage = await context.newPage()
  posterPage.on("pageerror", (error) => errors.push(error.message))

  try {
    await posterPage.goto("/studio/games?lng=en")
    const generatedPoster = posterPage.locator(
      `[data-game-id="${quizId}"] img.site-game-cover`,
    )
    await generatedPoster.scrollIntoViewIfNeeded()
    await expect(generatedPoster).toHaveAttribute(
      "data-cover-source",
      "game-frame",
      { timeout: 60000 },
    )
    const pixels = await generatedPoster.evaluate(generatedPosterPixels)
    expect(pixels.width).toBeGreaterThan(256)
    expect(pixels.width / pixels.height).toBeCloseTo(16 / 9, 1)
    expect(pixels.tealCardRuns).toBe(5)
    expect(pixels.amberPixelRatio).toBeGreaterThan(0.001)
    expect(pixels.nativeBackdropRedDelta).toBeGreaterThan(30)
    proof.generatedPoster = pixels
    proof.checks.generatedExternalPosterContainsTheme = true
  } finally {
    await posterPage.close()
  }

  save("real-room-and-three-roles")
  const roomResponse = await request.post("/api/games", {
    headers,
    data: { quizzId: quizId },
  })
  expect(roomResponse.ok(), await roomResponse.text()).toBe(true)
  const room = await readJson<{ gameId: string; inviteCode: string }>(
    roomResponse,
  )
  proof.room = { gameId: room.gameId, inviteCode: room.inviteCode }
  expect(
    (
      await request.patch(`/api/games/${room.gameId}/settings`, {
        headers,
        data: {
          endOnAllAnswered: false,
          lobbyPresentation: { joinMode: "web-only" },
          autoAdvance: {
            enable: false,
            responsesDelay: 5,
            leaderboardDelay: 5,
          },
        },
      })
    ).ok(),
  ).toBe(true)
  expect(
    (
      await request.patch(`/api/games/${room.gameId}/roster/settings`, {
        headers,
        data: { allowUnregisteredPlayers: true },
      })
    ).ok(),
  ).toBe(true)
  const playerContext = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 844 },
    locale: "en-US",
  })
  const displayContext = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1024, height: 768 },
    reducedMotion: "reduce",
    locale: "en-US",
  })
  await trackCsp(playerContext)
  await trackCsp(displayContext)
  await playerContext.addInitScript(observeMotion)
  await displayContext.addInitScript(observeMotion)

  try {
    await page.goto(`/party/manager/${room.gameId}?lng=en`)
    await page.getByTestId("platform-opening-start").click()
    await page.getByTestId("platform-opening-skip").click()
    let host = await runtime(page)
    await expect(host.locator(".parity")).toHaveAttribute("data-phase", "lobby")
    await expect(host.getByTestId("sdk-room-join")).toContainText(
      room.inviteCode,
    )
    await expect(host.getByTestId("sdk-room-join").locator("svg")).toHaveCount(
      1,
    )
    const joiningWindow = page.waitForEvent("popup")
    await host.getByTestId("sdk-room-join").locator("a").click()
    const joinedWindow = await joiningWindow
    await expect(joinedWindow).toHaveURL("http://127.0.0.1:3290/game")
    await joinedWindow.close()
    proof.checks.roomJoinUsesTrustedHostAction = true
    const player = await playerContext.newPage()
    player.on("pageerror", (error) => errors.push(error.message))
    await player.goto("http://127.0.0.1:3290/game?lng=en")
    await player
      .getByRole("textbox", { name: "PIN digit 1", exact: true })
      .click()
    await player.keyboard.type(room.inviteCode)
    await player.getByRole("button", { name: "Join game", exact: true }).click()
    await player.getByPlaceholder("Username here").fill("External Player")
    await player.getByRole("button", { name: "Submit", exact: true }).click()
    await expect(page.getByTestId("host-connected-counter")).toHaveText(
      /1\s*\/\s*1/u,
    )
    const display = await displayContext.newPage()
    display.on("pageerror", (error) => errors.push(error.message))
    await display.goto(`http://127.0.0.1:3290/display/${room.gameId}?lng=en`)
    await runtime(display)
    await page.getByRole("button", { name: "Start", exact: true }).click()
    await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
      "data-voting-open",
      "true",
      { timeout: 40000 },
    )
    host = await runtime(page)
    let participant = await runtime(player)
    let spectator = await runtime(display)
    await expect(host.locator("h1")).toHaveText(
      "Single answer with five photographs",
    )
    await expect(host.locator(".parity")).toHaveAttribute(
      "data-entrance",
      "cascade-drop",
    )
    await expect(participant.locator("[data-choice-id]:enabled")).toHaveCount(5)
    expect(await answerEffects(participant)).toHaveLength(0)
    expect(await answerEffects(spectator)).toHaveLength(0)
    const effects = await answerEffects(host)
    proof.firstQuestionAnswerTracks = effects
    save("single-vote-and-pause")
    expect(
      effects.filter((effect) => effect.target?.startsWith("answer:")),
    ).toHaveLength(5)
    expect(new Set(effects.map((effect) => effect.delay)).size).toBe(5)
    await expect(
      host.locator('[data-studio-element="theme:emblem"]'),
    ).toHaveCSS("opacity", "0.7")
    await expect(
      host.locator('[data-studio-element="theme:emblem"]'),
    ).toHaveCSS("color", "rgb(253, 240, 219)")
    const beforeVote = await snapshot(host)
    expect(
      beforeVote.answers.every(
        (answer) =>
          answer.correct === undefined && answer.percent === undefined,
      ),
    ).toBe(true)
    await page.getByTestId("host-pause-resume-btn").click()
    await expect(participant.locator(".parity")).toHaveAttribute(
      "data-paused",
      "true",
    )
    await expect(participant.locator("[data-choice-id]:enabled")).toHaveCount(0)
    const pausedClock = await participant.getByTestId("sdk-timer").innerText()
    await player.waitForTimeout(1150)
    expect(await participant.getByTestId("sdk-timer").innerText()).toBe(
      pausedClock,
    )
    await page.getByTestId("host-pause-resume-btn").click()
    await expect(participant.locator("[data-choice-id]:enabled")).toHaveCount(5)
    expect((await answerEffects(host)).length).toBe(effects.length)
    await participant.locator("[data-choice-id]").first().focus()
    await player.keyboard.press("Space")
    await expect(participant.locator(".parity")).toHaveAttribute(
      "data-phase",
      "voteLocked",
    )
    await finishQuestion(page, host)
    await expect(participant.locator(".parity")).toHaveAttribute(
      "data-phase",
      "personalResult",
    )
    await expect
      .poll(async () =>
        Number(
          await participant.getByTestId("sdk-personal-result").innerText(),
        ),
      )
      .toBeGreaterThan(0)
    await expect
      .poll(async () => (await snapshot(host)).revealStage)
      .toBe("correct")
    expect((await snapshot(host)).answers[0].correct).toBe(true)
    expect((await answerEffects(host)).length).toBe(effects.length)

    if (browserName === "chromium") {
      await page.screenshot({
        path: join(info.outputDir, "external-host-results.png"),
        caret: "initial",
      })
    }

    proof.checks.singleVoteScoringRevealPauseReducedMotionNoReplay = true
    save("multi-select-and-reconnect")
    host = await nextQuestion(page, "Choose the first two answers")
    await expect(host.locator(".parity")).toHaveAttribute(
      "data-phase",
      "voting",
    )
    await expect(host.locator(".parity")).toHaveAttribute(
      "data-entrance",
      "magnetic-flip",
    )
    participant = await runtime(player)
    await expect(participant.locator("[data-choice-id]:enabled")).toHaveCount(4)
    await participant.locator("[data-choice-id]").nth(0).click()
    await participant.locator("[data-choice-id]").nth(1).click()
    await participant.getByTestId("sdk-multi-submit").click()
    await expect(participant.locator(".parity")).toHaveAttribute(
      "data-phase",
      "voteLocked",
    )
    await display.reload()
    spectator = await runtime(display)
    expect(await answerEffects(spectator)).toHaveLength(0)
    await finishQuestion(page, host)
    await expect
      .poll(async () => (await snapshot(host)).revealStage)
      .toBe("correct")
    expect(
      (await snapshot(host)).answers.filter((answer) => answer.correct).length,
    ).toBe(2)
    proof.checks.multiVoteAndReconnect = true
    save("estimation")
    host = await nextQuestion(page, "Enter the number forty two")
    await expect(host.locator(".parity")).toHaveAttribute(
      "data-phase",
      "voting",
    )
    participant = await runtime(player)
    await expect(participant.getByTestId("sdk-estimation")).toBeEnabled()
    expect((await snapshot(host)).estimationResult).toBeUndefined()
    await participant.getByTestId("sdk-estimation").fill("42")
    await participant.getByTestId("sdk-estimation-submit").click()
    await expect(participant.locator(".parity")).toHaveAttribute(
      "data-phase",
      "voteLocked",
    )
    await finishQuestion(page, host)
    await expect
      .poll(async () => (await snapshot(host)).estimationResult?.target)
      .toBe(42)
    await expect
      .poll(async () =>
        Number(
          await participant.getByTestId("sdk-personal-result").innerText(),
        ),
      )
      .toBeGreaterThan(0)
    proof.checks.numericInputNativeScoring = true
    save("video-survey-and-media-geometry")
    host = await nextQuestion(page, "Choose a colour after the video")
    await expect(host.locator(".parity")).toHaveAttribute(
      "data-phase",
      "voting",
    )
    await expect(host.locator(".parity")).toHaveAttribute(
      "data-entrance",
      "snap-build",
    )
    expect((await snapshot(host)).media?.type).toBe("video")
    await expect(host.getByTestId("sdk-media-slot")).toBeVisible()
    await expect
      .poll(() =>
        page
          .locator("video")
          .evaluateAll((videos) =>
            videos.some(
              (video) =>
                (video as HTMLVideoElement).videoWidth > 0 &&
                video.getBoundingClientRect().width > 0,
            ),
          ),
      )
      .toBe(true)
    participant = await runtime(player)
    await participant.locator("[data-choice-id]").nth(1).click()
    await expect(participant.locator(".parity")).toHaveAttribute(
      "data-phase",
      "voteLocked",
    )
    await finishQuestion(page, host)
    await expect
      .poll(async () =>
        (await snapshot(host)).answers.some((answer) => answer.percent === 100),
      )
      .toBe(true)
    expect(
      (await snapshot(host)).answers.every(
        (answer) => answer.correct === undefined,
      ),
    ).toBe(true)
    proof.checks.videoAndSurvey = true
    save("authored-scenes")
    for (const title of [
      "External transition",
      "External Lottie",
      "External audio",
      "External answer recap",
      "External leaderboard",
      "External closing",
    ]) {
      host = await nextQuestion(page, title)
      expect((await snapshot(host)).cardTitle).toBe(title)

      if (title === "External answer recap") {
        expect(
          (await snapshot(host)).answerRecap?.items.length,
        ).toBeGreaterThan(0)
      }

      if (title === "External Lottie" || title === "External audio") {
        await expect(host.getByTestId("sdk-media-slot")).toBeVisible()
      }
    }
    proof.checks.authoredScenes = true
    expect(
      await host.locator("html").evaluate(() => {
        try {
          void window.parent.document.body

          return false
        } catch {
          return true
        }
      }),
    ).toBe(true)
    proof.checks.sandboxBoundaryRetained = true
    proof.pageErrors = errors
    proof.cspViolations = cspViolations
    expect(errors).toEqual([])
    expect(cspViolations).toEqual([])
    proof.passed = true
    save("passed")
  } finally {
    await playerContext.close()
    await displayContext.close()
    save(proof.passed ? "passed" : proof.phase)
  }
})
