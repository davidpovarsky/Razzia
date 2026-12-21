/* oxlint-disable typescript/no-non-null-assertion -- Generated fixture assets and validated capability fields are asserted before use. */
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { randomUUID } from "node:crypto"
import type { VerifiedPrincipal } from "../../server/dependencies.ts"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fixture } from "../first-party/fixtures.ts"
import { createPackageFixture } from "../../../testkit/package-fixtures.ts"
import { packageSha } from "../../../server/packages/archive.ts"
import {
  issueMcpPreviewMediaAccess,
  mcpPreviewAncestors,
} from "../../../server/packages/mcp-preview-access.ts"

const f = await fixture()
const parent = "https://tadazz.example"
const previous = {
  parent: process.env.TADAZZ_PACKAGE_PARENT_ORIGIN,
  installer: process.env.TADAZZ_PACKAGE_INSTALLER_ENABLED,
}
process.env.TADAZZ_PACKAGE_PARENT_ORIGIN = parent
process.env.TADAZZ_PACKAGE_INSTALLER_ENABLED = "false"
const { packageRoutes } =
  await import("@razzia/socket/api/extensions/package-routes")
const { packageRuntimeSecret, closePackageStore } =
  await import("@razzia/socket/services/package-installation")
const { closeThemeInstallationStore } =
  await import("@razzia/socket/services/theme-installation")
const { readMcpPreviewMediaSource } =
  await import("@razzia/socket/services/mcp-preview-media")
const image = createPackageFixture("theme").files.get("shared/backdrop.png")!
const [{ owner }, { owner: foreign }] = f.sessions
for (const account of [owner, foreign]) {
  const folder = join(f.root, "tenants", account, "media")
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, "current.png"),
    account === owner ? image : Buffer.from("other account bytes"),
  )
}
after(() => {
  closePackageStore()
  closeThemeInstallationStore()
  f.close()

  if (previous.parent === undefined) {
    delete process.env.TADAZZ_PACKAGE_PARENT_ORIGIN
  } else {
    process.env.TADAZZ_PACKAGE_PARENT_ORIGIN = previous.parent
  }

  if (previous.installer === undefined) {
    delete process.env.TADAZZ_PACKAGE_INSTALLER_ENABLED
  } else {
    process.env.TADAZZ_PACKAGE_INSTALLER_ENABLED = previous.installer
  }
})
const [, , widgetOrigin] = mcpPreviewAncestors(parent)
function ticket(ownerId = owner) {
  return issueMcpPreviewMediaAccess(
    {
      ownerId,
      parentOrigin: parent,
      sourceUrl: "/media/current.png",
      bytes: image.length,
      sha256: packageSha(image),
      contentType: "image/png",
    },
    packageRuntimeSecret(),
  )
}
const request = (
  token: string,
  headers: Record<string, string> = {},
  name = "current.png",
) =>
  packageRoutes.request(`${parent}/mcp-preview-media/${token}/${name}`, {
    headers: { origin: widgetOrigin, ...headers },
  })

test("real private account bytes are served only by the narrow content capability, with explicit CORS and byte ranges", async () => {
  const response = await request(ticket())
  assert.equal(response.status, 200)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), image)
  assert.equal(
    response.headers.get("access-control-allow-origin"),
    widgetOrigin,
  )
  assert.equal(response.headers.get("cache-control"), "private, no-store")
  assert.equal(response.headers.get("content-type"), "image/png")
  const part = await request(ticket(), { range: "bytes=8-23" })
  assert.equal(part.status, 206)
  assert.equal(part.headers.get("content-range"), `bytes 8-23/${image.length}`)
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), image.subarray(8, 24))
  assert.equal(
    (await request(ticket(), { range: "bytes=999999-" })).status,
    416,
  )
  assert.equal(
    (await request(ticket(), { range: "bytes=0-2,4-6" })).status,
    416,
  )
})
test("foreign origin, changed owner, wrong path, missing signature and changed bytes are denied", async () => {
  assert.equal(
    (await request(ticket(), { origin: "https://untrusted.example" })).status,
    403,
  )
  assert.equal((await request(ticket(foreign))).status, 403)
  assert.equal((await request(ticket(), {}, "another.png")).status, 403)
  assert.equal((await request("forged.ticket")).status, 403)
  const token = ticket()
  writeFileSync(
    join(f.root, "tenants", owner, "media", "current.png"),
    Buffer.from("changed after issue"),
  )
  assert.equal((await request(token)).status, 403)
  writeFileSync(join(f.root, "tenants", owner, "media", "current.png"), image)
})
test("disabling account mode cannot retarget a private capability to global storage", async () => {
  process.env.TADAZZ_ACCOUNTS_ENABLED = "false"

  try {
    assert.throws(() => readMcpPreviewMediaSource(owner, "/media/current.png"))
    assert.equal((await request(ticket())).status, 403)
  } finally {
    process.env.TADAZZ_ACCOUNTS_ENABLED = "true"
  }
})

