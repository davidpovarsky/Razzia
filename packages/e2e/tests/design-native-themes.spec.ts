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
import { digest, json } from "./helpers/number-quest-native-fixture"
import {
  openNativeThemeInspection,
  openInstalledGamePreviewControls,
  type NativeThemeInspectionManifest,
} from "./helpers/native-theme-inspection"

import { nativeThemeProfile } from "./helpers/design-native-theme-profiles"
import {
  createNativeThemeCopy,
  nativeThemeJourney,
  type NativeThemeScene as Scene,
} from "./helpers/design-native-themes"

// Native lifecycle adapted from the unchanged Number Quest harness at
// 398e0ae1806e288672bb1bbad952c3813a060043. No server fixtures or SDK events are
// substituted; every phase is reached through the original platform controls.
const root = path.resolve(import.meta.dirname, "../../..")
const sha256 = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex")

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

test("original travel and staff themes: native install, publication, save/reopen and real game scenes", async ({
  page,
  context,
  request,
  browser,
  browserName,
}, info: TestInfo) => {
  const profile = nativeThemeProfile(String(info.project.metadata.designTheme))
  const { ui, runtime, advanceTo, geometry, originalCover, settledLiveYear } =
    nativeThemeJourney(profile)
  const THEME = profile.id
  const VERSION = profile.version
  const locale = info.project.metadata.designLocale as "en" | "he"
  expect(["en", "he"]).toContain(locale)
  const archivePath = process.env.TADAZZ_DESIGN_PACKAGE ?? ""
  const expectedArchive = process.env.TADAZZ_DESIGN_PACKAGE_SHA256 ?? ""
  expect(expectedArchive).toBe(profile.packageArchiveSha256)
  const archive = readFileSync(archivePath)
  expect(sha256(archive)).toBe(expectedArchive)
  const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
    timeout: 4000,
  }).trim()
  const packageSourceCommit = process.env.TADAZZ_DESIGN_PACKAGE_COMMIT ?? ""
  expect(packageSourceCommit).toBe(profile.packageSourceCommit)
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
    theme: profile.id,
    themeVersion: profile.version,
    themeImplementationCommit: profile.implementationCommit,
    originalJourneySource: "398e0ae1806e288672bb1bbad952c3813a060043",
    motionPreference: info.project.use.reducedMotion,
    originalArtworkSha256: profile.originalSourceSha256,
    posterSha256: profile.poster.sha256,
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
      path.join(info.outputDir, "design-native-theme-proof.json"),
      JSON.stringify(proof, null, 2) + "\n",
    )
  }
  const observe = async (tracked: BrowserContext) => {
    await tracked.exposeBinding(
      "__designNativeReportCsp",
      (_source, report: unknown) => csp.push(report),
    )
    await tracked.addInitScript(() => {
      window.addEventListener("securitypolicyviolation", (event) => {
        const report = (
          window as unknown as {
            __designNativeReportCsp: (value: unknown) => Promise<void>
          }
        ).__designNativeReportCsp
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
  const capture = async (
    target: Page,
    name: string,
    scene?: Scene,
    previewFrame?: FrameLocator,
  ) => {
    const frame = previewFrame ?? (await runtime(target))
    if (scene) {
      await expect(frame.locator(ui.stage)).toHaveAttribute(
        ui.sceneAttribute,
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
  const coverChecks: Array<Record<string, unknown>> = []
  proof.originalCoverChecks = coverChecks
  const assertOriginalCover = async (
    target: Page,
    expectedTitle?: string,
    previewFrame?: FrameLocator,
  ) => {
    const observed = await originalCover(target, expectedTitle, previewFrame)
    coverChecks.push({ route: new URL(target.url()).pathname, ...observed })
  }
  const author = await login(context.request)
  const headers = { Authorization: `Bearer ${author.token}` }
  // Reject a reused installed package store before any UI upload or build.
  // Each serial matrix cell requires its own fresh native config/store.
  const initialCatalogue = await json<{ packages: unknown[] }>(
    await request.get("/api/packages", { headers }),
  )
  expect(
    initialCatalogue.packages,
    "fresh native package store required",
  ).toHaveLength(0)
  proof.freshNativePackageStore = true
  await context.addInitScript((token) => {
    if (window === window.top && location.origin === "http://127.0.0.1:3290")
      localStorage.setItem("token", token)
  }, author.token)
  let playerContext: BrowserContext | undefined
  let displayContext: BrowserContext | undefined
  const recordedPages: Array<{ role: string; page: Page }> = []
  try {
    save("native-upload-build")
    await page.goto("/studio/games?lng=en")
    await page.getByTestId("package-tools-toggle").click()
    await page.getByTestId("package-file-input").setInputFiles({
      name: THEME + "-" + VERSION + ".tadazz",
      mimeType: "application/zip",
      buffer: archive,
    })
    const preflight = page.getByTestId("package-preflight")
    await expect(preflight).toContainText(profile.preflightName)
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
    await assertOriginalCover(page)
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
    const documentId = `${profile.key}-native-${Date.now()}`
    const documentName = profile.name + " native " + documentId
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
    const alternateEntrance =
      definition!.defaultAnswerEntrance === "snap-build"
        ? "cascade-drop"
        : "snap-build"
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
    // Persist the actual edit before restoring the original entrance. Restoring
    // it first returns to the saved digest and correctly disables native Save.
    await entrance.selectOption(alternateEntrance)
    await expect(entrance).toHaveValue(alternateEntrance)
    await saveBuilderDraft(alternateEntrance)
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
    const {
      fixture: copy,
      expectedWords,
      adaptationEvidence,
    } = await createNativeThemeCopy(request, headers, locale, profile)
    proof.qaOpeningAdaptation = adaptationEvidence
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
    // Native publication fetch and identity validation precede the controlled
    // selection update; wait for that update before saving the actual game.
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
    await expect(canvas.locator(ui.stage)).toBeVisible()
    await expect(canvas.locator(ui.questionTitle)).toHaveText(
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
    await expect(installedFrame.locator(ui.stage)).toHaveAttribute(
      profile.versionAttribute,
      VERSION,
    )
    await expect(installedFrame.locator(ui.stage)).toHaveAttribute(
      ui.sceneAttribute,
      "opening",
    )
    await assertOriginalCover(page, expectedWords.title, installedFrame)
    await capture(
      page,
      "installed-full-game-opening",
      "opening",
      installedFrame,
    )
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
    const playerViewport =
      info.project.metadata.device === "phone-landscape"
        ? { width: 844, height: 390 }
        : { width: 390, height: 844 }
    proof.playerViewport = playerViewport
    playerContext = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: playerViewport,
      reducedMotion: info.project.use.reducedMotion,
      locale: locale === "he" ? "he-IL" : "en-GB",
      isMobile: true,
      hasTouch: true,
      recordVideo: {
        dir: path.join(info.outputDir, "player-video"),
        size: playerViewport,
      },
    })
    displayContext = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport,
      reducedMotion: info.project.use.reducedMotion,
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
    await expect(hostLobby.locator(ui.stage)).toHaveAttribute(
      ui.sceneAttribute,
      "lobby",
    )
    await expect(hostLobby.locator("[data-tadazz-join-code]")).toContainText(
      room.inviteCode,
    )
    await expect(hostLobby.locator(ui.roomJoin + " svg")).toHaveCount(1)
    const player = await playerContext.newPage()
    recordedPages.push({ role: "player", page: player })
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
      locale === "he" ? "משתתף בדיקה" : profile.name + " Player"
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
    await expect(hostLobby.locator(ui.players)).toContainText(participantName)
    const display = await displayContext.newPage()
    recordedPages.push({ role: "display", page: display })
    await display.goto(
      `http://127.0.0.1:3290/display/${room.gameId}?lng=${locale}`,
    )
    const lobby = await runtime(display)
    await expect(lobby.locator(ui.stage)).toHaveAttribute(
      "dir",
      locale === "he" ? "rtl" : "ltr",
    )
    if (info.project.use.reducedMotion === "reduce") {
      await expect(lobby.locator(ui.stage)).toHaveAttribute(
        "data-reduced-motion",
        "true",
      )
    }
    await capture(display, "01-lobby", "lobby")
    await capture(page, "01-host-roster", "lobby")
    await page
      .getByRole("button", {
        name: locale === "he" ? "התחלה" : "Start",
        exact: true,
      })
      .click()
    await expect((await runtime(display)).locator(ui.stage)).toHaveAttribute(
      ui.sceneAttribute,
      "opening",
    )
    await assertOriginalCover(display, expectedWords.title)
    await capture(display, "02-original-cover-opening", "opening")
    if (profile.key === "time-travellers") {
      proof.liveYearCounter = await settledLiveYear(display)
      await capture(display, "02-original-counter-settled", "opening")
    }
    await advanceTo(page, "opening", expectedWords.customTitle)
    await assertOriginalCover(display, expectedWords.customTitle)
    const customOpening = await runtime(display)
    await expect(customOpening.locator(profile.titleSelector)).toHaveText(
      expectedWords.customTitle,
    )
    await expect(customOpening.locator(profile.subtitleSelector)).toHaveText(
      expectedWords.subtitle,
    )
    const originalCoverBox = await customOpening
      .locator(profile.poster.selector)
      .boundingBox()
    const authoredTitleBox = await customOpening
      .locator(profile.titleSelector)
      .boundingBox()
    expect(authoredTitleBox!.y).toBeGreaterThanOrEqual(
      originalCoverBox!.y + originalCoverBox!.height,
    )
    await capture(display, "02-original-cover-with-authored-title", "opening")
    await advanceTo(page, "round", expectedWords.round)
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
        .locator(ui.answerContent)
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
      await expect(participant.locator(ui.enabledAnswer)).toHaveCount(
        question.answers.length,
      )
      await expect(host.locator(ui.answers)).toHaveAttribute(
        "data-answer-count",
        String(question.answers.length),
      )
      const spectator = await runtime(display)
      await expect(spectator.locator(ui.answerContent)).toHaveCount(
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
        await expect(participant.locator(ui.stage)).toHaveAttribute(
          "data-scene-paused",
          "true",
        )
        await expect(participant.locator(ui.enabledAnswer)).toHaveCount(0)
        const paused = await participant.locator(ui.timer).innerText()
        await player.waitForTimeout(1100)
        expect(await participant.locator(ui.timer).innerText()).toBe(paused)
        await capture(display, "04-paused-timer", "question")
        await page.getByTestId("host-pause-resume-btn").click()
        await expect(participant.locator(ui.enabledAnswer)).toHaveCount(
          question.answers.length,
        )
      }
      const correctIndex =
        question.kind === "quiz" ? (question.correctAnswers?.[0] ?? 1) - 1 : 1
      await participant.locator(ui.answerButton).nth(correctIndex).click()
      await expect(participant.locator(ui.enabledAnswer)).toHaveCount(0)
      await page.getByTestId("host-end-timer-btn").click()
      await expect(host.locator(ui.stage)).toHaveAttribute(
        ui.sceneAttribute,
        "results",
      )
      await expect
        .poll(() => host.locator(ui.answerPercent).allTextContents())
        .toContainEqual(expect.stringMatching(/100/u))
      if (question.kind === "quiz") {
        await expect(host.locator(profile.correctSelector)).toHaveCount(1)
        await expect(host.locator(profile.favouriteSelector)).toHaveCount(0)
      } else {
        await expect(host.locator(profile.correctSelector)).toHaveCount(0)
        await expect(host.locator(profile.favouriteSelector)).toHaveCount(1)
        await expect(host.locator(profile.favouriteSelector)).toContainText(
          locale === "he" ? "בחירת הקהל" : "Audience favourite",
        )
      }
      await expect(participant.locator(ui.stage)).toHaveAttribute(
        ui.sceneAttribute,
        "results",
      )
      await expect(spectator.locator(ui.stage)).toHaveAttribute(
        ui.sceneAttribute,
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
    await advanceTo(page, "leaderboard", expectedWords.leaders)
    const leaders = await runtime(display)
    await expect(leaders.locator(ui.leaderboard)).toContainText(participantName)
    await capture(display, "06-leaderboard", "leaderboard")
    await advanceTo(page, "closing", expectedWords.closing)
    await capture(display, "07-authored-closing", "closing")
    await advanceTo(page, "winner")
    const winner = await runtime(display)
    await expect(winner.locator(ui.winnerName)).toContainText(participantName)
    await expect(winner.locator(ui.winningScore)).toHaveText(/\d/u)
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
    const authoredState = await json<{ authoredShowJson: string }>(
      await request.get("/api/extensions/studio-games/" + copy.quizId, {
        headers,
      }),
    )
    const authoredCards = JSON.parse(authoredState.authoredShowJson)
      .cards as Array<{ key: string }>
    const authoredByKey = new Map(authoredCards.map((card) => [card.key, card]))
    expect(
      digest(copy.originals.map((card) => authoredByKey.get(card.key))),
    ).toBe(copy.originalAuthoredSha256)
    proof.originalEightQuestionsUnchanged = true
    proof.timerPauseAndNativeVote = true
    expect(errors).toEqual([])
    expect(csp).toEqual([])
    expect(issues).toEqual([])
    proof.automatedJourneyPassed = true
    proof.imageAnswerCoverage = copy.questions.some((question) =>
      question.answers.some(
        (answer) => answer.display === "image" || answer.display === "both",
      ),
    )
    save("awaiting-independent-visual-review")
  } finally {
    await playerContext?.close()
    await displayContext?.close()
    const videos: Array<Record<string, unknown>> = []
    for (const recorded of recordedPages) {
      const video = recorded.page.video()
      if (!video) {
        errors.push("Missing native motion recording for " + recorded.role)
        proof.automatedJourneyPassed = false
        continue
      }
      const file = await video.path()
      const bytes = readFileSync(file)
      videos.push({
        role: recorded.role,
        file: path.relative(info.outputDir, file),
        sha256: sha256(bytes),
        bytes: bytes.length,
      })
    }
    proof.videos = videos
    proof.hostVideo = "Retained by Playwright when its base context closes"
    save(String(proof.stage ?? "failed-before-stage"))
    expect(videos.length).toBe(recordedPages.length)
  }
})
