import { describe, expect, it } from "vitest"
import {
  createDefaultShowTheme,
  resolveShowTheme,
  resolveThemeBackdrop,
  showThemeSelectionSchema,
  SHOW_THEME_SLOTS,
  type ShowThemeSelection,
} from "@razzia/extensions/core"
import { withMoodBackground } from "./mood-preset-background"
import { moodBackground } from "./mood-preset-model"

describe("mood background integration", () => {
  it("keeps an implicit theme implicit when resetting an unused background", () => {
    expect(withMoodBackground(undefined, null)).toBeUndefined()
  })

  it("applies a validated fill without carrying an obsolete image source", () => {
    const selection: ShowThemeSelection = {
      ...createDefaultShowTheme(),
      legacyPolicy: "preserve-saved",
      overrides: {
        slots: {
          question: {
            mediaUrl: "/media/saved-background.png",
            variantId: "saved-motion",
            fit: "contain",
            treatment: { brightness: 0.7 },
            inheritance: "independent",
          },
        },
        audio: { timerExpired: { muted: true } },
        elements: { title: { color: "#FFFFFF", fontSize: 44 } },
      },
    }
    const before = structuredClone(selection)
    const fill = moodBackground("elegant")
    const next = withMoodBackground(selection, fill)

    expect(showThemeSelectionSchema.safeParse(next).success).toBe(true)
    expect(selection).toEqual(before)
    expect(next?.id).toBe(selection.id)
    expect(next?.legacyPolicy).toBe("preserve-saved")
    expect(next?.overrides.slots?.question).toMatchObject({
      fill,
      variantId: "saved-motion",
      fit: "contain",
      treatment: { brightness: 0.7 },
      inheritance: "independent",
    })
    expect(next?.overrides.slots?.question?.mediaUrl).toBeUndefined()
    expect(next?.overrides.audio).toBe(selection.overrides.audio)
    expect(next?.overrides.elements).toBe(selection.overrides.elements)

    for (const slot of SHOW_THEME_SLOTS) {
      expect(next?.overrides.slots?.[slot]?.fill).toEqual(fill)
    }
  })

  it("keeps manual role and card choices ahead of the game-wide preset", () => {
    const roleFill = { kind: "solid", color: "#112233" } as const
    const cardFill = { kind: "solid", color: "#334455" } as const
    const selection: ShowThemeSelection = {
      ...createDefaultShowTheme(),
      overrides: {
        roles: {
          player: {
            slots: {
              question: { fill: roleFill, inheritance: "extended" },
            },
          },
        },
      },
    }
    const next = withMoodBackground(selection, moodBackground("dramatic"))
    const resolved = resolveShowTheme({ selection: next, role: "player" })

    expect(next?.overrides.roles).toBe(selection.overrides.roles)
    expect(resolveThemeBackdrop(resolved, "question").fill).toEqual(roleFill)
    expect(
      resolveThemeBackdrop(resolved, "question", {
        fill: cardFill,
        fit: "cover",
        position: "center",
        overlayOpacity: 0,
      }).fill,
    ).toEqual(cardFill)
  })

  it("resets only global fills while preserving role backgrounds and other choices", () => {
    const selection: ShowThemeSelection = {
      ...createDefaultShowTheme(),
      overrides: {
        slots: {
          question: {
            fill: { kind: "solid", color: "#123456" },
            variantId: "saved-motion",
            treatment: { brightness: 0.8 },
          },
          lobby: { mediaUrl: "/media/manual-lobby.png" },
        },
        roles: {
          spectator: {
            slots: {
              question: {
                fill: { kind: "solid", color: "#ABCDEF" },
                inheritance: "extended",
              },
            },
          },
        },
        audio: { answerSubmitted: { volume: 0.2 } },
      },
    }
    const before = structuredClone(selection)
    const next = withMoodBackground(selection, null)

    expect(selection).toEqual(before)
    expect(next?.overrides.slots?.question?.fill).toBeUndefined()
    expect(next?.overrides.slots?.question).toEqual({
      variantId: "saved-motion",
      treatment: { brightness: 0.8 },
    })
    expect(next?.overrides.slots?.lobby).toBe(selection.overrides.slots?.lobby)
    expect(next?.overrides.roles).toBe(selection.overrides.roles)
    expect(next?.overrides.audio).toBe(selection.overrides.audio)
  })

  it("keeps a role image ahead of a new global fill", () => {
    const selection: ShowThemeSelection = {
      ...createDefaultShowTheme(),
      overrides: {
        roles: {
          spectator: {
            slots: {
              question: {
                mediaUrl: "/media/manual-spectator.png",
                inheritance: "extended",
              },
            },
          },
        },
      },
    }
    const next = withMoodBackground(selection, moodBackground("fun-playful"))
    const resolved = resolveShowTheme({ selection: next, role: "spectator" })
    const background = resolveThemeBackdrop(resolved, "question")

    expect(background.url).toBe("/media/manual-spectator.png")
    expect(background.fill).toBeUndefined()
    expect(next?.overrides.roles).toBe(selection.overrides.roles)
  })

  it("rejects untrusted CSS before it enters saved theme defaults", () => {
    expect(() =>
      withMoodBackground(undefined, {
        kind: "solid",
        color: "url(https://example.test/untrusted.svg)",
      }),
    ).toThrow()
  })
})
