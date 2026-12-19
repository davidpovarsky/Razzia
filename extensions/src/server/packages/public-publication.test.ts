import { computeCanonicalBaseDigest } from "../../core/index"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { randomUUID } from "node:crypto"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  PUBLIC_PACKAGE_TARGETS,
  type PublicPackageCatalogueId,
} from "../../core/packages/publication-paths"
import {
  assertPublishedPackagePreview,
  publishedPackagePreviewContextSchema,
} from "../../core/show-library/public-package-publication"
import { canonicalJson } from "../../core/show-library/digest"
import { packageManifestSchema } from "../../core/packages/manifest"
import type { ShowThemeDefinition } from "../../core/show-themes/definition"
import { createPackageFixture } from "../../testkit/package-fixtures"
import { packPackage, packageSha, unpackPackage } from "./archive"
import {
  preparePublicPackagePublication,
  readPublicPackageMedia,
  readPublicPackagePublication,
  readPublicPackageRuntime,
} from "./public-publication"
import { publishReviewedPublicPackage } from "./public-publisher"
import {
  readConfiguredPublicMedia,
  readConfiguredPublicRuntime,
} from "./public-configuration"
import { PackageStore } from "./store"
import type { ThemePrincipal } from "../show-themes/review"
import type { StorageInjections } from "../storage/sidecar"
import { CompositeStorageService } from "../storage/service"
import { installPublicCatalogueGame } from "../api/public-catalogue-install"
import { createExtensionRoutes } from "../api/routes"

const roots: string[] = []
const stores: PackageStore[] = []
const runtimeOrigin = "https://packages.example.test"

afterEach(() => {
  vi.unstubAllEnvs()
  stores.splice(0).forEach((store) => {
    store.close()
  })
  roots.splice(0).forEach((root) => {
    fs.rmSync(root, { recursive: true, force: true })
  })
})

/** Synthetic trusted-worker and review doubles; never acceptance of the real SDK art. */
function fixture(catalogueId: PublicPackageCatalogueId = "number-quest") {
  const target = PUBLIC_PACKAGE_TARGETS[catalogueId]
  const packageFixture = createPackageFixture(
    "theme",
    "public-contract",
    target.version,
  )
  const [content] = packageFixture.manifest.contents
  const descriptorBytes = packageFixture.files.get(content.path)

  if (!descriptorBytes) {
    throw new Error("Missing synthetic descriptor")
  }

  const descriptor = JSON.parse(
    descriptorBytes
      .toString()
      .replaceAll(`${content.id}.`, `${target.themeId}.`),
  ) as ShowThemeDefinition
  descriptor.id = target.themeId
  descriptor.version = target.version
  const replacement = Buffer.from(JSON.stringify(descriptor))
  packageFixture.files.set(content.path, replacement)
  const manifest = packageManifestSchema.parse({
    ...packageFixture.manifest,
    id: target.packageId,
    version: target.version,
    contents: [{ ...content, id: target.themeId }],
    files: packageFixture.manifest.files.map((file) =>
      file.path === content.path
        ? {
            ...file,
            sha256: packageSha(replacement),
            bytes: replacement.length,
          }
        : file,
    ),
  })
  const source = packPackage(manifest, packageFixture.files)
  // Match the real worker's complete entry, including embedded source media.
  const assets: Record<string, string> = {}
  const mime: Record<string, string> = {
    png: "image/png",
    json: "application/json",
  }

  for (const file of manifest.files.filter((entry) =>
    ["image", "font", "lottie"].includes(entry.kind),
  )) {
    const bytes = packageFixture.files.get(file.path)
    const type = mime[file.path.split(".").at(-1) ?? ""]

    if (!bytes || !type) {
      throw new Error("Missing synthetic embedded media")
    }

    assets[file.path] = `data:${type};base64,${bytes.toString("base64")}`
  }

  const compiledEntry = { js: "void 0;", css: ":root { color: red }", assets }
  const build = Buffer.from(JSON.stringify({ [target.themeId]: compiledEntry }))
  const input = {
    catalogueId,
    runtimeOrigin,
    source,
    build,
    buildReceipt: {
      sourceDigest: packageSha(source),
      outputDigest: packageSha(build),
      mediaValidated: true,
    },
    qaEvidence: Buffer.from(
      "Synthetic unit review only; real SDK qualification pending",
    ),
  }
  const record = preparePublicPackagePublication(input)
  const review = {
    formatVersion: 1,
    publication: record.publication,
    reviewer: "independent-synthetic-reviewer",
    reviewedAt: "2026-12-11T00:00:00.000Z",
    rightsReviewed: true,
    contentReviewed: true,
    accessibilityReviewed: true,
    performanceReviewed: true,
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "public-sdk-"))
  roots.push(root)

  return {
    ...input,
    compiledEntry,
    review,
    record,
    root: path.join(root, "published"),
    parent: root,
  }
}

