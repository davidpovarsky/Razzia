/* oxlint-disable typescript/no-non-null-assertion -- Fixture creation assertions establish every indexed asset and runtime pin. */
import { createAdaptorServer } from "@hono/node-server"
import { randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { io as connect } from "socket.io-client"
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { EVENTS } from "@razzia/common/constants"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  createDefaultShowTheme,
  nativeBundleToAuthoredShow,
} from "@razzia/extensions/core"
import {
  ExtensionGameSession,
  PackageTransferStore,
  issueRuntimeAccess,
  packPackage,
  packageSha,
  readRuntimeAccess,
  sandboxDocument,
  writeSidecar,
} from "@razzia/extensions/server"
import { createPackageFixture } from "@razzia/extensions/testkit/package-fixtures"
import { app, createSocketServer } from "../app"
import { closeAccountDb, getAccountDb } from "../services/account-db"
import { withAccount } from "../services/account-scope"
import { mintToken } from "../services/auth"
import { getPath, getQuizzById, saveQuizz } from "../services/config"
import { readStoredPreviewPackage } from "../services/stored-preview-package"
import { launchNativeGame } from "../services/game-launch"
import { setIo } from "../services/io"
import {
  closePackageStore,
  packageRuntimeSecret,
  packageStore,
} from "../services/package-installation"
import Registry from "../services/registry"
import { closeThemeInstallationStore } from "../services/theme-installation"
import * as packageTransferService from "../services/package-transfers"
import { createFakeIo } from "../test/fake-io"
import { createQuestion, createQuizz } from "../test/fixtures"
const owner = "8495dadc-b7a9-4a1c-a820-685d3b4935c1"
const stranger = "bb946d9b-995e-468c-bfcd-bb2038c7e3d4"
const author = { tenantId: owner, userId: owner, grants: ["author" as const] }
const selectedId = "fixture-arcade"
const siblingId = "fixture-sibling"
let directory = ""
let ownerToken = ""
let strangerToken = ""
let playerToken = ""
function request(
  path: string,
  options: {
    bearer?: string
    cookie?: string
    body?: unknown
    managed?: boolean
  } = {},
) {
  return app.request(`http://localhost${path}`, {
    method: options.body === undefined ? "GET" : "POST",
    headers: {
      Host: "localhost",
      Origin: "http://localhost",
      ...(options.bearer ? { Authorization: `Bearer ${options.bearer}` } : {}),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.body === undefined
        ? {}
        : { "Content-Type": "application/json" }),
      ...(options.managed ? { "X-Tadazz-Session": "managed-client" } : {}),
    },
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  })
}
function prepare(bytes: Buffer, bundle: Record<string, unknown> = {}) {
  const store = packageStore()
  const draft = store.upload(author, bytes, randomUUID())
  store.requestBuild(author, draft.uploadId)
  const job = join(store.tenantRoot(owner), "jobs", draft.uploadId)
  const output = Buffer.from(JSON.stringify(bundle))
  // Trusted worker fixture only. The unmodified real worker is responsible for
  // media decoding/build qualification; real store, routes and Game are tested.
  writeFileSync(join(job, "bundle.json"), output)
  writeFileSync(
    join(job, "result.json"),
    JSON.stringify({
      sourceDigest: draft.sourceDigest,
      outputDigest: packageSha(output),
      mediaValidated: true,
    }),
  )
  store.acceptBuild(author, draft.uploadId)

  return store.details(author, draft.uploadId)
}
async function roomFixture(mixed = false) {
  const fixture = createPackageFixture("theme")
  const sibling = Buffer.from(
    fixture.files
      .get("theme/theme.json")!
      .toString()
      .replaceAll(selectedId, siblingId),
  )
  const privateImage = createPackageFixture("game").files.get(
    "games/assets/q0-a0.png",
  )!
  const files = new Map(fixture.files)
  files.set("theme/sibling.json", sibling)
  files.set("private/unreferenced.png", privateImage)
  const descriptor = fixture.manifest.files.find(
    (f) => f.path === "theme/theme.json",
  )!
  const image = fixture.manifest.files.find(
    (f) => f.path === "shared/backdrop.png",
  )!
  const manifest = {
    ...fixture.manifest,
    contents: [
      ...fixture.manifest.contents,
      {
        kind: "sandboxed-react-theme" as const,
        id: siblingId,
        path: "theme/sibling.json",
        demo: false,
      },
    ],
    files: [
      ...fixture.manifest.files,
      {
        ...descriptor,
        path: "theme/sibling.json",
        bytes: sibling.length,
        sha256: packageSha(sibling),
      },
      {
        ...image,
        path: "private/unreferenced.png",
        bytes: privateImage.length,
        sha256: packageSha(privateImage),
      },
    ],
  }
  const dataImage = `data:image/png;base64,${fixture.files.get(image.path)!.toString("base64")}`
  const selectedEntry = {
    js: `globalThis.fixtureImage=${JSON.stringify(dataImage)};`,
    css: "body{font-family:system-ui}",
    assets: { "shared/backdrop.png": dataImage },
  }
  const receipt = prepare(packPackage(manifest, files), {
    [selectedId]: selectedEntry,
    [siblingId]: { js: "globalThis.siblingOnly=true", css: "", assets: {} },
  })
  packageStore().install(author, receipt.uploadId, receipt.revision, [
    selectedId,
    siblingId,
  ])
  const game = await withAccount(owner, () => {
    mkdirSync(getPath("quizz"), { recursive: true })
    const saved = saveQuizz(
      createQuizz(
        Array.from({ length: mixed ? 4 : 1 }, () => createQuestion()),
      ),
    )
    const quiz = getQuizzById(saved.id)
    const extras = createDefaultQuizExtrasV2(
      quiz.id,
      quiz.questions.map(() => randomUUID()),
      computeCanonicalBaseDigest(quiz),
    )
    extras.defaults.showTheme = {
      id: selectedId,
      version: "1.0.0",
      legacyPolicy: "theme-defaults",
      overrides: {},
    }

    if (mixed) {
      extras.defaults.showTheme = createDefaultShowTheme()
      extras.timeline[1].themeAssignment = {
        round: { id: selectedId, version: "1.0.0" },
      }
      extras.timeline[2].themeAssignment = {
        card: { id: siblingId, version: "1.0.0" },
      }
      extras.timeline[3].themeAssignment = { round: "default" }
      const preview = readStoredPreviewPackage(
        owner,
        nativeBundleToAuthoredShow({ quizz: quiz, extras }),
        [],
      )
      expect(preview?.definitions.map((d) => d.id).sort()).toEqual(
        [selectedId, siblingId].sort(),
      )
      expect(Object.keys(preview?.runtimeUrls ?? {}).sort()).toEqual(
        [`${selectedId}@1.0.0`, `${siblingId}@1.0.0`].sort(),
      )
    }

    writeSidecar(getPath, quiz.id, extras)

    return launchNativeGame({ managerId: owner, quiz })
  })
  const prefix = `pkg_${receipt.sourceDigest.slice(0, 24)}_`

  return {
    game,
    receipt,
    selectedEntry,
    privateImage,
    imageName: `${prefix + image.sha256}.png`,
    privateName: `${prefix + packageSha(privateImage)}.png`,
    runtime: `/api/packages/runtime/${receipt.sourceDigest}/`,
  }
}
beforeEach(async () => {
  closeAccountDb()
  closePackageStore()
  closeThemeInstallationStore()
  directory = mkdtempSync(join(tmpdir(), "tadazz-runtime-security-"))
  vi.stubEnv("CONFIG_PATH", directory)
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  vi.stubEnv("TADAZZ_PACKAGE_INSTALLER_ENABLED", "true")
  vi.stubEnv("TADAZZ_PACKAGE_RUNTIME_ENABLED", "true")
  vi.stubEnv("TADAZZ_BILLING_ENABLED", "false")
  vi.stubEnv("TADAZZ_PACKAGE_PARENT_ORIGIN", "https://parent.example.invalid")
  vi.stubEnv("TADAZZ_PACKAGE_RUNTIME_ORIGIN", "https://runtime.example.invalid")
  vi.stubEnv("JWT_SECRET", "synthetic-runtime-private-store-signing-secret")
  setIo(createFakeIo().io)
  for (const id of [owner, stranger]) {
    getAccountDb()
      .prepare(
        "INSERT INTO accounts(id,email,salt,hash,verified_at,created_at) VALUES(?,?,?,?,?,?)",
      )
      .run(
        id,
        `${id}@example.invalid`,
        "synthetic",
        "synthetic",
        Date.now(),
        Date.now(),
      )
  }
  ownerToken = (await mintToken(owner, "manager")).token
  strangerToken = (await mintToken(stranger, "manager")).token
  playerToken = (await mintToken(randomUUID(), "player")).token
})
afterEach(() => {
  for (const game of Registry.getInstance().getAllGames()) {
    Registry.getInstance().removeGame(game.gameId)
  }
  closePackageStore()
  closeThemeInstallationStore()
  closeAccountDb()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  rmSync(directory, { recursive: true, force: true })
})
afterAll(() => Registry.getInstance().stopCleanupTask())
describe("room and package capability boundaries", () => {
  it("switches between installed package themes in one authorized room and on reverse seeks", async () => {
    const { game, receipt, runtime, privateName } = await roomFixture(true)
    const session: unknown = Reflect.get(game, "extensionSession")

    if (!(session instanceof ExtensionGameSession)) {
      throw new Error("Expected the real room extension session")
    }

    const pin = game.inviteCode
    const roomId = game.gameId
    const defaultId = createDefaultShowTheme().id
    for (const index of [0, 1, 2, 3, 2, 1, 0]) {
      expect(session.coordinator?.restoreQuestionPosition(index)).toBe(true)
      session.onQuestionStart(index)
      const id = [defaultId, selectedId, siblingId, defaultId][index]
      for (const role of ["manager", "player"] as const) {
        const state = session.getStateSnapshot(role, [])
        expect(state.gameId).toBe(roomId)
        expect(state.extras.defaults).toMatchObject({
          showTheme: { id, version: "1.0.0" },
        })

        if (id === defaultId) {
          expect(state.extras.themeDefinitionJson).toBeUndefined()
        } else {
          expect(
            JSON.parse(String(state.extras.themeDefinitionJson)),
          ).toMatchObject({
            id,
            runtime: {
              sourceDigest: receipt.sourceDigest,
              buildDigest: receipt.buildDigest,
            },
          })
        }
      }
      expect(game.inviteCode).toBe(pin)
    }
    for (const id of [selectedId, siblingId]) {
      expect(
        game.canViewRuntimeTheme(
          receipt.sourceDigest,
          id,
          receipt.buildDigest!,
        ),
      ).toBe(true)
      expect(
        game.canViewRuntimeTheme(receipt.sourceDigest, id, "wrong-build"),
      ).toBe(false)
      const response = await request(`${runtime + id}?roomId=${roomId}`)
      expect(response.status).toBe(200)
      const url = new URL(
        (
          (await response.json()) as {
            url: string
          }
        ).url,
      )
      const access = readRuntimeAccess(
        packageStore(),
        url.searchParams.get("ticket")!,
        packageRuntimeSecret(),
      )
      expect(Object.keys(access.bundle)).toEqual([id])
    }
    const display = await request(`/api/games/${roomId}/display-media`)
    const [cookie] = display.headers
      .getSetCookie()
      .find((c) => c.startsWith("tdz_room="))!
      .split(";")
    expect(
      (await request(`/api/media/raw/${privateName}`, { cookie })).status,
    ).toBe(404)
  })
  it("keeps a public locked-room projector and its selected assets without admitting sibling themes", async () => {
    const { game, receipt, runtime, selectedEntry, imageName, privateName } =
      await roomFixture()
    game.setLocked(true)
    const display = await request(`/api/games/${game.gameId}/display-media`)
    expect(display.status).toBe(200)
    const roomCookie = display.headers
      .getSetCookie()
      .find((c) => c.startsWith("tdz_room="))!
    expect(roomCookie).toContain("Path=/media")
    expect(roomCookie).toContain("HttpOnly")
    const [cookie] = roomCookie.split(";")
    expect(
      (await request(`/api/media/raw/${imageName}`, { cookie })).status,
    ).toBe(200)
    expect(
      (await request(`/api/media/raw/${privateName}`, { cookie })).status,
    ).toBe(404)
    expect(
      game.canViewRuntimeTheme(
        receipt.sourceDigest,
        selectedId,
        receipt.buildDigest!,
      ),
    ).toBe(true)
    expect(
      game.canViewRuntimeTheme(
        receipt.sourceDigest,
        selectedId,
        "different-build",
      ),
    ).toBe(false)
    for (const bearer of [undefined, ownerToken, strangerToken]) {
      const accepted = await request(
        `${runtime + selectedId}?roomId=${game.gameId}`,
        { bearer },
      )
      expect(accepted.status).toBe(200)
      const url = new URL(
        (
          (await accepted.json()) as {
            url: string
          }
        ).url,
      )
      const access = readRuntimeAccess(
        packageStore(),
        url.searchParams.get("ticket")!,
        packageRuntimeSecret(),
      )
      expect(access.scope).toBe("theme")
      expect(Object.keys(access.bundle)).toEqual([selectedId])
      expect(access.bundle[selectedId]).toEqual(selectedEntry)
      expect(
        sandboxDocument(
          selectedEntry.js,
          selectedEntry.css,
          "https://parent.example.invalid",
        ).html,
      ).toContain(selectedEntry.assets["shared/backdrop.png"])
      const denied = await request(
        `${runtime + siblingId}?roomId=${game.gameId}`,
        { bearer },
      )
      expect(denied.status).toBe(404)
    }
  })
  it("keeps owner previews separate and fails closed for missing rooms and managed-client sessions", async () => {
    const { runtime } = await roomFixture()
    expect(
      (await request(runtime + siblingId, { bearer: ownerToken })).status,
    ).toBe(200)
    expect(
      (await request(runtime + siblingId, { bearer: strangerToken })).status,
    ).toBe(404)
    expect((await request(runtime + selectedId)).status).toBe(401)
    expect(
      (
        await request(`${runtime + selectedId}?roomId=${randomUUID()}`, {
          bearer: ownerToken,
        })
      ).status,
    ).toBe(404)
    expect(
      (
        await request(runtime + selectedId, {
          bearer: ownerToken,
          managed: true,
        })
      ).status,
    ).toBe(401)
  })
  it("prevents render-ticket replay as a package-wide media preview while keeping manager preview intact", async () => {
    const { game, receipt, runtime, privateName, privateImage } =
      await roomFixture()
    const response = await request(
      `${runtime + selectedId}?roomId=${game.gameId}`,
    )
    const url = new URL(
      (
        (await response.json()) as {
          url: string
        }
      ).url,
    )
    const renderTicket = url.searchParams.get("ticket")!
    const denied = await request(`/api/media/raw/${privateName}`, {
      cookie: `tdz_theme_preview=pkg.${renderTicket}`,
    })
    expect(denied.status).toBe(401)
    const preview = issueRuntimeAccess(
      packageStore(),
      author,
      receipt.uploadId,
      packageRuntimeSecret(),
    )
    const accepted = await request(`/api/media/raw/${privateName}`, {
      cookie: `tdz_theme_preview=pkg.${preview}`,
    })
    expect(accepted.status).toBe(200)
    expect(Buffer.from(await accepted.arrayBuffer())).toEqual(privateImage)
  })
  it("checks an invitation without issuing media authority, then grants media after a successful join", async () => {
    const { game, imageName } = await roomFixture()
    const checked = await request("/api/games/check", {
      body: { inviteCode: game.inviteCode },
    })
    expect(checked.status).toBe(200)
    expect(await checked.json()).toEqual({ generatedUsernames: false })
    expect(checked.headers.getSetCookie()).toEqual([])
    const joined = await request("/api/games/join", {
      bearer: playerToken,
      body: { inviteCode: game.inviteCode, username: "Synthetic player" },
    })
    expect(joined.status).toBe(200)
    const [cookie] = joined.headers
      .getSetCookie()
      .find((c) => c.startsWith("tdz_room="))!
      .split(";")
    expect(
      (await request(`/api/media/raw/${imageName}`, { cookie })).status,
    ).toBe(200)
    game.setLocked(true)
    const denied = await request("/api/games/join", {
      bearer: playerToken,
      body: { inviteCode: game.inviteCode, username: "Synthetic player" },
    })
    expect(denied.status).toBe(403)
    expect(denied.headers.getSetCookie()).toEqual([])
  })
  it("rejects short-code spectator lookup over the real socket transport and retains locked UUID display", async () => {
    const { game } = await roomFixture()
    game.setLocked(true)
    const server = createAdaptorServer({ fetch: app.fetch })
    const io = createSocketServer(server)
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve)
    })
    const socket = connect(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      {
        path: "/ws",
        transports: ["websocket"],
        auth: { token: playerToken },
        reconnection: false,
        autoConnect: false,
        forceNew: true,
      },
    )
    const event = (name: string) =>
      new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Missing socket event: ${name}`)),
          5000,
        )
        socket.once(name, (value: unknown) => {
          clearTimeout(timer)
          resolve(value)
        })
      })

    try {
      const connected = event("connect")
      socket.connect()
      await connected
      const denied = event(EVENTS.GAME.ERROR_MESSAGE)
      socket.emit(EVENTS.SPECTATOR.JOIN, { inviteCode: game.inviteCode })
      expect(await denied).toBe("errors:invalidRequest")
      expect(game.getSpectatorCount()).toBe(0)
      const joined = event(EVENTS.SPECTATOR.SUCCESS_JOIN)
      socket.emit(EVENTS.SPECTATOR.JOIN, { gameId: game.gameId })
      expect(await joined).toMatchObject({ gameId: game.gameId })
      expect(game.getSpectatorCount()).toBe(1)
    } finally {
      socket.disconnect()
      await io.close()
      setIo(createFakeIo().io)
    }
  })
  it("sets Secure for both authenticated package preview cookies behind an HTTPS-terminating proxy", async () => {
    vi.stubEnv("NODE_ENV", "production")
    for (const kind of ["declarative", "complete"] as const) {
      const receipt = prepare(createPackageFixture(kind, kind).bytes)
      const suffix =
        kind === "declarative"
          ? "/preview/fixture-declarative"
          : "/games/demo-game-1/preview"
      const response = await request(
        `/api/packages/uploads/${receipt.uploadId}${suffix}`,
        { bearer: ownerToken },
      )
      expect(response.status).toBe(200)
      const cookie = response.headers
        .getSetCookie()
        .find((c) => c.startsWith("tdz_theme_preview="))
      expect(cookie).toContain("Secure")
      expect(cookie).toContain("HttpOnly")
      expect(cookie).toContain("SameSite=Lax")
      expect(cookie).toContain("Path=/media")
    }
  })
})

describe("package content-label representation", () => {
  it("keeps old receipt JSON exact and adds labels only for the negotiated owner read", async () => {
    const draft = packageStore().upload(
      author,
      createPackageFixture("game").bytes,
      randomUUID(),
    )
    const pathname = `/api/packages/uploads/${draft.uploadId}`
    const legacy = await request(pathname, { bearer: ownerToken })
    expect(legacy.status).toBe(200)
    const oldBody: unknown = await legacy.json()

    if (
      typeof oldBody !== "object" ||
      oldBody === null ||
      Array.isArray(oldBody)
    ) {
      throw new Error("Expected the raw package receipt object")
    }

    expect(oldBody).not.toHaveProperty("contentLabels")
    const labelled = await request(`${pathname}?contentLabels=1`, {
      bearer: ownerToken,
    })
    expect(labelled.status).toBe(200)
    expect(await labelled.json()).toEqual({
      ...oldBody,
      contentLabels: [
        {
          id: "demo-game-1",
          kind: "game",
          displayName: "Package arcade game 1",
        },
      ],
    })
    const foreign = await request(`${pathname}?contentLabels=1`, {
      bearer: strangerToken,
    })
    expect(foreign.status).toBe(404)
  })

  it("preserves strict consent keys and enriches only the original selected content", async () => {
    const draft = packageStore().upload(
      author,
      createPackageFixture("complete").bytes,
      randomUUID(),
    )
    const transfers = new PackageTransferStore(
      join(directory, "content-label-consents"),
      packageRuntimeSecret(),
    )
    vi.spyOn(packageTransferService, "packageTransfers").mockReturnValue(
      transfers,
    )

    try {
      const intent = transfers.installIntent(owner, {
        uploadId: draft.uploadId,
        revision: draft.revision,
        sourceDigest: draft.sourceDigest,
        buildDigest: draft.buildDigest,
        selectedContentIds: ["demo-game-2"],
        idempotencyKey: randomUUID(),
      })
      const pathname = `/api/packages/save-consents/${intent.requestId}`
      const legacy = await request(pathname, { bearer: ownerToken })
      expect(legacy.status).toBe(200)
      const oldBody: unknown = await legacy.json()

      if (
        typeof oldBody !== "object" ||
        oldBody === null ||
        Array.isArray(oldBody) ||
        !("contents" in oldBody)
      ) {
        throw new Error("Expected the raw consent object and contents")
      }

      expect(Object.keys(oldBody).sort()).toEqual(
        [
          "requestId",
          "uploadId",
          "revision",
          "sourceDigest",
          "buildDigest",
          "title",
          "contents",
          "reviewed",
          "canInstall",
          "expiresAt",
          "outcome",
        ].sort(),
      )
      expect(oldBody.contents).toEqual([{ id: "demo-game-2", kind: "game" }])

      const labelled = await request(`${pathname}?contentLabels=1`, {
        bearer: ownerToken,
      })
      expect(labelled.status).toBe(200)
      expect(await labelled.json()).toEqual({
        ...oldBody,
        contents: [
          {
            id: "demo-game-2",
            kind: "game",
            displayName: "Package arcade game 2",
          },
        ],
      })
      expect(
        transfers.readInstallIntent(owner, intent.requestId).outcome,
      ).toBeNull()
      const foreign = await request(`${pathname}?contentLabels=1`, {
        bearer: strangerToken,
      })
      expect(foreign.status).toBe(404)
    } finally {
      transfers.close()
    }
  })

  it("rejects unsupported or repeated preferences before package mutations", async () => {
    const store = packageStore()
    const fixture = createPackageFixture("game")
    const draft = store.upload(author, fixture.bytes, randomUUID())
    const upload = vi.spyOn(store, "upload")
    const install = vi.spyOn(store, "install")
    for (const query of [
      "contentLabels=",
      "contentLabels=0",
      "contentLabels=2",
      "contentLabels=1&contentLabels=1",
    ]) {
      const response = await request(
        `/api/packages/uploads/${draft.uploadId}?${query}`,
        { bearer: ownerToken },
      )
      expect(response.status).toBe(422)
      expect(await response.json()).toEqual({
        error: "PACKAGE_CONTENT_LABELS_VERSION",
      })
    }
    const invalidUpload = await app.request(
      "http://localhost/api/packages/uploads?contentLabels=2",
      {
        method: "POST",
        headers: {
          Host: "localhost",
          Origin: "http://localhost",
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/octet-stream",
          "Idempotency-Key": randomUUID(),
        },
        body: Uint8Array.from(fixture.bytes),
      },
    )
    expect(invalidUpload.status).toBe(422)
    const invalidInstall = await request(
      `/api/packages/uploads/${draft.uploadId}/install?contentLabels=2`,
      {
        bearer: ownerToken,
        body: {
          expectedRevision: draft.revision,
          selected: ["demo-game-1"],
          useClassicWhenThemeSkipped: false,
        },
      },
    )
    expect(invalidInstall.status).toBe(422)
    expect(upload).not.toHaveBeenCalled()
    expect(install).not.toHaveBeenCalled()
    expect(store.details(author, draft.uploadId)).toEqual(draft)
  })
})

describe("private customer design isolation", () => {
  const privateId = "yhs-atelier"
  const pin = { id: privateId, version: "1.0.0" }

  function installPrivateDesign() {
    const fixture = createPackageFixture("theme")
    const theme = Buffer.from(
      fixture.files
        .get("theme/theme.json")!
        .toString()
        .replaceAll(selectedId, privateId),
    )
    const files = new Map(fixture.files).set("theme/theme.json", theme)
    const receipt = prepare(
      packPackage(
        {
          ...fixture.manifest,
          contents: fixture.manifest.contents.map((content) => ({
            ...content,
            id: privateId,
          })),
          files: fixture.manifest.files.map((file) =>
            file.path === "theme/theme.json"
              ? { ...file, bytes: theme.length, sha256: packageSha(theme) }
              : file,
          ),
        },
        files,
      ),
      {
        [privateId]: {
          js: "globalThis.privateDesign=true",
          css: "",
          assets: {},
        },
      },
    )
    packageStore().install(author, receipt.uploadId, receipt.revision, [
      privateId,
    ])
    const image = fixture.manifest.files.find(
      (file) => file.path === "shared/backdrop.png",
    )!

    return {
      receipt,
      mediaName: `pkg_${receipt.sourceDigest.slice(0, 24)}_${image.sha256}.png`,
    }
  }

  function savePinnedGame(account: string) {
    return withAccount(account, () => {
      mkdirSync(getPath("quizz"), { recursive: true })
      const { id } = saveQuizz(createQuizz([createQuestion()]))
      const quiz = getQuizzById(id)
      const extras = createDefaultQuizExtrasV2(
        id,
        quiz.questions.map(() => randomUUID()),
        computeCanonicalBaseDigest(quiz),
      )
      extras.defaults.showTheme = {
        ...pin,
        legacyPolicy: "theme-defaults",
        overrides: {},
      }
      writeSidecar(getPath, id, extras)

      return quiz
    })
  }

  it("never lists, previews, serves or launches it for an ordinary customer", async () => {
    vi.stubEnv("TADAZZ_INLINE_GAME_PREVIEW_ENABLED", "true")
    const { receipt, mediaName } = installPrivateDesign()
    const { sourceDigest, uploadId } = receipt
    const secrets = [privateId, sourceDigest, uploadId, mediaName]
    const quiz = await savePinnedGame(stranger)
    const body = async (path: string, options = {}) => {
      const response = await request(path, {
        bearer: strangerToken,
        ...options,
      })

      return { status: response.status, text: await response.text() }
    }

    for (const path of [
      "/api/themes/catalog",
      "/api/packages",
      "/api/extensions/catalogue",
      "/api/extensions/catalogue/questions",
      "/api/extensions/media/catalog",
      "/api/media",
      "/api/quizz",
    ]) {
      const { status, text } = await body(path)
      expect([path, status]).toEqual([path, 200])
      for (const secret of secrets) {
        expect(text).not.toContain(secret)
      }
    }

    for (const path of [
      `/api/packages/runtime/${sourceDigest}/${privateId}`,
      `/api/packages/uploads/${uploadId}`,
      `/api/packages/uploads/${uploadId}/preview/${privateId}`,
      `/api/extensions/preview/public/${privateId}`,
      `/api/extensions/preview/public-media/${privateId}/${sourceDigest}/${mediaName}`,
    ]) {
      const { status, text } = await body(path)
      expect([path, status]).toEqual([path, 404])
      expect(text).not.toContain(mediaName)
    }

    expect(
      (await body(`/api/packages/uploads/${uploadId}/export`, { body: {} }))
        .status,
    ).toBe(404)
    expect(
      (
        await body(`/api/extensions/catalogue/${privateId}/install`, {
          body: {},
        })
      ).status,
    ).toBe(404)
    // Naming the private design directly grants neither its definition nor art.
    for (const [path, options] of [
      [`/api/extensions/preview/quizzes/${quiz.id}`, {}],
      [`/api/extensions/preview/quizzes/${quiz.id}/theme`, { body: pin }],
      [
        "/api/extensions/preview/assets",
        { body: { urls: [`/media/${mediaName}`] } },
      ],
    ] as const) {
      const { status, text } = await body(path, options)
      expect([path, status >= 400 && status < 500]).toEqual([path, true])
      expect(text).toBe('{"error":"Preview unavailable"}')
    }
    const workspace = await app.request("http://localhost/api/packages", {
      headers: {
        Host: "localhost",
        Authorization: `Bearer ${strangerToken}`,
        "X-Tadazz-Workspace": owner,
      },
    })
    expect(workspace.status).toBe(404)

    for (const cookie of [undefined, `tdz_media_auth=${strangerToken}`]) {
      const media = await request(`/api/media/raw/${mediaName}`, { cookie })
      expect(media.status).toBe(cookie ? 404 : 401)
    }

    // A forged saved pin cannot resolve another account's private design.
    const game = await withAccount(stranger, () =>
      launchNativeGame({ managerId: stranger, quiz }),
    )
    const session: unknown = Reflect.get(game, "extensionSession")

    if (!(session instanceof ExtensionGameSession)) {
      throw new Error("Expected the real room extension session")
    }

    expect(
      session.getStateSnapshot("manager", []).extras.themeDefinitionJson,
    ).toBeUndefined()
    expect(game.canViewMedia(mediaName)).toBe(false)
    expect(
      (
        await body(
          `/api/packages/runtime/${sourceDigest}/${privateId}?roomId=${game.gameId}`,
        )
      ).status,
    ).toBe(404)
  })

  it("keeps the owner's saved game working without offering the design as a new choice", async () => {
    const { receipt, mediaName } = installPrivateDesign()
    const response = await request("/api/themes/catalog", {
      bearer: ownerToken,
    })
    const catalog = (await response.json()) as {
      definitions: Array<{ id: string; version: string }>
      available: Array<{ id: string }>
    }
    expect(catalog.definitions).toContainEqual(expect.objectContaining(pin))
    expect(catalog.available.some(({ id }) => id === privateId)).toBe(false)

    const quiz = await savePinnedGame(owner)
    const game = await withAccount(owner, () =>
      launchNativeGame({ managerId: owner, quiz }),
    )
    const session: unknown = Reflect.get(game, "extensionSession")

    if (!(session instanceof ExtensionGameSession)) {
      throw new Error("Expected the real room extension session")
    }

    expect(
      JSON.parse(
        String(
          session.getStateSnapshot("manager", []).extras.themeDefinitionJson,
        ),
      ),
    ).toMatchObject(pin)
    expect(game.canViewMedia(mediaName)).toBe(true)
    expect(
      (
        await request(
          `/api/packages/runtime/${receipt.sourceDigest}/${privateId}`,
          { bearer: ownerToken },
        )
      ).status,
    ).toBe(200)
    expect(
      (
        await request(`/api/media/raw/${mediaName}`, {
          cookie: `tdz_media_auth=${ownerToken}`,
        })
      ).status,
    ).toBe(200)
  })
})
