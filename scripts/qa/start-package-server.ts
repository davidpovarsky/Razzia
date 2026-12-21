/** Synthetic account setup for the isolated package staging test, restart-safe. */
import { resolve } from "node:path"
import { packageFixtureEmail } from "./package-fixture-accounts"
import {
  registerAccount,
  accountForEmail,
  issueCode,
  consumeCode,
} from "../../packages/socket/src/services/account-auth"
import { closeAccountDb } from "../../packages/socket/src/services/account-db"
import { ensureAccountStorage } from "../../packages/socket/src/services/account-directory"
const config = process.env.CONFIG_PATH && resolve(process.env.CONFIG_PATH)

if (
  process.platform !== "linux" ||
  process.env.TADAZZ_REMOTE_QA !== "1" ||
  !config?.startsWith("/evidence/package-staging-")
) {
  throw new Error("Disposable remote package fixture only")
}

const password = "Package-QA-only-password-2026"
async function provision(email: string) {
  const existing = accountForEmail(email)

  if (existing) {
    return existing.id
  }

  const user = await registerAccount(email, password)
  consumeCode(email, "verify", issueCode(user.id, "verify"))
  ensureAccountStorage(user.id)

  return user.id
}
async function provisionProject(project?: string) {
  const author = await provision(packageFixtureEmail(project, "author"))
  const reviewer = await provision(packageFixtureEmail(project, "reviewer"))
  await provision(packageFixtureEmail(project, "stranger"))

  return {
    [author]: { [author]: ["author"] },
    [reviewer]: { [author]: ["review"] },
  }
}

// Preserve the existing trio for the other isolated lanes. The runtime's two
// projects need distinct accounts so their genuine logins do not share the
// application's unchanged twelve-attempt account budget.
process.env.TADAZZ_THEME_WORKSPACE_GRANTS = JSON.stringify({
  ...(await provisionProject()),
  ...(await provisionProject("chromium")),
  ...(await provisionProject("webkit")),
})
// Release the seed connection before the native startup backup opens storage.
closeAccountDb()
await import("../../packages/socket/src/index")
