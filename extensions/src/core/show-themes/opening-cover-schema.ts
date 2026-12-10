import { z } from "zod"

const color = z.string().regex(/^#[a-fA-F0-9]{6}$/u)

/** Positions are percentages of the existing 1920 × 1080 stage, never raw CSS. */
const textArea = z
  .strictObject({
    x: z.number().min(0).max(100),
    y: z.number().min(0).max(100),
    width: z.number().positive().max(100),
    height: z.number().positive().max(100),
    fontSize: z.number().min(24).max(240),
    color,
    font: z.enum(["theme", "celebration-serif"]),
    fontWeight: z.enum(["400", "500", "600", "700", "800", "900"]),
    textAlign: z.enum(["start", "center", "end"]),
    lineHeight: z.number().min(0.9).max(1.8),
    letterSpacing: z.number().min(-0.1).max(0.3).optional(),
    italic: z.boolean().optional(),
    uppercase: z.boolean().optional(),
    relief: z.enum(["none", "soft", "raised-gold"]).optional(),
  })
  .refine((area) => area.x + area.width <= 100 && area.y + area.height <= 100, {
    message: "Opening text must remain within the stage",
  })

/** A title-free approved opening background plus live, editable text positions. */
export const openingCoverLayoutSchema = z.strictObject({
  fallbackColor: color,
  title: textArea,
  subtitle: textArea.optional(),
  titleLeadingWord: z
    .strictObject({
      scale: z.number().min(0.25).max(0.75),
      heightPercent: z.number().min(10).max(40),
    })
    .optional(),
})

export type OpeningCoverLayout = z.infer<typeof openingCoverLayoutSchema>

export type OpeningCoverTextArea = OpeningCoverLayout["title"]
