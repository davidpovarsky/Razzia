/* oxlint-disable eslint/no-await-in-loop -- Ordered persistence and account isolation are the behavior under test. */
import { Hono } from "hono"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { SESSION_ROLES } from "@razzia/common/constants"
import { CLASSIC_SOUND_PACK, type SoundPack } from "@razzia/extensions/core"
import {
  registerAccount,
  issueCode,
  consumeCode,
} from "@razzia/socket/services/account-auth"
import { closeAccountDb } from "@razzia/socket/services/account-db"
import { mintToken } from "@razzia/socket/services/auth"
import { withAccount } from "@razzia/socket/services/account-scope"
import {
  listSoundPacks,
  MAX_SOUND_PACK_BYTES,
  saveSoundPack,
} from "@razzia/socket/services/sound-packs"
import { soundPacks } from "./sound-packs"
import { media } from "./media"

const root = mkdtempSync(join(tmpdir(), "sound-pack-http-"))
const originalConfig = process.env.CONFIG_PATH
const originalAccounts = process.env.TADAZZ_ACCOUNTS_ENABLED
const app = new Hono()
  .route("/api/sound-packs", soundPacks)
  .route("/api/media", media)
let owner = { id: "", token: "" }
let stranger = { id: "", token: "" }

async function account(email: string) {
  const user = await registerAccount(email, "test-only-long-password")
  consumeCode(email, "verify", issueCode(user.id, "verify"))

  return {
    id: user.id,
    token: (await mintToken(user.id, SESSION_ROLES.MANAGER)).token,
  }
}

beforeAll(async () => {
  closeAccountDb()
  process.env.CONFIG_PATH = root
  process.env.TADAZZ_ACCOUNTS_ENABLED = "true"
  owner = await account("audio-owner@example.invalid")
  stranger = await account("audio-stranger@example.invalid")
}, 30_000)

afterAll(() => {
  closeAccountDb()

  if (originalConfig === undefined) {
    delete process.env.CONFIG_PATH
  } else {
    process.env.CONFIG_PATH = originalConfig
  }

  if (originalAccounts === undefined) {
    delete process.env.TADAZZ_ACCOUNTS_ENABLED
  } else {
    process.env.TADAZZ_ACCOUNTS_ENABLED = originalAccounts
  }

  rmSync(root, { recursive: true, force: true })
})

const pack = (id: string, name = "My sound pack"): SoundPack => ({
  id,
  name,
  version: 1,
  soundtrack: {
    lobby: {
      mode: "media",
      url: "/tadazz-show/music/platform/tadazz-exploration-20261106.mp3",
      volume: 0.2,
      loop: true,
      fadeMs: 600,
      startOffsetSeconds: 0,
    },
  },
})

