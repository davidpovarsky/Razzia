import { stripAsciiControls } from "./activity-text"
import type { DatabaseSync } from "node:sqlite"
import type { ActivityCustomer } from "@razzia/common/types/activity"
import { getAccountDb } from "./account-db"
import type { ActivityScope } from "./activity-store"

export interface ActivityDirectoryMatch {
  tenantId: string
  accountId: string | null
  clientId: string | null
}

export interface ActivityDirectorySearch {
  matches: ActivityDirectoryMatch[]
  truncated: boolean
}

const permits = (scope: ActivityScope, tenant: string) =>
  !scope.tenants || scope.tenants.includes(tenant)
const label = (value: unknown) =>
  typeof value === "string"
    ? stripAsciiControls(value).trim().slice(0, 200)
    : undefined

// Authorized names are joined from the existing directory only at read time.
// Analytics storage, outbox, exports and event payloads never receive names.
export class ActivityCustomerDirectory {
  private readonly database: () => DatabaseSync
  constructor(database: () => DatabaseSync = getAccountDb) {
    this.database = database
  }
  enrich(
    customers: ActivityCustomer[],
    scope: ActivityScope,
  ): ActivityCustomer[] {
    const db = this.database()

    return customers.map((customer) => {
      if (!permits(scope, customer.tenantId)) {
        return customer
      }

      let record: Record<string, unknown> | undefined = undefined

      if (customer.clientId) {
        record = db
          .prepare(
            "SELECT name label FROM managed_clients WHERE id=? AND owner_id=?",
          )
          .get(customer.clientId, customer.tenantId)
      } else if (customer.accountId === customer.tenantId) {
        record = db
          .prepare("SELECT email label FROM accounts WHERE id=?")
          .get(customer.accountId)
      }

      const displayName = label(record?.label)

      return displayName ? { ...customer, displayName } : customer
    })
  }
  search(
    query: string,
    scope: ActivityScope,
    tenantId?: string,
  ): ActivityDirectorySearch {
    if (tenantId && !permits(scope, tenantId)) {
      return { matches: [], truncated: false }
    }

    if (scope.tenants && !scope.tenants.length) {
      return { matches: [], truncated: false }
    }

    const scopeIds = tenantId ? [tenantId] : scope.tenants
    const condition = (column: string) =>
      scopeIds ? ` AND ${column} IN (${scopeIds.map(() => "?").join(",")})` : ""
    const q = `%${query.slice(0, 80).replace(/[\\%_]/gu, "\\$&")}%`,
      db = this.database()
    const accounts = db
      .prepare(
        `SELECT id FROM accounts WHERE email LIKE ? ESCAPE '\\'${condition("id")} ORDER BY id LIMIT 501`,
      )
      .all(q, ...(scopeIds ?? [])) as Array<{
      id: string
    }>
    const clients = db
      .prepare(
        `SELECT id,owner_id FROM managed_clients WHERE name LIKE ? ESCAPE '\\'${condition("owner_id")} ORDER BY owner_id,id LIMIT 501`,
      )
      .all(q, ...(scopeIds ?? [])) as Array<{
      id: string
      owner_id: string
    }>
    const matches = [
      ...accounts.map((r) => ({
        tenantId: r.id,
        accountId: r.id,
        clientId: null,
      })),
      ...clients.map((r) => ({
        tenantId: r.owner_id,
        accountId: null,
        clientId: r.id,
      })),
    ]

    return { matches: matches.slice(0, 500), truncated: matches.length > 500 }
  }
}
