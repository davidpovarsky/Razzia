/** Isolated synthetic-account acceptance server. Never loads production data. */
import { mkdirSync, writeFileSync } from "node:fs"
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
const admin = await registerAccount(
  "activity-admin@example.test",
  "Activity-Acceptance-2026!",
)
const customer = await registerAccount(
  "activity-customer@example.test",
  "Activity-Acceptance-2026!",
)
for (const account of [admin, customer]) {
  getAccountDb()
    .prepare("UPDATE accounts SET verified_at=? WHERE id=?")
    .run(Date.now(), account.id)
  await withAccount(account.id, () => initConfig())
}
Object.assign(process.env, {
  TADAZZ_ACTIVITY_ADMINS: admin.id,
  TADAZZ_ACTIVITY_GLOBAL_ADMINS: admin.id,
  TADAZZ_ACTIVITY_TEST_ACCOUNTS: [admin.id, customer.id].join(","),
})
const fixtureRequire = createRequire(
  new URL("../../packages/socket/package.json", import.meta.url),
)
const { createAdaptorServer } = await import(
  pathToFileURL(fixtureRequire.resolve("@hono/node-server")).href
)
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
const server = createAdaptorServer({
  fetch: (request: Request) => {
    if (
      request.method === "POST" &&
      request.url.includes("/api/activity/collect")
    )
      console.log(
        "Synthetic collector origin",
        request.headers.get("origin"),
        "host",
        request.headers.get("host"),
      )
    return app.fetch(request)
  },
})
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
writeFileSync(
  resolve(process.env.CONFIG_PATH, "fixture.json"),
  JSON.stringify(receipt, null, 2),
  { mode: 0o600 },
)
server.listen(port, "127.0.0.1", () =>
  console.log(
    JSON.stringify({ listening: port, mode: "synthetic_acceptance" }),
  ),
)
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    io.close()
    Registry.getInstance().cleanup()
    stopActivity()
    server.close()
  })
