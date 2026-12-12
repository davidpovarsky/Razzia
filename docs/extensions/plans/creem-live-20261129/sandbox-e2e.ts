import { readFileSync } from "node:fs"
import { randomUUID } from "node:crypto"
import { BillingService } from "../../../../extensions/src/server/billing/service"
import type { BillingConfig } from "../../../../extensions/src/server/billing/config"

const keyPath = process.env.CREEM_TEST_KEY_PATH
const dbPath = process.env.CREEM_TEST_DB_PATH

if (!keyPath || !dbPath) {
  throw new Error("Explicit private sandbox paths required")
}

const { key } = JSON.parse(readFileSync(keyPath, "utf8")) as { key: string }

if (!key.startsWith("creem_test_")) {
  throw new Error("Only a test key is permitted")
}

const config: BillingConfig = {
  provider: "creem",
  enabled: true,
  environment: "sandbox",
  apiKey: key,
  clientToken: "",
  webhookSecret: "isolated-sandbox-no-public-webhook",
  graceMs: 0,
  catalog: [
    {
      id: "test-single-20",
      version: 1,
      kind: "single",
      participants: 20,
      games: 1,
      phoneMinutes: 0,
      prices: [
        {
          currency: "USD",
          priceId: "prod_3k2ynOa40ezabGZo7q2ifA",
          amountMinor: 6013,
        },
      ],
    },
  ],
}
const safeFetch: typeof fetch = async (url, init) => {
  const response = await fetch(url, init)

  if (init?.method === "POST") {
    const data = (await response.clone().json()) as {
      id?: string
      mode?: string
      request_id?: string
      product?: { id?: string } | string
      units?: number
      metadata?: unknown
      checkout_url?: string
    }
    console.log(
      JSON.stringify({
        diagnostic: "sandbox checkout",
        id: data.id,
        mode: data.mode,
        request_id: data.request_id,
        product:
          typeof data.product === "string" ? data.product : data.product?.id,
        units: data.units,
        metadata: data.metadata,
        checkout_url: data.checkout_url,
      }),
    )
  }

  return response
}
const service = new BillingService(config, dbPath, safeFetch)

try {
  if (process.argv.includes("--create")) {
    console.log(
      JSON.stringify(
        await service.createCheckout("isolated-sandbox-tenant", {
          planId: "test-single-20",
          currency: "USD",
          requestId: randomUUID(),
        }),
      ),
    )
  } else {
    await service.reconcile("isolated-sandbox-tenant")
    const snapshot = service.snapshot("isolated-sandbox-tenant")
    console.log(
      JSON.stringify({
        environment: snapshot.environment,
        grants: snapshot.grants.map((g) => ({
          participants: g.participants,
          remainingGames: g.remainingGames,
        })),
      }),
    )
  }
} finally {
  service.close()
}
