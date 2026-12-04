import { describe, expect, it } from "vitest"
import { EVENTS } from "@razzia/common/constants"
import { clientEventValidators } from "./socket"

const validator = clientEventValidators[EVENTS.PLAYER.SELECTED_ANSWER]
const message = (data: Record<string, unknown>) => ({ gameId: "room", data })

describe("optional player answer identity", () => {
  it("keeps legacy and numeric estimation answer values unchanged", () => {
    expect(validator.parse(message({ answerKeys: [-2.5] }))).toEqual(
      message({ answerKeys: [-2.5] }),
    )
    expect(
      validator.parse(message({ answerKeys: [0], epoch: 0, questionId: "q1" })),
    ).toEqual(message({ answerKeys: [0], epoch: 0, questionId: "q1" }))
  })

  it.each([
    { epoch: 1 },
    { questionId: "q1" },
    { epoch: -1, questionId: "q1" },
    { epoch: 0.5, questionId: "q1" },
    { epoch: Number.MAX_SAFE_INTEGER + 1, questionId: "q1" },
    { epoch: "1", questionId: "q1" },
    { epoch: 1, questionId: "" },
    { epoch: null, questionId: "q1" },
  ])("rejects a partial or malformed supplied scope: %j", (scope) => {
    expect(
      validator.safeParse(message({ answerKeys: [0], ...scope })).success,
    ).toBe(false)
  })
})
