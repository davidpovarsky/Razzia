import { afterEach, describe, expect, it, vi } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomBytes } from "node:crypto"
import {
  showThemeDefinitionSchema,
  resolveEditableElementPolicy,
  type ShowThemeDefinition,
} from "../../core/show-themes/definition"
import {
  createShowThemeRegistry,
  showThemeRegistry,
} from "../../core/show-themes/registry"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { RUNTIME_PHASES } from "../../core/packages/protocol"
import { getApplicationShowLibrary } from "../../core/show-library/application-library"
import {
  applyBuilderEdit,
  builderDigest,
  builderThemeDefinition,
  createBuilderHistory,
  parseBuilderDocument,
  redoBuilderEdit,
  undoBuilderEdit,
} from "./document"
import { admitApplicationComposition } from "../../server/show-themes/application-composition-admission"
import {
  ThemeInstallationStore,
  ThemeInstallationError,
} from "../../server/show-themes/installation"
import { createThemeBuilderRoutes } from "../../server/show-themes/builder-routes"
import { admitStudioComposition } from "../../presentation/show-library-preview/studio-preview-admission"

vi.mock("../../server/api/application-preview-runtime", () => ({
  readApplicationPreviewRuntime: () => new Uint8Array([1]),
}))

function externalDefinition(): ShowThemeDefinition {
  const source = showThemeDefinitionSchema.parse(
    JSON.parse(
      JSON.stringify(showThemeRegistry.classic()).replaceAll(
        /tadazz-classic(?!-stage)/gu,
        "external-studio",
      ),
    ),
  )

  return showThemeDefinitionSchema.parse({
    ...source,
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
      packageId: "external-studio-package",
      version: "1.0.0",
      sourceDigest: "a".repeat(64),
      buildDigest: "b".repeat(64),
    },
    defaultAnswerEntrance: "cascade-drop",
    editableElements: [
      {
        id: "theme:heading",
        label: { en: "Heading", he: "כותרת" },
        properties: ["color", "fontSize"],
      },
      {
        id: "theme:illustration",
        label: { en: "Illustration" },
        properties: ["opacity", "offsetX"],
        placement: {
          assetId: source.posterAssetId,
          slots: ["question"],
          x: 70,
          y: 2,
          width: 20,
          height: 20,
        },
      },
    ],
  })
}
function externalDocument(definition = externalDefinition()) {
  const registry = structuredClone(getApplicationShowLibrary())
  const ref = { id: definition.id, version: definition.version }

  return parseBuilderDocument({
    format: "tadazz-theme-builder-draft",
    formatVersion: 1,
    id: "external-composition",
    name: "External studio composition",
    themeDefinition: definition,
    registry,
    content: {
      format: "tadazz-show-composition",
      schemaVersion: 1,
      selection: { ...ref, overrides: {} },
      scopes: [],
      editableElements: definition.editableElements,
      composition: {
        schemaVersion: 1,
        id: "external-composition",
        version: "1.0.0",
        baseTheme: ref,
        registry: { id: registry.id, version: registry.version },
        sections: {},
        roles: {},
        scopes: [],
      },
    },
  })
}
const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups
    .splice(0)
    .reverse()
    .forEach((cleanup) => {
      cleanup()
    })
})

