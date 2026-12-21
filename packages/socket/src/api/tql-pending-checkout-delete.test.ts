import { createHash, randomUUID } from "node:crypto"
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { SESSION_ROLES } from "@razzia/common/constants"
import { isEnhancedBundle } from "@razzia/extensions/core"
import { getAccountDb } from "@razzia/socket/services/account-db"
import { ensureAccountStorage } from "@razzia/socket/services/account-directory"
import { withAccountSync } from "@razzia/socket/services/account-scope"
import { mintToken } from "@razzia/socket/services/auth"
import {
  closeBilling,
  getBilling,
  requireBilling,
} from "@razzia/socket/services/billing"
import { getPath } from "@razzia/socket/services/config"
import Registry from "@razzia/socket/services/registry"
import {
  createOwnedQuiz,
  http,
} from "@razzia/socket/test/tql-commercial-runtime"
import {
  configureRecoveryBilling,
  SyntheticCheckoutProvider,
  type RecoveryProvider,
} from "@razzia/socket/test/tql-checkout-provider"

// The baseline imports only existing exports, so its two selected cases also
// execute against the original source without a missing-export setup failure.
const actualFetch = globalThis.fetch
const provider = new SyntheticCheckoutProvider(actualFetch)
let loopbackOrigin: string | undefined = undefined
let heldGet:
  | {
      hostname: string
      pathname: string
      hits: number
      released: Promise<void>
      release: () => void
    }
  | undefined = undefined

beforeAll(() => {
  configureRecoveryBilling()
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))

      if (url.hostname === "127.0.0.1") {
        if (
          url.protocol !== "http:" ||
          !url.port ||
          url.username ||
          url.password ||
          (loopbackOrigin !== undefined && url.origin !== loopbackOrigin)
        ) {
          throw new Error("The fixture permits only its owned loopback HTTP")
        }

        loopbackOrigin ??= url.origin
      } else if (
        url.protocol !== "https:" ||
        url.port ||
        url.username ||
        url.password ||
        !["api.stripe.com", "test-api.creem.io"].includes(url.hostname)
      ) {
        throw new Error("The fixture prohibits external provider traffic")
      }

      const barrier = heldGet
      const method =
        init?.method ?? (input instanceof Request ? input.method : "GET")

      if (
        barrier?.hits === 0 &&
        method === "GET" &&
        url.hostname === barrier.hostname &&
        url.pathname === barrier.pathname
      ) {
        barrier.hits += 1
        await barrier.released
      }

      return provider.request(input, init)
    },
  )
})

afterAll(() => {
  heldGet?.release()
  heldGet = undefined
  vi.unstubAllGlobals()
})

async function responseObject(response: Response) {
  if (response.status === 204) {
    return {}
  }

  return z.record(z.string(), z.unknown()).parse(await response.json())
}

async function purchaseFixture(selected: RecoveryProvider) {
  const tenant = randomUUID()
  getAccountDb()
    .prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,0)")
    .run(
      tenant,
      `${tenant}@example.invalid`,
      "synthetic",
      "synthetic",
      Date.now(),
      Date.now(),
    )
  ensureAccountStorage(tenant)
  const { token } = await mintToken(tenant, SESSION_ROLES.MANAGER)
  const quiz = await createOwnedQuiz(tenant, `Pending deletion ${tenant}`)
  const config = await http("/billing/config", token)
  expect(config.status).toBe(200)

  return {
    tenant,
    token,
    quiz,
    selected,
    origin: new URL(config.url).origin,
    request: {
      planId: "single-20",
      currency: selected === "stripe" ? "GBP" : "USD",
      requestId: randomUUID(),
      quizId: quiz,
    },
  }
}

type Fixture = Awaited<ReturnType<typeof purchaseFixture>>

function apiRequest(
  f: Fixture,
  request: { method: "DELETE" | "PUT"; path: string; body?: unknown },
) {
  return fetch(`${f.origin}/api${request.path}`, {
    method: request.method,
    headers: {
      Authorization: `Bearer ${f.token}`,
      "Content-Type": "application/json",
    },
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
  })
}

