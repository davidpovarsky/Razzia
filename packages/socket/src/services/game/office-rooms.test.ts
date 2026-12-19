import { it, vi, expect } from "vitest"
import Game from "./index"
import { createFakeIo } from "@razzia/socket/test/fake-io"
import { createQuestion, createQuizz } from "@razzia/socket/test/fixtures"
import { QUESTION_LEAD_IN_MS } from "@razzia/common/constants"
import show from "../../../../../extensions/game-templates/office-plot-twist/show.json"

it("isolates Office phone votes and advance state across simultaneous games", async () => {
  vi.useFakeTimers()
  try {
    const question = show.cards.find((c) => c.kind === "survey")!
    const io = createFakeIo()
    const rooms = ["a", "b"].map((id, n) => {
      const manager = io.createSocket(id)
      const game = new Game(
        io.io,
        id,
        createQuizz([
          createQuestion({
            answers: question.answers!.map((a) => a.text),
            question: question.question!,
            time: 25,
          }),
        ]),
      )
      game.reconnect(manager)
      game.updateSettings({
        endOnAllAnswered: false,
        allowUnregisteredPlayers: true,
      })
      const caller = game.joinOrRebindPhoneCaller({
        callId: id,
        phoneRaw: "+44770090000" + n,
      })
      expect(caller.ok).toBe(true)
      void game.start(manager)
      return {
        game,
        vote: () =>
          game.submitPhoneAnswerByRosterId(caller.rosterPlayerId!, n, id),
      }
    })
    expect(rooms[0].game.gameId).not.toBe(rooms[1].game.gameId)
    await vi.advanceTimersByTimeAsync(8000 + QUESTION_LEAD_IN_MS)
    expect(rooms[0].vote()).toMatchObject({ accepted: true })
    rooms[0].game.advance()
    await vi.advanceTimersByTimeAsync(1000)
    expect(rooms[1].vote()).toMatchObject({ accepted: true })
    rooms[1].game.advance()
    await vi.advanceTimersByTimeAsync(1000)
    for (const [n, id] of ["a", "b"].entries()) {
      const responses = io.lastStatus(id)!.data.responses as Record<
        number,
        number
      >
      expect([responses[0] || 0, responses[1] || 0]).toEqual(
        n ? [0, 1] : [1, 0],
      )
    }
  } finally {
    vi.useRealTimers()
  }
})
