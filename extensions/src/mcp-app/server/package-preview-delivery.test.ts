import { describe, expect, it } from "vitest"
import { randomUUID } from "node:crypto"
import { createPackageFixture } from "../../testkit/package-fixtures"
import {
  showThemeDefinitionSchema,
  type ShowThemeDefinition,
} from "../../core/show-themes/definition"
import { packageSha } from "../../server/packages/archive"
import { readMcpPreviewMediaAccess } from "../../server/packages/mcp-preview-access"
import {
  createPackagePreviewDelivery,
  type PackagePreviewDeliveryAuthority,
} from "./package-preview-delivery"
import type { VerifiedPrincipal } from "./dependencies"

const owner = "65ce12b7-12c9-4d65-8b39-a42ca25fe984"
const secret = "synthetic-preview-account-signing-secret"
const fixture = createPackageFixture("theme")
const raw = JSON.parse(
  fixture.files.get("theme/theme.json")!.toString(),
) as ShowThemeDefinition
const definition = showThemeDefinitionSchema.parse({
  ...raw,
  assets: raw.assets.map((asset: { url: string }) => ({
    ...asset,
    url: `/media/${asset.url.slice(asset.url.lastIndexOf("/") + 1)}`,
  })),
  runtime: {
    packageId: fixture.manifest.id,
    version: fixture.manifest.version,
    sourceDigest: "a".repeat(64),
    buildDigest: "b".repeat(64),
  },
})
const principal: VerifiedPrincipal = {
  accountId: owner,
  issuer: "https://tadazz.example/oauth",
  audience: "https://tadazz.example/mcp",
  subject: owner,
  clientId: "client",
  grantId: "grant",
  scopes: ["tadazz.drafts.read"],
  expiresAt: 210000,
  active: true,
  accountsEnabled: true,
}
const media = fixture.files.get("shared/backdrop.png")!
function authority(
  overrides: Partial<PackagePreviewDeliveryAuthority> = {},
): PackagePreviewDeliveryAuthority {
  return {
    origin: "https://tadazz.example",
    runtimeOrigin: "https://runtime.example",
    secret,
    now: () => 10000,
    installedTheme: (id, ref) =>
      id === owner &&
      ref.id === definition.id &&
      ref.version === definition.version
        ? definition
        : null,
    readOwnedMedia: (id, url) => {
      if (id !== owner || url !== "/media/backdrop.png") {
        throw new Error("no owned media")
      }

      return {
        sha256: packageSha(media),
        bytes: media,
        contentType: "image/png",
      }
    },
    publicAsset: (url) =>
      url === "/public.png"
        ? {
            url: "https://tadazz.example/public.png",
            sha256: packageSha(media),
            bytes: media.length,
          }
        : undefined,
    runtimeTicket: (id, selected, ancestors) => {
      if (
        id !== owner ||
        selected.runtime?.sourceDigest !== definition.runtime?.sourceDigest ||
        !ancestors.includes("https://chatgpt.com")
      ) {
        throw new Error("pin")
      }

      return "synthetic.signed"
    },
    ...overrides,
  }
}
describe("current-account preview delivery", () => {
  it("delivers exact private bytes through expiring content URLs without a session credential", async () => {
    const result = await createPackagePreviewDelivery(authority())(
      principal,
      definition,
      ["/media/backdrop.png"],
    )
    expect(result.runtimeUrl).toBe(
      "https://runtime.example/render?ticket=synthetic.signed&theme=fixture-arcade",
    )
    const value = new URL(result.urls["/media/backdrop.png"])
    expect(value.search).toBe("")
    const claim = readMcpPreviewMediaAccess(
      value.pathname.split("/").at(-2)!,
      secret,
      10000,
    )
    expect(claim.ownerId).toBe(owner)
    expect(claim.sha256).toBe(packageSha(media))
    expect(claim.exp).toBe(principal.expiresAt)
  })
  it("rejects a foreign account, altered installed pin, expired principal and unavailable package runtime", async () => {
    const deliver = createPackagePreviewDelivery(authority())
    await expect(
      deliver({ ...principal, accountId: randomUUID() }, definition, []),
    ).rejects.toThrow()
    await expect(
      deliver(principal, { ...definition, provenance: "changed" }, []),
    ).rejects.toThrow()
    await expect(
      deliver({ ...principal, expiresAt: 10000 }, definition, []),
    ).rejects.toThrow()
    await expect(
      createPackagePreviewDelivery(authority({ runtimeOrigin: undefined }))(
        principal,
        definition,
        [],
      ),
    ).rejects.toThrow()
    expect(() =>
      createPackagePreviewDelivery(
        authority({ runtimeOrigin: "https://tadazz.example" }),
      ),
    ).toThrow()
  })
  it("rejects changed media bytes, declared asset hash mismatch and unapproved public origins", async () => {
    await expect(
      createPackagePreviewDelivery(
        authority({
          readOwnedMedia: () => ({
            sha256: packageSha(media),
            bytes: Buffer.from("changed"),
            contentType: "image/png",
          }),
        }),
      )(principal, definition, ["/media/backdrop.png"]),
    ).rejects.toThrow()
    const changed = showThemeDefinitionSchema.parse({
      ...definition,
      assets: definition.assets.map((asset) => ({
        ...asset,
        sha256: "c".repeat(64),
      })),
    })
    await expect(
      createPackagePreviewDelivery(
        authority({ installedTheme: () => changed }),
      )(principal, changed, ["/media/backdrop.png"]),
    ).rejects.toThrow()
    for (const url of [
      "https://untrusted.example/a.png",
      "https://tadazz.example/api/accounts",
      "/media/../private.png",
    ]) {
      await expect(
        createPackagePreviewDelivery(authority())(principal, definition, [url]),
      ).rejects.toThrow()
    }
    await expect(
      createPackagePreviewDelivery(
        authority({
          publicAsset: () => ({
            url: "https://untrusted.example/a.png",
            sha256: packageSha(media),
            bytes: media.length,
          }),
        }),
      )(principal, definition, ["/public.png"]),
    ).rejects.toThrow()
  })
})