function savedBytes(f: Fixture) {
  return withAccountSync(f.tenant, () => {
    const directory = getPath("quizz")
    let base: string | null = null

    if (existsSync(directory)) {
      for (const filename of readdirSync(directory)) {
        const path = join(directory, filename)

        if (!filename.endsWith(".json") || !lstatSync(path).isFile()) {
          continue
        }

        const bytes = readFileSync(path)
        const identity = z
          .object({ id: z.string() })
          .safeParse(JSON.parse(bytes.toString()))

        if (identity.success && identity.data.id === f.quiz) {
          if (base !== null) {
            throw new Error("The owned fixture has a duplicate saved identity")
          }

          base = createHash("sha256").update(bytes).digest("hex")
        }
      }
    }

    const sidecarPath = getPath(`extensions/quizzes/${f.quiz}.json`)
    const sidecar = existsSync(sidecarPath)
      ? createHash("sha256").update(readFileSync(sidecarPath)).digest("hex")
      : null

    return { base, sidecar }
  })
}

function ledger(sql: DatabaseSync, tenant: string) {
  return {
    intents: sql
      .prepare("SELECT * FROM billing_intents WHERE tenant_id=? ORDER BY id")
      .all(tenant),
    grants: sql
      .prepare("SELECT * FROM billing_grants WHERE tenant_id=? ORDER BY id")
      .all(tenant),
    purchases: sql
      .prepare(
        "SELECT p.* FROM billing_purchases p JOIN billing_grants g ON g.id=p.grant_id WHERE g.tenant_id=? ORDER BY p.transaction_id",
      )
      .all(tenant),
    financialFacts: sql
      .prepare(
        "SELECT * FROM billing_financial_facts WHERE tenant_id=? ORDER BY transaction_id",
      )
      .all(tenant),
    outcomes: sql
      .prepare(
        "SELECT o.* FROM billing_checkout_outcomes o JOIN billing_intents i ON i.id=o.intent_id WHERE i.tenant_id=? ORDER BY o.id",
      )
      .all(tenant),
  }
}

async function createPending(f: Fixture) {
  const response = await http("/billing/checkout", f.token, f.request)
  expect(response.status).toBe(200)
  const body = z
    .object({ transactionId: z.string(), completed: z.literal(false) })
    .parse(await response.json())
  const entry = provider.latest(f.selected)
  expect(entry.checkoutId).toBe(body.transactionId)
  expect(
    requireBilling()
      .database.sql.prepare(
        "SELECT tenant_id,source_quiz_id,completed FROM billing_intents WHERE id=?",
      )
      .get(entry.intentId),
  ).toEqual({
    tenant_id: f.tenant,
    source_quiz_id: f.quiz,
    completed: 0,
  })

  return entry
}

async function settle(f: Fixture, checkoutId: string) {
  const entry = provider.entries.find((item) => item.checkoutId === checkoutId)

  if (!entry || entry.provider !== f.selected) {
    throw new Error(
      "The requested synthetic checkout does not belong to this fixture",
    )
  }

  entry.paid = true
  const response = await http(`/billing/checkout/${checkoutId}`, f.token)

  return { status: response.status, body: await responseObject(response) }
}

async function ensureSidecar(f: Fixture) {
  const exported = await http(`/extensions/export/${f.quiz}`, f.token)
  expect(exported.status).toBe(200)
  const bundle: unknown = await exported.json()

  if (!isEnhancedBundle(bundle)) {
    throw new Error(
      "The actual export did not return a validated enhanced bundle",
    )
  }

  const saved = await apiRequest(f, {
    method: "PUT",
    path: `/extensions/quizzes/${f.quiz}`,
    body: {
      expectedRevision: null,
      quizz: bundle.quizz,
      extras: bundle.extras,
    },
  })
  expect(saved.status).toBe(200)
  expect(savedBytes(f).sidecar).not.toBeNull()
}

function removeOwnedRoom(f: Fixture, body: Record<string, unknown>) {
  if (typeof body.gameId !== "string") {
    return
  }

  const room = Registry.getInstance().getGameById(body.gameId)

  if (room?.contentOwnerId === f.tenant) {
    Registry.getInstance().removeGame(body.gameId)
  }
}

