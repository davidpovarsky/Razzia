# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: browser-acceptance.spec.ts >> GATE 3: Browser Acceptance & Real-World UI Verification >> Scenario 3: HTTP 409 Conflict Handling with Two Real Editing Sessions (Cancel, Reload, and Confirmed Force Overwrite)
- Location: tests/browser-acceptance.spec.ts:524:3

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 2
Received: 3
```

# Test source

```ts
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
  548 |     const extras = createDefaultQuizExtras(
  549 |       quizzId,
  550 |       qIds,
  551 |       computeCanonicalBaseDigest(seededQuizz(subject)),
  552 |     )
  553 |     extras.leaderboard = { mode: "everyN", everyN: 1 }
  554 |     fs.writeFileSync(
  555 |       join(sidecarDir, `${quizzId}.json`),
  556 |       JSON.stringify(extras, null, 2),
  557 |       "utf-8",
  558 |     )
  559 | 
  560 |     // 2. Open Session 1 and Session 2 on the same quiz
  561 |     await openQuizzTab(session1)
  562 |     await quizzRow(session1, subject)
  563 |       .getByRole("button", { name: t("manager:quizz.edit") })
  564 |       .click()
  565 |     await expect(session1).toHaveURL(
  566 |       new RegExp(`/manager/quizz/${quizzId}$`, "u"),
  567 |     )
  568 | 
  569 |     const session2 = await newPage()
  570 |     await openQuizzTab(session2)
  571 |     await quizzRow(session2, subject)
  572 |       .getByRole("button", { name: t("manager:quizz.edit") })
  573 |       .click()
  574 |     await expect(session2).toHaveURL(
  575 |       new RegExp(`/manager/quizz/${quizzId}$`, "u"),
  576 |     )
  577 | 
  578 |     // 3. Session 1 modifies Leaderboard everyN to 5 and saves (revision becomes 2)
  579 |     await openStudioSettings(session1)
  580 |     const everyN1 = session1.locator('[data-testid="every-n-input"]')
  581 |     await expect(everyN1).toBeVisible()
  582 |     await everyN1.fill("5")
  583 | 
  584 |     await saveStudioQuiz(session1, quizzId)
  585 |     await expect(session1.getByTestId("editor-save-status")).toHaveText("Saved")
  586 | 
  587 |     // Verify disk revision advanced to 2
  588 |     const diskSidecar1 = JSON.parse(
  589 |       fs.readFileSync(join(sidecarDir, `${quizzId}.json`), "utf-8"),
  590 |     ) as { revision: number; leaderboard?: { everyN?: number } }
