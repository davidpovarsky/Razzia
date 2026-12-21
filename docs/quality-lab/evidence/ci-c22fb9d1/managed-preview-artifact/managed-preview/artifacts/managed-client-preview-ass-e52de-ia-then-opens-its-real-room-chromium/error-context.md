# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: managed-client-preview.spec.ts >> assigned client rehearses the canonical installed game with native private media, then opens its real room
- Location: tests/managed-client-preview.spec.ts:73:1

# Error details

```
Error: expect(locator).toHaveAttribute(expected) failed

Locator: locator('[data-testid=package-runtime-frame]').contentFrame().locator('main')
Expected: "chromium-client-preview"
Timeout: 20000ms
Error: element(s) not found

Call log:
  - Expect "toHaveAttribute" locator('[data-testid=package-runtime-frame]').contentFrame().locator('main') with timeout 20000ms
  - waiting for locator('[data-testid=package-runtime-frame]').contentFrame().locator('main')

```

```yaml
- button "Lock the room"
- text: "Game PIN: 837424"
- group "Game screen · Fullscreen":
  - button "Game screen"
  - button "Copy Audience Link"
  - button "Fullscreen"
- button "Exit"
- button "Keyboard shortcuts"
- toolbar "Presentation controls":
  - button "Start"
- text: "JOIN THE SHOW TADAZZ! CALL TO JOIN NUMBER NOT CONFIGURED Game PIN: 837424 Waiting for players"
- status: "CONNECTED: 0"
- button "Mute"
- text: Volume
- slider "Volume": "1"
- button "Pause audio"
- text: Music
- combobox "Music":
  - option "Automatic" [selected]
  - option "Opening intro (12 seconds)"
  - option "Lobby / QR"
  - option "Round start"
  - option "Question before choices"
  - option "Results / interim results"
  - option "Leaderboard / tie"
  - option "Round recap / story"
  - option "Finale"
- button "Changes music for this screen. The next screen resumes automatic music."
- status "Duration": 2:14
- group "Players · Game settings":
  - switch "Allow unregistered participants" [checked]
  - text: Allow unregistered participants
  - paragraph: Control new web and phone participants who are not in this game’s roster. Registered participants and players already admitted can reconnect. Room locking still applies.
  - button "0"
  - button "Game settings"
- tooltip "Game settings":
  - text: Game settings
  - img
```

# Test source

