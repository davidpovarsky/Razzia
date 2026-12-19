import fs from "node:fs"
import path from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { z } from "zod"
import {
  authoredShowToNativeBundleDraft,
  computeCanonicalBaseDigest,
  nativeBundleToAuthoredShow,
  createDefaultQuizExtrasV2,
  upgradeLegacyExtrasToV2,
  isQuizExtrasV2,
  quizExtrasV2Schema,
  tadaShowV1Schema,
  authoredCardSchema,
  normalizeLegacyStageLook,
  type TadaShowV1,
} from "../../core/index"
import { showThemeRegistry } from "../../core/show-themes/registry"
import { planGameThemeChange } from "../../core/show-themes/change"
import { CompositeStorageService } from "./service"
import { sidecarExists, type StorageInjections } from "./sidecar"
import {
  canonicalJson,
  hashJson,
  utf8Bytes,
} from "../../mcp-app/contracts/canonical"
import { semanticPatchSchema } from "../../mcp-app/contracts/semantic-edit"
import {
  studioGameId,
  studioGameData,
  studioGameMutationData,
} from "../../mcp-app/contracts/studio-authoring"
import type { AuthoringPolicy } from "../../mcp-app/server/dependencies"
import { withThemeDefinitions } from "../../mcp-app/server/authoring-policy"
import {
  applySemanticPatch,
  storedSemanticAdmission,
} from "../../mcp-app/server/semantic-state"
import { studioCardRefs } from "../../mcp-app/server/studio-authoring"
import { ToolError } from "../../mcp-app/server/errors"

export const studioNativeEditSchema = z.strictObject({
  expectedRevision: z.number().int().positive(),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{22,64}$/u),
  patch: semanticPatchSchema,
})

type NativeEdit = z.infer<typeof studioNativeEditSchema>
type Extras = ReturnType<typeof quizExtrasV2Schema.parse>
const nativeDigest = (quizz: unknown, extras: unknown) =>
  hashJson(JSON.parse(JSON.stringify({ quizz, extras })))
