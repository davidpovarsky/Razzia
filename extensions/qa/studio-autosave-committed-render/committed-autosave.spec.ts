import { expect, test, type Request } from "@playwright/test"
import type { AutosaveFixtureObservation } from "./fixture"

interface CapturedSave {
  payload: Record<string, unknown>
  note: string
  expectedRevision: number
  baseDigest: string
  authorization: string | undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function captureSave(request: Request): CapturedSave {
  const payload: unknown = request.postDataJSON()

  if (
    !isRecord(payload) ||
    !isRecord(payload.extras) ||
    !isRecord(payload.extras.authoring) ||
    typeof payload.extras.authoring.showNote !== "string" ||
    typeof payload.extras.baseDigest !== "string" ||
    !/^[a-f0-9]{64}$/u.test(payload.extras.baseDigest) ||
    typeof payload.expectedRevision !== "number" ||
    !Number.isInteger(payload.expectedRevision) ||
    payload.expectedRevision < 1
  ) {
    throw new Error("Unexpected real composite PUT shape")
  }

  return {
    payload,
    note: payload.extras.authoring.showNote,
    expectedRevision: payload.expectedRevision,
    baseDigest: payload.extras.baseDigest,
    authorization: request.headers().authorization,
  }
}

test("Autosave uses committed extras across a suspended transition and cancels on unmount", async ({
  page,
}) => {
  const saves: CapturedSave[] = []
  const unexpectedRequests: string[] = []
  const pageErrors: string[] = []
  const compositePath =
    "/api/extensions/quizzes/autosave-committed-render-fixture"

  page.on("pageerror", (error) => pageErrors.push(error.message))
  await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") })
  await page.route("**/api/**", async (route) => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname

    if (request.method() === "GET" && pathname === "/api/themes/catalog") {
      // The actual catalog provider's documented installer-off branch.
      await route.fulfill({ status: 404, json: {} })

      return
    }

    if (request.method() === "GET" && pathname === compositePath) {
      const response = await page.evaluate(() => {
        const fixture = window.__tadazzAutosaveFixture

        if (!fixture) {
          throw new Error("Fixture bridge was not initialized")
        }

        return fixture.initialComposite()
      })
      await route.fulfill({ status: 200, json: response })

      return
    }

    if (request.method() === "PUT" && pathname === compositePath) {
      const captured = captureSave(request)
      saves.push(captured)
      await route.fulfill({
        status: 200,
        json: {
          quizId: "autosave-committed-render-fixture",
          revision: captured.expectedRevision + 1,
          baseDigest: captured.baseDigest,
        },
      })

      return
    }

    unexpectedRequests.push(request.method() + " " + pathname)
    await route.abort("blockedbyclient")
  })

  const observe = (): Promise<AutosaveFixtureObservation> =>
    page.evaluate(() => {
      const fixture = window.__tadazzAutosaveFixture

      if (!fixture) {
        throw new Error("Fixture bridge was not initialized")
      }

      return fixture.observe()
    })

  await page.goto("/?lng=en")
  await expect.poll(observe).toMatchObject({
    mounted: true,
    committed: {
      note: "baseline",
      canSave: true,
      isSaving: false,
      dirty: false,
      formDirty: false,
      snapshotReady: true,
    },
  })
  // Loading uses the real providers before the clock is paused. No dirty save
  // is armed during this initial jump.
  await page.clock.pauseAt(new Date("2030-01-01T00:01:00Z"))
  const seed = await page.evaluate(() => {
    const fixture = window.__tadazzAutosaveFixture

    if (!fixture) {
      throw new Error("Fixture bridge was not initialized")
    }

    return {
      composite: fixture.initialComposite(),
      values: fixture.expectedValues(),
    }
  })
  expect(saves).toHaveLength(0)

  // Commit A through the real React extras setter. RHF values remain unchanged.
  await page.getByRole("button", { name: "Commit A", exact: true }).click()
  await expect.poll(observe).toMatchObject({
    committed: {
      note: "A",
      canSave: true,
      isSaving: false,
      dirty: true,
      formDirty: false,
      snapshotReady: true,
    },
  })
  // Let the independent 350 ms local-draft timer settle before creating the
  // suspended render. The production autosave timer still has 1,000 ms left.
  await page.clock.runFor(400)
  expect(saves).toHaveLength(0)

  await page.getByRole("button", { name: "Suspend B transition" }).click()
  await expect.poll(observe).toMatchObject({
    suspendedAfterSaveHook: true,
    committed: { note: "A", formDirty: false },
  })
  await expect(page.getByTestId("committed-note")).toHaveText("A")
  await expect(page.getByTestId("suspense-fallback")).toHaveCount(0)
  const suspended = await observe()
  expect(suspended.committedNotes).not.toContain("B")
  expect(suspended.suspendedAtCommit).toBe(suspended.commitCount)

  await page.clock.runFor(999)
  // A hidden intervening commit could republish the old render-time ref and
  // make the negative control nondiscriminating. Require the suspended window.
  expect((await observe()).commitCount).toBe(suspended.commitCount)
  expect(saves).toHaveLength(0)
  await page.clock.runFor(1)
  await expect.poll(() => saves.length).toBe(1)

  const first = saves.at(0)

  if (!first) {
    throw new Error("The real autosave PUT was not captured")
  }

  expect(first.note).toBe("A")
  expect(first.expectedRevision).toBe(1)
  expect(first.baseDigest).toBe(seed.composite.baseDigest)
  expect(first.authorization).toMatch(/^Bearer autosave-fixture\./u)
  expect(first.payload.quizz).toEqual(seed.values)
  expect(first.payload.extras).toMatchObject({
    schemaVersion: 2,
    quizId: seed.composite.quizId,
    questionIds: seed.composite.extras?.questionIds,
    authoring: { showNote: "A" },
  })
  expect((await observe()).committedNotes).not.toContain("B")
  await expect.poll(observe).toMatchObject({
    committed: { note: "A", isSaving: false, dirty: false, formDirty: false },
  })

  // Positive control: once B commits, the next real save must contain B and
  // retain the server revision returned by the first save.
  await page.getByRole("button", { name: "Release B" }).click()
  await expect.poll(observe).toMatchObject({
    committed: {
      note: "B",
      canSave: true,
      isSaving: false,
      dirty: true,
      formDirty: false,
      snapshotReady: true,
    },
  })
  await page.clock.runFor(1399)
  expect(saves).toHaveLength(1)
  await page.clock.runFor(1)
  await expect.poll(() => saves.length).toBe(2)

  const second = saves.at(1)

  if (!second) {
    throw new Error("The committed-B PUT was not captured")
  }

  expect(second.note).toBe("B")
  expect(second.expectedRevision).toBe(2)
  expect(second.baseDigest).toBe(seed.composite.baseDigest)
  expect(second.payload.quizz).toEqual(seed.values)
  expect(second.payload.extras).toMatchObject({
    questionIds: seed.composite.extras?.questionIds,
    authoring: { showNote: "B" },
  })
  await expect.poll(observe).toMatchObject({
    committed: { note: "B", isSaving: false, dirty: false, formDirty: false },
  })

  // Cleanup control: commit another valid extras edit, then unmount while its
  // original 1,400 ms timer is armed. No manual save or replacement callback.
  await page.getByRole("button", { name: "Commit C", exact: true }).click()
  await expect.poll(observe).toMatchObject({
    committed: { note: "C", dirty: true, formDirty: false },
  })
  await page.clock.runFor(400)
  await page.getByRole("button", { name: "Unmount editor" }).click()
  await expect(page.getByTestId("unmounted")).toBeVisible()
  await expect.poll(observe).toMatchObject({ mounted: false })
  await page.clock.runFor(2000)
  expect(saves).toHaveLength(2)
  expect(saves.map((entry) => entry.note)).toEqual(["A", "B"])
  expect(unexpectedRequests).toEqual([])
  expect(pageErrors).toEqual([])
})
