import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BUILT_IN_MEDIA_CATALOG } from "../media-library-catalog"
import { resolveShowTheme, themeSlotAsset } from "../show-themes/resolve"
import {
  themeAllowsAudioUrl,
  applyThemeAudioDefaults,
} from "../show-themes/audio"
import { showThemeRegistry } from "../show-themes/registry"
import type { ShowThemeSelection } from "../show-themes/selection"
import { normalizeApplicationPreviewDraft } from "./application-preview-input"
import {
  resolveApplicationPreviewPlan,
  getApplicationPreviewManifest,
} from "./application-preview-resolve"
import { getApplicationShowLibrary } from "./application-library"
import { authoredFixture } from "./preview-fixtures"
import type { ApplicationPreviewFrame } from "./application-preview-schema"
import { parseBuilderDocument } from "../../components/theme-builder/document"
import { createApplicationPreviewSession } from "../../site/components/game-preview/application-session"
import type { GamePreviewSession } from "../../site/components/game-preview/contracts"
import { loadStudioPreviewAdmission } from "../../presentation/show-library-preview/studio-preview-admission"
import { admitApplicationComposition } from "../../server/show-themes/application-composition-admission"

const mocks = vi.hoisted(() => ({
  account: "00000000-0000-4000-8000-000000000001",
  assertSession: vi.fn(),
  readComposition: vi.fn(),
  authorizeMedia: vi.fn(),
}))
vi.mock("@razzia/web/lib/session", () => ({ getClientId: () => mocks.account }))
vi.mock("../../site/components/game-preview/account-provider", () => ({
  createAccountPreviewAccess: () => ({
    assertSession: mocks.assertSession,
    readComposition: mocks.readComposition,
    authorizeMedia: mocks.authorizeMedia,
  }),
}))
// Admission only. Actual immutable renderer bytes have separate release receipts.
vi.mock("../../server/api/application-preview-runtime", () => ({
  readApplicationPreviewRuntime: () => new Uint8Array([1]),
}))

const music = BUILT_IN_MEDIA_CATALOG.items.find(
  (item) => item.category === "music" && item.url.includes("/library/"),
)!
const effect = BUILT_IN_MEDIA_CATALOG.items.find(
  (item) => item.category === "sfx",
)!
const background = BUILT_IN_MEDIA_CATALOG.items.find(
  (item) => item.category === "background",
)!
const context = { locale: "en", reducedMotion: false, role: "spectator" }
const sessions: GamePreviewSession[] = []
const overrides = () => ({
  audio: {
    answersMusic: { mediaUrl: music.url, volume: 0.6 },
    revealResults: { mediaUrl: effect.url, volume: 0.4 },
  },
  slots: { question: { mediaUrl: background.url, fit: "cover" as const } },
})
function source(
  selection: ShowThemeSelection = {
    id: "tadazz-classic",
    version: "1.0.0",
    overrides: overrides(),
  },
) {
  return {
    source: {
      kind: "account-owned" as const,
      quizId: "catalogue-preview",
      immutableRevision: "a".repeat(64),
    },
    show: { ...authoredFixture(4, 1), defaults: { showTheme: selection } },
    assets: [],
  }
}
function document() {
  const registry = structuredClone(getApplicationShowLibrary())
  const selection = source().show.defaults.showTheme

  return parseBuilderDocument({
    format: "tadazz-theme-builder-draft",
    formatVersion: 1,
    id: "catalogue-preview",
    name: "Catalogue selection fixture",
    registry,
    content: {
      format: "tadazz-show-composition",
      schemaVersion: 1,
      selection,
      scopes: [],
      composition: {
        schemaVersion: 1,
        id: "catalogue-preview",
        version: "1.0.0",
        baseTheme: { id: selection.id, version: selection.version },
        registry: { id: registry.id, version: registry.version },
        sections: {},
        roles: {},
        scopes: [],
      },
    },
  })
}
const appearance = (value = document()) => ({
  registry: value.registry,
  document: value.content,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }))
  mocks.assertSession.mockResolvedValue(undefined)
  mocks.authorizeMedia.mockResolvedValue([])
})
afterEach(async () => {
  for (const session of sessions.splice(0)) {
    await session.dispose()
  }
  vi.unstubAllGlobals()
})