const mutationData = (data: ReturnType<typeof studioGameData.parse>) => {
  const { authoredShowJson: _source, ...result } = data

  return studioGameMutationData.parse(result)
}
const stableUuid = (input: string) => {
  const hex = createHash("sha256")
    .update(input)
    .digest("hex")
    .slice(0, 32)
    .split("")
  hex[12] = "5"
  hex[16] = "8"
  const text = hex.join("")

  return [
    text.slice(0, 8),
    text.slice(8, 12),
    text.slice(12, 16),
    text.slice(16, 20),
    text.slice(20),
  ].join("-")
}
const urls = (value: unknown, found = new Set<string>()): Set<string> => {
  if (!value || typeof value !== "object") {
    return found
  }

  for (const [key, child] of Object.entries(value)) {
    if (
      typeof child === "string" &&
      /(?:url|image|src)$/iu.test(key) &&
      child
    ) {
      found.add(child)
    } else {
      urls(child, found)
    }
  }

  return found
}
function replaceReferences(
  value: unknown,
  mapping: ReadonlyMap<string, string>,
): unknown {
  if (typeof value === "string") {
    return mapping.get(value) ?? value
  }

  if (Array.isArray(value)) {
    return value.map((child) => replaceReferences(child, mapping))
  }

  if (!value || typeof value !== "object") {
    return value
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      mapping.get(key) ?? key,
      replaceReferences(child, mapping),
    ]),
  )
}
function publicShow(quizz: unknown, extras: Extras) {
  const show = nativeBundleToAuthoredShow({ quizz, extras })
  const mapping = new Map<string, string>()
  for (const [index, card] of show.cards.entries()) {
    mapping.set(card.key, `native-${extras.timeline[index].id}`)
  }
  // Remap reference fields only: ordinary content can legitimately equal Q01.
  const stable = structuredClone(show)
  stable.cards = show.cards.map((card) => ({
    ...card,
    key: mapping.get(card.key) ?? card.key,
    ...(card.kind === "answerRecap" && card.startQuestionKey
      ? {
          startQuestionKey:
            mapping.get(card.startQuestionKey) ?? card.startQuestionKey,
        }
      : {}),
  }))

  if (stable.defaults?.showCompositionScopeAliases) {
    stable.defaults.showCompositionScopeAliases = Object.fromEntries(
      Object.entries(stable.defaults.showCompositionScopeAliases).map(
        ([key, value]) => [mapping.get(key) ?? key, value],
      ),
    )
  }

  // Roster/teams remain native-owned and never become chat source.
  stable.settings = (stable.settings ?? [])
    .filter((setting) => !["roster", "team"].includes(setting.scope))
    .map((setting) => ({
      ...setting,
      targetKey: mapping.get(setting.targetKey) ?? setting.targetKey,
      ...(setting.scope === "leaderboard" &&
      setting.property === "afterQuestionIds" &&
      Array.isArray(setting.valueJson)
        ? {
            valueJson: setting.valueJson.map((key: unknown) =>
              typeof key === "string" ? (mapping.get(key) ?? key) : key,
            ),
          }
        : {}),
    }))

  return JSON.parse(
    JSON.stringify(tadaShowV1Schema.parse(stable)),
  ) as TadaShowV1
}
function materialize(
  show: TadaShowV1,
  original: { quizz: Record<string, unknown>; extras: Extras },
  {
    quizId,
    operationDigest,
    duplicate,
  }: {
    quizId: string
    operationDigest: string
    duplicate?: { cardKey: string; newCardKey: string }
  },
) {
  const converted = authoredShowToNativeBundleDraft(show, quizId)

  if (
    !converted.ok ||
    !converted.bundleDraft ||
    !isQuizExtrasV2(converted.bundleDraft.extras)
  ) {
    throw new ToolError("VALIDATION_FAILED")
  }

  const generated = converted.bundleDraft.extras
  const prior = new Map(
    original.extras.timeline.map((item) => [`native-${item.id}`, item]),
  )
  const mapping = new Map<string, string>()
  const sceneCopies = new Map<string, Extras["scenes"][string]>()
  const priorScenes = new Map(Object.entries(original.extras.scenes))
  for (const [index, card] of show.cards.entries()) {
    const before = prior.get(card.key),
      after = generated.timeline[index]

    if (!before) {
      mapping.set(
        after.id,
        stableUuid(`${operationDigest}:${card.key}:timeline`),
      )

      if (after.kind === "question") {
        mapping.set(
          after.questionId,
          stableUuid(`${operationDigest}:${card.key}:question`),
        )
      } else {
        mapping.set(
          after.sceneId,
          stableUuid(`${operationDigest}:${card.key}:scene`),
        )
      }

      const source =
        duplicate?.newCardKey === card.key
          ? prior.get(duplicate.cardKey)
          : undefined

      if (source && "sceneId" in source && "sceneId" in after) {
        const nextSceneId = mapping.get(after.sceneId)
        const nativeSource = priorScenes.get(source.sceneId)

        if (nextSceneId && nativeSource) {
          sceneCopies.set(nextSceneId, structuredClone(nativeSource))
        }
      }

      continue
    }

    if (before.kind !== after.kind) {
      throw new ToolError("VALIDATION_FAILED")
    }

    mapping.set(after.id, before.id)

    if (before.kind === "question" && after.kind === "question") {
      mapping.set(after.questionId, before.questionId)
    } else if ("sceneId" in before && "sceneId" in after) {
      mapping.set(after.sceneId, before.sceneId)
    }
  }
  const extras = quizExtrasV2Schema.parse(
    replaceReferences(JSON.parse(JSON.stringify(generated)), mapping),
  )
  // Native scene schemas also carry renderer-specific presentation data which
  // has no authored field. Keep those fields when editing supported content.
  for (const [sceneId, scene] of Object.entries(extras.scenes)) {
    const previous = priorScenes.get(sceneId) ?? sceneCopies.get(sceneId)

    if (!previous) {
      continue
    }

    const schema = authoredCardSchema.options.find(
      (option) => option.shape.kind.value === scene.kind,
    )

    if (!schema) {
      throw new ToolError("VALIDATION_FAILED")
    }

    const editable = new Set([
      ...Object.keys(schema.shape),
      "id",
      "startQuestionId",
    ])
    const nativeOnly = Object.fromEntries(
      Object.entries(previous).filter(([key]) => !editable.has(key)),
    )
    Reflect.set(extras.scenes, sceneId, { ...nativeOnly, ...scene })
  }
  // Preserve native data outside the content editing surface.
  extras.roster = structuredClone(original.extras.roster)
  extras.teams = structuredClone(original.extras.teams)
  extras.audio = structuredClone(original.extras.audio)
  extras.revision = original.extras.revision

  return {
    quizz: JSON.parse(JSON.stringify(converted.bundleDraft.quizz)) as Record<
      string,
      unknown
    >,
    extras: normalizeLegacyStageLook(quizExtrasV2Schema.parse(extras)),
  }
}
function safeReceiptDirectory(injections: StorageInjections) {
  const root = injections.getPath("extensions/studio-authoring-operations")
  fs.mkdirSync(root, { recursive: true, mode: 0o700 })

  if (
    !fs.lstatSync(root).isDirectory() ||
    fs.lstatSync(root).isSymbolicLink()
  ) {
    throw new ToolError("DEPENDENCY_UNAVAILABLE")
  }

  return root
}
function writeReceipt(file: string, value: unknown) {
  const temp = `${file}.tmp-${randomUUID()}`
  fs.writeFileSync(temp, canonicalJson(value), {
    mode: 0o600,
    flag: "wx",
    flush: true,
  })
  fs.renameSync(temp, file)

  // Node cannot flush a directory handle on Windows. The receipt data was
  // flushed on its writable handle before the rename.
  if (process.platform === "win32") {
    return
  }

  const parent = fs.openSync(path.dirname(file), "r")

  try {
    fs.fsyncSync(parent)
  } finally {
    fs.closeSync(parent)
  }
}

