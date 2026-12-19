import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Activity,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  CircleCheck,
  Clock3,
  CreditCard,
  Filter,
  Gamepad2,
  Globe2,
  Info,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  TriangleAlert,
  Users,
} from "lucide-react"
import {
  Badge,
  Card,
  Dialog,
  Input,
  Select,
  StatusState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
} from "@razzia/extensions/platform-ui"
import {
  ACTIVITY_ACTOR_CLASSES,
  ACTIVITY_EVENT_NAMES,
  type ActivityCustomer,
  type ActivityGameInsight,
  type ActivityEvent,
  type ActivityEventName,
  type ActivityFilters,
  type ActivityFunnel,
  type ActivityHealth,
  type ActivityOverview,
  type ActivityPage,
} from "@razzia/common/types/activity"
import { siteKey, siteRequest, SiteApiError } from "../../adapters/client"
import { SiteButton } from "../shared/SiteButton"
import {
  activityChunks,
  activityDate,
  activityFrames,
  activityQuery,
  activityUrl,
  calendarDateUtc,
  currencyAmount,
  dateInZone,
  mergeActivityEvents,
  rawActivityRequest,
  useActivityAccess,
  type ActivityCapabilities,
} from "./activity-api"
import { activityEventLabel, useActivityText } from "./i18n"
import styles from "./activity.css?inline"
import { SupportOperations } from "./SupportOperations"

type View = "overview" | "live" | "customers" | "funnel" | "health"
interface QueryContext {
  accountId: string
  filters: ActivityFilters
}

const shorten = (value: string | null) =>
  value ? `${value.slice(0, 8)}…` : "—"
const number = (value: number | null, locale: string, unknown: string) =>
  value === null ? unknown : new Intl.NumberFormat(locale).format(value)
const defaultTimezone = () => {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

function useActivityData<T>(
  path: string,
  context: QueryContext,
  {
    extra = {},
    refresh = false,
  }: {
    extra?: Record<string, string | undefined>
    refresh?: boolean
  } = {},
) {
  const query = activityQuery(context.filters, extra)

  return useQuery({
    queryKey: [...siteKey(context.accountId, "activity", path), query],
    queryFn: ({ signal }) =>
      siteRequest<T>(`/api/activity/${path}?${query}`, { signal }),
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: refresh ? 15_000 : false,
  })
}

function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  const { t } = useActivityText()
  const denied =
    error instanceof SiteApiError &&
    (error.status === 403 || error.status === 401)

  return (
    <StatusState
      kind="error"
      title={t(denied ? "denied" : "unavailable")}
      description={denied ? t("deniedDetail") : undefined}
      action={
        <SiteButton variant="secondary" onClick={retry}>
          {t("retry")}
        </SiteButton>
      }
    />
  )
}

export function ActivityIntelligence({ accountId }: { accountId: string }) {
  const access = useActivityAccess(accountId)
  const { t } = useActivityText()

  if (access.isPending) {
    return <StatusState kind="loading" title={t("loading")} />
  }

  if (access.isError) {
    return <Failure error={access.error} retry={() => void access.refetch()} />
  }

  if (!access.data.enabled) {
    return (
      <StatusState
        kind="empty"
        title={t("disabled")}
        description={t("disabledDetail")}
      />
    )
  }

  return (
    <>
      {access.data.scope === "platform" && (
        <SupportOperations accountId={accountId} />
      )}
      <ActivityWorkspace accountId={accountId} capabilities={access.data} />
    </>
  )
}

