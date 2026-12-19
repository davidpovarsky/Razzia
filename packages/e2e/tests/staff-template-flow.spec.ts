import { expect, test } from "@playwright/test"
import { join } from "node:path"
import { z } from "zod"
import { compileFullShowPreviewTimeline } from "../../../extensions/src/core/show-library/full-show-preview-timeline"
import { loginPackageAccount } from "../utils/package-auth"
import {
  expectImagesDecoded,
  expectOriginalQuestions,
  expectOriginalScenes,
  observeStaffJourney,
  originalStaffShow,
  parsePreview,
  readInstalledState,
  readStaffAdmission,
  receiptSchema,
  seekChapter,
  sha256,
} from "../utils/staff-template-acceptance"

const root = join(import.meta.dirname, "../../..")
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=",
  "base64",
)
const scenarios = {
  chromium: {
    locale: "en",
    direction: "ltr",
    title: "Make Staff Party your own",
    review: "Review template",
    again: "Review template again",
    build: "Build preview",
    preview: "Preview",
    ready: "Ready for preview",
    pause: "Pause",
    resume: "Resume",
    chapters: "Chapters",
    installed: "Installed privately",
    remove: "Delete",
    modes: ["Text only", "Photo only", "Photo + text"],
    caption: "Coffee for the entire staff",
    alt: "A coffee maker",
    mediaLibrary: "Media library",
    mediaSearch: "Search media...",
    details:
      "Includes 16 complete questions and 18 school-specific questions to personalize.",
    media:
      "Four questions need your own approved photos or handwriting images.",
    editedTitle:
      "Our school team — a celebration of the people behind every school day",
  },
  webkit: {
    locale: "he",
    direction: "rtl",
    title: "מתאימים את Staff Party לצוות שלכם",
    review: "בדיקת התבנית",
    again: "בדיקת התבנית מחדש",
    build: "הכנת תצוגה מקדימה",
    preview: "תצוגה מקדימה",
    ready: "מוכן לתצוגה מקדימה",
    pause: "השהיה",
    resume: "המשך",
    chapters: "שלבים",
    installed: "מותקן באופן פרטי",
    remove: "מחיקה",
    modes: ["טקסט בלבד", "תמונה בלבד", "תמונה וטקסט"],
    caption: "קפה לכל הצוות",
    alt: "מכונת קפה",
    mediaLibrary: "ספריית המדיה",
    mediaSearch: "חיפוש מדיה…",
    details: "כולל 16 שאלות מוכנות ו־18 שאלות על בית הספר להתאמה אישית.",
    media: "ארבע שאלות דורשות תמונות או צילומי כתב יד משלכם ובאישורכם.",
    editedTitle: "הצוות שלנו — חוגגים יחד את האנשים שמאחורי כל יום בבית הספר",
  },
}

