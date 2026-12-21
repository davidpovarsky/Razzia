/* oxlint-disable no-await-in-loop -- Browser actions and assertions intentionally follow the authoritative game sequentially. */
import {
  test,
  expect,
  type Page,
  type Locator,
  type APIRequestContext,
} from "@playwright/test"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  quizExtrasV2Schema,
  PLATFORM_CUE_URLS,
} from "../../../extensions/src/core"
import { join } from "node:path"
import { readSeededLegacyManagerToken } from "../utils/seed-legacy-manager"
import {
  openSceneAdvancedOptions,
  openStudioSettings,
  saveStudioQuiz,
} from "../utils/studio-navigation"
import { getHostRoomPin, skipPlatformOpening } from "@razzia/e2e/utils/manager"
import {
  endRecordedVote,
  latestState,
  liveRecord,
  observeLiveFlow,
  setManualProgression,
} from "@razzia/e2e/utils/extension-manager"

async function seed(
  request: APIRequestContext,
  page: Page,
  options: {
    legacy?: boolean
    detailed?: boolean
    unknown?: boolean
    retainedTheme?: boolean
  } = {},
) {
  const { legacy = false, detailed = false } = options
  const token = readSeededLegacyManagerToken()
  const questionId = crypto.randomUUID()
  const quizz = {
    subject: `Isolated cleanup ${crypto.randomUUID()}`,
    gameMode: "quiz",
    questions: [
      {
        type: "single",
        question: "Which city is in France?",
        answers: ["Paris", "London"],
        solutions: [0],
        time: 30,
        cooldown: 3,
      },
    ],
  }
  const extras = createDefaultQuizExtrasV2(
    "draft",
    [questionId],
    computeCanonicalBaseDigest(quizz),
  )

  if (detailed) {
    extras.scenes = {}
    quizz.questions = [2, 3, 4, 5].map((count, i) => ({
      type: "single",
      question: `Theme question ${i + 1}`,
      answers: Array.from({ length: count }, (_, j) => `Choice ${j + 1}`),
      solutions: [0],
      time: 400,
      cooldown: 3,
    }))
    extras.questionIds = quizz.questions.map(() => crypto.randomUUID())
    extras.timeline = extras.questionIds.map((stableQuestionId) => ({
      id: crypto.randomUUID(),
      kind: "question",
      questionId: stableQuestionId,
    }))
    extras.perQuestion = Object.fromEntries(
      extras.questionIds.map((id, i) => [
        id,
        {
          answerVisuals: quizz.questions[i].answers.map((_, answerIndex) => ({
            answerIndex,
            url: "/media/theme-answer.png",
            display: "both",
            alt: `Choice ${answerIndex + 1}`,
          })),
        },
      ]),
    )
    extras.baseDigest = computeCanonicalBaseDigest(quizz)
  }

  if (legacy) {
    extras.defaults.motionKit = "legacy"
    delete extras.defaults.showTheme
  }

  const sceneId = crypto.randomUUID()
  extras.scenes[sceneId] = {
    id: sceneId,
    kind: "transition",
    title: "Isolated scene",
    durationMs: 5000,
    advance: "manual",
  }

  if (!detailed) {
    extras.timeline.unshift({
      id: crypto.randomUUID(),
      kind: "transition",
      sceneId,
    })
  }

  if (options.unknown) {
    extras.defaults.showTheme = {
      id: "uninstalled-client",
      version: "9.0.0",
      overrides: {},
    }
  }

  if (options.retainedTheme) {
    extras.defaults.themeHistory = [
      {
        id: "razzia-original",
        version: "1.0.0",
        overrides: { audio: { lobby: { muted: true } } },
      },
    ]
  }

  const headers = { Authorization: `Bearer ${token}` }
  const saved = await request.post("/api/extensions/quizzes", {
    headers,
    data: { quizz, extras },
  })
  expect(saved.ok(), await saved.text()).toBe(true)
  const { quizId } = (await saved.json()) as { quizId: string }
  const created = await request.post("/api/games", {
    headers,
    data: { quizzId: quizId },
  })
  expect(created.ok(), await created.text()).toBe(true)
  const game = (await created.json()) as { gameId: string; inviteCode: string }
  await page.addInitScript(
    (tokenValue) => localStorage.setItem("token", tokenValue),
    token,
  )
  const hostWire = observeLiveFlow(page)
  await page.goto(`/party/manager/${game.gameId}`)
  await skipPlatformOpening(page)
  await expect(page.getByTestId("tadazz-show")).toBeVisible()
  await setManualProgression(page)
  await page.evaluate(() => {
    const target = window as unknown as {
      __socket?: {
        on(
          event: string,
          callback: (value: {
            phase: string
            epoch: number
            questionId?: string
            extras: { voteCompletionReason?: unknown }
          }) => void,
        ): void
      }
      __themeProbe?: { states?: unknown[] }
    }

    if (target.__themeProbe) {
      const states: unknown[] = []
      target.__themeProbe.states = states
      target.__socket?.on("extensions:state", (value) =>
        states.push({
          phase: value.phase,
          epoch: value.epoch,
          questionId: value.questionId,
          completion: value.extras.voteCompletionReason,
        }),
      )
    }
  })

  return { ...game, quizId, token, extras, quizz, hostWire }
}

