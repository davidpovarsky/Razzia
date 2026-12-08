/* oxlint-disable eslint/init-declarations, typescript/no-dynamic-delete -- Isolated real HTTP fixtures are assigned in beforeAll; environment restoration preserves absent keys. */
import { serve } from "@hono/node-server"
import { Hono } from "hono"
import { once } from "node:events"
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { SESSION_ROLES } from "@razzia/common/constants"
import {
  createInstallationFixture,
  picture,
} from "@razzia/extensions/server/show-themes/installation.fixture"
import {
  consumeCode,
  issueCode,
  registerAccount,
} from "@razzia/socket/services/account-auth"
import { closeAccountDb } from "@razzia/socket/services/account-db"
import { withAccount } from "@razzia/socket/services/account-scope"
import { mintToken } from "@razzia/socket/services/auth"
import { getPath } from "@razzia/socket/services/config"
import { closeThemeInstallationStore } from "@razzia/socket/services/theme-installation"
import { readRoomMedia } from "./media-routes"
import { themeMediaResponse } from "./theme-media-response"

const root = mkdtempSync(join(tmpdir(), "media-range-http-"))
const keys = [
  "CONFIG_PATH",
  "TADAZZ_ACCOUNTS_ENABLED",
  "JWT_SECRET",
  "NODE_ENV",
] as const
const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
const bytes = Uint8Array.from({ length: 256 }, (_, index) => index)
const themeAsset = createInstallationFixture().assets.find(
  (asset) => asset.id === "picture",
)

if (!themeAsset) {
  throw new Error("Original theme fixture picture is missing")
}

const app = new Hono()
  .get("/api/media/raw/:name", readRoomMedia)
  .get("/theme-fixture", (context) =>
    themeMediaResponse(context, { asset: themeAsset, bytes: picture }),
  )
let server: ReturnType<typeof serve> | undefined
let url: string
let author: { id: string; token: string }
let stranger: { id: string; token: string }

async function account(email: string) {
  const user = await registerAccount(email, "isolated-range-long-password")
  consumeCode(email, "verify", issueCode(user.id, "verify"))

  return {
    id: user.id,
    token: (await mintToken(user.id, SESSION_ROLES.MANAGER)).token,
  }
}

beforeAll(async () => {
  closeAccountDb()
  closeThemeInstallationStore()
  process.env.CONFIG_PATH = root
  process.env.TADAZZ_ACCOUNTS_ENABLED = "true"
  process.env.JWT_SECRET = `isolated-media-http-test-only-${"a".repeat(32)}`
  process.env.NODE_ENV = "test"
  author = await account("media-author@example.invalid")
  stranger = await account("media-stranger@example.invalid")
  await withAccount(author.id, () => {
    const dir = getPath("media")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "range-contract.mp4"), bytes)
    writeFileSync(join(dir, "empty-contract.mp4"), new Uint8Array())
    const outside = join(root, "outside-secret.mp4")
    writeFileSync(outside, "private-outside-fixture")
    symlinkSync(outside, join(dir, "escape-contract.mp4"))
  })
  server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 })
  Object.assign(server, { keepAliveTimeout: 60_000 })

  if (!server.listening) {
    await once(server, "listening")
  }

  const address = server.address()

  if (!address || typeof address === "string") {
    throw new Error("Missing isolated HTTP port")
  }

  url = `http://127.0.0.1:${address.port}`
}, 30_000)

