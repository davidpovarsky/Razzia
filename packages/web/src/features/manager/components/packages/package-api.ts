import {
  PACKAGE_CONTENT_LABELS_QUERY,
  PACKAGE_CONTENT_LABELS_VERSION,
  parsePackageContentLabels,
  type PackageContentLabel,
} from "@razzia/extensions/core"
import { ensureSession } from "@razzia/web/lib/session"

export interface PackageReceipt {
  uploadId: string
  sourceDigest: string
  phase: string
  revision: number
  buildDigest: string | null
  reviewed: boolean
  manifest: {
    id: string
    version: string
    displayName: string
    author: string
    contents: Array<{
      id: string
      kind: string
      path: string
      demo: boolean
      themeRef?: string
    }>
  }
  contentLabels?: PackageContentLabel[]
  code: boolean
  type: string
  assetCount: number
  totalBytes: number
  installedGames: string[]
}

export class PackageRequestError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function packageRequest(path: string, options: RequestInit = {}) {
  const { token } = await ensureSession()
  const headers = new Headers(options.headers)
  headers.set("Authorization", `Bearer ${token}`)
  const workspace = new URLSearchParams(window.location.search).get(
    "packageWorkspace",
  )

  if (workspace) {
    headers.set("X-Tadazz-Workspace", workspace)
  }

  const response = await fetch(`/api/packages${path}`, {
    ...options,
    headers,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([
      ...(options.signal ? [options.signal] : []),
      AbortSignal.timeout(30_000),
    ]),
  })

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string }
    throw new PackageRequestError(
      response.status,
      body.error ?? `PACKAGE_HTTP_${response.status}`,
    )
  }

  return response
}

export async function packageJson<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  return (await packageRequest(path, options)).json() as Promise<T>
}

/** Opt in per request; old servers may still return the exact legacy receipt. */
export function withPackageContentLabels(path: string): string {
  const url = new URL(path, "https://package.tadazz.invalid")
  url.searchParams.set(
    PACKAGE_CONTENT_LABELS_QUERY,
    PACKAGE_CONTENT_LABELS_VERSION,
  )

  return url.pathname + url.search
}

export async function packageReceiptJson(
  path: string,
  options?: RequestInit,
): Promise<PackageReceipt> {
  const receipt = await packageJson<PackageReceipt>(
    withPackageContentLabels(path),
    options,
  )
  const contentLabels = parsePackageContentLabels(
    receipt.contentLabels,
    receipt.manifest.contents,
  )

  return contentLabels === undefined ? receipt : { ...receipt, contentLabels }
}