async function observeCleanupVoting(
  stage: Locator,
  wire: ReturnType<typeof observeLiveFlow>,
) {
  const wireStart = wire.length
  const handle = await Promise.resolve()
    .then(() =>
      stage.evaluateHandle((element) => {
        const attributes = [
          "data-show-scene",
          "data-voting-open",
          "data-voting-starts-at",
          "data-voting-ends-at",
          "data-game-paused",
        ]
        const value = (name: string, raw: string | null) => {
          if (raw === null) {
            return null
          }

          if (name === "data-show-scene") {
            return [
              "lobby",
              "prepared",
              "question",
              "voting",
              "results",
            ].includes(raw)
              ? raw
              : "OTHER"
          }

          if (name === "data-voting-open" || name === "data-game-paused") {
            if (raw === "true") {
              return true
            }

            return raw === "false" ? false : null
          }

          if (!/^\d{1,16}$/u.test(raw)) {
            return null
          }

          const number = Number(raw)

          return Number.isSafeInteger(number) ? number : null
        }
        const snapshot = () => ({
          atBrowserMs: Date.now(),
          monotonicMs: performance.now(),
          visible: document.visibilityState === "visible",
          focused: document.hasFocus(),
          connected: element.isConnected,
          values: attributes.map((name) =>
            value(name, element.getAttribute(name)),
          ),
        })
        const rows: Array<
          ReturnType<typeof snapshot> & {
            kind: string
            attribute: number | null
            old: ReturnType<typeof value>
          }
        > = []
        let dropped = 0
        let fault = false
        const record = (
          kind: string,
          attribute: number | null,
          old: ReturnType<typeof value>,
        ) => {
          // Reserve the last of 32 rows for the final snapshot.
          if (kind !== "final" && rows.length >= 31) {
            dropped += 1

            return
          }

          rows.push({ kind, attribute, old, ...snapshot() })
        }
        const changes = (records: MutationRecord[]) => {
          for (const mutation of records) {
            const attribute = attributes.findIndex(
              (name) => name === mutation.attributeName,
            )

            if (attribute >= 0) {
              record(
                "change",
                attribute,
                value(attributes[attribute], mutation.oldValue),
              )
            }
          }
        }
        const observer = new MutationObserver((records) => {
          try {
            changes(records)
          } catch {
            fault = true
          }
        })
        record("initial", null, null)
        observer.observe(element, {
          attributes: true,
          attributeFilter: attributes,
          attributeOldValue: true,
        })

        return {
          stop() {
            const pending = observer.takeRecords()
            observer.disconnect()

            try {
              changes(pending)
              record("final", null, null)
            } catch {
              fault = true
            }

            return { rows, dropped, fault }
          },
        }
      }),
    )
    .catch(() => null)
  let dom: { rows: unknown[]; dropped: number; fault: boolean } | null = null
  let domStatus = handle ? "NOT_COLLECTED" : "SETUP_UNAVAILABLE"
  let wireEnd = wireStart

  return {
    collect() {
      wireEnd = wire.length

      if (!handle) {
        return
      }

      domStatus = "PENDING"

      try {
        void handle
          .evaluate((observer) => observer.stop())
          .then(
            (result) => {
              dom = result
              domStatus = "COLLECTED"
            },
            () => {
              domStatus = "READ_UNAVAILABLE"
            },
          )
      } catch {
        domStatus = "READ_UNAVAILABLE"
      }
    },
    finish(failed: boolean) {
      // Never await diagnostics before or after the original cleanup.
      try {
        if (handle) {
          void handle.dispose().catch(() => {})
        }
      } catch {
        // Disposal is best effort, including closed or crashed pages.
      }

      if (!failed) {
        return
      }

      try {
        const number = (input: unknown) =>
          typeof input === "number" && Number.isFinite(input) ? input : null
        const token = (input: unknown, choices: readonly string[]) =>
          typeof input === "string" && choices.includes(input) ? input : null
        const wireRows: Array<
          Record<string, string | number | boolean | null>
        > = []
        let wireDropped = 0
        let wireIgnored = 0

        for (const row of wire.slice(wireStart, wireEnd)) {
          const name = token(row.name, [
            "SHOW_ROOM",
            "SHOW_START",
            "SHOW_PREPARED",
            "SHOW_QUESTION",
            "SELECT_ANSWER",
            "SHOW_RESPONSES",
            "extensions:state",
            "manager:autoAdvance",
            "observer:transport-error",
          ])

          if (name === null) {
            wireIgnored += 1

            continue
          }

          if (wireRows.length >= 24) {
            wireDropped += 1

            continue
          }

          const pause = liveRecord(row.data.pause)
          const extras = liveRecord(row.data.extras)
          wireRows.push({
            name,
            atNodeMs: number(row.observedAt),
            phase: token(row.data.phase, [
              "lobby",
              "scene",
              "question",
              "responses",
              "leaderboard",
              "finished",
            ]),
            epoch: number(row.data.epoch),
            seq: number(row.data.seq),
            startsAt: number(row.data.votingStartsAt),
            endsAt: number(row.data.votingEndsAt),
            duration: number(row.data.time),
            paused: typeof pause.paused === "boolean" ? pause.paused : null,
            completion: token(extras.voteCompletionReason, [
              "elapsed",
              "manual",
              "allAnswered",
            ]),
          })
        }

        const evidence = {
          schema: "cleanup-voting-v1",
          domStatus,
          callbackTimesAreMutationTimes: false,
          limits: { domRows: 32, wireRows: 24, utf8Bytes: 16_384 },
          attributes: [
            "data-show-scene",
            "data-voting-open",
            "data-voting-starts-at",
            "data-voting-ends-at",
            "data-game-paused",
          ],
          dom,
          wireRows,
          wireDropped,
          wireIgnored,
          byteLimitExceeded: false,
        }
        const line = JSON.stringify(evidence)

        if (Buffer.byteLength(line, "utf8") + 1 <= 16_384) {
          console.log(line)
        } else {
          console.log(
            JSON.stringify({
              ...evidence,
              dom: null,
              wireRows: [],
              byteLimitExceeded: true,
              byteLimitOmittedDomRows: dom?.rows.length ?? 0,
              byteLimitOmittedWireRows: wireRows.length,
              domDropped: dom?.dropped ?? null,
            }),
          )
        }
      } catch {
        // Diagnostic collection or output must not replace the original failure.
      }
    },
  }
}

