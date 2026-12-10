/* oxlint-disable no-await-in-loop -- Native saved revisions and host phases are serialized. */
import {
  expect,
  type APIRequestContext,
  type FrameLocator,
  type Page,
} from "@playwright/test"
import { createHash, randomUUID } from "node:crypto"
import type {
  AuthoredCard,
  TadaShowV1,
} from "../../../../extensions/src/core/show-authoring-schema"
import {
  createNumberQuestCopy,
  digest,
  json,
} from "./number-quest-native-fixture"
import type {
  NativeThemeLocale,
  NativeThemeProfile,
} from "./design-native-theme-profiles"

export type NativeThemeScene =
  | "opening"
  | "lobby"
  | "round"
  | "question"
  | "results"
  | "leaderboard"
  | "closing"
  | "winner"

type NativeGame = { quizId: string; revision: number; authoredShowJson: string }

/**
 * Reuse the original native account/catalogue fixture unchanged. Only the two
 * newly authored QA opening cards in its fresh private copy get theme-specific
 * labels. Original catalogue content, card keys and fixture expectations remain
 * unchanged; these are ordinary supported studio-authoring revisions.
 */
export async function createNativeThemeCopy(
  request: APIRequestContext,
  headers: Record<string, string>,
  locale: NativeThemeLocale,
  profile: NativeThemeProfile,
) {
  const fixture = await createNumberQuestCopy(request, headers, locale)
  const originalWordsDigest = digest(fixture.words)
  const expectedWords = {
    ...fixture.words,
    title: profile.defaultTitle[locale],
    customTitle: profile.customTitle[locale],
    subtitle: profile.customSubtitle[locale],
  }
  const endpoint = "/api/extensions/studio-games/" + fixture.quizId
  const get = () => request.get(endpoint, { headers }).then(json<NativeGame>)
  let state = await get()
  expect(state.quizId).toBe(fixture.quizId)
  expect(state.quizId).not.toBe(fixture.sourceQuizId)
  const originalKeys = new Set(fixture.originals.map((card) => card.key))
  const edits = [
    { oldTitle: fixture.words.title, changes: { title: expectedWords.title } },
    {
      oldTitle: fixture.words.customTitle,
      changes: {
        title: expectedWords.customTitle,
        subtitle: expectedWords.subtitle,
      },
    },
  ]
  const adaptationEvidence: Array<{
    cardKey: string
    beforeRevision: number
    afterRevision: number
    changes: { title: string; subtitle?: string }
  }> = []
  for (const edit of edits) {
    const show = JSON.parse(state.authoredShowJson) as TadaShowV1
    const openings = show.cards.filter(
      (card): card is Extract<AuthoredCard, { kind: "opening" }> =>
        card.kind === "opening",
    )
    const matches = openings.filter((card) => card.title === edit.oldTitle)
    expect(matches).toHaveLength(1)
    const opening = matches[0]
    expect(originalKeys.has(opening.key)).toBe(false)
    const beforeRevision = state.revision
    await json(
      await request.post(endpoint + "/edit", {
        headers,
        data: {
          expectedRevision: state.revision,
          idempotencyKey: randomUUID(),
          patch: {
            kind: "update-card",
            cardKey: opening.key,
            changesJson: JSON.stringify(edit.changes),
          },
        },
      }),
    )
    state = await get()
    expect(state.revision).toBeGreaterThan(beforeRevision)
    const saved = JSON.parse(state.authoredShowJson) as TadaShowV1
    expect(saved.cards.find((card) => card.key === opening.key)).toMatchObject({
      ...opening,
      ...edit.changes,
    })
    adaptationEvidence.push({
      cardKey: opening.key,
      beforeRevision,
      afterRevision: state.revision,
      changes: edit.changes,
    })
  }
  const finalShow = JSON.parse(state.authoredShowJson) as TadaShowV1
  const byKey = new Map(finalShow.cards.map((card) => [card.key, card]))
  expect(digest(fixture.originals.map((card) => byKey.get(card.key)))).toBe(
    fixture.originalAuthoredSha256,
  )
  expect(digest(fixture.words)).toBe(originalWordsDigest)
  expect(
    digest(
      await json(
        await request.get("/api/quizz/" + fixture.sourceQuizId, { headers }),
      ),
    ),
  ).toBe(fixture.sourceSha256)
  return { fixture, expectedWords, adaptationEvidence }
}

type Geometry = {
  stage: { width: number; height: number; direction: string }
  images: Array<{
    width: number
    height: number
    naturalWidth: number
    naturalHeight: number
    objectFit: string
  }>
  issues: string[]
}

