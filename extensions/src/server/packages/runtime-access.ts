/* oxlint-disable eslint/max-params -- Capabilities explicitly bind authority, principal, upload and domain-separated signing secret. */
/* oxlint-disable typescript/no-non-null-assertion -- A cache key is evicted only after the nonempty size guard. */
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { packageSha } from "./archive"
import { sandboxAnswerTypography } from "./sandbox-answer-typography"
import { PackageError, type PackageStore } from "./store"
import type { ThemePrincipal } from "../show-themes/review"
type RuntimeBundle = Partial<
  Record<string, { js: string; css: string; assets: Record<string, string> }>
>
const bundles = new Map<string, RuntimeBundle>()

/** Short-lived read-only show-content capability. Never an account/session token. */
export function issueRuntimeAccess(
  store: PackageStore,
  p: ThemePrincipal,
  upload: string,
  secret: string,
  themeId?: string,
) {
  const row = store.own(p, upload)

  if (!["preview-ready", "installed"].includes(row.phase) || !row.build) {
    throw new PackageError("PACKAGE_RUNTIME_NOT_READY", 409)
  }

  const claim = {
    tenant: row.tenant,
    upload,
    source: row.source,
    build: row.build,
    scope: themeId === undefined ? "package-preview" : "theme",
    ...(themeId === undefined ? {} : { theme: themeId }),
    exp: Date.now() + 300_000,
  }
  const payload = Buffer.from(JSON.stringify(claim)).toString("base64url")

  return `${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`
}

/** The MCP bridge gets only the same selected compiled theme, with explicitly bound ancestors. */
export function issueMcpRuntimeAccess(
  store: PackageStore,
  p: ThemePrincipal,
  upload: string,
  secret: string,
  themeId: string,
  ancestors: readonly string[],
) {
  if (
    !ancestors.length ||
    ancestors.length > 4 ||
    ancestors.some((value) => {
      try {
        const u = new URL(value)

        return (
          u.protocol !== "https:" || u.origin !== value || value.includes("*")
        )
      } catch {
        return true
      }
    })
  ) {
    throw new PackageError("PACKAGE_CAPABILITY", 403)
  }

  const ordinary = issueRuntimeAccess(store, p, upload, secret, themeId)
  const claim = JSON.parse(
    Buffer.from(ordinary.split(".")[0], "base64url").toString("utf8"),
  ) as Record<string, unknown>
  const payload = Buffer.from(
    JSON.stringify({ ...claim, scope: "mcp-theme", ancestors }),
  ).toString("base64url")

  return `${payload}.${createHmac("sha256", secret)
    .update(payload)
    .digest("base64url")}`
}