test("Classic host, player and display keep the current lobby and authoritative pause/roster", async ({
  page,
  browser,
  request,
}, testInfo) => {
  const game = await seed(request, page)
  const hostStage = page.getByTestId("tadazz-show")
  await expect(hostStage).toHaveCount(1)
  await expect(hostStage).toHaveAttribute("data-role", "manager")
  await expect(hostStage).toHaveAttribute("data-show-theme", "tadazz-classic")
  await expect(hostStage.getByTestId("tadazz-stage")).toHaveCount(1)
  await expect(hostStage.getByTestId("tadazz-stage")).toBeVisible()
  const hostPin = getHostRoomPin(page)
  await expect(hostPin).toBeVisible()
  await expect(hostPin).toHaveText(game.inviteCode)
  const playerContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  const player = await playerContext.newPage()
  await player.goto(new URL(`/?pin=${game.inviteCode}`, page.url()).href)
  await player.getByPlaceholder("Username here").fill("Cleanup Alice")
  await player.getByRole("button", { name: "Submit", exact: true }).click()
  await expect(page.getByTestId("host-connected-counter")).toHaveText("1 / 1")
  // Model the audience as an independent browser/device on the ARM64 QA host.
  const displayBrowser = await browser.browserType().launch()
  let votingObservation: Awaited<
    ReturnType<typeof observeCleanupVoting>
  > | null = null
  let votingFailed = false

  try {
    votingObservation = await observeCleanupVoting(hostStage, game.hostWire)
    const displayContext = await displayBrowser.newContext({
      viewport: { width: 800, height: 600 },
    })
    const display = await displayContext.newPage()
    await display.goto(new URL(`/display/${game.gameId}`, page.url()).href)
    await expect(display.getByTestId("tadazz-lobby-pin")).toHaveText(
      game.inviteCode,
    )
    await expect(display.getByTestId("manager-control-toolbar")).toHaveCount(0)
    await expect(display.locator('img[alt="background"], iframe')).toHaveCount(
      0,
    )
    // Focus the host after opening the separate audience page. WebKit throttles
    // background-page animation frames used by normal click actionability checks.
    await page.bringToFront()
    await page.getByRole("button", { name: "Start", exact: true }).click()
    await expect(
      hostStage
        .getByTestId("tadazz-screen-interlude")
        .getByText("Isolated scene", { exact: true }),
    ).toBeVisible()
    await page.getByTestId("host-next-screen-btn").click()
    await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
      "data-voting-open",
      "true",
    )
    await expect(page.getByTestId("host-pause-resume-btn")).toBeVisible()
    await page.getByTestId("host-pause-resume-btn").click()
    await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
      "data-game-paused",
      "true",
    )
    await page.getByTestId("host-pause-resume-btn").click()
    await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
      "data-game-paused",
      "false",
    )
    await page.screenshot({
      path: join(testInfo.outputDir, "classic-host.png"),
    })
    await display.screenshot({
      path: join(testInfo.outputDir, "classic-display.png"),
    })
  } catch (error) {
    votingFailed = true

    throw error
  } finally {
    votingObservation?.collect()

    try {
      await displayBrowser.close()
      await playerContext.close()
    } finally {
      votingObservation?.finish(votingFailed)
    }
  }
})

