import { createHash } from "node:crypto"
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import correction from "./family-mixup-privacy-correction-20261206.json" with { type: "json" }
import deployed from "./deployed-theme-definition-hashes-20261206.json" with { type: "json" }
import { showThemeRegistry } from "./registry"
import { showThemeSelectionSchema } from "./selection"
import { canonicalJson, sha256 } from "../show-library/digest"
import { getNativeShowLibrary } from "../show-library/native-library"
import { normalizeApplicationPreviewDraft } from "../show-library/application-preview-input"
import { authoredShowToNativeBundleDraft } from "../show-authoring-convert"
import {
  authoredFixture,
  previewInputFixture,
} from "../show-library/preview-fixtures"
import { withNativePresentationV2 } from "../show-library/composition-document-v2"
import { prepareCompositionPreviewV2 } from "../show-library/composition-preview-v2"
import { getPreviewIdentityId } from "../show-library/identity"
import { produceCompositionNativePreviewInputV2 } from "../show-library/native-preview-renderer-v2"
import { nativePreviewThemeBindingV2Schema } from "../show-library/native-preview-renderer-v2-schema"
import { resolveBundledPreviewThemeV2 } from "../../presentation/show-library-preview/native-theme-admission-v2"
import { readAccountPreviewSource } from "../../server/api/account-preview-source"
import { packageContentSchema } from "../packages/manifest"

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe("Family Mix-Up privacy metadata compatibility", () => {
  it("pins exactly seven redacted provenance fields and every remaining definition byte", () => {
    const definition = showThemeRegistry.get("family-mixup", "1.0.0")!
    expect(correction.changedFields.map(({ assetId }) => assetId)).toEqual([
      "family-mixup.interim-archives",
      "family-mixup.interim-castlewood",
      "family-mixup.interim-leaderboard",
      "family-mixup.interim-legends",
      "family-mixup.interim-secrets",
      "family-mixup.interim-verdict",
      "family-mixup.interim-winner",
    ])
    expect(deployed.hashes["family-mixup@1.0.0"]).toBe(
      correction.priorDefinitionSha256,
    )
    expect(sha256(canonicalJson(definition))).toBe(
      correction.currentDefinitionSha256,
    )
    const changedIds = new Set(
      correction.changedFields.map(({ assetId }) => assetId),
    )
    const unchanged = {
      ...definition,
      assets: definition.assets.map((asset) => {
        if (!changedIds.has(asset.id)) {
          return asset
        }

        const { provenance, ...remainingFields } = asset
        const change = correction.changedFields.find(
          ({ assetId }) => assetId === asset.id,
        )!
        expect(change.field).toBe("provenance")
        expect(sha256(provenance)).toBe(change.newValueSha256)
        expect(change.oldValueSha256).not.toBe(change.newValueSha256)
        const bytes = readFileSync(
          join(
            import.meta.dirname,
            "../../../../packages/web/public",
            asset.url,
          ),
        )
        expect(bytes.byteLength).toBe(asset.bytes)
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(
          asset.sha256,
        )

        return remainingFields
      }),
    }
    expect(sha256(canonicalJson(unchanged))).toBe(
      correction.unchangedDefinitionFieldsSha256,
    )
  })

  it("reopens a saved native 1.0 game, rebinds the current digest, and refuses a stale cached preview pin", () => {
    const root = mkdtempSync(join(tmpdir(), "tql-family-saved-pin-"))
    roots.push(root)
    const selection = { id: "family-mixup", version: "1.0.0", overrides: {} }
    const bundle = authoredShowToNativeBundleDraft(
      {
        ...authoredFixture(2, 5),
        defaults: { showTheme: selection },
      },
      "saved-family",
    ).bundleDraft!
    mkdirSync(join(root, "quizz"))
    mkdirSync(join(root, "extensions/quizzes"), { recursive: true })
    const baseFile = join(root, "quizz/saved-family.json")
    const extrasFile = join(root, "extensions/quizzes/saved-family.json")
    writeFileSync(
      baseFile,
      JSON.stringify({ id: "saved-family", ...bundle.quizz }),
    )
    writeFileSync(extrasFile, JSON.stringify(bundle.extras))
    const before = [readFileSync(baseFile), readFileSync(extrasFile)]
    const saved = readAccountPreviewSource(
      { getPath: (file = "") => join(root, file) },
      "saved-family",
    )
    expect(saved.show.defaults?.showTheme).toEqual(selection)
    expect(saved.assets).toEqual([])
    const applicationDraft = normalizeApplicationPreviewDraft(
      { source: saved.source, show: saved.show, assets: saved.assets },
      { role: "spectator", locale: "en", reducedMotion: true },
    )
    expect(applicationDraft.show.defaults?.showTheme).toEqual(selection)

    // The application reader admits the full saved show. V2 is a separate,
    // deliberately restricted preview contract; bind the reopened selection to
    // its supported synthetic question fixture without altering the saved show.
    const document = withNativePresentationV2(
      {
        format: "tadazz-show-composition",
        schemaVersion: 1,
        selection: saved.show.defaults!.showTheme!,
        composition: {
          schemaVersion: 1,
          id: "saved-family-composition",
          version: "1.0.0",
          baseTheme: { id: selection.id, version: selection.version },
          registry: { id: "saved-family-registry", version: "1.0.0" },
          sections: {},
          roles: {},
          scopes: [],
        },
        scopes: [],
      },
      {
        format: "tadazz-native-presentation-settings",
        schemaVersion: 1,
        defaults: {},
        roles: {},
        cards: [],
      },
    )
    const preview = prepareCompositionPreviewV2(
      previewInputFixture(authoredFixture(2, 5)),
      document,
      { draftRevision: 1 },
    )
    const [, , card] = preview.draft.show.cards

    if (card.kind !== "quiz" && card.kind !== "survey") {
      throw new Error("Synthetic question missing")
    }

    const questionId = getPreviewIdentityId(
      preview.draft.input.identityMap,
      "questions",
      card.key,
    )
    const clock = {
      epoch: 1,
      sequence: 1,
      elapsedMs: 500,
      deadlineMs: 20000,
      paused: false,
    }
    const binding = {
      draft: preview.draft,
      plan: preview.plan,
      currentQuestionId: questionId,
      phase: "voting" as const,
      clock,
    }
    const snapshot = {
      portVersion: 3,
      identityRuleVersion: 2,
      source: "deterministic-fixture",
      phase: "voting",
      clock,
      canAnswer: false,
      question: {
        id: questionId,
        text: card.question,
        questionType: card.questionType,
        playMode: card.kind,
        choices: card.answers.map((answer, index) => ({
          id: `${questionId}.choice.${index + 1}`,
          label: answer.text,
        })),
        solutionAnswerIds: [],
      },
    }
    const produced = produceCompositionNativePreviewInputV2(
      preview,
      snapshot,
      binding,
    )
    expect(produced.kind).toBe("candidate")

    if (produced.kind !== "candidate") {
      throw new Error("Saved Family preview unavailable")
    }

    const current = produced.input.themeBinding
    expect(current.theme).toEqual({ id: "family-mixup", version: "1.0.0" })
    expect(current.definitionSha256).toBe(correction.currentDefinitionSha256)
    const built = getNativeShowLibrary().families.map((family) => ({
      ...family.ref,
      rendererId: family.definition.rendererId,
      definitionSha256: family.definitionSha256,
    }))
    const admitted = resolveBundledPreviewThemeV2(current, built)
    expect(admitted.definition).toBe(
      showThemeRegistry.get("family-mixup", "1.0.0"),
    )
    expect(admitted.diagnostics).toEqual([])
    expect(Object.keys(admitted.slots)).toHaveLength(15)

    // A cached renderer binding is a different contract from saved id/version.
    const staleFile = join(root, "stale-preview-binding.json")
    writeFileSync(
      staleFile,
      JSON.stringify({
        ...current,
        definitionSha256: correction.priorDefinitionSha256,
      }),
    )
    const stale = nativePreviewThemeBindingV2Schema.parse(
      JSON.parse(readFileSync(staleFile, "utf8")),
    )
    expect(() => resolveBundledPreviewThemeV2(stale, built)).toThrow(
      "unbuilt-native-definition",
    )
    expect(() =>
      resolveBundledPreviewThemeV2(
        { ...current, definitionSha256: "0".repeat(64) },
        built,
      ),
    ).toThrow("unbuilt-native-definition")
    expect([readFileSync(baseFile), readFileSync(extrasFile)]).toEqual(before)
  })

  it("keeps persisted theme references separate from compiled preview definition digests", () => {
    const selection = { id: "family-mixup", version: "1.0.0", overrides: {} }
    expect(showThemeSelectionSchema.parse(selection)).toEqual(selection)
    expect(
      showThemeSelectionSchema.safeParse({
        ...selection,
        definitionSha256: correction.priorDefinitionSha256,
      }).success,
    ).toBe(false)
    const content = {
      kind: "game",
      id: "saved-family",
      path: "games/saved-family.json",
      themeRef: "family-mixup@1.0.0",
      demo: false,
    }
    expect(packageContentSchema.parse(content)).toEqual(content)
    expect(
      packageContentSchema.safeParse({
        ...content,
        definitionSha256: correction.priorDefinitionSha256,
      }).success,
    ).toBe(false)
  })
})
