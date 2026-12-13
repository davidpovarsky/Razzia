import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import {
  focusManager,
  QueryClient,
  MutationObserver,
  QueryObserver,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryObserverOptions,
} from "@tanstack/react-query"
import type { BillingSnapshot } from "@razzia/extensions/core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AccountBilling } from "./index"
import { billingRequest } from "./api"
import { rememberHostCheckout } from "./host-checkout-continuation"

// The existing node test project has no DOM. Render the real component's
// initial state, then run its actual options through a QueryObserver so these
// assertions cover scheduled requests/cache transitions, not a copied policy.
vi.hoisted(() => {
  vi.stubGlobal("window", {})
})
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  useQueryClient: vi.fn(),
}))
vi.mock("@razzia/extensions/editor", () => ({
  BillingPanel: () => null,
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("@razzia/web/lib/session", () => ({
  getClientId: () => "billing-test-owner",
}))
vi.mock("./ui", () => ({
  billingUi: { Card: "div", Button: "button" },
}))
vi.mock("./api", () => ({ billingRequest: vi.fn() }))

const owner = "billing-test-owner"
const transaction = "cs_test_ExampleSession0001"
const key = ["billing", owner]
const empty: BillingSnapshot = {
  enabled: true,
  configured: true,
  environment: "sandbox",
  currencies: ["GBP"],
  plans: [],
  grants: [],
  games: [],
  hasCustomer: false,
  subscriptions: [],
}
const withPendingUpgrade: BillingSnapshot = {
  ...empty,
  licenceUpgradeOffers: [
    {
      grantId: "licence-a",
      planId: "upgrade-100",
      currency: "GBP",
      participants: 100,
      amountMinor: 100,
      pendingRequestId: "existing-request",
    },
  ],
}
let client = new QueryClient()
let snapshot: BillingSnapshot = empty
let requestTimes: number[] = []
let stop: (() => void) | undefined = undefined

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-12-11T00:00:00Z"))
  const stored = new Map<string, string>()
  vi.stubGlobal("window", {
    location: { search: "" },
    sessionStorage: {
      getItem: (name: string) => stored.get(name) ?? null,
      setItem: (name: string, value: string) => stored.set(name, value),
      removeItem: (name: string) => stored.delete(name),
    },
  })
  snapshot = empty
  requestTimes = []
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  })
  client.mount()
  vi.mocked(useQueryClient).mockReturnValue(client)
  vi.mocked(useQuery).mockImplementation(
    (options) =>
      ({
        data: client.getQueryData(options.queryKey),
        isPending: false,
        error: null,
      }) as ReturnType<typeof useQuery>,
  )
  const mutation = new MutationObserver<unknown, unknown, unknown>(client, {})
  vi.mocked(useMutation).mockReturnValue({
    ...mutation.getCurrentResult(),
    mutateAsync: mutation.mutate.bind(mutation),
  })
  vi.mocked(billingRequest).mockImplementation(() => {
    requestTimes.push(Date.now())

    return Promise.resolve(snapshot)
  })
})