test("explicit rollback uses extracted scene presenter and original Studio controls", async ({
  page,
  request,
  browser,
}, testInfo) => {
  const game = await seed(request, page, { legacy: true })
  await expect(page.getByTestId("manager-control-toolbar")).toBeVisible()
  const participantContext = await browser.newContext()
  const participant = await participantContext.newPage()
  await participant.goto(new URL(`/?pin=${game.inviteCode}`, page.url()).href)
  await participant.getByPlaceholder("Username here").fill("Rollback Alice")
  await participant.getByRole("button", { name: "Submit", exact: true }).click()
  await expect(
    page.getByText("Rollback Alice", { exact: true }).first(),
  ).toBeVisible()
  await page.evaluate(
    (id) =>
      (
        window as unknown as {
          __socket: { emit(event: string, data: unknown): void }
        }
      ).__socket.emit("manager:startGame", { gameId: id }),
    game.gameId,
  )
  await expect(page.getByTestId("studio-scene-presenter")).toBeVisible()
  await expect(page.getByText("Isolated scene", { exact: true })).toBeVisible()
  await page.screenshot({
    path: join(testInfo.outputDir, "rollback-scene.png"),
  })
  await page.goto(`/manager/quizz/${game.quizId}`)
  const editPanel = page.getByTestId("editor-panel-edit")
  const editToggle = page.getByTestId("editor-panel-toggle-edit")
  const openEditPanel = async () => {
    // Hydration may mount the desktop panel after the first visibility read.
    await expect
      .poll(
        async () =>
          (await editPanel.isVisible()) || (await editToggle.isVisible()),
      )
      .toBe(true)

    if (!(await editPanel.isVisible())) {
      await editToggle.click()
    }

    await expect(editPanel).toBeVisible()
  }
  await openEditPanel()

  const kinds = editPanel.getByTestId("studio-card-type-select")
  await openSceneAdvancedOptions(page, kinds)
  await expect(kinds).toHaveCount(1)
  await expect(kinds).toHaveValue("transition")
  const title = editPanel.getByTestId("scene-title-input")
  await expect(title).toHaveValue("Isolated scene")
  const savedTitle = "Isolated scene saved through original Studio"
  await title.fill(savedTitle)
  await saveStudioQuiz(page, game.quizId)
  await page.reload()
  await openEditPanel()
  await expect(title).toHaveValue(savedTitle)
  await participantContext.close()
})

async function installProbes(page: Page) {
  await page.addInitScript(() => {
    const state = {
      plays: [] as Array<{ url: string; time: number }>,
      resets: [] as string[],
      cues: [] as Array<{ name: string; identity: string }>,
      frames: 0,
      legacy: 0,
      wrongBackground: 0,
    }
    Object.assign(window, { __themeProbe: state })
    // oxlint-disable-next-line typescript/unbound-method -- Invoke with the actual element as this below.
    const { play } = HTMLMediaElement.prototype
    HTMLMediaElement.prototype.play = function tracePlay(
      this: HTMLMediaElement,
    ) {
      state.plays.push({ url: this.src, time: this.currentTime })

      return play.call(this)
    }
    const time = Object.getOwnPropertyDescriptor(
      HTMLMediaElement.prototype,
      "currentTime",
    )
    // oxlint-disable-next-line typescript/unbound-method -- Rebound with call to the inspected media element below.
    const setTime = time?.set as
      ((this: HTMLMediaElement, value: number) => void) | undefined

    if (!setTime) {
      throw new Error("Media time setter unavailable")
    }

    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      ...time,
      set(this: HTMLMediaElement, value: number) {
        if (value === 0) {
          state.resets.push(this.src)
        }

        setTime.call(this, value)
      },
    })
    window.addEventListener("tadazz:sfx", (event) => {
      const { detail } = event as CustomEvent<{
        name: string
        identity: string
      }>
      state.cues.push({ name: detail.name, identity: detail.identity })
    })
    const sample = () => {
      state.frames += 1

      if (
        location.pathname.startsWith("/display") &&
        document.querySelector('img[alt="background"], iframe')
      ) {
        state.legacy += 1
      }

      if (
        location.pathname.startsWith("/display") &&
        getComputedStyle(document.documentElement).backgroundColor !==
          "rgb(8, 1, 26)"
      ) {
        state.wrongBackground += 1
      }

      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
}
function probe(page: Page) {
  return page.evaluate(
    () =>
      (
        window as unknown as {
          __themeProbe: {
            plays: Array<{ url: string; time: number }>
            resets: string[]
            cues: Array<{ name: string; identity: string }>
            frames: number
            legacy: number
            wrongBackground: number
          }
        }
      ).__themeProbe,
  )
}

function cardOpacity(surface: Page, index: number) {
  return surface.getByTestId(`tadazz-card-${index}`).evaluate((element) => {
    let opacity = 1
    for (let node: Element | null = element; node; node = node.parentElement) {
      opacity *= Number(getComputedStyle(node).opacity)
    }

    return opacity
  })
}

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    await info.attach("theme-failure-probe.json", {
      body: JSON.stringify(await probe(page).catch(() => null), null, 2),
      contentType: "application/json",
    })
  }
})
test("unknown versions preserve stored identity and warn only the manager", async ({
  page,
  browser,
  request,
}) => {
  const game = await seed(request, page, { unknown: true })
  await expect(page.getByTestId("show-theme-warning")).toBeVisible()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-theme-fallback",
    "true",
  )
  const context = await browser.newContext()
  const display = await context.newPage()
  await display.goto(new URL(`/display/${game.gameId}`, page.url()).href)
  await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
    "data-show-theme",
    "tadazz-classic",
  )
  await expect(display.getByTestId("show-theme-warning")).toHaveCount(0)
  const saved = await request.get(`/api/extensions/quizzes/${game.quizId}`, {
    headers: { Authorization: `Bearer ${game.token}` },
  })
  const stored = (await saved.json()) as { extras: unknown }
  expect(quizExtrasV2Schema.parse(stored.extras).defaults.showTheme?.id).toBe(
    "uninstalled-client",
  )
  await context.close()
})