test("native delivery binds a real installed package, current account and compiled source before issuing widget access", async () => {
  const oldRuntime = process.env.TADAZZ_PACKAGE_RUNTIME_ENABLED
  const oldOrigin = process.env.TADAZZ_PACKAGE_RUNTIME_ORIGIN
  process.env.TADAZZ_PACKAGE_INSTALLER_ENABLED = "true"
  process.env.TADAZZ_PACKAGE_RUNTIME_ENABLED = "true"
  process.env.TADAZZ_PACKAGE_RUNTIME_ORIGIN = "https://runtime.example"

  try {
    const { packageStore } =
      await import("@razzia/socket/services/package-installation")
    const { createNativePackagePreviewDelivery } =
      await import("../../native-host/package-preview.ts")
    const { readRuntimeAccess } =
      await import("../../../server/packages/runtime-access.ts")
    const store = packageStore()
    const packageFixture = createPackageFixture("theme")
    const native = {
      tenantId: owner,
      userId: owner,
      grants: ["author" as const],
    }
    const upload = store.upload(native, packageFixture.bytes, randomUUID())
    store.requestBuild(native, upload.uploadId)
    const bytes = Buffer.from(
      JSON.stringify({
        "fixture-arcade": { js: "void 0", css: "", assets: {} },
      }),
    )
    const job = join(store.tenantRoot(owner), "jobs", upload.uploadId)
    writeFileSync(join(job, "bundle.json"), bytes)
    writeFileSync(
      join(job, "result.json"),
      JSON.stringify({
        sourceDigest: upload.sourceDigest,
        outputDigest: packageSha(bytes),
        mediaValidated: true,
      }),
    )
    store.acceptBuild(native, upload.uploadId)
    const ready = store.details(native, upload.uploadId)
    store.install(native, upload.uploadId, ready.revision, ["fixture-arcade"])
    const definition = store
      .catalog(owner)
      .find((item) => item.id === "fixture-arcade")
    assert(definition?.runtime)
    const p: VerifiedPrincipal = {
      accountId: owner,
      issuer: `${parent}/oauth`,
      audience: `${parent}/mcp`,
      subject: owner,
      clientId: "fixture",
      grantId: "fixture",
      scopes: ["tadazz.drafts.read"],
      active: true,
      accountsEnabled: true,
      expiresAt: Date.now() + 60000,
    }
    const deliver = createNativePackagePreviewDelivery({
      origin: parent,
      runtimeOrigin: "https://runtime.example",
      publicAsset: () => undefined,
    })
    const picture = definition.assets.find((asset) => asset.id === "backdrop")!
    const delivered = await deliver(p, definition, [picture.url])
    assert(delivered.runtimeUrl)
    const runtime = new URL(delivered.runtimeUrl)
    const access = readRuntimeAccess(
      store,
      runtime.searchParams.get("ticket")!,
      packageRuntimeSecret(),
      mcpPreviewAncestors(parent),
    )
    assert.deepEqual(Object.keys(access.bundle), [definition.id])
    assert.equal(access.row.source, definition.runtime.sourceDigest)
    assert.equal(access.row.build, definition.runtime.buildDigest)
    assert.equal(delivered.sha256?.[picture.url], picture.sha256)
    const media = new URL(delivered.urls[picture.url])
    const response = await packageRoutes.request(
      parent + media.pathname.replace(/^\/api\/packages/u, ""),
      { headers: { origin: widgetOrigin } },
    )
    assert.equal(response.status, 200)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), image)
    await assert.rejects(() =>
      deliver({ ...p, accountId: foreign }, definition, [picture.url]),
    )
    await assert.rejects(() =>
      deliver(
        p,
        {
          ...definition,
          runtime: { ...definition.runtime!, buildDigest: "f".repeat(64) },
        },
        [],
      ),
    )
  } finally {
    closePackageStore()
    process.env.TADAZZ_PACKAGE_INSTALLER_ENABLED = "false"

    if (oldRuntime === undefined) {
      delete process.env.TADAZZ_PACKAGE_RUNTIME_ENABLED
    } else {
      process.env.TADAZZ_PACKAGE_RUNTIME_ENABLED = oldRuntime
    }

    if (oldOrigin === undefined) {
      delete process.env.TADAZZ_PACKAGE_RUNTIME_ORIGIN
    } else {
      process.env.TADAZZ_PACKAGE_RUNTIME_ORIGIN = oldOrigin
    }
  }
})

test("declarative media uses the signed issuer origin without depending on package runtime configuration", async () => {
  const current = process.env.TADAZZ_PACKAGE_PARENT_ORIGIN
  delete process.env.TADAZZ_PACKAGE_PARENT_ORIGIN

  try {
    const response = await request(ticket())
    assert.equal(response.status, 200)
    assert.equal(
      response.headers.get("access-control-allow-origin"),
      widgetOrigin,
    )
  } finally {
    if (current !== undefined) {
      process.env.TADAZZ_PACKAGE_PARENT_ORIGIN = current
    }
  }
})
