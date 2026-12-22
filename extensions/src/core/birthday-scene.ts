import { z } from "zod"
import { safeMediaUrlSchema } from "./media"

export const BIRTHDAY_ROUND_MOTIONS = [
  "none",
  "static",
  "memory-album",
  "through-the-years",
  "personal-memories",
  "spotlight",
] as const

const personFields = {
  honoree: z.string().max(120).optional(),
  age: z.number().int().min(0).max(150).optional(),
}

export const birthdayPersonSchema = z.strictObject(personFields)
export const birthdayTransitionSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("round"),
    motion: z.enum(BIRTHDAY_ROUND_MOTIONS),
  }),
  z.strictObject({
    kind: z.literal("tribute"),
    enabled: z.boolean().default(false),
    ...personFields,
    imageUrl: safeMediaUrlSchema.optional(),
  }),
])

export type BirthdayPerson = z.infer<typeof birthdayPersonSchema>
export type BirthdayTransition = z.infer<typeof birthdayTransitionSchema>

export function isBirthdaySceneEnabled(scene?: {
  kind: string
  title?: string
  description?: string
  birthday?: BirthdayPerson | BirthdayTransition
}): boolean {
  if (
    scene?.kind !== "transition" ||
    !scene.birthday ||
    !("kind" in scene.birthday)
  ) {
    return true
  }

  const birthday = scene.birthday

  if (birthday.kind === "round") {
    return birthday.motion !== "none"
  }

  return (
    birthday.enabled &&
    Boolean(
      scene.title?.trim() ||
      scene.description?.trim() ||
      birthday.honoree?.trim() ||
      birthday.age !== undefined ||
      birthday.imageUrl,
    )
  )
}

/** The shared outro can own the exit sweep of a real, manual tribute. */
export function isManualBirthdayTribute(scene?: {
  kind: string
  title?: string
  description?: string
  advance?: string
  birthday?: BirthdayPerson | BirthdayTransition
}): boolean {
  return Boolean(
    scene?.kind === "transition" &&
    scene.advance === "manual" &&
    scene.birthday &&
    "kind" in scene.birthday &&
    scene.birthday.kind === "tribute" &&
    isBirthdaySceneEnabled(scene),
  )
}
