import { afterEach, describe, expect, it } from "vitest"
import { createHash, createHmac, randomUUID } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  mcpPreviewAncestors,
  issueMcpPreviewMediaAccess,
  readMcpPreviewMediaAccess,
  assertMcpPreviewMediaBytes,
} from "./mcp-preview-access"
import {
  issueMcpRuntimeAccess,
  issueRuntimeAccess,
  readRuntimeAccess,
  sandboxDocument,
} from "./runtime-access"
import { PackageStore } from "./store"
import { packageSha } from "./archive"
import { createPackageFixture } from "../../testkit/package-fixtures"

const secret = "synthetic-mcp-runtime-signing-secret"
const owner = "f2eb7ba8-d25c-4788-af61-0cf432fe022c"
const origin = "https://tadazz.example"
const data = Buffer.from("synthetic-current-media")
const claim = {
  ownerId: owner,
  parentOrigin: origin,
  sourceUrl: "/media/current.png",
  bytes: data.length,
  sha256: packageSha(data),
  contentType: "image/png" as const,
}
const cleanups: Array<() => void> = []
afterEach(() =>
  cleanups
    .splice(0)
    .reverse()
    .forEach((run) => {
      run()
    }),
)

describe("MCP read-only content capabilities", () => {
  it("admits only exact endpoint-derived widget ancestors, never a shared wildcard", () => {
    const values = mcpPreviewAncestors(origin)
    const digest = createHash("sha256")
      .update(`${origin}/mcp`)
      .digest("hex")
      .slice(0, 32)
    expect(values).toEqual([
      origin,
      "https://chatgpt.com",
      `https://mcp-endpoint-${digest}.web-sandbox.oaiusercontent.com`,
      "https://tadazz-example.web-sandbox.oaiusercontent.com",
    ])
    for (const input of [
      "http://tadazz.example",
      `${origin}/`,
      "https://*.example",
      "https://user:pass@tadazz.example",
    ]) {
      expect(() => mcpPreviewAncestors(input)).toThrow()
    }
  })
  it("binds owner, path, exact bytes and expiry with a separate signing domain", () => {
    const token = issueMcpPreviewMediaAccess(claim, secret, {
      expiresAt: 301000,
      now: 1000,
    })
    expect(readMcpPreviewMediaAccess(token, secret, 1001)).toEqual({
      ...claim,
      v: 1,
      scope: "mcp-preview-media",
      exp: 301000,
    })
    expect(() => readMcpPreviewMediaAccess(token, secret, 301000)).toThrow()
    expect(() =>
      readMcpPreviewMediaAccess(token, `${secret}other`, 1001),
    ).toThrow()
    const [payload] = token.split(".")
    const runtimeSignature = createHmac("sha256", secret)
      .update(payload)
      .digest("base64url")
    expect(() =>
      readMcpPreviewMediaAccess(`${payload}.${runtimeSignature}`, secret, 1001),
    ).toThrow()
    const altered = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(payload, "base64url").toString()),
        ownerId: randomUUID(),
      }),
    ).toString("base64url")
    expect(() =>
      readMcpPreviewMediaAccess(
        `${altered}.${token.split(".")[1]}`,
        secret,
        1001,
      ),
    ).toThrow()
    expect(() =>
      issueMcpPreviewMediaAccess(
        { ...claim, sourceUrl: "/media/../private.png" },
        secret,
      ),
    ).toThrow()
    expect(() =>
      issueMcpPreviewMediaAccess(
        { ...claim, sourceUrl: "https://other.example/media/current.png" },
        secret,
      ),
    ).toThrow()
    expect(() =>
      assertMcpPreviewMediaBytes(claim, Buffer.from("mutated-current-media")),
    ).toThrow()
    expect(() => assertMcpPreviewMediaBytes(claim, data)).not.toThrow()
  })
  it("never lets an MCP ticket become a normal runtime or sibling-theme capability", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "tadazz-mcp-ticket-"))
    cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }))
    const store = new PackageStore(path.join(root, "store"), secret, (tenant) =>
      path.join(root, tenant),
    )
    cleanups.push(() => store.close())
    const p = { tenantId: owner, userId: owner, grants: ["author" as const] }
    const fixture = createPackageFixture("theme")
    const draft = store.upload(p, fixture.bytes, randomUUID())
    store.requestBuild(p, draft.uploadId)
    const bundle = {
      "fixture-arcade": { js: "void 0", css: "", assets: {} },
      sibling: { js: "private sibling", css: "", assets: {} },
    }
    const bytes = Buffer.from(JSON.stringify(bundle))
    const job = path.join(store.tenantRoot(owner), "jobs", draft.uploadId)
    fs.writeFileSync(path.join(job, "bundle.json"), bytes)
    fs.writeFileSync(
      path.join(job, "result.json"),
      JSON.stringify({
        sourceDigest: draft.sourceDigest,
        outputDigest: packageSha(bytes),
        mediaValidated: true,
      }),
    )
    store.acceptBuild(p, draft.uploadId)
    const ancestors = mcpPreviewAncestors(origin)
    const ticket = issueMcpRuntimeAccess(
      store,
      p,
      draft.uploadId,
      secret,
      "fixture-arcade",
      ancestors,
    )
    const allowed = readRuntimeAccess(store, ticket, secret, ancestors)
    expect(Object.keys(allowed.bundle)).toEqual(["fixture-arcade"])
    expect("ancestors" in allowed ? allowed.ancestors : undefined).toEqual(
      ancestors,
    )
    expect(() => readRuntimeAccess(store, ticket, secret)).toThrow()
    expect(() =>
      readRuntimeAccess(
        store,
        ticket,
        secret,
        mcpPreviewAncestors("https://foreign.example"),
      ),
    ).toThrow()
    expect(() =>
      issueMcpRuntimeAccess(
        store,
        { ...p, tenantId: randomUUID() },
        draft.uploadId,
        secret,
        "fixture-arcade",
        ancestors,
      ),
    ).toThrow()
    expect(() =>
      issueMcpRuntimeAccess(
        store,
        p,
        draft.uploadId,
        secret,
        "fixture-arcade",
        ["https://*.example"],
      ),
    ).toThrow()
    const ordinary = readRuntimeAccess(
      store,
      issueRuntimeAccess(store, p, draft.uploadId, secret, "fixture-arcade"),
      secret,
      ancestors,
    )
    expect(ordinary).not.toHaveProperty("ancestors")
  })
  it("changes only frame ancestors for the explicitly admitted MCP document", () => {
    const ordinary = sandboxDocument("void 0", "", origin)
    const mcp = sandboxDocument(
      "void 0",
      "",
      origin,
      mcpPreviewAncestors(origin),
    )
    expect(ordinary.csp).toContain(`frame-ancestors ${origin};`)
    expect(ordinary.csp).not.toContain("chatgpt.com")
    expect(mcp.csp).toContain(
      `frame-ancestors ${mcpPreviewAncestors(origin).join(" ")};`,
    )
    for (const directive of [
      "default-src 'none'",
      "connect-src 'none'",
      "media-src 'none'",
      "frame-src 'none'",
      "sandbox allow-scripts",
    ]) {
      expect(mcp.csp).toContain(directive)
    }
    expect(mcp.csp).not.toContain("allow-same-origin")
    expect(mcp.csp).not.toContain("https://*")
    expect(() =>
      sandboxDocument("void 0", "", origin, ["https://*.example"]),
    ).toThrow()
  })
})