test("Staff template: real review, cancellation, native build, private install and saved opening title and mixed answer photos", async ({
  page,
  request,
  browserName,
}, info) => {
  if (browserName !== "chromium" && browserName !== "webkit") {
    throw new Error(
      "This Staff gate has only the two original fixture-account identities",
    )
  }

  const copy = scenarios[browserName]
  const binding = readStaffAdmission(root)
  const original = originalStaffShow(root, binding)
  const journal = await observeStaffJourney(page, info)
  let completed = false

  try {
    journal.note({
      productCommit: binding.productCommit,
      executionCommit: binding.runtime.executionCommit,
      archiveSha256: binding.archive.sha256,
      originalQuestions: 34,
      originalCards: 43,
      viewport: page.viewportSize(),
      locale: copy.locale,
    })
    const author = await loginPackageAccount(page.request, browserName)
    const stranger = await loginPackageAccount(request, browserName, "stranger")
    journal.secret(author.token)
    journal.secret(stranger.token)
    const headers = { Authorization: `Bearer ${author.token}` }
    await page.addInitScript((token) => {
      if (
        window === window.top &&
        window.location.origin === "http://127.0.0.1:3190"
      ) {
        localStorage.setItem("token", token)
      }
    }, author.token)

    journal.step("entry-original-cover")
    const coverResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === binding.cover.url &&
        response.request().method() === "GET",
    )
    await page.goto(`/studio/create?template=staff-party&lng=${copy.locale}`)
    const entry = page.getByTestId("staff-template-entry")
    const load = page.getByTestId("staff-template-load")
    await expect(entry).toHaveAttribute("dir", copy.direction)
    await expect(
      entry.getByRole("heading", { name: copy.title, exact: true }),
    ).toBeVisible()
    await expect(entry).toContainText(copy.details)
    await expect(entry).toContainText(copy.media)
    await expect(load).toHaveText(copy.review)
    await expect(load).toBeEnabled()
    const cover = entry.locator(
      '[data-catalogue-cover="staff-party"] img.catalogue-cover-art',
    )
    await expect(cover).toHaveCount(1)
    await cover.scrollIntoViewIfNeeded()
    await expectImagesDecoded(cover)
    const coverHttp = await coverResponse
    expect(coverHttp.ok()).toBe(true)
    const coverBytes = await coverHttp.body()
    expect(coverBytes.length).toBe(binding.cover.bytes)
    expect(sha256(coverBytes)).toBe(binding.cover.sha256)
    await journal.screenshot("01-entry.png")

    // Both uploads originate in the actual template button, never setInputFiles.
    let uploadsObserved = 0
    let archiveGetsObserved = 0
    const countRequest = (url: string, method: string) => {
      const path = new URL(url).pathname

      if (path === "/api/packages/uploads" && method === "POST") {
        uploadsObserved += 1
      }

      if (path === binding.archive.url && method === "GET") {
        archiveGetsObserved += 1
      }
    }
    page.on("request", (event) => countRequest(event.url(), event.method()))
    const reviewTemplate = async () => {
      const archivePromise = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === binding.archive.url &&
          response.request().method() === "GET",
      )
      const preflightPromise = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/packages/preflight" &&
          response.request().method() === "POST",
      )
      const uploadPromise = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/packages/uploads" &&
          response.request().method() === "POST",
      )
      await load.click()
      const [archive, preflightHttp, uploadHttp] = await Promise.all([
        archivePromise,
        preflightPromise,
        uploadPromise,
      ])
      expect(archive.ok()).toBe(true)
      expect(preflightHttp.ok(), await preflightHttp.text()).toBe(true)
      expect(uploadHttp.ok(), await uploadHttp.text()).toBe(true)
      const bytes = await archive.body()
      expect(bytes.length).toBe(binding.archive.bytes)
      expect(sha256(bytes)).toBe(binding.archive.sha256)
      expect(preflightHttp.request().postDataBuffer()).toEqual(bytes)
      expect(uploadHttp.request().postDataBuffer()).toEqual(bytes)
      const receipt = receiptSchema.parse(await uploadHttp.json())
      expect(receipt.sourceDigest).toBe(binding.archive.sha256)
      expect(receipt.phase).toBe("validated")
      expect(receipt.buildDigest).toBeNull()
      expect(receipt.installedGames).toEqual([])
      expect(
        receipt.manifest.contents.map(({ id, kind }) => ({ id, kind })),
      ).toEqual([
        { id: "staff-party", kind: "game" },
        { id: "staff-party-original", kind: "sandboxed-react-theme" },
      ])
      expect(receipt.manifest.contents.every((content) => !content.demo)).toBe(
        true,
      )
      expect(receipt.manifest.contents.at(0)?.themeRef).toBe(
        "staff-party-original@1.1.0",
      )
      await expect(load).toBeEnabled()
      await expect(load).toHaveText(copy.again)
      await expect(page.locator(".site-package-tools")).toBeFocused()

      return receipt
    }

    journal.step("first-preflight-and-file-consumption")
    const first = await reviewTemplate()
    const manager = page.getByTestId("package-manager")
    const managerHandle = await manager.elementHandle()

    expect(managerHandle, "The real PackageManager did not mount").toBeTruthy()

    const preflight = page.getByTestId("package-preflight")
    await expect(preflight).toContainText("Staff Party")
    await expect(preflight.getByRole("checkbox")).toHaveCount(2)
    await expect(preflight.getByRole("checkbox").nth(0)).toBeChecked()
    await expect(preflight.getByRole("checkbox").nth(1)).toBeChecked()
    await expect(page.getByTestId("package-install-selected")).toBeDisabled()
    await journal.screenshot("02-real-preflight.png")

    journal.step("cancel-and-review-again")
    const cancelResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/packages/uploads/${first.uploadId}` &&
        response.request().method() === "DELETE",
    )
    await preflight
      .getByRole("button", { name: copy.remove, exact: true })
      .click()
    expect((await cancelResponse).ok()).toBe(true)
    await expect(preflight).toHaveCount(0)
    await expect(manager).toBeVisible()
    expect(
      await manager.evaluate(
        (element, retained) => element === retained,
        managerHandle,
      ),
    ).toBe(true)
    await expect(load).toBeEnabled()
    const draft = await reviewTemplate()
    expect(draft.uploadId).not.toBe(first.uploadId)
    expect(draft.sourceDigest).toBe(first.sourceDigest)
    expect(uploadsObserved).toBe(2)
    expect(archiveGetsObserved).toBe(2)
    expect(
      await manager.evaluate(
        (element, retained) => element === retained,
        managerHandle,
      ),
    ).toBe(true)
    await expect(preflight.getByRole("checkbox")).toHaveCount(2)
    await expect(preflight.getByRole("checkbox").nth(0)).toBeChecked()
    await expect(preflight.getByRole("checkbox").nth(1)).toBeChecked()

    journal.step("real-canonical-build")
    const uploadPath = `/api/packages/uploads/${draft.uploadId}`
    const buildResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `${uploadPath}/build` &&
        response.request().method() === "POST",
    )
    await preflight
      .getByRole("button", { name: copy.build, exact: true })
      .click()
    expect((await buildResponse).ok()).toBe(true)
    await expect(preflight).toContainText(copy.ready, { timeout: 120_000 })
    const receiptHttp = await request.get(uploadPath, { headers })
    expect(receiptHttp.ok(), await receiptHttp.text()).toBe(true)
    const ready = receiptSchema.parse(await receiptHttp.json())
    expect(ready.phase).toBe("preview-ready")
    expect(ready.sourceDigest).toBe(draft.sourceDigest)
    expect(ready.reviewed).toBe(false)
    expect(ready.buildDigest).toMatch(/^[a-f0-9]{64}$/u)
    const foreign = await request.get(uploadPath, {
      headers: { Authorization: `Bearer ${stranger.token}` },
    })
    expect(foreign.status()).toBe(404)
    journal.note({
      uploadId: ready.uploadId,
      sourceDigest: ready.sourceDigest,
      buildDigest: ready.buildDigest,
      revision: ready.revision,
      privateBoundary: { foreignReceiptStatus: foreign.status() },
    })

    journal.step("real-native-preview")
    const previewResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `${uploadPath}/games/staff-party/preview` &&
        response.request().method() === "GET",
    )
    await preflight
      .getByRole("button", { name: copy.preview, exact: true })
      .click()
    const previewHttp = await previewResponse
    expect(previewHttp.ok(), await previewHttp.text()).toBe(true)
    const { show, context } = parsePreview(await previewHttp.json())
    expect(context.uploadId).toBe(ready.uploadId)
    expect(context.sourceDigest).toBe(ready.sourceDigest)
    expect(context.buildDigest).toBe(ready.buildDigest)
    expectOriginalQuestions(show, original, true)
    expectOriginalScenes(show, original)
    const theme = context.definitions.find(
      (definition) =>
        definition.id === "staff-party-original" &&
        definition.version === "1.1.0",
    )
    expect(theme?.kind).toBe("sandboxed-react")
    const runtimeUrl = context.runtimeUrls["staff-party-original"]

    if (!runtimeUrl) {
      throw new Error("The genuine Staff runtime URL is missing")
    }

    expect(new URL(runtimeUrl).origin).toBe("https://localhost:3192")
    expect(new URL(runtimeUrl).origin).not.toBe(new URL(page.url()).origin)
    const preview = page.getByTestId("package-preview")
    await expect(preview).toHaveAttribute(
      "data-package-preview-kind",
      "full-game",
    )
    const playback = preview.getByTestId("game-preview-play-pause")
    await expect(playback).toBeVisible()
    const pauseLabel = await playback.getAttribute("aria-label")
    journal.note({ initialPlaybackLabel: pauseLabel })

    // Assert the actual localized control vocabulary; no clock/state injection.
    if (pauseLabel === copy.pause) {
      await playback.click()
    }

    await expect(playback).toHaveAttribute("aria-label", copy.resume)
    const chapters = compileFullShowPreviewTimeline(show)
    const questionIndex = show.cards.findIndex(
      (card) => card.kind === "quiz" || card.kind === "survey",
    )
    const question = show.cards.at(questionIndex)

    if (!question || (question.kind !== "quiz" && question.kind !== "survey")) {
      throw new Error("Staff original first question is missing")
    }

    const votingIndex = chapters.findIndex(
      (chapter) =>
        chapter.cardIndex === questionIndex && chapter.phase === "voting",
    )
    const resultsIndex = chapters.findIndex(
      (chapter) =>
        chapter.cardIndex === questionIndex && chapter.phase === "results",
    )
    const slider = preview.getByRole("slider", {
      name: copy.chapters,
      exact: true,
    })
    await seekChapter(slider, votingIndex)
    const runtime = preview.frameLocator("iframe")
    await expect(
      runtime.locator('[data-staff-party-version="1.1.0"]'),
    ).toBeVisible()
    await expect(
      runtime.locator('[data-staff-party-scene="question"]'),
    ).toBeVisible()
    await expect(runtime.locator(".sp-question-title")).toHaveText(
      question.question,
    )
    await expect(runtime.locator(".sp-answer-content")).toHaveText(
      question.answers.map((answer) => answer.text),
    )
    await expectImagesDecoded(runtime.locator("img"))
    await journal.screenshot("03-native-question.png")

    journal.step("native-results")
    await seekChapter(slider, resultsIndex)
    await expect(
      runtime.locator('[data-staff-party-scene="results"]'),
    ).toBeVisible()
    await expect(runtime.locator(".sp-question-title")).toHaveText(
      question.question,
    )
    await expect(runtime.locator(".sp-answer-percent")).toHaveCount(
      question.answers.length,
    )
    await expectImagesDecoded(runtime.locator("img"))
    await journal.screenshot("04-native-results.png")
    await preview.getByTestId("game-viewer-close").click()

    journal.step("private-selected-install")
    const installResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `${uploadPath}/install` &&
        response.request().method() === "POST",
    )
    await page.getByTestId("package-install-selected").click()
    const installHttp = await installResponse
    expect(installHttp.ok(), await installHttp.text()).toBe(true)
    const installBody: unknown = installHttp.request().postDataJSON()
    expect(installBody).toEqual({
      expectedRevision: ready.revision,
      selected: ["staff-party", "staff-party-original"],
      useClassicWhenThemeSkipped: false,
    })
    const installed = receiptSchema.parse(await installHttp.json())
    expect(installed.phase).toBe("installed")
    expect(installed.reviewed).toBe(false)
    expect(installed.sourceDigest).toBe(ready.sourceDigest)
    expect(installed.buildDigest).toBe(ready.buildDigest)

    const poster = context.assets.find(
      (asset) => asset.sha256 === binding.cover.sha256,
    )

    if (!poster || !poster.url.startsWith("/media/")) {
      throw new Error(
        "The original Staff poster is not bound as private package media",
      )
    }

    // This is the actual account-mode Vite /media/ -> /api/media/raw/ mapping.
    const privatePath = `/api/media/raw/${poster.url.slice("/media/".length)}`
    const [ownerMedia, strangerMedia] = await Promise.all([
      request.get(privatePath, {
        headers: { Cookie: `tdz_media_auth=${author.token}` },
      }),
      request.get(privatePath, {
        headers: { Cookie: `tdz_media_auth=${stranger.token}` },
      }),
    ])
    expect(ownerMedia.ok()).toBe(true)
    expect(sha256(await ownerMedia.body())).toBe(binding.cover.sha256)
    expect(strangerMedia.status()).toBe(404)
    journal.note({
      privateMedia: {
        url: poster.url,
        sha256: poster.sha256,
        ownerStatus: ownerMedia.status(),
        strangerStatus: strangerMedia.status(),
      },
    })

    expect(installed.installedGames).toHaveLength(1)
    const gameId = installed.installedGames.at(0)

    if (!gameId) {
      throw new Error("The real installer returned no Staff game")
    }

    const themesHttp = await request.get("/api/themes/catalog", { headers })
    expect(themesHttp.ok()).toBe(true)
    const themes = z
      .object({
        available: z.array(
          z.object({
            id: z.string(),
            version: z.string(),
          }),
        ),
      })
      .parse(await themesHttp.json())
    expect(themes.available).toContainEqual({
      id: "staff-party-original",
      version: "1.1.0",
    })
    await expect(page.getByTestId("package-open-games")).toHaveAttribute(
      "href",
      "/studio/games",
    )
    await page.getByTestId("package-open-games").click()
    const gameCard = page.locator("[data-game-id]").filter({
      has: page.locator(
        `a[href="/manager/quizz/${encodeURIComponent(gameId)}"]`,
      ),
    })
    await expect(gameCard).toHaveAttribute("data-game-id", gameId)
    await gameCard
      .locator(`a[href="/manager/quizz/${encodeURIComponent(gameId)}"]`)
      .click()

    journal.step("editor-original-state")
    await page.getByTestId("studio-mode-advanced").click()
    await expect(page.locator("#game-title")).toHaveValue(original.title)
    const before = await readInstalledState(page, gameId, author.token)
    expectOriginalQuestions(before.show, original, true)
    expectOriginalScenes(before.show, original)
    expect(before.extras.authoring?.showNote).toBe(original.note)
    expect(before.extras.defaults.showTheme).toEqual({
      id: "staff-party-original",
      version: "1.1.0",
      overrides: {},
    })
    const opening = Object.entries(before.extras.scenes).find(
      ([, scene]) => scene.kind === "opening",
    )

    if (opening?.[1].kind !== "opening") {
      throw new Error("The imported authored opening scene is missing")
    }

    const [openingId, openingScene] = opening

    if (typeof openingScene.title !== "string") {
      throw new Error("The original authored opening title is unavailable")
    }

    const openingCard = page.locator(
      '[data-testid="editor-scene-card"][data-scene-kind="opening"]',
    )
    await expect(openingCard).toHaveCount(1)
    await openingCard.getByTestId("editor-scene-select").click()
    const title = page.getByTestId("scene-title-input")
    await expect(title).toHaveValue(openingScene.title)
    await journal.screenshot("05-editor-original-title.png")

    journal.step("edit-one-authored-title-and-save")
    const saveResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/extensions/quizzes/${encodeURIComponent(gameId)}` &&
        response.request().method() === "PUT",
    )
    await title.fill(copy.editedTitle)
    await page.getByTestId("editor-save-btn").click()
    const saveHttp = await saveResponse
    expect(saveHttp.ok(), await saveHttp.text()).toBe(true)
    const saved = z
      .object({
        quizId: z.string(),
        revision: z.number().int().positive(),
        baseDigest: z.string().regex(/^[a-f0-9]{64}$/u),
      })
      .parse(await saveHttp.json())
    expect(saved.quizId).toBe(gameId)
    expect(saved.revision).toBeGreaterThan(before.extras.revision)
    await expect(page.getByTestId("editor-save-btn")).toHaveAttribute(
      "aria-busy",
      "false",
    )
    await page.getByTestId("editor-exit-btn").click()
    await page
      .locator(
        `[data-game-id="${gameId}"] a[href="/manager/quizz/${encodeURIComponent(gameId)}"]`,
      )
      .click()
    await expect(page.locator("#game-title")).toHaveValue(original.title)
    await page
      .locator('[data-testid="editor-scene-card"][data-scene-kind="opening"]')
      .getByTestId("editor-scene-select")
      .click()
    await expect(title).toHaveValue(copy.editedTitle)

    journal.step("reopened-persistence")
    const after = await readInstalledState(page, gameId, author.token)
    expectOriginalQuestions(after.show, original, true)
    expect(after.rawQuizz).toEqual(before.rawQuizz)
    const expectedExtras = structuredClone(before.extras)
    expectedExtras.scenes[openingId] = {
      ...openingScene,
      title: copy.editedTitle,
    }
    expectedExtras.revision = after.extras.revision
    expectedExtras.baseDigest = after.extras.baseDigest
    expect(after.extras).toEqual(expectedExtras)
    expect(after.baseDigest).toBe(before.baseDigest)
    expect(after.extras.baseDigest).toBe(before.extras.baseDigest)
    expect(after.extras.revision).toBeGreaterThanOrEqual(saved.revision)
    journal.note({
      gameId,
      openingId,
      savedRevision: saved.revision,
      reopenedRevision: after.extras.revision,
      questionCount: after.quizz.questions.length,
      timelineCount: after.extras.timeline.length,
      completeNativeQuizUnchanged: true,
      extrasChangedOnlyAt: ["opening.title", "revision"],
      uploadCount: uploadsObserved,
      archiveGetCount: archiveGetsObserved,
    })
    expect(uploadsObserved).toBe(2)
    expect(archiveGetsObserved).toBe(2)
    await journal.screenshot("06-reopened-title.png")
    journal.step("native-answer-photo-modes")
    const firstQuestion = after.extras.timeline.find(
      (item) => item.kind === "question",
    )

    if (firstQuestion?.kind !== "question") {
      throw new Error("The imported Staff question is missing")
    }

    await page.getByTestId("studio-mode-simple").click()
    const questionCard = page.locator(
      '[data-screen-id="' + firstQuestion.id + '"]',
    )
    const selectQuestion = async () => {
      const openQuestion = questionCard.getByTestId("simple-card-open")

      if ((await openQuestion.getAttribute("aria-expanded")) !== "true") {
        await openQuestion.click()
      }

      await expect(questionCard.getByTestId("answer-text-0")).toBeVisible()
    }
    await selectQuestion()
    const answerMode = (index: number, mode: "text" | "image" | "both") =>
      questionCard.getByTestId("answer-mode-" + index + "-" + mode)
    for (const [index, mode] of (
      ["text", "image", "both"] as const
    ).entries()) {
      await expect(answerMode(0, mode)).toHaveAccessibleName(copy.modes[index])
    }
    const library = page.getByRole("dialog", { name: copy.mediaLibrary })
    const openPicker = async (index: number) => {
      await questionCard.getByTestId("answer-pick-image-" + index).click()
      await expect(library).toBeVisible()
    }
    const selectPhoto = async (photo: { name: string }) => {
      await library.getByPlaceholder(copy.mediaSearch).fill(photo.name)
      await library.getByTitle(photo.name, { exact: true }).click()
      await expect(library).toBeHidden()
    }
    const uploadPhoto = async (name: string) => {
      const uploaded = page.waitForResponse(
        (response) =>
          /^\/api\/media\/?$/u.test(new URL(response.url()).pathname) &&
          response.request().method() === "POST",
      )
      await library.locator("input[type=file][multiple]").setInputFiles({
        name,
        mimeType: "image/png",
        buffer: png,
      })
      const response = await uploaded
      expect(response.status()).toBe(201)

      return z
        .object({ name: z.string(), url: z.string(), type: z.literal("image") })
        .parse(await response.json())
    }

    await answerMode(0, "both").click()
    await openPicker(0)
    await page.keyboard.press("Escape")
    await expect(library).toBeHidden()
    await expect(answerMode(0, "text")).toHaveAttribute("data-state", "on")

    await answerMode(0, "both").click()
    await openPicker(0)
    const photo = await uploadPhoto("staff-answer-" + browserName + ".png")
    await selectPhoto(photo)
    await questionCard.getByTestId("answer-text-0").fill(copy.caption)
    await questionCard.getByTestId("answer-alt-input-0").fill(copy.alt)
    await answerMode(1, "image").click()
    await openPicker(1)
    await selectPhoto(photo)

    await openPicker(0)
    const replacement = await uploadPhoto(
      "staff-replacement-" + browserName + ".png",
    )
    await selectPhoto(replacement)
    expect(replacement.url).not.toBe(photo.url)
    await expect(
      questionCard.getByTestId("answer-image-preview-0"),
    ).toHaveAttribute("src", replacement.url)
    await expect(questionCard.getByTestId("answer-text-0")).toHaveValue(
      copy.caption,
    )

    await answerMode(0, "text").click()
    await expect(questionCard.getByTestId("answer-text-0")).toHaveValue(
      copy.caption,
    )
    await expect(
      questionCard.getByTestId("answer-remove-image-0"),
    ).toBeVisible()
    await answerMode(0, "both").click()
    await questionCard.getByTestId("answer-remove-image-0").click()
    await expect(answerMode(0, "text")).toHaveAttribute("data-state", "on")
    await expect(
      questionCard.getByTestId("answer-image-preview-0"),
    ).toHaveCount(0)
    await expect(questionCard.getByTestId("answer-text-0")).toHaveValue(
      copy.caption,
    )

    await page.keyboard.press("Control+z")
    await expect(answerMode(0, "both")).toHaveAttribute("data-state", "on")
    await page.keyboard.press("Control+Shift+z")
    await expect(answerMode(0, "text")).toHaveAttribute("data-state", "on")
    await page.keyboard.press("Control+z")
    await expect(answerMode(0, "both")).toHaveAttribute("data-state", "on")
    await expect(
      questionCard.getByTestId("answer-image-preview-0"),
    ).toHaveAttribute("src", replacement.url)

    const live = questionCard.getByTestId("simple-card-preview")
    await live.locator("summary").click()
    await live.scrollIntoViewIfNeeded()
    const liveTheme = live.frameLocator("iframe")
    const liveAnswers = liveTheme.locator(".sp-answer-content")
    await expect(liveAnswers.nth(0)).toHaveAttribute("data-display", "both")
    await expect(liveAnswers.nth(0)).toContainText(copy.caption)
    await expect(
      liveAnswers.nth(0).getByRole("img", { name: copy.alt }),
    ).toBeVisible()
    await expect(liveAnswers.nth(1)).toHaveAttribute("data-display", "image")
    await expect(liveAnswers.nth(1)).not.toContainText(question.answers[1].text)
    await expect(liveAnswers.nth(2)).toHaveAttribute("data-display", "text")
    const caption = questionCard.getByTestId("answer-text-0")
    await caption.fill(copy.caption + "!")
    await expect(liveAnswers.nth(0)).toContainText(copy.caption + "!")
    await caption.fill(copy.caption)
    await expect(liveAnswers.nth(0)).toContainText(copy.caption)
    await expectImagesDecoded(liveTheme.locator("img"))
    await journal.screenshot("07-editor-live-mixed-answers.png")

    const visualsSave = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          "/api/extensions/quizzes/" + encodeURIComponent(gameId) &&
        response.request().method() === "PUT",
    )
    await page.getByTestId("editor-save-btn").click()
    const visualsSaved = await visualsSave
    expect(visualsSaved.ok(), await visualsSaved.text()).toBe(true)
    await expect(page.getByTestId("editor-save-btn")).toHaveAttribute(
      "aria-busy",
      "false",
    )
    await page.reload()
    await selectQuestion()
    await expect(answerMode(0, "both")).toHaveAttribute("data-state", "on")
    await expect(answerMode(1, "image")).toHaveAttribute("data-state", "on")
    await expect(answerMode(2, "text")).toHaveAttribute("data-state", "on")
    await expect(caption).toHaveValue(copy.caption)
    await expect(questionCard.getByTestId("answer-alt-input-0")).toHaveValue(
      copy.alt,
    )
    await expect(
      questionCard.getByTestId("answer-image-preview-0"),
    ).toHaveAttribute("src", replacement.url)
    const edited = await readInstalledState(page, gameId, author.token)
    expect(edited.extras.timeline).toEqual(after.extras.timeline)
    expect(edited.extras.questionIds).toEqual(after.extras.questionIds)
    const expectedQuestions = structuredClone(after.quizz.questions)
    expectedQuestions[0].answers[0] = copy.caption
    expect(edited.quizz.questions).toEqual(expectedQuestions)
    expect(
      edited.extras.perQuestion[firstQuestion.questionId].answerVisuals,
    ).toEqual([
      {
        answerIndex: 0,
        display: "both",
        url: replacement.url,
        alt: copy.alt,
      },
      {
        answerIndex: 1,
        display: "image",
        url: photo.url,
        alt: question.answers[1].text,
      },
    ])
    journal.note({ persistedAnswerModes: ["both", "image", "text"] })
    await journal.screenshot("08-editor-reopened-mixed-answers.png")

    journal.assertClean()
    completed = true
  } catch (error) {
    journal.failure(error)
    throw error
  } finally {
    journal.note({ journeyCompleted: completed })
    await journal.finish(completed)
  }
})
