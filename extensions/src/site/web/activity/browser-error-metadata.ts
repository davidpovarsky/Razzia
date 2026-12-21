import type { ActivityMetadata } from "@razzia/common/types/activity"
import type { ActivityPageKey } from "./browser-telemetry"
import type { PreviewUnavailableReason } from "../../components/game-preview/contracts"

export type PreviewKind = "owned" | "demo"

export type PreviewFailureStage =
  "open" | "admission" | "mount" | "snapshot" | "interaction" | "cleanup"

/** Never copy error messages, stacks, URLs, filenames, IDs or other raw values. */
const exceptionKinds = new Map([
  ["Error", "error"],
  ["TypeError", "type_error"],
  ["ReferenceError", "reference_error"],
  ["RangeError", "range_error"],
  ["SyntaxError", "syntax_error"],
  ["AbortError", "abort"],
  ["NotAllowedError", "not_allowed"],
  ["NotSupportedError", "not_supported"],
  ["NetworkError", "network"],
  ["TimeoutError", "timeout"],
  ["InvalidStateError", "invalid_state"],
  ["QuotaExceededError", "quota"],
])

export function browserExceptionKind(value: unknown): string {
  try {
    if (typeof value !== "object" || value === null) {
      return "unknown"
    }

    const { name } = value as { name?: unknown }

    return typeof name === "string"
      ? (exceptionKinds.get(name) ?? "unknown")
      : "unknown"
  } catch {
    return "unknown"
  }
}

function reasonFor(kind: string): string {
  switch (kind) {
    case "abort":
      return "cancelled"

    case "not_allowed":
      return "forbidden"

    case "not_supported":
      return "unsupported"

    case "network":
      return "network"

    case "timeout":
      return "timeout"

    default:
      return "unknown"
  }
}

// The current ready preview is context, not proof that it caused a global error.
let activePreview: { kind: PreviewKind } | undefined = undefined

export function bindActivePreviewErrorContext(kind: PreviewKind): () => void {
  const scope = { kind }
  activePreview = scope

  return () => {
    if (activePreview === scope) {
      activePreview = undefined
    }
  }
}

export function browserErrorMetadata(
  pageKey: ActivityPageKey,
  event: Event,
): ActivityMetadata {
  const rejection = event.type === "unhandledrejection"
  let value: unknown = undefined

  try {
    value = rejection
      ? (event as PromiseRejectionEvent).reason
      : (event as ErrorEvent).error
  } catch {
    value = undefined
  }

  const exceptionKind = browserExceptionKind(value)

  return {
    reasonCode: reasonFor(exceptionKind),
    pageKey,
    component: pageKey === "editor" || pageKey === "game" ? pageKey : "unknown",
    errorKind: rejection ? "promise_rejection" : "javascript_error",
    exceptionKind,
    ...(activePreview
      ? { previewKind: activePreview.kind, previewStage: "active" }
      : {}),
  }
}

export function previewFailureMetadata({
  pageKey,
  previewKind,
  previewStage,
  value,
  previewReason,
}: {
  pageKey: ActivityPageKey
  previewKind: PreviewKind
  previewStage: PreviewFailureStage
  value?: unknown
  previewReason?: PreviewUnavailableReason
}): ActivityMetadata {
  const exceptionKind = browserExceptionKind(value)

  return {
    pageKey,
    component: "preview",
    reasonCode: reasonFor(exceptionKind),
    errorKind: "preview_failure",
    exceptionKind,
    previewKind,
    previewStage,
    ...(previewReason ? { previewReason } : {}),
  }
}
