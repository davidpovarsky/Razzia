import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { ActivityEventInput } from "@razzia/common/types/activity"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  generateQuestionIds,
} from "../../core/index"
import type { StorageInjections } from "../storage/sidecar"
import { createExtensionRoutes } from "./routes"

const quizz = {
  gameMode: "quiz" as const,
  subject: "Synthetic editor fixture",
  questions: [
    {
      type: "single" as const,
      question: "PRIVATE_QUESTION",
      answers: ["A", "B"],
      solutions: [0],
      cooldown: 3,
      time: 15,
    },
  ],
}
let directory = ""
let observed: ActivityEventInput[] = []
const base = new Map<string, Record<string, unknown>>()
const injections: StorageInjections = {
  getPath: (file = "") => path.join(directory, file),
  getQuizzById: (id) => {
    if (!base.has(id)) {
      throw new Error("errors:quizz.notFound")
    }

    return structuredClone(base.get(id)!)
  },
  saveQuizz: (data) => {
    const id = `fixture-${base.size + 1}`
    const value = { id, ...(data as Record<string, unknown>) }
    base.set(id, value)
    fs.writeFileSync(
      path.join(directory, "quizz", `${id}.json`),
      JSON.stringify(value),
    )

    return { id }
  },
  updateQuizz: (id, data) => {
    if (!base.has(id)) {
      throw new Error("errors:quizz.notFound")
    }

    const value = { id, ...(data as Record<string, unknown>) }
    base.set(id, value)
    fs.writeFileSync(
      path.join(directory, "quizz", `${id}.json`),
      JSON.stringify(value),
    )

    return { id }
  },
  deleteQuizz: (id) => {
    base.delete(id)
    fs.rmSync(path.join(directory, "quizz", `${id}.json`), { force: true })
  },
}
let app = createExtensionRoutes(injections)

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "tadazz-editor-activity-"))
  fs.mkdirSync(path.join(directory, "quizz"))
  base.clear()
  observed = []
  app = createExtensionRoutes(
    injections,
    async (_c, next) => next(),
    (event) => observed.push(event),
  )
})
afterEach(() => {
  vi.unstubAllEnvs()
  fs.rmSync(directory, { recursive: true, force: true })
})

const json = (method: string, body: unknown) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
})
async function create() {
  const extras = createDefaultQuizExtrasV2(
    "pending",
    generateQuestionIds(1),
    computeCanonicalBaseDigest(quizz),
  )
  const response = await app.request(
    "/quizzes",
    json("POST", { quizz, extras }),
  )
  const result = (await response.json()) as {
    quizId: string
    revision: number
    error?: string
  }
  expect(response.status, result.error).toBe(201)

  return { result, extras }
}

