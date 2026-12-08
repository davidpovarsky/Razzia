// Adapter to the current Tadazz billing snapshot and scoped saved-quiz lookup.
// Server-only: inject authoritative functions, never trust browser-supplied snapshot.
// No writes to billing, no room start/reservation, no legacy manager bypass.
const eventPlans = new Set([
  "single-20",
  "single-50",
  "single-100",
  "single-250",
])

export async function readSupportEntitlement({
  principal,
  readAccount,
  ownsSavedQuiz,
  readBillingSnapshot,
  hasNonrevokedPurchase,
  clock = Date.now,
}) {
  const checkedAt = clock()
  const denied = (reason) => ({
    verified: false,
    active: false,
    reason,
    accountId: principal?.accountId,
    gameId: principal?.gameId,
    checkedAt,
    expiresAt: 0,
    humanIntake: true,
  })

  if (
    principal?.verified !== true ||
    typeof principal.accountId !== "string" ||
    typeof principal.gameId !== "string"
  ) {
    return denied("verification_required")
  }

  try {
    const { accountId, gameId } = principal

    if (
      (await readAccount(accountId))?.verified !== true ||
      (await ownsSavedQuiz(accountId, gameId)) !== true
    ) {
      return denied("not_authorized")
    }

    const snapshot = await readBillingSnapshot(accountId)

    if (snapshot?.enabled !== true || !Array.isArray(snapshot.grants)) {
      return denied("billing_unavailable")
    }

    const candidates = snapshot.grants
      .filter(
        (g) =>
          g.tenantId === accountId &&
          g.sourceQuizId === gameId &&
          eventPlans.has(g.planId) &&
          !g.revoked &&
          g.targetGame === null &&
          Number.isSafeInteger(g.startsAt) &&
          g.startsAt <= checkedAt &&
          Number.isSafeInteger(g.expiresAt) &&
          g.expiresAt > checkedAt,
      )
      .sort((a, b) => b.expiresAt - a.expiresAt)
    async function checkCandidate(index) {
      if (index >= candidates.length) {
        return denied("no_active_paid_licence")
      }

      const grant = candidates[index]

      if ((await hasNonrevokedPurchase(accountId, grant.id)) === true) {
        if (clock() >= grant.expiresAt || clock() - checkedAt > 15000) {
          return denied("stale")
        }

        return {
          verified: true,
          active: true,
          accountId,
          gameId,
          checkedAt,
          expiresAt: grant.expiresAt,
        }
      }

      return checkCandidate(index + 1)
    }

    return await checkCandidate(0)
  } catch {
    return denied("authority_unavailable")
  }
}