export function ActivityWorkspace({
  accountId,
  capabilities,
}: {
  accountId: string
  capabilities: ActivityCapabilities
}) {
  const { t, locale, dir } = useActivityText()
  const queryClient = useQueryClient()
  const [view, setView] = useState<View>("overview")
  const [timezone, setTimezone] = useState(defaultTimezone)
  const [fromDate, setFromDate] = useState(() =>
    dateInZone(new Date(Date.now() - 6 * 86_400_000), timezone),
  )
  const [toDate, setToDate] = useState(() => dateInZone(new Date(), timezone))
  const [actorClass, setActorClass] =
    useState<ActivityFilters["actorClass"]>("customer")
  const [mode, setMode] = useState<ActivityFilters["mode"]>("all")
  const [source, setSource] = useState<ActivityFilters["source"]>("all")
  const [environment, setEnvironment] = useState<
    ActivityFilters["environment"]
  >(capabilities.environment)
  const [event, setEvent] = useState<ActivityEventName>()
  const [search, setSearch] = useState("")
  const [settledSearch, setSettledSearch] = useState("")
  const [identifiers, setIdentifiers] = useState({
    tenantId: "",
    clientId: "",
    quizId: "",
    roomId: "",
  })
  const [settledIdentifiers, setSettledIdentifiers] = useState(identifiers)
  const [advanced, setAdvanced] = useState(false)
  const [selected, setSelected] = useState<ActivityEvent | null>(null)
  const [exportState, setExportState] = useState<
    "idle" | "busy" | "success" | "truncated" | "error"
  >("idle")
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledSearch(search.trim()), 300)

    return () => window.clearTimeout(timer)
  }, [search])
  useEffect(() => {
    const timer = window.setTimeout(
      () => setSettledIdentifiers(identifiers),
      300,
    )

    return () => window.clearTimeout(timer)
  }, [identifiers])
  const filters = useMemo<ActivityFilters | null>(() => {
    try {
      const from = calendarDateUtc(fromDate, timezone),
        to = calendarDateUtc(toDate, timezone, true)

      if (
        Date.parse(from) > Date.parse(to) ||
        Date.parse(to) - Date.parse(from) > 366 * 86_400_000
      ) {
        return null
      }

      return {
        from,
        to,
        timezone,
        actorClass,
        mode,
        source,
        environment,
        name: event,
        q: settledSearch || undefined,
        tenantId: settledIdentifiers.tenantId.trim() || undefined,
        clientId: settledIdentifiers.clientId.trim() || undefined,
        quizId: settledIdentifiers.quizId.trim() || undefined,
        roomId: settledIdentifiers.roomId.trim() || undefined,
        limit: 50,
      }
    } catch {
      return null
    }
  }, [
    fromDate,
    toDate,
    timezone,
    actorClass,
    mode,
    source,
    environment,
    event,
    settledSearch,
    settledIdentifiers,
  ])
  const preset = (days: number) => {
    setFromDate(
      dateInZone(new Date(Date.now() - (days - 1) * 86_400_000), timezone),
    )
    setToDate(dateInZone(new Date(), timezone))
  }
  const reset = () => {
    preset(7)
    setActorClass("customer")
    setMode("all")
    setSource("all")
    setEnvironment(capabilities.environment)
    setEvent(undefined)
    setSearch("")
    setIdentifiers({ tenantId: "", clientId: "", quizId: "", roomId: "" })
  }
  const drill = (name: ActivityEventName) => {
    setEvent(name)
    setView("live")
  }
  const refresh = () =>
    void queryClient.invalidateQueries({
      queryKey: siteKey(accountId, "activity"),
    })
  const download = async (format: "csv" | "json") => {
    if (!filters || exportState === "busy") {
      return
    }

    setExportState("busy")

    try {
      const response = await rawActivityRequest(
        activityUrl("export", filters, { format }),
        { signal: AbortSignal.timeout(30_000) },
      )
      const blob = await response.blob(),
        url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `tadazz-activity-${fromDate}-${toDate}.${format}`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setExportState(
        response.headers.get("X-Activity-Export-Truncated") === "true"
          ? "truncated"
          : "success",
      )
    } catch {
      setExportState("error")
    }
  }
  const zones = [
    ...new Set([
      defaultTimezone(),
      "UTC",
      "Asia/Jerusalem",
      "Europe/London",
      "America/New_York",
      "Europe/Paris",
      timezone,
    ]),
  ]
  const exportMessage = ():
    "exporting" | "exportError" | "exportTruncated" | "exported" => {
    if (exportState === "busy") {
      return "exporting"
    }

    if (exportState === "error") {
      return "exportError"
    }

    if (exportState === "truncated") {
      return "exportTruncated"
    }

    return "exported"
  }
  const context = filters ? { accountId, filters } : null
  const pageKey = filters ? activityQuery(filters) : "invalid"

  return (
    <section
      className="activity-intelligence"
      dir={dir}
      aria-label={t("title")}
    >
      <style>{styles}</style>
      <header className="activity-heading">
        <div>
          <div className="activity-heading-icon">
            <Activity size={22} aria-hidden="true" />
          </div>
          <h1>{t("title")}</h1>
          <p>{t("subtitle")}</p>
        </div>
        <div className="activity-actions">
          <SiteButton variant="secondary" onClick={refresh}>
            <RefreshCw size={16} />
            {t("refresh")}
          </SiteButton>
          <details className="activity-export">
            <summary>
              <ArrowDownToLine size={16} aria-hidden="true" />
              {t("export")}
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <div>
              <p>{t("exportDescription")}</p>
              <SiteButton
                variant="secondary"
                disabled={!filters || exportState === "busy"}
                onClick={() => void download("csv")}
              >
                {t("exportCsv")}
              </SiteButton>
              <SiteButton
                variant="secondary"
                disabled={!filters || exportState === "busy"}
                onClick={() => void download("json")}
              >
                {t("exportJson")}
              </SiteButton>
            </div>
          </details>
        </div>
      </header>
      {exportState !== "idle" && (
        <p
          className="activity-message"
          role={exportState === "error" ? "alert" : "status"}
        >
          {t(exportMessage())}
        </p>
      )}
      <Card className="activity-filters" aria-label={t("filters")}>
        <div className="activity-filter-main">
          <Input
            type="date"
            label={t("from")}
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
          <Input
            type="date"
            label={t("to")}
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
          <Select
            label={t("timezone")}
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
          >
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </Select>
          <Select
            label={t("actors")}
            value={actorClass}
            onChange={(e) =>
              setActorClass(e.target.value as ActivityFilters["actorClass"])
            }
          >
            <option value="all">{t("all")}</option>
            {ACTIVITY_ACTOR_CLASSES.map((actor) => (
              <option key={actor} value={actor}>
                {t(actor)}
              </option>
            ))}
          </Select>
        </div>
        <div className="activity-filter-foot">
          <div className="activity-presets">
            {([1, 7, 30] as const).map((days, index) => (
              <SiteButton
                key={days}
                variant="ghost"
                onClick={() => preset(days)}
              >
                {t((["lastDay", "lastWeek", "lastMonth"] as const)[index])}
              </SiteButton>
            ))}
          </div>
          <SiteButton
            variant="ghost"
            aria-expanded={advanced}
            aria-controls="activity-more-filters"
            onClick={() => setAdvanced(!advanced)}
          >
            <Filter size={16} />
            {t(advanced ? "hideAdvanced" : "showAdvanced")}
          </SiteButton>
        </div>
        {advanced && (
          <div className="activity-filter-extra" id="activity-more-filters">
            <Select
              label={t("mode")}
              value={mode}
              onChange={(e) =>
                setMode(e.target.value as ActivityFilters["mode"])
              }
            >
              <option value="all">{t("allModes")}</option>
              <option value="live">{t("liveMode")}</option>
              <option value="preview">{t("preview")}</option>
              <option value="demo">{t("demo")}</option>
            </Select>
            <Select
              label={t("source")}
              value={source}
              onChange={(e) =>
                setSource(e.target.value as ActivityFilters["source"])
              }
            >
              <option value="all">{t("allSources")}</option>
              {(["server", "browser", "provider", "backfill"] as const).map(
                (item) => (
                  <option value={item} key={item}>
                    {t(item)}
                  </option>
                ),
              )}
            </Select>
            <Select
              label={t("environment")}
              value={environment ?? "all"}
              onChange={(e) =>
                setEnvironment(e.target.value as ActivityFilters["environment"])
              }
            >
              <option value="all">{t("allEnvironments")}</option>
              {(["production", "staging", "development", "test"] as const).map(
                (item) => (
                  <option value={item} key={item}>
                    {t(item)}
                  </option>
                ),
              )}
            </Select>
            <Select
              label={t("event")}
              value={event ?? "all"}
              onChange={(e) =>
                setEvent(
                  e.target.value === "all"
                    ? undefined
                    : (e.target.value as ActivityEventName),
                )
              }
            >
              <option value="all">{t("allEvents")}</option>
              {ACTIVITY_EVENT_NAMES.map((name) => (
                <option key={name} value={name}>
                  {activityEventLabel(name, locale)}
                </option>
              ))}
            </Select>
          </div>
        )}
        {advanced && (
          <div className="activity-filter-extra">
            {(["tenantId", "clientId", "quizId", "roomId"] as const).map(
              (key) => (
                <Input
                  key={key}
                  label={t(key)}
                  value={identifiers[key]}
                  maxLength={128}
                  dir="ltr"
                  onChange={(changeEvent) =>
                    setIdentifiers((previous) => ({
                      ...previous,
                      [key]: changeEvent.target.value.replace(
                        /[^A-Za-z0-9_:-]/gu,
                        "",
                      ),
                    }))
                  }
                />
              ),
            )}
          </div>
        )}
        <div className="activity-search">
          <Search size={18} aria-hidden="true" />
          <Input
            type="search"
            aria-label={t(view === "customers" ? "customerSearch" : "search")}
            placeholder={t(view === "customers" ? "customerSearch" : "search")}
            value={search}
            maxLength={120}
            onChange={(e) => setSearch(e.target.value)}
          />
          <SiteButton variant="ghost" onClick={reset}>
            {t("reset")}
          </SiteButton>
        </div>
        {!filters && (
          <p role="alert" className="activity-error">
            {t("invalidDates")}
          </p>
        )}
      </Card>
      {context && (
        <Tabs
          label={t("title")}
          value={view}
          onValueChange={(value) => setView(value as View)}
          items={(
            [
              [
                "overview",
                <Overview key={pageKey} context={context} drill={drill} />,
              ],
              [
                "live",
                <ActivityEvents
                  key={pageKey}
                  context={context}
                  select={setSelected}
                  live
                />,
              ],
              [
                "customers",
                <Customers
                  key={pageKey}
                  context={context}
                  select={setSelected}
                />,
              ],
              ["funnel", <Funnel key={pageKey} context={context} />],
              [
                "health",
                <Health
                  key={pageKey}
                  context={context}
                  platform={capabilities.scope === "platform"}
                  select={setSelected}
                />,
              ],
            ] as Array<[View, ReactNode]>
          ).map(([value, content]) => ({ value, label: t(value), content }))}
        />
      )}
      <footer className="activity-attribution">
        <span>
          {t("countryEstimate")} {t("identityNote")}
        </span>
        <a href="https://db-ip.com" target="_blank" rel="noreferrer">
          IP Geolocation by DB-IP
        </a>
      </footer>
      {selected && (
        <EventDetail
          event={selected}
          timezone={timezone}
          close={() => setSelected(null)}
        />
      )}
    </section>
  )
}