function processIdentity(pid: number): string | undefined {
  if (process.platform === "linux") {
    try {
      // Field 22 is process start time; the command name may itself contain spaces.
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8")

      return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return undefined
      }

      throw new ToolError("DEPENDENCY_UNAVAILABLE")
    }
  }

  try {
    process.kill(pid, 0)

    return "running"
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") {
      return undefined
    }

    throw new ToolError("DEPENDENCY_UNAVAILABLE")
  }
}
function acquireLock(file: string): () => void {
  const candidate = `${file}.${randomUUID()}`
  fs.writeFileSync(
    candidate,
    canonicalJson({ pid: process.pid, start: processIdentity(process.pid) }),
    { mode: 0o600, flag: "wx" },
  )

  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        fs.linkSync(candidate, file)
        const owned = fs.lstatSync(file)

        return () => {
          const current = fs.lstatSync(file, { throwIfNoEntry: false })

          if (current?.ino === owned.ino && current.dev === owned.dev) {
            fs.unlinkSync(file)
          }
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempt > 0) {
          throw new ToolError("DEPENDENCY_UNAVAILABLE")
        }

        const previous = fs.lstatSync(file)

        if (
          !previous.isFile() ||
          previous.isSymbolicLink() ||
          previous.size > 512
        ) {
          throw new ToolError("DEPENDENCY_UNAVAILABLE")
        }

        const owner = z
          .strictObject({ pid: z.number().int().positive(), start: z.string() })
          .parse(JSON.parse(fs.readFileSync(file, "utf8")))

        if (processIdentity(owner.pid) === owner.start) {
          throw new ToolError("DEPENDENCY_UNAVAILABLE")
        }

        const current = fs.lstatSync(file, { throwIfNoEntry: false })

        if (current?.ino === previous.ino && current.dev === previous.dev) {
          fs.unlinkSync(file)
        }
      }
    }
    throw new ToolError("DEPENDENCY_UNAVAILABLE")
  } finally {
    fs.unlinkSync(candidate)
  }
}

