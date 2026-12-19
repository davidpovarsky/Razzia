import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { randomUUID } from "node:crypto"
import type { MiddlewareHandler } from "hono"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  staffEditableShow,
  editableCatalogue,
  getPublicDemo,
} from "../../core/show-library/public-demo-catalogue"
import { CompositeStorageService } from "../storage/service"
import { createStudioNativeAuthoring } from "../storage/studio-authoring"
import { writeSidecar, type StorageInjections } from "../storage/sidecar"
import { installPublicCatalogueGame } from "./public-catalogue-install"
import { createExtensionRoutes } from "./routes"

const roots: string[] = []

function account() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tadazz-gallery-"))
  roots.push(root)
  const quizzes = new Map<string, Record<string, unknown>>()
  const injections: StorageInjections = {
    getPath: (subPath = "") => path.join(root, subPath),
    getQuizzById: (id) => {
      const quiz = quizzes.get(id)

      if (!quiz) {
        throw new Error("Not found")
      }

      return structuredClone(quiz)
    },
    saveQuizz: (input) => {
      const id = randomUUID()
      quizzes.set(id, { id, ...(input as Record<string, unknown>) })

      return { id }
    },
    updateQuizz: (id, input) => {
      if (!quizzes.has(id)) {
        throw new Error("Not found")
      }

      quizzes.set(id, { id, ...(input as Record<string, unknown>) })

      return { id }
    },
    deleteQuizz: (id) => {
      quizzes.delete(id)
    },
  }

  return { injections, quizzes, root }
}