function Coverage({
  coverage,
  timezone,
}: {
  coverage: ActivityOverview["coverage"]
  timezone: string
}) {
  const { t, locale } = useActivityText()

  return (
    <details className="activity-coverage">
      <summary>
        <ShieldCheck size={16} />
        {t("history")}
      </summary>
      <div>
        {coverage.collectionStartedAt && (
          <p>
            {t("collectionSince", {
              time: activityDate(
                coverage.collectionStartedAt,
                timezone,
                locale,
              ),
            })}
          </p>
        )}
        {!coverage.historyComplete && <p>{t("noHistory")}</p>}
        <p>{t("consentCoverage")}</p>
        {coverage.notes.map((note, index) => (
          <p key={index}>{note}</p>
        ))}
      </div>
    </details>
  )
}

function Overview({
  context,
  drill,
}: {
  context: QueryContext
  drill: (name: ActivityEventName) => void
}) {
  const { t, locale } = useActivityText(),
    query = useActivityData<ActivityOverview>("overview", context, {
      refresh: true,
    })

  if (query.isPending) {
    return <StatusState kind="loading" title={t("loading")} />
  }

  if (query.isError) {
    return <Failure error={query.error} retry={() => void query.refetch()} />
  }

  const { data } = query
  const metrics = [
    {
      key: "visitors" as const,
      value: data.uniqueVisitors,
      icon: Globe2,
      event: "page.viewed" as const,
    },
    {
      key: "signups" as const,
      value: data.signups,
      icon: Users,
      event: "auth.signup" as const,
    },
    {
      key: "gamesCreated" as const,
      value: data.gamesCreated,
      icon: Gamepad2,
      event: "editor.created" as const,
    },
    {
      key: "gamesStarted" as const,
      value: data.gamesStarted,
      icon: Play,
      event: "room.started" as const,
    },
    {
      key: "liveRooms" as const,
      value: data.liveRooms,
      icon: Radio,
      event: "room.snapshot" as const,
    },
    {
      key: "sessions" as const,
      value: data.uniqueSessions,
      icon: Clock3,
      event: "auth.login" as const,
    },
  ]

  return (
    <div className="activity-panel">
      <div className="activity-metrics">
        {metrics.map((metric) => (
          <Card
            className={`activity-metric ${metric.key === "liveRooms" ? "activity-metric-live" : ""}`}
            key={metric.key}
          >
            <div className="activity-metric-label">
              <span>{t(metric.key)}</span>
              <metric.icon size={20} aria-hidden="true" />
            </div>
            <strong>{number(metric.value, locale, t("unknownCount"))}</strong>
            <SiteButton
              variant="ghost"
              aria-label={`${t("viewEvents")}: ${t(metric.key)}`}
              onClick={() => drill(metric.event)}
            >
              <ArrowRight
                size={16}
                className="site-directional-icon"
                aria-hidden="true"
              />
            </SiteButton>
          </Card>
        ))}
      </div>
      <div className="activity-overview-bottom">
        <Card className="activity-revenue">
          <header>
            <CreditCard size={21} />
            <h2>{t("revenue")}</h2>
          </header>
          {data.revenue.length ? (
            data.revenue.map((item) => (
              <div key={item.currency} className="activity-revenue-row">
                <strong dir="auto">
                  {currencyAmount(item.amountMinor, item.currency, locale)}
                </strong>
                <span>
                  {number(item.purchases, locale, "—")} {t("purchases")}
                </span>
                <small>
                  {t("refunds")}:{" "}
                  {currencyAmount(item.refundedMinor, item.currency, locale)}
                </small>
              </div>
            ))
          ) : (
            <p className="activity-muted">{t("noRevenue")}</p>
          )}
          <SiteButton
            variant="secondary"
            onClick={() => drill("checkout.succeeded")}
          >
            {t("viewEvents")}
            <ArrowRight
              size={16}
              className="site-directional-icon"
              aria-hidden="true"
            />
          </SiteButton>
        </Card>
        <Card className="activity-summary">
          <h2>{t("overview")}</h2>
          <dl>
            <div>
              <dt>{t("peak")}</dt>
              <dd>{number(data.peakParticipants, locale, "—")}</dd>
            </div>
            <div>
              <dt>{t("events")}</dt>
              <dd>{number(data.events, locale, "—")}</dd>
            </div>
            <div>
              <dt>{t("errors")}</dt>
              <dd>{number(data.errors, locale, "—")}</dd>
            </div>
          </dl>
          <p>{t("currentOnly")}</p>
        </Card>
      </div>
      <Coverage coverage={data.coverage} timezone={context.filters.timezone} />
      <p className="activity-updated">
        {t("lastUpdated", {
          time: activityDate(
            data.generatedAt,
            context.filters.timezone,
            locale,
          ),
        })}
      </p>
    </div>
  )
}