/**
 * Scene navigation and overlap checks follow the native NQ journey at 398e0ae1.
 * That owned harness is unchanged. This adapter varies only theme selectors and
 * original-art identity; it never fabricates a runtime snapshot or host event.
 */
export function nativeThemeJourney(profile: NativeThemeProfile) {
  const className = (suffix: string) => "." + profile.prefix + "-" + suffix
  const ui = {
    stage: className("stage"),
    sceneAttribute: "data-" + profile.prefix + "-scene",
    progress: className("progress"),
    questionTitle: className("question-title"),
    answers: className("answers"),
    answer: className("answer"),
    enabledAnswer: "button" + className("answer") + ":enabled",
    answerButton: "button" + className("answer"),
    answerContent: className("answer-content"),
    answerBadge: className("answer-badge"),
    answerPercent: className("answer-percent"),
    verdict: className("verdict"),
    timer: className("timer"),
    roomJoin: className("room-join"),
    players: className("players"),
    leaderboard: className("leaderboard"),
    winnerName: className("winner-name"),
    winningScore: className("winning-score"),
  }
  async function runtime(page: Page): Promise<FrameLocator> {
    const modal = page.getByTestId("package-preview")
    const scope = (await modal.isVisible().catch(() => false)) ? modal : page
    const iframe = scope.locator('iframe[src*="/render?"]').first()
    await expect(iframe).toBeVisible()
    const frame = iframe.contentFrame()
    await expect(frame.locator(ui.stage)).toBeVisible()
    await expect(frame.locator(ui.stage)).toHaveAttribute(
      profile.versionAttribute,
      profile.version,
    )
    return frame
  }
  async function identity(frame: FrameLocator) {
    return frame.locator(ui.stage).evaluate(
      (node, selectors) =>
        JSON.stringify({
          scene: node.getAttribute(selectors.sceneAttribute),
          title: node.querySelector("h1")?.textContent,
          progress: node.querySelector(selectors.progress)?.textContent,
        }),
      ui,
    )
  }
  async function at(
    frame: FrameLocator,
    scene: NativeThemeScene,
    title?: string,
  ) {
    const stage = frame.locator(ui.stage)
    if (
      (await stage.getAttribute(ui.sceneAttribute).catch(() => null)) !== scene
    )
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
  async function advanceTo(
    page: Page,
    scene: NativeThemeScene,
    title?: string,
  ) {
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
    throw new Error("Native host did not reach " + scene + ": " + (title ?? ""))
  }
  async function geometry(frame: FrameLocator): Promise<Geometry> {
    return frame.locator(ui.stage).evaluate(
      (stage, selectors) => {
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
        const textSelectors = [
          "h1",
          selectors.answerContent,
          selectors.answerBadge,
          selectors.answerPercent,
          selectors.verdict,
          selectors.winnerName,
          selectors.winningScore,
          selectors.subtitle,
        ].join(",")
        for (const element of stage.querySelectorAll(textSelectors)) {
          if (!visible(element)) continue
          const rect = element.getBoundingClientRect()
          const label =
            String(element.className) +
            ": " +
            (element.textContent ?? "").slice(0, 70)
          if (element.scrollWidth > element.clientWidth + 2)
            issues.push("horizontal text overflow " + label)
          if (rect.left < box.left - 2 || rect.right > box.right + 2)
            issues.push("outside stage width " + label)
          const style = getComputedStyle(element)
          if (
            ["hidden", "clip"].includes(style.overflowY) &&
            element.scrollHeight > element.clientHeight + 2
          ) {
            issues.push("clipped text " + label)
          }
        }
        const overlap = (a?: DOMRect, b?: DOMRect) =>
          !!a &&
          !!b &&
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
        for (const answer of stage.querySelectorAll(selectors.answer)) {
          const badge = answer
            .querySelector(selectors.answerBadge)
            ?.getBoundingClientRect()
          const content = answer
            .querySelector(selectors.answerContent)
            ?.getBoundingClientRect()
          const percent = answer
            .querySelector(selectors.answerPercent)
            ?.getBoundingClientRect()
          const verdict = answer
            .querySelector(selectors.verdict)
            ?.getBoundingClientRect()
          if (overlap(percent, content))
            issues.push("result percentage overlaps answer content")
          if (overlap(badge, content))
            issues.push("answer number overlaps answer content")
          if (overlap(verdict, percent))
            issues.push("correct or favourite label overlaps result percentage")
        }
        return {
          stage: {
            width: box.width,
            height: box.height,
            direction: getComputedStyle(stage).direction,
          },
          images: Array.from(
            stage.querySelectorAll<HTMLImageElement>(selectors.poster),
          ).map((image) => {
            const rect = image.getBoundingClientRect()
            return {
              width: rect.width,
              height: rect.height,
              naturalWidth: image.naturalWidth,
              naturalHeight: image.naturalHeight,
              objectFit: getComputedStyle(image).objectFit,
            }
          }),
          issues,
        }
      },
      {
        ...ui,
        poster: profile.poster.selector,
        subtitle: profile.subtitleSelector,
      },
    )
  }
  async function originalCover(
    page: Page,
    expectedTitle?: string,
    previewFrame?: FrameLocator,
  ) {
    const frame = previewFrame ?? (await runtime(page))
    const poster = frame.locator(profile.poster.selector)
    await expect(poster).toBeVisible()
    // Explicit image dimensions can be visible before the native image loads.
    // Keep the exact asset oracle; wait for its natural dimensions before paint
    // geometry is measured, including on an uncached mobile connection.
    await expect
      .poll(
        () =>
          poster.evaluate((node) => {
            const image = node as HTMLImageElement
            return image.complete
              ? [image.naturalWidth, image.naturalHeight]
              : null
          }),
        {
          timeout: 10_000,
          message: "Original cover loaded with its exact natural dimensions",
        },
      )
      .toEqual([profile.poster.width, profile.poster.height])
    const src = await poster.getAttribute("src")
    expect(src).toMatch(/^data:image\/webp;base64,/u)
    const bytes = Buffer.from(src!.split(",")[1], "base64")
    expect(bytes.byteLength).toBe(profile.poster.bytes)
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      profile.poster.sha256,
    )
    const dimensions = await poster.evaluate((node) => {
      const image = node as HTMLImageElement
      const box = image.getBoundingClientRect()
      const scale = Math.min(
        box.width / image.naturalWidth,
        box.height / image.naturalHeight,
      )
      return {
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
        objectFit: getComputedStyle(image).objectFit,
        box: { x: box.x, y: box.y, width: box.width, height: box.height },
        painted: {
          width: image.naturalWidth * scale,
          height: image.naturalHeight * scale,
        },
      }
    })
    expect(dimensions.naturalWidth).toBe(profile.poster.width)
    expect(dimensions.naturalHeight).toBe(profile.poster.height)
    expect(dimensions.objectFit).toBe("contain")
    expect(dimensions.painted.width / dimensions.painted.height).toBeCloseTo(
      profile.poster.width / profile.poster.height,
      4,
    )
    // A contained Staff image may be letterboxed by its viewport-height cap.
    // Compare the painted image, not an incorrect 16:9 assumption about its box.
    expect(dimensions.painted.width).toBeGreaterThan(0)
    expect(dimensions.painted.height).toBeGreaterThan(0)
    if (expectedTitle !== undefined) {
      await expect(frame.locator(profile.titleSelector)).toHaveText(
        expectedTitle,
      )
    }
    let year: Record<string, unknown> | undefined
    if (profile.key === "time-travellers") {
      const overlay = frame.locator(".tt-cover-year > svg")
      await expect(overlay).toHaveAttribute("viewBox", "0 0 1448 580")
      await expect(overlay).toHaveAttribute("aria-label", /^\d{4}$/u)
      await expect(overlay.locator(".tt-counter-digit")).toHaveCount(4)
      const overlayBox = await overlay.boundingBox()
      expect(overlayBox).toBeTruthy()
      for (const key of ["x", "y", "width", "height"] as const) {
        expect(
          Math.abs(overlayBox![key] - dimensions.box[key]),
          "year counter overlay " + key,
        ).toBeLessThanOrEqual(1)
      }
      year = {
        label: await overlay.getAttribute("aria-label"),
        digits: await overlay.locator(".tt-counter-digit").allTextContents(),
        overlayBox,
        alignmentAcceptance:
          "pending inspection against the original chrome and black counter window",
      }
    }
    return {
      sha256: profile.poster.sha256,
      originalSourceSha256: profile.originalSourceSha256,
      dimensions,
      year,
    }
  }
  async function settledLiveYear(page: Page) {
    if (profile.key !== "time-travellers") return undefined
    const frame = await runtime(page)
    // Observe the real native phase clock. Do not inject a clock or rewrite CSS.
    // The opening makes its final historical stop before 2400ms.
    await page.waitForTimeout(2700)
    const year = String(new Date().getUTCFullYear())
    const overlay = frame.locator(".tt-cover-year > svg")
    await expect(overlay).toHaveAttribute("aria-label", year)
    await expect
      .poll(async () =>
        (await overlay.locator(".tt-counter-digit").allTextContents()).join(""),
      )
      .toBe(year)
    return {
      year,
      clock: "native phase clock and live SDK server time",
      historicalStops: "retained in browser video",
    }
  }
  return { ui, runtime, advanceTo, geometry, originalCover, settledLiveYear }
}
