import { describe, expect, it } from "vitest"
import {
  clearHostCheckout,
  hostCheckoutHref,
  hostCheckoutLifetime,
  readHostCheckout,
  rememberHostCheckout,
  validCheckoutTransaction,
} from "./host-checkout-continuation"
const memory = () => {
  const map = new Map<string, string>()

  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
}
const stripe = "cs_test_0123456789"
describe("host checkout continuation", () => {
  it("keeps the exact quiz in the correct account only", () => {
    const s = memory()
    rememberHostCheckout(
      s,
      { accountId: "owner-a", quizId: "quiz-a", transactionId: stripe },
      100,
    )
    expect(readHostCheckout(s, "owner-a", 101)?.quizId).toBe("quiz-a")
    expect(readHostCheckout(s, "owner-b", 101)).toBeNull()
    expect(hostCheckoutHref("quiz-a")).toBe("/studio/prepare?quiz=quiz-a")
  })
  it("expires abandoned intent and rejects invalid or external destinations", () => {
    const s = memory()
    rememberHostCheckout(
      s,
      { accountId: "owner", quizId: "quiz", transactionId: stripe },
      100,
    )
    expect(
      readHostCheckout(s, "owner", 100 + hostCheckoutLifetime + 1),
    ).toBeNull()
    expect(hostCheckoutHref("//external.example")).toBeNull()
    expect(hostCheckoutHref("x?quiz=other")).toBeNull()
    rememberHostCheckout(
      s,
      {
        accountId: "owner",
        quizId: "https://external.example",
        transactionId: stripe,
      },
      101,
    )
    expect(readHostCheckout(s, "owner", 102)?.quizId).toBe("quiz")
  })
  it("supports only provider status identifiers and storage failures safely", () => {
    expect(validCheckoutTransaction(stripe)).toBe(true)
    expect(validCheckoutTransaction("txn_0123456789abcdefghijklmnop")).toBe(
      true,
    )
    expect(validCheckoutTransaction("../billing")).toBe(false)
    expect(readHostCheckout(undefined, "owner")).toBeNull()
    const blocked = {
      getItem: () => {
        throw Error("blocked")
      },
      setItem: () => {
        throw Error("blocked")
      },
      removeItem: () => {
        throw Error("blocked")
      },
    }
    expect(() =>
      rememberHostCheckout(blocked, {
        accountId: "owner",
        quizId: "quiz",
        transactionId: stripe,
      }),
    ).not.toThrow()
    expect(readHostCheckout(blocked, "owner")).toBeNull()
  })
  it("clears only the successfully launched selected game", () => {
    const s = memory()
    rememberHostCheckout(s, {
      accountId: "owner",
      quizId: "quiz",
      transactionId: stripe,
    })
    clearHostCheckout(s, "owner", "other")
    expect(readHostCheckout(s, "owner")?.quizId).toBe("quiz")
    clearHostCheckout(s, "owner", "quiz")
    expect(readHostCheckout(s, "owner")).toBeNull()
  })
})