async function postReservation(selected: RecoveryProvider, composite: boolean) {
  const f = await purchaseFixture(selected)

  if (composite) {
    await ensureSidecar(f)
  }

  const entry = await createPending(f)
  const before = savedBytes(f)
  const ledgerBefore = ledger(requireBilling().database.sql, f.tenant)
  let roomBody: Record<string, unknown> = {}

  try {
    const deleted = await apiRequest(f, {
      method: "DELETE",
      path: composite ? `/extensions/quizzes/${f.quiz}` : `/quizz/${f.quiz}`,
    })
    const deleteBody = await responseObject(deleted)
    const afterDelete = savedBytes(f)
    const ledgerAfterDelete = ledger(requireBilling().database.sql, f.tenant)
    const paid = await settle(f, entry.checkoutId)
    const launch = await http("/games", f.token, {
      quizzId: f.quiz,
      mode: "live",
      requestId: randomUUID(),
    })
    roomBody = await responseObject(launch)
    const afterPayment = ledger(requireBilling().database.sql, f.tenant)
    const observation = {
      scenario: composite
        ? "TQL-02-PENDING-DELETE-CREEM-COMPOSITE"
        : "TQL-02-PENDING-DELETE-STRIPE",
      syntheticProviderOnly: true,
      deleteStatus: deleted.status,
      deleteError: deleteBody.error ?? null,
      before,
      afterDelete,
      settlementStatus: paid.status,
      completed: paid.body.completed === true,
      purchaseCount: afterPayment.purchases.length,
      grantCount: afterPayment.grants.length,
      grantSourceMatches: afterPayment.grants.every(
        (row) => row.tenant_id === f.tenant && row.source_quiz_id === f.quiz,
      ),
      launchStatus: launch.status,
      launchError: roomBody.error ?? null,
    }
    // Both original-source failures retain settlement and launch observations
    // before the prevention assertion; a 204 alone is not called an orphan proof.
    console.info("TQL_PENDING_DELETE_OBSERVATION", JSON.stringify(observation))
    expect(deleted.status).toBe(409)
    expect(deleteBody).toEqual({
      error: "extensions:billing.errors.checkoutPending",
    })
    expect(before.base).not.toBeNull()
    expect(afterDelete).toEqual(before)
    expect(ledgerAfterDelete).toEqual(ledgerBefore)
    expect(paid.status).toBe(200)
    expect(paid.body.completed).toBe(true)
    expect(afterPayment.intents).toHaveLength(1)
    expect(afterPayment.intents[0].completed).toBe(1)
    expect(afterPayment.purchases).toHaveLength(1)
    expect(afterPayment.financialFacts).toHaveLength(1)
    expect(afterPayment.grants).toHaveLength(1)
    expect(afterPayment.grants[0]).toMatchObject({
      tenant_id: f.tenant,
      source_quiz_id: f.quiz,
    })
    expect(launch.status).toBe(201)
    expect(roomBody.gameId).toBeTypeOf("string")

    if (typeof roomBody.gameId === "string") {
      expect(
        Registry.getInstance().getGameById(roomBody.gameId)?.sourceQuizId,
      ).toBe(f.quiz)
      expect(
        requireBilling()
          .database.sql.prepare(
            "SELECT tenant_id,source_quiz_id,grant_id FROM billing_games WHERE game_id=?",
          )
          .get(roomBody.gameId),
      ).toMatchObject({
        tenant_id: f.tenant,
        source_quiz_id: f.quiz,
        grant_id: afterPayment.grants[0].id,
      })
    }
  } finally {
    removeOwnedRoom(f, roomBody)
  }
}

function providerGetBarrier(selected: RecoveryProvider) {
  if (heldGet) {
    throw new Error("A previous provider barrier is still owned")
  }

  let release: () => void = () => {
    throw new Error("The provider barrier was not initialized")
  }
  const released = new Promise<void>((resolveBarrier) => {
    release = resolveBarrier
  })
  heldGet = {
    hostname: selected === "stripe" ? "api.stripe.com" : "test-api.creem.io",
    pathname: selected === "stripe" ? "/v1/account" : "/v1/products",
    hits: 0,
    released,
    release,
  }

  return heldGet
}

