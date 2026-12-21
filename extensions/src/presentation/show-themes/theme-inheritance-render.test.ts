import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { updateScopedTheme } from "../../core/show-themes/selection"
import { ShowThemeScope, ThemeVisualSlotProvider } from "./context"
import {
  FamilyMixupScene,
  FamilyMixupWinner,
} from "../family-mixup/FamilyMixupScene"
import { StageBackdropV4 } from "../tadazz-v4/components"
import {
  TadazzCountdownScreen,
  TadazzMessageScreen,
} from "../tadazz-show/native-scene-screens"
const selection = { id: "family-mixup", version: "1.1.0", overrides: {} }
const render = (
  child: ReturnType<typeof createElement>,
  slot: "leaderboard" | "closing" | "interlude",
  mode?: "independent" | "celebration",
) => {
  const scope = mode
    ? updateScopedTheme(undefined, selection, {
        slots: {
          [slot]:
            mode === "celebration"
              ? { variantId: `family-mixup.${slot}.celebration` }
              : { inheritance: "independent" },
        },
      })
    : undefined
  const theme = resolveShowTheme({ selection, scope, role: "manager" })

  return renderToStaticMarkup(
    createElement(
      ShowThemeScope,
      { theme },
      createElement(ThemeVisualSlotProvider, { value: slot }, child),
    ),
  )
}
describe("shared Family visual stage", () => {
  it("never changes leaderboard tone because of a customer's wording", () => {
    for (const title of [
      "Final results",
      "Champions",
      "Leaderboard",
      "הזוכים",
    ]) {
      const html = render(
        createElement(FamilyMixupScene, {
          scene: "leaderboard",
          data: { title },
        }),
        "leaderboard",
      )
      expect(html).toContain("fm-leaderboard")
      expect(html).not.toContain("fm-dark")
    }
  })
  it("only uses the festive stage when its declared variant is chosen", () => {
    const html = render(
      createElement(FamilyMixupWinner, {
        title: "Champion",
        name: "Alex",
        score: 42,
        thanksLabel: "Thanks",
      }),
      "closing",
      "celebration",
    )
    expect(html).toContain("fm-dark")
    expect(html).toContain("Alex")
  })
  it("does not inherit a theme background on a standalone screen", () => {
    const child = createElement(StageBackdropV4, {
      scene: "interlude",
      data: {},
      assetBase: "/tadazz-show/v4/",
    })
    expect(render(child, "interlude")).toContain("stage-bright.webp")
    expect(render(child, "interlude", "celebration")).toContain(
      "stage-finale.webp",
    )
    expect(render(child, "interlude", "independent")).not.toContain(".webp")
  })
  it("wraps real native countdown and empty leaderboard in the Family frame", () => {
    expect(
      render(
        createElement(TadazzCountdownScreen, {
          seconds: 10,
          controlledTimeMs: 0,
        }),
        "interlude",
      ),
    ).toContain("family-studio")
    expect(
      render(
        createElement(TadazzMessageScreen, {
          headline: "Leaderboard",
          element: "leaderboard",
        }),
        "leaderboard",
      ),
    ).toContain('data-native-theme="family-mixup"')
  })
})
