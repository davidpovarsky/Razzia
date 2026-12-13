import { describe, expect, it } from "vitest"
import {
  applicationCompositionPinSchema,
  projectApplicationComposition,
  publicApplicationCompositionMediaNames,
  applicationCardThemeScope,
  cloneApplicationCardScope,
  type ApplicationCompositionAppearance,
} from "./application-composition-pin"
import { compositionSelectionKey } from "../show-themes/sequence"
import { ExtensionGameSession } from "../../server/game/session"
import { getApplicationShowLibrary } from "./application-library"
import { authoredFixture } from "./preview-fixtures"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../show-authoring-convert"

const pin = {
  workspaceId: "631212f9-6ced-41d1-99c0-b642e1e39ed6",
  documentId: "owned-theme",
  version: "1.0.0",
  digest: "1".repeat(64),
  rendererBuildSha256: "2".repeat(64),
}
function appearance(): ApplicationCompositionAppearance {
  const registry = structuredClone(getApplicationShowLibrary())
  const manager = structuredClone(
    registry.templates.find(
      (template) => template.id === "native.question.flow",
    )!,
  )
  manager.id = "host-only"
  manager.roles = ["manager"]
  manager.nodes[0].props.labelKey = "extensions:PRIVATE_MANAGER_SENTINEL"
  registry.templates.push(manager)

  return {
    registry,
    document: {
      format: "tadazz-show-composition",
      schemaVersion: 1,
      selection: {
        id: "tadazz-classic",
        version: "1.0.0",
        overrides: {
          roles: {
            manager: {
              slots: {
                question: { mediaUrl: "/media/PRIVATE_MANAGER_SENTINEL.png" },
              },
            },
            spectator: { slots: { question: { variantId: "default" } } },
          },
        },
      },
      scopes: [],
      composition: {
        schemaVersion: 1,
        id: "owned-theme",
        version: "1.0.0",
        baseTheme: { id: "tadazz-classic", version: "1.0.0" },
        registry: { id: registry.id, version: registry.version },
        sections: {},
        roles: {
          manager: {
            templates: { question: { id: "host-only", version: "1.0.0" } },
          },
        },
        scopes: [],
      },
    },
  }
}
describe("private immutable composition pins", () => {
  it("projects the active published composition and preserves role separation when returning to the ordinary theme", () => {
    const source = authoredFixture(3, 3)
    const converted = authoredShowToNativeBundleDraft({
      ...source,
      defaults: { showTheme: { id: "tadazz-classic", version: "1.0.0" } },
    })
    expect(converted.ok).toBe(true)
    const { extras } = converted.bundleDraft!
    extras.timeline[1].themeAssignment = {
      card: { id: "tadazz-classic", version: "1.0.0", composition: pin },
    }
    const a = appearance()
    const room = new ExtensionGameSession(
      "composition-sequence",
      extras,
      null,
      null,
      {
        definitions: [],
        compositions: new Map([[compositionSelectionKey(pin), a]]),
      },
    )
    for (const i of [0, 1, 2, 1, 0]) {
      room.onQuestionStart(i)
      const manager = room.getStateSnapshot("manager", []).extras
      const player = room.getStateSnapshot("player", []).extras

      if (i === 1) {
        expect(JSON.stringify(manager)).toContain("PRIVATE_MANAGER_SENTINEL")
        expect(JSON.stringify(player)).not.toContain("PRIVATE_MANAGER_SENTINEL")
        expect(player.applicationCompositionJson).toBeDefined()
        expect(player.defaults).toMatchObject({ showComposition: pin })
      } else {
        expect(manager.applicationCompositionJson).toBeUndefined()
        expect(player.applicationCompositionJson).toBeUndefined()
      }
    }
  })

  it("grants room media only from the audience projection of an admitted composition", () => {
    const a = appearance()
    const publicTemplate = a.registry.templates.find(
      (template) => template.id === "native.question.grid",
    )!
    publicTemplate.nodes.find(
      (node) => node.component.id === "native.brand",
    )!.props.imageUrl = "/media/public-brand.png"
    a.registry.templates.find(
      (template) => template.id === "host-only",
    )!.nodes[0].props.imageUrl = "/media/manager-only.png"
    expect(publicApplicationCompositionMediaNames(a)).toEqual([
      "public-brand.png",
    ])
  })
  it("keeps manager-only dynamic decorations and their overrides out of audience snapshots", () => {
    const a = appearance()
    const privateId = "theme:host-badge"
    const publicId = "theme:audience-badge"
    a.document.editableElements = [
      {
        id: privateId,
        label: { en: "Host badge" },
        properties: ["imageUrl"],
        placement: {
          imageUrl: "/media/host-only.png",
          slots: ["question"],
          roles: ["manager"],
          x: 5,
          y: 5,
          width: 15,
          height: 15,
        },
      },
      {
        id: publicId,
        label: { en: "Audience badge" },
        properties: ["imageUrl"],
        placement: {
          imageUrl: "/media/audience.png",
          slots: ["question"],
          roles: ["spectator"],
          x: 5,
          y: 5,
          width: 15,
          height: 15,
        },
      },
    ]
    a.document.selection.overrides.elements = {
      [privateId]: { imageUrl: "/media/host-override.png" },
      [publicId]: { imageUrl: "/media/audience-override.png" },
    }
    const audience = projectApplicationComposition(a, false)
    expect(
      audience.document.editableElements?.map((element) => element.id),
    ).toEqual([publicId])
    expect(audience.document.selection.overrides.elements).toEqual({
      [publicId]: { imageUrl: "/media/audience-override.png" },
    })
    expect(publicApplicationCompositionMediaNames(a)).toEqual([
      "audience-override.png",
      "audience.png",
    ])
    expect(projectApplicationComposition(a, true)).toEqual(a)
  })
  it("duplicates an immutable visual scope without mutating its source or losing an earlier alias", () => {
    const first = "00000000-0000-4000-8000-000000000001",
      second = "00000000-0000-4000-8000-000000000002",
      third = "00000000-0000-4000-8000-000000000003"
    const original = {
      showComposition: pin,
      showCompositionScopeAliases: {} as Record<string, string>,
    }
    const copy = cloneApplicationCardScope(original, first, { newId: second })
    const next = cloneApplicationCardScope(copy, second, { newId: third })
    expect(next.showCompositionScopeAliases[third]).toBe(first)
    expect(next.showCompositionScopeAliases[second]).toBe(first)
    expect(original.showCompositionScopeAliases).toEqual({})
    expect(next.showComposition).toBe(pin)
  })
  it(
    "keeps an explicit false override lazy and returns the original scope",
    () => {
      const defaults = {
        get showComposition(): unknown {
          throw new Error("The composition default must remain lazy")
        },
        showCompositionScopeAliases: { source: "origin" },
      }
      const copy = cloneApplicationCardScope(defaults, "source", {
        newId: "copy",
        hasComposition: false,
      })

      expect(copy).toBe(defaults)
      expect(defaults.showCompositionScopeAliases).toEqual({ source: "origin" })
      expect(cloneApplicationCardScope.length).toBe(3)
    },
  )
  it(
    "honors an explicit true override while preserving ordinary spread reads",
    () => {
      const reads: string[] = []
      const marker = { value: "preserved" }
      const aliases = { source: "origin" }
      const defaults = {
        get marker() {
          reads.push("marker")

          return marker
        },
        get showComposition() {
          reads.push("composition")

          return null
        },
        get showCompositionScopeAliases() {
          reads.push("aliases")

          return aliases
        },
      }
      const copy = cloneApplicationCardScope(defaults, "source", {
        newId: "copy",
        hasComposition: true,
      })

      expect(reads).toEqual([
        "marker",
        "composition",
        "aliases",
        "aliases",
        "aliases",
      ])
      expect(copy).not.toBe(defaults)
      expect(copy.marker).toBe(marker)
      expect(copy.showComposition).toBeNull()
      expect(copy.showCompositionScopeAliases).toEqual({
        source: "origin",
        copy: "origin",
      })
      expect(copy.showCompositionScopeAliases).not.toBe(aliases)
      expect(aliases).toEqual({ source: "origin" })
    },
  )
  it.each(["omitted", "undefined"] as const)(
    "preserves composition and alias getter order for an %s override",
    (mode) => {
      const reads: string[] = []
      const marker = { value: "preserved" }
      const aliases = {
        get source() {
          reads.push("source-alias")

          return "origin"
        },
      }
      const defaults = {
        get marker() {
          reads.push("marker")

          return marker
        },
        get showComposition() {
          reads.push("composition")

          return pin
        },
        get showCompositionScopeAliases() {
          reads.push("aliases")

          return aliases
        },
      }
      const options =
        mode === "omitted"
          ? { newId: "copy" }
          : { newId: "copy", hasComposition: undefined }
      const copy = cloneApplicationCardScope(defaults, "source", options)

      expect(reads).toEqual([
        "composition",
        "marker",
        "composition",
        "aliases",
        "aliases",
        "source-alias",
        "aliases",
        "source-alias",
      ])
      expect(copy.marker).toBe(marker)
      expect(copy.showComposition).toBe(pin)
      expect(copy.showCompositionScopeAliases).toEqual({
        source: "origin",
        copy: "origin",
      })
      expect(Object.keys(aliases)).toEqual(["source"])
    },
  )
  it("keeps the original scope when the inferred composition is absent", () => {
    const defaults = { showCompositionScopeAliases: { source: "origin" } }

    expect(
      cloneApplicationCardScope(defaults, "source", { newId: "copy" }),
    ).toBe(defaults)
    expect(
      cloneApplicationCardScope(defaults, "source", {
        newId: "copy",
        hasComposition: undefined,
      }),
    ).toBe(defaults)
    expect(defaults.showCompositionScopeAliases).toEqual({ source: "origin" })
  })
  it("roundtrips an optional V2 pin without changing the original authored order", () => {
    const show = {
      ...authoredFixture(5, 2),
      defaults: { showComposition: pin },
    }
    const native = authoredShowToNativeBundleDraft(
      show,
      "qa-owned",
    ).bundleDraft!
    expect(native.extras.defaults.showComposition).toEqual(pin)
    const restored = nativeBundleToAuthoredShow(
      { quizz: native.quizz, extras: native.extras },
      { includePrivateRoster: false },
    )
    expect(restored.defaults?.showComposition).toEqual(pin)
    expect(
      restored.cards.map((card) =>
        card.kind === "quiz" ? card.question : card.kind,
      ),
    ).toEqual(show.cards.map((card) => card.question))
    expect(
      applicationCompositionPinSchema.safeParse({ ...pin, code: "caller-js" })
        .success,
    ).toBe(false)
  })
  it("projects public role configuration without host templates/media or mutable shared objects", () => {
    const source = appearance(),
      original = JSON.stringify(source)
    const audience = projectApplicationComposition(source, false)
    expect(JSON.stringify(audience)).not.toContain("PRIVATE_MANAGER_SENTINEL")
    expect(audience.document.selection.overrides.roles?.spectator).toBeDefined()
    audience.document.composition.sections = { templates: {} }
    expect(JSON.stringify(source)).toBe(original)
    const host = projectApplicationComposition(source, true)
    expect(JSON.stringify(host)).toBe(original)
    host.document.selection.overrides = {}
    expect(JSON.stringify(source)).toBe(original)
  })
  it("keeps authored card media over published defaults without affecting other cards", () => {
    const source = appearance()
    source.document.scopes = [
      {
        scopeId: "native-card-id",
        selection: {
          themeId: "tadazz-classic",
          themeVersion: "1.0.0",
          overrides: {
            slots: {
              question: { mediaUrl: "/media/theme.png" },
              voting: { mediaUrl: "/media/voting.png" },
            },
            audio: { opening: { muted: true } },
          },
        },
      },
    ]
    const card = {
      themeId: "tadazz-classic",
      themeVersion: "1.0.0",
      overrides: { slots: { question: { mediaUrl: "/media/author.png" } } },
    }
    const before = JSON.stringify({ source, card })
    const merged = applicationCardThemeScope(
      source,
      "native-card-id",
      card,
    ) as (typeof source.document.scopes)[number]["selection"]
    expect(merged.overrides.slots?.question?.mediaUrl).toBe("/media/author.png")
    expect(merged.overrides.slots?.voting?.mediaUrl).toBe("/media/voting.png")
    expect(merged.overrides.audio?.opening?.muted).toBe(true)
    expect(applicationCardThemeScope(source, "other-card", card)).toBe(card)
    expect(JSON.stringify({ source, card })).toBe(before)
  })
  it("merges local element properties over published card and role defaults", () => {
    const source = appearance()
    source.document.scopes = [
      {
        scopeId: "native-card-id",
        selection: {
          themeId: "tadazz-classic",
          themeVersion: "1.0.0",
          overrides: {
            elements: {
              title: { color: "#111111", fontSize: 40 },
              timer: { backgroundColor: "#222222" },
            },
            roles: {
              manager: {
                elements: { title: { color: "#333333", fontWeight: "700" } },
              },
            },
          },
        },
      },
    ]
    const card = {
      themeId: "tadazz-classic",
      themeVersion: "1.0.0",
      overrides: {
        elements: { title: { color: "#abcdef" }, subtitle: { fontSize: 24 } },
        roles: { manager: { elements: { title: { fontSize: 48 } } } },
      },
    }
    const before = JSON.stringify({ source, card })
    const merged = applicationCardThemeScope(
      source,
      "native-card-id",
      card,
    ) as (typeof source.document.scopes)[number]["selection"]
    expect(merged.overrides.elements).toEqual({
      title: { color: "#abcdef", fontSize: 40 },
      timer: { backgroundColor: "#222222" },
      subtitle: { fontSize: 24 },
    })
    expect(merged.overrides.roles?.manager?.elements?.title).toEqual({
      color: "#333333",
      fontWeight: "700",
      fontSize: 48,
    })
    expect(JSON.stringify({ source, card })).toBe(before)
  })
})
