import { timingSafeEqual } from "node:crypto"
import { createMiddleware } from "hono/factory"
import type { ApiEnv } from "@razzia/socket/api/factory"

/** The separate internal credential is optional for existing installations. */
export const requirePilotBackendSecret = createMiddleware<ApiEnv>(
  async (c, next) => {
    const expected =
      process.env.TADA_PILOT_INTERNAL_SECRET ?? process.env.TADA_PILOT_SECRET
    const actual = c.req.header("x-tada-pilot-secret") ?? ""
    const expectedBytes = Buffer.from(expected ?? "")
    const actualBytes = Buffer.from(actual)

    if (
      !expected ||
      expectedBytes.length !== actualBytes.length ||
      !timingSafeEqual(expectedBytes, actualBytes)
    ) {
      return c.json({ error: "errors:auth.unauthorized" }, 401)
    }

    await next()
  },
)