describe("Installed theme authoring parity", () => {
  it("retains the external definition and scoped edits through save JSON and undo/redo without global registration", () => {
    const original = externalDocument()
    const history = createBuilderHistory(original)
    const changed = applyBuilderEdit(history, {
      type: "native-overrides",
      value: {
        answerEntrance: "snap-build",
        elements: { "theme:heading": { color: "#123456", fontSize: 36 } },
        roles: { player: { answerEntrance: "magnetic-flip" } },
      },
    })
    const saved = parseBuilderDocument(
      JSON.parse(JSON.stringify(changed.present)),
    )
    expect(saved.themeDefinition).toEqual(original.themeDefinition)
    expect(builderDigest(saved)).toBe(builderDigest(changed.present))
    expect(undoBuilderEdit(changed).present).toEqual(original)
    expect(redoBuilderEdit(undoBuilderEdit(changed)).present).toEqual(saved)
    expect(showThemeRegistry.get("external-studio", "1.0.0")).toBeUndefined()
    const registry = createShowThemeRegistry([builderThemeDefinition(saved)!])
    expect(
      resolveShowTheme({
        selection: saved.content.selection,
        registry,
        role: "player",
      }).answerEntrance,
    ).toBe("magnetic-flip")
    expect(
      resolveShowTheme({
        selection: saved.content.selection,
        registry,
        role: "spectator",
      }).elements?.["theme:heading"],
    ).toEqual({ color: "#123456", fontSize: 36 })
  })

  it("offers the same bounded declarations and decorations without widening undeclared properties", () => {
    const definition = externalDefinition()
    expect(
      resolveEditableElementPolicy(definition, definition.editableElements),
    ).toHaveLength(2)
    expect(() =>
      resolveEditableElementPolicy(definition, [
        { ...definition.editableElements![0], properties: ["imageUrl"] },
      ]),
    ).toThrow("unsupported-native-property")
    expect(() =>
      resolveEditableElementPolicy(definition, [
        {
          id: "theme:unknown",
          label: { en: "Unknown" },
          properties: ["color"],
        },
      ]),
    ).toThrow("unsupported-decoration")
    expect(() =>
      showThemeDefinitionSchema.parse({
        ...definition,
        editableElements: [
          {
            ...definition.editableElements![1],
            placement: {
              ...definition.editableElements![1].placement,
              assetId: "unknown",
            },
          },
        ],
      }),
    ).toThrow()
  })

  it("publishes only the exact installed definition and runtime pin, never a caller's replacement", () => {
    const document = externalDocument()
    const installed = document.themeDefinition!
    const admission = admitApplicationComposition(
      document,
      { getPath: () => "/unused" },
      [installed],
    )
    expect(admission.rendererBuildSha256).toBe(installed.runtime!.buildDigest)
    expect(() =>
      admitApplicationComposition(document, { getPath: () => "/unused" }),
    ).toThrow("installed-definition-mismatch")
    const tampered = structuredClone(document)
    tampered.themeDefinition!.runtime!.buildDigest = "c".repeat(64)
    expect(() =>
      admitApplicationComposition(tampered, { getPath: () => "/unused" }, [
        installed,
      ]),
    ).toThrow("installed-definition-mismatch")
    const mismatch = structuredClone(document)
    mismatch.themeDefinition!.id = "different"
    expect(() => parseBuilderDocument(mismatch)).toThrow()
    const appearance = {
      registry: document.registry,
      document: document.content,
    }
    const pin = {
      workspaceId: "00000000-0000-4000-8000-000000000001",
      documentId: document.id,
      version: "1.0.0",
      digest: builderDigest(document),
      rendererBuildSha256: admission.rendererBuildSha256,
    }
    expect(
      admitStudioComposition(appearance, {
        selection: document.content.selection,
        pin,
        registry: createShowThemeRegistry([installed]),
      }),
    ).toEqual(appearance)
    expect(() =>
      admitStudioComposition(appearance, {
        selection: document.content.selection,
        pin: { ...pin, rendererBuildSha256: "d".repeat(64) },
        registry: createShowThemeRegistry([installed]),
      }),
    ).toThrow()
  })

  it("retains installed metadata and publication identity through persistence and reopen", async () => {
    const folder = mkdtempSync(join(tmpdir(), "external-builder-"))
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }))
    const file = join(folder, "themes.sqlite"),
      secret = randomBytes(32)
    const store = new ThemeInstallationStore(file, secret)
    const owner = {
      tenantId: "tenant-a",
      userId: "author",
      grants: ["author", "publish"] as const,
    }
    const principal = { ...owner, grants: [...owner.grants] }
    const document = externalDocument()
    await store.saveBuilderDocument(principal, 0, document)
    await store.publishBuilderVersion(
      principal,
      document.id,
      1,
      0,
      "1.0.0",
      (candidate) =>
        admitApplicationComposition(candidate, { getPath: () => "/unused" }, [
          document.themeDefinition!,
        ]),
    )
    store.close()
    const reopened = new ThemeInstallationStore(file, secret)
    cleanups.push(() => reopened.close())
    const published = reopened.readPublishedBuilderVersion(
      principal,
      document.id,
      "1.0.0",
    )
    expect(published.document).toEqual(document)
    expect(published.admission.rendererBuildSha256).toBe(
      document.themeDefinition!.runtime!.buildDigest,
    )
    expect(() =>
      reopened.readPublishedBuilderVersion(
        { ...principal, tenantId: "tenant-b" },
        document.id,
        "1.0.0",
      ),
    ).toThrow("Not found")
  })

  it("binds the builder catalogue to the authenticated workspace and author grant", async () => {
    const theme = externalDefinition()
    const app = createThemeBuilderRoutes({
      enabled: () => true,
      principal: (_claims, tenantId) => {
        if (tenantId !== "tenant-a") {
          throw new ThemeInstallationError("Not found", 404)
        }

        return { tenantId, userId: "author", grants: ["author"] }
      },
      store: () => {
        throw new Error("Catalogue does not mutate storage")
      },
      catalog: (principal) =>
        principal.tenantId === "tenant-a" ? [theme] : [],
    })
    const own = await app.request("/tenant-a/catalog")
    expect(own.status).toBe(200)
    expect(await own.json()).toEqual({ definitions: [theme] })
    expect((await app.request("/tenant-b/catalog")).status).toBe(404)
    const denied = createThemeBuilderRoutes({
      enabled: () => true,
      principal: (_claims, tenantId) => ({
        tenantId,
        userId: "reader",
        grants: [],
      }),
      store: () => {
        throw new Error("Not used")
      },
      catalog: () => [theme],
    })
    expect((await denied.request("/tenant-a/catalog")).status).toBe(403)
  })
})
