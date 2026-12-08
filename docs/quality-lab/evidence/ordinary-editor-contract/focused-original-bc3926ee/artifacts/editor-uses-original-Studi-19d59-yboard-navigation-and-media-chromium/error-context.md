# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: editor.spec.ts >> uses original Studio controls for every card kind, keyboard navigation and media
- Location: tests/editor.spec.ts:522:1

# Error details

```
Error: expect(locator).toBeFocused() failed

Locator:  getByTestId('studio-card-type-select')
Expected: focused
Received: inactive
Timeout:  20000ms

Call log:
  - Expect "toBeFocused" getByTestId('studio-card-type-select') with timeout 20000ms
  - waiting for getByTestId('studio-card-type-select')
    43 × locator resolved to <select aria-label="Screen type" class="studio-card-type-select" data-testid="studio-card-type-select">…</select>
       - unexpected value "inactive"

```

```yaml
- combobox "Screen type":
  - option "Quiz question"
  - option "Poll" [selected]
  - option "Media"
  - option "Animation"
  - option "Transition"
  - option "Opening"
  - option "Closing"
  - option "Countdown"
  - option "Leaderboard"
  - option "Interim Results"
  - option "Answer Recap"
```

# Test source

```ts
  448 |   await cardTypeSelect(page).selectOption("quiz")
  449 |   await openQuestionSettings(page)
  450 | 
  451 |   await expect(
  452 |     settings.getByRole("heading", { name: t("quizz:question.config.scoring") }),
  453 |   ).toBeVisible()
  454 |   await closeQuestionSettings(page)
  455 |   await expect(solutionPicker(page, 1)).toHaveAttribute("aria-pressed", "true")
  456 |   await saveQuizz(page)
  457 | 
  458 |   expect(readQuizz(subject)).toMatchObject({
  459 |     gameMode: "quiz",
  460 |     questions: [{ solutions: [1] }],
  461 |   })
  462 | })
  463 | 
  464 | test("refuses to save a quizz without a title", async ({ page }) => {
  465 |   await page.getByRole("button", { name: t("manager:quizz.create") }).click()
  466 |   await page.getByPlaceholder(t("quizz:titleQuizzPlaceholder")).fill("")
  467 |   await page.getByPlaceholder(t("quizz:question.placeholder")).fill("Question")
  468 |   await answerInput(page, 0).fill("A")
  469 |   await answerInput(page, 1).fill("B")
  470 |   await page.getByRole("button", { name: t("common:save") }).click()
  471 | 
  472 |   await expect(page.getByText(t("errors:quizz.subjectEmpty"))).toBeVisible()
  473 |   await expect(page).toHaveURL(/\/manager\/quizz$/u)
  474 | })
  475 | 
  476 | test("keeps the number settings within their limits", async ({ page }) => {
  477 |   const subject = uniqueSubject("Limits")
  478 | 
  479 |   await page.getByRole("button", { name: t("manager:quizz.create") }).click()
  480 |   await page.getByPlaceholder(t("quizz:titleQuizzPlaceholder")).fill(subject)
  481 |   await page.getByPlaceholder(t("quizz:question.placeholder")).fill("Question")
  482 |   await answerInput(page, 0).fill("A")
  483 |   await answerInput(page, 1).fill("B")
  484 | 
  485 |   await expectAdvancedEditor(page)
  486 |   const settings = await openQuestionSettings(page)
  487 |   await expect(settings.getByTestId("system-question-lead-in")).toHaveText("2")
  488 |   await expect(
  489 |     settings.getByRole("spinbutton", {
  490 |       name: t("quizz:question.config.questionDisplay"),
  491 |       exact: true,
  492 |     }),
  493 |   ).toHaveCount(0)
  494 | 
  495 |   const fields = [
  496 |     [t("quizz:question.config.answerTime"), "1", "5"],
  497 |     [t("quizz:question.config.maxPoints"), "-50", "0"],
  498 |   ] as const
  499 | 
  500 |   await fields.reduce(
  501 |     (previous, [label, typed, expected]) =>
  502 |       previous.then(async () => {
  503 |         const input = numberSetting(page, label)
  504 | 
  505 |         await input.fill(typed)
  506 |         await input.blur()
  507 |         await expect(input).toHaveValue(expected)
  508 |       }),
  509 |     Promise.resolve(),
  510 |   )
  511 | 
  512 |   await closeQuestionSettings(page)
  513 |   await saveQuizz(page)
  514 | 
  515 |   expect(readQuizz(subject)?.questions[0]).toMatchObject({
  516 |     cooldown: 2,
  517 |     time: 5,
  518 |     maxPoints: 0,
  519 |   })
  520 | })
  521 | 
  522 | test("uses original Studio controls for every card kind, keyboard navigation and media", async ({
  523 |   page,
  524 | }, info) => {
  525 |   await page.getByRole("button", { name: t("manager:quizz.create") }).click()
  526 |   await expectAdvancedEditor(page)
  527 |   const kindSelect = cardTypeSelect(page)
  528 |   await expect(kindSelect).toHaveAccessibleName("Screen type")
  529 |   const kinds = [
  530 |     "quiz",
  531 |     "survey",
  532 |     "media",
  533 |     "animation",
  534 |     "transition",
  535 |     "opening",
  536 |     "closing",
  537 |     "countdown",
  538 |     "leaderboard",
  539 |     "interimResults",
  540 |     "answerRecap",
  541 |   ]
  542 |   for (const kind of kinds) {
  543 |     await expect(kindSelect.locator(`option[value="${kind}"]`)).toHaveCount(1)
  544 |   }
  545 |   await expect(kindSelect.locator("option")).toHaveCount(kinds.length)
  546 |   await kindSelect.focus()
  547 |   await kindSelect.press("ArrowDown")
> 548 |   await expect(kindSelect).toBeFocused()
      |                            ^ Error: expect(locator).toBeFocused() failed
  549 |   await expect(kindSelect).toHaveValue("survey")
  550 |   await kindSelect.press("ArrowUp")
  551 |   await expect(kindSelect).toBeFocused()
  552 |   await expect(kindSelect).toHaveValue("quiz")
  553 |   await page.getByTestId("answer-mode-0-both").click()
  554 |   await expect(page.getByTestId("answer-mode-0-both")).toHaveAttribute(
  555 |     "data-state",
  556 |     "on",
  557 |   )
  558 |   const imageAction = page.getByTestId("answer-pick-image-0")
  559 |   expect(
  560 |     await imageAction.evaluate(
  561 |       (element) => getComputedStyle(element).fontFamily,
  562 |     ),
  563 |   ).toContain("Rubik Variable")
  564 |   expect(
  565 |     await imageAction.evaluate(
  566 |       (element) => getComputedStyle(element).borderRadius,
  567 |     ),
  568 |   ).toBe("8px")
  569 |   await imageAction.click()
  570 |   await expect(page.getByRole("dialog")).toBeVisible()
  571 |   await expect(page.getByTestId("media-scope-all")).toBeVisible()
  572 |   await expect(page.locator('[data-control-source="standalone"]')).toHaveCount(
  573 |     0,
  574 |   )
  575 |   await page.screenshot({ path: info.outputPath("native-media-controls.png") })
  576 |   await page.keyboard.press("Escape")
  577 |   await expect(page.getByRole("dialog")).toHaveCount(0)
  578 |   await page.setViewportSize({ width: 800, height: 900 })
  579 |   expect(
  580 |     await page.evaluate(
  581 |       () => document.documentElement.scrollWidth <= innerWidth + 1,
  582 |     ),
  583 |   ).toBe(true)
  584 |   await expect(kindSelect).toHaveValue("quiz")
  585 |   await page.screenshot({ path: info.outputPath("native-editor-narrow.png") })
  586 | })
  587 | 
```