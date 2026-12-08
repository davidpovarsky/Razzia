import { backgroundFillSchema } from "../../core/background-fill.ts"
import { z } from "zod"
import {
  runtimeSnapshotSchema,
  type RuntimeSnapshot,
} from "../../core/packages/protocol.ts"
import { questionRevealSchema } from "../../core/media.ts"
import { cinematicOverlayAnimationsArraySchema } from "../../core/cinematic-overlays.ts"

const text = z.string().max(1000)

export const runtimeDeliveredUrlSchema = z
  .string()
  .max(4096)
  .refine((value) => {
    try {
      const url = new URL(value)

      return (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      )
    } catch {
      return false
    }
  })

export const runtimeFrameUrlSchema = z
  .string()
  .max(4096)
  .refine((value) => {
    try {
      const url = new URL(value)

      return (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.hash &&
        url.pathname === "/render" &&
        [...url.searchParams.keys()].length === 2 &&
        url.searchParams.getAll("ticket").length === 1 &&
        url.searchParams.getAll("theme").length === 1 &&
        /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(
          url.searchParams.get("ticket") ?? "",
        )
      )
    } catch {
      return false
    }
  })

const nativeScene = z
  .strictObject({
    mediaUrl: runtimeDeliveredUrlSchema.optional(),
    mediaType: z.enum(["image", "video", "audio"]).optional(),
    mediaFit: z.enum(["contain", "cover"]).optional(),
    volume: z.number().min(0).max(1).optional(),
    loop: z.boolean().optional(),
    muted: z.boolean().optional(),
    showControls: z.boolean().optional(),
    endBehavior: z.enum(["holdFrame", "advanceNext", "fadeToTitle"]).optional(),
    lottieUrl: runtimeDeliveredUrlSchema.optional(),
    lottieFit: z.enum(["contain", "cover"]).optional(),
    lottieLoop: z.boolean().optional(),
    lottieSpeed: z.number().min(0.25).max(3).optional(),
    overlayAnimations: cinematicOverlayAnimationsArraySchema.optional(),
  })
  .refine((value) =>
    (value.overlayAnimations ?? []).every(
      (overlay) =>
        runtimeDeliveredUrlSchema.safeParse(overlay.assetUrl).success,
    ),
  )

export const fullShowRuntimeMediaSchema = z.strictObject({
  key: text,
  sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .optional(),
  kind: z.enum(["question", "scene", "asset", "decoration"]),
  type: z.enum(["image", "video", "audio", "lottie"]),
  url: runtimeDeliveredUrlSchema.optional(),
  fit: z.enum(["contain", "cover"]),
  alt: text.optional(),
  reveal: questionRevealSchema.optional(),
  scene: nativeScene.optional(),
})

/** Only bitmap locations already allowed by the public runtime schema can be hydrated. */
export function isFullShowRuntimeImagePath(
  path: ReadonlyArray<string | number>,
): boolean {
  const index = (value: unknown) =>
    Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) < 2000

  if (path.length === 1) {
    return path[0] === "questionImage" || path[0] === "backgroundImage"
  }

  if (path.length === 3 && path[0] === "answers") {
    return index(path[1]) && path[2] === "image"
  }

  if (path.length === 3 && path[0] === "presentation" && path[1] === "images") {
    return typeof path[2] === "string" && path[2].length <= 2048
  }

  if (path.length === 4 && path[0] === "scene" && path[1] === "recapItems") {
    return index(path[2]) && path[3] === "image"
  }

  if (
    path.length === 4 &&
    path[0] === "interimResults" &&
    path[1] === "options"
  ) {
    return index(path[2]) && path[3] === "imageUrl"
  }

  if (path.length === 4 && path[0] === "answerRecap" && path[1] === "items") {
    return index(path[2]) && path[3] === "questionImageUrl"
  }

  if (path.length === 6 && path[0] === "answerRecap" && path[1] === "items") {
    return (
      index(path[2]) &&
      (path[3] === "winningOptions" || path[3] === "correctOptions") &&
      index(path[4]) &&
      path[5] === "imageUrl"
    )
  }

  if (path.length === 2 && path[0] === "fullShow") {
    return ["eventArtworkUrl", "curtainLeftUrl", "curtainRightUrl"].includes(
      String(path[1]),
    )
  }

  if (path.length === 4 && path[0] === "fullShow") {
    return (
      ["winners", "contestants", "tieCandidates"].includes(String(path[1])) &&
      index(path[2]) &&
      path[3] === "imageUrl"
    )
  }

  return false
}

export const fullShowRuntimeImageSchema = z.strictObject({
  path: z
    .array(
      z.union([z.string().max(2048), z.number().int().nonnegative().max(1999)]),
    )
    .min(1)
    .max(6)
    .refine(isFullShowRuntimeImagePath),
  url: runtimeDeliveredUrlSchema,
  sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .optional(),
})

export const fullShowRuntimeContentSchema = z
  .strictObject({
    kind: z.literal("runtime"),
    runtimeUrl: runtimeFrameUrlSchema,
    snapshot: runtimeSnapshotSchema,
    backgroundFill: backgroundFillSchema.optional(),
    media: z.array(fullShowRuntimeMediaSchema).max(258),
    images: z.array(fullShowRuntimeImageSchema).max(512),
  })
  .superRefine((value, ctx) => {
    const keys = new Set([
      value.snapshot.media?.key,
      ...(value.snapshot.mediaSlots ?? []).map((entry) => entry.key),
    ])

    if (
      new Set(value.media.map((entry) => entry.key)).size !==
        value.media.length ||
      value.media.some((entry) => !keys.has(entry.key)) ||
      value.snapshot.canAnswer ||
      value.snapshot.canResolveStoryTie ||
      value.snapshot.presentation?.editing ||
      value.snapshot.joinUrl ||
      value.snapshot.joinCode
    ) {
      ctx.addIssue({ code: "custom", message: "full-show:runtime-authority" })
    }
  })

export type FullShowRuntimeMedia = z.infer<typeof fullShowRuntimeMediaSchema>

export type FullShowRuntimeImage = z.infer<typeof fullShowRuntimeImageSchema>

/** Caller downloads each scoped URL; neither the frame nor a model chooses an object path. */
export function applyFullShowRuntimeImages(
  snapshot: RuntimeSnapshot,
  bindings: readonly FullShowRuntimeImage[],
  dataByUrl: Readonly<Record<string, string>>,
): RuntimeSnapshot {
  const result = structuredClone(snapshot)
  for (const raw of bindings) {
    const binding = fullShowRuntimeImageSchema.parse(raw)
    const data = dataByUrl[binding.url]

    if (!data) {
      throw new Error("full-show:runtime-image-unavailable")
    }

    let node: object = result
    for (const part of binding.path.slice(0, -1)) {
      const value: unknown = Object.hasOwn(node, part)
        ? Reflect.get(node, part)
        : undefined

      if (!value || typeof value !== "object") {
        throw new Error("full-show:runtime-image-association")
      }

      node = value
    }
    const leaf = binding.path.at(-1)

    if (leaf === undefined) {
      throw new Error("full-show:runtime-image-association")
    }

    Object.defineProperty(node, leaf, {
      value: data,
      writable: true,
      configurable: true,
      enumerable: true,
    })
  }

  return runtimeSnapshotSchema.parse(result)
}
