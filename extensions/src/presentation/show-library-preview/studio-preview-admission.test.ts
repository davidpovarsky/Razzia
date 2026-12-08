import { beforeEach, describe, expect, it, vi } from "vitest"
import classic from "../../core/show-themes/classic.manifest.json" with { type: "json" }
import {
  createShowThemeRegistry,
  showThemeRegistry,
} from "../../core/show-themes/registry"
import { getApplicationShowLibrary } from "../../core/show-library/application-library"
import { getApplicationPreviewManifest } from "../../core/show-library/application-preview-resolve"
import { RUNTIME_PHASES } from "../../core/packages/protocol"
import {
  admitStudioComposition,
  loadStudioPreviewAdmission,
  studioPreviewMediaUrls,
} from "./studio-preview-admission"

const mocks = vi.hoisted(() => ({
  account: "631212f9-6ced-41d1-99c0-b642e1e39ed6",
  request: vi.fn(),
  assertSession: vi.fn(),
  readComposition: vi.fn(),
  authorizeMedia: vi.fn(),
}))
vi.mock("@razzia/web/lib/session", () => ({
  getClientId: () => mocks.account,
}))
vi.mock("../../site/components/game-preview/account-provider", () => ({
  createAccountPreviewAccess: () => ({
    assertSession: mocks.assertSession,
    readComposition: mocks.readComposition,
    authorizeMedia: mocks.authorizeMedia,
  }),
}))
vi.mock("../../site/adapters/client", async (original) => ({
  ...(await original<typeof import("../../site/adapters/client")>()),
  siteRequest: mocks.request,
}))

const selection = { id: "tadazz-classic", version: "1.0.0", overrides: {} }
const pin = {
  workspaceId: "631212f9-6ced-41d1-99c0-b642e1e39ed6",
  documentId: "owned-theme",
  version: "1.0.0",
  digest: "1".repeat(64),
  rendererBuildSha256: getApplicationPreviewManifest().pins.find(
    (entry) => entry.renderer.id === "tadazz-classic-stage",
  )!.rendererBuildSha256,
}
function appearance() {
  const registry = structuredClone(getApplicationShowLibrary())

  return {
    registry,
    document: {
      format: "tadazz-show-composition",
      schemaVersion: 1,
      selection,
      scopes: [],
      composition: {
        schemaVersion: 1,
        id: "owned-theme",
        version: "1.0.0",
        baseTheme: { id: selection.id, version: selection.version },
        registry: { id: registry.id, version: registry.version },
        sections: {},
        roles: {},
        scopes: [],
      },
    },
  }
}

function packageFixture() {
  const base = JSON.parse(
    JSON.stringify(classic).replaceAll(
      `${classic.id}.`,
      "private-package-theme.",
    ),
  ) as typeof classic
  const definition = {
    ...base,
    id: "private-package-theme",
    kind: "sandboxed-react",
    rendererId: "tadazz-sandbox-stage",
    runtime: {
      packageId: "private-package",
      version: "1.0.0",
      sourceDigest: "a".repeat(64),
      buildDigest: "b".repeat(64),
    },
    sandbox: {
      runtimeApi: 1,
      entry: "theme/entry.tsx",
      roles: ["manager", "player", "spectator"],
      slots: Object.fromEntries(
        RUNTIME_PHASES.map((phase) => [
          phase,
          phase === "opening" || phase === "closing"
            ? "classic"
            : "implemented",
        ]),
      ),
    },
    assets: classic.assets.map((asset, index) => ({
      ...asset,
      url: `/media/private_${index}.${asset.url.split(".").at(-1)}`,
      bytes: 64,
      sha256: "c".repeat(64),
    })),
  }
  const receipt = {
    uploadId: "private-upload",
    phase: "installed",
    revision: 4,
    sourceDigest: definition.runtime.sourceDigest,
    buildDigest: definition.runtime.buildDigest,
    manifest: {
      format: "tadazz-package",
      formatVersion: 1,
      id: "private-package",
      version: "1.0.0",
      displayName: "Private package",
      author: "Owner",
      requires: { packageApi: 1, runtimeApi: 1 },
      contents: [
        {
          id: definition.id,
          kind: "sandboxed-react-theme",
          path: "theme/theme.json",
          demo: false,
        },
      ],
      files: [
        { path: "theme/theme.json", kind: "descriptor" },
        { path: "theme/entry.tsx", kind: "source" },
      ].map((file) => ({
        ...file,
        bytes: 64,
        sha256: "c".repeat(64),
        rights: "owner-authorized",
        provenance: "Owner test fixture",
        exportable: true,
      })),
    },
  }
  const assets = definition.assets.map(({ url, sha256, bytes }) => ({
    url,
    sha256,
    bytes,
  }))
  const url = `https://isolated.example/render?ticket=synthetic.receipt&theme=${definition.id}`
  mocks.request.mockImplementation((path: string) => {
    if (path === "/api/packages") {
      return Promise.resolve({
        packages: [
          {
            upload: receipt.uploadId,
            package_id: receipt.manifest.id,
            version: "1.0.0",
            phase: "installed",
            revision: 4,
            build: receipt.buildDigest,
          },
        ],
      })
    }

    if (path === "/api/packages/uploads/private-upload") {
      return Promise.resolve(receipt)
    }

    if (path.startsWith("/api/packages/runtime/")) {
      return Promise.resolve({ url })
    }

    return Promise.reject(new Error(`Unexpected request: ${path}`))
  })
  mocks.authorizeMedia.mockResolvedValue(assets)

  return {
    definition,
    receipt,
    assets,
    url,
    options: {
      accountId: mocks.account,
      selection: {
        id: definition.id,
        version: definition.version,
        overrides: {},
      },
      registry: createShowThemeRegistry([definition]),
      mediaUrls: [],
      signal: new AbortController().signal,
    },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.account = pin.workspaceId
  mocks.assertSession.mockResolvedValue(undefined)
  mocks.authorizeMedia.mockResolvedValue([])
})

