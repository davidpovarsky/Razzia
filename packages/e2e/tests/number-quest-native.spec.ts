/* oxlint-disable no-await-in-loop -- Native game phases and saved revisions are sequential. */
import {
  test,
  expect,
  type Page,
  type FrameLocator,
  type BrowserContext,
  type APIRequestContext,
  type TestInfo,
} from "@playwright/test"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { getApplicationShowLibrary } from "../../../extensions/src/core/show-library/application-library"
import {
  parseBuilderDocument,
  type BuilderDocument,
} from "../../../extensions/src/components/theme-builder/document"
import type { ShowThemeDefinition } from "../../../extensions/src/core/show-themes/definition"
import {
  createNumberQuestCopy,
  digest,
  json,
} from "./helpers/number-quest-native-fixture"
import {
  openNativeThemeInspection,
  openInstalledGamePreviewControls,
  type NativeThemeInspectionManifest,
} from "./helpers/native-theme-inspection"

const THEME = "number-quest-original"
const VERSION = "1.2.0"
const POSTER_SHA =
  "dbb5ce4ec07beb3a7e0e7b3fd7b3db787b1c4b7f4892ae84e501779e73f8de1a"
const root = path.resolve(import.meta.dirname, "../../..")
const sha256 = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex")
type Scene =
  | "opening"
  | "lobby"
  | "round"
  | "question"
  | "results"
  | "leaderboard"
  | "closing"
  | "winner"

async function login(request: APIRequestContext) {
  return json<{ token: string; clientId: string }>(
    await request.post("/api/accounts/login", {
      data: {
        email: "parity-author@example.invalid",
        password: "External-parity-synthetic-only-2026",
      },
    }),
  )
}
async function runtime(page: Page): Promise<FrameLocator> {
  const modal = page.getByTestId("package-preview")
  const scope = (await modal.isVisible().catch(() => false)) ? modal : page
  const iframe = scope.locator('iframe[src*="/render?"]').first()
  await expect(iframe).toBeVisible()
  const frame = iframe.contentFrame()
  await expect(frame.locator(".nq-stage")).toBeVisible()
  await expect(frame.locator(".nq-stage")).toHaveAttribute(
    "data-number-quest-version",
    VERSION,
  )
  return frame
}
async function identity(frame: FrameLocator) {
  return frame.locator(".nq-stage").evaluate((node) =>
    JSON.stringify({
      scene: node.getAttribute("data-nq-scene"),
      title: node.querySelector("h1")?.textContent,
      progress: node.querySelector(".nq-progress")?.textContent,
    }),
  )
}
async function at(frame: FrameLocator, scene: Scene, title?: string) {
  const stage = frame.locator(".nq-stage")
  if ((await stage.getAttribute("data-nq-scene").catch(() => null)) !== scene)
    return false
  return (
    title === undefined ||
    (await stage
      .locator("h1")
      .first()
      .textContent()
      .catch(() => null)) === title
  )
}
async function advanceTo(page: Page, scene: Scene, title?: string) {
  const frame = await runtime(page)
  const next = page.getByTestId("host-next-screen-btn")
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (await at(frame, scene, title)) return frame
    const before = await identity(frame)
    await expect(next).toBeVisible()
    await expect(next).toBeEnabled()
    await next.click()
    await expect
      .poll(
        async () => {
          if (await at(frame, scene, title)) return true
          return (
            (await identity(frame).catch(() => before)) !== before &&
            (await next.isEnabled().catch(() => false))
          )
        },
        { timeout: 40_000 },
      )
      .toBe(true)
  }
  throw new Error(`Native host did not reach ${scene}: ${title ?? ""}`)
}
async function openTimeline(page: Page) {
  await expect(page.getByTestId("editor-workspace")).toBeVisible()
  const toggle = page.getByTestId("editor-panel-toggle-timeline")
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute("aria-expanded")) === "false"
  )
    await toggle.click()
  await expect(page.getByTestId("editor-timeline")).toBeVisible()
}
async function closePanel(page: Page, panel: "timeline" | "edit") {
  const close = page.getByTestId(`editor-panel-close-${panel}`)
  if (await close.isVisible()) await close.click()
}