describe("catalogue selections across actual preview admission boundaries", () => {
  it("preserves exact music, SFX and backgrounds through resolution without inherited loops", () => {
    const theme = resolveShowTheme({
      selection: source().show.defaults.showTheme,
      role: "spectator",
    })
    expect(theme.diagnostics).toEqual([])
    expect(theme.audio.answersMusic).toMatchObject({
      url: music.url,
      loop: false,
      volume: 0.6,
    })
    expect(theme.audio.revealResults).toMatchObject({
      url: effect.url,
      loop: false,
      volume: 0.4,
    })
    expect(themeSlotAsset(theme, "question", "backgroundAssetId")).toBe(
      background.url,
    )
    expect(themeAllowsAudioUrl(theme, "answersMusic", music.url)).toBe(true)
    expect(themeAllowsAudioUrl(theme, "revealResults", effect.url)).toBe(true)
    expect(themeAllowsAudioUrl(theme, "answersMusic", background.url)).toBe(
      false,
    )
    expect(applyThemeAudioDefaults(theme).cues.answersMusic).toMatchObject({
      url: music.url,
      enabled: true,
      loop: false,
    })
  })

  it("admits all exact catalogue entries without manufacturing an account-media receipt", () => {
    for (const item of BUILT_IN_MEDIA_CATALOG.items) {
      const input = source()

      if (item.type === "audio") {
        input.show.defaults.showTheme.overrides.audio!.answersMusic!.mediaUrl =
          item.url
      } else {
        input.show.defaults.showTheme.overrides.slots!.question!.mediaUrl =
          item.url
      }

      const draft = normalizeApplicationPreviewDraft(input, context)
      expect(draft.assets).toEqual([])
      expect(draft.show.defaults?.showTheme?.overrides).toEqual(
        input.show.defaults.showTheme.overrides,
      )
    }
  })

  it("updates the real session appearance while keeping uploaded-media authorization separate", async () => {
    const draft = normalizeApplicationPreviewDraft(
      source({ id: "tadazz-classic", version: "1.0.0", overrides: {} }),
      context,
    )
    const update = vi
      .fn<(frame: ApplicationPreviewFrame) => Promise<void>>()
      .mockResolvedValue(undefined)
    const authorizeMedia = vi.fn().mockResolvedValue([])
    const session = createApplicationPreviewSession({
      source: draft.source,
      show: draft.show,
      plan: resolveApplicationPreviewPlan(draft),
      preferences: { locale: "en", reducedMotion: false },
      revalidate: () => Promise.resolve(),
      authorizeMedia,
      runtime: {
        mount: () => ({
          update,
          mediaElement: () => null,
          dispose: () => undefined,
        }),
        dispose: () => undefined,
      },
    })
    sessions.push(session)
    await session.mount({} as HTMLElement, { muted: true })
    await session.setAppearance!(appearance(), new AbortController().signal)
    expect(
      update.mock.lastCall?.[0].appearance?.document.selection.overrides,
    ).toEqual(overrides())
    expect(authorizeMedia).not.toHaveBeenCalled()
  })

  it("admits pinned Studio selections and separately authorizes an uploaded file", async () => {
    const value = appearance()
    mocks.readComposition.mockResolvedValue(value)
    const { signal } = new AbortController()
    const pin = {
      workspaceId: mocks.account,
      documentId: "catalogue-preview",
      version: "1.0.0",
      digest: "1".repeat(64),
      rendererBuildSha256: getApplicationPreviewManifest().pins.find(
        (entry) => entry.renderer.id === "tadazz-classic-stage",
      )!.rendererBuildSha256,
    }
    const result = await loadStudioPreviewAdmission({
      accountId: mocks.account,
      selection: value.document.selection,
      pin,
      registry: showThemeRegistry,
      mediaUrls: ["/media/owner-upload.png"],
      signal,
    })
    expect(result.appearance?.document.selection.overrides).toEqual(overrides())
    expect(mocks.authorizeMedia).toHaveBeenCalledWith(
      ["/media/owner-upload.png"],
      signal,
    )
  })

  it("admits server publication without reading catalogue assets as account uploads", () => {
    const getPath = vi.fn(() => {
      throw new Error("Catalogue must not read account files")
    })
    const result = admitApplicationComposition(document(), { getPath })
    expect(result.kind).toBe("first-party-composition")
    expect(result.assets).toEqual([])
    expect(getPath).not.toHaveBeenCalled()
  })

  it.each([
    "/tadazz-show/library/20261204/music/not-in-catalogue.mp3",
    `${music.url}?version=other`,
    `${music.url}#segment`,
    music.url.replace("/library/", "/LIBRARY/"),
    `https://foreign.invalid${music.url}`,
  ])("rejects unregistered URLs and alternate spellings: %s", (url) => {
    const input = source()
    input.show.defaults.showTheme.overrides.audio!.answersMusic!.mediaUrl = url
    expect(() => normalizeApplicationPreviewDraft(input, context)).toThrow()
    const value = document()
    value.content.selection.overrides.audio!.answersMusic!.mediaUrl = url
    expect(() =>
      admitApplicationComposition(value, { getPath: () => "/unused" }),
    ).toThrow()
  })

  it("does not grant caller receipts or override an event that forbids custom media", () => {
    const input = source()
    expect(() =>
      normalizeApplicationPreviewDraft(
        {
          ...input,
          assets: [
            { url: music.url, bytes: music.bytes, sha256: music.sha256 },
          ],
        },
        context,
      ),
    ).toThrow()
    const restricted = structuredClone(
      resolveShowTheme({
        selection: input.show.defaults.showTheme,
        role: "spectator",
      }),
    )
    restricted.definition.audioEvents.answersMusic.customMedia = false
    expect(themeAllowsAudioUrl(restricted, "answersMusic", music.url)).toBe(
      false,
    )
  })
})
