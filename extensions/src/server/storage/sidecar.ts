import fs from "node:fs"
import path from "node:path"
import {
  quizExtrasV1Schema,
  quizExtrasV2Schema,
  normalizeLegacyStageLook,
  type AnyQuizExtras,
  type ShowThemeDefinition,
} from "../../core/index"

import type { UploadedMedia } from "@razzia/common/types/game"
import type { NativeCreationPort } from "./creation-reservation"
import type { VerifiedPublicPackage } from "../packages/public-publication"

export interface StorageInjections {
  getPath: (subPath?: string) => string
  getQuizzById: (id: string) => unknown
  saveQuizz: (data: unknown) => { id: string }
  updateQuizz: (id: string, data: unknown) => { id: string }
  deleteQuizz: (id: string) => void
  listMedia?: () => UploadedMedia[]
  /** Native active-account author scope only; never a public request's principal. */
  installPublicPackage?: (publication: VerifiedPublicPackage) => void
  /** Resolved only inside the trusted active-account scope; never caller input. */
  getThemeDefinitions?: () => readonly ShowThemeDefinition[]
  getInstalledAssets?: () => ReadonlyArray<
    ShowThemeDefinition["assets"][number]
  >
  /** Trusted owner-bound retained-theme check, shared with native media deletion. */
  isThemeMediaReferenced?: (name: string) => boolean
  /** Physical creation is opt-in at actual native composition; Map stagers omit it. */
  creation?: NativeCreationPort
  /** Explicit native startup guard; opaque callback-backed adapters omit it. */
  recoveryBoundary?: (
    quizId: string,
    phase: "before-base" | "before-sidecar" | "after-sidecar",
  ) => void
}

export const getSidecarDirectory = (
  getPath: (subPath?: string) => string,
): string => {
  const dir = getPath("extensions/quizzes")

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }

  return dir
}

export const getSidecarFilePath = (
  getPath: (subPath?: string) => string,
  quizId: string,
): string => {
  const cleanId = path.basename(quizId).replace(/\.json$/i, "")
  const dir = getSidecarDirectory(getPath)

  return path.join(dir, `${cleanId}.json`)
}

export const sidecarExists = (
  getPath: (subPath?: string) => string,
  quizId: string,
): boolean => {
  const filePath = getSidecarFilePath(getPath, quizId)

  return fs.existsSync(filePath)
}

/**
 * Older JSON Lottie uploads copied response metadata into the strict catalog.
 * Remove only those two known transport fields in memory, then validate the
 * entire sidecar normally. Reads never rewrite stored bytes or revision state.
 */
function withoutUploadTransportMetadata(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return value
  }

  const record = value as Record<string, unknown>

  if (!Array.isArray(record.mediaCatalog)) {
    return value
  }

  const originalCatalog: unknown[] = record.mediaCatalog
  const mediaCatalog = originalCatalog.map((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return entry
    }

    if (!Object.hasOwn(entry, "format") && !Object.hasOwn(entry, "size")) {
      return entry
    }

    const item = { ...(entry as Record<string, unknown>) }
    delete item.format
    delete item.size

    return item
  })

  return mediaCatalog.some((entry, index) => entry !== originalCatalog[index])
    ? { ...record, mediaCatalog }
    : value
}

export const readSidecar = (
  getPath: (subPath?: string) => string,
  quizId: string,
  { readOnly = false }: { readOnly?: boolean } = {},
): AnyQuizExtras | null => {
  if (readOnly && !/^[A-Za-z0-9_-]+$/u.test(quizId)) {
    return null
  }

  const cleanId = path.basename(quizId).replace(/\.json$/i, "")
  const filePath = readOnly
    ? getPath(`extensions/quizzes/${cleanId}.json`)
    : getSidecarFilePath(getPath, quizId)

  try {
    if (
      !(readOnly
        ? fs.lstatSync(filePath, { throwIfNoEntry: false })?.isFile()
        : fs.existsSync(filePath))
    ) {
      return null
    }

    const raw = fs.readFileSync(filePath, "utf-8")
    const parsed = withoutUploadTransportMetadata(JSON.parse(raw))

    if (
      typeof parsed === "object" &&
      parsed !== null &&
      (parsed as Record<string, unknown>).schemaVersion === 2
    ) {
      const v2 = quizExtrasV2Schema.safeParse(parsed)

      if (v2.success) {
        return normalizeLegacyStageLook(v2.data)
      }

      console.warn(
        `[Sidecar] Warning: invalid V2 sidecar at ${filePath}:`,
        v2.error.issues,
      )

      return null
    }

    const validated = quizExtrasV1Schema.safeParse(parsed)

    if (!validated.success) {
      console.warn(
        `[Sidecar] Warning: invalid sidecar at ${filePath}:`,
        validated.error.issues,
      )

      return null
    }

    return validated.data
  } catch (error) {
    console.warn(`[Sidecar] Failed to read sidecar at ${filePath}:`, error)

    return null
  }
}

export const writeSidecar = (
  getPath: (subPath?: string) => string,
  quizId: string,
  extras: AnyQuizExtras,
): void => {
  const filePath = getSidecarFilePath(getPath, quizId)
  const content = JSON.stringify(extras, null, 2)

  fs.writeFileSync(filePath, content, "utf-8")
}

export const deleteSidecar = (
  getPath: (subPath?: string) => string,
  quizId: string,
): boolean => {
  const filePath = getSidecarFilePath(getPath, quizId)

  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath)

    return true
  }

  return false
}
