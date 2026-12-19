import { readConfiguredPublicMedia } from "../packages/public-configuration"
import {
  createStudioNativeAuthoring,
  studioNativeEditSchema,
} from "../storage/studio-authoring"
import { studioCapabilities } from "../../mcp-app/server/studio-authoring"
import { ToolError } from "../../mcp-app/server/errors"
import fs from "node:fs"
import { randomUUID } from "node:crypto"
import { readRegularFile } from "../storage/regular-file"
import { createRequire } from "node:module"
import path from "node:path"
import { zValidator } from "@hono/zod-validator"
import { quizzValidator } from "@razzia/common/validators/quizz"
import type { ActivityEventInput } from "@razzia/common/types/activity"
import { Hono, type Context, type MiddlewareHandler } from "hono"
import type { ContentfulStatusCode } from "hono/utils/http-status"
import { StatusCodes } from "http-status-codes"
import { z } from "zod"
import { bodyLimit } from "hono/body-limit"
import {
  quizExtrasV1Schema,
  quizExtrasV2Schema,
  RevisionConflictError,
  showMediaCatalogItemSchema,
  validateDotLottieContainer,
  validateLottieJson,
} from "../../core/index"
import {
  associateMediaWithShow,
  buildMediaCatalogResponse,
  executeMediaDeleteTransaction,
} from "../media-library"
import { CompositeStorageService } from "../storage/service"
import { CompositeStorageError } from "../storage/error"
import { BillingError } from "../billing/errors"
import type { StorageInjections } from "../storage/sidecar"
import {
  readAccountPreviewSource,
  readAccountPosterSource,
  readAccountThemePreviewSource,
  readAccountPreviewAssets,
  listAccountPreviewSources,
  PreviewSourceError,
  type AccountPreviewInjections,
} from "./account-preview-source"
import { readApplicationPreviewRuntime } from "./application-preview-runtime"
import {
  themeIdSchema,
  themeVersionSchema,
} from "../../core/show-themes/selection"
import {
  readPublicPreviewSource,
  publicGameCatalogueEnabled,
} from "./public-preview-source"
import { publicDemoCatalogue } from "../../core/show-library/public-demo-catalogue"
import { installPublicCatalogueGame } from "./public-catalogue-install"
import { readPublicQuestionLibrary } from "./public-question-library"

let cachedDotLottieWasmBytes: Uint8Array | null = null

function loadSelfHostedDotLottieWasm(): Uint8Array | null {
  if (cachedDotLottieWasmBytes) {
    return cachedDotLottieWasmBytes
  }

  // The tiny production runner contains the socket bundle, not pnpm node_modules.
  // The official WASM binary is copied into this fixed runtime path by Docker.
  const productionWasm =
    process.env.TADAZZ_DOTLOTTIE_WASM_PATH ??
    "/app/runtime/dotlottie-player.wasm"

  if (fs.existsSync(productionWasm)) {
    cachedDotLottieWasmBytes = new Uint8Array(fs.readFileSync(productionWasm))

    return cachedDotLottieWasmBytes
  }

  try {
    const req = createRequire(import.meta.url)
    const reactEntry = req.resolve("@lottiefiles/dotlottie-react")
    const reactReq = createRequire(reactEntry)
    const webEntry = reactReq.resolve("@lottiefiles/dotlottie-web")
    const wasmPath = path.join(path.dirname(webEntry), "dotlottie-player.wasm")

    if (fs.existsSync(wasmPath)) {
      cachedDotLottieWasmBytes = new Uint8Array(fs.readFileSync(wasmPath))

      return cachedDotLottieWasmBytes
    }
  } catch {
    // Fallback below if resolution path differs
  }

  return null
}

const anyQuizExtrasSchema = z.union([quizExtrasV1Schema, quizExtrasV2Schema])

const saveCompositeBodySchema = z.strictObject({
  expectedRevision: z.number().int().positive().nullable(),
  quizz: quizzValidator,
  extras: anyQuizExtrasSchema,
})

const createCompositeBodySchema = z.strictObject({
  quizz: quizzValidator,
  extras: anyQuizExtrasSchema,
})

const associateMediaBodySchema = z.strictObject({
  quizId: z.string().min(1),
  item: showMediaCatalogItemSchema,
})

