import type { DatabaseSync } from "node:sqlite"
import type {
  ActivityActorClass,
  ActivityEventInput,
} from "@razzia/common/types/activity"
import { getAccountDb } from "./account-db"
import { accountsEnabled } from "./account-scope"
import { ActivityStore, type ActivityIngestReceipt } from "./activity-store"
import {
  activityEnabled,
  getActivityStore,
  recordActivity,
} from "./activity-runtime"
import {
  activityPseudonym,
  classifyActivityActor,
  parseActivityActorConfig,
} from "./activity-privacy"
type Row = Record<string, string | number | null>
interface Cursor {
  at: number
  row: number
}
type Emit = (
  event: ActivityEventInput,
) => Pick<ActivityIngestReceipt, "accepted" | "retryable" | "reason">
const cursorKey = (source: string) => `account_reconcile.v1.${source}`
const validTime = (n: unknown): n is number =>
  typeof n === "number" &&
  Number.isSafeInteger(n) &&
  n > 0 &&
  n <= Date.now() + 60000

// Read-only source scans. Only the activity store's private cursor advances.
// Source timestamps describe exactly the recorded fact; an expiring session is
// never converted into a fabricated login or human code-redemption event.
export class AccountActivityReconciler {
  private blocked = false
  constructor(
    private readonly source: DatabaseSync,
    private readonly target: ActivityStore,
    private readonly emit: Emit = recordActivity,
  ) {}
  private cutoff() {
    const row = this.target.db
      .prepare(
        "SELECT value FROM activity_meta WHERE key='collection_started_at'",
      )
      .get() as
      | {
          value: string
        }
      | undefined

    return row ? Date.parse(row.value) : Date.now()
  }
  private actor(
    id: string,
    at: number,
    {
      managedClient = false,
      owner,
    }: {
      managedClient?: boolean
      owner?: string
    } = {},
  ): ActivityActorClass {
    const config = parseActivityActorConfig()
    const actor =
      managedClient && owner && config.testAccounts.has(owner)
        ? "automated_test"
        : classifyActivityActor(
            { accountId: id, authenticated: !managedClient, managedClient },
            config,
          )

    return at < this.cutoff() &&
      !["staff", "developer", "automated_test"].includes(actor)
      ? "unknown"
      : actor
  }
  private cursor(source: string): Cursor {
    const row = this.target.db
      .prepare("SELECT value FROM activity_meta WHERE key=?")
      .get(cursorKey(source)) as
      | {
          value: string
        }
      | undefined

    if (!row) {
      return { at: 0, row: 0 }
    }

    const parsed = JSON.parse(row.value) as Cursor

    if (
      !Number.isSafeInteger(parsed.at) ||
      parsed.at < 0 ||
      !Number.isSafeInteger(parsed.row) ||
      parsed.row < 0
    ) {
      throw new Error("Invalid reconciliation cursor")
    }

    return parsed
  }
  private save(source: string, cursor: Cursor) {
    this.target.db
      .prepare(
        "INSERT INTO activity_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(cursorKey(source), JSON.stringify(cursor))
  }
  private scan(
    source: string,
    sql: string,
    {
      limit,
      toEvent,
      before,
    }: {
      limit: number
      toEvent: (row: Row) => ActivityEventInput | null
      before?: number
    },
  ) {
    const cursor = this.cursor(source)
    const rows = this.source
      .prepare(sql)
      .all(
        cursor.at,
        cursor.at,
        cursor.row,
        ...(before === undefined ? [] : [before]),
        limit,
      ) as Row[]
    let accepted = 0
    for (const row of rows) {
      if (!validTime(row.at) || !Number.isSafeInteger(Number(row.cursor))) {
        this.blocked = true

        break
      }

      const event = toEvent(row)

      if (!event) {
        this.blocked = true

        break
      }

      const receipt = this.emit(event)

      // The store returns an accepted duplicate for erased/expired replay. Such
      // terminal receipts advance without resurrecting personal activity.
      if (!receipt.accepted) {
        this.blocked = true

        break
      }

      this.save(source, { at: row.at, row: Number(row.cursor) })
      accepted += 1
    }

    return accepted
  }
  private isBlocked(): boolean {
    return this.blocked
  }
  reconcile(limit = 50) {
    this.blocked = false
    const bounded = Math.max(1, Math.min(100, Math.trunc(limit)))
    const base = (
      row: Row,
    ): Pick<
      ActivityEventInput,
      | "occurredAt"
      | "source"
      | "evidence"
      | "countryCode"
      | "countrySource"
      | "device"
      | "browser"
    > => ({
      occurredAt: new Date(Number(row.at)).toISOString(),
      source: "backfill",
      evidence: "historical_source",
      countryCode: null,
      countrySource: "unknown",
      device: "unknown",
      browser: "unknown",
    })
    let accepted = 0
    accepted += this.scan(
      "accounts",
      `SELECT rowid cursor,id,created_at at FROM accounts WHERE created_at>? OR (created_at=? AND rowid>?) ORDER BY created_at,rowid LIMIT ?`,
      {
        limit: bounded,
        toEvent: (row) => ({
          ...base(row),
          name: "auth.signup",
          tenantId: String(row.id),
          accountId: String(row.id),
          actorClass: this.actor(String(row.id), Number(row.at)),
          outcome: "success",
          dedupKey: `signup:${row.id}`,
          metadata: { method: "unknown", provenance: "accounts" },
        }),
      },
    )
    accepted += this.scan(
      "assignments",
      `SELECT g.rowid cursor,g.client_id,g.quiz_id,g.assigned_at at,c.owner_id FROM managed_client_games g JOIN managed_clients c ON c.id=g.client_id WHERE g.assigned_at>? OR (g.assigned_at=? AND g.rowid>?) ORDER BY g.assigned_at,g.rowid LIMIT ?`,
      {
        limit: bounded,
        toEvent: (row) => ({
          ...base(row),
          name: "client.game.assigned",
          tenantId: String(row.owner_id),
          accountId: String(row.owner_id),
          clientId: String(row.client_id),
          quizId: String(row.quiz_id),
          actorClass: this.actor(String(row.owner_id), Number(row.at)),
          outcome: "success",
          dedupKey: `assignment:${row.client_id}:${row.quiz_id}:${row.at}`,
          metadata: { provenance: "managed_client_games", assignmentCount: 1 },
        }),
      },
    )
    // Baseline history only. Live redemptions already use the native sid's
    // pseudonym; hashing their stored digest again would count a second session.
    accepted += this.scan(
      "sessions",
      `SELECT s.rowid cursor,s.digest,s.client_id,s.created_at at,c.owner_id FROM managed_client_sessions s JOIN managed_clients c ON c.id=s.client_id WHERE (s.created_at>? OR (s.created_at=? AND s.rowid>?)) AND s.created_at<? ORDER BY s.created_at,s.rowid LIMIT ?`,
      {
        limit: bounded,
        toEvent: (row) => {
          const sessionId = activityPseudonym(
            "session",
            `historical-managed-session:${row.digest}`,
          )

          if (!sessionId) {
            return null
          }

          return {
            ...base(row),
            name: "client.session.recorded",
            tenantId: String(row.owner_id),
            accountId: null,
            clientId: String(row.client_id),
            sessionId,
            actorClass: this.actor(String(row.client_id), Number(row.at), {
              managedClient: true,
              owner: String(row.owner_id),
            }),
            outcome: "observed",
            dedupKey: `client-session:${sessionId}`,
            metadata: { provenance: "managed_client_sessions" },
          }
        },
        before: this.cutoff(),
      },
    )
    this.target.db
      .prepare(
        "INSERT INTO activity_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(
        this.isBlocked()
          ? "account_reconcile.last_failure_at"
          : "account_reconcile.last_success_at",
        new Date().toISOString(),
      )

    return accepted
  }
}

let reconciler: AccountActivityReconciler | undefined = undefined
let timer: ReturnType<typeof setInterval> | undefined = undefined

export function reconcileAccountActivity(limit = 50): number {
  if (!activityEnabled() || !accountsEnabled()) {
    return 0
  }

  const target = getActivityStore()

  if (!target) {
    return 0
  }

  reconciler ??= new AccountActivityReconciler(getAccountDb(), target)

  try {
    return reconciler.reconcile(limit)
  } catch {
    target.db
      .prepare(
        "INSERT INTO activity_meta(key,value) VALUES('account_reconcile.last_failure_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(new Date().toISOString())

    return 0
  }
}

export function startAccountActivityReconciliation(): boolean {
  if (timer) {
    return true
  }

  if (!activityEnabled() || !accountsEnabled()) {
    return false
  }

  try {
    reconcileAccountActivity()
    timer = setInterval(() => {
      try {
        reconcileAccountActivity()
      } catch {
        /* Next bounded pass retries the unchanged durable cursor */
      }
    }, 30000)
    timer.unref()

    return true
  } catch {
    return false
  }
}

export function stopAccountActivityReconciliation() {
  if (timer) {
    clearInterval(timer)
  }

  timer = undefined
  reconciler = undefined
}