function request(token: string, body?: unknown): Promise<Response> {
  return Promise.resolve(
    app.request("/api/sound-packs", {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  )
}

async function catalog(token: string) {
  const response = await request(token)

  return (await response.json()) as ReturnType<typeof listSoundPacks>
}

describe("account sound-pack library", () => {
  it("requires a valid manager session for reads and writes", async () => {
    expect((await request("")).status).toBe(401)
    expect((await request("", { pack: pack("unauthorized") })).status).toBe(401)
    const player = await mintToken("sound-pack-player", SESSION_ROLES.PLAYER)
    expect((await request(player.token)).status).toBe(401)
    expect((await request(player.token, { pack: pack("player") })).status).toBe(
      401,
    )
    expect(() => listSoundPacks()).toThrow("sound-pack-account-required")
  })

  it("persists exact pack choices, serves Classic first, and keeps same IDs tenant-private", async () => {
    const original = pack("family-night")
    const created = await request(owner.token, { pack: original })
    expect(created.status).toBe(200)
    const receipt = (await created.json()) as ReturnType<typeof saveSoundPack>
    expect(receipt.pack).toEqual(original)
    expect(receipt.digest).toMatch(/^[a-f0-9]{64}$/u)
    const read = await request(owner.token)
    expect(read.headers.get("cache-control")).toBe("private, no-store")
    const own = (await read.json()) as ReturnType<typeof listSoundPacks>
    expect(own.packs[0]).toEqual(CLASSIC_SOUND_PACK)
    expect(own.packs).toContainEqual(original)
    expect(own.digests[original.id]).toBe(receipt.digest)
    expect((await catalog(stranger.token)).packs).toEqual([CLASSIC_SOUND_PACK])
    const foreign = pack("family-night", "Other owner's independent pack")
    expect((await request(stranger.token, { pack: foreign })).status).toBe(200)
    expect((await catalog(owner.token)).packs).toContainEqual(original)
    expect((await catalog(stranger.token)).packs).toContainEqual(foreign)
  })

  it("rejects builtin replacement, invalid inputs and oversized bodies without changing the library", async () => {
    expect(
      (await request(owner.token, { pack: CLASSIC_SOUND_PACK })).status,
    ).toBe(409)
    expect(
      (
        await request(owner.token, {
          pack: { ...pack("invalid"), id: "../escape" },
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await request(owner.token, {
          pack: pack("invalid-extra"),
          tenantId: stranger.id,
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await request(owner.token, {
          pack: {
            ...pack("huge"),
            name: "x".repeat(MAX_SOUND_PACK_BYTES + 2048),
          },
        })
      ).status,
    ).toBe(413)
    const result = await app.request("/api/sound-packs", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${owner.token}`,
        "Content-Type": "application/json",
      },
      body: "{",
    })
    expect(result.status).toBe(400)
  })

  it("allows own uploaded audio and refuses foreign, missing, image, or symlink media", async () => {
    const dir = join(root, "tenants", owner.id, "media")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "private-audio.mp3"), Buffer.from("test audio"))
    writeFileSync(join(dir, "picture.png"), Buffer.from("test picture"))
    const custom = (id: string, url: string) => ({
      ...pack(id),
      effects: {
        "timer-ended": { mode: "custom", url, volume: 0.5, loop: false },
      },
    })
    expect(
      (
        await request(owner.token, {
          pack: custom("own-audio", "/media/private-audio.mp3"),
        })
      ).status,
    ).toBe(200)
    for (const url of ["/media/missing.mp3", "/media/picture.png"]) {
      expect(
        (await request(owner.token, { pack: custom("unavailable-audio", url) }))
          .status,
      ).toBe(400)
    }
    expect(
      (
        await request(stranger.token, {
          pack: custom("foreign-audio", "/media/private-audio.mp3"),
        })
      ).status,
    ).toBe(400)
    const strangerMedia = join(root, "tenants", stranger.id, "media")
    mkdirSync(strangerMedia, { recursive: true })
    symlinkSync(
      join(dir, "private-audio.mp3"),
      join(strangerMedia, "linked.mp3"),
    )
    expect(
      (
        await request(stranger.token, {
          pack: custom("linked-audio", "/media/linked.mp3"),
        })
      ).status,
    ).toBe(400)
  })

  it("protects library-only recordings from deletion until their saved pack releases them", async () => {
    const name = "library-only.mp3"
    const ownerFile = join(root, "tenants", owner.id, "media", name)
    const strangerFile = join(root, "tenants", stranger.id, "media", name)
    mkdirSync(join(ownerFile, ".."), { recursive: true })
    mkdirSync(join(strangerFile, ".."), { recursive: true })
    writeFileSync(ownerFile, Buffer.from("owner audio"))
    writeFileSync(strangerFile, Buffer.from("other owner audio"))
    const input: SoundPack = {
      ...pack("library-only", "Reusable sound library"),
      effects: {
        "timer-ended": {
          mode: "custom",
          url: `/media/${name}#t=1`,
          volume: 0.5,
          loop: false,
        },
      },
    }
    const created = await request(owner.token, { pack: input })
    expect(created.status).toBe(200)
    const receipt = (await created.json()) as ReturnType<typeof saveSoundPack>
    const remove = (token: string, detach = false) =>
      app.request(`/api/media/${name}${detach ? "?detach=true" : ""}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      })

    for (const detach of [false, true]) {
      const blocked = await remove(owner.token, detach)
      expect(blocked.status).toBe(409)
      expect(await blocked.json()).toMatchObject({
        error: "extensions:errors.soundPackMediaInUse",
        references: [
          {
            quizId: "sound-pack:library-only",
            quizTitle: input.name,
            cardKind: "global",
            field: "show.soundPack",
            mediaName: name,
          },
        ],
      })
      expect(existsSync(ownerFile)).toBe(true)
    }
    expect((await remove(stranger.token)).status).toBe(204)
    expect(existsSync(strangerFile)).toBe(false)
    expect(existsSync(ownerFile)).toBe(true)
    const changed = await request(owner.token, {
      pack: { ...input, effects: {} },
      expectedDigest: receipt.digest,
    })
    expect(changed.status).toBe(200)
    expect((await remove(owner.token)).status).toBe(204)
    expect(existsSync(ownerFile)).toBe(false)
  })

  it("accepts identical retries but requires the current digest for an update and rejects racing edits", async () => {
    const initial = pack("concurrent")
    const first = (await (
      await request(owner.token, { pack: initial })
    ).json()) as ReturnType<typeof saveSoundPack>
    expect((await request(owner.token, { pack: initial })).status).toBe(200)
    expect(
      (
        await request(owner.token, {
          pack: { ...initial, name: "Unversioned overwrite" },
        })
      ).status,
    ).toBe(409)
    const results = await Promise.all(
      ["First edit", "Second edit"].map((name) =>
        request(owner.token, {
          pack: { ...initial, name },
          expectedDigest: first.digest,
        }),
      ),
    )
    expect(
      results.map((response) => response.status).sort((a, b) => a - b),
    ).toEqual([200, 409])
    const final = await catalog(owner.token)
    const selected = final.packs.find(
      (item: SoundPack) => item.id === initial.id,
    )
    expect(["First edit", "Second edit"]).toContain(selected?.name)
    expect(final.digests[initial.id]).not.toBe(first.digest)
  })

  it("keeps stable identifiers and mute settings after closing and reopening the storage", async () => {
    const input: SoundPack = {
      ...pack("muted-round"),
      soundtrack: {
        question: {
          mode: "mute",
          volume: 0,
          loop: false,
          fadeMs: 0,
          startOffsetSeconds: 0,
        },
      },
    }
    const saved = await withAccount(owner.id, () => saveSoundPack(input))
    const listed = await withAccount(owner.id, () => listSoundPacks())
    expect(listed.packs).toContainEqual(input)
    expect(listed.digests[input.id]).toBe(saved.digest)
  })

  it("refuses a storage symlink instead of opening another account's database", async () => {
    const accountId = "12345678-1234-4234-8234-123456789abc"
    const directory = join(root, "tenants", accountId)
    mkdirSync(directory, { recursive: true })
    symlinkSync(
      join(root, "tenants", owner.id, "extensions"),
      join(directory, "extensions"),
    )
    await expect(
      withAccount(accountId, () => listSoundPacks()),
    ).rejects.toThrow("invalid-sound-pack-storage")
    await expect(
      withAccount(accountId, () => saveSoundPack(pack("linked-store"))),
    ).rejects.toThrow("invalid-sound-pack-storage")
  })
})