/** Receives the same owner-scoped native injections as authenticated Studio. */
export function createStudioNativeAuthoring(
  injections: StorageInjections,
  authoring?: AuthoringPolicy,
) {
  const service = new CompositeStorageService(injections)
  const load = (id: string) => {
    const quizId = studioGameId.parse(id)
    const source = (() => {
      try {
        return service.getCompositeQuiz(quizId)
      } catch {
        throw new ToolError("NOT_FOUND")
      }
    })()

    if (!source.digestMatches) {
      throw new ToolError("REVISION_CONFLICT", {
        currentRevision: source.extras?.revision ?? 1,
      })
    }

    if (source.extras === null && sidecarExists(injections.getPath, quizId)) {
      throw new ToolError("VALIDATION_FAILED")
    }

    const { quizz } = source
    const count = Array.isArray(quizz.questions) ? quizz.questions.length : 0
    const legacy = source.extras === null || !isQuizExtrasV2(source.extras)
    const extras = (() => {
      if (!source.extras) {
        return createDefaultQuizExtrasV2(
          quizId,
          Array.from({ length: count }, (_, index) =>
            stableUuid(`${quizId}:question:${index}`),
          ),
          source.baseDigest,
        )
      }

      if (isQuizExtrasV2(source.extras)) {
        return source.extras
      }

      return upgradeLegacyExtrasToV2(quizz, source.extras, {
        quizId,
        baseDigest: source.baseDigest,
      })
    })()

    if (legacy) {
      extras.timeline = extras.timeline.map((item, index) => ({
        ...item,
        id: stableUuid(`${quizId}:timeline:${index}`),
      }))
    }

    const show = publicShow(quizz, extras)

    if (show.cards.length > 128 || utf8Bytes(canonicalJson(show)) > 262_144) {
      throw new ToolError("QUOTA_EXCEEDED")
    }

    const data = studioGameData.parse({
      quizId,
      revision: extras.revision,
      authoredShowJson: canonicalJson(show),
      cardRefs: studioCardRefs(show),
      baseDigest: source.baseDigest,
    })

    return { data, show, quizz, extras }
  }

  return Object.freeze({
    get(quizId: string, expectedRevision?: number) {
      const { data } = load(quizId)

      if (
        expectedRevision !== undefined &&
        data.revision !== expectedRevision
      ) {
        throw new ToolError("REVISION_CONFLICT", {
          currentRevision: data.revision,
        })
      }

      return data
    },
    edit(quizId: string, raw: NativeEdit, authorityKey: string) {
      const input = studioNativeEditSchema.parse(raw)
      studioGameId.parse(quizId)

      if (!authorityKey || authorityKey.length > 256) {
        throw new ToolError("SCOPE_REQUIRED")
      }

      const digest = hashJson({ quizId, input, authorityKey })
      const root = safeReceiptDirectory(injections)
      const file = path.join(
        root,
        `${hashJson({ quizId, authorityKey, key: input.idempotencyKey })}.json`,
      )
      const lock = path.join(root, `${hashJson({ quizId })}.lock`)
      const release = acquireLock(lock)

      try {
        let prior: Record<string, unknown> | undefined = undefined

        if (fs.existsSync(file)) {
          if (
            fs.lstatSync(file).isSymbolicLink() ||
            fs.statSync(file).size > 1_048_576
          ) {
            throw new ToolError("DEPENDENCY_UNAVAILABLE")
          }

          prior = JSON.parse(fs.readFileSync(file, "utf8")) as Record<
            string,
            unknown
          >

          if (prior.digest !== digest) {
            throw new ToolError("REQUEST_KEY_REUSED")
          }

          if (prior.state === "done") {
            return studioGameMutationData.parse(prior.result)
          }
        }

        const original = load(quizId)

        if (prior?.state === "pending") {
          if (
            original.data.revision === input.expectedRevision + 1 &&
            prior.targetDigest === nativeDigest(original.quizz, original.extras)
          ) {
            const result = mutationData(original.data)
            writeReceipt(file, { digest, state: "done", result })

            return result
          }

          // An uncertain command never issues a second write at a later revision.
          if (original.data.revision !== input.expectedRevision) {
            throw new ToolError("REVISION_CONFLICT", {
              currentRevision: original.data.revision,
            })
          }
        }

        if (original.data.revision !== input.expectedRevision) {
          throw new ToolError("REVISION_CONFLICT", {
            currentRevision: original.data.revision,
          })
        }

        const permitted = urls(original.show)
        for (const url of authoring?.allowedPublicAssetUrls ?? []) {
          permitted.add(url)
        }
        for (const media of injections.listMedia?.() ?? []) {
          permitted.add(media.url)
        }
        const policy = withThemeDefinitions(
          {
            ...authoring,
            allowedPublicAssetUrls: permitted,
            trustedDefaults: original.show.defaults,
            semantic: authoring?.semantic ?? {},
          },
          injections.getThemeDefinitions?.() ?? [],
          injections.getInstalledAssets?.() ?? [],
        )
        const registry = policy.themeRegistry ?? showThemeRegistry
        for (const url of policy.allowedPrivateAssetUrls ?? []) {
          permitted.add(url)
        }
        for (const theme of registry.list()) {
          for (const asset of theme.assets) {
            permitted.add(asset.url)
          }
        }
        const patched = applySemanticPatch(
          canonicalJson(original.show),
          input.patch,
          policy,
        )
        const show = tadaShowV1Schema.parse(JSON.parse(patched))
        // Native game theme selection is a pure transaction on the saved
        // document. Keep the existing semantic allowlist (applySemanticPatch
        // above); do not round-trip untouched questions/scene metadata through
        // the restricted OAuth draft authoring model.
        const target = (() => {
          if (input.patch.kind === "select-theme") {
            const plan = planGameThemeChange({
              defaults: original.extras.defaults,
              items: original.extras.timeline,
              posterUrl: original.extras.authoring?.posterUrl,
              next: { ...input.patch.theme, overrides: {} },
              registry,
            })

            if (!plan) {
              throw new ToolError("VALIDATION_FAILED")
            }

            const { id: _storageId, ...quizz } = original.quizz

            return {
              quizz,
              extras: quizExtrasV2Schema.parse({
                ...original.extras,
                baseDigest: computeCanonicalBaseDigest(quizz),
                defaults: { ...original.extras.defaults, ...plan.defaults },
                authoring: {
                  ...original.extras.authoring,
                  posterUrl: plan.posterUrl,
                },
              }),
            }
          }

          for (const url of storedSemanticAdmission(show, policy).values()) {
            permitted.add(url)
          }
          for (const url of urls(show)) {
            if (!permitted.has(url)) {
              throw new ToolError("VALIDATION_FAILED")
            }
          }

          return materialize(show, original, {
            quizId,
            operationDigest: digest,
            ...(input.patch.kind === "duplicate-card"
              ? { duplicate: input.patch }
              : {}),
          })
        })()
        const nextExtras = {
          ...target.extras,
          quizId,
          revision: original.data.revision + 1,
        }
        // Native updateQuizz canonicalizes identity into the stored object.
        const targetDigest = nativeDigest(
          { ...target.quizz, id: quizId },
          nextExtras,
        )

        if (prior && prior.targetDigest !== targetDigest) {
          throw new ToolError("DEPENDENCY_UNAVAILABLE")
        }

        if (!prior) {
          writeReceipt(file, { digest, state: "pending", targetDigest })
        }

        const saved = service.saveCompositeQuiz({
          quizId,
          expectedRevision: input.expectedRevision,
          ...target,
        })
        const current = load(quizId)

        if (
          current.data.revision !== saved.revision ||
          targetDigest !== nativeDigest(current.quizz, current.extras)
        ) {
          throw new ToolError("DEPENDENCY_UNAVAILABLE")
        }

        const result = mutationData(current.data)
        writeReceipt(file, { digest, state: "done", result })

        return result
      } finally {
        release()
      }
    },
  })
}
