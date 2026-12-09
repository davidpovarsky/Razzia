import type { BillingPlan } from "../../core/billing"

const tiers = [20, 50, 100, 250]

export function upgradeTiers(id: string) {
  const match = /^upgrade-(20|50|100|250)-(20|50|100|250)$/u.exec(id)

  if (!match) {
    return undefined
  }

  const from = Number(match[1])
  const to = Number(match[2])

  return tiers.includes(from) && tiers.includes(to) && from < to
    ? { from, to }
    : undefined
}

export function validLicenceUpgradePlan(
  plan: BillingPlan,
  catalog: BillingPlan[],
) {
  const pair = upgradeTiers(plan.id)

  if (
    !pair ||
    plan.kind !== "upgrade" ||
    plan.participants !== pair.to ||
    plan.games !== 1 ||
    plan.phoneMinutes !== 0
  ) {
    return false
  }

  const from = catalog.find(
    (p) => p.id === `single-${pair.from}` && p.kind === "single",
  )
  const to = catalog.find(
    (p) => p.id === `single-${pair.to}` && p.kind === "single",
  )

  return Boolean(
    from &&
    to &&
    from.participants === pair.from &&
    to.participants === pair.to &&
    plan.prices.every((price) => {
      const before = from.prices.find((p) => p.currency === price.currency)
      const after = to.prices.find((p) => p.currency === price.currency)

      return (
        before &&
        after &&
        price.amountMinor > 0 &&
        after.amountMinor - before.amountMinor === price.amountMinor
      )
    }),
  )
}
