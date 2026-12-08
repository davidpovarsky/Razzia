import { EVENTS } from "@razzia/common/constants"
import { clientEventValidators } from "@razzia/common/validators/socket"
import { extensionCommandSchema } from "@razzia/extensions/core/commands"
import { describe, expect, it } from "vitest"

const wireCommand = clientEventValidators[EVENTS.EXTENSIONS.COMMAND]
const jump = {
  v: 1,
  gameId: "contract-test-game",
  action: "JUMP_TIMELINE",
  payload: { stepIndex: 4, fromIndex: 1, epoch: 2 },
  requestId: "contract-test-jump",
}

describe("extension command transport contract", () => {
  it("admits every canonical action at the socket validation boundary", () => {
    const canonicalActions = extensionCommandSchema.options.map(
      (schema) => schema.shape.action.value,
    )

    expect([...wireCommand.shape.action.options].sort()).toEqual(
      canonicalActions.sort(),
    )
  })

  it("preserves a slide jump through both validation layers", () => {
    const received = wireCommand.parse(jump)

    expect(extensionCommandSchema.parse(received)).toEqual(jump)
  })

  it("retains transport rejection of unknown actions and missing identity", () => {
    expect(
      wireCommand.safeParse({ ...jump, action: "UNRECOGNIZED_COMMAND" })
        .success,
    ).toBe(false)
    expect(wireCommand.safeParse({ ...jump, requestId: "" }).success).toBe(
      false,
    )
    expect(wireCommand.safeParse({ ...jump, gameId: "" }).success).toBe(false)
  })

  it("retains canonical jump bounds and rejects incomplete or extra fields", () => {
    for (const payload of [
      { stepIndex: -1, fromIndex: 1, epoch: 2 },
      { stepIndex: 4.5, fromIndex: 1, epoch: 2 },
      { stepIndex: 4, fromIndex: 1 },
      { stepIndex: 4, fromIndex: 1, epoch: 2, force: true },
    ]) {
      const received = wireCommand.parse({ ...jump, payload })

      expect(extensionCommandSchema.safeParse(received).success).toBe(false)
    }
  })
})
