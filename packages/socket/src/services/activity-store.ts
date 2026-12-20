import { DatabaseSync } from "node:sqlite"
import { verifySharedSiteSchema } from "./site-schema"
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  statfsSync,
  statSync,
} from "node:fs"
import { dirname, resolve } from "node:path"
import { createHash } from "node:crypto"
import { activityEventSchema } from "@razzia/common/validators/activity"
import type {
  ActivityEvent,
  ActivityFilters,
  ActivityPage,
  ActivityOverview,
  ActivityCustomer,
  ActivityGameInsight,
  ActivityFunnel,
  ActivityHealth,
  ActivityCoverage,
} from "@razzia/common/types/activity"
import type { ActivityDirectoryMatch } from "./activity-directory"
type PendingEvent = Omit<ActivityEvent, "sequence" | "receivedAt">
type SqlValue = string | number | null
type Row = Record<string, string | number | null>

export interface ActivityScope {
  /** Undefined is platform-wide; [] means no tenants. */
  tenants?: readonly string[]
}

export interface ActivityIngestReceipt {
  accepted: boolean
  duplicate: boolean
  retryable: boolean
  eventId: string
  reason?: "disabled" | "invalid" | "queue_full" | "storage_unavailable"
}

export interface ActivityStoreOptions {
  requirePreparedStore?: boolean
  maxPending?: number
  retentionDays?: number
  aggregateRetentionDays?: number
  now?: () => number
}

const activitySchema = `
      CREATE TABLE IF NOT EXISTS activity_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS activity_metrics(key TEXT PRIMARY KEY,value INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS activity_outbox(
        event_id TEXT PRIMARY KEY, name TEXT NOT NULL, tenant_id TEXT, dedup_key TEXT,
        accepted_at INTEGER NOT NULL, next_attempt_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL CHECK(json_valid(payload)));
      CREATE UNIQUE INDEX IF NOT EXISTS activity_outbox_occurrence ON activity_outbox(name,coalesce(tenant_id,''),dedup_key) WHERE dedup_key IS NOT NULL;
      CREATE INDEX IF NOT EXISTS activity_outbox_due ON activity_outbox(next_attempt_at,accepted_at);
      CREATE TABLE IF NOT EXISTS activity_events(
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,event_id TEXT NOT NULL UNIQUE,name TEXT NOT NULL,
        occurred_at INTEGER NOT NULL,received_at INTEGER NOT NULL,tenant_id TEXT,account_id TEXT,client_id TEXT,
        quiz_id TEXT,room_id TEXT,session_id TEXT,actor_class TEXT NOT NULL,environment TEXT NOT NULL,
        source TEXT NOT NULL,outcome TEXT NOT NULL,mode TEXT,dedup_key TEXT,payload TEXT NOT NULL CHECK(json_valid(payload)));
      CREATE UNIQUE INDEX IF NOT EXISTS activity_event_occurrence ON activity_events(name,coalesce(tenant_id,''),dedup_key) WHERE dedup_key IS NOT NULL;
      CREATE INDEX IF NOT EXISTS activity_events_scope_time ON activity_events(tenant_id,occurred_at,sequence);
      CREATE INDEX IF NOT EXISTS activity_events_actor_time ON activity_events(actor_class,occurred_at,sequence);
      CREATE INDEX IF NOT EXISTS activity_events_customer ON activity_events(tenant_id,client_id,occurred_at);
      CREATE INDEX IF NOT EXISTS activity_events_room ON activity_events(room_id,sequence);
      CREATE INDEX IF NOT EXISTS activity_events_name_time ON activity_events(name,occurred_at);
      CREATE TABLE IF NOT EXISTS activity_daily(
        day TEXT NOT NULL,name TEXT NOT NULL,actor_class TEXT NOT NULL,environment TEXT NOT NULL,mode TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(day,name,actor_class,environment,mode));
      CREATE TABLE IF NOT EXISTS activity_audit(
        id INTEGER PRIMARY KEY AUTOINCREMENT,at INTEGER NOT NULL,actor_id TEXT NOT NULL,action TEXT NOT NULL,
        scope_digest TEXT NOT NULL,filters_digest TEXT NOT NULL,result_count INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS activity_audit_time ON activity_audit(at);
      CREATE TABLE IF NOT EXISTS activity_erasure(
        subject_digest TEXT PRIMARY KEY,erased_through INTEGER NOT NULL);
      INSERT OR IGNORE INTO activity_meta(key,value) VALUES('schema_version','1');
    `

const DAY = 86400000
const iso = (ms: number) => new Date(ms).toISOString()
const num = (row: Row | undefined, key: string) => Number(row?.[key] ?? 0)
const percentile = (values: number[], p: number) =>
  values.length ? values[Math.max(0, Math.ceil(values.length * p) - 1)] : null
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n))