test("blocked audio waits for a user gesture without retrying on ticks", async ({
  page,
  request,
  browser,
}, testInfo) => {
  await installProbes(page)
  await page.addInitScript(() => {
    Object.assign(window, {
      __permitThemeAudio: false,
      __blockedThemeAttempts: 0,
    })
    // oxlint-disable-next-line typescript/unbound-method -- Invoke with the actual element as this below.
    const { play } = HTMLMediaElement.prototype
    HTMLMediaElement.prototype.play = function gestureGatedPlay(
      this: HTMLMediaElement,
    ) {
      const state = window as unknown as {
        __permitThemeAudio: boolean
        __blockedThemeAttempts: number
      }

      if (!state.__permitThemeAudio) {
        state.__blockedThemeAttempts += 1

        return Promise.reject(
          new DOMException("Test gesture required", "NotAllowedError"),
        )
      }

      return play.call(this)
    }
  })
  const game = await seed(request, page, { detailed: true })
  const context = await browser.newContext()
  const player = await context.newPage()
  await player.goto(new URL(`/?pin=${game.inviteCode}`, page.url()).href)
  await player.getByPlaceholder("Username here").fill("Gesture Alice")
  await player.getByRole("button", { name: "Submit", exact: true }).click()
  await expect(page.getByTestId("host-connected-counter")).toHaveText("1 / 1")
  await page.bringToFront()
  await page.getByRole("button", { name: "Start", exact: true }).click()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-voting-open",
    "true",
    { timeout: 30_000 },
  )
  await expect(page.getByTestId("host-enable-audio")).toBeVisible()
  const attempts = () =>
    page.evaluate(
      () =>
        (window as unknown as { __blockedThemeAttempts: number })
          .__blockedThemeAttempts,
    )
  await page.waitForTimeout(200)
  const before = await attempts()
  await page.waitForTimeout(1200)
  expect(await attempts()).toBe(before)
  await page.evaluate(() => {
    Object.assign(window, { __permitThemeAudio: true })
  })
  await page.getByTestId("host-enable-audio").click()
  await expect(page.getByTestId("audio-cue-player-state")).toHaveAttribute(
    "data-audio-blocked",
    "false",
  )
  expect(
    (await probe(page)).plays.filter((item) =>
      item.url.endsWith(PLATFORM_CUE_URLS.answersMusic),
    ),
  ).toHaveLength(1)
  await testInfo.attach("autoplay-recovery.json", {
    body: JSON.stringify({
      blockedAttemptsBeforeGesture: before,
      probe: await probe(page),
    }),
    contentType: "application/json",
  })
  await context.close()
})

