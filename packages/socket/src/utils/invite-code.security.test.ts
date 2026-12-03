import { randomInt, randomUUID } from "node:crypto"
import { afterAll, afterEach, expect, it, vi } from "vitest"
import { createInviteCode } from "./game"
import { launchNativeGame } from "../services/game-launch"
import Registry from "../services/registry"
import { setIo } from "../services/io"
import { createFakeIo } from "../test/fake-io"
import { createQuestion, createQuizz } from "../test/fixtures"

const randomIndex = vi.hoisted(() => vi.fn<(max: number) => number>())

vi.mock("node:crypto", async (original) => ({
  ...(await original<typeof import("node:crypto")>()),
  randomInt: randomIndex,
}))

afterEach(() => {
  for (const game of Registry.getInstance().getAllGames()) {
    Registry.getInstance().removeGame(game.gameId)
  }
  vi.restoreAllMocks()
})
afterAll(() => Registry.getInstance().stopCleanupTask())

it("uses cryptographic selection and preserves six digits and leading zeroes", () => {
  randomIndex.mockReturnValue(0)
  vi.spyOn(Math, "random").mockImplementation(() => {
    throw new Error("Predictable randomness must not choose invite codes")
  })
  expect(createInviteCode()).toBe("000000")
  expect(randomInt).toHaveBeenCalledWith(1_000_000)
})

it("selects uniformly from the remaining namespace without collision retries", () => {
  randomIndex.mockReturnValue(0)
  expect(createInviteCode(6, ["000000", "000001", "000001", "invalid"])).toBe(
    "000002",
  )
  expect(randomInt).toHaveBeenLastCalledWith(999_998)
  randomIndex.mockReturnValue(5)
  expect(createInviteCode(1, ["0", "3"])).toBe("7")
  expect(randomInt).toHaveBeenLastCalledWith(8)
  randomIndex.mockReturnValue(0)
  expect(
    createInviteCode(1, ["0", "1", "2", "3", "4", "5", "6", "7", "8"]),
  ).toBe("9")
  expect(() =>
    createInviteCode(
      1,
      Array.from({ length: 10 }, (_, i) => String(i)),
    ),
  ).toThrow("Invite code namespace exhausted")
})

it("allocates distinct codes for real consecutively launched rooms even at the same random index", () => {
  randomIndex.mockReturnValue(0)
  setIo(createFakeIo().io)
  const quiz = { ...createQuizz([createQuestion()]), id: randomUUID() }
  const first = launchNativeGame({ managerId: randomUUID(), quiz })
  const second = launchNativeGame({ managerId: randomUUID(), quiz })
  expect(first.inviteCode).toBe("000000")
  expect(second.inviteCode).toBe("000001")
  expect(Registry.getInstance().getGameByInviteCode(first.inviteCode)).toBe(
    first,
  )
  expect(Registry.getInstance().getGameByInviteCode(second.inviteCode)).toBe(
    second,
  )
})
