import { describe, expect, it } from "vitest"
import {
  PRESENTATION_COPY_KEYS,
  presentationCopySchema,
  projectThemePresentationCopy,
} from "../../core/presentation-copy"
import { PRESENTATION_LOCALES } from "../../core/presentation-language"
import manifest from "../../core/show-themes/razzia.manifest.json" with { type: "json" }
import {
  runtimeSnapshotSchema,
  runtimeSnapshotForCapabilities,
  RendererMessageGuard,
  rendererMessageSchema,
  type RuntimeSnapshot,
} from "../../core/packages/protocol"
import { showThemeDefinitionSchema } from "../../core/show-themes/definition"
import { previewNativeLabels } from "../show-library-preview/i18n"
import { themeControlLabels, themePresentationLabels } from "./sdk-labels"

const theme = showThemeDefinitionSchema.parse({
  ...manifest,
  localizations: {
    ...manifest.localizations,
    en: {
      ...manifest.localizations.en,
      "tadazzShow.v4.questionLabel": "CHALLENGE",
    },
    he: {
      ...manifest.localizations.he,
      "tadazzShow.votingOpen": "מצביעים עכשיו",
      "tadazzShow.v4.choiceSelected": "נבחרה תשובה",
      "tadazzShow.v4.questionLabel": "{{bad}}",
      "tadazzShow.points": "PRIVATE_DYNAMIC {{score}}",
      "private.secret": "MUST_NOT_PROJECT",
    },
  },
})

function snapshot(): RuntimeSnapshot {
  return runtimeSnapshotSchema.parse({
    roomId: "room",
    questionId: "question",
    epoch: 1,
    sequence: 1,
    role: "spectator",
    phase: "results",
    locale: "he",
    reducedMotion: false,
    title: "Title",
    question: "Question",
    answers: [
      { id: "1", label: "A" },
      { id: "2", label: "B" },
    ],
    leaders: [],
    personalResult: null,
    serverTime: 1000,
    deadline: null,
    remainingMs: 0,
    paused: false,
    canAnswer: false,
    labels: { submit: "Submit", waiting: "Waiting", results: "Results" },
    presentation: { slot: "resultsReveal" },
    presentationCopy: projectThemePresentationCopy(theme, "he"),
  })
}

describe("external SDK v4 static presentation copy", () => {
  it("projects exact active language only and excludes dynamic or private fields", () => {
    expect(projectThemePresentationCopy(theme, "HE_il")).toEqual({
      "tadazzShow.votingOpen": "מצביעים עכשיו",
      "tadazzShow.v4.choiceSelected": "נבחרה תשובה",
    })
    expect(projectThemePresentationCopy(theme, "en")).toEqual({
      "tadazzShow.v4.questionLabel": "CHALLENGE",
    })
    expect(projectThemePresentationCopy(theme, "fr")).toBeUndefined()
    for (const invalid of [
      { "private.secret": "no" },
      { "tadazzShow.points": "12" },
      { "tadazzShow.v4.questionLabel": "{{bad}}" },
      { "tadazzShow.v4.questionLabel": " " },
      { "tadazzShow.v4.questionLabel": "x".repeat(1001) },
    ]) {
      expect(presentationCopySchema.safeParse(invalid).success).toBe(false)
    }
  })
  it("never leaks v4 additions into strict v0-v3 snapshots or changes answer IDs", () => {
    const state = snapshot()
    const oldSchema = runtimeSnapshotSchema.omit({ presentationCopy: true })
    expect(oldSchema.safeParse(state).success).toBe(false)
    for (const version of [undefined, 1, 2, 3] as const) {
      const publicState = runtimeSnapshotForCapabilities(state, version)
      expect(publicState).not.toHaveProperty("presentationCopy")
      expect(publicState.answers).toEqual(state.answers)
      expect(oldSchema.safeParse(publicState).success).toBe(true)
    }
    expect(runtimeSnapshotForCapabilities(state, 3).presentation).toEqual(
      state.presentation,
    )
    expect(runtimeSnapshotForCapabilities(state, 4)).toBe(state)
    expect(state.presentationCopy).toBeDefined()
  })
  it("negotiates v4 after v3 while leaving the READY envelope unchanged", () => {
    const channel = "a".repeat(64)
    const context = {
      roomId: "room",
      questionId: "question",
      role: "spectator" as const,
      epoch: 1,
    }
    const guard = new RendererMessageGuard(channel)
    const ready = {
      ...context,
      v: 1,
      channel,
      sequence: 1,
      type: "READY",
      runtimeApi: 1,
    }
    expect(guard.accept(ready, context, 1000)?.type).toBe("READY")
    for (const version of [1, 2, 3, 4]) {
      const capability = {
        ...context,
        v: 1,
        channel,
        sequence: version + 1,
        type: "RUNTIME_CAPABILITIES",
        snapshotMetadataVersion: version,
      }
      expect(guard.accept(capability, context, 1000 + version)?.type).toBe(
        "RUNTIME_CAPABILITIES",
      )
    }
    expect(
      rendererMessageSchema.safeParse({
        ...ready,
        type: "RUNTIME_CAPABILITIES",
        snapshotMetadataVersion: 5,
      }).success,
    ).toBe(false)
  })
  it.each(PRESENTATION_LOCALES)(
    "uses native dictionary and theme copy parity in %s",
    (locale) => {
      const labels = themePresentationLabels({
        locale,
        presentationCopy: projectThemePresentationCopy(theme, locale),
      })
      const native = previewNativeLabels(locale, theme)
      expect(Object.keys(labels).length).toBe(PRESENTATION_COPY_KEYS.length)
      for (const key of PRESENTATION_COPY_KEYS) {
        expect(labels[key].trim(), key).not.toBe("")
        expect(labels[key]).not.toMatch(
          /^(?:extensions:|tadazzShow\.|v4\.)|\{\{/u,
        )
      }
      expect(labels["tadazzShow.votingOpen"]).toBe(native.v4Labels.votingOpen)
      expect(labels["tadazzShow.v4.questionLabel"]).toBe(
        native.v4Labels.questionLabel,
      )
      expect(
        themeControlLabels(locale, projectThemePresentationCopy(theme, locale))
          .selected,
      ).toBe(native.v4Labels.choiceSelected)
    },
  )
})
