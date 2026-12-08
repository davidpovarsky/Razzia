import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { randomUUID } from "node:crypto"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  showThemeDefinitionSchema,
  type ShowThemeDefinition,
} from "../../core/show-themes/definition"
import { showThemeRegistry } from "../../core/show-themes/registry"
import { RUNTIME_PHASES } from "../../core/packages/protocol"
import { tadaShowV1Schema } from "../../core/show-authoring-schema"
import { installPublicCatalogueGame } from "../api/public-catalogue-install"
import { CompositeStorageService } from "./service"
import { createStudioNativeAuthoring } from "./studio-authoring"
import type { StorageInjections } from "./sidecar"

const roots: string[] = []
afterEach(() => {
  vi.unstubAllEnvs()
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
function externalTheme(version = "1.0.0"): ShowThemeDefinition {
  const native = showThemeDefinitionSchema.parse(
    JSON.parse(
      JSON.stringify(showThemeRegistry.classic()).replaceAll(
        /tadazz-classic(?!-stage)/gu,
        "external-saved-authoring",
      ),
    ),
  )

  return showThemeDefinitionSchema.parse({
    ...native,
    id: "external-saved-authoring",
    version,
    kind: "sandboxed-react",
    rendererId: "tadazz-sandbox-stage",
    sandbox: {
      runtimeApi: 1,
      entry: "theme/entry.tsx",
      slots: Object.fromEntries(
        RUNTIME_PHASES.map((phase) => [phase, "implemented"]),
      ),
      roles: ["manager", "player", "spectator"],
    },
    runtime: {
      packageId: "external-saved-package",
      version,
      sourceDigest: "a".repeat(64),
      buildDigest: "b".repeat(64),
    },
    assets: native.assets.map((asset) =>
      asset.id === native.posterAssetId
        ? { ...asset, url: "/media/installed_external_poster.png" }
        : asset,
    ),
  })
}
function account(
  definitions: ShowThemeDefinition[] = [],
  assets: ShowThemeDefinition["assets"] = [],
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tadazz-owned-theme-"))
  roots.push(root)
  const quizzes = new Map<string, Record<string, unknown>>()
  let current = definitions
  const injections: StorageInjections = {
    getPath: (name = "") => path.join(root, name),
    getQuizzById: (id) => {
      const item = quizzes.get(id)

      if (!item) {
        throw new Error("Not found")
      }

      return structuredClone(item)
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
    getThemeDefinitions: () => current,
    getInstalledAssets: () => assets,
  }
  vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
  const { quizzId } = installPublicCatalogueGame(injections, "family-mixup")

  return {
    injections,
    quizzId,
    service: new CompositeStorageService(injections),
    studio: createStudioNativeAuthoring(injections),
    catalogue: (next: ShowThemeDefinition[]) => {
      current = next
    },
  }
}
const select = (revision: number, version = "1.0.0") => ({
  expectedRevision: revision,
  idempotencyKey: randomUUID().replaceAll("-", ""),
  patch: {
    kind: "select-theme" as const,
    theme: { id: "external-saved-authoring", version },
  },
})

describe("saved-game editing with account-installed themes", () => {
  it("selects the exact installed runtime and preserves questions, scenes and replay semantics", () => {
    const owner = account([externalTheme()])
    const before = owner.service.getCompositeQuiz(owner.quizzId)
    const request = select(owner.studio.get(owner.quizzId).revision)
    const result = owner.studio.edit(owner.quizzId, request, "owner")
    const after = owner.service.getCompositeQuiz(owner.quizzId)
    expect(after.quizz).toEqual(before.quizz)

    if (
      after.extras?.schemaVersion !== 2 ||
      before.extras?.schemaVersion !== 2
    ) {
      throw new Error("V2 fixture required")
    }

    expect(after.extras.timeline).toEqual(before.extras.timeline)
    expect(after.extras.scenes).toEqual(before.extras.scenes)
    expect(after.extras.questionIds).toEqual(before.extras.questionIds)
    expect(after.extras.defaults.showTheme).toMatchObject(request.patch.theme)
    expect(after.extras.authoring?.posterUrl).toBe(
      "/media/installed_external_poster.png",
    )
    expect(owner.studio.edit(owner.quizzId, request, "owner")).toEqual(result)
    const renamed = owner.studio.edit(
      owner.quizzId,
      {
        expectedRevision: result.revision,
        idempotencyKey: randomUUID().replaceAll("-", ""),
        patch: { kind: "set-title", title: "My external design" },
      },
      "owner",
    )
    const reopened = tadaShowV1Schema.parse(
      JSON.parse(
        owner.studio.get(owner.quizzId, renamed.revision).authoredShowJson,
      ),
    )
    expect(reopened.title).toBe("My external design")
    expect(reopened.defaults?.showTheme).toMatchObject(request.patch.theme)
    expect(
      showThemeRegistry.get("external-saved-authoring", "1.0.0"),
    ).toBeUndefined()
  })

  it("edits with installed game-only media under the current account", () => {
    const theme = externalTheme()
    const asset = {
      ...theme.assets[0],
      id: "game-only-image",
      kind: "image" as const,
      url: "/media/installed_game_only.png",
      sha256: "c".repeat(64),
    }
    const owner = account([theme], [asset])
    const selected = owner.studio.edit(
      owner.quizzId,
      select(owner.studio.get(owner.quizzId).revision),
      "owner",
    )
    const edited = owner.studio.edit(
      owner.quizzId,
      {
        expectedRevision: selected.revision,
        idempotencyKey: randomUUID().replaceAll("-", ""),
        patch: {
          kind: "set-background",
          asset: {
            assetId: asset.id,
            sha256: asset.sha256,
            theme: { id: theme.id, version: theme.version },
          },
        },
      },
      "owner",
    )
    const reopened = owner.studio.get(owner.quizzId, edited.revision)
    expect(reopened.authoredShowJson).toContain(asset.url)
    const withoutMedia = account([theme])
    const otherSelected = withoutMedia.studio.edit(
      withoutMedia.quizzId,
      select(withoutMedia.studio.get(withoutMedia.quizzId).revision),
      "other",
    )
    expect(() =>
      withoutMedia.studio.edit(
        withoutMedia.quizzId,
        {
          expectedRevision: otherSelected.revision,
          idempotencyKey: randomUUID().replaceAll("-", ""),
          patch: {
            kind: "set-background",
            asset: {
              assetId: asset.id,
              sha256: asset.sha256,
              theme: { id: theme.id, version: theme.version },
            },
          },
        },
        "other",
      ),
    ).toThrow()
  })

  it("rejects a theme absent from the current account without changing its game", () => {
    const owner = account([externalTheme()]),
      stranger = account()
    const before = stranger.service.getCompositeQuiz(stranger.quizzId)
    expect(() =>
      stranger.studio.edit(
        stranger.quizzId,
        select(stranger.studio.get(stranger.quizzId).revision),
        "stranger",
      ),
    ).toThrow()
    expect(stranger.service.getCompositeQuiz(stranger.quizzId)).toEqual(before)
    expect(() =>
      owner.studio.edit(
        owner.quizzId,
        select(owner.studio.get(owner.quizzId).revision),
        "owner",
      ),
    ).not.toThrow()
  })

  it("requires the exact installed version and resolves the catalogue again on every mutation", () => {
    const owner = account([externalTheme("2.0.0")])
    const before = owner.service.getCompositeQuiz(owner.quizzId)
    const { revision } = owner.studio.get(owner.quizzId)
    expect(() =>
      owner.studio.edit(owner.quizzId, select(revision), "owner"),
    ).toThrow()
    expect(owner.service.getCompositeQuiz(owner.quizzId)).toEqual(before)
    owner.catalogue([externalTheme()])
    expect(() =>
      owner.studio.edit(owner.quizzId, select(revision), "owner"),
    ).not.toThrow()
    owner.catalogue([])
    const current = owner.service.getCompositeQuiz(owner.quizzId)
    expect(() =>
      owner.studio.edit(
        owner.quizzId,
        select(owner.studio.get(owner.quizzId).revision),
        "owner",
      ),
    ).toThrow()
    expect(owner.service.getCompositeQuiz(owner.quizzId)).toEqual(current)
  })
})
