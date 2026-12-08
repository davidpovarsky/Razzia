/** Disposable, loopback-only fixture using genuine account and game services. */
import { resolve } from "node:path"
import {
  registerAccount,
  accountForEmail,
  issueCode,
  consumeCode,
} from "../../packages/socket/src/services/account-auth"
import { closeAccountDb } from "../../packages/socket/src/services/account-db"
import { ensureAccountStorage } from "../../packages/socket/src/services/account-directory"

const root = resolve(import.meta.dirname, "../..")
const config = process.env.CONFIG_PATH && resolve(process.env.CONFIG_PATH)

if (
  process.platform !== "linux" ||
  process.env.TADAZZ_REMOTE_QA !== "1" ||
  config !== resolve(root, ".parity-evidence/config")
) {
  throw new Error("Isolated parity QA configuration required")
}

const password = "External-parity-synthetic-only-2026"
async function provision(email: string) {
  const existing = accountForEmail(email)

  if (existing) {
    return existing.id
  }

  const account = await registerAccount(email, password)
  consumeCode(email, "verify", issueCode(account.id, "verify"))
  ensureAccountStorage(account.id)

  return account.id
}
const author = await provision("parity-author@example.invalid")
const reviewer = await provision("parity-reviewer@example.invalid")
await provision("parity-stranger@example.invalid")
process.env.TADAZZ_THEME_WORKSPACE_GRANTS = JSON.stringify({
  [author]: { [author]: ["author", "publish"] },
  [reviewer]: { [author]: ["review"] },
})
closeAccountDb()
await import("../../packages/socket/src/index")
