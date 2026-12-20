import { describe, expect, it } from "vitest"
import { BIG12_DESIGN_ID } from "../../core/big12-scene"
import { authoredShowToNativeBundleDraft } from "../../core/show-authoring-convert"
import {
  celebrationGame,
  celebrationShow,
} from "../../core/show-library/celebration-games"
import { ExtensionGameSession } from "./session"
import { StudioShowCoordinator } from "./studio-show-coordinator"

describe("Big 12 live scene projection", () => {
  it.each([true, false])(
    "tracks customized rounds, suspense and tribute with legacy metadata = %s",
    (legacy) => {
      const show = celebrationShow(celebrationGame(BIG12_DESIGN_ID)!)
      show.cards = show.cards.map((card) => {
        if (card.kind === "transition") {
          return {
            ...card,
            title:
              legacy && card.key === "tribute"
                ? "Mazel Tov, [Name]!"
                : `Custom ${card.key}`,
            ...(legacy ? { round: undefined } : {}),
          }
        }
        return card
      })
      const { bundleDraft } = authoredShowToNativeBundleDraft(show)
      expect(bundleDraft).toBeDefined()
      if (!bundleDraft) {
        throw new Error("Big 12 template is not importable")
      }
      const { extras } = bundleDraft
      const session = new ExtensionGameSession("big12", extras)
      const coordinator = new StudioShowCoordinator({
        timeline: extras.timeline,
        scenes: extras.scenes,
        questionIds: extras.questionIds,
        defaults: extras.defaults,
        callbacks: {
          onStartQuestion: (index) => session.onQuestionStart(index),
          onFinish: () => undefined,
          onBroadcastState: () => undefined,
        },
      })
      session.setShowCoordinator(coordinator)

      const sceneRoles: unknown[] = []
      const questionRounds: unknown[] = []
      try {
        coordinator.start()
        for (const item of extras.timeline) {
          const publicExtras = session.getStateSnapshot("player", []).extras
          expect(coordinator.currentStep?.item.id).toBe(item.id)
          if (item.kind === "question") {
            questionRounds.push(publicExtras.big12Round)
            coordinator.onQuestionCompleted(
              extras.questionIds.indexOf(item.questionId),
            )
          } else {
            if (item.kind === "transition") {
              const saved = extras.scenes[item.sceneId]
              expect(saved).not.toHaveProperty("big12Role")
              expect(publicExtras.currentScene).toMatchObject({
                id: item.sceneId,
                title:
                  "title" in saved && saved.title === "Mazel Tov, [Name]!"
                    ? "Mazal Tov!"
                    : "title" in saved
                      ? saved.title
                      : undefined,
              })
              expect(publicExtras.timeline).toBeUndefined()
              sceneRoles.push(
                (publicExtras.currentScene as { big12Role?: string }).big12Role,
              )
            }
            coordinator.advanceScene()
          }
        }
      } finally {
        coordinator.dispose()
      }
      expect(questionRounds).toEqual(
        [1, 2, 3, 4].flatMap((round) => Array<number>(5).fill(round)),
      )
      expect(sceneRoles).toEqual([
        "round",
        "round",
        "round",
        "round",
        "last-question",
        "envelope",
        "tribute",
      ])
    },
  )
})