> 591 |     expect(diskSidecar1.revision).toBe(2)
      |                                   ^ Error: expect(received).toBe(expected) // Object.is equality
  592 |     expect(diskSidecar1.leaderboard?.everyN).toBe(5)
  593 | 
  594 |     // 4. Session 2 (has expectedRevision 1) modifies everyN to 3 and tries to save -> 409 Conflict
  595 |     await openStudioSettings(session2)
  596 |     const everyN2 = session2.locator('[data-testid="every-n-input"]')
  597 |     await expect(everyN2).toBeVisible()
  598 |     await everyN2.fill("3")
  599 | 
  600 |     const conflictPromise = session2.waitForResponse(
  601 |       (res) =>
  602 |         res.url().includes(`/api/extensions/quizzes/${quizzId}`) &&
  603 |         res.status() === 409,
  604 |     )
  605 |     await session2.getByRole("button", { name: t("common:save") }).click()
  606 |     await conflictPromise
  607 | 
  608 |     // Conflict modal must appear
  609 |     const conflictModal = session2.locator('[data-testid="conflict-modal"]')
  610 |     await expect(conflictModal).toBeVisible()
  611 |     await expect(
  612 |       session2.locator('[data-testid="conflict-title"]'),
  613 |     ).toBeVisible()
  614 | 
  615 |     await saveScreenshots(session2, "gate3-editor-conflict-modal.png")
  616 | 
  617 |     // 5. Step A: Test CANCEL in conflict modal
  618 |     const cancelBtn = session2.locator('[data-testid="conflict-cancel-button"]')
  619 |     await expect(cancelBtn).toBeVisible()
  620 |     await cancelBtn.click()
  621 |     await expect(conflictModal).toBeHidden()
  622 |     // Verify user edits are preserved after cancel
  623 |     await expect(everyN2).toHaveValue("3")
  624 | 
  625 |     // 6. Step B: Test RELOAD in conflict modal
  626 |     await session2.getByRole("button", { name: t("common:save") }).click()
  627 |     await expect(conflictModal).toBeVisible()
  628 |     const reloadBtn = session2.locator('[data-testid="conflict-reload-button"]')
  629 |     await expect(reloadBtn).toBeVisible()
  630 |     const [reloaded] = await Promise.all([
  631 |       session2.waitForResponse(
  632 |         (response) =>
  633 |           response.request().method() === "GET" &&
  634 |           new URL(response.url()).pathname ===
  635 |             `/api/extensions/quizzes/${quizzId}`,
  636 |       ),
  637 |       reloadBtn.click(),
  638 |     ])
  639 |     expect(reloaded.status()).toBe(200)
  640 |     await expect(conflictModal).toBeHidden()
  641 |     // Verify latest server value (5) reloaded into form
  642 |     await expect(everyN2).toHaveValue("5")
  643 | 
  644 |     // 7. Step C: Test CONFIRMED FORCE OVERWRITE
  645 |     // Session 1 makes another change and saves (revision becomes 3)
  646 |     await openQuizzTab(session1)
  647 |     await quizzRow(session1, subject)
  648 |       .getByRole("button", { name: t("manager:quizz.edit") })
  649 |       .click()
  650 |     await openStudioSettings(session1)
  651 |     await session1.locator('[data-testid="every-n-input"]').fill("9")
  652 |     await saveStudioQuiz(session1, quizzId)
  653 |     await expect(session1.getByTestId("editor-save-status")).toHaveText("Saved")
  654 | 
  655 |     // Now Session 2 edits everyN to 7 (has expectedRevision 2, server is 3)
  656 |     await everyN2.fill("7")
  657 |     await session2.getByRole("button", { name: t("common:save") }).click()
  658 |     await expect(conflictModal).toBeVisible()
  659 | 
  660 |     // Click Force Overwrite -> Confirmation banner appears
  661 |     const overwriteBtn = session2.locator(
  662 |       '[data-testid="conflict-overwrite-button"]',
  663 |     )
  664 |     await expect(overwriteBtn).toBeVisible()
  665 |     await overwriteBtn.click()
  666 | 
  667 |     const confirmOverwriteBtn = session2.locator(
  668 |       '[data-testid="conflict-confirm-overwrite-button"]',
  669 |     )
  670 |     await expect(confirmOverwriteBtn).toBeVisible()
  671 |     await saveScreenshots(session2, "gate3-editor-conflict-overwrite.png")
  672 | 
  673 |     // Confirm Force Overwrite -> Saves with expectedRevision: null
  674 |     const overwritePromise = session2.waitForResponse(
  675 |       (res) =>
  676 |         res.request().method() === "PUT" &&
  677 |         new URL(res.url()).pathname === `/api/extensions/quizzes/${quizzId}`,
  678 |     )
  679 |     await confirmOverwriteBtn.click()
  680 |     expect((await overwritePromise).status()).toBe(200)
  681 |     await expect(session2).toHaveURL(
  682 |       new RegExp(`/manager/quizz/${quizzId}$`, "u"),
  683 |     )
  684 |     await expect(session2.getByTestId("editor-save-status")).toHaveText("Saved")
  685 | 
  686 |     // Verify disk has overwritten value with incremented revision
  687 |     const diskSidecarFinal = JSON.parse(
  688 |       fs.readFileSync(join(sidecarDir, `${quizzId}.json`), "utf-8"),
  689 |     ) as { revision: number; leaderboard?: { everyN?: number } }
  690 |     expect(diskSidecarFinal.revision).toBe(4)
  691 |     expect(diskSidecarFinal.leaderboard?.everyN).toBe(7)
```