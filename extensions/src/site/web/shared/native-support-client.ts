import { z } from "zod"
import {
  SUPPORT_NAVIGATION_TARGETS,
  nativeNavigation,
  nativeState,
  readNativeEvents,
  type NativeEvent,
} from "@razzia/extensions/core"
import { getClientId, getRole, getToken } from "@razzia/web/lib/session"
import { SESSION_ROLES } from "@razzia/common/constants"

interface NativeSupportRequestContext {
  signal: AbortSignal
  owner: string
}

interface NativeSupportTurnOptions extends NativeSupportRequestContext {
  body: { gameId: string; locale: "he" | "en"; eventId: string; text: string }
  onEvent: (event: NativeEvent) => void
}

interface NativeTargetOptions extends NativeSupportRequestContext {
  targetId: string
  gameId: string
  locale: "he" | "en"
}

export const nativeSupportOwner = () =>
  getRole() === SESSION_ROLES.MANAGER ? getClientId() : ""

async function request(
  path: string,
  body: object,
  { signal, owner }: NativeSupportRequestContext,
) {
  const token = getToken()

  if (!owner || nativeSupportOwner() !== owner || !token || signal.aborted) {
    throw Error("Sign in required")
  }

  const response = await fetch(`/api/support/${path}`, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
  })

  if (!response.ok || nativeSupportOwner() !== owner || getToken() !== token) {
    throw Error("Support unavailable")
  }

  return { response, token }
}

export async function nativeSupportState(
  gameId: string,
  signal: AbortSignal,
  owner: string,
) {
  const { response, token } = await request(
    "native/v1/state",
    { gameId },
    { signal, owner },
  )
  const data: unknown = await response.json()

  if (
    signal.aborted ||
    nativeSupportOwner() !== owner ||
    getToken() !== token
  ) {
    throw Error("Session changed")
  }

  return nativeState.parse(data)
}

export async function nativeSupportTurn({
  body,
  signal,
  owner,
  onEvent,
}: NativeSupportTurnOptions) {
  const { response, token } = await request("native/v1/turn", body, {
    signal,
    owner,
  })
  for await (const event of readNativeEvents(response)) {
    if (
      signal.aborted ||
      nativeSupportOwner() !== owner ||
      getToken() !== token
    ) {
      throw Error("Session changed")
    }

    onEvent(event)
  }
}

export async function nativeSupportHandoff(
  gameId: string,
  signal: AbortSignal,
  owner: string,
) {
  const { response } = await request(
    "native/v1/handoff",
    { gameId },
    { signal, owner },
  )
  const data: unknown = await response.json()

  return z.object({ ok: z.literal(true), handoff: z.literal(true) }).parse(data)
}

export async function nativeSupportEnd(
  gameId: string,
  signal: AbortSignal,
  owner: string,
) {
  const { response } = await request(
    "native/v1/end",
    { gameId },
    { signal, owner },
  )

  return z
    .object({ ok: z.literal(true), handoff: z.boolean().optional() })
    .parse(await response.json())
}

export async function resolveNativeTarget({
  targetId,
  gameId,
  locale,
  signal,
  owner,
}: NativeTargetOptions) {
  const { response, token } = await request(
    "navigation/v1/resolve",
    { targetId, gameId, locale },
    { signal, owner },
  )
  const resolved = nativeNavigation.parse(await response.json())

  if (
    signal.aborted ||
    nativeSupportOwner() !== owner ||
    getToken() !== token
  ) {
    throw Error("Session changed")
  }

  const registered = SUPPORT_NAVIGATION_TARGETS.find(
    (target) => target.id === targetId,
  )
  const expected = registered?.href.replace(
    "{gameId}",
    encodeURIComponent(gameId),
  )

  if (
    !registered ||
    resolved.targetId !== targetId ||
    resolved.href !== expected ||
    resolved.mode !== registered.mode ||
    resolved.kind !== registered.kind
  ) {
    throw Error("Target unavailable")
  }

  return resolved
}
