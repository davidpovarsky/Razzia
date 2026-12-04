import { z } from "zod"
import type { BackgroundSample } from "./background-treatment"

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/u)

/** Authored colors only: persisted values never contain CSS, URLs or markup. */
export const backgroundFillSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("solid"), color }),
  z.strictObject({
    kind: z.literal("linear-gradient"),
    from: color,
    to: color,
    angle: z.number().int().min(0).max(360),
  }),
])

export type BackgroundFill = z.infer<typeof backgroundFillSchema>

export function backgroundFillImage(value: unknown): string | undefined {
  const parsed = backgroundFillSchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  const fill = parsed.data

  return fill.kind === "solid"
    ? `linear-gradient(${fill.color}, ${fill.color})`
    : `linear-gradient(${fill.angle}deg, ${fill.from}, ${fill.to})`
}

/** Gradients use the existing conservative scrim; endpoint samples are insufficient. */
export function backgroundFillSamples(
  value: BackgroundFill,
): BackgroundSample[] | undefined {
  if (value.kind !== "solid") {
    return undefined
  }

  return [
    [
      Number.parseInt(value.color.slice(1, 3), 16),
      Number.parseInt(value.color.slice(3, 5), 16),
      Number.parseInt(value.color.slice(5, 7), 16),
    ],
  ]
}