function useLiveEvents(
  context: QueryContext,
  {
    ready,
    enabled,
    seed,
    onEvents,
  }: {
    ready: boolean
    enabled: boolean
    seed: number
    onEvents: (events: ActivityEvent[]) => void
  },
) {
  const [state, setState] = useState<
    "connecting" | "connected" | "reconnecting" | "streamDenied"
  >("connecting")
  const onReceive = useRef(onEvents)
  onReceive.current = onEvents
  const durableCursor = useRef(seed)
  const query = activityQuery(context.filters)
  useEffect(() => {
    if (!ready || !enabled) {
      return
    }

    const owner = new AbortController()
    let cursor = Math.max(seed, durableCursor.current),
      retryTimer: ReturnType<typeof setTimeout> | undefined = undefined
    const connect = async () => {
      try {
        setState("connecting")
        const response = await rawActivityRequest(
          `/api/activity/stream?${query}&after=${cursor}`,
          { signal: owner.signal },
        )

        if (!response.body) {
          throw new Error("stream-unavailable")
        }

        const reader = response.body.getReader(),
          decoder = new TextDecoder()
        let buffer = ""
        setState("connected")

        for await (const chunk of activityChunks(reader, owner.signal)) {
          buffer += decoder.decode(chunk, { stream: true })
          const parsed = activityFrames(buffer)
          buffer = parsed.remainder
          const events: ActivityEvent[] = []
          for (const message of parsed.messages) {
            cursor = Math.max(cursor, Number(message.cursor))
            durableCursor.current = cursor

            if (message.type === "event" && message.event) {
              events.push(message.event)
            }
          }

          if (events.length) {
            onReceive.current(events)
          }
        }
      } catch (error) {
        if (owner.signal.aborted) {
          return
        }

        if (
          error instanceof SiteApiError &&
          [401, 403].includes(error.status)
        ) {
          setState("streamDenied")

          return
        }
      }

      if (!owner.signal.aborted) {
        setState("reconnecting")
        retryTimer = setTimeout(() => void connect(), 5000)
      }
    }
    void connect()

    return () => {
      owner.abort()

      if (retryTimer) {
        clearTimeout(retryTimer)
      }
    }
  }, [context.accountId, query, ready, enabled, seed])

  return state
}

function outcomeTone(
  outcome: ActivityEvent["outcome"],
): "success" | "danger" | "warning" | "neutral" {
  if (outcome === "success") {
    return "success"
  }

  if (outcome === "failure") {
    return "danger"
  }

  if (outcome === "cancelled") {
    return "warning"
  }

  return "neutral"
}

