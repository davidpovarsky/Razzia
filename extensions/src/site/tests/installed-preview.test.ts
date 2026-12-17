import { afterEach, describe, expect, it, vi } from "vitest"
import { publishedPackagePreviewFixture } from "../../core/show-library/published-package-preview.fixture"
import { applicationPackagePreviewSchema } from "../../core/show-library/application-package-preview"
import { createAuthoredPreviewProvider } from "../components/game-preview/authored-provider"
import { createStoredGamePreviewProvider } from "../components/game-preview/account-provider"
import {
  mergePreviewMedia,
  previewBinding,
} from "../components/game-preview/installed-preview"
import { sessionMatchesSelection } from "../components/game-preview/contracts"

const mocks = vi.hoisted(() => ({ request: vi.fn(), runtime: vi.fn() }))
vi.mock("@razzia/web/lib/session", () => ({ getClientId: () => "owner" }))
vi.mock("../adapters/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../adapters/client")>()),
  siteRequest: mocks.request,
  currentAccount: () => Promise.resolve({ id: "owner", verified: true }),
}))
vi.mock("../components/game-preview/application-runtime", () => ({
  loadApplicationPreviewRuntime: mocks.runtime,
}))

function fixture() {
  const { show, packageContext: original } = publishedPackagePreviewFixture()
  const [def] = original.definitions
  const assets = def.assets.map((a, i) => ({
    ...a,
    url: `/media/sample-${i}${a.url.slice(a.url.lastIndexOf("."))}`,
  }))
  const packageContext = applicationPackagePreviewSchema.parse({
    uploadId: "private",
    revision: 1,
    sourceDigest: "a".repeat(64),
    buildDigest: "b".repeat(64),
    definitions: [{ ...def, assets }],
    assets: assets.map(({ url, sha256, bytes }) => ({ url, sha256, bytes })),
    runtimeUrls: {
      [def.id]: `https://runtime.example/render?ticket=a.b&theme=${def.id}`,
    },
  })

  return {
    show,
    source: {
      kind: "account-owned" as const,
      quizId: "saved",
      immutableRevision: "c".repeat(64),
    },
    assets: packageContext.assets,
    packageContext,
    chapters: [],
    scopeIds: {},
    sampleData: true as const,
  }
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})
describe("private renderer admission", () => {
  it("uses the real saved ID for authority and preserves the unsaved draft", async () => {
    vi.stubGlobal(
      "document",
      Object.assign(new EventTarget(), { hidden: false }),
    )
    const data = fixture()
    mocks.request.mockResolvedValue(data)
    mocks.runtime.mockResolvedValue({ dispose: vi.fn() })
    const version = {}
    const provider = createAuthoredPreviewProvider(
      "owner",
      "draft-saved",
      () => ({
        version,
        savedId: "saved",
        show: () => ({ ...data.show, title: "Unsaved title" }),
      }),
    )
    const selection = { kind: "account-owned" as const, quizId: "draft-saved" }
    const result = await provider.open(selection, new AbortController().signal)
    expect(mocks.request).toHaveBeenCalledWith(
      "/api/extensions/preview/quizzes/saved/theme",
      expect.anything(),
    )
    expect(result.status).toBe("ready")

    if (result.status === "ready") {
      expect(sessionMatchesSelection(result.session, selection)).toBe(true)
      expect(result.session.source.immutableRevision).not.toBe(
        data.source.immutableRevision,
      )
      await result.session.dispose()
    }
  })
  it("recovers a missing saved-game receipt only for the same revision", async () => {
    vi.stubGlobal(
      "document",
      Object.assign(new EventTarget(), { hidden: false }),
    )
    const data = fixture()
    mocks.runtime.mockResolvedValue({ dispose: vi.fn() })
    const readThemeSource = vi.fn().mockResolvedValue(data)
    const provider = createStoredGamePreviewProvider(() => ({
      readSource: vi
        .fn()
        .mockResolvedValue({ ...data, packageContext: undefined, assets: [] }),
      readThemeSource,
      authorizeMedia: vi.fn(),
      readComposition: vi.fn(),
    }))
    const selection = { kind: "account-owned" as const, quizId: "saved" }
    const result = await provider.open(selection, new AbortController().signal)
    expect(result.status).toBe("ready")

    if (result.status === "ready") {
      await result.session.dispose()
    }

    readThemeSource.mockResolvedValue({
      ...data,
      source: { ...data.source, immutableRevision: "d".repeat(64) },
    })
    expect(
      await provider.open(selection, new AbortController().signal),
    ).toEqual({ status: "unavailable", reason: "stale-revision" })
  })
  it("rejects conflicting media and ignores only rotating runtime tickets", () => {
    const { packageContext: c } = fixture()
    expect(() =>
      mergePreviewMedia([{ ...c.assets[0], sha256: "f".repeat(64) }], c),
    ).toThrow()
    expect(previewBinding(c)).toBe(previewBinding({ ...c, runtimeUrls: {} }))
    expect(previewBinding(c)).not.toBe(previewBinding({ ...c, revision: 2 }))
  })
})
