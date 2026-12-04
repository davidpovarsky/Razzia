import { randomUUID } from "node:crypto"
import { describe, expect, it } from "vitest"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtras,
} from "../../core/index"
import { quizExtrasV2Schema } from "../../core/studio-timeline-schema"
import { ExtensionGameSession } from "./session"
import { StudioShowCoordinator } from "./studio-show-coordinator"

describe("public authored leaderboard metadata", () => {
  it.each([
    { family: false, count: 10 },
    { family: true, count: 16 },
  ])(
    "keeps $count public ranks, marks only the final card and hides future timeline (Family=$family)",
    ({ family, count }) => {
      const questionIds = Array.from({ length: 3 }, () => randomUUID())
      const leaderIds = Array.from({ length: 3 }, () => randomUUID())
      const closingId = randomUUID()
      const base = createDefaultQuizExtras(
        randomUUID(),
        questionIds,
        computeCanonicalBaseDigest({ subject: "Synthetic show" }),
      )
      const extras = quizExtrasV2Schema.parse({
        ...base,
        schemaVersion: 2,
        timeline: [
          ...questionIds.flatMap((questionId, index) => [
            { id: randomUUID(), kind: "question", questionId },
            {
              id: randomUUID(),
              kind: "leaderboard",
              sceneId: leaderIds[index],
            },
          ]),
          { id: randomUUID(), kind: "closing", sceneId: closingId },
        ],
        scenes: Object.fromEntries<unknown>([
          ...leaderIds.map(
            (id) =>
              [
                id,
                {
                  id,
                  kind: "leaderboard",
                  title: "Identical honour roll title",
                  durationMs: 24000,
                  advance: "manual",
                },
              ] as const,
          ),
          [
            closingId,
            {
              id: closingId,
              kind: "closing",
              title: "Closing",
              durationMs: 6000,
              advance: "manual",
            },
          ] as const,
        ]),
        defaults: family
          ? {
              showTheme: {
                id: "family-mixup",
                version: "1.1.0",
                overrides: {},
              },
            }
          : {},
      })
      const session = new ExtensionGameSession("synthetic-live-show", extras)
      const realPlayers = Array.from({ length: 16 }, (_, i) => ({
        displayName: "Player " + (i + 1),
        points: 1600 - i * 100,
      }))
      session.setDelegate({
        getLeaderboard: () => [...realPlayers].reverse(),
      })
      const coordinator = new StudioShowCoordinator({
        timeline: extras.timeline,
        scenes: extras.scenes,
        questionIds,
        defaults: extras.defaults,
        callbacks: {
          onStartQuestion: (index) => session.onQuestionStart(index),
          onFinish: () => undefined,
          onBroadcastState: () => undefined,
        },
      })
      session.setShowCoordinator(coordinator)

      try {
        coordinator.start()
        for (const index of [0, 1, 2]) {
          coordinator.onQuestionCompleted(index)
          expect(coordinator.currentStep?.item.kind).toBe("leaderboard")
          const player = session.getStateSnapshot("player", [])
          expect(player.extras.activeSceneData).toEqual({
            leaderboard: {
              entries: realPlayers
                .slice(0, count)
                .map((player, i) => ({ ...player, rank: i + 1 })),
              isFinal: index === 2,
            },
          })
          expect(player.extras.timeline).toBeUndefined()
          expect(player.extras.scenes).toBeUndefined()
          expect(
            session.getStateSnapshot("manager", []).extras.activeSceneData,
          ).toEqual(player.extras.activeSceneData)
          coordinator.advanceScene()
        }
        expect(coordinator.currentStep?.item.kind).toBe("closing")
        if (family) {
          const winnerScene = session.getStateSnapshot("manager", []).extras
            .activeSceneData
          expect(winnerScene).toHaveProperty("leaderboard", {
            entries: realPlayers.map((player, index) => ({
              ...player,
              rank: index + 1,
            })),
            isFinal: true,
          })
        }
      } finally {
        coordinator.dispose()
      }
    },
  )
})