test("Studio shows only registered built-in choices, previews locally, and persists explicit mute", async ({
  page,
  request,
}, testInfo) => {
  await installProbes(page)
  const game = await seed(request, page, { detailed: true })
  await page.goto(`/manager/quizz/${game.quizId}`)
  await openStudioSettings(page)
  const settings = page.getByTestId("show-theme-settings")
  await expect(settings.getByTestId("show-theme-tadazz-classic")).toBeVisible()
  // Fresh offers are curated; historical definitions stay available only for
  // exact saved selections/history. Keep this independent of the picker helper.
  const offeredThemeIds = [
    "tadazz-classic",
    "family-mixup",
    "royal-quiz",
    "neon-arcade",
    "magic-storybook",
    "sports-arena",
    "mystery-noir",
    "school-files",
    "story-builder",
    "number-quest",
    "time-travellers",
    "around-the-world",
    "perfect-pair",
    "birthday-spotlight",
    "through-the-years",
    "the-big-12",
  ]
  const registeredThemeIds = offeredThemeIds
    .map((id) => `show-theme-${id}`)
    .sort()
  await expect(settings.getByTestId("show-theme-razzia-original")).toHaveCount(
    0,
  )
  const themeChoices = settings.locator('[data-testid^="show-theme-"]')
  await expect(themeChoices).toHaveCount(registeredThemeIds.length)
  expect(
    await themeChoices.evaluateAll((choices) =>
      choices.map((choice) => choice.getAttribute("data-testid") ?? "").sort(),
    ),
  ).toEqual(registeredThemeIds)
  await page.screenshot({
    path: join(testInfo.outputDir, "studio-theme-family-picker.png"),
  })
  await settings.getByRole("button", { name: "Preview", exact: true }).click()
  await expect(
    page.getByTestId("show-theme-preview").getByTestId("tadazz-stage"),
  ).toBeVisible()
  await page
    .getByTestId("show-theme-preview")
    .getByRole("button", { name: "Results", exact: true })
    .click()
  await expect(
    page.getByTestId("show-theme-preview").getByTestId("tadazz-stage"),
  ).toHaveAttribute("data-v4-scene", "survey-results")
  expect((await probe(page)).plays).toEqual([])
  await settings.locator("summary").filter({ hasText: "Audio" }).click()
  const audio = settings.getByTestId("theme-audio-answersMusic")
  const playsBeforeMute = (await probe(page)).plays.length
  await audio.getByRole("combobox").click()
  await page.getByRole("option", { name: "Silent", exact: true }).click()
  await expect(
    audio.getByRole("button", { name: "Preview", exact: true }),
  ).toHaveCount(0)
  expect((await probe(page)).plays).toHaveLength(playsBeforeMute)
  await page.screenshot({
    path: join(testInfo.outputDir, "studio-theme-settings.png"),
  })
  await saveStudioQuiz(page, game.quizId)
  const saved = await request.get(`/api/extensions/quizzes/${game.quizId}`, {
    headers: { Authorization: `Bearer ${game.token}` },
  })
  const data = (await saved.json()) as { extras: unknown }
  expect(
    quizExtrasV2Schema.parse(data.extras).defaults.showTheme?.overrides.audio
      ?.answersMusic?.variantId,
  ).toBe("tadazz-classic.audio.answersMusic.silent")
  await page.goto(`/manager/quizz/${game.quizId}`)
  await openStudioSettings(page)
  await page
    .getByTestId("show-theme-settings")
    .locator("summary")
    .filter({ hasText: "Audio" })
    .click()
  await expect(
    page.getByTestId("theme-audio-answersMusic").getByRole("combobox"),
  ).toHaveText("Silent")
  await expect(
    page
      .getByTestId("theme-audio-answersMusic")
      .getByRole("button", { name: "Preview", exact: true }),
  ).toHaveCount(0)

  const retained = await seed(request, page, { retainedTheme: true })
  await page.goto(`/manager/quizz/${retained.quizId}`)
  await openStudioSettings(page)
  const retainedSettings = page.getByTestId("show-theme-settings")
  const retainedChoices = retainedSettings.locator(
    '[data-testid^="show-theme-"]',
  )
  await expect(retainedChoices).toHaveCount(registeredThemeIds.length + 1)
  expect(
    await retainedChoices.evaluateAll((choices) =>
      choices.map((choice) => choice.getAttribute("data-testid") ?? "").sort(),
    ),
  ).toEqual([...registeredThemeIds, "show-theme-razzia-original"].sort())
  const original = retainedSettings.getByTestId("show-theme-razzia-original")
  await expect(original).toHaveAttribute("data-theme-version", "1.0.0")
  await original
    .getByRole("button", { name: "Use this theme", exact: true })
    .click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Use this theme", exact: true })
    .click()
  await saveStudioQuiz(page, retained.quizId)
  const savedOriginal = await request.get(
    `/api/extensions/quizzes/${retained.quizId}`,
    { headers: { Authorization: `Bearer ${retained.token}` } },
  )
  expect(savedOriginal.ok()).toBe(true)
  const originalData = (await savedOriginal.json()) as { extras: unknown }
  expect(
    quizExtrasV2Schema.parse(originalData.extras).defaults.showTheme,
  ).toEqual({
    id: "razzia-original",
    version: "1.0.0",
    legacyPolicy: "preserve-saved",
    overrides: { audio: { lobby: { muted: true } } },
  })
})