function EventTable({
  events,
  timezone,
  select,
}: {
  events: ActivityEvent[]
  timezone: string
  select: (event: ActivityEvent) => void
}) {
  const { t, locale } = useActivityText()

  return (
    <Table caption={t("events")} className="activity-events-table">
      <TableHead>
        <TableRow>
          {["time", "action", "actor", "outcome", "evidence", "details"].map(
            (key) => (
              <TableHeader key={key}>{t(key as "time")}</TableHeader>
            ),
          )}
        </TableRow>
      </TableHead>
      <TableBody>
        {events.map((event) => (
          <TableRow key={event.eventId}>
            <TableCell>
              <time dateTime={event.occurredAt}>
                {activityDate(event.occurredAt, timezone, locale)}
              </time>
            </TableCell>
            <TableCell>
              <span className="activity-event-name">
                {activityEventLabel(event.name, locale)}
              </span>
              {event.roomId && <small dir="ltr">{shorten(event.roomId)}</small>}
            </TableCell>
            <TableCell>
              <Badge
                tone={
                  event.actorClass === "automated_test" ||
                  event.actorClass === "bot"
                    ? "warning"
                    : "neutral"
                }
              >
                {t(event.actorClass)}
              </Badge>
              <small dir="ltr">
                {shorten(event.clientId ?? event.accountId)}
              </small>
            </TableCell>
            <TableCell>
              <Badge tone={outcomeTone(event.outcome)}>
                {t(event.outcome)}
              </Badge>
            </TableCell>
            <TableCell>
              <span className="activity-evidence">
                {event.evidence === "server_confirmed" ||
                event.evidence === "provider_verified" ? (
                  <CircleCheck size={14} />
                ) : (
                  <Clock3 size={14} />
                )}
                {t(event.evidence)}
              </span>
            </TableCell>
            <TableCell>
              <SiteButton
                variant="ghost"
                onClick={() => select(event)}
                aria-label={`${t("details")}: ${activityEventLabel(event.name, locale)}`}
              >
                {t("details")}
                <ArrowRight
                  size={14}
                  className="site-directional-icon"
                  aria-hidden="true"
                />
              </SiteButton>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function ActivityEvents({
  context,
  select,
  live = false,
  path = "events",
  extra = {},
}: {
  context: QueryContext
  select: (event: ActivityEvent) => void
  live?: boolean
  path?: string
  extra?: Record<string, string | undefined>
}) {
  const { t, locale } = useActivityText()
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined])
  const [paused, setPaused] = useState(false)
  const [incoming, setIncoming] = useState<ActivityEvent[]>([])
  const page = cursors.length - 1
  const query = useActivityData<ActivityPage<ActivityEvent>>(path, context, {
    extra: {
      ...extra,
      cursor: cursors[page],
    },
  })
  const initialUpdatedAt = useRef(0)
  useEffect(() => {
    if (page === 0 && query.dataUpdatedAt !== initialUpdatedAt.current) {
      initialUpdatedAt.current = query.dataUpdatedAt
      setIncoming([])
    }
  }, [query.dataUpdatedAt, page])
  const add = useCallback(
    (events: ActivityEvent[]) =>
      setIncoming((previous) => mergeActivityEvents(previous, events)),
    [],
  )
  const seed =
    query.data?.items.reduce(
      (largest, event) => Math.max(largest, event.sequence),
      0,
    ) ?? 0
  const stream = useLiveEvents(context, {
    ready: query.isSuccess,
    enabled: live && !paused && page === 0,
    seed,
    onEvents: add,
  })
  const rows =
    live && page === 0
      ? mergeActivityEvents(query.data?.items ?? [], incoming)
      : (query.data?.items ?? [])
  const status = paused || page > 0 ? "paused" : stream
  const statusTone = (): "success" | "danger" | "neutral" => {
    if (status === "connected") {
      return "success"
    }

    if (status === "streamDenied") {
      return "danger"
    }

    return "neutral"
  }
  const lastRow = rows.at(-1)
  const olderCursor =
    live &&
    page === 0 &&
    lastRow &&
    (rows.length === 200 || query.data?.nextCursor)
      ? String(lastRow.sequence)
      : query.data?.nextCursor

  const renderEventRows = () => {
    if (query.isPending) {
      return <StatusState kind="loading" title={t("loading")} />
    }

    if (query.isError) {
      return <Failure error={query.error} retry={() => void query.refetch()} />
    }

    if (!rows.length) {
      return (
        <StatusState
          kind="empty"
          title={t("noEvents")}
          description={t("noEventsDetail")}
        />
      )
    }

    return (
      <Card className="activity-table-card">
        <EventTable
          events={rows}
          timezone={context.filters.timezone}
          select={select}
        />
      </Card>
    )
  }

  return (
    <div className="activity-panel">
      {live && (
        <div className="activity-live-toolbar">
          <Badge live tone={statusTone()}>
            <Radio size={14} />
            {t(status)}
          </Badge>
          <span>{t("feedBounded")}</span>
          <SiteButton
            variant="secondary"
            onClick={() => {
              if (page > 0) {
                setCursors([undefined])
              }

              setPaused((current) => (page > 0 ? false : !current))
            }}
          >
            {paused || page > 0 ? <Play size={15} /> : <Pause size={15} />}
            {t(paused || page > 0 ? "resume" : "pause")}
          </SiteButton>
        </div>
      )}
      {live && stream === "streamDenied" && (
        <p role="alert" className="activity-error">
          {t("streamDenied")}
        </p>
      )}
      {renderEventRows()}
      {query.data && (
        <div className="activity-pagination">
          <span>
            {t("showing", { count: rows.length })} ·{" "}
            {t("page", { page: page + 1 })}
          </span>
          <div>
            <SiteButton
              variant="secondary"
              disabled={page === 0}
              onClick={() => setCursors((previous) => previous.slice(0, -1))}
            >
              <ArrowLeft
                size={16}
                className="site-directional-icon"
                aria-hidden="true"
              />
              {t("previous")}
            </SiteButton>
            <SiteButton
              variant="secondary"
              disabled={!olderCursor}
              onClick={() => {
                if (!olderCursor) {
                  return
                }

                setPaused(true)
                setCursors((previous) => [...previous, olderCursor])
              }}
            >
              {t("next")}
              <ArrowRight
                size={16}
                className="site-directional-icon"
                aria-hidden="true"
              />
            </SiteButton>
          </div>
        </div>
      )}
      {query.data && (
        <p className="activity-updated">
          {t("lastUpdated", {
            time: activityDate(
              query.data.generatedAt,
              context.filters.timezone,
              locale,
            ),
          })}
        </p>
      )}
    </div>
  )
}

function EventDetail({
  event,
  timezone,
  close,
}: {
  event: ActivityEvent
  timezone: string
  close: () => void
}) {
  const { t, locale } = useActivityText()
  const fields: Array<[string, ReactNode]> = [
    [t("time"), activityDate(event.occurredAt, timezone, locale)],
    [t("received"), activityDate(event.receivedAt, timezone, locale)],
    [t("evidence"), t(event.evidence)],
    [t("actor"), t(event.actorClass)],
    ...(
      [
        "tenantId",
        "accountId",
        "clientId",
        "quizId",
        "roomId",
        "sessionId",
        "correlationId",
      ] as const
    )
      .filter((key) => event[key])
      .map(
        (key) =>
          [
            t(key),
            <code key={key} dir="ltr">
              {event[key]}
            </code>,
          ] as [string, ReactNode],
      ),
    [
      t("country"),
      event.countryCode
        ? `${event.countryCode} · ${t("countryEstimate")}`
        : t("countryUnknown"),
    ],
    [t("device"), `${event.device} / ${event.browser}`],
    [t("release"), <code dir="ltr">{event.appVersion}</code>],
  ]

  return (
    <Dialog
      title={activityEventLabel(event.name, locale)}
      closeLabel={t("closeDetails")}
      onClose={close}
      className="activity-detail-dialog"
    >
      <style>{styles}</style>
      <dl className="activity-detail">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <h3>{t("metadata")}</h3>
      {Object.keys(event.metadata).length ? (
        <dl className="activity-detail">
          {Object.entries(event.metadata).map(([key, value]) => (
            <div key={key}>
              <dt>
                <code>{key}</code>
              </dt>
              <dd dir="auto">{String(value ?? "—")}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>{t("noMetadata")}</p>
      )}
      <p className="activity-muted">{t("identityNote")}</p>
    </Dialog>
  )
}

function CustomerGames({
  context,
  customer,
}: {
  context: QueryContext
  customer: ActivityCustomer
}) {
  const { t, locale } = useActivityText()
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined])
  const id = customer.clientId ?? customer.accountId ?? customer.tenantId
  const query = useActivityData<ActivityPage<ActivityGameInsight>>(
    `customers/${encodeURIComponent(id)}/games`,
    {
      ...context,
      filters: {
        ...context.filters,
        tenantId: customer.tenantId,
        q: undefined,
      },
    },
    {
      extra: {
        subject: customer.clientId ? "client" : "account",
        cursor: cursors.at(-1),
      },
    },
  )
  const fmt = (value: number | null) => number(value, locale, t("unknownCount"))
  return (
    <section className="activity-game-insights">
      <h3>{t("gameInsights")}</h3>
      <p className="activity-muted">{t("gameInsightsNote")}</p>
      {query.isPending ? (
        <StatusState kind="loading" title={t("loading")} />
      ) : query.isError ? (
        <Failure error={query.error} retry={() => void query.refetch()} />
      ) : !query.data.items.length ? (
        <StatusState kind="empty" title={t("noGameActivity")} />
      ) : (
        <>
          <div className="activity-customers">
            {query.data.items.map((game) => (
              <Card
                key={game.quizId}
                className="activity-customer activity-game"
              >
                <div className="activity-customer-heading">
                  <Gamepad2 size={22} aria-hidden="true" />
                  <div>
                    <h3>{game.saved?.title || t("gameUnavailable")}</h3>
                    <code dir="ltr">{game.quizId}</code>
                  </div>
                </div>
                <dl>
                  <div>
                    <dt>{t("gameTemplate")}</dt>
                    <dd>{game.templateId ?? t("unknown")}</dd>
                  </div>
                  <div>
                    <dt>{t("gameDesign")}</dt>
                    <dd>
                      {game.saved?.customComposition
                        ? t("customComposition")
                        : (game.saved?.themeId ?? t("unknown"))}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("gameQuestions")}</dt>
                    <dd>{fmt(game.saved?.questionCount ?? null)}</dd>
                  </div>
                  <div>
                    <dt>{t("gameScenes")}</dt>
                    <dd>{fmt(game.saved?.sceneCount ?? null)}</dd>
                  </div>
                  <div>
                    <dt>{t("gameCreated")}</dt>
                    <dd>{fmt(game.created)}</dd>
                  </div>
                  <div>
                    <dt>{t("gameSaves")}</dt>
                    <dd>{fmt(game.saves)}</dd>
                  </div>
                  <div>
                    <dt>{t("gamePreviewRooms")}</dt>
                    <dd>{fmt(game.previews)}</dd>
                  </div>
                  <div>
                    <dt>{t("gameLiveRooms")}</dt>
                    <dd>{fmt(game.liveRooms)}</dd>
                  </div>
                  <div>
                    <dt>{t("gameLiveStarted")}</dt>
                    <dd>{fmt(game.liveStarted)}</dd>
                  </div>
                  <div>
                    <dt>{t("gameLiveEnded")}</dt>
                    <dd>{fmt(game.liveEnded)}</dd>
                  </div>
                  <div>
                    <dt>{t("gameCompleted")}</dt>
                    <dd>{fmt(game.liveCompleted)}</dd>
                  </div>
                  <div>
                    <dt>{t("gamePeak")}</dt>
                    <dd>{fmt(game.peakParticipants)}</dd>
                  </div>
                </dl>
                {game.saved && game.saved.questionTypes.length > 0 && (
                  <p className="activity-muted">
                    {t("gameQuestionTypes")}:{" "}
                    {game.saved.questionTypes
                      .map((entry) => `${entry.type}: ${fmt(entry.count)}`)
                      .join(" · ")}
                  </p>
                )}
                {game.maxRecordedItems !== null && (
                  <p className="activity-muted">
                    {t("gameRecordedItems")}: {fmt(game.maxRecordedItems)}
                  </p>
                )}
                <p className="activity-muted">
                  {t("gameLastActivity")}:{" "}
                  {activityDate(
                    game.lastActivityAt,
                    context.filters.timezone,
                    locale,
                  )}
                </p>
              </Card>
            ))}
          </div>
          <div className="activity-pagination">
            <span>{t("page", { page: cursors.length })}</span>
            <div>
              <SiteButton
                variant="secondary"
                disabled={cursors.length === 1}
                onClick={() => setCursors((previous) => previous.slice(0, -1))}
              >
                {t("previous")}
              </SiteButton>
              <SiteButton
                variant="secondary"
                disabled={!query.data.nextCursor}
                onClick={() => {
                  const next = query.data.nextCursor
                  if (next) setCursors((previous) => [...previous, next])
                }}
              >
                {t("next")}
              </SiteButton>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function Customers({
  context,
  select,
}: {
  context: QueryContext
  select: (event: ActivityEvent) => void
}) {
  const { t, locale } = useActivityText()
  const [customer, setCustomer] = useState<ActivityCustomer | null>(null)
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined])
  const query = useActivityData<
    ActivityPage<ActivityCustomer> & { searchTruncated?: boolean }
  >("customers", context, { extra: { cursor: cursors.at(-1) } })
  const label = (item: ActivityCustomer) =>
    item.displayName ??
    t(item.clientId ? "clientLabel" : "accountLabel", {
      id: shorten(item.clientId ?? item.accountId),
    })

  if (customer) {
    const id = customer.clientId ?? customer.accountId ?? customer.tenantId

    return (
      <div className="activity-panel">
        <SiteButton variant="ghost" onClick={() => setCustomer(null)}>
          <ArrowLeft
            size={16}
            className="site-directional-icon"
            aria-hidden="true"
          />
          {t("backToCustomers")}
        </SiteButton>
        <div className="activity-customer-heading">
          <Users size={25} />
          <div>
            <h2>{label(customer)}</h2>
            <code dir="ltr">{id}</code>
          </div>
          <Badge>{t(customer.actorClass)}</Badge>
        </div>
        <p className="activity-muted">{t("identityNote")}</p>
        <CustomerGames context={context} customer={customer} />
        <ActivityEvents
          context={{
            ...context,
            filters: {
              ...context.filters,
              tenantId: customer.tenantId,
              q: undefined,
            },
          }}
          select={select}
          path={`customers/${encodeURIComponent(id)}/timeline`}
          extra={{ subject: customer.clientId ? "client" : "account" }}
        />
      </div>
    )
  }

  if (query.isPending) {
    return <StatusState kind="loading" title={t("loading")} />
  }

  if (query.isError) {
    return <Failure error={query.error} retry={() => void query.refetch()} />
  }

  const { nextCursor } = query.data

  if (!query.data.items.length) {
    return (
      <>
        <StatusState
          kind="empty"
          title={t("noCustomers")}
          description={t("noEventsDetail")}
        />
        {query.data.searchTruncated && (
          <p className="activity-message" role="status">
            {t("customerSearchTruncated")}
          </p>
        )}
      </>
    )
  }

  return (
    <div className="activity-panel">
      {query.data.searchTruncated && (
        <p className="activity-message" role="status">
          {t("customerSearchTruncated")}
        </p>
      )}
      <div className="activity-customers">
        {query.data.items.map((item, index) => (
          <Card
            key={`${item.tenantId}:${item.clientId}:${item.accountId}:${item.actorClass}:${index}`}
            className="activity-customer"
          >
            <div className="activity-customer-heading">
              <div className="activity-customer-avatar">
                <Users size={20} />
              </div>
              <div>
                <h3>{label(item)}</h3>
                <code dir="ltr">
                  {shorten(item.clientId ?? item.accountId)}
                </code>
              </div>
              <Badge>{t(item.actorClass)}</Badge>
            </div>
            <dl>
              <div>
                <dt>{t("events")}</dt>
                <dd>{number(item.events, locale, "—")}</dd>
              </div>
              <div>
                <dt>{t("sessions")}</dt>
                <dd>{number(item.sessions, locale, "—")}</dd>
              </div>
              <div>
                <dt>{t("games")}</dt>
                <dd>{number(item.gameIds.length, locale, "—")}</dd>
              </div>
            </dl>
            <p>
              {t("firstSeen")}:{" "}
              {activityDate(item.firstSeenAt, context.filters.timezone, locale)}
            </p>
            <p>
              {t("lastSeen")}:{" "}
              {activityDate(item.lastSeenAt, context.filters.timezone, locale)}
            </p>
            <p>
              {item.countryCodes.length
                ? `${t("countryEstimate")}: ${item.countryCodes.join(", ")}`
                : t("noCountries")}
            </p>
            <SiteButton variant="secondary" onClick={() => setCustomer(item)}>
              {t("timeline")}
              <ArrowRight
                size={15}
                className="site-directional-icon"
                aria-hidden="true"
              />
            </SiteButton>
          </Card>
        ))}
      </div>
      <div className="activity-pagination">
        <span>{t("page", { page: cursors.length })}</span>
        <div>
          <SiteButton
            variant="secondary"
            disabled={cursors.length === 1}
            onClick={() => setCursors((previous) => previous.slice(0, -1))}
          >
            {t("previous")}
          </SiteButton>
          <SiteButton
            variant="secondary"
            disabled={!nextCursor}
            onClick={() => {
              if (!nextCursor) {
                return
              }

              setCursors((previous) => [...previous, nextCursor])
            }}
          >
            {t("next")}
          </SiteButton>
        </div>
      </div>
    </div>
  )
}

function Funnel({ context }: { context: QueryContext }) {
  const { t, locale } = useActivityText()
  const [unit, setUnit] = useState("account"),
    [hours, setHours] = useState("24")
  const query = useActivityData<ActivityFunnel>("funnel", context, {
    extra: {
      unit,
      windowHours: hours,
    },
  })

  const renderFunnel = () => {
    if (query.isPending) {
      return <StatusState kind="loading" title={t("loading")} />
    }

    if (query.isError) {
      return <Failure error={query.error} retry={() => void query.refetch()} />
    }

    return (
      <>
        <Card className="activity-funnel">
          <ol>
            {query.data.stages.map((stage, index) => (
              <li key={stage.name}>
                <div className="activity-funnel-step">
                  <span>{index + 1}</span>
                  <div>
                    <h3>
                      {stage.eventNames
                        .map((name) => activityEventLabel(name, locale))
                        .join(" / ")}
                    </h3>
                    <small>
                      {stage.conversionFromPrevious === null
                        ? t("conversionUnknown")
                        : `${t("conversion")}: ${new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(stage.conversionFromPrevious)} · ${t("dropoff")}: ${number(stage.dropoffFromPrevious, locale, "—")}`}
                    </small>
                  </div>
                  <strong>{number(stage.uniqueActors, locale, "—")}</strong>
                </div>
                <div className="activity-funnel-track">
                  <span
                    style={{
                      inlineSize: `${query.data.stages[0]?.uniqueActors ? (100 * stage.uniqueActors) / query.data.stages[0].uniqueActors : 0}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ol>
          {query.data.stages.every((stage) => stage.uniqueActors === 0) && (
            <p>{t("funnelNoData")}</p>
          )}
        </Card>
        <p className="activity-muted">{t("funnelNote")}</p>
        <details className="activity-coverage">
          <summary>
            <Info size={16} aria-hidden="true" />
            {t("details")}
          </summary>
          <p>{query.data.definition}</p>
        </details>
        <Coverage
          coverage={query.data.coverage}
          timezone={context.filters.timezone}
        />
      </>
    )
  }

  return (
    <div className="activity-panel">
      <div className="activity-funnel-controls">
        <Select
          label={t("unit")}
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
        >
          <option value="account">{t("accounts")}</option>
          <option value="session">{t("sessionUnit")}</option>
        </Select>
        <Select
          label={t("window")}
          value={hours}
          onChange={(e) => setHours(e.target.value)}
        >
          {[1, 24, 72, 168].map((count) => (
            <option key={count} value={count}>
              {t("hours", { count })}
            </option>
          ))}
        </Select>
      </div>
      {renderFunnel()}
    </div>
  )
}

function healthStatusKey(
  status: ActivityHealth["status"],
):
  | Exclude<ActivityHealth["status"], "unavailable" | "disabled">
  | "unavailableStatus"
  | "disabledStatus" {
  if (status === "unavailable") {
    return "unavailableStatus"
  }

  if (status === "disabled") {
    return "disabledStatus"
  }

  return status
}

function Health({
  context,
  platform,
  select,
}: {
  context: QueryContext
  platform: boolean
  select: (event: ActivityEvent) => void
}) {
  const { t, locale } = useActivityText()
  const [errorType, setErrorType] = useState<ActivityEventName>("error.server")
  const query = useQuery({
    queryKey: [
      ...siteKey(context.accountId, "activity", "health"),
      activityQuery(context.filters),
    ],
    queryFn: ({ signal }) =>
      siteRequest<ActivityHealth>(activityUrl("health", context.filters), {
        signal,
      }),
    enabled: platform,
    retry: false,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  })
  const milliseconds = (value: number | null) =>
    value === null
      ? t("unknownCount")
      : `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)} ms`
  const { data } = query

  const renderHealth = () => {
    if (!platform) {
      return <p className="activity-message">{t("healthScope")}</p>
    }

    if (query.isPending) {
      return <StatusState kind="loading" title={t("loading")} />
    }

    if (query.isError) {
      return <Failure error={query.error} retry={() => void query.refetch()} />
    }

    return (
      data && (
        <>
          <div className="activity-health-heading">
            <Badge
              live
              tone={data.status === "healthy" ? "success" : "warning"}
            >
              <Activity size={16} />
              {t(healthStatusKey(data.status))}
            </Badge>
            <span>
              {t("lastUpdated", {
                time: activityDate(
                  data.generatedAt,
                  context.filters.timezone,
                  locale,
                ),
              })}
            </span>
          </div>
          <div className="activity-health-metrics">
            {(
              [
                ["ingestLag", milliseconds(data.ingestLagMs)],
                ["queue", number(data.queueDepth, locale, "—")],
                ["dropped", number(data.droppedEvents, locale, "—")],
                ["rejected", number(data.rejectedEvents, locale, "—")],
                ["duplicates", number(data.duplicateEvents, locale, "—")],
                [
                  "storage",
                  data.storageBytes === null
                    ? t("unknownCount")
                    : `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(data.storageBytes / 1_048_576)} MB`,
                ],
              ] as const
            ).map(([label, value]) => (
              <Card className="activity-small-metric" key={label}>
                <span>{t(label)}</span>
                <strong>{value}</strong>
              </Card>
            ))}
          </div>
          <div className="activity-overview-bottom">
            <Card>
              <h2>{t("latency")}</h2>
              <div className="activity-latency">
                {(["p50", "p95", "p99"] as const).map((key) => (
                  <div key={key}>
                    <span>{key.toUpperCase()}</span>
                    <strong>{milliseconds(data.latency[key])}</strong>
                  </div>
                ))}
              </div>
              <p className="activity-muted">
                {data.latency.count
                  ? t("samples", { count: data.latency.count })
                  : t("noLatency")}
              </p>
            </Card>
            <Card>
              <h2>{t("alerts")}</h2>
              {data.alerts.length ? (
                <ul className="activity-alerts">
                  {data.alerts.map((alert, index) => (
                    <li key={`${alert.code}:${index}`}>
                      <TriangleAlert size={18} />
                      <div>
                        <strong>{alert.code.replaceAll("_", " ")}</strong>
                        {alert.since && (
                          <small>
                            {activityDate(
                              alert.since,
                              context.filters.timezone,
                              locale,
                            )}
                          </small>
                        )}
                      </div>
                      <Badge
                        tone={
                          alert.severity === "critical" ? "danger" : "warning"
                        }
                      >
                        {alert.severity}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="activity-muted">
                  <CircleCheck size={16} /> {t("noAlerts")}
                </p>
              )}
            </Card>
          </div>
          {data.errors.length > 0 && (
            <Card className="activity-table-card">
              <Table caption={t("errors")}>
                <TableHead>
                  <TableRow>
                    <TableHeader>{t("reason")}</TableHeader>
                    <TableHeader>{t("count")}</TableHeader>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.errors.map((error) => (
                    <TableRow key={error.code}>
                      <TableCell>{error.code.replaceAll("_", " ")}</TableCell>
                      <TableCell>{number(error.count, locale, "—")}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
          <p className="activity-muted">
            {t("noUptime")}
            {data.lastPersistedAt &&
              ` ${t("lastPersisted", { time: activityDate(data.lastPersistedAt, context.filters.timezone, locale) })}`}
          </p>
        </>
      )
    )
  }

  return (
    <div className="activity-panel">
      {renderHealth()}
      <div className="activity-error-filter">
        <h2>{t("errors")}</h2>
        <Select
          label={t("event")}
          value={errorType}
          onChange={(e) => setErrorType(e.target.value as ActivityEventName)}
        >
          {(
            [
              "error.server",
              "error.client",
              "editor.error",
              "phone.failed",
              "checkout.failed",
            ] as const
          ).map((name) => (
            <option value={name} key={name}>
              {activityEventLabel(name, locale)}
            </option>
          ))}
        </Select>
      </div>
      <ActivityEvents
        key={errorType}
        context={{
          ...context,
          filters: { ...context.filters, name: errorType },
        }}
        select={select}
      />
    </div>
  )
}