async function beforeReservation(selected: RecoveryProvider) {
  const f = await purchaseFixture(selected)
  const postCount = provider.posts.length
  const barrier = providerGetBarrier(selected)
  const pending = http("/billing/checkout", f.token, f.request).then(
    (response) => ({ kind: "response" as const, response }),
    (error: unknown) => ({ kind: "error" as const, error }),
  )
  let roomBody: Record<string, unknown> = {}

  try {
    await vi.waitFor(() => expect(barrier.hits).toBe(1))
    expect(ledger(requireBilling().database.sql, f.tenant).intents).toEqual([])
    const deleted = await apiRequest(f, {
      method: "DELETE",
      path: `/quizz/${f.quiz}`,
    })
    barrier.release()
    const outcome = await pending
    const checkoutStatus =
      outcome.kind === "response" ? outcome.response.status : null
    const checkoutBody =
      outcome.kind === "response" ? await responseObject(outcome.response) : {}
    let paidStatus: number | null = null
    let paidCompleted = false
    let launchStatus: number | null = null

    if (
      checkoutStatus === 200 &&
      typeof checkoutBody.transactionId === "string"
    ) {
      const paid = await settle(f, checkoutBody.transactionId)
      paidStatus = paid.status
      paidCompleted = paid.body.completed === true
      const launch = await http("/games", f.token, {
        quizzId: f.quiz,
        mode: "live",
        requestId: randomUUID(),
      })
      launchStatus = launch.status
      roomBody = await responseObject(launch)
    }

    const after = ledger(requireBilling().database.sql, f.tenant)
    console.info(
      "TQL_PENDING_DELETE_OBSERVATION",
      JSON.stringify({
        scenario:
          selected === "stripe"
            ? "TQL-02-DELETE-BEFORE-STRIPE-RESERVATION"
            : "TQL-02-DELETE-BEFORE-CREEM-RESERVATION",
        syntheticProviderOnly: true,
        heldProviderGets: barrier.hits,
        deleteStatus: deleted.status,
        sourceAfter: savedBytes(f),
        checkoutStatus,
        checkoutError:
          checkoutBody.error ??
          (outcome.kind === "error"
            ? String(outcome.error).slice(0, 200)
            : null),
        providerPosts: provider.posts.length - postCount,
        intents: after.intents.length,
        purchases: after.purchases.length,
        grants: after.grants.length,
        settlementStatus: paidStatus,
        completed: paidCompleted,
        launchStatus,
      }),
    )
    expect(deleted.status).toBe(204)
    expect(savedBytes(f).base).toBeNull()
    expect(checkoutStatus).toBe(400)
    expect(checkoutBody).toEqual({
      error: "extensions:billing.errors.invalidRequest",
    })
    expect(provider.posts).toHaveLength(postCount)
    expect(after.intents).toEqual([])
    expect(after.grants).toEqual([])
    expect(after.purchases).toEqual([])
    expect(after.financialFacts).toEqual([])
  } finally {
    barrier.release()
    await pending
    heldGet = undefined
    removeOwnedRoom(f, roomBody)
  }
}

