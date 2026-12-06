import { inviteCodeValidator } from "@razzia/common/validators/auth"
import { shouldShowLobbyPin } from "../../core/studio-timeline-schema"

export type JoinRole = "manager" | "player" | "spectator"

export interface RoomJoinInput {
  origin: string
  inviteCode?: unknown
  role: JoinRole
  locked?: boolean
  directory?: unknown
  connectedCount?: number
  rosterCount?: number
}

export interface RoomJoin {
  role: JoinRole
  lockState: "checking" | "locked" | "open"
  pending: boolean
  locked: boolean
  pin?: string
  displayPin: string
  webUrl: string
  host: string
  joinUrl?: string
  qrUrl?: string
  dialNumber?: string
  showWeb: boolean
  showPhone: boolean
  showPin: boolean
  pinRequired?: boolean
  showQr: boolean
  primary: "phone" | "web"
  connectedCount?: number
  rosterCount?: number
}

export const validRoomPin = (value: unknown) => {
  const parsed = inviteCodeValidator.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

const count = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined

export function formatLobbyDialNumber(number: string) {
  return number
    .replace(/^(\+972)([57]\d|[23489])(\d{3})(\d{4})$/u, "$1 $2 $3 $4")
    .replace(/^(\+44)(3\d{2})(\d{3})(\d{4})$/u, "$1 $2 $3 $4")
    .replace(/^(\+44)(2\d)(\d{4})(\d{4})$/u, "$1 $2 $3 $4")
    .replace(/^(\+44)(7\d{3})(\d{6})$/u, "$1 $2 $3")
    .replace(/^(\+44)(1\d{3})(\d{6})$/u, "$1 $2 $3")
}

/** Format only explicit public dial-in numbers, never private roster contacts. */
export function displayLobbyDialNumbers(directory?: {
  dialNumber?: unknown
  dialNumbers?: unknown
}): string | undefined {
  const regional = directory?.dialNumbers
  const numbers = regional && typeof regional === "object" && !Array.isArray(regional)
    ? ["il", "uk"].flatMap((country) => {
        const value = (regional as Record<string, unknown>)[country]
        return typeof value === "string" && /^[+0-9 ()-]{5,32}$/u.test(value)
          ? [formatLobbyDialNumber(value.trim())]
          : []
      })
    : []
  if (numbers.length) return [...new Set(numbers)].join(" / ")
  const raw = typeof directory?.dialNumber === "string" ? directory.dialNumber.trim() : ""
  return raw && raw.length <= 100 ? formatLobbyDialNumber(raw) : undefined
}

/** Whitelist presentation fields. Participant contact fields are never inspected. */
export function resolveRoomJoin(input: RoomJoinInput): RoomJoin {
  const pin = validRoomPin(input.inviteCode)
  let webUrl = "",
    host = "",
    joinUrl: string | undefined = undefined

  try {
    const url = new URL("/game", input.origin)

    if (url.protocol === "https:" || url.protocol === "http:") {
      webUrl = url.href
      host = `${url.host}${url.pathname}`

      if (pin) {
        url.searchParams.set("pin", pin)
        joinUrl = url.href
      }
    }
  } catch {
    /* No URL or QR is fabricated before the browser origin is known. */
  }

  const pending = !pin || !webUrl || input.locked === undefined
  const locked = pending || input.locked === true
  let lockState: RoomJoin["lockState"] = "open"

  if (pending) {
    lockState = "checking"
  } else if (locked) {
    lockState = "locked"
  }

  let displayPin = "—"

  if (pin && !pending) {
    displayPin = locked ? Array.from(pin, () => "#").join("") : pin
  }

  const directory =
    input.directory && typeof input.directory === "object"
      ? (input.directory as {
          dialNumber?: unknown
          dialNumbers?: unknown
          joinMode?: unknown
          joinPrimary?: unknown
          showPin?: unknown
          pinRequired?: unknown
          showQr?: unknown
        })
      : undefined
  const dialNumber = directory?.joinMode !== "web-only"
    ? displayLobbyDialNumbers(directory)
    : undefined
  const mode = directory?.joinMode
  const showWeb = mode === "web-only" || mode === "both" || mode === "standard"
  const showPhone = !showWeb || mode === "both" || Boolean(dialNumber)
  const pinRequired = showPhone && directory?.pinRequired === true
  const showPin = shouldShowLobbyPin({ showPin: directory?.showPin, pinRequired })
  const showQr = showWeb && directory?.showQr !== false
  const primary =
    showPhone && (!showWeb || directory?.joinPrimary !== "web")
      ? "phone"
      : "web"

  return {
    role: input.role,
    lockState,
    pending,
    locked,
    pin: pending ? undefined : pin,
    displayPin,
    webUrl,
    host,
    joinUrl: locked || !showWeb ? undefined : joinUrl,
    qrUrl: locked || !showQr ? undefined : joinUrl,
    ...(dialNumber ? { dialNumber } : {}),
    showWeb,
    showPhone,
    showPin,
    ...(pinRequired ? { pinRequired: true } : {}),
    showQr,
    primary,
    connectedCount: count(input.connectedCount),
    ...(input.role === "manager"
      ? { rosterCount: count(input.rosterCount) }
      : {}),
  }
}