describe("editor activity follows native transaction boundaries", () => {
  it("records only canonical catalogue provenance on successful new installs", async () => {
    vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
    const denied = await app.request("/catalogue/private-user-game/install", {
      method: "POST",
    })
    expect(denied.status).toBe(404)
    expect(observed).toHaveLength(0)
    const created = await app.request("/catalogue/staff-party/install", {
      method: "POST",
    })
    expect(created.status).toBe(201)
    const body = (await created.json()) as { quizzId: string }
    expect(observed).toEqual([
      {
        name: "editor.created",
        quizId: body.quizzId,
        outcome: "success",
        dedupKey: `created:${body.quizzId}`,
        metadata: { templateId: "staff-party" },
      },
    ])
    const again = await app.request("/catalogue/staff-party/install", {
      method: "POST",
    })
    expect(again.status).toBe(200)
    expect(observed).toHaveLength(1)
  })
  it("records successful create, revision save and theme transition without private content", async () => {
    const { result, extras } = await create()
    expect(observed.map((event) => event.name)).toEqual(["editor.created"])
    extras.defaults.showTheme = {
      id: "tadazz-electric-social",
      version: "1.0.0",
      overrides: {},
    }
    const save = await app.request(
      `/quizzes/${result.quizId}`,
      json("PUT", { quizz, extras, expectedRevision: 1 }),
    )
    expect(save.status).toBe(200)
    expect(observed.map((event) => event.name)).toEqual([
      "editor.created",
      "editor.saved",
      "editor.theme.changed",
    ])
    expect(observed[2].metadata).toEqual({ themeId: "tadazz-electric-social" })
    const unchanged = await app.request(
      `/quizzes/${result.quizId}`,
      json("PUT", { quizz, extras, expectedRevision: 2 }),
    )
    expect(unchanged.status).toBe(200)
    expect(
      observed.filter((event) => event.name === "editor.saved"),
    ).toHaveLength(2)
    expect(
      observed.filter((event) => event.name === "editor.theme.changed"),
    ).toHaveLength(1)
    expect(JSON.stringify(observed)).not.toContain("PRIVATE_QUESTION")
  })

  it("does not count a rejected revision or invalid body as a successful edit", async () => {
    const { result, extras } = await create()
    const conflict = await app.request(
      `/quizzes/${result.quizId}`,
      json("PUT", { quizz, extras, expectedRevision: 2 }),
    )
    expect(conflict.status).toBe(409)
    expect(observed.map((event) => event.name)).toEqual([
      "editor.created",
      "editor.error",
    ])
    expect(observed[1]).toMatchObject({
      outcome: "failure",
      metadata: { reasonCode: "invalid_request", component: "editor" },
    })
    expect(
      (
        await app.request(
          `/quizzes/${result.quizId}`,
          json("PUT", { invalid: true }),
        )
      ).status,
    ).toBe(400)
    expect(
      observed.filter((event) => event.name === "editor.saved"),
    ).toHaveLength(0)
  })

  it("preserves a committed editor operation when the activity collector fails", async () => {
    app = createExtensionRoutes(injections, undefined, () => {
      throw new Error("synthetic collector failure")
    })
    const { result } = await create()
    expect(base.has(result.quizId)).toBe(true)
    const read = await app.request(`/quizzes/${result.quizId}`)
    expect(read.status).toBe(200)
    expect(((await read.json()) as { exists: boolean }).exists).toBe(true)
  })

  it("distinguishes an imported bundle from an editor save", async () => {
    const { result } = await create()
    const exported = await app.request(`/export/${result.quizId}`)
    expect(exported.status).toBe(200)
    const imported = await app.request(
      "/import",
      json("POST", await exported.json()),
    )
    expect(imported.status).toBe(201)
    const importedId = ((await imported.json()) as { quizId: string }).quizId
    expect(importedId).not.toBe(result.quizId)
    expect(observed.map((event) => event.name)).toEqual([
      "editor.created",
      "editor.imported",
    ])
    expect(observed[1]).toMatchObject({
      quizId: importedId,
      metadata: { format: "json" },
      outcome: "success",
    })
  })

  it("keeps poster thumbnails out of interactive preview activity", async () => {
    vi.stubEnv("TADAZZ_INLINE_GAME_PREVIEW_ENABLED", "true")
    const { result } = await create()
    const poster = await app.request(
      `/preview/quizzes/${result.quizId}?purpose=poster`,
    )
    expect(poster.status).toBe(200)
    expect(
      observed.filter((event) => event.name === "editor.previewed"),
    ).toHaveLength(0)
    const preview = await app.request(`/preview/quizzes/${result.quizId}`)
    expect(preview.status).toBe(200)
    expect(
      observed.filter((event) => event.name === "editor.previewed"),
    ).toEqual([
      {
        name: "editor.previewed",
        quizId: result.quizId,
        mode: "preview",
        outcome: "observed",
        metadata: { pageKey: "editor" },
      },
    ])
    expect(observed.some((event) => event.name.startsWith("room."))).toBe(false)
  })
})
