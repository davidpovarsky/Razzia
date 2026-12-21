import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { join } from "node:path"
import { request, type FullConfig } from "@playwright/test"
import { quizzValidator } from "@razzia/common/validators/quizz"
import { computeCanonicalBaseDigest } from "@razzia/extensions/core"
import { getPublicDemo } from "../../../../extensions/src/core/show-library/public-demo-catalogue"
import { preflightShowImport } from "../../../../extensions/src/core/show-import-preflight"
import { quizExtrasV2Schema } from "../../../../extensions/src/core/studio-timeline-schema"
import { MANAGER_PASSWORD } from "../../utils/constants"
import { readSchoolRun, writePrivateJson } from "./owned-run"
import {
  array,
  assertAuthoredSchool,
  assertNativeQuestions,
  assertSchoolLibraryListing,
  record,
  SCHOOL_THEME,
  SCHOOL_TIMELINE_KINDS,
  SCHOOL_TITLE,
  text,
} from "./oracles"

const jsonValue = (value: unknown): unknown => JSON.parse(JSON.stringify(value))
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex")

export default async function seedSchoolNative(config: FullConfig) {
  assert.equal(config.projects.length, 2)
  assert.deepEqual(
    config.projects.map((project) => project.name),
    ["chromium", "webkit-ipad"],
  )
  assert(
    config.projects.every(
      (project) => project.use.baseURL === "http://127.0.0.1:3010",
    ),
  )
  const owned = readSchoolRun()
  const receipt: Record<string, unknown> = {
    kind: "school-native-genuine-import-v1",
    passed: false,
    endpoint: "POST /api/extensions/import",
    originalPublicId: "classroom",
    sourceMutation: false,
    gameSpeed: 1,
    questions: 8,
    timelineCards: 12,
    mailOrProviderActionRequested: false,
    syntheticParticipantsOnly: true,
  }
  const api = await request.newContext({
    baseURL: "http://127.0.0.1:3010",
    timeout: 20_000,
  })

  try {
    const demo = getPublicDemo("classroom")
    assert(demo)
    assert.equal(demo.metadata.id, "classroom")
    assert.equal(demo.metadata.questionCount, 8)
    assertAuthoredSchool(demo.show)
    receipt.authoredShowSha256 = hash(demo.show)
    const preflight = preflightShowImport(
      JSON.stringify(demo.show),
      "classroom.tada.json",
    )
    assert.equal(preflight.ok, true)
    assert.deepEqual(preflight.issues, [])
    assert(preflight.normalizedBundleDraft)
    assert(preflight.summary)
    assert.equal(preflight.summary.totalCards, 12)
    assert.equal(preflight.summary.questionCount, 8)
    assert.equal(preflight.summary.quizCount, 7)
    assert.equal(preflight.summary.surveyCount, 1)
    const bundle = preflight.normalizedBundleDraft
    const expectedQuiz = quizzValidator.parse(bundle.quizz)
    const expectedExtras = quizExtrasV2Schema.parse(bundle.extras)
    assertNativeQuestions(expectedQuiz)
    assert.deepEqual(
      expectedExtras.timeline.map((step) => step.kind),
      SCHOOL_TIMELINE_KINDS,
    )
    assert.deepEqual(expectedExtras.defaults.showTheme, {
      ...SCHOOL_THEME,
      overrides: {},
    })
    assert.equal(expectedExtras.defaults.leaderboardPolicy, "cardOnly")

    const mode = await api.get("/api/auth/mode")
    assert.equal(mode.status(), 200)
    assert.deepEqual(await mode.json(), {
      accountsEnabled: false,
      socialProviders: [],
    })
    const login = await api.post("/api/auth/manager", {
      data: { password: MANAGER_PASSWORD },
    })
    assert.equal(login.status(), 200)
    const session = record(await login.json())
    assert.equal(session.role, "manager")
    const token = text(session.token)
    assert(token.length > 32)
    const headers = { Authorization: `Bearer ${token}` }
    const before = await api.get("/api/quizz", { headers })
    assert.equal(before.status(), 200)
    assert.equal(
      array(record(await before.json()).quizz)
        .map(record)
        .filter((row) => row.subject === SCHOOL_TITLE).length,
      0,
    )
    const importStartedAt = Date.now()
    const importedResponse = await api.post("/api/extensions/import", {
      headers,
      data: bundle,
    })
    assert.equal(importedResponse.status(), 201)
    const imported = record(await importedResponse.json())
    const quizId = text(imported.quizId)
    assert.match(quizId, /^[A-Za-z0-9_-]+$/u)
    assert.equal(imported.revision, 1)
    assert.match(text(imported.baseDigest), /^[0-9a-f]{64}$/u)
    const baseResponse = await api.get(`/api/quizz/${quizId}`, { headers })
    const extraResponse = await api.get(`/api/extensions/quizzes/${quizId}`, {
      headers,
    })
    assert.equal(baseResponse.status(), 200)
    assert.equal(extraResponse.status(), 200)
    const quiz = quizzValidator.parse(await baseResponse.json())
    const composite = record(await extraResponse.json())
    assert.equal(composite.exists, true)
    const extras = quizExtrasV2Schema.parse(composite.extras)
    assertNativeQuestions(quiz)
    assert.deepEqual(jsonValue(quiz), jsonValue(expectedQuiz))
    assert.equal(composite.quizId, quizId)
    assert.equal(composite.baseDigest, imported.baseDigest)
    assert.equal(computeCanonicalBaseDigest(quiz), imported.baseDigest)
    assert.equal(extras.quizId, quizId)
    assert.equal(extras.revision, 1)
    assert.equal(extras.baseDigest, imported.baseDigest)
    assert.equal(extras.questionIds.length, 8)
    assert.equal(new Set(extras.questionIds).size, 8)
    const originalIds = new Map(
      extras.questionIds.map((id, index) => [
        id,
        expectedExtras.questionIds.at(index),
      ]),
    )
    const normalizedExtras = {
      ...extras,
      quizId: expectedExtras.quizId,
      revision: expectedExtras.revision,
      baseDigest: expectedExtras.baseDigest,
      questionIds: expectedExtras.questionIds,
      perQuestion: Object.fromEntries(
        Object.entries(extras.perQuestion).map(([id, value]) => {
          const original = originalIds.get(id)
          assert(original)

          return [original, value] as const
        }),
      ),
      timeline: extras.timeline.map((step, index) => ({
        ...step,
        id: expectedExtras.timeline.at(index)?.id,
        ...(step.kind === "question"
          ? { questionId: originalIds.get(step.questionId) }
          : {}),
      })),
    }
    assert.deepEqual(jsonValue(normalizedExtras), jsonValue(expectedExtras))
    const after = await api.get("/api/quizz", { headers })
    assert.equal(after.status(), 200)
    const listed: unknown = await after.json()
    const listingWindow = { importStartedAt, listedAt: Date.now() }
    receipt.libraryObservation = listingWindow
    receipt.libraryListing = assertSchoolLibraryListing(listed, {
      quizId,
      ...listingWindow,
    })
    writePrivateJson(join(owned.config, "school-seed.json"), {
      quizId,
      quiz,
      extras,
      authoredShow: demo.show,
      authoredShowSha256: hash(demo.show),
      importedBaseDigest: imported.baseDigest,
    })
    Object.assign(receipt, {
      passed: true,
      importedQuizId: quizId,
      baseDigest: imported.baseDigest,
      genuinePasswordLogins: 1,
      tokenPersistedByFixture: false,
      importedSemanticsPreserved: true,
      normalizedBundleSha256: hash(bundle),
      storedQuizSha256: hash(quiz),
      storedExtrasSha256: hash(extras),
    })
  } catch (error) {
    receipt.error = error instanceof Error ? error.message : String(error)
    throw error
  } finally {
    await api.dispose()
    writePrivateJson(join(owned.evidence, "import-receipt.json"), receipt)
  }

  return () => {
    readSchoolRun()
    writePrivateJson(join(owned.evidence, "global-teardown.json"), {
      finishedAt: new Date().toISOString(),
      globalTeardownReached: true,
      applicationServerTermination:
        "Not asserted here; the outer runner must observe actual groups and ports after Playwright exits",
      configRetainedForOwnedPostExitCustody: true,
    })
  }
}