// One private SQLite store, using the same native SQLite engine as accounts/billing.
// Accepted means durably queued, never an in-memory promise. Promotion and dequeue
// are one transaction, so an interrupted drain is safe to replay after restart.
//
export class ActivityStore {
  readonly db: DatabaseSync
  readonly path: string
  private readonly now: () => number
  private readonly maxPending: number
  private readonly retentionDays: number
  private readonly aggregateRetentionDays: number
  private readonly enqueueStatements = new Map<
    string,
    ReturnType<DatabaseSync["prepare"]>
  >()
  private closed = false
  private storageFailures = 0
  private fallbackDropped = 0
  constructor(path: string, options: ActivityStoreOptions = {}) {
    this.path = path === ":memory:" ? path : resolve(path)
    this.now = options.now ?? Date.now
    this.maxPending = clamp(options.maxPending ?? 50000, 1, 100000)
    this.retentionDays = clamp(options.retentionDays ?? 90, 1, 365)
    this.aggregateRetentionDays = clamp(
      options.aggregateRetentionDays ?? 365,
      1,
      365,
    )

    if (
      options.requirePreparedStore &&
      (this.path === ":memory:" || !existsSync(this.path))
    ) {
      throw new Error(
        "A serving generation requires the initialized activity database",
      )
    }

    if (this.path !== ":memory:") {
      if (!options.requirePreparedStore)
        mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
      for (const file of [this.path, `${this.path}-wal`, `${this.path}-shm`]) {
        if (
          existsSync(file) &&
          (lstatSync(file).isSymbolicLink() || !lstatSync(file).isFile())
        ) {
          throw new Error("Unsafe activity database path")
        }
      }
    }

    this.db = new DatabaseSync(this.path)
    try {
      this.db.exec(
        "PRAGMA busy_timeout=50; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;",
      )
      if (options.requirePreparedStore) {
        if (
          this.db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
        ) {
          throw new Error(
            "A serving generation requires an initialized WAL activity database",
          )
        }
        verifySharedSiteSchema(this.db, activitySchema)
        return
      }

      this.db.exec("PRAGMA journal_mode=WAL;")
      this.db.exec(activitySchema)
      this.db
        .prepare(
          "INSERT OR IGNORE INTO activity_meta(key,value) VALUES('collection_started_at',?)",
        )
        .run(iso(this.now()))

      if (this.path !== ":memory:") {
        for (const file of [
          this.path,
          this.path + "-wal",
          this.path + "-shm",
        ]) {
          if (existsSync(file)) chmodSync(file, 0o600)
        }
      }
    } catch (error) {
      this.db.close()
      throw error
    }
  }
  private prepareEnqueue(sql: string) {
    const cached = this.enqueueStatements.get(sql)

    if (cached) {
      return cached
    }

    const statement = this.db.prepare(sql)
    this.enqueueStatements.set(sql, statement)

    return statement
  }
  private metric(key: string, delta = 1) {
    // Every durable enqueue updates a metric in the same transaction. Reuse
    // its statement without caching values or changing the commit boundary.
    this.prepareEnqueue(
      "INSERT INTO activity_metrics(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=value+excluded.value",
    ).run(key, delta)
  }
  reject() {
    try {
      this.metric("rejected")
    } catch {
      this.storageFailures += 1
    }
  }
  enqueue(event: PendingEvent): ActivityIngestReceipt {
    const result: ActivityIngestReceipt = {
      accepted: false,
      duplicate: false,
      retryable: false,
      eventId: event.eventId,
    }

    if (this.closed) {
      return { ...result, retryable: true, reason: "storage_unavailable" }
    }

    if (
      !activityEventSchema.safeParse({
        ...event,
        sequence: 0,
        receivedAt: iso(this.now()),
      }).success
    ) {
      this.reject()

      return { ...result, reason: "invalid" }
    }

    try {
      this.db.exec("BEGIN IMMEDIATE")
      // Reconciliation reads the unchanged business ledger again after a restart.
      // Retain only a digest/cutoff so an erased historical subject cannot return.
      const erased = ["accountId", "clientId", "sessionId"].some((key) => {
        const value = event[key as "accountId" | "clientId" | "sessionId"]

        if (!event.tenantId || !value) {
          return false
        }

        const row = this.prepareEnqueue(
          "SELECT erased_through FROM activity_erasure WHERE subject_digest=?",
        ).get(ActivityStore.subjectDigest(event.tenantId, key, value)) as
          Row | undefined

        return row && Date.parse(event.occurredAt) <= Number(row.erased_through)
      })

      if (
        erased ||
        (event.source === "backfill" &&
          Date.parse(event.occurredAt) < this.now() - this.retentionDays * DAY)
      ) {
        this.metric(erased ? "erased_replay_skipped" : "expired_replay_skipped")
        this.db.exec("COMMIT")

        return { ...result, accepted: true, duplicate: true }
      }

      const known = this.prepareEnqueue(
        `SELECT 1 AS found FROM activity_events WHERE event_id=? OR (name=? AND coalesce(tenant_id,'')=? AND dedup_key=?)
        UNION ALL SELECT 1 FROM activity_outbox WHERE event_id=? OR (name=? AND coalesce(tenant_id,'')=? AND dedup_key=?) LIMIT 1`,
      ).get(
        event.eventId,
        event.name,
        event.tenantId ?? "",
        event.dedupKey ?? null,
        event.eventId,
        event.name,
        event.tenantId ?? "",
        event.dedupKey ?? null,
      )

      if (known) {
        this.metric("duplicate")
        this.db.exec("COMMIT")

        return { ...result, accepted: true, duplicate: true }
      }

      const count = num(
        this.prepareEnqueue(
          "SELECT count(*) AS n FROM activity_outbox",
        ).get() as Row,
        "n",
      )

      if (count >= this.maxPending) {
        this.metric("dropped")
        this.db.exec("COMMIT")

        return { ...result, retryable: true, reason: "queue_full" }
      }

      const now = this.now()
      this.prepareEnqueue(
        "INSERT INTO activity_outbox(event_id,name,tenant_id,dedup_key,accepted_at,next_attempt_at,payload) VALUES(?,?,?,?,?,?,?)",
      ).run(
        event.eventId,
        event.name,
        event.tenantId,
        event.dedupKey ?? null,
        now,
        now,
        JSON.stringify(event),
      )
      this.metric("accepted")
      this.db.exec("COMMIT")

      return { ...result, accepted: true }
    } catch {
      try {
        this.db.exec("ROLLBACK")
      } catch {
        /* No transaction was started */
      }

      this.storageFailures += 1
      this.fallbackDropped += 1

      return { ...result, retryable: true, reason: "storage_unavailable" }
    }
  }
  drain(limit = 100): number {
    if (this.closed) {
      return 0
    }

    const pending = this.db
      .prepare(
        "SELECT event_id,accepted_at,attempts,payload FROM activity_outbox WHERE next_attempt_at<=? ORDER BY accepted_at,event_id LIMIT ?",
      )
      .all(this.now(), clamp(limit, 1, 500)) as Row[]

    if (!pending.length) {
      return 0
    }

    let persisted = 0

    try {
      // One bounded durable commit avoids a FULL-sync fsync for every event on
      // the game server's event loop. Per-event savepoints still isolate poison
      // rows; promotion, counters and dequeue remain atomic across a crash.
      this.db.exec("BEGIN IMMEDIATE")
      for (const row of pending) {
        this.db.exec("SAVEPOINT activity_promotion")

        try {
          const event = JSON.parse(String(row.payload)) as PendingEvent
          const exists = this.db
            .prepare("SELECT 1 AS n FROM activity_outbox WHERE event_id=?")
            .get(event.eventId)

          if (!exists) {
            this.db.exec("RELEASE SAVEPOINT activity_promotion")

            continue
          }

          const payload = { ...event, receivedAt: iso(Number(row.accepted_at)) }
          const inserted = this.db
            .prepare(
              `INSERT OR IGNORE INTO activity_events(event_id,name,occurred_at,received_at,tenant_id,account_id,client_id,quiz_id,room_id,session_id,actor_class,environment,source,outcome,mode,dedup_key,payload)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            )
            .run(
              event.eventId,
              event.name,
              Date.parse(event.occurredAt),
              Number(row.accepted_at),
              event.tenantId,
              event.accountId,
              event.clientId,
              event.quizId,
              event.roomId,
              event.sessionId,
              event.actorClass,
              event.environment,
              event.source,
              event.outcome,
              event.mode,
              event.dedupKey ?? null,
              JSON.stringify(payload),
            )

          if (Number(inserted.changes)) {
            this.db
              .prepare(
                `INSERT INTO activity_daily(day,name,actor_class,environment,mode,count) VALUES(?,?,?,?,?,1)
              ON CONFLICT(day,name,actor_class,environment,mode) DO UPDATE SET count=count+1`,
              )
              .run(
                event.occurredAt.slice(0, 10),
                event.name,
                event.actorClass,
                event.environment,
                event.mode ?? "unknown",
              )
            this.metric("persisted")
            this.db
              .prepare(
                "INSERT INTO activity_meta(key,value) VALUES('last_persisted_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
              )
              .run(iso(this.now()))
          } else {
            this.metric("duplicate")
          }

          this.db
            .prepare("DELETE FROM activity_outbox WHERE event_id=?")
            .run(event.eventId)
          this.db.exec("RELEASE SAVEPOINT activity_promotion")

          if (Number(inserted.changes)) {
            persisted += 1
          }
        } catch {
          this.storageFailures += 1
          // A rollback that invalidates the transaction also invalidates every
          // earlier count in this batch; let the outer catch retain its outbox.
          this.db.exec(
            "ROLLBACK TO SAVEPOINT activity_promotion; RELEASE SAVEPOINT activity_promotion",
          )
          const attempt = Number(row.attempts) + 1
          this.db
            .prepare(
              "UPDATE activity_outbox SET attempts=?,next_attempt_at=? WHERE event_id=?",
            )
            .run(
              attempt,
              this.now() + Math.min(60000, 250 * 2 ** Math.min(attempt, 8)),
              String(row.event_id),
            )
          this.metric("retried")
        }
      }
      this.db.exec("COMMIT")

      return persisted
    } catch {
      try {
        this.db.exec("ROLLBACK")
      } catch {
        /* SQLite may already have rolled back. */
      }

      this.storageFailures += 1

      return 0
    }
  }
  private static where(
    filters: ActivityFilters,
    scope: ActivityScope,
    options: {
      alias?: string
      directoryMatches?: readonly ActivityDirectoryMatch[]
    } = {},
  ) {
    const { alias = "", directoryMatches } = options
    const p = alias ? `${alias}.` : ""
    const clauses = [`${p}occurred_at>=?`, `${p}occurred_at<?`]
    const values: SqlValue[] = [
      Date.parse(filters.from),
      Date.parse(filters.to),
    ]

    if (scope.tenants) {
      if (!scope.tenants.length) {
        clauses.push("0")
      } else {
        clauses.push(
          `${p}tenant_id IN (${scope.tenants.map(() => "?").join(",")})`,
        )
        values.push(...scope.tenants)
      }
    }

    const pairs: Array<[string, string | undefined]> = [
      [
        "actor_class",
        filters.actorClass === "all" ? undefined : filters.actorClass,
      ],
      ["mode", filters.mode === "all" ? undefined : filters.mode],
      ["source", filters.source === "all" ? undefined : filters.source],
      [
        "environment",
        filters.environment === "all" ? undefined : filters.environment,
      ],
      ["tenant_id", filters.tenantId],
      ["client_id", filters.clientId],
      ["quiz_id", filters.quizId],
      ["room_id", filters.roomId],
      ["name", filters.name],
    ]
    for (const [column, value] of pairs) {
      if (value) {
        clauses.push(`${p}${column}=?`)
        values.push(value)
      }
    }

    if (filters.q) {
      const searchClauses = [
        "name",
        "tenant_id",
        "account_id",
        "client_id",
        "quiz_id",
        "room_id",
        "event_id",
      ].map((c) => `${p}${c} LIKE ? ESCAPE '\\'`)
      const q = `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`
      values.push(...Array.from({ length: 7 }, () => q))
      for (const match of directoryMatches ?? []) {
        if (match.clientId) {
          searchClauses.push(`(${p}tenant_id=? AND ${p}client_id=?)`)
          values.push(match.tenantId, match.clientId)
        } else if (match.accountId) {
          searchClauses.push(
            `(${p}tenant_id=? AND ${p}account_id=? AND ${p}client_id IS NULL)`,
          )
          values.push(match.tenantId, match.accountId)
        }
      }
      clauses.push(`(${searchClauses.join(" OR ")})`)
    }

    return { sql: clauses.join(" AND "), values }
  }
  private static decode(row: Row): ActivityEvent {
    const payload = JSON.parse(String(row.payload)) as Omit<
      ActivityEvent,
      "sequence"
    >

    return {
      ...payload,
      sequence: Number(row.sequence),
    }
  }
  events(
    filters: ActivityFilters,
    scope: ActivityScope = {},
  ): ActivityPage<ActivityEvent> {
    const { sql, values } = ActivityStore.where(filters, scope)
    const cursor = filters.cursor ? Number(filters.cursor) : null

    if (cursor !== null && (!Number.isSafeInteger(cursor) || cursor < 1)) {
      throw new Error("Invalid activity cursor")
    }

    const rows = this.db
      .prepare(
        `SELECT sequence,payload FROM activity_events WHERE ${sql}${cursor ? " AND sequence<?" : ""} ORDER BY sequence DESC LIMIT ?`,
      )
      .all(
        ...values,
        ...(cursor ? [cursor] : []),
        clamp(filters.limit, 1, 200) + 1,
      ) as Row[]
    const more = rows.length > filters.limit
    const items = rows
      .slice(0, filters.limit)
      .map((r) => ActivityStore.decode(r))
    let nextCursor: string | null = null

    if (more) {
      const last = items.at(-1)

      if (!last) {
        throw new Error("Invalid activity page size")
      }

      nextCursor = String(last.sequence)
    }

    return {
      items,
      nextCursor,
      generatedAt: iso(this.now()),
    }
  }
  eventsSince(
    cursor: number,
    filters: ActivityFilters,
    scope: ActivityScope = {},
  ): ActivityEvent[] {
    const { sql, values } = ActivityStore.where(
      { ...filters, to: iso(Math.min(Date.parse(filters.to), this.now() + 1)) },
      scope,
    )

    return (
      this.db
        .prepare(
          `SELECT sequence,payload FROM activity_events WHERE ${sql} AND sequence>? ORDER BY sequence LIMIT 200`,
        )
        .all(...values, cursor) as Row[]
    ).map((r) => ActivityStore.decode(r))
  }
  latestSequence(): number {
    return num(
      this.db
        .prepare("SELECT max(sequence) AS n FROM activity_events")
        .get() as Row,
      "n",
    )
  }
  coverage(filters?: ActivityFilters): ActivityCoverage {
    const first = this.db
      .prepare("SELECT min(occurred_at) AS n FROM activity_events")
      .get() as Row | undefined
    const start = this.db
      .prepare(
        "SELECT value FROM activity_meta WHERE key='collection_started_at'",
      )
      .get() as Row | undefined

    return {
      collectionStartedAt: start ? String(start.value) : null,
      earliestEventAt: first?.n ? iso(Number(first.n)) : null,
      visitorTracking:
        process.env.TADAZZ_ACTIVITY_BROWSER_ENABLED === "true"
          ? "consent_required"
          : "disabled",
      historyComplete: false,
      notes: [
        "Collection cannot reconstruct missing earlier visits. Browser observations do not prove a named person acted.",
        ...(filters &&
        start &&
        Date.parse(filters.from) < Date.parse(String(start.value))
          ? ["The selected period starts before collection began."]
          : []),
      ],
    }
  }
  overview(
    filters: ActivityFilters,
    scope: ActivityScope = {},
  ): ActivityOverview {
    const { sql, values } = ActivityStore.where(filters, scope)
    const row = this.db
      .prepare(
        `SELECT count(*) events,count(DISTINCT session_id) sessions,
      count(DISTINCT CASE WHEN name='page.viewed' THEN session_id END) visitors,
      count(DISTINCT CASE WHEN name='auth.signup' AND outcome='success' THEN account_id END) signups,
      count(DISTINCT CASE WHEN name='editor.created' AND outcome='success' THEN quiz_id END) created,
      count(DISTINCT CASE WHEN name='room.started' AND mode='live' THEN room_id END) started,
      sum(CASE WHEN outcome='failure' OR name LIKE 'error.%' THEN 1 ELSE 0 END) errors,
      max(CASE WHEN json_type(payload,'$.metadata.participantCount') IN ('integer','real') THEN json_extract(payload,'$.metadata.participantCount') ELSE 0 END) peak
      FROM activity_events WHERE ${sql}`,
      )
      .get(...values) as Row
    const revenues = this.db
      .prepare(
        `SELECT json_extract(payload,'$.metadata.currency') currency,
      sum(CASE WHEN name='checkout.succeeded' THEN json_extract(payload,'$.metadata.amountMinor') ELSE 0 END) amount,
      sum(CASE WHEN name='checkout.succeeded' THEN 1 ELSE 0 END) purchases,
      sum(CASE WHEN name='billing.refunded' THEN json_extract(payload,'$.metadata.amountMinor') ELSE 0 END) refunds
      FROM activity_events WHERE ${sql} AND name IN ('checkout.succeeded','billing.refunded') AND outcome='success'
      AND ((source IN ('server','provider') AND json_extract(payload,'$.evidence') IN ('server_confirmed','provider_verified'))
        OR (source='backfill' AND json_extract(payload,'$.evidence')='historical_source'
          AND json_extract(payload,'$.metadata.provenance') IN ('billing_purchases','billing_stripe_sessions')))
      AND json_type(payload,'$.metadata.amountMinor')='integer' AND json_extract(payload,'$.metadata.amountMinor')>=0
      AND length(json_extract(payload,'$.metadata.currency'))=3 GROUP BY currency`,
      )
      .all(...values) as Row[]

    return {
      generatedAt: iso(this.now()),
      filters,
      coverage: this.coverage(filters),
      uniqueVisitors:
        this.coverage().visitorTracking === "disabled"
          ? null
          : num(row, "visitors"),
      uniqueSessions: num(row, "sessions"),
      signups: num(row, "signups"),
      gamesCreated: num(row, "created"),
      gamesStarted: num(row, "started"),
      liveRooms: null,
      peakParticipants: num(row, "peak"),
      revenue: revenues.map((r) => ({
        currency: String(r.currency),
        amountMinor: num(r, "amount"),
        purchases: num(r, "purchases"),
        refundedMinor: num(r, "refunds"),
      })),
      events: num(row, "events"),
      errors: num(row, "errors"),
    }
  }
  /** Quiz IDs come from scoped, retained activity, never an unrestricted catalogue. */
  customerGames(
    filters: ActivityFilters,
    scope: ActivityScope,
    subject: { kind: "account" | "client"; id: string; tenantId: string },
  ): ActivityPage<ActivityGameInsight> {
    const { sql, values } = ActivityStore.where(
      { ...filters, tenantId: subject.tenantId },
      scope,
    )
    const offset = filters.cursor ? Number(filters.cursor) : 0
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) {
      throw new Error("Invalid game insight cursor")
    }

    const identity =
      subject.kind === "account"
        ? "account_id=? AND client_id IS NULL"
        : "client_id=?"
    const rows = this.db
      .prepare(
        `
      SELECT quiz_id, max(occurred_at) last,
        sum(CASE WHEN name='editor.created' AND source='server' AND outcome='success' THEN 1 ELSE 0 END) created,
        sum(CASE WHEN name='editor.saved' AND source='server' AND outcome='success' THEN 1 ELSE 0 END) saves,
        count(DISTINCT CASE WHEN name='room.created' AND mode='preview' AND source='server' AND outcome='success' THEN room_id END) previews,
        count(DISTINCT CASE WHEN name='room.created' AND mode='live' AND source='server' AND outcome='success' THEN room_id END) live_rooms,
        count(DISTINCT CASE WHEN name='room.started' AND mode='live' AND source='server' AND outcome='success' THEN room_id END) live_started,
        count(DISTINCT CASE WHEN name='room.ended' AND mode='live' AND source='server' AND outcome='success' THEN room_id END) live_ended,
        count(DISTINCT CASE WHEN name='room.ended' AND mode='live' AND source='server' AND outcome='success' AND json_extract(payload,'$.metadata.reasonCode')='none' THEN room_id END) live_completed,
        max(CASE WHEN mode='live' AND source='server' AND room_id IS NOT NULL
          THEN coalesce(json_extract(payload,'$.metadata.peakParticipants'),json_extract(payload,'$.metadata.participantCount')) END) peak,
        max(CASE WHEN name IN ('editor.created','editor.saved','editor.imported') AND source='server' AND outcome='success'
          THEN json_extract(payload,'$.metadata.itemCount') END) max_items,
        max(CASE WHEN name='editor.created' AND source='server' AND outcome='success'
          THEN json_extract(payload,'$.metadata.templateId') END) template_id
      FROM activity_events WHERE ${sql} AND ${identity} AND quiz_id IS NOT NULL
      GROUP BY quiz_id ORDER BY last DESC,quiz_id LIMIT ? OFFSET ?
    `,
      )
      .all(...values, subject.id, filters.limit + 1, offset) as Row[]

    return {
      generatedAt: iso(this.now()),
      nextCursor:
        rows.length > filters.limit ? String(offset + filters.limit) : null,
      items: rows.slice(0, filters.limit).map((row) => ({
        quizId: String(row.quiz_id),
        lastActivityAt: iso(num(row, "last")),
        created: num(row, "created"),
        saves: num(row, "saves"),
        previews: num(row, "previews"),
        liveRooms: num(row, "live_rooms"),
        liveStarted: num(row, "live_started"),
        liveEnded: num(row, "live_ended"),
        liveCompleted: num(row, "live_completed"),
        peakParticipants: row.peak === null ? null : num(row, "peak"),
        maxRecordedItems: row.max_items === null ? null : num(row, "max_items"),
        templateId:
          typeof row.template_id === "string" ? row.template_id : null,
        saved: null,
      })),
    }
  }
  customers(
    filters: ActivityFilters,
    scope: ActivityScope = {},
    directoryMatches?: readonly ActivityDirectoryMatch[],
  ): ActivityPage<ActivityCustomer> {
    const { sql, values } = ActivityStore.where(filters, scope, {
      directoryMatches,
    })
    const offset = filters.cursor ? Number(filters.cursor) : 0

    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) {
      throw new Error("Invalid customer cursor")
    }

    // Assignment records include the owner account; later client sessions do not.
    // Both belong to the same tenant/client, and mixed history must not split it.
    const canonicalAccount =
      "CASE WHEN client_id IS NULL THEN account_id ELSE NULL END"
    const rows = this.db
      .prepare(
        `SELECT tenant_id,client_id,${canonicalAccount} account_id,
      CASE WHEN count(DISTINCT actor_class)=1 THEN min(actor_class) ELSE 'unknown' END actor_class,
      min(occurred_at) first,max(occurred_at) last,
      count(*) events,count(DISTINCT session_id) sessions,json_group_array(DISTINCT quiz_id) games,
      json_group_array(DISTINCT json_extract(payload,'$.countryCode')) countries
      FROM activity_events WHERE ${sql} AND tenant_id IS NOT NULL AND (account_id IS NOT NULL OR client_id IS NOT NULL)
      GROUP BY tenant_id,client_id,${canonicalAccount} ORDER BY last DESC,tenant_id,client_id,${canonicalAccount} LIMIT ? OFFSET ?`,
      )
      .all(...values, filters.limit + 1, offset) as Row[]

    return {
      generatedAt: iso(this.now()),
      nextCursor:
        rows.length > filters.limit ? String(offset + filters.limit) : null,
      items: rows.slice(0, filters.limit).map((r) => ({
        tenantId: String(r.tenant_id),
        clientId: r.client_id ? String(r.client_id) : null,
        accountId: r.account_id ? String(r.account_id) : null,
        actorClass: r.actor_class as ActivityCustomer["actorClass"],
        firstSeenAt: iso(Number(r.first)),
        lastSeenAt: iso(Number(r.last)),
        events: num(r, "events"),
        sessions: num(r, "sessions"),
        gameIds: (JSON.parse(String(r.games)) as unknown[]).filter(
          (v): v is string => typeof v === "string",
        ),
        countryCodes: (JSON.parse(String(r.countries)) as unknown[]).filter(
          (v): v is string => typeof v === "string",
        ),
      })),
    }
  }
  funnel(
    filters: ActivityFilters,
    scope: ActivityScope = {},
    {
      unit = "account",
      windowHours = 24,
    }: {
      unit?: "account" | "session"
      windowHours?: number
    } = {},
  ): ActivityFunnel {
    const steps: Array<{
      name: string
      events: Array<ActivityEvent["name"]>
    }> =
      unit === "account"
        ? [
            { name: "Account created", events: ["auth.signup"] },
            { name: "Game created", events: ["editor.created"] },
            { name: "Checkout attempted", events: ["checkout.attempted"] },
            { name: "Payment confirmed", events: ["checkout.succeeded"] },
            { name: "Live game started", events: ["room.started"] },
          ]
        : [
            {
              name: "Page observed",
              events: ["page.viewed", "client.link.opened"],
            },
            {
              name: "Human interaction observed",
              events: ["client.interaction.observed"],
            },
            {
              name: "Game opened",
              events: ["client.game.opened", "editor.previewed"],
            },
            { name: "Live game started", events: ["room.started"] },
          ]
    const { sql, values } = ActivityStore.where(filters, scope)
    const column = unit === "account" ? "account_id" : "session_id"
    const hours = clamp(windowHours, 1, 168)
    const eventFilters = steps
      .map((s) => s.events.map(() => "?").join(","))
      .join(",")
    const rows = this.db
      .prepare(
        `SELECT tenant_id,${column} actor,name,occurred_at,mode,outcome FROM activity_events WHERE ${sql} AND ${column} IS NOT NULL
      AND name IN (${eventFilters}) ORDER BY occurred_at,sequence LIMIT 100001`,
      )
      .all(...values, ...steps.flatMap((s) => s.events)) as Row[]
    const states = new Map<
      string,
      {
        step: number
        start: number
      }
    >()
    const counts = steps.map(() => 0)
    for (const r of rows.slice(0, 100000)) {
      if (
        ["failure", "cancelled"].includes(String(r.outcome)) ||
        (r.name === "room.started" && r.mode !== "live")
      ) {
        continue
      }

      const actor = `${r.tenant_id}:${r.actor}`,
        at = Number(r.occurred_at)
      let state = states.get(actor)

      if (!state) {
        if (!steps[0].events.includes(r.name as ActivityEvent["name"])) {
          continue
        }

        state = { step: 0, start: at }
        states.set(actor, state)
        counts[0] += 1

        continue
      }

      if (
        state.step + 1 < steps.length &&
        at - state.start <= hours * 3600000 &&
        steps[state.step + 1].events.includes(r.name as ActivityEvent["name"])
      ) {
        state.step += 1
        counts[state.step] += 1
      }
    }
    const coverage = this.coverage(filters)

    if (rows.length > 100000) {
      coverage.notes.push(
        "Funnel is limited to the earliest 100,000 matching events; narrow the date range for complete counts.",
      )
    }

    return {
      generatedAt: iso(this.now()),
      unit,
      windowHours: hours,
      definition: `Distinct ${unit} identifiers; stages must occur in order within ${hours} hours of the first stage. Unknown identifiers are excluded. No identity inferred from names or country.`,
      coverage,
      stages: steps.map((s, i) => ({
        name: s.name,
        eventNames: s.events,
        uniqueActors: counts[i],
        conversionFromPrevious:
          i && counts[i - 1] ? counts[i] / counts[i - 1] : null,
        dropoffFromPrevious:
          i && counts[i - 1] ? counts[i - 1] - counts[i] : null,
      })),
    }
  }
  health(filters: ActivityFilters, scope: ActivityScope = {}): ActivityHealth {
    const now = this.now(),
      { sql, values } = ActivityStore.where(filters, scope)
    const metrics: Record<string, number | undefined> = Object.fromEntries(
      (
        this.db.prepare("SELECT key,value FROM activity_metrics").all() as Row[]
      ).map((r) => [String(r.key), Number(r.value)]),
    )
    const pending = this.db
      .prepare("SELECT count(*) n,min(accepted_at) oldest FROM activity_outbox")
      .get() as Row
    const latency = (
      this.db
        .prepare(
          `SELECT json_extract(payload,'$.metadata.latencyMs') latency FROM activity_events WHERE ${sql}
      AND name='health.sample' AND json_extract(payload,'$.metadata.component')='api'
      AND json_type(payload,'$.metadata.latencyMs') IN ('integer','real') AND json_extract(payload,'$.metadata.latencyMs')>=0
      ORDER BY sequence DESC LIMIT 10000`,
        )
        .all(...values) as Row[]
    )
      .map((r) => Number(r.latency))
      .sort((a, b) => a - b)
    const errors = (
      this.db
        .prepare(
          `SELECT coalesce(json_extract(payload,'$.metadata.reasonCode'),name) code,count(*) n FROM activity_events WHERE ${sql} AND outcome='failure' GROUP BY code ORDER BY n DESC LIMIT 20`,
        )
        .all(...values) as Row[]
    ).map((r) => ({ code: String(r.code), count: num(r, "n") }))
    let storageBytes: number | null = null,
      freeBytes: number | null = null

    if (this.path !== ":memory:") {
      try {
        storageBytes = [
          this.path,
          `${this.path}-wal`,
          `${this.path}-shm`,
        ].reduce((n, p) => n + (existsSync(p) ? statSync(p).size : 0), 0)
        const stat = statfsSync(dirname(this.path))
        freeBytes = stat.bavail * stat.bsize
      } catch {
        /* Reported unknown, never zero */
      }
    }

    const last = this.db
      .prepare("SELECT value FROM activity_meta WHERE key='last_persisted_at'")
      .get() as Row | undefined
    const lag = pending.oldest === null ? null : now - Number(pending.oldest)
    const dropped = (metrics.dropped ?? 0) + this.fallbackDropped
    const alerts: ActivityHealth["alerts"] = []

    if (dropped) {
      alerts.push({
        code: "events_not_accepted",
        severity: "critical",
        since: null,
      })
    }

    if (lag !== null && lag > 30000) {
      alerts.push({
        code: "ingest_backlog",
        severity: lag > 120000 ? "critical" : "warning",
        since: iso(Number(pending.oldest)),
      })
    }

    if (freeBytes !== null && freeBytes < 512 * 1024 * 1024) {
      alerts.push({
        code: "storage_pressure",
        severity: "critical",
        since: null,
      })
    }

    if (this.storageFailures) {
      alerts.push({
        code: "storage_retry_observed",
        severity: "warning",
        since: null,
      })
    }

    const reconciliation = this.db
      .prepare(
        "SELECT key,value FROM activity_meta WHERE key IN ('account_reconcile.last_failure_at','account_reconcile.last_success_at')",
      )
      .all() as Row[]
    const reconciliationTimes: Record<string, string | undefined> =
      Object.fromEntries(
        reconciliation.map((row) => [String(row.key), String(row.value)]),
      )
    const failedAt = reconciliationTimes["account_reconcile.last_failure_at"]

    if (
      failedAt &&
      Date.parse(failedAt) >
        Date.parse(
          reconciliationTimes["account_reconcile.last_success_at"] ??
            "1970-01-01T00:00:00.000Z",
        )
    ) {
      alerts.push({
        code: "account_reconciliation_failed",
        severity: "warning",
        since: failedAt,
      })
    }

    return {
      generatedAt: iso(now),
      status: alerts.length ? "degraded" : "healthy",
      ingestLagMs: lag,
      queueDepth: num(pending, "n"),
      droppedEvents: dropped,
      rejectedEvents: metrics.rejected ?? 0,
      duplicateEvents: metrics.duplicate ?? 0,
      storageBytes,
      lastPersistedAt: last ? String(last.value) : null,
      latency: {
        count: latency.length,
        p50: percentile(latency, 0.5),
        p95: percentile(latency, 0.95),
        p99: percentile(latency, 0.99),
      },
      errors,
      alerts,
    }
  }
  audit(
    actorId: string,
    action: string,
    {
      scope,
      filters,
      resultCount,
    }: {
      scope: ActivityScope
      filters: ActivityFilters
      resultCount: number
    },
  ) {
    const digest = (v: unknown) =>
      createHash("sha256").update(JSON.stringify(v)).digest("hex")
    this.db
      .prepare(
        "INSERT INTO activity_audit(at,actor_id,action,scope_digest,filters_digest,result_count) VALUES(?,?,?,?,?,?)",
      )
      .run(
        this.now(),
        actorId,
        action.slice(0, 64),
        digest(scope),
        digest(filters),
        clamp(resultCount, 0, 10000),
      )
  }
  maintain() {
    const now = this.now()
    this.db.exec("BEGIN IMMEDIATE")

    try {
      const events = this.db
        .prepare("DELETE FROM activity_events WHERE occurred_at<?")
        .run(now - this.retentionDays * DAY)
      this.db
        .prepare("DELETE FROM activity_daily WHERE day<?")
        .run(iso(now - this.aggregateRetentionDays * DAY).slice(0, 10))
      this.db
        .prepare("DELETE FROM activity_audit WHERE at<?")
        .run(now - this.retentionDays * DAY)
      this.db
        .prepare(
          "INSERT INTO activity_meta(key,value) VALUES('last_maintenance_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .run(iso(now))
      this.db.exec("COMMIT")
      this.db.exec("PRAGMA wal_checkpoint(PASSIVE)")

      return { deletedEvents: Number(events.changes) }
    } catch (error) {
      try {
        this.db.exec("ROLLBACK")
      } catch {
        // SQLite may already have rolled back the failed transaction.
      }

      throw error
    }
  }
  // Erasure is explicitly scoped, requires authenticated admin API invocation and
  // touches only activity records. Purchase/account/game tables are never opened.
  private static subjectDigest(tenantId: string, kind: string, value: string) {
    return createHash("sha256")
      .update(JSON.stringify(["tadazz-erasure-v1", tenantId, kind, value]))
      .digest("hex")
  }
  eraseSubject(
    tenantId: string,
    subject: {
      accountId?: string
      clientId?: string
      sessionId?: string
    },
  ) {
    const entries = Object.entries(subject).filter(([, v]) => v)

    if (entries.length !== 1) {
      throw new Error("Exactly one subject selector is required")
    }

    const [[key, value]] = entries
    const column = {
      accountId: "account_id",
      clientId: "client_id",
      sessionId: "session_id",
    }[key]

    if (!column) {
      throw new Error("Invalid subject selector")
    }

    this.db.exec("BEGIN IMMEDIATE")

    try {
      this.db
        .prepare(
          `INSERT INTO activity_erasure(subject_digest,erased_through) VALUES(?,?)
        ON CONFLICT(subject_digest) DO UPDATE SET erased_through=max(erased_through,excluded.erased_through)`,
        )
        .run(
          ActivityStore.subjectDigest(tenantId, key, value),
          this.now() + 60000,
        )
      const result = this.db
        .prepare(
          `DELETE FROM activity_events WHERE tenant_id=? AND ${column}=?`,
        )
        .run(tenantId, value)
      this.db
        .prepare(
          `DELETE FROM activity_outbox WHERE tenant_id=? AND json_extract(payload,?)=?`,
        )
        .run(tenantId, `$.${key}`, value)
      this.db.exec("COMMIT")

      return Number(result.changes)
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }
  close() {
    if (!this.closed) {
      this.closed = true
      this.db.close()
      this.enqueueStatements.clear()
    }
  }
}
