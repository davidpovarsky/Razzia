import type { PhoneActivitySignal } from "@razzia/extensions/server"
import type { ActivityEventInput } from "@razzia/common/types/activity"
import type { ActivityContext } from "./activity-instrumentation"
import { activityPseudonym } from "./activity-privacy"
import { recordActivity } from "./activity-runtime"

type PhoneProvider = "yemot" | "bms" | "twilio" | "sip" | "unknown"
type PhoneLine = Pick<PhoneObservation, "lineId" | "provider" | "language">
const callLines = new Map<string, { at: number; line: PhoneLine }>()

export function rememberPhoneLine(callId: string, line: PhoneLine) {
  const key = activityPseudonym("call", callId)

  if (!key) {
    return
  }

  if (callLines.size >= 10_000) {
    const oldest = callLines.keys().next().value

    if (oldest) {
      callLines.delete(oldest)
    }
  }

  const previous = callLines.get(key)
  const prior =
    previous && Date.now() - previous.at < 4 * 3_600_000
      ? previous.line
      : undefined
  callLines.set(key, {
    at: Date.now(),
    line: {
      lineId: line.lineId ?? prior?.lineId,
      provider:
        line.provider && line.provider !== "unknown"
          ? line.provider
          : (prior?.provider ?? "unknown"),
      language:
        line.language && line.language !== "unknown"
          ? line.language
          : (prior?.language ?? "unknown"),
    },
  })
}

export interface PhoneObservation {
  name:
    | PhoneActivitySignal["name"]
    | "phone.inbound"
    | "phone.room.verified"
    | "phone.playback"
  callId: string
  reasonCode?: string
  durationMs?: number
  latencyMs?: number
  provider?: PhoneProvider
  lineId?: string
  language?: "en" | "he" | "unknown"
  asset?: "greeting" | "join_music" | "question" | "other"
  verification?: "requested" | "provider_confirmed" | "failed" | "unknown"
  occurrence?: string
}

// All call identifiers, including pre-hashed gateway IDs, cross a keyed boundary.
// Unknown call metadata stays unknown; an audio request is never proof of playback.
export function recordPhoneActivity(
  context: ActivityContext,
  event: PhoneObservation,
) {
  const callId = activityPseudonym("call", event.callId)

  if (!callId) {
    return undefined
  }

  const { name, reasonCode, durationMs, latencyMs, asset, verification } = event
  const remembered = callLines.get(callId)
  const line =
    remembered && Date.now() - remembered.at < 4 * 3_600_000
      ? remembered.line
      : undefined
  const lineId = event.lineId ?? line?.lineId
  const metadata: ActivityEventInput["metadata"] = {
    provider:
      event.provider && event.provider !== "unknown"
        ? event.provider
        : (line?.provider ?? "unknown"),
    language:
      event.language && event.language !== "unknown"
        ? event.language
        : (line?.language ?? "unknown"),
    callId,
    ...(lineId && /^[A-Za-z0-9_:-]{1,128}$/u.test(lineId) ? { lineId } : {}),
    ...(reasonCode ? { reasonCode } : {}),
    ...(durationMs === undefined ? {} : { durationMs }),
    ...(latencyMs === undefined ? {} : { latencyMs }),
    ...(name === "phone.playback"
      ? { asset: asset ?? "other", verification: verification ?? "unknown" }
      : {}),
  }
  const occurrence = event.occurrence
    ? activityPseudonym("request", `phone:${event.occurrence}`)?.slice(0, 12)
    : undefined
  const inbound =
    name === "phone.inbound"
      ? activityPseudonym("request", `phone-inbound:${callId}`)
      : null

  let outcome: ActivityEventInput["outcome"] = "success"

  if (name === "phone.playback" || name === "phone.inbound") {
    outcome = "observed"
  }

  if (name === "phone.failed" || verification === "failed") {
    outcome = "failure"
  }

  return recordActivity({
    ...context,
    name,
    source: "server",
    evidence: "server_confirmed",
    // Store occurrence keys are tenant-scoped; inbound may arrive before room
    // resolution. A keyed deterministic UUID gives that call one global event.
    ...(inbound
      ? {
          eventId: `${inbound.slice(0, 8)}-${inbound.slice(8, 12)}-5${inbound.slice(13, 16)}-8${inbound.slice(17, 20)}-${inbound.slice(20, 32)}`,
        }
      : {}),
    outcome,
    dedupKey: `phone:${callId}:${name.slice(6)}:${name === "phone.inbound" ? "call" : (context.roomId ?? "none")}${occurrence ? `:${occurrence}` : ""}`,
    metadata,
  })
}

// Alias rules are private server configuration; public phone numbers are never
// copied into the event store and no country is guessed from caller identity.
export function phoneLineMetadata(
  dialedNumber: string | undefined,
): Pick<PhoneObservation, "lineId" | "provider" | "language"> {
  if (!dialedNumber) {
    return { provider: "unknown", language: "unknown" }
  }

  try {
    const rows = JSON.parse(
      process.env.TADAZZ_ACTIVITY_PHONE_LINES ?? "{}",
    ) as Record<string, unknown>
    const row = rows[dialedNumber.replace(/\D/gu, "")] as
      { lineId?: unknown; provider?: unknown; language?: unknown } | undefined

    if (
      !row ||
      typeof row.lineId !== "string" ||
      !/^[A-Za-z][A-Za-z0-9_:-]{0,63}$/u.test(row.lineId)
    ) {
      return { provider: "unknown", language: "unknown" }
    }

    const provider = ["yemot", "bms", "twilio", "sip"].includes(
      String(row.provider),
    )
      ? (row.provider as PhoneProvider)
      : "unknown"
    const language =
      row.language === "en" || row.language === "he" ? row.language : "unknown"

    return { lineId: row.lineId, provider, language }
  } catch {
    return { provider: "unknown", language: "unknown" }
  }
}