test("live theme shares all roles, fits five viewports, and restarts voting music only for a new question", async ({
  page,
  browser,
  request,
}, testInfo) => {
  test.setTimeout(150_000)
  await installProbes(page)
  const game = await seed(request, page, { detailed: true })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  const player = await context.newPage()
  await installProbes(player)
  await player.goto(new URL(`/?pin=${game.inviteCode}`, page.url()).href)
  await player.getByPlaceholder("Username here").fill("Theme Alice")
  await player.getByRole("button", { name: "Submit", exact: true }).click()
  const displayContext = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
  })
  const display = await displayContext.newPage()
  await installProbes(display)
  await display.goto(new URL(`/display/${game.gameId}`, page.url()).href)
  for (const surface of [page, player, display]) {
    await expect(surface.getByTestId("tadazz-show")).toHaveAttribute(
      "data-show-theme",
      "tadazz-classic",
    )
  }
  for (const cinematic of [page, display]) {
    const stage = cinematic.getByTestId("tadazz-show")
    await expect(stage).toHaveCount(1)
    await expect(stage.getByTestId("tadazz-stage")).toHaveCount(1)
    await expect(stage.getByTestId("tadazz-stage")).toBeVisible()
  }
  await expect(player.getByTestId("tadazz-show")).toHaveAttribute(
    "data-native-layout",
    "true",
  )
  await page.bringToFront()
  await page.getByRole("button", { name: "Start", exact: true }).click()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-voting-open",
    "true",
    { timeout: 30_000 },
  )
  await expect(
    display.locator('.choice-slot[data-testid^="tadazz-card-"]'),
  ).toHaveCount(2)
  await expect(page.getByTestId("audio-cue-player-state")).toHaveAttribute(
    "data-audio-url",
    PLATFORM_CUE_URLS.answersMusic,
  )
  const enable = page.getByTestId("host-enable-audio")

  if (await enable.isVisible()) {
    await enable.click()
  }

  const musicBefore = (await probe(page)).plays.filter(
    (item) =>
      item.url.endsWith(PLATFORM_CUE_URLS.answersMusic) && item.time < 0.2,
  ).length
  const hostCards = page
    .getByTestId("tadazz-show")
    .locator('.choice-slot[data-testid^="tadazz-card-"]')
  await expect(hostCards).toHaveCount(2)

  for (const index of [0, 1]) {
    const card = page
      .getByTestId("tadazz-show")
      .getByTestId(`tadazz-card-${index}`)
    await expect(card).toBeVisible()
    await expect(card).toBeDisabled()
    await expect(
      card.getByRole("img", { name: `Choice ${index + 1}`, exact: true }),
    ).toBeVisible()
  }
  await page.getByTestId("host-pause-resume-btn").click()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "true",
  )
  for (const [width, height] of [
    [1920, 1080],
    [1366, 768],
    [800, 600],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await display.setViewportSize({ width, height })
    const dimensions = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
    }))
    expect(dimensions.scrollW).toBeLessThanOrEqual(dimensions.width)
    expect(dimensions.scrollH).toBeLessThanOrEqual(dimensions.height)
    const photo = display
      .getByTestId("tadazz-card-0")
      .locator(".tz-photo-frame")
    const shape = await photo.evaluate((element) => {
      const style = getComputedStyle(element)

      return {
        width: parseFloat(style.width),
        height: parseFloat(style.height),
      }
    })
    expect(Math.abs(shape.width - shape.height)).toBeLessThan(1)
    await display.screenshot({
      path: join(testInfo.outputDir, `question-2-cards-${width}.png`),
    })
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  await display.setViewportSize({ width: 1920, height: 1080 })
  await page.bringToFront()
  await page.getByTestId("host-pause-resume-btn").click()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "false",
  )
  await player.bringToFront()
  const answer = player.getByRole("button", { name: /Choice 1/u })
  await expect(answer).toBeEnabled()
  await answer.click()
  await expect
    .poll(
      async () =>
        (await probe(player)).cues.filter(
          (cue) => cue.name === "answer-submitted",
        ).length,
    )
    .toBe(1)
  await page.waitForTimeout(1200)
  expect(
    (await probe(page)).plays.filter(
      (item) =>
        item.url.endsWith(PLATFORM_CUE_URLS.answersMusic) && item.time < 0.2,
    ),
  ).toHaveLength(musicBefore)
  expect(
    (await probe(player)).cues.filter((cue) => cue.name === "answer-submitted"),
  ).toHaveLength(1)
  await page.bringToFront()
  await endRecordedVote(page, game.hostWire, {
    questionId: game.extras.questionIds[0],
    count: 1,
  })
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-show-scene",
    "results",
  )
  await expect
    .poll(() => latestState(game.hostWire))
    .toMatchObject({
      phase: "responses",
      questionId: game.extras.questionIds[0],
      extras: { voteCompletionReason: "manual" },
    })
  expect(
    (await probe(page)).cues.filter((cue) => cue.name === "vote-locked"),
  ).toHaveLength(0)
  await expect
    .poll(
      async () =>
        (await probe(page)).cues.filter((cue) => cue.name === "timer-ended")
          .length,
    )
    .toBe(1)
  expect(
    (await probe(page)).plays.filter((item) =>
      item.url.includes("tadazz-timer-end-"),
    ),
  ).toHaveLength(1)
  await page.getByTestId("host-next-screen-btn").click()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-voting-open",
    "true",
    { timeout: 30_000 },
  )
  await expect(
    display.locator('.choice-slot[data-testid^="tadazz-card-"]'),
  ).toHaveCount(3)
  const musicAfter = (await probe(page)).plays.filter(
    (item) =>
      item.url.endsWith(PLATFORM_CUE_URLS.answersMusic) && item.time < 0.2,
  ).length
  await testInfo.attach("audio-question-transitions.json", {
    body: JSON.stringify(await probe(page), null, 2),
    contentType: "application/json",
  })
  expect(musicAfter).toBe(musicBefore + 1)
  await display.reload()
  await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
    "data-show-theme",
    "tadazz-classic",
  )
  await expect(
    display.locator('.choice-slot[data-testid^="tadazz-card-"]'),
  ).toHaveCount(3)
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-show-scene",
    "results",
    { timeout: 30_000 },
  )
  await expect
    .poll(() => latestState(game.hostWire))
    .toMatchObject({
      phase: "responses",
      questionId: game.extras.questionIds[1],
      extras: { voteCompletionReason: "elapsed" },
    })
  await expect
    .poll(
      async () =>
        (await probe(page)).cues.filter((cue) => cue.name === "timer-ended")
          .length,
    )
    .toBe(2)
  expect(
    (await probe(page)).plays.filter((item) =>
      item.url.includes("tadazz-timer-end-"),
    ),
  ).toHaveLength(2)
  for (const surface of [page, player, display]) {
    const evidence = await probe(surface)
    expect(evidence.frames).toBeGreaterThan(0)
    expect(evidence.legacy).toBe(0)
    expect(evidence.wrongBackground).toBe(0)
  }
  await page.screenshot({
    path: join(testInfo.outputDir, "question-3-cards-zero-results.png"),
  })
  await page.getByTestId("host-next-screen-btn").click()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-voting-open",
    "true",
    { timeout: 30_000 },
  )
  await expect(
    display.locator('.choice-slot[data-testid^="tadazz-card-"]'),
  ).toHaveCount(4)
  const identityBeforePause = await page
    .getByTestId("audio-cue-player-state")
    .getAttribute("data-audio-identity")
  await page.getByTestId("host-pause-resume-btn").click()
  await expect(page.getByTestId("audio-cue-player-state")).toHaveAttribute(
    "data-audio-paused",
    "true",
  )
  await page.getByTestId("host-pause-resume-btn").click()
  await expect(page.getByTestId("audio-cue-player-state")).toHaveAttribute(
    "data-audio-paused",
    "false",
  )
  expect(
    await page
      .getByTestId("audio-cue-player-state")
      .getAttribute("data-audio-identity"),
  ).toBe(identityBeforePause)
  await page.getByTestId("host-restart-question-btn").click()
  await page.getByTestId("confirm-restart-question-btn").click()
  await expect(page.getByTestId("audio-cue-player-state")).not.toHaveAttribute(
    "data-audio-identity",
    identityBeforePause ?? "missing-identity",
  )
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-voting-open",
    "true",
    { timeout: 30_000 },
  )
  await expect(
    display.locator('.choice-slot[data-testid^="tadazz-card-"]'),
  ).toHaveCount(4)
  await page.getByTestId("host-skip-question-btn").click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Skip Question", exact: true })
    .click()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-voting-open",
    "true",
    { timeout: 30_000 },
  )
  await expect(
    display.locator('.choice-slot[data-testid^="tadazz-card-"]'),
  ).toHaveCount(5)
  await expect.poll(() => cardOpacity(display, 4)).toBeGreaterThan(0.98)
  await page.getByTestId("host-pause-resume-btn").click()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "true",
  )
  await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "true",
  )
  for (const [width, height] of [
    [1920, 1080],
    [1366, 768],
    [800, 600],
    [390, 844],
    [320, 568],
  ]) {
    await display.setViewportSize({ width, height })
    await expect(
      display.locator('.choice-slot[data-testid^="tadazz-card-"]'),
    ).toHaveCount(5)
    await expect(display.getByTestId("tadazz-question-panel")).toContainText(
      "Theme question 4",
    )
    await expect.poll(() => cardOpacity(display, 4)).toBeGreaterThan(0.98)
    await display.screenshot({
      path: join(testInfo.outputDir, `question-5-cards-${width}.png`),
    })
    expect(
      await display.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight,
      ),
    ).toBe(true)
  }
  await expect
    .poll(
      async () =>
        (await probe(page)).cues.filter((cue) => cue.name === "timer-ended")
          .length,
    )
    .toBe(2)
  await page.getByTestId("host-pause-resume-btn").click()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-game-paused",
    "false",
  )
  await page.getByTestId("host-end-timer-btn").click()
  await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
    "data-show-scene",
    "results",
  )
  await expect
    .poll(() => latestState(game.hostWire))
    .toMatchObject({
      phase: "responses",
      questionId: game.extras.questionIds[3],
      extras: { voteCompletionReason: "manual" },
    })
  await expect
    .poll(
      async () =>
        (await probe(page)).cues.filter((cue) => cue.name === "timer-ended")
          .length,
    )
    .toBe(3)
  expect(
    (await probe(page)).cues.filter((cue) => cue.name === "vote-locked"),
  ).toHaveLength(0)
  expect(
    (await probe(page)).plays.filter((item) =>
      item.url.includes("tadazz-timer-end-"),
    ),
  ).toHaveLength(3)
  await testInfo.attach("complete-audio-trace.json", {
    body: JSON.stringify(
      {
        host: await probe(page),
        player: await probe(player),
        display: await probe(display),
      },
      null,
      2,
    ),
    contentType: "application/json",
  })
  await context.close()
  await displayContext.close()
})
