import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { NativeRazziaPlayerResult } from "@razzia/extensions/presentation"
import { resolveCardStageAnimations } from "@razzia/extensions/core"
import { PLAYER_TEXT_PLATE } from "@razzia/web/features/game/utils/player-text-plate"

import PlayerFinished from "./PlayerFinished"
import { NativeQuestionHeading } from "./QuestionPresentation"

const plated = (node: ReactNode) => {
  const html = renderToStaticMarkup(node)
  const at = html.indexOf(PLAYER_TEXT_PLATE)
  expect(at).toBeGreaterThan(-1)
  // The theme's own text colour is white in Staff Party, on a cream picture.
  expect(html).not.toContain("--show-theme-foreground")

  return html.slice(at)
}

const heading = (plate: boolean) =>
  createElement(NativeQuestionHeading, {
    question: "What does the staff room need?",
    stageAnimations: resolveCardStageAnimations({}),
    questionDecoration: { preset: "none" } as never,
    epoch: 1,
    plate,
  })

describe("text on a player's phone", () => {
  it("keeps the end screen on the dark plate", () => {
    const html = plated(
      createElement(PlayerFinished, {
        data: { rank: 1, subject: "Staff Party" },
      }),
    )
    expect(html).toContain("Staff Party")
    expect(html).toContain("game:rank")
  })

  it("keeps the result on the dark plate", () => {
    const html = plated(
      createElement(NativeRazziaPlayerResult, {
        data: {
          correct: false,
          message: "game:wrong",
          points: 0,
          myPoints: 0,
          rank: 2,
          aheadOfMe: null,
        },
      }),
    )
    expect(html).toContain("game:wrong")
  })

  it("keeps the question on the plate for a player only", () => {
    expect(plated(heading(true))).toContain("What does the staff room need?")
    expect(renderToStaticMarkup(heading(false))).not.toContain(
      PLAYER_TEXT_PLATE,
    )
  })
})
