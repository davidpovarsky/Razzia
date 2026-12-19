import { EVENTS } from "@razzia/common/constants"
import { extensionStateEnvelopeSchema } from "@razzia/extensions/core"
import Game from "@razzia/socket/services/game"
import { createFakeIo } from "@razzia/socket/test/fake-io"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import { expect, it } from "vitest"

it("keeps two hosts converged, serializes navigation, and sends private receipts only to their origin", () => {
  const fake = createFakeIo()
  const quiz = { ...createQuizz([createQuestion()]), id: "multi-host-fixture" }
  const game = new Game(fake.io, "same-manager", quiz)
  const first = fake.createSocket("primary", "same-manager")
  const second = fake.createSocket("secondary", "same-manager")
  const display = fake.createSocket("audience")
  const event = (socketId: string) =>
    extensionStateEnvelopeSchema.parse(
      fake.lastEvent(socketId, EVENTS.EXTENSIONS.STATE)?.data,
    )

  try {
    game.reconnect(first)
    game.reconnect(second)
    game.joinSpectator(display)
    expect(game.manager.id).toBe(first.id)
    expect(fake.disconnected).toEqual([])
    expect(event(first.id).gameId).toBe(event(second.id).gameId)
    expect(event(first.id).extras.hostControlRevision).toBe(
      event(second.id).extras.hostControlRevision,
    )
    expect(event(display.id).extras.hostControlRevision).toBeUndefined()

    const version = game.hostControlRevision
    const advance = (
      socketId: string,
      requestId: string,
      hostControlRevision: number,
    ) =>
      game.handleExtensionCommand(
        {
          v: 1,
          gameId: game.gameId,
          action: "NEXT_SCREEN",
          payload: {},
          requestId,
          hostControlRevision,
        },
        socketId,
      )
    expect(advance(first.id, "primary-open", version)).toMatchObject({
      success: true,
    })
    expect(event(first.id).extras.hostMutationReceipt).toBe("primary-open")
    expect(event(second.id).extras.hostMutationReceipt).toBeUndefined()
    expect(event(display.id).extras.hostMutationReceipt).toBeUndefined()
    expect(advance(first.id, "primary-open", version)).toMatchObject({
      success: true,
      deduplicated: true,
    })
    expect(() => advance(second.id, "same-phase-again", version)).toThrow(
      "staleHostControl",
    )
    expect(event(first.id).extras.presentationLaunch).toMatchObject({
      stage: "opening",
    })

    expect(
      advance(second.id, "secondary-next", game.hostControlRevision),
    ).toMatchObject({ success: true })
    expect(event(first.id).extras.hostMutationReceipt).toBeUndefined()
    expect(event(second.id).extras.hostMutationReceipt).toBe("secondary-next")
    expect(event(display.id).extras.hostMutationReceipt).toBeUndefined()
    expect(event(first.id).extras.presentationLaunch).toMatchObject({
      stage: "lobby",
    })
    expect(event(first.id).extras.presentationLaunch).toEqual(
      event(second.id).extras.presentationLaunch,
    )

    game.updateSettings({ endOnAllAnswered: false, answerTimerSeconds: 14 })
    expect(event(first.id).extras.hostSettings).toMatchObject({
      endOnAllAnswered: false,
      answerTimerSeconds: 14,
    })
    expect(event(second.id).extras.hostSettings).toEqual(
      event(first.id).extras.hostSettings,
    )
    expect(event(display.id).extras.hostSettings).toBeUndefined()

    first.disconnect()
    expect(game.setManagerDisconnected(first.id)).toBe(false)
    expect(game.manager).toMatchObject({ id: second.id, connected: true })
    expect(game.hasManagerSocket(first.id)).toBe(false)
    expect(game.hasManagerSocket(second.id)).toBe(true)
    second.disconnect()
    expect(game.setManagerDisconnected(second.id)).toBe(true)
    expect(game.manager.connected).toBe(false)
  } finally {
    game.dispose()
  }
})