afterEach(() => {
  vi.unstubAllEnvs()
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

import { readPublicPreviewSource } from "./public-preview-source"
describe("public gallery installation", () => {
  it("previews the complete Staff show and installs a single editable copy without dropping notes", () => {
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    const source = readPublicPreviewSource("staff-party")!
    expect(source.show.cards).toHaveLength(43)
    expect(JSON.stringify(source.show)).not.toContain(
      "REQUIRES CREATOR CUSTOMIZATION",
    )
    expect(
      staffEditableShow().cards.filter(
        (c) =>
          "note" in c && c.note?.includes("REQUIRES CREATOR CUSTOMIZATION"),
      ),
    ).toHaveLength(18)
    expect(source.show.defaults?.showTheme?.id).toBe("staff-party")
    const owner = account()
    const first = installPublicCatalogueGame(owner.injections, "staff-party")
    expect(
      installPublicCatalogueGame(owner.injections, "staff-party"),
    ).toMatchObject({ quizzId: first.quizzId, created: false })
    expect(first.editorUrl).toBe(`/manager/quizz/${first.quizzId}`)
  })
  it("imports every public game with its questions and site-wide theme", () => {
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    const owner = account()
    const service = new CompositeStorageService(owner.injections)
    for (const metadata of editableCatalogue) {
      const installed = installPublicCatalogueGame(
        owner.injections,
        metadata.id,
      )
      const saved = service.getCompositeQuiz(installed.quizzId)
      expect(installed.created).toBe(true)
      expect(saved.quizz.subject).toBe(metadata.title)
      expect(saved.extras?.schemaVersion).toBe(2)

      if (saved.extras?.schemaVersion !== 2) {
        throw new Error("Missing native show")
      }

      expect(saved.extras.defaults.showTheme?.id).toBe(metadata.themeId)
      expect(saved.extras.defaults.showTheme?.version).toBe(
        getPublicDemo(metadata.id)?.show.defaults.showTheme.version,
      )
      expect(saved.extras.authoring?.posterUrl).toBe(
        getPublicDemo(metadata.id)?.show.posterUrl,
      )
      expect(saved.quizz.questions).toHaveLength(metadata.questionCount)
      expect(installed.editorUrl).toBe(`/manager/quizz/${installed.quizzId}`)
      expect(installed.launchUrl).toBe(
        `/studio/prepare?quiz=${installed.quizzId}`,
      )
    }
    expect(owner.quizzes.size).toBe(editableCatalogue.length)
  })

  it("reuses only the current account's copy and preserves user edits on repeated clicks", () => {
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    const alice = account(),
      bob = account()
    const first = installPublicCatalogueGame(alice.injections, "great-guessoff")
    const foreign = installPublicCatalogueGame(bob.injections, "great-guessoff")
    expect(first.quizzId).not.toBe(foreign.quizzId)
    const edited = alice.quizzes.get(first.quizzId)!
    edited.subject = "My personalised quiz"
    const next = installPublicCatalogueGame(alice.injections, "great-guessoff")
    expect(next).toMatchObject({ quizzId: first.quizzId, created: false })
    expect(alice.quizzes.get(first.quizzId)?.subject).toBe(
      "My personalised quiz",
    )
    expect(bob.quizzes.get(foreign.quizzId)?.subject).toBe(
      getPublicDemo("great-guessoff")?.metadata.title,
    )
    expect(alice.quizzes.size).toBe(1)
    expect(bob.quizzes.size).toBe(1)
  })

  it("preserves a legacy School copy and installs the current approved revision instead of reopening the old design", () => {
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    const owner = account()
    const service = new CompositeStorageService(owner.injections)
    const first = installPublicCatalogueGame(owner.injections, "classroom")
    const saved = service.getCompositeQuiz(first.quizzId)

    if (saved.extras?.schemaVersion !== 2) {
      throw new Error("Missing native show")
    }

    const old = {
      ...saved.extras,
      defaults: {
        ...saved.extras.defaults,
        showTheme: { id: "school-files", version: "1.0.0", overrides: {} },
      },
      authoring: {
        ...saved.extras.authoring,
        posterUrl: "/tadazz-show/gallery/classroom-backdrop.png",
      },
    }
    writeSidecar(owner.injections.getPath, first.quizzId, old)
    const receiptPath = owner.injections.getPath(
      "extensions/gallery-installs/classroom.json",
    )
    fs.writeFileSync(
      receiptPath,
      JSON.stringify({
        version: 1,
        catalogueId: "classroom",
        quizId: first.quizzId,
      }),
    )
    const oldBytes = fs.readFileSync(
      owner.injections.getPath(`extensions/quizzes/${first.quizzId}.json`),
    )
    const second = installPublicCatalogueGame(owner.injections, "classroom")
    expect(second.created).toBe(true)
    expect(second.quizzId).not.toBe(first.quizzId)
    const current = service.getCompositeQuiz(second.quizzId)
    expect(current.extras).toMatchObject({
      defaults: { showTheme: { id: "school-files", version: "1.1.0" } },
      authoring: { posterUrl: "/tadazz-show/school-files/poster.png" },
    })
    expect(
      fs.readFileSync(
        owner.injections.getPath(`extensions/quizzes/${first.quizzId}.json`),
      ),
    ).toEqual(oldBytes)
    expect(
      installPublicCatalogueGame(owner.injections, "classroom"),
    ).toMatchObject({ quizzId: second.quizzId, created: false })
    expect(owner.quizzes.size).toBe(2)
  })

  it("uses the same engine for native Studio API theme changes and persists cover, IDs, settings and history", () => {
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    const owner = account()
    const service = new CompositeStorageService(owner.injections)
    const installed = installPublicCatalogueGame(owner.injections, "classroom")
    const before = service.getCompositeQuiz(installed.quizzId)

    if (before.extras?.schemaVersion !== 2) {
      throw new Error("Missing native show")
    }

    const studio = createStudioNativeAuthoring(owner.injections)
    const request = {
      expectedRevision: before.extras.revision,
      idempotencyKey: "theme-change-test-key-12345",
      patch: {
        kind: "select-theme" as const,
        theme: { id: "royal-quiz", version: "1.1.0" },
      },
    }
    const result = studio.edit(installed.quizzId, request, "test-owner")
    expect(result.revision).toBe(before.extras.revision + 1)
    const after = service.getCompositeQuiz(installed.quizzId)

    if (after.extras?.schemaVersion !== 2) {
      throw new Error("Missing native show")
    }

    expect(after.quizz).toEqual(before.quizz)
    expect(after.extras.questionIds).toEqual(before.extras.questionIds)
    expect(after.extras.timeline).toEqual(before.extras.timeline)
    expect(after.extras.scenes).toEqual(before.extras.scenes)
    expect(after.extras.audio).toEqual(before.extras.audio)
    expect(after.extras.roster).toEqual(before.extras.roster)
    expect(after.extras.defaults.showTheme).toMatchObject(request.patch.theme)
    expect(after.extras.authoring?.posterUrl).toBe(
      "/tadazz-show/originals/royal-quiz/1.1.0/poster.webp",
    )
    expect(after.extras.defaults.themeHistory).toContainEqual(
      before.extras.defaults.showTheme,
    )
    const reopened: unknown = JSON.parse(
      studio.get(installed.quizzId).authoredShowJson,
    )
    expect(reopened).toMatchObject({
      posterUrl: after.extras.authoring?.posterUrl,
      defaults: { showTheme: request.patch.theme },
    })
    expect(studio.edit(installed.quizzId, request, "test-owner")).toEqual(
      result,
    )
    expect(service.getCompositeQuiz(installed.quizzId).extras?.revision).toBe(
      result.revision,
    )
  })

  it("recovers a saved Story edit if updating the operation receipt fails", () => {
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    const owner = account()
    const installed = installPublicCatalogueGame(owner.injections, "story")
    const studio = createStudioNativeAuthoring(owner.injections)
    const { revision } = studio.get(installed.quizzId)
    const request = {
      expectedRevision: revision,
      idempotencyKey: "story-receipt-recovery-test",
      patch: {
        kind: "select-theme" as const,
        theme: { id: "royal-quiz", version: "1.1.0" },
      },
    }
    const receipts = owner.injections.getPath(
      "extensions/studio-authoring-operations",
    )
    const rename = fs.renameSync.bind(fs)
    const interrupt = vi
      .spyOn(fs, "renameSync")
      .mockImplementation((from, to) => {
        if (path.dirname(String(to)) === receipts && fs.existsSync(to)) {
          throw new Error("Interrupted final operation receipt")
        }

        rename(from, to)
      })

    try {
      expect(() =>
        studio.edit(installed.quizzId, request, "test-owner"),
      ).toThrow("Interrupted final operation receipt")
    } finally {
      interrupt.mockRestore()
    }

    const reopened = createStudioNativeAuthoring(owner.injections)
    expect(reopened.get(installed.quizzId).revision).toBe(revision + 1)
    const result = reopened.edit(installed.quizzId, request, "test-owner")
    expect(result.revision).toBe(revision + 1)
    expect(reopened.edit(installed.quizzId, request, "test-owner")).toEqual(
      result,
    )
    expect(reopened.get(installed.quizzId).revision).toBe(revision + 1)
  })

  it("treats a changed catalogue revision as a new copy without overwriting the previous game", () => {
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    const owner = account()
    const first = installPublicCatalogueGame(owner.injections, "great-guessoff")
    const receiptPath = owner.injections.getPath(
      "extensions/gallery-installs/great-guessoff.json",
    )
    fs.writeFileSync(
      receiptPath,
      JSON.stringify({
        version: 2,
        catalogueId: "great-guessoff",
        quizId: first.quizzId,
        templateRevision: "0".repeat(64),
      }),
    )
    owner.quizzes.get(first.quizzId)!.subject = "Personalised original"
    const second = installPublicCatalogueGame(
      owner.injections,
      "great-guessoff",
    )
    expect(second.created).toBe(true)
    expect(second.quizzId).not.toBe(first.quizzId)
    expect(owner.quizzes.get(first.quizzId)?.subject).toBe(
      "Personalised original",
    )
    expect(
      installPublicCatalogueGame(owner.injections, "great-guessoff").quizzId,
    ).toBe(second.quizzId)
  })

  it("allows a deleted copy to be recreated without reusing its old native IDs", () => {
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    const owner = account()
    const first = installPublicCatalogueGame(owner.injections, "family-mixup")
    new CompositeStorageService(owner.injections).deleteCompositeQuiz(
      first.quizzId,
    )
    const second = installPublicCatalogueGame(owner.injections, "family-mixup")
    expect(second.created).toBe(true)
    expect(second.quizzId).not.toBe(first.quizzId)
    expect(owner.quizzes.size).toBe(1)
  })

  it("denies unknown IDs, traversal and withdrawn public content without writing", () => {
    const owner = account()
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    for (const id of [
      "../quiz",
      "private-user-game",
      "quiz/../../other",
      "family-files",
      "work-quiz",
      "torah-quiz",
      "retro-tv",
      "family-generations",
      "quiz",
    ]) {
      expect(() => installPublicCatalogueGame(owner.injections, id)).toThrow()
    }
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "false")
    expect(() =>
      installPublicCatalogueGame(owner.injections, "great-guessoff"),
    ).toThrow()
    expect(owner.quizzes.size).toBe(0)
    expect(fs.readdirSync(owner.root)).toEqual([])
  })

  it("serves public content without credentials but never allows anonymous installation", async () => {
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    vi.stubEnv("TADAZZ_INLINE_GAME_PREVIEW_ENABLED", "true")
    const owner = account()
    const auth: MiddlewareHandler = async (c, next) => {
      if (c.req.header("Authorization") !== "Bearer gallery-test") {
        return c.json({ error: "Unauthorized" }, 401)
      }

      await next()
    }
    const app = createExtensionRoutes(owner.injections, auth)
    expect((await app.request("/catalogue")).status).toBe(200)
    expect((await app.request("/catalogue/questions")).status).toBe(401)
    const library = await app.request("/catalogue/questions", {
      headers: { Authorization: "Bearer gallery-test" },
    })
    expect(library.status).toBe(200)
    expect(library.headers.get("Cache-Control")).toBe("private, no-store")
    expect(
      ((await library.json()) as { questions: unknown[] }).questions.length,
    ).toBeGreaterThan(0)
    expect(owner.quizzes.size).toBe(0)
    expect((await app.request("/preview/public/family-mixup")).status).toBe(200)
    expect(
      (await app.request("/catalogue/family-mixup/install", { method: "POST" }))
        .status,
    ).toBe(401)
    expect(owner.quizzes.size).toBe(0)
    const response = await app.request("/catalogue/family-mixup/install", {
      method: "POST",
      headers: { Authorization: "Bearer gallery-test" },
    })
    expect(response.status).toBe(201)
    expect(owner.quizzes.size).toBe(1)
    expect(
      (
        await app.request("/catalogue/family-mixup/install", {
          method: "POST",
          headers: { Authorization: "Bearer gallery-test" },
        })
      ).status,
    ).toBe(200)
  })
})