function published(catalogueId: PublicPackageCatalogueId = "number-quest") {
  const input = fixture(catalogueId)
  const output = publishReviewedPublicPackage(input)
  const value = readPublicPackagePublication(input)

  if (!value) {
    throw new Error("Synthetic publication unavailable")
  }

  return { input, output, value }
}

function enable(root: string) {
  vi.stubEnv("TADAZZ_PUBLIC_PACKAGE_ROOT", root)
  vi.stubEnv("TADAZZ_PACKAGE_RUNTIME_ORIGIN", runtimeOrigin)
  vi.stubEnv("TADAZZ_PACKAGE_PARENT_ORIGIN", "https://app.example.test")
  vi.stubEnv("TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED", "true")
  vi.stubEnv("TADAZZ_INLINE_GAME_PREVIEW_ENABLED", "true")
}

function account(root: string, store: PackageStore, owner: string) {
  const quizzes = new Map<string, Record<string, unknown>>()
  const principal: ThemePrincipal = {
    tenantId: owner,
    userId: owner,
    grants: ["author"],
  }
  const injections: StorageInjections = {
    getPath: (relative = "") => path.join(root, owner, relative),
    getQuizzById: (id) => {
      const value = quizzes.get(id)

      if (!value) {
        throw new Error("Not found")
      }

      return structuredClone(value)
    },
    saveQuizz: (input) => {
      const id = randomUUID()
      quizzes.set(id, { ...(input as Record<string, unknown>), id })

      return { id }
    },
    updateQuizz: (id, input) => {
      quizzes.set(id, { ...(input as Record<string, unknown>), id })

      return { id }
    },
    deleteQuizz: (id) => {
      quizzes.delete(id)
    },
    getThemeDefinitions: () => store.catalog(owner),
    getInstalledAssets: () =>
      store.catalog(owner).flatMap((theme) => theme.assets),
    installPublicPackage: (publication) => {
      store.installPublicPackage(principal, publication)
    },
  }

  return { quizzes, injections, principal }
}

function nativeStore(root: string) {
  const store = new PackageStore(
    path.join(root, "private-packages"),
    "synthetic-native-signing-key-with-more-than-32-characters",
    (tenant) => path.join(root, "accounts", tenant),
  )
  stores.push(store)

  return store
}

