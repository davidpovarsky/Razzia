import { afterEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  provider: "paddle" as "paddle" | "creem" | undefined,
  stripeEnabled: true,
  enabled: true,
  paddle: vi.fn(),
  creem: vi.fn(),
  stripe: vi.fn(),
  drain: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@razzia/socket/services/billing", () => ({
  getBilling: () =>
    state.enabled
      ? {
          config: { provider: state.provider },
          inbox: { receive: state.paddle },
          creem:
            state.provider === "creem" ? { receive: state.creem } : undefined,
          stripe: state.stripeEnabled
            ? { receive: state.stripe, drain: state.drain }
            : undefined,
        }
      : undefined,
  requireBilling: vi.fn(),
  isLegacyBillingAccount: vi.fn(),
}))

import { billingRoutes } from "./billing-routes"

afterEach(() => {
  state.provider = "paddle"
  state.stripeEnabled = true
  state.enabled = true
  vi.clearAllMocks()
})

const targets = ["paddle", "creem", "stripe"] as const
const signature = {
  paddle: "Paddle-Signature",
  creem: "creem-signature",
  stripe: "Stripe-Signature",
} as const

describe("billing webhook configuration authorization", () => {
  it.each([
    { provider: "paddle", stripeEnabled: true },
    { provider: "paddle", stripeEnabled: false },
    { provider: "creem", stripeEnabled: true },
    { provider: "creem", stripeEnabled: false },
    { provider: undefined, stripeEnabled: true },
  ] as const)(
    "preserves $provider primary webhooks with additive Stripe=$stripeEnabled",
    async ({ provider, stripeEnabled }) => {
      state.provider = provider
      state.stripeEnabled = stripeEnabled

      for (const target of targets) {
        const accepted =
          target === "stripe"
            ? stripeEnabled
            : target === (provider ?? "paddle")
        const response = await billingRoutes.request(`/webhooks/${target}`, {
          method: "POST",
          headers: { [signature[target]]: `synthetic-${target}` },
          body: "synthetic-event",
        })

        expect(response.status).toBe(accepted ? 200 : 404)
        expect(state[target]).toHaveBeenCalledTimes(accepted ? 1 : 0)

        if (accepted) {
          expect(state[target]).toHaveBeenCalledWith(
            "synthetic-event",
            `synthetic-${target}`,
          )
        }
      }

      expect(state.drain).toHaveBeenCalledTimes(stripeEnabled ? 1 : 0)
    },
  )

  it("does not process webhooks when billing is disabled", async () => {
    state.enabled = false
    for (const target of targets) {
      const response = await billingRoutes.request(`/webhooks/${target}`, {
        method: "POST",
        body: "synthetic-event",
      })
      expect(response.status).toBe(404)
      expect(state[target]).not.toHaveBeenCalled()
    }
    expect(state.drain).not.toHaveBeenCalled()
  })
})
