import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { ownedMediaPath } from "../../core/owned-media-reference"
import { PackageError } from "./store"

const rejected = () => new PackageError("PACKAGE_CAPABILITY", 403)

export function mcpPreviewAncestors(parentOrigin: string): readonly string[] {
  const origin = new URL(parentOrigin)

  if (
    origin.protocol !== "https:" ||
    origin.origin !== parentOrigin ||
    origin.username ||
    origin.password ||
    origin.hostname.includes("*")
  ) {
    throw rejected()
  }

  const endpoint = `${parentOrigin}/mcp`
  const suffix = createHash("sha256")
    .update(endpoint, "utf8")
    .digest("hex")
    .slice(0, 32)

  return Object.freeze([
    parentOrigin,
    "https://chatgpt.com",
    `https://mcp-endpoint-${suffix}.web-sandbox.oaiusercontent.com`,
    `https://${origin.hostname.replaceAll(
      ".",
      "-",
    )}.web-sandbox.oaiusercontent.com`,
  ])
}

const mediaClaimSchema = z.strictObject({
  v: z.literal(1),
  scope: z.literal("mcp-preview-media"),
  ownerId: z.uuid(),
  parentOrigin: z
    .string()
    .max(2048)
    .refine((value) => {
      try {
        mcpPreviewAncestors(value)

        return true
      } catch {
        return false
      }
    }),
  sourceUrl: z
    .string()
    .max(2048)
    .refine((value) => ownedMediaPath(value) === value),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  bytes: z.number().int().positive().max(100_000_000),
  contentType: z.enum([
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "image/avif",
    "video/mp4",
    "video/webm",
    "audio/mpeg",
    "audio/wav",
    "audio/ogg",
    "audio/mp4",
    "application/json",
  ]),
  exp: z.number().int().positive(),
})

export type McpPreviewMediaClaim = z.infer<typeof mediaClaimSchema>

const sign = (value: string, secret: string) =>
  createHmac("sha256", secret).update(`mcp-preview-media:${value}`).digest()

export function issueMcpPreviewMediaAccess(
  input: Omit<McpPreviewMediaClaim, "v" | "scope" | "exp">,
  secret: string,
  clock: { expiresAt?: number; now?: number } = {},
): string {
  const now = clock.now ?? Date.now()
  const expiresAt = clock.expiresAt ?? now + 300_000

  if (expiresAt <= now || expiresAt > now + 300_000) {
    throw rejected()
  }

  const claim = mediaClaimSchema.parse({
    ...input,
    v: 1,
    scope: "mcp-preview-media",
    exp: expiresAt,
  })
  const payload = Buffer.from(JSON.stringify(claim)).toString("base64url")

  return `${payload}.${sign(payload, secret).toString("base64url")}`
}

export function readMcpPreviewMediaAccess(
  token: string,
  secret: string,
  now = Date.now(),
): McpPreviewMediaClaim {
  if (token.length > 4096) {
    throw rejected()
  }

  const [payload, signature, extra] = token.split(".")

  if (!payload || !signature || extra) {
    throw rejected()
  }

  const expected = sign(payload, secret),
    actual = Buffer.from(signature, "base64url")

  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw rejected()
  }

  let parsed: unknown = undefined

  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
  } catch {
    throw rejected()
  }

  const claim = mediaClaimSchema.safeParse(parsed)

  if (
    !claim.success ||
    claim.data.exp <= now ||
    claim.data.exp > now + 300_000
  ) {
    throw rejected()
  }

  return claim.data
}

export function assertMcpPreviewMediaBytes(
  claim: Pick<McpPreviewMediaClaim, "sha256" | "bytes">,
  bytes: Uint8Array,
): void {
  if (
    bytes.byteLength !== claim.bytes ||
    createHash("sha256").update(bytes).digest("hex") !== claim.sha256
  ) {
    throw rejected()
  }
}