describe("explicit reviewed public SDK publication", () => {
  it.each([
    "number-quest",
    "time-travellers",
    "office-plot-twist",
    "staff-party",
  ] as const)(
    "binds %s to the exact source, compiled theme, authored show and public inventory",
    (catalogueId) => {
      const { input, output, value } = published(catalogueId)
      const pin = value.context.publication
      expect(pin).toMatchObject({
        catalogueId,
        sourceDigest: packageSha(input.source),
        buildDigest: packageSha(input.build),
        runtimeOrigin,
      })
      expect(value.context.publicationDigest).toBe(output.publicationDigest)
      expect(value.show.defaults?.showTheme).toMatchObject({
        id: pin.themeId,
        version: pin.themeVersion,
      })
      expect(Object.keys(value.context).sort()).toEqual([
        "assets",
        "definitions",
        "kind",
        "publication",
        "publicationDigest",
        "runtimeUrls",
      ])
      const compiled: unknown = JSON.parse(input.build.toString())

      if (
        typeof compiled !== "object" ||
        compiled === null ||
        Array.isArray(compiled)
      ) {
        throw new Error("Expected the synthetic compiled entry map")
      }

      const expectedRuntime: unknown = Reflect.get(compiled, pin.themeId)
      expect(readPublicPackageRuntime(value, pin.themeId)).toEqual(
        expectedRuntime,
      )
      expect(
        Object.keys(readPublicPackageRuntime(value, pin.themeId).assets).sort(),
      ).toEqual(["shared/backdrop.png", "shared/intro.json"])
      const [asset] = value.context.assets
      const media = readPublicPackageMedia(value, asset.url)
      expect(media).not.toBeNull()
      expect(packageSha(media?.bytes ?? Buffer.alloc(0))).toBe(asset.sha256)
      expect(media?.bytes.length).toBe(asset.bytes)
      expect(
        readPublicPackageMedia(value, "/media/private-customer.png"),
      ).toBeNull()
      expect(() => readPublicPackageRuntime(value, "another-theme")).toThrow()
    },
  )

  it("rejects unreviewed or unbuilt input before creating any publication directory", () => {
    const input = fixture()
    expect(() =>
      publishReviewedPublicPackage({
        ...input,
        review: { ...input.review, performanceReviewed: false },
      }),
    ).toThrow()
    expect(() =>
      publishReviewedPublicPackage({
        ...input,
        buildReceipt: { ...input.buildReceipt, mediaValidated: false },
      }),
    ).toThrow()
    expect(() =>
      publishReviewedPublicPackage({
        ...input,
        build: Buffer.from("{}"),
      }),
    ).toThrow()
    const mismatched = Buffer.from(
      JSON.stringify({
        [input.record.publication.themeId]: {
          ...input.compiledEntry,
          assets: {
            ...input.compiledEntry.assets,
            "shared/backdrop.png": "data:image/png;base64,AAAA",
          },
        },
      }),
    )
    expect(() =>
      preparePublicPackagePublication({
        ...input,
        build: mismatched,
        buildReceipt: {
          ...input.buildReceipt,
          outputDigest: packageSha(mismatched),
        },
      }),
    ).toThrow("PUBLIC_PACKAGE_EMBEDDED_ASSET_PIN")
    expect(fs.existsSync(input.root)).toBe(false)
  })

  it("rejects a changed source under an already published package version", () => {
    const { input, value } = published()
    const other = fixture()
    const changedSource = Buffer.from(other.source)
    changedSource[0] ^= 1
    expect(() =>
      publishReviewedPublicPackage({
        ...other,
        root: input.root,
        source: changedSource,
      }),
    ).toThrow()
    const unpacked = unpackPackage(other.source)
    const validChangedSource = packPackage(
      {
        ...unpacked.manifest,
        displayName: "Different valid source, same version",
      },
      unpacked.files,
    )
    const changedInput = {
      ...other,
      root: input.root,
      source: validChangedSource,
      buildReceipt: {
        ...other.buildReceipt,
        sourceDigest: packageSha(validChangedSource),
      },
    }
    const changedRecord = preparePublicPackagePublication(changedInput)
    expect(() =>
      publishReviewedPublicPackage({
        ...changedInput,
        review: { ...other.review, publication: changedRecord.publication },
      }),
    ).toThrow("PUBLIC_PACKAGE_VERSION_COLLISION")
    const otherBuild = Buffer.from(
      JSON.stringify({
        [other.record.publication.themeId]: {
          ...other.compiledEntry,
          js: "void 1;",
          css: "",
        },
      }),
    )
    const changed = {
      ...other,
      root: input.root,
      build: otherBuild,
      buildReceipt: {
        ...other.buildReceipt,
        outputDigest: packageSha(otherBuild),
      },
    }
    const record = preparePublicPackagePublication(changed)
    expect(() =>
      publishReviewedPublicPackage({
        ...changed,
        review: { ...other.review, publication: record.publication },
      }),
    ).toThrow("PUBLIC_PACKAGE_VERSION_COLLISION")
    expect(readPublicPackagePublication(input)?.context.publicationDigest).toBe(
      value.context.publicationDigest,
    )
  })

  it.each(["source.tadazz", "bundle.json", "qa-evidence"] as const)(
    "refuses retained %s byte drift",
    (filename) => {
      const { input, output } = published()
      fs.appendFileSync(
        path.join(input.root, output.publicationDigest, filename),
        "changed",
      )
      expect(() => readPublicPackagePublication(input)).toThrow()
    },
  )

  it("pins the dedicated runtime origin and never accepts private context authority", () => {
    const { input, value } = published()
    const context = structuredClone(value.context)
    context.runtimeUrls[context.publication.themeId] = context.runtimeUrls[
      context.publication.themeId
    ].replace(runtimeOrigin, "https://other.example.test")
    expect(
      publishedPackagePreviewContextSchema.safeParse(context).success,
    ).toBe(false)
    expect(
      publishedPackagePreviewContextSchema.safeParse({
        ...value.context,
        uploadId: "private-upload",
      }).success,
    ).toBe(false)
    expect(() =>
      readPublicPackagePublication({
        ...input,
        runtimeOrigin: "https://other.example.test",
      }),
    ).toThrow()
    expect(() =>
      assertPublishedPackagePreview({
        packageContext: value.context,
        source: {
          kind: "published-demo",
          catalogueId: "number-quest",
          immutableRevision: value.context.publicationDigest,
        },
        show: { ...value.show, title: "Changed after review" },
      }),
    ).toThrow()
  })

  it("withdraws preview, runtime and media without resolving an account or writing", () => {
    const { input, value } = published()
    enable(input.root)
    const [asset] = value.context.assets
    expect(readConfiguredPublicMedia(asset.url)?.bytes.length).toBe(asset.bytes)
    const indexPath = path.join(input.root, "index.json")
    const index = JSON.parse(fs.readFileSync(indexPath, "utf8")) as {
      entries: Array<{ enabled: boolean }>
    }
    index.entries.forEach((entry) => {
      entry.enabled = false
    })
    fs.writeFileSync(indexPath, JSON.stringify(index))
    const before = fs.readFileSync(indexPath)
    expect(readPublicPackagePublication(input)).toBeNull()
    expect(
      readConfiguredPublicRuntime(value.context.publicationDigest),
    ).toBeNull()
    expect(readConfiguredPublicMedia(asset.url)).toBeNull()
    expect(fs.readFileSync(indexPath)).toEqual(before)
  })

  it("uses the normal author boundary, exact native build and idempotent install", () => {
    const { input, value } = published()
    const store = nativeStore(input.parent)
    const owner = account(input.parent, store, "owner")
    expect(() =>
      store.installPublicPackage(
        {
          ...owner.principal,
          grants: [],
        },
        value,
      ),
    ).toThrow()
    expect(store.list(owner.principal)).toEqual([])
    const first = store.installPublicPackage(owner.principal, value)
    const second = store.installPublicPackage(owner.principal, value)
    expect(second.uploadId).toBe(first.uploadId)
    expect(second.revision).toBe(first.revision)
    expect(second.phase).toBe("installed")
    expect(second.reviewed).toBe(false)
    expect(store.catalog("owner")[0].runtime).toMatchObject({
      sourceDigest: value.context.publication.sourceDigest,
      buildDigest: value.context.publication.buildDigest,
    })
    expect(fs.existsSync(path.join(store.tenantRoot("owner"), "jobs"))).toBe(
      false,
    )
    expect(() =>
      store.installPublicPackage(owner.principal, structuredClone(value)),
    ).toThrow("PUBLIC_PACKAGE_UNVERIFIED")
  })

  it("rejects a same-version account collision without overwriting its source or revision", () => {
    const { input, value } = published()
    const store = nativeStore(input.parent)
    const owner = account(input.parent, store, "owner")
    const first = store.upload(
      owner.principal,
      input.source,
      "synthetic-original-upload",
    )
    store.requestBuild(owner.principal, first.uploadId)
    const job = path.join(store.tenantRoot("owner"), "jobs", first.uploadId)
    const otherBuild = Buffer.from(
      JSON.stringify({
        [value.context.publication.themeId]: {
          ...input.compiledEntry,
          js: "void 2;",
          css: "",
        },
      }),
    )
    fs.writeFileSync(path.join(job, "bundle.json"), otherBuild)
    fs.writeFileSync(
      path.join(job, "result.json"),
      JSON.stringify({
        sourceDigest: first.sourceDigest,
        outputDigest: packageSha(otherBuild),
        mediaValidated: true,
      }),
    )
    store.acceptBuild(owner.principal, first.uploadId)
    const before = store.details(owner.principal, first.uploadId)
    expect(() => store.installPublicPackage(owner.principal, value)).toThrow(
      "PUBLIC_PACKAGE_VERSION_COLLISION",
    )
    expect(store.details(owner.principal, first.uploadId)).toEqual(before)
  })

  it("keeps Staff Party guidance private and installs the reviewed editable theme", () => {
    const id = "staff-party"
    const { input, value } = published(id)
    enable(input.root)
    vi.stubEnv("TADAZZ_PUBLIC_PACKAGE_IDS", id)
    expect(JSON.stringify(value.show)).not.toContain(
      "REQUIRES CREATOR CUSTOMIZATION",
    )
    const store = nativeStore(input.parent)
    const owner = account(input.parent, store, "staff")
    const { quizzId } = installPublicCatalogueGame(owner.injections, id)
    const saved = new CompositeStorageService(
      owner.injections,
    ).getCompositeQuiz(quizzId)
    expect(saved.quizz.questions).toHaveLength(34)

    if (saved.extras?.schemaVersion !== 2) {
      throw new Error("Missing Staff Party settings")
    }

    expect(saved.extras.defaults.showTheme?.id).toBe("staff-party-original")
    expect(JSON.stringify(saved)).toContain("REQUIRES CREATOR CUSTOMIZATION")
    expect(installPublicCatalogueGame(owner.injections, id)).toMatchObject({
      quizzId,
      created: false,
    })
  })

  it("saves and reopens the Office edition with its native renderer and editable media", () => {
    const id = "office-plot-twist"
    const { input, value } = published(id)
    enable(input.root)
    const store = nativeStore(input.parent)
    const owner = account(input.parent, store, "office")
    const { quizzId } = installPublicCatalogueGame(owner.injections, id)
    const service = new CompositeStorageService(owner.injections)
    const original = service.getCompositeQuiz(quizzId)

    if (original.extras?.schemaVersion !== 2) {
      throw new Error("Expected native Office settings")
    }

    const { extras } = original
    expect(extras.defaults.showTheme?.id).toBe(
      value.context.publication.themeId,
    )
    const opening = Object.values(extras.scenes).find(
      (card) => card.kind === "opening",
    )

    if (!opening) {
      throw new Error("No opening")
    }

    opening.title = "Revised office title"
    opening.subtitle = "Edited ribbon copy"
    const questions = original.quizz.questions as Array<{
      question: string
      answers: string[]
    }>
    expect(questions).toHaveLength(15)
    questions[0].question = "Edited question?"
    questions[0].answers[1] = "Edited answer"
    extras.baseDigest = computeCanonicalBaseDigest(original.quizz)
    service.saveCompositeQuiz({
      quizId: quizzId,
      expectedRevision: extras.revision,
      quizz: original.quizz,
      extras,
    })
    expect(installPublicCatalogueGame(owner.injections, id)).toMatchObject({
      quizzId,
      created: false,
    })
    const reopened = new CompositeStorageService(
      owner.injections,
    ).getCompositeQuiz(quizzId)
    expect(reopened.extras).toMatchObject({
      scenes: {
        [opening.id]: { title: opening.title, subtitle: opening.subtitle },
      },
    })
    expect(reopened.quizz.questions).toEqual(questions)
  })

  it("keeps each account's edited game and revision on repeated gallery installation", () => {
    const { input, value } = published()
    enable(input.root)
    const store = nativeStore(input.parent)
    const alice = account(input.parent, store, "alice")
    const bob = account(input.parent, store, "bob")
    const first = installPublicCatalogueGame(alice.injections, "number-quest")
    const foreign = installPublicCatalogueGame(bob.injections, "number-quest")
    expect(first.quizzId).not.toBe(foreign.quizzId)
    const edited = alice.quizzes.get(first.quizzId)

    if (!edited) {
      throw new Error("Missing installed synthetic game")
    }

    edited.subject = "Customer's existing edit"
    const service = new CompositeStorageService(alice.injections)
    const before = service.getCompositeQuiz(first.quizzId)
    const next = installPublicCatalogueGame(alice.injections, "number-quest")
    expect(next).toMatchObject({ quizzId: first.quizzId, created: false })
    expect(service.getCompositeQuiz(first.quizzId)).toEqual(before)
    expect(alice.quizzes.size).toBe(1)
    expect(bob.quizzes.size).toBe(1)
    expect(before.extras).toMatchObject({
      defaults: {
        showTheme: {
          id: value.context.publication.themeId,
          version: value.context.publication.themeVersion,
        },
      },
    })
    const receipt = JSON.parse(
      fs.readFileSync(
        alice.injections.getPath(
          "extensions/gallery-installs/number-quest.json",
        ),
        "utf8",
      ),
    ) as { templateRevision: string }
    expect(receipt.templateRevision).toBe(value.context.publicationDigest)

    // A separately reviewed publication can change while its authored show is identical.
    const successor = {
      ...input,
      qaEvidence: Buffer.from(
        "Second independent synthetic review of the same SDK bytes",
      ),
    }
    const nextRecord = preparePublicPackagePublication(successor)
    expect(nextRecord.show).toEqual(input.record.show)
    const nextPublication = publishReviewedPublicPackage({
      ...successor,
      review: { ...input.review, publication: nextRecord.publication },
    })
    expect(nextPublication.publicationDigest).not.toBe(
      value.context.publicationDigest,
    )
    const fresh = installPublicCatalogueGame(alice.injections, "number-quest")
    expect(fresh.created).toBe(true)
    expect(fresh.quizzId).not.toBe(first.quizzId)
    expect(service.getCompositeQuiz(first.quizzId)).toEqual(before)
    expect(
      installPublicCatalogueGame(alice.injections, "number-quest"),
    ).toMatchObject({
      quizzId: fresh.quizzId,
      created: false,
    })
    expect(alice.quizzes.size).toBe(2)
    expect(bob.quizzes.size).toBe(1)
  })

  it("allows anonymous published bytes while the install route still requires a manager", async () => {
    const { input, value } = published()
    enable(input.root)
    const store = nativeStore(input.parent)
    const owner = account(input.parent, store, "owner")
    const app = createExtensionRoutes(owner.injections)
    const [asset] = value.context.assets
    const response = await app.request(asset.url.replace("/api/extensions", ""))
    expect(response.status).toBe(200)
    expect(packageSha(new Uint8Array(await response.arrayBuffer()))).toBe(
      asset.sha256,
    )
    const denied = await app.request("/catalogue/number-quest/install", {
      method: "POST",
    })
    expect(denied.status).toBe(401)
    expect(owner.quizzes.size).toBe(0)
    expect(store.list(owner.principal)).toEqual([])
    const missing = await app.request(
      `/preview/public-media/number-quest/${value.context.publication.sourceDigest}/private-customer.png`,
    )
    expect(missing.status).toBe(404)
  })

  it("does not synthesize a publication when the configured index is empty", () => {
    const input = fixture()
    fs.mkdirSync(input.root, { mode: 0o700 })
    fs.writeFileSync(
      path.join(input.root, "index.json"),
      canonicalJson({
        formatVersion: 1,
        entries: [],
      }),
    )
    enable(input.root)
    const store = nativeStore(input.parent)
    const owner = account(input.parent, store, "owner")
    expect(() =>
      installPublicCatalogueGame(owner.injections, "number-quest"),
    ).toThrow("Public package unavailable")
    expect(owner.quizzes.size).toBe(0)
    expect(store.list(owner.principal)).toEqual([])
    expect(fs.readdirSync(input.root)).toEqual(["index.json"])
  })
})
