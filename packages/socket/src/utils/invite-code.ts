import { randomInt } from "node:crypto"

/** Uniformly choose an unused decimal code, including codes with leading zeroes. */
export const createInviteCode = (
  length = 6,
  usedCodes: Iterable<string> = [],
): string => {
  const capacity = 10 ** length

  if (!Number.isInteger(length) || length < 1 || capacity >= 2 ** 48) {
    throw new RangeError("Invalid invite code length")
  }

  const occupied = [...new Set(usedCodes)]
    .filter((code) => code.length === length && /^[0-9]+$/u.test(code))
    .map(Number)
    .sort((a, b) => a - b)

  if (occupied.length === capacity) {
    throw new Error("Invite code namespace exhausted")
  }

  // Pick an index in the remaining namespace; skip occupied values without a
  // retry loop that can stall when many games are active.
  let code = randomInt(capacity - occupied.length)
  for (const used of occupied) {
    if (used > code) {
      break
    }

    code += 1
  }

  return String(code).padStart(length, "0")
}