afterEach(() => {
  stop?.()
  stop = undefined
  client.unmount()
  client.clear()
  focusManager.setFocused(undefined)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mount(hostQuizId?: string) {
  client.setQueryData(key, snapshot)
  renderToStaticMarkup(
    createElement<NonNullable<Parameters<typeof AccountBilling>[0]>>(
      AccountBilling,
      { hostQuizId },
    ),
  )
  const call = vi
    .mocked(useQuery)
    .mock.calls.find(([options]) => options.queryKey[0] === "billing")
  expect(call).toBeDefined()
  const observer = new QueryObserver(
    client,
    call![0] as QueryObserverOptions<BillingSnapshot>,
  )
  stop = observer.subscribe(() => {})

  return observer
}

describe("account billing refresh lifecycle", () => {
  it("fetches an idle account once without starting two-second polling", async () => {
    mount()
    await vi.advanceTimersByTimeAsync(10000)
    expect(billingRequest).toHaveBeenCalledTimes(1)
    expect(billingRequest).toHaveBeenCalledWith(
      "",
      undefined,
      expect.any(AbortSignal),
    )
  })

  it("does not start polling for an invalid return transaction", async () => {
    window.location.search = "?checkout_id=invalid"
    mount()
    await vi.advanceTimersByTimeAsync(6000)
    expect(billingRequest).toHaveBeenCalledTimes(1)
    const [[confirmation]] = vi.mocked(useQuery).mock.calls
    expect(confirmation.enabled).toBe(false)
  })

  it("polls a valid provider return every two seconds with a 120-second cap", async () => {
    window.location.search = `?checkout_id=${transaction}`
    mount()
    await vi.advanceTimersByTimeAsync(1999)
    expect(billingRequest).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(billingRequest).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(119000)
    const completedWindow = requestTimes.length
    expect(requestTimes.at(-1)! - requestTimes[0]).toBeLessThanOrEqual(120000)
    await vi.advanceTimersByTimeAsync(30000)
    expect(requestTimes).toHaveLength(completedWindow)
  })

  it("restores the selected host checkout after reload", async () => {
    rememberHostCheckout(window.sessionStorage, {
      accountId: owner,
      quizId: "quiz-a",
      transactionId: transaction,
    })
    mount("quiz-a")
    await vi.advanceTimersByTimeAsync(4000)
    expect(billingRequest).toHaveBeenCalledTimes(3)
    expect(vi.mocked(useQuery).mock.calls[0][0]).toMatchObject({
      queryKey: ["billing-checkout", owner, transaction],
      enabled: true,
    })
  })

  it("keeps another quiz's stored checkout outside this page's polling", async () => {
    rememberHostCheckout(window.sessionStorage, {
      accountId: owner,
      quizId: "quiz-a",
      transactionId: transaction,
    })
    mount("quiz-b")
    await vi.advanceTimersByTimeAsync(6000)
    expect(billingRequest).toHaveBeenCalledTimes(1)
  })

  it("polls restored snapshot upgrades before a local checkout ID is known", async () => {
    snapshot = withPendingUpgrade
    mount()
    await vi.advanceTimersByTimeAsync(4000)
    expect(billingRequest).toHaveBeenCalledTimes(3)
    expect(vi.mocked(useQuery).mock.calls[0][0].enabled).toBe(false)

    // A settled/cancelled upgrade removes its pending offer in the shared
    // snapshot. The next request must stop the otherwise idle interval.
    snapshot = empty
    await vi.advanceTimersByTimeAsync(2000)
    expect(billingRequest).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(6000)
    expect(billingRequest).toHaveBeenCalledTimes(4)
  })

  it("stops a confirmed return without suppressing another pending upgrade", async () => {
    window.location.search = `?checkout_id=${transaction}`
    client.setQueryData(["billing-checkout", owner, transaction], {
      completed: true,
    })
    snapshot = withPendingUpgrade
    mount()
    await vi.advanceTimersByTimeAsync(4000)
    expect(billingRequest).toHaveBeenCalledTimes(3)
    snapshot = empty
    await vi.advanceTimersByTimeAsync(2000)
    expect(billingRequest).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(6000)
    expect(billingRequest).toHaveBeenCalledTimes(4)
  })

  it("keeps explicit refresh, upgrade invalidation, and return-to-tab refresh", async () => {
    const observer = mount()
    await vi.advanceTimersByTimeAsync(6000)
    expect(billingRequest).toHaveBeenCalledTimes(1)
    await observer.refetch()
    expect(billingRequest).toHaveBeenCalledTimes(2)

    // LicenceUpgradeControl already invalidates this shared key on success,
    // error and cancellation. Disabling the idle interval must not disable it.
    await client.invalidateQueries({ queryKey: key })
    expect(billingRequest).toHaveBeenCalledTimes(3)
    focusManager.setFocused(false)
    focusManager.setFocused(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(billingRequest).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(6000)
    expect(billingRequest).toHaveBeenCalledTimes(4)
  })
})
