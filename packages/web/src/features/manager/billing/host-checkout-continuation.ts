/** Same-tab convenience only. Never a payment or entitlement authority. */
export const hostCheckoutLifetime = 24 * 60 * 60 * 1000

export interface HostCheckoutContinuation {
  quizId: string
  transactionId: string
  createdAt: number
}

type SessionStore = Pick<Storage, "getItem" | "setItem" | "removeItem">
const safeId = /^[A-Za-z0-9_-]{1,128}$/u

export const validCheckoutTransaction = (id: string) =>
  /^(?:txn_[a-z0-9]{26}|ch_[A-Za-z0-9]{10,64}|cs_(?:test|live)_[A-Za-z0-9]{8,200})$/u.test(
    id,
  )

const key = (accountId: string) => `tadazz-host-checkout:${accountId}`

export function readHostCheckout(
  store: SessionStore | undefined,
  accountId: string,
  now = Date.now(),
): HostCheckoutContinuation | null {
  if (!safeId.test(accountId)) {
    return null
  }

  try {
    const value = JSON.parse(
      store?.getItem(key(accountId)) ?? "null",
    ) as HostCheckoutContinuation | null

    if (
      !value ||
      typeof value.quizId !== "string" ||
      !safeId.test(value.quizId) ||
      typeof value.transactionId !== "string" ||
      !validCheckoutTransaction(value.transactionId) ||
      !Number.isFinite(value.createdAt) ||
      value.createdAt > now ||
      now - value.createdAt > hostCheckoutLifetime
    ) {
      return null
    }

    return value
  } catch {
    return null
  }
}

interface HostCheckoutOptions {
  accountId: string
  quizId: string
  transactionId: string
}

export function rememberHostCheckout(
  store: SessionStore | undefined,
  { accountId, quizId, transactionId }: HostCheckoutOptions,
  now = Date.now(),
) {
  if (
    !safeId.test(accountId) ||
    !safeId.test(quizId) ||
    !validCheckoutTransaction(transactionId)
  ) {
    return
  }

  try {
    store?.setItem(
      key(accountId),
      JSON.stringify({ quizId, transactionId, createdAt: now }),
    )
  } catch {
    /* Optional browser storage */
  }
}

export function clearHostCheckout(
  store: SessionStore | undefined,
  accountId: string,
  quizId: string,
) {
  if (readHostCheckout(store, accountId)?.quizId === quizId) {
    try {
      store?.removeItem(key(accountId))
    } catch {
      /* Optional browser storage */
    }
  }
}

export function hostCheckoutHref(quizId: string) {
  return safeId.test(quizId)
    ? `/studio/prepare?quiz=${encodeURIComponent(quizId)}`
    : null
}

export function hostSessionStorage() {
  try {
    return window.sessionStorage
  } catch {
    return undefined
  }
}