export function readRuntimeAccess(
  store: PackageStore,
  token: string,
  secret: string,
  allowedMcpAncestors?: readonly string[],
) {
  if (token.length > 2000) {
    throw new PackageError("PACKAGE_CAPABILITY", 403)
  }

  const parts = token.split(".")
  const payload = parts.at(0) ?? ""
  const signature = parts.at(1) ?? ""
  const extra = parts.at(2)
  const expected = createHmac("sha256", secret).update(payload).digest()
  const got = Buffer.from(signature, "base64url")

  if (
    extra ||
    got.length !== expected.length ||
    !timingSafeEqual(got, expected)
  ) {
    throw new PackageError("PACKAGE_CAPABILITY", 403)
  }

  const claim = JSON.parse(Buffer.from(payload, "base64url").toString()) as {
    tenant: string
    upload: string
    source: string
    build: string
    scope?: unknown
    ancestors?: unknown
    theme?: string
    exp: number
  }
  const row = store.own(
    { tenantId: claim.tenant, userId: "scoped-runtime", grants: [] },
    claim.upload,
  )

  if (
    !Number.isFinite(claim.exp) ||
    (claim.scope !== undefined &&
      claim.scope !== "package-preview" &&
      claim.scope !== "theme" &&
      claim.scope !== "mcp-theme") ||
    (claim.scope === "theme" || claim.scope === "mcp-theme"
      ? typeof claim.theme !== "string" || claim.theme.length === 0
      : claim.theme !== undefined) ||
    (claim.scope === "mcp-theme"
      ? !allowedMcpAncestors ||
        JSON.stringify(claim.ancestors) !== JSON.stringify(allowedMcpAncestors)
      : claim.ancestors !== undefined) ||
    claim.exp < Date.now() ||
    claim.exp > Date.now() + 300_000 ||
    row.source !== claim.source ||
    row.build !== claim.build ||
    !["installed", "preview-ready"].includes(row.phase)
  ) {
    throw new PackageError("PACKAGE_CAPABILITY", 403)
  }

  const key = `${store.tenantRoot(row.tenant)}:${row.build}`
  let bundle = bundles.get(key)

  if (!bundle) {
    const bytes = fs.readFileSync(
      path.join(store.tenantRoot(row.tenant), `${row.build}.build.json`),
    )

    if (bytes.length > 8_000_000 || packageSha(bytes) !== row.build) {
      throw new PackageError("PACKAGE_BUILD_DIGEST", 409)
    }

    bundle = JSON.parse(bytes.toString()) as RuntimeBundle

    if (bundles.size >= 8) {
      bundles.delete(bundles.keys().next().value!)
    }

    bundles.set(key, bundle)
  }

  if (claim.scope === "theme" || claim.scope === "mcp-theme") {
    const themeId = claim.theme!
    const theme = Object.hasOwn(bundle, themeId) ? bundle[themeId] : undefined

    if (!theme) {
      throw new PackageError("PACKAGE_CAPABILITY", 403)
    }

    // Keep the complete compiled entry and embedded dependencies of the selected
    // theme. Neither sibling theme entries nor package-preview authority travel
    // with a public render capability.
    return {
      row,
      bundle: { [themeId]: theme },
      scope: "theme" as const,
      ...(claim.scope === "mcp-theme"
        ? { ancestors: [...allowedMcpAncestors!] }
        : {}),
    }
  }

  // Pre-upgrade signed preview tickets expire within five minutes. Preserve
  // them during a rolling deployment; every new issuer writes an explicit scope.
  return { row, bundle, scope: "package-preview" as const }
}

export function sandboxDocument(
  js: string,
  css: string,
  parentOrigin: string,
  ancestors?: readonly string[],
  trustedCaptureJs = "",
) {
  if (
    ancestors?.some((value) => {
      try {
        const u = new URL(value)

        return (
          u.protocol !== "https:" || u.origin !== value || value.includes("*")
        )
      } catch {
        return true
      }
    })
  ) {
    throw new PackageError("PACKAGE_CAPABILITY", 403)
  }

  const allowedParents = ancestors?.length ? ancestors.join(" ") : parentOrigin
  const styleNonce = randomBytes(18).toString("base64url")
  const scriptHash = `sha256-${Buffer.from(packageSha(js), "hex").toString("base64")}`
  const captureHash = trustedCaptureJs
    ? `sha256-${Buffer.from(packageSha(trustedCaptureJs), "hex").toString("base64")}`
    : undefined
  const typographyHash = `sha256-${Buffer.from(packageSha(sandboxAnswerTypography), "hex").toString("base64")}`
  const scriptPolicy = [scriptHash, captureHash, typographyHash]
    .filter(Boolean)
    .map((hash) => `'${hash}'`)
    .join(" ")
  const captureParents = encodeURIComponent(
    JSON.stringify(ancestors?.length ? ancestors : [parentOrigin]),
  )
  const captureMeta = trustedCaptureJs
    ? `<meta name="tadazz-capture-parents" content="${captureParents}">`
    : ""
  const captureScript = trustedCaptureJs
    ? `<script>${trustedCaptureJs}</script>`
    : ""

  const styleHash = `sha256-${Buffer.from(packageSha(css), "hex").toString("base64")}`
  const csp = `default-src 'none'; script-src ${scriptPolicy}; style-src '${styleHash}' 'nonce-${styleNonce}'; style-src-attr 'unsafe-inline'; img-src data:; font-src data:; media-src 'none'; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${allowedParents}; sandbox allow-scripts`

  // Esbuild output uses escaped <; style closing tags are rejected by the builder.
  return {
    csp,
    html: `<!doctype html><html><head><meta charset="utf-8">${captureMeta}<meta name="tadazz-style-nonce" content="${styleNonce}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root"></div>${captureScript}<script>${sandboxAnswerTypography}</script><script>${js}</script></body></html>`,
  }
}
