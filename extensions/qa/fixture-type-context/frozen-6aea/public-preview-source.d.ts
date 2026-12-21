import type { z } from "zod"
import type { tadaShowV1Schema } from "./source/extensions/src/core/show-authoring-schema"

/** Field types inferred from frozen6aea sourceSchema and ApplicationPreviewDraft. */
export interface PublicPreviewSource {
  source:
    | { kind: "account-owned"; quizId: string; immutableRevision: string }
    | { kind: "published-demo"; catalogueId: string; immutableRevision: string }
  show: z.infer<typeof tadaShowV1Schema>
  assets: Array<{ url: string; bytes: number; sha256: string }>
}

/** Original explicit null branches and final {source, show, assets} projection. */
export declare function readPublicPreviewSource(
  catalogueId: string,
): PublicPreviewSource | null

export declare function publicGameCatalogueEnabled(): boolean