describe("TQL pending saved-game deletion — actual API, synthetic PSP", () => {
  it("TQL-02-PENDING-DELETE-STRIPE", async () => {
    await postReservation("stripe", false)
  })

  it("TQL-02-PENDING-DELETE-CREEM-COMPOSITE", async () => {
    await postReservation("creem", true)
  })

  it("TQL-02-DELETE-BEFORE-STRIPE-RESERVATION", async () => {
    await beforeReservation("stripe")
  })

  it("TQL-02-DELETE-BEFORE-CREEM-RESERVATION", async () => {
    await beforeReservation("creem")
  })

  it("TQL-02-PENDING-DELETE-AFTER-RESTART-DISABLE", async () => {
    const f = await purchaseFixture("stripe")
    await createPending(f)
    const before = savedBytes(f)
    const beforeLedger = ledger(requireBilling().database.sql, f.tenant)
    const enabled = process.env.TADAZZ_BILLING_ENABLED
    const postCount = provider.posts.length
    const configPath = process.env.CONFIG_PATH

    if (!configPath) {
      throw new Error("The isolated configuration root is required")
    }

    closeBilling()
    vi.stubEnv("TADAZZ_BILLING_ENABLED", "false")

    try {
      const deleted = await apiRequest(f, {
        method: "DELETE",
        path: `/quizz/${f.quiz}`,
      })
      const body = await responseObject(deleted)
      const sql = new DatabaseSync(
        resolve(configPath, "tadazz-billing.sqlite"),
        { readOnly: true },
      )

      try {
        const afterLedger = ledger(sql, f.tenant)
        console.info(
          "TQL_PENDING_DELETE_OBSERVATION",
          JSON.stringify({
            scenario: "TQL-02-PENDING-DELETE-AFTER-RESTART-DISABLE",
            deleteStatus: deleted.status,
            deleteError: body.error ?? null,
            sourceBefore: before,
            sourceAfter: savedBytes(f),
            ledgerUnchanged:
              JSON.stringify(afterLedger) === JSON.stringify(beforeLedger),
            providerPosts: provider.posts.length - postCount,
            billingDisabled: getBilling() === null,
          }),
        )
        expect(deleted.status).toBe(409)
        expect(body).toEqual({
          error: "extensions:billing.errors.checkoutPending",
        })
        expect(savedBytes(f)).toEqual(before)
        expect(afterLedger).toEqual(beforeLedger)
        expect(provider.posts).toHaveLength(postCount)
        expect(getBilling()).toBeNull()
      } finally {
        sql.close()
      }
    } finally {
      closeBilling()
      vi.stubEnv("TADAZZ_BILLING_ENABLED", enabled)
    }
  })

  it("TQL-02-PENDING-DELETE-NO-AGE-RELEASE", async () => {
    const f = await purchaseFixture("creem")
    const entry = await createPending(f)
    const { sql } = requireBilling().database
    const old = Date.now() - 24 * 60 * 60 * 1000
    sql
      .prepare("UPDATE billing_intents SET created_at=? WHERE id=?")
      .run(old, entry.intentId)

    for (const state of ["failed", "cancelled"] as const) {
      sql
        .prepare(
          "INSERT INTO billing_checkout_outcomes (id,intent_id,provider,state,occurred_at) VALUES (?,?,?,?,?)",
        )
        .run(randomUUID(), entry.intentId, "creem", state, old + 1000)
    }

    const before = savedBytes(f)
    const beforeLedger = ledger(sql, f.tenant)
    const deleted = await apiRequest(f, {
      method: "DELETE",
      path: `/quizz/${f.quiz}`,
    })
    const body = await responseObject(deleted)
    console.info(
      "TQL_PENDING_DELETE_OBSERVATION",
      JSON.stringify({
        scenario: "TQL-02-PENDING-DELETE-NO-AGE-RELEASE",
        syntheticOutcomeHistoryOnly: true,
        deleteStatus: deleted.status,
        deleteError: body.error ?? null,
        unresolvedCount: beforeLedger.intents.filter(
          (row) => row.completed === 0,
        ).length,
        outcomeCount: beforeLedger.outcomes.length,
        sourceUnchanged:
          JSON.stringify(savedBytes(f)) === JSON.stringify(before),
      }),
    )
    expect(deleted.status).toBe(409)
    expect(body).toEqual({ error: "extensions:billing.errors.checkoutPending" })
    expect(savedBytes(f)).toEqual(before)
    expect(ledger(sql, f.tenant)).toEqual(beforeLedger)
  })

  it("TQL-02-DELETE-SCOPE-COMPATIBILITY", async () => {
    const f = await purchaseFixture("stripe")
    const pending = await createPending(f)
    const other = await purchaseFixture("creem")
    const unrelatedQuiz = await createOwnedQuiz(
      f.tenant,
      "Unrelated saved source",
    )
    const { sql } = requireBilling().database
    const pendingBefore = ledger(sql, f.tenant)
    const foreign = await apiRequest(other, {
      method: "DELETE",
      path: `/quizz/${f.quiz}`,
    })
    const unrelated = await apiRequest(f, {
      method: "DELETE",
      path: `/quizz/${unrelatedQuiz}`,
    })
    const otherOwned = await apiRequest(other, {
      method: "DELETE",
      path: `/quizz/${other.quiz}`,
    })
    expect(foreign.status).toBe(404)
    expect(unrelated.status).toBe(204)
    expect(otherOwned.status).toBe(204)
    expect(ledger(sql, f.tenant)).toEqual(pendingBefore)
    const paid = await settle(f, pending.checkoutId)
    expect(paid.status).toBe(200)
    expect(paid.body.completed).toBe(true)
    const paidBefore = ledger(sql, f.tenant)
    const completedDelete = await apiRequest(f, {
      method: "DELETE",
      path: `/quizz/${f.quiz}`,
    })
    console.info(
      "TQL_PENDING_DELETE_OBSERVATION",
      JSON.stringify({
        scenario: "TQL-02-DELETE-SCOPE-COMPATIBILITY",
        foreignStatus: foreign.status,
        otherQuizStatus: unrelated.status,
        otherTenantStatus: otherOwned.status,
        completedDeleteStatus: completedDelete.status,
        paidRowsUnchanged:
          JSON.stringify(ledger(sql, f.tenant)) === JSON.stringify(paidBefore),
      }),
    )
    expect(completedDelete.status).toBe(204)
    expect(savedBytes(f).base).toBeNull()
    expect(paidBefore.purchases).toHaveLength(1)
    expect(ledger(sql, f.tenant)).toEqual(paidBefore)
  })
})
