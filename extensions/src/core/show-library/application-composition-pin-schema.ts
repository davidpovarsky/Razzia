import { z } from "zod"
import { themeVersionSchema } from "../show-themes/version"

const digestSchema = z.string().regex(/^[a-f0-9]{64}$/u)
const identifierSchema = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-zA-Z0-9._-]+$/u)

/** An immutable private workspace configuration reference, never a code grant. */
export const applicationCompositionPinSchema = z.strictObject({
  workspaceId: z.uuid(),
  documentId: identifierSchema,
  version: themeVersionSchema,
  digest: digestSchema,
  rendererBuildSha256: digestSchema,
})

export type ApplicationCompositionPin = z.infer<
  typeof applicationCompositionPinSchema
>
