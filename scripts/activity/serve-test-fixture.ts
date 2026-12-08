/** Isolated synthetic-account acceptance server. Never loads production data. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { Server } from "node:http"
import { resolve } from "node:path"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"

if (
  process.env.NODE_ENV !== "test" ||
  !process.env.CONFIG_PATH ||
  !process.env.CONFIG_PATH.includes("activity-acceptance")
) {
  throw new Error(
    "An explicit isolated activity-acceptance directory and NODE_ENV=test are required",
  )
}

Object.assign(process.env, {
  TADAZZ_ACCOUNTS_ENABLED: "true",
  TADAZZ_ACTIVITY_ENABLED: "true",
  TADAZZ_ACTIVITY_BROWSER_ENABLED: "true",
  TADAZZ_ACTIVITY_HMAC_KEY: "synthetic-activity-acceptance-hmac-only-2026",
  TADAZZ_ACTIVITY_OPERATOR_KEY:
    "synthetic-activity-acceptance-operator-only-2026",
  JWT_SECRET: "synthetic-activity-acceptance-jwt-only-2026",
  MANAGER_PASSWORD: "synthetic-manager-password-only-2026",
  TADAZZ_BILLING_ENABLED: "false",
  RESEND_API_KEY: "synthetic-never-send-key",
  TADAZZ_AUTH_EMAIL_FROM: "Activity Fixture <no-reply@example.test>",
})
mkdirSync(process.env.CONFIG_PATH, { recursive: true, mode: 0o700 })
mkdirSync(resolve(process.env.CONFIG_PATH, "tenants"), {
  recursive: true,
  mode: 0o700,
})
const { registerAccount } =
  await import("../../packages/socket/src/services/account-auth")
const { getAccountDb } =
  await import("../../packages/socket/src/services/account-db")
const { withAccount } =
  await import("../../packages/socket/src/services/account-scope")
const { initConfig } = await import("../../packages/socket/src/services/config")
const reuse = process.env.ACTIVITY_FIXTURE_REUSE === "1"

interface FixtureAccount {
  id: string
  email: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function isVerifiedAccount(value: unknown): value is FixtureAccount {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.email === "string" &&
    Boolean(value.verified_at) &&
    value.disabled === 0
  )
}

let admin: FixtureAccount | undefined = undefined,
  customer: FixtureAccount | undefined = undefined

if (reuse) {
  const existing: unknown = JSON.parse(
    readFileSync(resolve(process.env.CONFIG_PATH, "fixture.json"), "utf8"),
  )

  if (
    !isRecord(existing) ||
    existing.mode !== "synthetic_acceptance" ||
    existing.adminEmail !== "activity-admin@example.test" ||
    existing.customerEmail !== "activity-customer@example.test" ||
    typeof existing.adminId !== "string" ||
    typeof existing.customerId !== "string" ||
    existing.adminId === existing.customerId
  ) {
    throw new Error(
      "Reuse requires the exact existing synthetic fixture manifest",
    )
  }

  const known = getAccountDb().prepare(
    "SELECT id,email,verified_at,disabled FROM accounts WHERE id=? AND email=?",
  )
  const [existingAdmin, existingCustomer] = [
    known.get(existing.adminId, existing.adminEmail),
    known.get(existing.customerId, existing.customerEmail),
  ]

  if (
    !isVerifiedAccount(existingAdmin) ||
    !isVerifiedAccount(existingCustomer)
  ) {
    throw new Error(
      "Reuse requires matching verified active synthetic accounts",
    )
  }

  admin = { id: existingAdmin.id, email: existingAdmin.email }
  customer = { id: existingCustomer.id, email: existingCustomer.email }
} else {
  admin = await registerAccount(
    "activity-admin@example.test",
    "Activity-Acceptance-2026!",
  )
  customer = await registerAccount(
    "activity-customer@example.test",
    "Activity-Acceptance-2026!",
  )
  const initializeAccount = async (account: FixtureAccount) => {
    getAccountDb()
      .prepare("UPDATE accounts SET verified_at=? WHERE id=?")
      .run(Date.now(), account.id)
    await withAccount(account.id, () => initConfig())
  }

  await initializeAccount(admin)
  await initializeAccount(customer)
}

Object.assign(process.env, {
  TADAZZ_ACTIVITY_ADMINS: admin.id,
  TADAZZ_ACTIVITY_GLOBAL_ADMINS: admin.id,
  TADAZZ_ACTIVITY_TEST_ACCOUNTS: [admin.id, customer.id].join(","),
})
const fixtureRequire = createRequire(
  new URL("../../packages/socket/package.json", import.meta.url),
)
const adaptorModule: unknown = await import(
  pathToFileURL(fixtureRequire.resolve("@hono/node-server")).href
)

if (
  !isRecord(adaptorModule) ||
  typeof adaptorModule.createAdaptorServer !== "function"
) {
  throw new Error("The isolated fixture requires the Hono server adaptor")
}

const { createAdaptorServer } = adaptorModule
const { app, createSocketServer } =
  await import("../../packages/socket/src/app")
// Explicit isolated synthetic fixture only; production keeps sanitized errors.
app.onError((error, c) => {
  console.error("Synthetic acceptance API error:", error.stack)

  return c.json({ error: "synthetic-acceptance-error" }, 500)
})
const { startActivity, stopActivity } =
  await import("../../packages/socket/src/services/activity-runtime")
const { default: Registry } =
  await import("../../packages/socket/src/services/registry")
startActivity()
const server: unknown = Reflect.apply(createAdaptorServer, undefined, [
  {
    fetch: (request: Request) => {
      if (
        request.method === "POST" &&
        request.url.includes("/api/activity/collect")
      ) {
        console.log(
          "Synthetic collector origin",
          request.headers.get("origin"),
          "host",
          request.headers.get("host"),
        )
      }

      return app.fetch(request)
    },
  },
])

if (!(server instanceof Server)) {
  throw new Error("The isolated fixture requires a Node HTTP server")
}

const io = createSocketServer(server)
const port = Number(process.env.SOCKET_PORT ?? 49361)
const receipt = {
  mode: "synthetic_acceptance",
  adminId: admin.id,
  customerId: customer.id,
  adminEmail: admin.email,
  customerEmail: customer.email,
  port,
}

if (!reuse) {
  writeFileSync(
    resolve(process.env.CONFIG_PATH, "fixture.json"),
    JSON.stringify(receipt, null, 2),
    { mode: 0o600 },
  )
}

server.listen(port, "127.0.0.1", () =>
  console.log(
    JSON.stringify({ listening: port, mode: "synthetic_acceptance" }),
  ),
)
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    io.close()
    Registry.getInstance().cleanup()
    stopActivity()
    server.close()
  })
}