const uploadLottieBodySchema = z
  .strictObject({
    name: z.string().min(1).max(160),
    format: z.enum(["json", "dotlottie", "zip"]).optional(),
    content: z
      .union([z.string(), z.record(z.string(), z.unknown())])
      .optional(),
    contentBase64: z.string().min(1).optional(),
    quizId: z.string().min(1).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.content === undefined && !val.contentBase64) {
      ctx.addIssue({
        code: "custom",
        path: ["content"],
        message: "errors:extensions.invalidLottieJson",
      })
    }
  })

export const createExtensionRoutes = (
  injections: StorageInjections & AccountPreviewInjections,
  requireManagerMiddleware?: MiddlewareHandler,
  onActivity?: (event: ActivityEventInput, request: Context) => void,
) => {
  const service = new CompositeStorageService(injections)
  const app = new Hono()
  const observe = (event: ActivityEventInput, request: Context) => {
    try {
      onActivity?.(event, request)
    } catch {
      /* Collection cannot roll back a committed edit. */
    }
  }
  const themeId = (extras: unknown): string | null => {
    if (!extras || typeof extras !== "object") {
      return null
    }

    const value = (extras as { defaults?: { showTheme?: { id?: unknown } } })
      .defaults?.showTheme?.id

    return typeof value === "string" && /^[A-Za-z0-9_:-]{1,128}$/u.test(value)
      ? value
      : null
  }

  // Public self-hosted WASM endpoint so Host, Player, /display, and Editor
  // load the official dotLottie runtime strictly offline with zero CDN calls.
  app.get("/lottie-wasm", (c) => {
    const wasmBytes = loadSelfHostedDotLottieWasm()

    if (!wasmBytes) {
      return c.json(
        { error: "errors:server.internal" },
        StatusCodes.INTERNAL_SERVER_ERROR,
      )
    }

    return c.body(wasmBytes as unknown as ArrayBuffer, StatusCodes.OK, {
      "Content-Type": "application/wasm",
      "Cache-Control": "public, max-age=86400",
    })
  })

  app.get("/catalogue", (c) => {
    c.header("Cache-Control", "no-store")

    return publicGameCatalogueEnabled()
      ? c.json({ games: publicDemoCatalogue })
      : c.json({ error: "Public games unavailable" }, 404)
  })

  app.get("/preview/public/:id", (c) => {
    c.header("Cache-Control", "no-store")

    if (process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED !== "true") {
      return c.json({ error: "Preview unavailable" }, 404)
    }

    const source = readPublicPreviewSource(c.req.param("id"))

    return source
      ? c.json(source)
      : c.json({ error: "Preview unavailable" }, 404)
  })
  app.get("/preview/public-media/:catalogueId/:sourceDigest/:name", (c) => {
    c.header("Cache-Control", "no-store")
    c.header("X-Content-Type-Options", "nosniff")
    c.header("Referrer-Policy", "no-referrer")

    if (
      process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED !== "true" ||
      !publicGameCatalogueEnabled()
    ) {
      return c.body(null, 404)
    }

    try {
      const url = [
        "/api/extensions/preview/public-media",
        c.req.param("catalogueId"),
        c.req.param("sourceDigest"),
        c.req.param("name"),
      ].join("/")
      const media = readConfiguredPublicMedia(url)

      return media
        ? c.body(Uint8Array.from(media.bytes).buffer, 200, {
            "Content-Type": media.type,
          })
        : c.body(null, 404)
    } catch {
      return c.body(null, 404)
    }
  })

  app.get("/preview/public-runtime/:digest/:name", (c) => {
    c.header("Cache-Control", "no-store")
    c.header("X-Content-Type-Options", "nosniff")

    if (
      process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED !== "true" ||
      !publicGameCatalogueEnabled()
    ) {
      return c.json({ error: "Preview unavailable" }, 404)
    }

    const runtime = readApplicationPreviewRuntime(
      c.req.param("digest"),
      c.req.param("name"),
    )

    return runtime
      ? c.body(runtime.bytes as unknown as ArrayBuffer, 200, {
          "Content-Type": runtime.type,
        })
      : c.json({ error: "Preview unavailable" }, 404)
  })

  if (requireManagerMiddleware) {
    app.use("*", requireManagerMiddleware)
  }

  const studioAuthoring = createStudioNativeAuthoring(injections)
  const studioError = (error: unknown) => {
    const code = error instanceof ToolError ? error.code : "VALIDATION_FAILED"
    const status = (() => {
      switch (code) {
        case "NOT_FOUND":
          return 404

        case "REVISION_CONFLICT":

        case "REQUEST_KEY_REUSED":
          return 409

        case "SCOPE_REQUIRED":
          return 403

        case "DEPENDENCY_UNAVAILABLE":
          return 503

        default:
          return 422
      }
    })()

    return {
      body: {
        error: code,
        ...(error instanceof ToolError ? error.details : {}),
      },
      status,
    }
  }
  app.get("/studio-capabilities", (c) => {
    c.header("Cache-Control", "private, no-store")

    if (!requireManagerMiddleware) {
      return c.json({ error: "Authentication required" }, 401)
    }

    return c.json(studioCapabilities(true))
  })
  app.get("/studio-games/:id", (c) => {
    c.header("Cache-Control", "private, no-store")

    if (!requireManagerMiddleware) {
      return c.json({ error: "Authentication required" }, 401)
    }

    try {
      const expected = c.req.query("expectedRevision")
      const revision =
        expected === undefined
          ? undefined
          : z.number().int().positive().parse(Number(expected))

      return c.json(studioAuthoring.get(c.req.param("id"), revision))
    } catch (error) {
      const failure = studioError(error)

      return c.json(failure.body, failure.status as ContentfulStatusCode)
    }
  })
  app.post(
    "/studio-games/:id/edit",
    bodyLimit({ maxSize: 65_536 }),
    zValidator("json", studioNativeEditSchema),
    (c) => {
      c.header("Cache-Control", "private, no-store")

      if (!requireManagerMiddleware) {
        return c.json({ error: "Authentication required" }, 401)
      }

      try {
        const result = studioAuthoring.edit(
          c.req.param("id"),
          c.req.valid("json"),
          "authenticated-native-studio",
        )
        observe(
          {
            name: "editor.saved",
            quizId: c.req.param("id"),
            outcome: "success",
            metadata: {},
          },
          c,
        )

        return c.json(result)
      } catch (error) {
        const failure = studioError(error)

        return c.json(failure.body, failure.status as ContentfulStatusCode)
      }
    },
  )

  app.get("/catalogue/questions", (c) => {
    c.header("Cache-Control", "private, no-store")

    if (!requireManagerMiddleware) {
      return c.json({ error: "Authentication required" }, 401)
    }

    if (!publicGameCatalogueEnabled()) {
      return c.json({ error: "Public games unavailable" }, 404)
    }

    return c.json({ questions: readPublicQuestionLibrary() })
  })

  app.post("/catalogue/:id/install", (c) => {
    c.header("Cache-Control", "private, no-store")

    if (!requireManagerMiddleware) {
      return c.json({ error: "Authentication required" }, 401)
    }

    try {
      const result = installPublicCatalogueGame(injections, c.req.param("id"))

      if (result.created) {
        observe(
          {
            name: "editor.created",
            quizId: result.quizzId,
            outcome: "success",
            dedupKey: `created:${result.quizzId}`,
            metadata: { templateId: c.req.param("id") },
          },
          c,
        )
      }

      return c.json(result, result.created ? 201 : 200)
    } catch (error) {
      return c.json(
        { error: "Could not add this game" },
        error instanceof CompositeStorageError
          ? (error.statusCode as ContentfulStatusCode)
          : 500,
      )
    }
  })

  app.get("/preview/quizzes/:id", (c) => {
    c.header("Cache-Control", "private, no-store")

    if (
      !requireManagerMiddleware ||
      process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED !== "true"
    ) {
      return c.json({ error: "Preview unavailable" }, 404)
    }

    try {
      const readSource =
        c.req.query("purpose") === "poster"
          ? readAccountPosterSource
          : readAccountPreviewSource

      const result = readSource(injections, c.req.param("id"))

      if (c.req.query("purpose") !== "poster") {
        observe(
          {
            name: "editor.previewed",
            quizId: c.req.param("id"),
            mode: "preview",
            outcome: "observed",
            metadata: { pageKey: "editor" },
          },
          c,
        )
      }

      return c.json(result)
    } catch (error) {
      return c.json(
        { error: "Preview unavailable" },
        error instanceof PreviewSourceError ? error.status : 422,
      )
    }
  })
  app.post(
    "/preview/quizzes/:id/theme",
    bodyLimit({ maxSize: 4096 }),
    zValidator(
      "json",
      z.strictObject({ id: themeIdSchema, version: themeVersionSchema }),
    ),
    (c) => {
      c.header("Cache-Control", "private, no-store")

      if (
        !requireManagerMiddleware ||
        process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED !== "true"
      ) {
        return c.json({ error: "Preview unavailable" }, 404)
      }

      try {
        return c.json(
          readAccountThemePreviewSource(
            injections,
            c.req.param("id"),
            c.req.valid("json"),
          ),
        )
      } catch (error) {
        return c.json(
          { error: "Preview unavailable" },
          error instanceof PreviewSourceError ? error.status : 422,
        )
      }
    },
  )
  app.get("/preview/catalogue", (c) => {
    c.header("Cache-Control", "private, no-store")

    if (
      !requireManagerMiddleware ||
      process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED !== "true"
    ) {
      return c.json({ error: "Preview unavailable" }, 404)
    }

    return c.json({ games: listAccountPreviewSources(injections) })
  })
  app.post(
    "/preview/assets",
    bodyLimit({ maxSize: 40_000 }),
    zValidator(
      "json",
      z.strictObject({ urls: z.array(z.string().max(160)).max(256) }),
    ),
    (c) => {
      c.header("Cache-Control", "private, no-store")

      if (
        !requireManagerMiddleware ||
        process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED !== "true"
      ) {
        return c.json({ error: "Preview unavailable" }, 404)
      }

      try {
        return c.json({
          assets: readAccountPreviewAssets(
            injections,
            c.req.valid("json").urls,
          ),
        })
      } catch {
        return c.json({ error: "Preview unavailable" }, 422)
      }
    },
  )
  app.get("/preview/runtime/:digest/:name", (c) => {
    c.header("Cache-Control", "private, no-store")
    c.header("X-Content-Type-Options", "nosniff")

    if (
      !requireManagerMiddleware ||
      process.env.TADAZZ_INLINE_GAME_PREVIEW_ENABLED !== "true"
    ) {
      return c.json({ error: "Preview unavailable" }, 404)
    }

    const runtime = readApplicationPreviewRuntime(
      c.req.param("digest"),
      c.req.param("name"),
    )

    return runtime
      ? c.body(runtime.bytes as unknown as ArrayBuffer, 200, {
          "Content-Type": runtime.type,
        })
      : c.json({ error: "Preview unavailable" }, 404)
  })

  // GET /quizzes/:id -> 200 { quizId, exists, extras: QuizExtrasV1 | null, baseDigest } or 404
  app.get("/quizzes/:id", (c) => {
    const id = c.req.param("id")

    try {
      const result = service.getCompositeQuiz(id)

      return c.json({
        quizId: result.quizId,
        exists: result.exists,
        extras: result.extras,
        baseDigest: result.baseDigest,
      })
    } catch (error) {
      if (
        error instanceof CompositeStorageError &&
        error.statusCode === StatusCodes.NOT_FOUND
      ) {
        return c.json({ error: "errors:quizz.notFound" }, StatusCodes.NOT_FOUND)
      }

      return c.json(
        { error: "errors:server.internal" },
        StatusCodes.INTERNAL_SERVER_ERROR,
      )
    }
  })

  // PUT /quizzes/:id -> 200 { quizId, revision, baseDigest }
  app.put("/quizzes/:id", zValidator("json", saveCompositeBodySchema), (c) => {
    const id = c.req.param("id")
    const body = c.req.valid("json")

    try {
      let previousTheme: string | null | undefined = undefined

      try {
        previousTheme = themeId(service.getCompositeQuiz(id).extras)
      } catch {
        /* Save handles native validation. */
      }

      const result = service.saveCompositeQuiz({
        quizId: id,
        expectedRevision: body.expectedRevision,
        quizz: body.quizz,
        extras: body.extras,
      })

      observe(
        {
          name: "editor.saved",
          quizId: id,
          outcome: "success",
          dedupKey: `saved:${id}:${result.revision}`,
          metadata: { itemCount: body.quizz.questions.length },
        },
        c,
      )
      const nextTheme = themeId(body.extras)

      if (previousTheme !== undefined && previousTheme !== nextTheme) {
        observe(
          {
            name: "editor.theme.changed",
            quizId: id,
            outcome: "success",
            dedupKey: `theme:${id}:${result.revision}`,
            metadata: nextTheme ? { themeId: nextTheme } : {},
          },
          c,
        )
      }

      return c.json(result, StatusCodes.OK)
    } catch (error) {
      observe(
        {
          name: "editor.error",
          quizId: id,
          outcome: "failure",
          metadata: {
            reasonCode:
              error instanceof RevisionConflictError
                ? "invalid_request"
                : "storage_unavailable",
            component: "editor",
          },
        },
        c,
      )

      if (error instanceof RevisionConflictError) {
        return c.json(
          {
            error: "errors:extensions.revisionConflict",
            currentRevision: error.currentRevision,
            expectedRevision: error.expectedRevision,
          },
          StatusCodes.CONFLICT,
        )
      }

      if (error instanceof CompositeStorageError) {
        return c.json(
          { error: error.message },
          error.statusCode as ContentfulStatusCode,
        )
      }

      return c.json(
        { error: "errors:server.internal" },
        StatusCodes.INTERNAL_SERVER_ERROR,
      )
    }
  })

  // POST /quizzes -> 201 { quizId, revision: 1, baseDigest }
  app.post("/quizzes", zValidator("json", createCompositeBodySchema), (c) => {
    const body = c.req.valid("json")

    try {
      const result = service.createCompositeQuiz({
        quizz: body.quizz,
        extras: body.extras,
      })

      observe(
        {
          name: "editor.created",
          quizId: result.quizId,
          outcome: "success",
          dedupKey: `created:${result.quizId}`,
          metadata: { itemCount: body.quizz.questions.length },
        },
        c,
      )

      return c.json(result, StatusCodes.CREATED)
    } catch (error) {
      if (error instanceof CompositeStorageError) {
        return c.json(
          { error: error.message },
          error.statusCode as ContentfulStatusCode,
        )
      }

      return c.json(
        { error: "errors:server.internal" },
        StatusCodes.INTERNAL_SERVER_ERROR,
      )
    }
  })

  // DELETE /quizzes/:id -> 204
  app.delete("/quizzes/:id", (c) => {
    const id = c.req.param("id")

    try {
      service.deleteCompositeQuiz(id)

      return c.body(null, StatusCodes.NO_CONTENT)
    } catch (error) {
      if (error instanceof BillingError) {
        return c.json({ error: error.message }, error.status)
      }

      if (
        error instanceof CompositeStorageError &&
        error.statusCode === StatusCodes.NOT_FOUND
      ) {
        return c.json({ error: "errors:quizz.notFound" }, StatusCodes.NOT_FOUND)
      }

      return c.json(
        { error: "errors:server.internal" },
        StatusCodes.INTERNAL_SERVER_ERROR,
      )
    }
  })

  // GET /export/:id -> { bundleVersion: 1, quizz, extras }
  app.get("/export/:id", (c) => {
    const id = c.req.param("id")

    try {
      const bundle = service.exportEnhancedBundle(id)

      return c.json(bundle, StatusCodes.OK)
    } catch (error) {
      if (
        error instanceof CompositeStorageError &&
        error.statusCode === StatusCodes.NOT_FOUND
      ) {
        return c.json({ error: "errors:quizz.notFound" }, StatusCodes.NOT_FOUND)
      }

      return c.json(
        { error: "errors:server.internal" },
        StatusCodes.INTERNAL_SERVER_ERROR,
      )
    }
  })

  // POST /import -> 201 { quizId, revision: 1, baseDigest }
  app.post("/import", async (c) => {
    let rawBody: unknown = null

    try {
      rawBody = await c.req.json()
    } catch {
      return c.json(
        { error: "errors:common.invalidJson" },
        StatusCodes.BAD_REQUEST,
      )
    }

    try {
      const result = service.importEnhancedBundle(rawBody)

      observe(
        {
          name: "editor.imported",
          quizId: result.quizId,
          outcome: "success",
          dedupKey: `imported:${result.quizId}`,
          metadata: { format: "json" },
        },
        c,
      )

      return c.json(result, StatusCodes.CREATED)
    } catch (error) {
      return c.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "errors:quizz.importFailed",
        },
        StatusCodes.BAD_REQUEST,
      )
    }
  })

  // GET /media/catalog -> 200 { media, builtInSounds, showMediaCatalog }
  app.get("/media/catalog", (c) => {
    const quizId = c.req.query("quizId") || undefined
    const uploaded = injections.listMedia ? injections.listMedia() : []
    const catalog = buildMediaCatalogResponse(
      injections.getPath,
      uploaded,
      quizId,
    )

    return c.json(catalog, StatusCodes.OK)
  })

  // POST /media/associate -> 200 { showMediaCatalog }
  app.post(
    "/media/associate",
    zValidator("json", associateMediaBodySchema),
    (c) => {
      const body = c.req.valid("json")
      const showMediaCatalog = associateMediaWithShow(
        injections.getPath,
        body.quizId,
        body.item,
      )

      return c.json({ showMediaCatalog }, StatusCodes.OK)
    },
  )

  // POST /lottie -> 201 { name, url, type: "lottie", lottieMeta }
  app.post(
    "/lottie",
    bodyLimit({ maxSize: 101 * 1024 * 1024 }),
    zValidator("json", uploadLottieBodySchema),
    (c) => {
      const body = c.req.valid("json")
      const rawBaseName = body.name
        .replace(/\.(lottie|json|zip)$/iu, "")
        .replace(/[^a-zA-Z0-9_-]/gu, "-")
        .replace(/-+/gu, "-")
        .replace(/^-|-$/gu, "")
        .slice(0, 64)

      const uniqueSuffix = randomUUID()
      const mediaDir = injections.getPath("media")
      fs.mkdirSync(mediaDir, { recursive: true })

      const isBinaryRequest = Boolean(
        body.contentBase64 || /\.(lottie|zip)$/iu.test(body.name.trim()),
      )

      if (isBinaryRequest) {
        let rawBytes: Uint8Array | undefined = undefined

        try {
          if (body.contentBase64) {
            const cleanB64 = body.contentBase64.replace(
              /^data:[^;]+;base64,/iu,
              "",
            )
            rawBytes = new Uint8Array(Buffer.from(cleanB64, "base64"))
          } else if (typeof body.content === "string") {
            rawBytes = new Uint8Array(Buffer.from(body.content, "base64"))
          } else {
            return c.json(
              {
                error: "errors:extensions.corruptDotLottieArchive",
                code: "errors:extensions.corruptDotLottieArchive",
              },
              StatusCodes.BAD_REQUEST,
            )
          }
        } catch {
          return c.json(
            {
              error: "errors:extensions.corruptDotLottieArchive",
              code: "errors:extensions.corruptDotLottieArchive",
            },
            StatusCodes.BAD_REQUEST,
          )
        }

        const archiveValidation = validateDotLottieContainer(rawBytes)

        if (!archiveValidation.valid) {
          return c.json(
            {
              error: archiveValidation.error,
              code: archiveValidation.code,
              reason: archiveValidation.reason,
            },
            StatusCodes.BAD_REQUEST,
          )
        }

        const safeName = `${rawBaseName || "lottie"}-${uniqueSuffix}.lottie`
        const filePath = path.join(mediaDir, safeName)
        const tmpPath = `${filePath}.${process.pid}.tmp`
        fs.writeFileSync(tmpPath, archiveValidation.archiveBytes, {
          flag: "wx",
        })
        fs.renameSync(tmpPath, filePath)

        const url = `/media/${safeName}`
        const item = {
          name: safeName,
          url,
          type: "lottie" as const,
          format: "dotlottie" as const,
          size: archiveValidation.archiveBytes.byteLength,
          addedAt: Date.now(),
          lottieMeta: archiveValidation.meta,
          convertedFromBodymovinZip:
            archiveValidation.convertedFromBodymovinZip,
        }

        if (body.quizId) {
          associateMediaWithShow(injections.getPath, body.quizId, {
            name: item.name,
            url: item.url,
            type: item.type,
            addedAt: item.addedAt,
            lottieMeta: item.lottieMeta,
          })
        }

        return c.json(item, StatusCodes.CREATED)
      }

      const validation = validateLottieJson(body.content)

      if (!validation.valid) {
        return c.json(
          {
            error: validation.error,
            code: validation.code,
            reason: validation.reason,
          },
          StatusCodes.BAD_REQUEST,
        )
      }

      const safeName = `${rawBaseName || "lottie"}-${uniqueSuffix}.json`
      const filePath = path.join(mediaDir, safeName)
      const tmpPath = `${filePath}.${process.pid}.tmp`
      const serialized = validation.sanitizedJson
      fs.writeFileSync(tmpPath, serialized, { encoding: "utf-8", flag: "wx" })
      fs.renameSync(tmpPath, filePath)

      const url = `/media/${safeName}`
      const item = {
        name: safeName,
        url,
        type: "lottie" as const,
        format: "json" as const,
        size: Buffer.byteLength(serialized, "utf-8"),
        addedAt: Date.now(),
        lottieMeta: validation.meta,
      }

      if (body.quizId) {
        associateMediaWithShow(injections.getPath, body.quizId, item)
      }

      return c.json(item, StatusCodes.CREATED)
    },
  )

  // GET /lottie/:name -> 200 JSON or .lottie binary
  app.get("/lottie/:name", (c) => {
    const name = c.req.param("name")

    if (!/^[a-zA-Z0-9_-]+\.(json|lottie)$/u.test(name) || name.includes("..")) {
      return c.json(
        { error: "errors:media.invalidName" },
        StatusCodes.BAD_REQUEST,
      )
    }

    const mediaDir = injections.getPath("media")
    const filePath = path.join(mediaDir, name)

    const bytes = readRegularFile(filePath)

    if (!bytes) {
      return c.json({ error: "errors:media.notFound" }, StatusCodes.NOT_FOUND)
    }

    if (name.toLowerCase().endsWith(".lottie")) {
      const rawBytes = new Uint8Array(bytes)
      const validation = validateDotLottieContainer(rawBytes, {
        allowBodymovinZipConversion: false,
      })

      if (!validation.valid) {
        return c.json({ error: validation.error }, StatusCodes.BAD_REQUEST)
      }

      return c.body(rawBytes as unknown as ArrayBuffer, StatusCodes.OK, {
        "Content-Type": "application/zip",
      })
    }

    const raw = bytes.toString("utf-8")
    const validation = validateLottieJson(raw)

    if (!validation.valid) {
      return c.json({ error: validation.error }, StatusCodes.BAD_REQUEST)
    }

    return c.body(raw, StatusCodes.OK, {
      "Content-Type": "application/json; charset=utf-8",
    })
  })

  // DELETE /lottie/:name -> 204 or 409 Conflict when referenced
  app.delete("/lottie/:name", (c) => {
    const name = c.req.param("name")

    if (!/^[a-zA-Z0-9_-]+\.(json|lottie)$/u.test(name) || name.includes("..")) {
      return c.json(
        { error: "errors:media.invalidName" },
        StatusCodes.BAD_REQUEST,
      )
    }

    try {
      if (injections.isThemeMediaReferenced?.(name)) {
        return c.json(
          { error: "extensions:errors.themeMediaInUse", references: [] },
          StatusCodes.CONFLICT,
        )
      }
    } catch {
      return c.json(
        { error: "errors:server.internal" },
        StatusCodes.INTERNAL_SERVER_ERROR,
      )
    }

    const detach = c.req.query("detach") === "true"
    const mediaDir = injections.getPath("media")
    const filePath = path.join(mediaDir, name)

    if (!fs.existsSync(filePath) || !fs.lstatSync(filePath).isFile()) {
      return c.json({ error: "errors:media.notFound" }, StatusCodes.NOT_FOUND)
    }

    const txResult = executeMediaDeleteTransaction(injections.getPath, name, {
      detach,
      deleteMediaFn: () => {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath)
        }
      },
    })

    if (!txResult.allowed) {
      return c.json(
        {
          error: txResult.error ?? "errors:extensions.mediaInUse",
          references: txResult.references,
        },
        StatusCodes.CONFLICT,
      )
    }

    return c.body(null, StatusCodes.NO_CONTENT)
  })

  return app
}