```ts
  398 |     )
  399 |     expect(
  400 |       firstAudio,
  401 |       "the assigned real media element advances while audible",
  402 |     ).not.toBeNull()
  403 |     console.info("QA checkpoint: actual HTML audio decoded and progressing")
  404 |     await controls.click()
  405 |     await page.screenshot({
  406 |       path: join(info.outputDir, "assigned-client-native-preview.png"),
  407 |       fullPage: true,
  408 |     })
  409 |     expect(
  410 |       await page.evaluate(
  411 |         () => document.documentElement.scrollWidth <= innerWidth + 1,
  412 |       ),
  413 |     ).toBe(true)
  414 |     const audioAsset = clientSource.packageContext.assets.find(
  415 |       (asset: { url: string }) => /\.(?:wav|mp3|ogg)$/u.test(asset.url),
  416 |     )
  417 |     expect(audioAsset).toBeDefined()
  418 |     const decoded = await page.evaluate(async (url: string) => {
  419 |       const response = await fetch(url, { credentials: "same-origin" })
  420 |       const bytes = await response.arrayBuffer()
  421 |       const audio = new AudioContext()
  422 |       try {
  423 |         const buffer = await audio.decodeAudioData(bytes.slice(0))
  424 |         return {
  425 |           status: response.status,
  426 |           duration: buffer.duration,
  427 |           channels: buffer.numberOfChannels,
  428 |           rate: buffer.sampleRate,
  429 |         }
  430 |       } finally {
  431 |         await audio.close()
  432 |       }
  433 |     }, audioAsset.url)
  434 |     expect(decoded.status).toBe(200)
  435 |     expect(decoded.duration).toBeGreaterThan(0.5)
  436 |     expect(decoded.channels).toBeGreaterThan(0)
  437 |     await viewer.getByTestId("game-viewer-close").click()
  438 |     console.info("QA checkpoint: private media decoded; closing preview")
  439 |     await expect(native).toHaveCount(0)
  440 |     await expect
  441 |       .poll(() =>
  442 |         page.evaluate(() =>
  443 |           (
  444 |             window as unknown as { __qaPreviewAudio: HTMLMediaElement[] }
  445 |           ).__qaPreviewAudio.every((audio) => audio.paused),
  446 |         ),
  447 |       )
  448 |       .toBe(true)
  449 |     expect(
  450 |       await (await request.get(`/api/quizz/${quizId}`, { headers })).json(),
  451 |     ).toEqual(original)
  452 |     expect(
  453 |       await (
  454 |         await request.get(`/api/extensions/quizzes/${quizId}`, { headers })
  455 |       ).json(),
  456 |     ).toEqual(originalSidecar)
  457 |     let launchedRoom: { gameId: string; inviteCode: string } | undefined
  458 |     await page.route(
  459 |       `**/api/client-access/games/${quizId}/launch`,
  460 |       async (route) => {
  461 |         const response = await route.fetch()
  462 |         launchedRoom = await response.json()
  463 |         await route.fulfill({ response })
  464 |       },
  465 |       { times: 1 },
  466 |     )
  467 |     const launched = page.waitForResponse((response) =>
  468 |       new URL(response.url()).pathname.endsWith(`/games/${quizId}/launch`),
  469 |     )
  470 |     await page.getByRole("button", { name: "Open game", exact: true }).click()
  471 |     console.info("QA checkpoint: launching original assigned room")
  472 |     expect((await launched).status()).toBe(201)
  473 |     await page.getByTestId("platform-opening-start").click({ timeout: 60_000 })
  474 |     await page.getByTestId("platform-opening-skip").click()
  475 |     await page
  476 |       .getByRole("button", { name: "Game settings", exact: true })
  477 |       .click()
  478 |     const settings = page.getByRole("dialog")
  479 |     const allAnswered = settings.getByTestId("settings-end-on-all-answered")
  480 |     if ((await allAnswered.getAttribute("aria-checked")) === "true")
  481 |       await allAnswered.click()
  482 |     await expect(allAnswered).toHaveAttribute("aria-checked", "false")
  483 |     const advance = settings.getByRole("switch", {
  484 |       name: "Auto-advance",
  485 |       exact: true,
  486 |     })
  487 |     if ((await advance.getAttribute("aria-checked")) === "true")
  488 |       await advance.click()
  489 |     await expect(advance).toHaveAttribute("aria-checked", "false")
  490 |     await settings.getByRole("button", { name: "Save", exact: true }).click()
  491 |     await expect(settings).toBeHidden()
  492 |     await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
  493 |       "data-show-theme",
  494 |       `fixture-${style}`,
  495 |     )
  496 |     await expect(
  497 |       page.frameLocator("[data-testid=package-runtime-frame]").locator("main"),
> 498 |     ).toHaveAttribute("data-theme-layout", style)
      |       ^ Error: expect(locator).toHaveAttribute(expected) failed
  499 |     const guestJoin = page.getByTestId("host-guest-join-toggle")
  500 |     if ((await guestJoin.getAttribute("aria-checked")) !== "true")
  501 |       await guestJoin.click()
  502 |     await expect(guestJoin).toHaveAttribute("aria-checked", "true")
  503 |     const popup = page.waitForEvent("popup")
  504 |     await page.getByTestId("host-open-display-btn").click()
  505 |     const display = await popup
  506 |     const displayStates = await observeStates(display)
  507 |     await display.waitForLoadState("domcontentloaded", { timeout: 60_000 })
  508 |     display.on("pageerror", (error) => errors.push(error.message))
  509 |     await display.setViewportSize({ width: 1280, height: 720 })
  510 |     await expect(display.getByTestId("audience-display")).toHaveAttribute(
  511 |       "data-role",
  512 |       "spectator",
  513 |     )
  514 |     await expect(
  515 |       display.frameLocator("iframe").locator("main"),
  516 |     ).toHaveAttribute("data-theme-layout", style)
  517 |     const participantContext = await browser.newContext({
  518 |       baseURL,
  519 |       ignoreHTTPSErrors: true,
  520 |       isMobile: browserName === "webkit",
  521 |       hasTouch: browserName === "webkit",
  522 |       reducedMotion: browserName === "webkit" ? "reduce" : "no-preference",
  523 |       viewport: { width: 390, height: 844 },
  524 |     })
  525 |     let capturingEmbargo = true
  526 |     const prematureVerdicts: { kind: string }[] = []
  527 |     await participantContext.exposeBinding(
  528 |       "__qaObservedVerdict",
  529 |       (_source, value: { kind: string }) => {
  530 |         if (capturingEmbargo) prematureVerdicts.push(value)
  531 |       },
  532 |     )
  533 |     await participantContext.addInitScript(() => {
  534 |       const observed = window as unknown as {
  535 |         __qaObservedVerdict: (value: { kind: string }) => Promise<void>
  536 |       }
  537 |       let painted = false
  538 |       const observePaint = () => {
  539 |         if (
  540 |           !painted &&
  541 |           document.querySelector(
  542 |             '[data-testid="native-razzia-player-result"], [data-testid="tadazz-screen-player-result"]',
  543 |           )
  544 |         ) {
  545 |           painted = true
  546 |           void observed.__qaObservedVerdict({ kind: "native-verdict-painted" })
  547 |         }
  548 |         requestAnimationFrame(observePaint)
  549 |       }
  550 |       requestAnimationFrame(observePaint)
  551 |       window.addEventListener("message", (event) => {
  552 |         const message = event.data as
  553 |           { type?: string; snapshot?: { personalResult?: unknown } } | undefined
  554 |         if (
  555 |           (message?.type === "BOOTSTRAP" ||
  556 |             message?.type === "STATE_SNAPSHOT") &&
  557 |           message.snapshot?.personalResult
  558 |         ) {
  559 |           void observed.__qaObservedVerdict({ kind: "package-personal-result" })
  560 |         }
  561 |       })
  562 |       window.addEventListener("tadazz:sfx", (event) => {
  563 |         const detail = (event as CustomEvent<{ name?: string }>).detail
  564 |         if (detail?.name === "personal-correct")
  565 |           void observed.__qaObservedVerdict({ kind: "personal-correct-cue" })
  566 |       })
  567 |     })
  568 |     let pausedResultMs: number | undefined
  569 |     try {
  570 |       const player = await participantContext.newPage()
  571 |       const playerStates = await observeStates(player)
  572 |       player.on("pageerror", (error) => errors.push(error.message))
  573 |       await player.goto(`/game?pin=${launchedRoom!.inviteCode}`)
  574 |       await player.getByPlaceholder("Username here").fill("Preview participant")
  575 |       await player.getByRole("button", { name: "Submit", exact: true }).click()
  576 |       console.info("QA checkpoint: synthetic participant submitted native join")
  577 |       await expect(page.getByTestId("host-connected-counter")).toHaveText(
  578 |         /^1(?: \/ \d+)?$/u,
  579 |       )
  580 |       await page.getByRole("button", { name: "Start", exact: true }).click()
  581 |       await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
  582 |         "data-voting-open",
  583 |         "true",
  584 |         { timeout: 40_000 },
  585 |       )
  586 |       await expect(
  587 |         player.frameLocator("iframe").locator(".answers button"),
  588 |       ).toHaveCount(5)
  589 |       await page.getByTestId("host-pause-resume-btn").click()
  590 |       for (const surface of [page, display, player]) {
  591 |         await expect(surface.getByTestId("tadazz-show")).toHaveAttribute(
  592 |           "data-game-paused",
  593 |           "true",
  594 |         )
  595 |       }
  596 |       await expect(
  597 |         player.frameLocator("iframe").locator(".answers button").first(),
  598 |       ).toBeDisabled()
```