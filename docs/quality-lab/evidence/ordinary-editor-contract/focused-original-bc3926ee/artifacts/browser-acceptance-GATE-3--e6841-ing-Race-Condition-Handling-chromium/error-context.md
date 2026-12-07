# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: browser-acceptance.spec.ts >> GATE 3: Browser Acceptance & Real-World UI Verification >> Scenario 2: Asynchronous Sidecar-Loading Race Condition Handling
- Location: tests/browser-acceptance.spec.ts:388:3

# Error details

```
Error: expect(page).toHaveURL(expected) failed

Expected pattern: /\/manager\/config$/u
Received string:  "http://localhost:3000/manager"
Timeout: 20000ms

Call log:
  - Expect "toHaveURL" with timeout 20000ms
    43 × locator resolved to <html lang="en" dir="ltr">…</html>
       - unexpected value "http://localhost:3000/manager"

```

```yaml
- combobox "Change language": EN
- img "TADAZZ"
- main:
  - textbox "Password"
  - button "Submit"
```

```
Error: page.waitForResponse: Target page, context or browser has been closed
```

# Test source

```ts
  347 |     await card3.hover()
  348 |     const deleteBtn = card3.getByRole("button", {
  349 |       name: t("quizz:question.deleteQuestion"),
  350 |       exact: true,
  351 |     })
  352 |     await deleteBtn.click()
  353 |     const confirmDeleteBtn = page.getByRole("button", {
  354 |       name: t("common:delete"),
  355 |     })
  356 |     await expect(confirmDeleteBtn).toBeVisible()
  357 |     await confirmDeleteBtn.click()
  358 | 
  359 |     // 14. Save the modified quiz
  360 |     await saveStudioQuiz(page, actualQuizId)
  361 |     await expect(page.getByTestId("editor-save-status")).toHaveText("Saved")
  362 | 
  363 |     // 15. Verify disk persistence after lifecycle operations
  364 |     const sidecarData2 = JSON.parse(
  365 |       fs.readFileSync(sidecarPath, "utf-8"),
  366 |     ) as typeof sidecarData
  367 |     expect(sidecarData2.revision).toBe(2)
  368 |     expect(sidecarData2.questionIds).toHaveLength(2)
  369 | 
  370 |     const [finalQ0, finalQ1] = sidecarData2.questionIds
  371 |     expect(finalQ0).toBe(initialQ0Id)
  372 |     expect(sidecarData2.perQuestion[finalQ0]?.answerVisuals?.[0]?.alt).toBe(
  373 |       "Hydrogen gas cloud",
  374 |     )
  375 |     expect(finalQ1).not.toBe(finalQ0)
  376 |     expect(sidecarData2.perQuestion[finalQ1]?.answerVisuals?.[0]?.alt).toBe(
  377 |       "Hydrogen gas cloud",
  378 |     )
  379 |     expect(Object.keys(sidecarData2.perQuestion)).toHaveLength(2)
  380 |     expect(sidecarData2.scenes[interludeSceneId!]).toEqual(
  381 |       sidecarData.scenes[interludeSceneId!],
  382 |     )
  383 |     expect(
  384 |       sidecarData2.timeline.filter((item) => item.kind === "transition"),
  385 |     ).toEqual([sidecarData.timeline[1]])
  386 |   })
  387 | 
  388 |   test("Scenario 2: Asynchronous Sidecar-Loading Race Condition Handling", async ({
  389 |     page,
  390 |   }) => {
  391 |     const subject = `Async Race Quizz ${Date.now()}`
  392 |     const quizzId = subject.toLowerCase().replace(/\W+/gu, "-")
  393 | 
  394 |     const imageUrl = seedImage("async-sidecar")
  395 | 
  396 |     // 1. Seed quiz with extension sidecar on disk
  397 |     seedQuizz(subject, {
  398 |       questions: [
  399 |         {
  400 |           type: "single",
  401 |           question: "Original Question One",
  402 |           answers: ["Ans A", "Ans B"],
  403 |           solutions: [0],
  404 |           cooldown: 5,
  405 |           time: 20,
  406 |         },
  407 |       ],
  408 |     })
  409 | 
  410 |     const sidecarDir = join(CONFIG_PATH, "extensions", "quizzes")
  411 |     fs.mkdirSync(sidecarDir, { recursive: true })
  412 |     const qIds = [crypto.randomUUID()]
  413 |     const extras = createDefaultQuizExtras(
  414 |       quizzId,
  415 |       qIds,
  416 |       computeCanonicalBaseDigest(seededQuizz(subject)),
  417 |     )
  418 |     extras.perQuestion[qIds[0]] = {
  419 |       answerVisuals: [
  420 |         {
  421 |           answerIndex: 0,
  422 |           display: "image",
  423 |           url: imageUrl,
  424 |           alt: "Sidecar Photo",
  425 |         },
  426 |       ],
  427 |     }
  428 |     fs.writeFileSync(
  429 |       join(sidecarDir, `${quizzId}.json`),
  430 |       JSON.stringify(extras, null, 2),
  431 |       "utf-8",
  432 |     )
  433 | 
  434 |     // Hold the real composite read before opening the editor. The current Studio
  435 |     // locks editing until identities and extras are ready, preventing this race.
  436 |     let releaseSidecar: () => void = () => undefined
  437 |     const sidecarGate = new Promise<void>((resolve) => {
  438 |       releaseSidecar = resolve
  439 |     })
  440 |     await page.route(`**/api/extensions/quizzes/${quizzId}`, async (route) => {
  441 |       if (route.request().method() === "GET") {
  442 |         await sidecarGate
  443 |       }
  444 | 
  445 |       await route.continue()
  446 |     })
> 447 |     const compositeResponse = page.waitForResponse(
      |                                    ^ Error: page.waitForResponse: Target page, context or browser has been closed
  448 |       (res) =>
  449 |         res.request().method() === "GET" &&
  450 |         new URL(res.url()).pathname === `/api/extensions/quizzes/${quizzId}`,
  451 |     )
  452 |     await openQuizzTab(page)
  453 |     await quizzRow(page, subject)
  454 |       .getByRole("button", { name: t("manager:quizz.edit") })
  455 |       .click()
  456 |     await expect(page).toHaveURL(new RegExp(`/manager/quizz/${quizzId}$`, "u"))
  457 |     const questionInput = page.getByPlaceholder(t("quizz:question.placeholder"))
  458 | 
  459 |     try {
  460 |       await expect(page.getByTestId("studio-load-state")).toBeVisible()
  461 |       await expect(questionInput).toHaveCount(0)
  462 |       await expect(page.getByTestId("editor-save-btn")).toBeDisabled()
  463 |       await expect(
  464 |         page.getByPlaceholder(t("quizz:titleQuizzPlaceholder")),
  465 |       ).toBeDisabled()
  466 |     } finally {
  467 |       releaseSidecar()
  468 |     }
  469 | 
  470 |     expect((await compositeResponse).status()).toBe(200)
  471 |     await expect(page.getByTestId("studio-load-state")).toHaveCount(0)
  472 |     await expect(questionInput).toHaveValue("Original Question One")
  473 |     await questionInput.fill("Question Edited After Sidecar Resolved")
  474 |     const altInput0 = page.getByTestId("answer-alt-input-0")
  475 |     await expect(altInput0).toBeVisible()
  476 |     await expect(altInput0).toHaveValue("Sidecar Photo")
  477 |     await expect(page.getByTestId("answer-image-preview-0")).toHaveAttribute(
  478 |       "src",
  479 |       imageUrl,
  480 |     )
  481 |     expect((await page.request.get(imageUrl)).status()).toBe(200)
  482 |     await expect(questionInput).toHaveValue(
  483 |       "Question Edited After Sidecar Resolved",
  484 |     )
  485 | 
  486 |     // The same composite save must persist both the real edit and its association.
  487 |     await saveStudioQuiz(page, quizzId)
  488 |     await expect(page.getByTestId("editor-save-status")).toHaveText("Saved")
  489 |     const savedBase = JSON.parse(
  490 |       fs.readFileSync(join(CONFIG_PATH, "quizz", `${quizzId}.json`), "utf-8"),
  491 |     ) as { questions: Array<{ question: string }> }
  492 |     expect(savedBase.questions[0].question).toBe(
  493 |       "Question Edited After Sidecar Resolved",
  494 |     )
  495 |     const savedExtras = JSON.parse(
  496 |       fs.readFileSync(join(sidecarDir, `${quizzId}.json`), "utf-8"),
  497 |     ) as {
  498 |       questionIds: string[]
  499 |       perQuestion: Record<string, { answerVisuals?: Array<{ alt: string }> }>
  500 |     }
  501 |     expect(savedExtras.questionIds).toEqual(qIds)
  502 |     expect(savedExtras.perQuestion[qIds[0]]?.answerVisuals?.[0]?.alt).toBe(
  503 |       "Sidecar Photo",
  504 |     )
  505 | 
  506 |     const reloadResponse = page.waitForResponse(
  507 |       (response) =>
  508 |         response.request().method() === "GET" &&
  509 |         new URL(response.url()).pathname ===
  510 |           `/api/extensions/quizzes/${quizzId}`,
  511 |     )
  512 |     await page.reload()
  513 |     expect((await reloadResponse).status()).toBe(200)
  514 |     await expect(questionInput).toHaveValue(
  515 |       "Question Edited After Sidecar Resolved",
  516 |     )
  517 |     await expect(altInput0).toHaveValue("Sidecar Photo")
  518 |     await expect(page.getByTestId("answer-image-preview-0")).toHaveAttribute(
  519 |       "src",
  520 |       imageUrl,
  521 |     )
  522 |   })
  523 | 
  524 |   test("Scenario 3: HTTP 409 Conflict Handling with Two Real Editing Sessions (Cancel, Reload, and Confirmed Force Overwrite)", async ({
  525 |     page: session1,
  526 |     newPage,
  527 |   }) => {
  528 |     const subject = `Conflict 409 Quiz ${Date.now()}`
  529 |     const quizzId = subject.toLowerCase().replace(/\W+/gu, "-")
  530 | 
  531 |     // 1. Seed quiz with sidecar extras (revision 1)
  532 |     seedQuizz(subject, {
  533 |       questions: [
  534 |         {
  535 |           type: "single",
  536 |           question: "Conflict Testing Question",
  537 |           answers: ["Option 1", "Option 2"],
  538 |           solutions: [0],
  539 |           cooldown: 5,
  540 |           time: 20,
  541 |         },
  542 |       ],
  543 |     })
  544 | 
  545 |     const sidecarDir = join(CONFIG_PATH, "extensions", "quizzes")
  546 |     fs.mkdirSync(sidecarDir, { recursive: true })
  547 |     const qIds = [crypto.randomUUID()]
```