type Geometry = {
  stage: { width: number; height: number; direction: string }
  images: Array<{
    width: number
    height: number
    naturalWidth: number
    naturalHeight: number
  }>
  issues: string[]
}
async function geometry(frame: FrameLocator): Promise<Geometry> {
  return frame.locator(".nq-stage").evaluate((stage) => {
    const box = stage.getBoundingClientRect()
    const issues: string[] = []
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect()
      return (
        rect.width > 2 &&
        rect.height > 2 &&
        getComputedStyle(element).visibility !== "hidden"
      )
    }
    for (const element of stage.querySelectorAll(
      "h1:not(.nq-opening-accessible-title),.nq-answer-content,.nq-answer-badge,.nq-answer-percent,.nq-verdict,.nq-winner-name,.nq-winning-score",
    )) {
      if (!visible(element)) continue
      const rect = element.getBoundingClientRect()
      const label = `${element.className}: ${(element.textContent ?? "").slice(0, 70)}`
      if (element.scrollWidth > element.clientWidth + 2)
        issues.push(`horizontal text overflow ${label}`)
      if (rect.left < box.left - 2 || rect.right > box.right + 2)
        issues.push(`outside stage width ${label}`)
      const style = getComputedStyle(element)
      if (
        ["hidden", "clip"].includes(style.overflowY) &&
        element.scrollHeight > element.clientHeight + 2
      )
        issues.push(`clipped text ${label}`)
    }
    for (const answer of stage.querySelectorAll(".nq-answer")) {
      const badge = answer
        .querySelector(".nq-answer-badge")
        ?.getBoundingClientRect()
      const content = answer
        .querySelector(".nq-answer-content")
        ?.getBoundingClientRect()
      const percent = answer
        .querySelector(".nq-answer-percent")
        ?.getBoundingClientRect()
      if (percent && content) {
        const width =
          Math.min(percent.right, content.right) -
          Math.max(percent.left, content.left)
        const height =
          Math.min(percent.bottom, content.bottom) -
          Math.max(percent.top, content.top)
        if (width > 2 && height > 2)
          issues.push("result percentage overlaps answer content")
      }
      if (badge && content) {
        const width =
          Math.min(badge.right, content.right) -
          Math.max(badge.left, content.left)
        const height =
          Math.min(badge.bottom, content.bottom) -
          Math.max(badge.top, content.top)
        if (width > 2 && height > 2)
          issues.push("answer number overlaps answer content")
      }
    }
    return {
      stage: {
        width: box.width,
        height: box.height,
        direction: getComputedStyle(stage).direction,
      },
      images: Array.from(
        stage.querySelectorAll<HTMLImageElement>("img.nq-original-poster"),
      ).map((image) => {
        const rect = image.getBoundingClientRect()
        return {
          width: rect.width,
          height: rect.height,
          naturalWidth: image.naturalWidth,
          naturalHeight: image.naturalHeight,
        }
      }),
      issues,
    }
  })
}

