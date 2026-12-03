import { zValidator } from "@hono/zod-validator"
import { soundPackSchema } from "@razzia/extensions/core"
import { apiFactory } from "@razzia/socket/api/factory"
import { requireManager } from "@razzia/socket/api/middleware"
import {
  listSoundPacks,
  MAX_SOUND_PACK_BYTES,
  saveSoundPack,
  SoundPackError,
} from "@razzia/socket/services/sound-packs"
import { bodyLimit } from "hono/body-limit"
import { HTTPException } from "hono/http-exception"
import { z } from "zod"

const saveSchema = z.strictObject({
  pack: soundPackSchema,
  expectedDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .optional(),
})

export const soundPacks = apiFactory
  .createApp()
  .use("*", requireManager)
  .use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store")
    await next()
  })
  .onError((error, c) => {
    if (error instanceof SoundPackError) {
      return c.json({ error: error.message }, error.status)
    }

    if (error instanceof z.ZodError) {
      return c.json({ error: "invalid-sound-pack" }, 400)
    }

    if (error instanceof HTTPException) {
      return c.json({ error: "invalid-sound-pack-request" }, error.status)
    }

    console.error("Sound pack operation failed", error.name)

    return c.json({ error: "sound-pack-storage-unavailable" }, 500)
  })
  .get("/", (c) => c.json(listSoundPacks()))
  .post(
    "/",
    bodyLimit({
      maxSize: MAX_SOUND_PACK_BYTES + 1024,
      onError: (c) => c.json({ error: "sound-pack-too-large" }, 413),
    }),
    zValidator("json", saveSchema),
    (c) => {
      const input = c.req.valid("json")

      return c.json(saveSoundPack(input.pack, input.expectedDigest))
    },
  )