afterAll(async () => {
  const activeServer = server

  if (activeServer) {
    await new Promise<void>((resolve, reject) => {
      activeServer.close((error) => (error ? reject(error) : resolve()))
    })
  }

  closeThemeInstallationStore()
  closeAccountDb()
  for (const key of keys) {
    const value = previous[key]

    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
  rmSync(root, { recursive: true, force: true })
})

async function request(path: string, init?: RequestInit) {
  const response = await fetch(`${url}${path}`, init)
  const body = new Uint8Array(await response.arrayBuffer())

  return { status: response.status, headers: response.headers, body }
}

function managerHeaders(range?: string) {
  return {
    Cookie: `tdz_media_auth=${author.token}`,
    ...(range ? { Range: range } : {}),
  }
}

const ranges = [
  { label: "first bytes", header: "bytes=0-31", start: 0, end: 31 },
  { label: "open range", header: "bytes=200-", start: 200, end: 255 },
  { label: "suffix", header: "bytes=-17", start: 239, end: 255 },
  { label: "clamped end", header: "bytes=250-999", start: 250, end: 255 },
] as const

describe("ordinary uploads through the original authenticated HTTP route", () => {
  it("serves exact full bytes with existing private MIME and security headers", async () => {
    const response = await request("/api/media/raw/range-contract.mp4", {
      headers: managerHeaders(),
    })
    expect(response.status).toBe(200)
    expect(response.body).toEqual(bytes)
    expect(response.headers.get("content-length")).toBe("256")
    expect(response.headers.get("accept-ranges")).toBe("bytes")
    expect(response.headers.get("content-type")).toBe("video/mp4")
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(response.headers.get("content-range")).toBeNull()
  })

  it("HEAD reports the full representation without sending a body", async () => {
    const response = await request("/api/media/raw/range-contract.mp4", {
      method: "HEAD",
      headers: managerHeaders(),
    })
    expect(response.status).toBe(200)
    expect(response.body).toHaveLength(0)
    expect(response.headers.get("content-length")).toBe("256")
    expect(response.headers.get("content-type")).toBe("video/mp4")
    expect(response.headers.get("accept-ranges")).toBe("bytes")
  })

  it.each(ranges)(
    "serves exact $label with 206",
    async ({ header, start, end }) => {
      const response = await request("/api/media/raw/range-contract.mp4", {
        headers: managerHeaders(header),
      })
      expect(response.status).toBe(206)
      expect(response.headers.get("content-range")).toBe(
        `bytes ${start}-${end}/256`,
      )
      expect(response.headers.get("content-length")).toBe(
        String(end - start + 1),
      )
      expect(response.body).toEqual(bytes.subarray(start, end + 1))
      expect(response.headers.get("cache-control")).toBe("private, no-store")
    },
  )

  it.each(["bytes=256-", "bytes=20-19", "bytes=-0", "bytes=0-1,3-4"])(
    "rejects invalid or unsatisfiable %s without media bytes",
    async (range) => {
      const response = await request("/api/media/raw/range-contract.mp4", {
        headers: managerHeaders(range),
      })
      expect(response.status).toBe(416)
      expect(response.headers.get("content-range")).toBe("bytes */256")
      expect(response.body).toHaveLength(0)
    },
  )

  it("serves an empty file and rejects its unsatisfiable range", async () => {
    const full = await request("/api/media/raw/empty-contract.mp4", {
      headers: managerHeaders(),
    })
    expect(full.status).toBe(200)
    expect(full.body).toHaveLength(0)
    expect(full.headers.get("content-length")).toBe("0")
    const range = await request("/api/media/raw/empty-contract.mp4", {
      headers: managerHeaders("bytes=0-"),
    })
    expect(range.status).toBe(416)
    expect(range.headers.get("content-range")).toBe("bytes */0")
    expect(range.body).toHaveLength(0)
  })

  it("preserves the existing production internal redirect and security headers", async () => {
    process.env.NODE_ENV = "production"

    try {
      const response = await request("/api/media/raw/range-contract.mp4", {
        headers: managerHeaders("bytes=0-31"),
      })
      expect(response.status).toBe(200)
      expect(response.body).toHaveLength(0)
      expect(response.headers.get("x-accel-redirect")).toBe(
        `/__private_media/${author.id}/media/range-contract.mp4`,
      )
      expect(response.headers.get("cache-control")).toBe("private, no-store")
      expect(response.headers.get("x-content-type-options")).toBe("nosniff")
      expect(response.headers.get("content-range")).toBeNull()
    } finally {
      process.env.NODE_ENV = "test"
    }
  })
})

describe("original media access and path boundaries over actual HTTP", () => {
  it("rejects anonymous requests even with a valid Range", async () => {
    const response = await request("/api/media/raw/range-contract.mp4", {
      headers: { Range: "bytes=0-31" },
    })
    expect(response.status).toBe(401)
    expect(response.headers.get("content-range")).toBeNull()
  })

  it("does not expose another tenant's media", async () => {
    const response = await request("/api/media/raw/range-contract.mp4", {
      headers: {
        Cookie: `tdz_media_auth=${stranger.token}`,
        Range: "bytes=0-31",
      },
    })
    expect(response.status).toBe(404)
    expect(response.headers.get("content-range")).toBeNull()
  })

  it.each([
    "%2e%2e%2foutside-secret.mp4",
    "bad.txt",
    "escape-contract.mp4",
    "missing-contract.mp4",
  ])(
    "does not serve invalid, escaped, linked, or missing name %s",
    async (name) => {
      const response = await request(`/api/media/raw/${name}`, {
        headers: managerHeaders("bytes=0-31"),
      })
      expect(response.status).toBe(404)
      expect(response.headers.get("content-range")).toBeNull()
      expect(
        Buffer.from(response.body).includes(
          Buffer.from("private-outside-fixture"),
        ),
      ).toBe(false)
    },
  )
})

describe("existing installed-theme HTTP response semantics", () => {
  it("keeps full MIME, privacy, nosniff, CORP and CSP headers", async () => {
    const response = await request("/theme-fixture")
    expect(response.status).toBe(200)
    expect(Buffer.from(response.body).equals(picture)).toBe(true)
    expect(response.headers.get("content-type")).toBe("image/png")
    expect(response.headers.get("content-length")).toBe(String(picture.length))
    expect(response.headers.get("accept-ranges")).toBe("bytes")
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "same-origin",
    )
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    )
  })

  it("keeps HEAD semantics with exact length and no body", async () => {
    const response = await request("/theme-fixture", { method: "HEAD" })
    expect(response.status).toBe(200)
    expect(response.body).toHaveLength(0)
    expect(response.headers.get("content-length")).toBe(String(picture.length))
  })

  it.each([
    { header: "bytes=0-15", start: 0, end: 15 },
    {
      header: "bytes=-17",
      start: picture.length - 17,
      end: picture.length - 1,
    },
  ])(
    "keeps exact existing partial bytes for $header",
    async ({ header, start, end }) => {
      const response = await request("/theme-fixture", {
        headers: { Range: header },
      })
      expect(response.status).toBe(206)
      expect(response.body).toEqual(
        new Uint8Array(picture.subarray(start, end + 1)),
      )
      expect(response.headers.get("content-range")).toBe(
        `bytes ${start}-${end}/${picture.length}`,
      )
      expect(response.headers.get("content-length")).toBe(
        String(end - start + 1),
      )
    },
  )

  it("keeps 416 for an unsatisfiable installed-asset range", async () => {
    const response = await request("/theme-fixture", {
      headers: { Range: `bytes=${picture.length}-` },
    })
    expect(response.status).toBe(416)
    expect(response.headers.get("content-range")).toBe(
      `bytes */${picture.length}`,
    )
    expect(response.body).toHaveLength(0)
  })
})