test("original Number Quest native install, publication, save/reopen and real game scenes", async ({
  page,
  context,
  request,
  browser,
  browserName,
}, info: TestInfo) => {
  const locale = info.project.metadata.nqLocale as "en" | "he"
  expect(["en", "he"]).toContain(locale)
  const archivePath = process.env.TADAZZ_NQ_PACKAGE ?? ""
  const expectedArchive = process.env.TADAZZ_NQ_PACKAGE_SHA256 ?? ""
  expect(expectedArchive).toMatch(/^[a-f0-9]{64}$/u)
  const archive = readFileSync(archivePath)
  expect(sha256(archive)).toBe(expectedArchive)
  const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
    timeout: 4000,
  }).trim()
  const packageSourceCommit = process.env.TADAZZ_NQ_PACKAGE_COMMIT ?? ""
  expect(packageSourceCommit).toMatch(/^[a-f0-9]{40}$/u)
  mkdirSync(info.outputDir, { recursive: true })
  const errors: string[] = []
  const csp: unknown[] = []
  const captures: Array<Record<string, unknown>> = []
  const issues: string[] = []
  const scenes = new Set<Scene>()
  const proof: Record<string, unknown> = {
    automatedJourneyPassed: false,
    independentVisualAcceptance: "pending image and video inspection",
    physicalDevice: false,
    environment: "isolated native QA with browser device emulation",
    sourceCommit,
    packageSourceCommit,
    packageSha256: expectedArchive,
    project: info.project.name,
    locale,
    browserName,
    viewport: info.project.use.viewport,
    sourceGame: "number-quest",
    expectedOriginalQuestionCount: 8,
    pageErrors: errors,
    cspViolations: csp,
    captures,
    geometryIssues: issues,
  }
  const save = (stage: string) => {
    proof.stage = stage
    proof.scenes = [...scenes]
    writeFileSync(
      path.join(info.outputDir, "number-quest-native-proof.json"),
      JSON.stringify(proof, null, 2) + "\n",
    )
  }
  const observe = async (tracked: BrowserContext) => {
    await tracked.exposeBinding("__nqReportCsp", (_source, report: unknown) =>
      csp.push(report),
    )
    await tracked.addInitScript(() => {
      window.addEventListener("securitypolicyviolation", (event) => {
        const report = (
          window as unknown as {
            __nqReportCsp: (value: unknown) => Promise<void>
          }
        ).__nqReportCsp
        void report({
          directive: event.effectiveDirective,
          blocked: event.blockedURI.replace(/\?.*$/u, ""),
          source: event.sourceFile.replace(/\?.*$/u, ""),
          line: event.lineNumber,
        })
      })
    })
    tracked.on("page", (opened) =>
      opened.on("pageerror", (error) => errors.push(error.message)),
    )
  }
  await observe(context)
  page.on("pageerror", (error) => errors.push(error.message))
  const capture = async (target: Page, name: string, scene?: Scene) => {
    const frame = await runtime(target)
    if (scene) {
      await expect(frame.locator(".nq-stage")).toHaveAttribute(
        "data-nq-scene",
        scene,
      )
      scenes.add(scene)
    }
    await frame.locator("html").evaluate(async () => {
      await document.fonts.ready
      await Promise.all(
        Array.from(document.images).map((image) =>
          image.decode().catch(() => undefined),
        ),
      )
    })
    const measurement = await geometry(frame)
    issues.push(...measurement.issues.map((issue) => `${name}: ${issue}`))
    const file = path.join(info.outputDir, `${name}.png`)
    // These options do not hide the caret, disable animations or inject screenshot CSS.
    // Any WebKit CSP capture regression remains recorded and fails, never waived.
    const bytes = await target.screenshot({
      path: file,
      caret: "initial",
      animations: "allow",
      fullPage: true,
      timeout: 20_000,
    })
    captures.push({
      name,
      scene,
      sha256: sha256(bytes),
      bytes: bytes.length,
      file: path.basename(file),
      geometry: measurement,
    })
    await info.attach(name, { path: file, contentType: "image/png" })
    save(name)
  }
  const platformCapture = async (target: Page, name: string) => {
    const file = path.join(info.outputDir, `${name}.png`)
    const bytes = await target.screenshot({
      path: file,
      caret: "initial",
      animations: "allow",
      fullPage: true,
    })
    captures.push({
      name,
      sha256: sha256(bytes),
      bytes: bytes.length,
      file: path.basename(file),
      surface: "native platform",
    })
    await info.attach(name, { path: file, contentType: "image/png" })
    save(name)
  }
  const assertOriginalCover = async (
    target: Page,
    defaultTitle = true,
    inspectedFrame?: FrameLocator,
  ) => {
    const frame = inspectedFrame ?? (await runtime(target))
    const poster = frame.locator(
      'img[data-number-quest-original-poster="true"]',
    )
    await expect(poster).toBeVisible()
    const src = await poster.getAttribute("src")
    expect(src).toMatch(/^data:image\/png;base64,/u)
    expect(sha256(Buffer.from(src!.split(",")[1], "base64"))).toBe(POSTER_SHA)
    const box = await poster.boundingBox()
    expect(box).toBeTruthy()
    expect(box!.width / box!.height).toBeCloseTo(16 / 9, 2)
    await expect(poster).toHaveCSS("object-fit", "contain")
    await expect(frame.locator(".nq-cover-title")).toHaveCount(0)
    if (defaultTitle)
      await expect(frame.locator(".nq-opening-accessible-title")).toHaveCount(1)
    proof.originalPosterSha256 = POSTER_SHA
  }
  const author = await login(context.request)
  const headers = { Authorization: `Bearer ${author.token}` }
  await context.addInitScript((token) => {
    if (window === window.top && location.origin === "http://127.0.0.1:3290")
      localStorage.setItem("token", token)
  }, author.token)
  let playerContext: BrowserContext | undefined
  let displayContext: BrowserContext | undefined
  try {
    save("native-upload-build")
    await page.goto("/studio/games?lng=en")
    await page.getByTestId("package-tools-toggle").click()
    await page.getByTestId("package-file-input").setInputFiles({
      name: "number-quest-original-1.2.0.tadazz",
      mimeType: "application/zip",
      buffer: archive,
    })
    const preflight = page.getByTestId("package-preflight")
    await expect(preflight).toContainText("Number Quest")
    await page
      .getByRole("button", { name: "Build preview", exact: true })
      .click()
    await expect(preflight).toContainText("Ready for preview", {
      timeout: 120_000,
    })
    const catalogue = await json<{
      packages: Array<{ package_id: string; version: string; upload: string }>
    }>(await request.get("/api/packages", { headers }))
    const installedPackage = catalogue.packages.find(
      (item) => item.package_id === THEME && item.version === VERSION,
    )
    expect(installedPackage).toBeDefined()
    const uploadPath = `/api/packages/uploads/${installedPackage!.upload}`
    const built = await json<{
      sourceDigest: string
      buildDigest: string
      manifest: NativeThemeInspectionManifest
    }>(await request.get(uploadPath, { headers }))
    expect(built.sourceDigest).toBe(expectedArchive)
    expect(built.buildDigest).toMatch(/^[a-f0-9]{64}$/u)
    proof.packageBuild = { uploadId: installedPackage!.upload, ...built }
    await preflight
      .getByRole("button", { name: "Preview", exact: true })
      .click()
    const preview = await openNativeThemeInspection({
      page,
      manifest: built.manifest,
      themeId: THEME,
    })
    await assertOriginalCover(page, false)
    await capture(page, "preinstall-original-opening", "opening")
    await preview.getByTestId("game-viewer-close").click()
    await page.getByTestId("package-install-selected").click()
    await expect(preflight).toContainText("Installed privately")
    const installed = await json<{ installedGames: string[] }>(
      await request.get(uploadPath, { headers }),
    )
    expect(installed.installedGames).toHaveLength(0)
    proof.themeOnlyPackage = true

    save("native-theme-gallery-and-publication")
    await page.goto("/studio/themes?lng=en")
    const tile = page
      .getByTestId("studio-theme-designs")
      .locator(
        `[data-theme-preview="${THEME}"][data-theme-version="${VERSION}"][data-theme-source="installed"]`,
      )
    await expect(tile).toBeVisible()
    await tile.scrollIntoViewIfNeeded()
    await expect
      .poll(() =>
        tile
          .locator("img")
          .evaluate((image) => (image as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0)
    const builderBase = `/api/themes/builder/${author.clientId}`
    const catalog = await json<{ definitions: ShowThemeDefinition[] }>(
      await request.get(`${builderBase}/catalog`, { headers }),
    )
    const definition = catalog.definitions.find(
      (item) => item.id === THEME && item.version === VERSION,
    )
    expect(definition).toBeDefined()
    expect(definition!.runtime?.buildDigest).toBe(built.buildDigest)
    const library = structuredClone(getApplicationShowLibrary())
    const documentId = `nq-native-${Date.now()}`
    const documentName = `Number Quest native ${documentId}`
    const ref = { id: THEME, version: VERSION }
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
          overrides: { answerEntrance: definition!.defaultAnswerEntrance },
        },
        scopes: [],
        editableElements: definition!.editableElements,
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
    await json(
      await request.put(documentPath, {
        headers,
        data: { expectedRevision: 0, document },
      }),
    )
    await page.goto("/studio/theme-builder?lng=en")
    await page
      .locator("select")
      .filter({ has: page.locator(`option[value="${documentId}"]`) })
      .selectOption(documentId)
    await expect(page.getByTestId("builder-editable-elements")).toContainText(
      "Tadazz brand",
    )
    const entrance = page.getByLabel("Answer entrance", { exact: true })
    const saveBuilderDraft = async (expectedEntrance: string) => {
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
      const saved = await json<{
        revision: number
        document: BuilderDocument
      }>(await request.get(documentPath, { headers }))
      expect(saved.document.content.selection.overrides.answerEntrance).toBe(
        expectedEntrance,
      )
      return saved
    }
    // Save the actual edit before restoring the original motion. Returning to
    // the saved value first makes the genuine builder correctly disable Save.
    await entrance.selectOption("snap-build")
    await expect(entrance).toHaveValue("snap-build")
    await saveBuilderDraft("snap-build")
    const originalEntrance = definition!.defaultAnswerEntrance ?? "cascade-drop"
    await entrance.selectOption(originalEntrance)
    await expect(entrance).toHaveValue(originalEntrance)
    const saved = await saveBuilderDraft(originalEntrance)
    await json(
      await request.post(`${documentPath}/publish`, {
        headers,
        data: {
          expectedRevision: saved.revision,
          expectedHeadRevision: 0,
          version: "1.0.0",
        },
      }),
    )
    const published = await json<{
      admission: { rendererBuildSha256: string }
      digest: string
    }>(await request.get(`${documentPath}/published/1.0.0`, { headers }))
    expect(published.admission.rendererBuildSha256).toBe(built.buildDigest)
    proof.publication = {
      documentId,
      digest: published.digest,
      rendererBuildSha256: published.admission.rendererBuildSha256,
      scope: "synthetic private QA workspace",
    }

    save("native-eight-question-copy")
    const copy = await createNumberQuestCopy(request, headers, locale)
    proof.copy = {
      quizId: copy.quizId,
      sourceQuizId: copy.sourceQuizId,
      sourceSha256: copy.sourceSha256,
      originalAuthoredSha256: copy.originalAuthoredSha256,
      originalQuestionCount: 8,
      addedSyntheticAnswerCounts: [2, 3, 5],
    }
    await page.goto(`/manager/quizz/${copy.quizId}?lng=en`)
    await openTimeline(page)
    await closePanel(page, "timeline")
    await page.getByTestId("studio-navigation-menu").click()
    await page.getByTestId("studio-tab-design").click()
    await page
      .getByTestId("show-theme-settings")
      .locator("details.ux-advanced-options > summary")
      .click()
    const publishedTheme = page.getByRole("combobox", {
      name: "Published theme",
      exact: true,
    })
    await publishedTheme.click()
    await page
      .getByRole("option", { name: `${documentName} · 1.0.0`, exact: true })
      .click()
    // The controlled selection updates only after native publication fetch,
    // identity validation and onSelect; save the completed selection.
    await expect(publishedTheme).toHaveText(`${documentName} · 1.0.0`)
    const saveResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "PUT" &&
        new URL(response.url()).pathname ===
          `/api/extensions/quizzes/${copy.quizId}`,
    )
    await page.getByTestId("editor-save-btn").click()
    expect((await saveResponse).ok()).toBe(true)
    await expect(page.getByTestId("editor-save-status")).toHaveText("Saved")
    await page.reload()
    await openTimeline(page)
    await page.getByTestId("editor-question-card-0").click()
    await closePanel(page, "timeline")
    const canvas = page
      .getByRole("region", { name: "Live preview", exact: true })
      .frameLocator("iframe")
    await expect(canvas.locator(".nq-stage")).toBeVisible()
    await expect(canvas.locator(".nq-question-title")).toHaveText(
      copy.originals[0].question,
    )
    const persisted = await json<{
      extras: {
        defaults: {
          showTheme: { id: string; version: string }
          showComposition: unknown
        }
      }
    }>(await request.get(`/api/extensions/quizzes/${copy.quizId}`, { headers }))
    expect(persisted.extras.defaults.showTheme).toMatchObject(ref)
    expect(persisted.extras.defaults.showComposition).toBeTruthy()
    proof.nativeSelectSaveReopen = true

    save("native-installed-full-game-preview")
    const installedPreview = await openInstalledGamePreviewControls({
      page,
      quizId: copy.quizId,
    })
    const installedFrame = installedPreview.frameLocator(
      'iframe[src*="/render?"]',
    )
    await expect(installedFrame.locator(".nq-stage")).toHaveAttribute(
      "data-nq-scene",
      "opening",
    )
    await assertOriginalCover(page, true, installedFrame)
    await platformCapture(page, "00-installed-full-game-preview")
    await installedPreview.getByTestId("game-viewer-close").click()
    await expect(installedPreview).not.toBeVisible()
    proof.nativeFullGamePreviewControls = true

    save("native-room-and-join")
    const room = await json<{ gameId: string; inviteCode: string }>(
      await request.post("/api/games", {
        headers,
        data: { quizzId: copy.quizId },
      }),
    )
    proof.roomId = room.gameId
    await json(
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
      }),
    )
    await json(
      await request.patch(`/api/games/${room.gameId}/roster/settings`, {
        headers,
        data: { allowUnregisteredPlayers: true },
      }),
    )
    const viewport = info.project.use.viewport ?? { width: 1920, height: 1080 }
    playerContext = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 390, height: 844 },
      locale: locale === "he" ? "he-IL" : "en-GB",
      isMobile: true,
      hasTouch: true,
      recordVideo: {
        dir: path.join(info.outputDir, "player-video"),
        size: { width: 390, height: 844 },
      },
    })
    displayContext = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport,
      locale: locale === "he" ? "he-IL" : "en-GB",
      isMobile: info.project.use.isMobile,
      hasTouch: info.project.use.hasTouch,
      recordVideo: {
        dir: path.join(info.outputDir, "display-video"),
        size: { width: 960, height: 720 },
      },
    })
    await observe(playerContext)
    await observe(displayContext)
    await page.goto(`/party/manager/${room.gameId}?lng=${locale}`)
    await page.getByTestId("platform-opening-start").click()
    await page.getByTestId("platform-opening-skip").click()
    const hostLobby = await runtime(page)
    await expect(hostLobby.locator(".nq-stage")).toHaveAttribute(
      "data-nq-scene",
      "lobby",
    )
    await expect(hostLobby.locator("[data-tadazz-join-code]")).toContainText(
      room.inviteCode,
    )
    await expect(hostLobby.locator(".nq-room-join svg")).toHaveCount(1)
    const player = await playerContext.newPage()
    await player.goto(`http://127.0.0.1:3290/game?lng=${locale}`)
    await player
      .getByRole("textbox", {
        name: locale === "he" ? "ספרה 1 בקוד המשחק" : "PIN digit 1",
        exact: true,
      })
      .click()
    await player.keyboard.type(room.inviteCode)
    await platformCapture(player, "00-join-room-code")
    await player
      .getByRole("button", {
        name: locale === "he" ? "הצטרפות למשחק" : "Join game",
        exact: true,
      })
      .click()
    const participantName =
      locale === "he" ? "משתתף בדיקה" : "Number Quest Player"
    await player
      .getByPlaceholder(locale === "he" ? "שם המשתמש שלכם" : "Username here")
      .fill(participantName)
    await platformCapture(player, "00-join-participant-name")
    await player
      .getByRole("button", {
        name: locale === "he" ? "שליחה" : "Submit",
        exact: true,
      })
      .click()
    await expect(page.getByTestId("host-connected-counter")).toHaveText(
      /1\s*\/\s*1/u,
    )
    await expect(hostLobby.locator(".nq-players")).toContainText(
      participantName,
    )
    const display = await displayContext.newPage()
    await display.goto(
      `http://127.0.0.1:3290/display/${room.gameId}?lng=${locale}`,
    )
    const lobby = await runtime(display)
    await expect(lobby.locator(".nq-stage")).toHaveAttribute(
      "dir",
      locale === "he" ? "rtl" : "ltr",
    )
    await capture(display, "01-lobby", "lobby")
    await capture(page, "01-host-roster", "lobby")
    await page
      .getByRole("button", {
        name: locale === "he" ? "התחלה" : "Start",
        exact: true,
      })
      .click()
    await expect((await runtime(display)).locator(".nq-stage")).toHaveAttribute(
      "data-nq-scene",
      "opening",
    )
    await assertOriginalCover(display)
    await capture(display, "02-original-cover-opening", "opening")
    await advanceTo(page, "opening", copy.words.customTitle)
    await assertOriginalCover(display, false)
    const customOpening = await runtime(display)
    await expect(
      customOpening.locator(".nq-opening-authored-title"),
    ).toHaveText(copy.words.customTitle)
    await expect(
      customOpening.locator(".nq-opening-authored-subtitle"),
    ).toHaveText(copy.words.subtitle)
    const originalCoverBox = await customOpening
      .locator(".nq-original-poster")
      .boundingBox()
    const authoredTitleBox = await customOpening
      .locator(".nq-opening-authored-title")
      .boundingBox()
    expect(authoredTitleBox!.y).toBeGreaterThanOrEqual(
      originalCoverBox!.y + originalCoverBox!.height,
    )
    await capture(display, "02-original-cover-with-authored-title", "opening")
    await advanceTo(page, "round", copy.words.round)
    await capture(display, "03-round", "round")

    const answerCounts = new Set<number>()
    const answerWidthStability: Array<{
      questionId: string
      role: string
      before: number[]
      after: number[]
    }> = []
    proof.answerWidthStability = answerWidthStability
    const contentWidths = (frame: FrameLocator) =>
      frame
        .locator(".nq-answer-content")
        .evaluateAll((elements) =>
          elements.map((element) => element.clientWidth),
        )
    for (const [index, question] of copy.questions.entries()) {
      save(`native-question-${index + 1}`)
      const host = await advanceTo(page, "question", question.question)
      await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
        "data-voting-open",
        "true",
        { timeout: 40_000 },
      )
      const participant = await runtime(player)
      await expect(participant.locator("button.nq-answer:enabled")).toHaveCount(
        question.answers.length,
      )
      await expect(host.locator(".nq-answers")).toHaveAttribute(
        "data-answer-count",
        String(question.answers.length),
      )
      const spectator = await runtime(display)
      await expect(spectator.locator(".nq-answer-content")).toHaveCount(
        question.answers.length,
      )
      const widthsBefore = {
        player: await contentWidths(participant),
        spectator: await contentWidths(spectator),
      }
      const firstForCount = !answerCounts.has(question.answers.length)
      if (firstForCount) {
        answerCounts.add(question.answers.length)
        await capture(
          display,
          `04-question-${question.answers.length}-answers`,
          "question",
        )
        await capture(
          player,
          `04-player-${question.answers.length}-answers`,
          "question",
        )
      }
      if (index === 0) {
        await page.getByTestId("host-pause-resume-btn").click()
        await expect(participant.locator(".nq-stage")).toHaveAttribute(
          "data-scene-paused",
          "true",
        )
        await expect(
          participant.locator("button.nq-answer:enabled"),
        ).toHaveCount(0)
        const paused = await participant.locator(".nq-timer").innerText()
        await player.waitForTimeout(1100)
        expect(await participant.locator(".nq-timer").innerText()).toBe(paused)
        await capture(display, "04-paused-timer", "question")
        await page.getByTestId("host-pause-resume-btn").click()
        await expect(
          participant.locator("button.nq-answer:enabled"),
        ).toHaveCount(question.answers.length)
      }
      const correctIndex =
        question.kind === "quiz" ? (question.correctAnswers?.[0] ?? 1) - 1 : 1
      await participant.locator("button.nq-answer").nth(correctIndex).click()
      await expect(participant.locator("button.nq-answer:enabled")).toHaveCount(
        0,
      )
      await page.getByTestId("host-end-timer-btn").click()
      await expect(host.locator(".nq-stage")).toHaveAttribute(
        "data-nq-scene",
        "results",
      )
      await expect
        .poll(() => host.locator(".nq-answer-percent").allTextContents())
        .toContainEqual(expect.stringMatching(/100/u))
      if (question.kind === "quiz") {
        await expect(
          host.locator('[data-nq-verdict="correct-answer"]'),
        ).toHaveCount(1)
        await expect(
          host.locator('[data-nq-verdict="audience-favorite"]'),
        ).toHaveCount(0)
      } else {
        await expect(
          host.locator('[data-nq-verdict="correct-answer"]'),
        ).toHaveCount(0)
        await expect(
          host.locator('[data-nq-verdict="audience-favorite"]'),
        ).toHaveCount(1)
        await expect(
          host.locator('[data-nq-verdict="audience-favorite"]'),
        ).toContainText(locale === "he" ? "בחירת הקהל" : "Audience favourite")
      }
      await expect(participant.locator(".nq-stage")).toHaveAttribute(
        "data-nq-scene",
        "results",
      )
      await expect(spectator.locator(".nq-stage")).toHaveAttribute(
        "data-nq-scene",
        "results",
      )
      for (const [role, frame] of [
        ["player", participant],
        ["spectator", spectator],
      ] as const) {
        const before = widthsBefore[role]
        const after = await contentWidths(frame)
        expect(after).toHaveLength(before.length)
        for (const [answerIndex, width] of before.entries()) {
          expect(
            Math.abs(after[answerIndex] - width),
            `${role} answer ${answerIndex + 1} lost width at reveal`,
          ).toBeLessThanOrEqual(2)
        }
        answerWidthStability.push({
          questionId: question.key,
          role,
          before,
          after,
        })
      }
      if (firstForCount) {
        await capture(
          display,
          `05-results-${question.answers.length}-answers`,
          "results",
        )
        await capture(
          player,
          `05-player-results-${question.answers.length}-answers`,
          "results",
        )
      }
      if (question.kind === "survey") proof.nativeSurveyResult = true
    }
    expect([...answerCounts].sort()).toEqual([2, 3, 4, 5])
    proof.answerCounts = [...answerCounts].sort()
    await advanceTo(page, "leaderboard", copy.words.leaders)
    const leaders = await runtime(display)
    await expect(leaders.locator(".nq-leaderboard")).toContainText(
      participantName,
    )
    await capture(display, "06-leaderboard", "leaderboard")
    await advanceTo(page, "closing", copy.words.closing)
    await capture(display, "07-authored-closing", "closing")
    await advanceTo(page, "winner")
    const winner = await runtime(display)
    await expect(winner.locator(".nq-winner-name")).toContainText(
      participantName,
    )
    await expect(winner.locator(".nq-winning-score")).toHaveText(/\d/u)
    await capture(display, "08-authoritative-winner", "winner")
    expect([...scenes].sort()).toEqual(
      [
        "opening",
        "lobby",
        "round",
        "question",
        "results",
        "leaderboard",
        "closing",
        "winner",
      ].sort(),
    )
    const sourceNow = await json(
      await request.get(`/api/quizz/${copy.sourceQuizId}`, { headers }),
    )
    expect(digest(sourceNow)).toBe(copy.sourceSha256)
    const savedQuiz = await json<{ questions: typeof copy.originalQuestions }>(
      await request.get(`/api/quizz/${copy.quizId}`, { headers }),
    )
    for (const original of copy.originalQuestions)
      expect(
        savedQuiz.questions.find(
          (question) => question.question === original.question,
        ),
      ).toEqual(original)
    proof.originalEightQuestionsUnchanged = true
    proof.timerPauseAndNativeVote = true
    expect(errors).toEqual([])
    expect(csp).toEqual([])
    expect(issues).toEqual([])
    proof.automatedJourneyPassed = true
    save("awaiting-independent-visual-review")
  } finally {
    await playerContext?.close()
    await displayContext?.close()
    save(String(proof.stage ?? "failed-before-stage"))
  }
})