describe("Studio theme admission", () => {
  it("admits exact published native templates", () => {
    expect(
      admitStudioComposition(appearance(), {
        selection,
        pin,
        registry: showThemeRegistry,
      }).document.selection,
    ).toEqual(selection)
  })
  it("rejects a stale renderer build and a changed selected theme", () => {
    expect(() =>
      admitStudioComposition(appearance(), {
        selection,
        pin: { ...pin, rendererBuildSha256: "f".repeat(64) },
        registry: showThemeRegistry,
      }),
    ).toThrow("preview-composition-changed")
    expect(() =>
      admitStudioComposition(appearance(), {
        selection: { id: "razzia-original", version: "1.0.0", overrides: {} },
        pin,
        registry: showThemeRegistry,
      }),
    ).toThrow("preview-composition-changed")
  })
  it("rejects caller changes to the fixed component registry", () => {
    const value = appearance()
    value.registry.components[0].id = "foreign-component"
    expect(() =>
      admitStudioComposition(value, {
        selection,
        pin,
        registry: showThemeRegistry,
      }),
    ).toThrow()
  })
  it("reuses exact published-pin access and authorizes current account media", async () => {
    mocks.readComposition.mockResolvedValue(appearance())
    const { signal } = new AbortController()
    const result = await loadStudioPreviewAdmission({
      accountId: mocks.account,
      selection,
      pin,
      registry: showThemeRegistry,
      mediaUrls: ["/media/owned.png"],
      signal,
    })
    expect(result.appearance?.document.selection).toEqual(selection)
    expect(mocks.readComposition).toHaveBeenCalledWith(pin, signal)
    expect(mocks.authorizeMedia).toHaveBeenCalledWith(
      ["/media/owned.png"],
      signal,
    )
  })
  it("admits installed sandbox packages using matching receipt, runtime and media bindings", async () => {
    const f = packageFixture()
    const result = await loadStudioPreviewAdmission(f.options)
    expect(result.packageContext).toMatchObject({
      uploadId: "private-upload",
      revision: 4,
      sourceDigest: f.receipt.sourceDigest,
      buildDigest: f.receipt.buildDigest,
      assets: f.assets,
      runtimeUrls: { [f.definition.id]: f.url },
    })
    expect(result.packageContext?.definitions[0].id).toBe(f.definition.id)
  })
  it("keeps external published composition and executable admission together", async () => {
    const fixture = packageFixture()
    const value = appearance()
    value.document.selection = fixture.options.selection
    value.document.composition.baseTheme = {
      id: fixture.definition.id,
      version: fixture.definition.version,
    }
    mocks.readComposition.mockResolvedValue(value)
    const publishedPin = {
      ...pin,
      rendererBuildSha256: fixture.receipt.buildDigest,
    }
    const result = await loadStudioPreviewAdmission({
      ...fixture.options,
      pin: publishedPin,
    })
    expect(result.appearance?.document.selection).toEqual(
      fixture.options.selection,
    )
    expect(result.packageContext?.runtimeUrls).toEqual({
      [fixture.definition.id]: fixture.url,
    })
    expect(mocks.readComposition).toHaveBeenCalledWith(
      publishedPin,
      fixture.options.signal,
    )
  })
  it("rejects package receipt drift before requesting an executable runtime", async () => {
    const f = packageFixture()
    f.receipt.sourceDigest = "f".repeat(64)
    await expect(loadStudioPreviewAdmission(f.options)).rejects.toThrow(
      "preview-package-changed",
    )
    expect(
      mocks.request.mock.calls.some(([path]) =>
        String(path).includes("/runtime/"),
      ),
    ).toBe(false)
  })
  it("rejects package asset digests that differ from the installed catalog", async () => {
    const f = packageFixture()
    mocks.authorizeMedia.mockResolvedValue(
      f.assets.map((asset) => ({ ...asset, sha256: "f".repeat(64) })),
    )
    await expect(loadStudioPreviewAdmission(f.options)).rejects.toThrow(
      "Unbound package theme asset",
    )
  })
  it("never continues admission across an account switch", async () => {
    const f = packageFixture()
    mocks.assertSession.mockImplementationOnce(() => {
      mocks.account = "00000000-0000-4000-8000-000000000002"

      return Promise.resolve()
    })
    await expect(loadStudioPreviewAdmission(f.options)).rejects.toThrow(
      "preview-account-changed",
    )
    expect(mocks.request).not.toHaveBeenCalled()
  })
  it("extracts unique owned media paths without inventing asset receipts", () => {
    expect(
      studioPreviewMediaUrls({
        a: "/media/b.png",
        b: ["/media/a.png", "/media/b.png", "https://example.com/unbound.png"],
      }),
    ).toEqual(["/media/a.png", "/media/b.png"])
  })
})
