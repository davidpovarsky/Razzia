import { createServer } from "node:http"
import { getRequestListener } from "@hono/node-server"
import { SESSION_ROLES } from "@razzia/common/constants"
import {
  buildXlsxBuffer,
  generateRosterCsvTemplate,
  generateRosterXlsxTemplate,
} from "@razzia/extensions/core"
import { app } from "@razzia/socket/app"
import { mintToken } from "@razzia/socket/services/auth"
import type Game from "@razzia/socket/services/game"
import Registry from "@razzia/socket/services/registry"
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

const FILE_BYTES = 5 * 1024 * 1024
const BODY_BYTES = 4 * Math.ceil(FILE_BYTES / 3) + 2048
const ROOM = "synthetic-roster-room"
const OWNER = "synthetic-roster-host"
const route = (room = ROOM) => `/api/games/${room}/roster/import`
const encoder = new TextEncoder()
const replacement = vi.fn()
const snapshot = vi.fn(() => ({ players: [] }))
let managerToken = ""
let otherManagerToken = ""
let playerToken = ""

function request(
  body: BodyInit,
  options: { token?: string; length?: string; room?: string } = {},
) {
  const init = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.length === undefined
        ? {}
        : { "Content-Length": options.length }),
    },
    body,
    duplex: "half",
  }

  return app.request(route(options.room), init)
}

function importBody(
  content: Uint8Array | string,
  filename = "synthetic.csv",
  extra: Record<string, unknown> = {},
) {
  const bytes =
    typeof content === "string"
      ? Buffer.from(content)
      : Buffer.from(content.buffer, content.byteOffset, content.byteLength)

  return JSON.stringify({
    filename,
    contentBase64: bytes.toString("base64"),
    ...extra,
  })
}

function streamBody(chunks: Uint8Array[]) {
  const state = { pulls: 0, cancelled: false }
  let index = 0
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        state.pulls += 1

        if (index === chunks.length) {
          controller.close()

          return
        }

        controller.enqueue(chunks[index])
        index += 1
      },
      cancel() {
        state.cancelled = true
      },
    },
    { highWaterMark: 0 },
  )

  return { body, state }
}

beforeAll(async () => {
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "false")
  managerToken = (await mintToken(OWNER, SESSION_ROLES.MANAGER)).token
  otherManagerToken = (
    await mintToken("another-synthetic-host", SESSION_ROLES.MANAGER)
  ).token
  playerToken = (await mintToken("synthetic-player", SESSION_ROLES.PLAYER))
    .token
})

beforeEach(() => {
  replacement.mockClear()
  snapshot.mockClear()

  // Only the in-memory room is doubled; token verification, ownership middleware,
  // HTTP validation and the CSV/XLSX parser are the actual application code.
  const room = {
    manager: { clientId: OWNER },
    contentOwnerId: OWNER,
    getHostPresenceSnapshot: snapshot,
    replaceRosterParticipants: replacement,
  } as unknown as Game

  vi.spyOn(Registry.getInstance(), "getGameById").mockImplementation((id) =>
    id === ROOM ? room : undefined,
  )
})

afterEach(() => vi.restoreAllMocks())
afterAll(() => vi.unstubAllEnvs())

