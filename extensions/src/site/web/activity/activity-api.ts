import { getToken } from "@razzia/web/lib/session"
import type {
  ActivityEvent,
  ActivityFilters,
  ActivityStreamMessage,
} from "@razzia/common/types/activity"
import { SiteApiError, siteKey, siteRequest } from "../../adapters/client"
import { useQuery } from "@tanstack/react-query"

export interface ActivityCapabilities {
  enabled: boolean
  environment: "production" | "staging" | "development" | "test"
  schemaVersion: 1
  role: "activity_admin"
  scope: "platform" | "tenant"
  tenantIds: string[]
  browserTracking: "consent_required" | "disabled"
  maximumExportRows: number
}

export function useActivityAccess(accountId: string) {
  return useQuery({
    queryKey: siteKey(accountId, "activity", "capabilities"),
    queryFn: ({ signal }) =>
      siteRequest<ActivityCapabilities>("/api/activity/capabilities", {
        signal,
      }),
    retry: false,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })
}

export function activityQuery(
  filters: ActivityFilters,
  extra: Record<string, string | undefined> = {},
) {
  const query = new URLSearchParams()
  const values: Record<string, string | number | undefined> = {
    ...filters,
    ...extra,
  }
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") {
      query.set(key, String(value))
    }
  }

  return query.toString()
}

export function activityUrl(
  path: string,
  filters: ActivityFilters,
  extra: Record<string, string | undefined> = {},
) {
  return `/api/activity/${path}?${activityQuery(filters, extra)}`
}

export async function rawActivityRequest(
  path: string,
  options: RequestInit = {},
) {
  if (!path.startsWith("/api/activity/")) {
    throw new Error("Invalid activity path")
  }

  const headers = new Headers(options.headers)
  const token = getToken()

  if (token) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  const response = await fetch(path, {
    ...options,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  })

  if (!response.ok) {
    throw new SiteApiError(response.status, "activity-request-failed")
  }

  return response
}

export function mergeActivityEvents(
  current: readonly ActivityEvent[],
  incoming: readonly ActivityEvent[],
  limit = 200,
): ActivityEvent[] {
  const records = new Map<string, ActivityEvent>()
  for (const event of [...current, ...incoming]) {
    records.set(event.eventId, event)
  }

  return [...records.values()]
    .sort((a, b) => b.sequence - a.sequence)
    .slice(0, limit)
}

export function activityChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
): AsyncIterable<Uint8Array, undefined, undefined> {
  return {
    [Symbol.asyncIterator]() {
      return {
        async next(): Promise<IteratorResult<Uint8Array, undefined>> {
          if (signal.aborted) {
            return { done: true, value: undefined }
          }

          const chunk = await reader.read()

          if (chunk.done) {
            return { done: true, value: undefined }
          }

          return { done: false, value: chunk.value }
        },
      }
    },
  }
}

/** Parse standard SSE frames. A caller preserves the unfinished remainder. */
export function activityFrames(buffer: string): {
  messages: ActivityStreamMessage[]
  remainder: string
} {
  const frames = buffer.split(/\r?\n\r?\n/u)
  const remainder = frames.pop() ?? ""
  const messages: ActivityStreamMessage[] = []
  for (const frame of frames) {
    const data = frame
      .split(/\r?\n/u)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n")

    if (!data) {
      continue
    }

    try {
      const item = JSON.parse(data) as ActivityStreamMessage

      if (
        ["event", "heartbeat", "reset"].includes(item.type) &&
        /^\d+$/u.test(item.cursor) &&
        typeof item.generatedAt === "string"
      ) {
        messages.push(item)
      }
    } catch {
      /* Ignore an incomplete/invalid server frame; never render raw text. */
    }
  }

  return { messages, remainder: remainder.length > 65_536 ? "" : remainder }
}

export function dateInZone(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date)
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? ""

  return `${part("year")}-${part("month")}-${part("day")}`
}

/** Midnight of a displayed calendar date, including a DST offset change. */
export function calendarDateUtc(
  value: string,
  timezone: string,
  nextDay = false,
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    throw new Error("Invalid date")
  }

  const [year, month, day] = value.split("-").map(Number)
  const target = Date.UTC(year, month - 1, day + (nextDay ? 1 : 0))
  const checked = new Date(Date.UTC(year, month - 1, day))

  if (checked.toISOString().slice(0, 10) !== value) {
    throw new Error("Invalid date")
  }

  let candidate = target
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
  for (let i = 0; i < 4; i += 1) {
    const parts = formatter.formatToParts(new Date(candidate))
    const read = (key: string) =>
      Number(parts.find((part) => part.type === key)?.value)
    const displayed = Date.UTC(
      read("year"),
      read("month") - 1,
      read("day"),
      read("hour"),
      read("minute"),
      read("second"),
    )
    const correction = target - displayed

    if (!correction) {
      break
    }

    candidate += correction
  }

  return new Date(candidate - (nextDay ? 1 : 0)).toISOString()
}

export function currencyAmount(
  amountMinor: number,
  currency: string,
  locale: string,
) {
  try {
    const formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
    })
    const decimals = formatter.resolvedOptions().maximumFractionDigits ?? 2

    return formatter.format(amountMinor / 10 ** decimals)
  } catch {
    return `${currency} ${amountMinor} minor units`
  }
}

export function activityDate(
  value: string | null,
  timezone: string,
  locale: string,
) {
  if (!value) {
    return "—"
  }

  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(value))
  } catch {
    return "—"
  }
}