describe("roster import authenticated envelope", () => {
  it.each([
    { label: "missing session", token: () => undefined, expected: 401 },
    {
      label: "forged session",
      token: () => "synthetic-forgery",
      expected: 401,
    },
    { label: "player session", token: () => playerToken, expected: 401 },
    { label: "another host", token: () => otherManagerToken, expected: 404 },
  ])(
    "rejects $label before reading even an oversized body",
    async ({ token, expected }) => {
      const stream = streamBody([encoder.encode("{")])
      const response = await request(stream.body, {
        token: token(),
        length: String(BODY_BYTES + 1),
      })

      expect(response.status).toBe(expected)
      expect(stream.state.pulls).toBe(0)
      expect(snapshot).not.toHaveBeenCalled()
      expect(replacement).not.toHaveBeenCalled()
    },
  )

  it("keeps missing rooms private before reading a body", async () => {
    const stream = streamBody([encoder.encode("{")])
    const response = await request(stream.body, {
      token: managerToken,
      room: "missing-synthetic-room",
    })

    expect(response.status).toBe(404)
    expect(stream.state.pulls).toBe(0)
  })

  it("rejects a declared oversized envelope without reading its stream", async () => {
    const stream = streamBody([encoder.encode("{")])
    const response = await request(stream.body, {
      token: managerToken,
      length: String(BODY_BYTES + 1),
    })

    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({
      error: "errors:extensions.fileTooLarge",
    })
    expect(stream.state.pulls).toBe(0)
    expect(snapshot).not.toHaveBeenCalled()
  })

  it.each([undefined, "1", String(BODY_BYTES)])(
    "stops the actual oversized stream with content-length %s",
    async (length) => {
      const small = importBody(generateRosterCsvTemplate())
      const first = encoder.encode(
        small + " ".repeat(BODY_BYTES - Buffer.byteLength(small)),
      )
      const stream = streamBody([
        first,
        encoder.encode(" "),
        encoder.encode("unread tail"),
      ])
      const response = await request(stream.body, {
        token: managerToken,
        length,
      })

      expect(response.status).toBe(413)
      expect(await response.json()).toMatchObject({
        error: "errors:extensions.fileTooLarge",
      })
      expect(stream.state.pulls).toBe(2)
      expect(stream.state.cancelled).toBe(true)
      expect(snapshot).not.toHaveBeenCalled()
      expect(replacement).not.toHaveBeenCalled()
    },
  )

  it("rejects a single oversized chunk before reading any following data", async () => {
    const stream = streamBody([
      new Uint8Array(BODY_BYTES + 1),
      encoder.encode("unread"),
    ])
    const response = await request(stream.body, {
      token: managerToken,
      length: "0",
    })

    expect(response.status).toBe(413)
    expect(stream.state.pulls).toBe(1)
    expect(stream.state.cancelled).toBe(true)
    expect(snapshot).not.toHaveBeenCalled()
  })

  it("accepts an exact envelope boundary and preserves preview-only behavior", async () => {
    const small = importBody(generateRosterCsvTemplate())
    const body = small + " ".repeat(BODY_BYTES - Buffer.byteLength(small))
    const response = await request(body, { token: managerToken })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      importResult: { ok: true, validCount: 3 },
    })
    expect(replacement).not.toHaveBeenCalled()
  })

  it("accepts a valid request split into tiny chunks despite a false small declared length", async () => {
    const bytes = encoder.encode(importBody(generateRosterCsvTemplate()))
    const stream = streamBody(Array.from(bytes, (byte) => Uint8Array.of(byte)))
    const response = await request(stream.body, {
      token: managerToken,
      length: "1",
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      importResult: { validCount: 3 },
    })
  })

  it("preserves a complete 5 MiB file and the maximum escaped filename within the envelope", async () => {
    const filename = `${"\u0001".repeat(251)}.bin`
    const body = importBody(new Uint8Array(FILE_BYTES), filename, {
      commit: false,
      phoneInviteOnly: true,
    })

    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(BODY_BYTES)
    const response = await request(body, { token: managerToken })

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: "Only .xlsx and .csv files are supported",
      importResult: {
        filename,
        errors: [{ reasonKey: "errors:extensions.unsupportedFileFormat" }],
      },
    })
  })

  it("rejects a decoded file one byte too large before allocating its Base64 buffer", async () => {
    const body = importBody(new Uint8Array(FILE_BYTES + 1))
    const from = vi.spyOn(Buffer, "from")
    const response = await request(body, { token: managerToken })

    expect(response.status).toBe(400)
    const calls: ReadonlyArray<readonly unknown[]> = from.mock.calls

    expect(calls.filter((call) => call[1] === "base64").length).toBe(0)
    expect(await response.json()).toMatchObject({
      error: "File exceeds maximum allowed size of 5 MB",
      importResult: {
        fatalError: "File exceeds maximum allowed size of 5 MB",
        validCount: 0,
        errors: [{ reasonKey: "errors:extensions.fileTooLarge" }],
      },
    })
    expect(replacement).not.toHaveBeenCalled()
  })

  it.each(["csv", "xlsx"] as const)(
    "retains the full 2,000-row %s import and explicit synthetic commit",
    async (format) => {
      const rows = [
        ["name", "phone"],
        ...Array.from({ length: 2000 }, (_, index) => [
          `Synthetic ${index + 1}`,
          `054${String(index + 1).padStart(7, "0")}`,
        ]),
      ]
      const content =
        format === "csv"
          ? rows.map((row) => row.join(",")).join("\n")
          : buildXlsxBuffer(rows)
      const response = await request(
        importBody(content, `synthetic.${format}`, {
          commit: true,
          phoneInviteOnly: true,
        }),
        { token: managerToken },
      )

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        importResult: {
          ok: true,
          valid: true,
          validCount: 2000,
          invalidCount: 0,
        },
      })
      expect(replacement).toHaveBeenCalledTimes(1)
      expect(replacement.mock.calls[0][0]).toHaveLength(2000)
      expect(replacement.mock.calls[0][1]).toBe(true)
    },
  )

  it("preserves the downloadable XLSX template", async () => {
    const response = await request(
      importBody(generateRosterXlsxTemplate(), "template.xlsx"),
      {
        token: managerToken,
      },
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      importResult: { validCount: 3 },
    })
    expect(replacement).not.toHaveBeenCalled()
  })

  it.each([
    {
      content: "not a ZIP",
      filename: "broken.xlsx",
      error: "errors:extensions.corruptXlsxFile",
    },
    {
      content: "not an import",
      filename: "unsupported.txt",
      error: "errors:extensions.unsupportedFileFormat",
    },
  ])(
    "preserves the existing error for $filename",
    async ({ content, filename, error }) => {
      const response = await request(importBody(content, filename), {
        token: managerToken,
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({
        importResult: { ok: false, errors: [{ reasonKey: error }] },
      })
      expect(replacement).not.toHaveBeenCalled()
    },
  )

  it("preserves malformed JSON rejection", async () => {
    const response = await request("{", { token: managerToken })

    expect(response.status).toBe(400)
    expect(snapshot).not.toHaveBeenCalled()
  })

  it("returns 413 through the actual Node HTTP adapter and accepts the next request", async () => {
    const listener = getRequestListener(app.fetch)
    const server = createServer((incoming, outgoing) => {
      void listener(incoming, outgoing)
    })

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve)
    })

    try {
      const address = server.address()

      if (!address || typeof address === "string") {
        throw new Error("Expected a synthetic loopback port")
      }

      const origin = `http://127.0.0.1:${address.port}`
      const small = importBody(generateRosterCsvTemplate())
      const bytes = encoder.encode(
        small + " ".repeat(BODY_BYTES + 1 - Buffer.byteLength(small)),
      )
      const stream = streamBody([bytes])
      const init = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${managerToken}`,
        },
        body: stream.body,
        duplex: "half",
      }
      const response = await fetch(`${origin}${route()}`, init)

      expect(response.status).toBe(413)
      expect(await response.json()).toMatchObject({
        error: "errors:extensions.fileTooLarge",
      })
      expect(snapshot).not.toHaveBeenCalled()
      expect((await fetch(`${origin}/api/health`)).status).toBe(200)
    } finally {
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      })
    }
  })
})
