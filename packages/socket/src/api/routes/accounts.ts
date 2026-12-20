import { zValidator } from "@hono/zod-validator"
import { SESSION_ROLES } from "@razzia/common/constants"
import { mintToken } from "@razzia/socket/services/auth"
import { rememberAccountBrowser } from "@razzia/socket/services/account-browser-cookie"
import { retireManagedClientCookie } from "@razzia/socket/services/managed-client-session"
import { accountsEnabled } from "@razzia/socket/services/account-scope"
import { checkAccountConfiguration } from "@razzia/socket/services/account-db"
import {
  accountForEmail,
  authenticate,
  consumeCode,
  registerAccount,
  resetPassword,
  verifyRegistrationPassword,
  limitAction,
} from "@razzia/socket/services/account-auth"
import {
  requestAccountReset,
  sendAccountMail,
} from "@razzia/socket/services/account-mail"
import { requireManager } from "@razzia/socket/api/middleware"
import {
  getAccount,
  ensureAccountStorage,
  updateAccountDisplayName,
  updateAccountSupportPhone,
} from "@razzia/socket/services/account-directory"
import { normalizeSupportPhone } from "@razzia/socket/services/support-phone"
import { setCookie } from "hono/cookie"
import { Hono, type Context } from "hono"
import { PasswordWorkBusyError } from "@razzia/socket/services/password-work"
import { bodyLimit } from "hono/body-limit"
import { z } from "zod"
import {
  activityContextForAccount,
  activityFailure,
  activityLogin,
} from "../../services/activity-instrumentation"
import { recordActivity } from "../../services/activity-runtime"

const credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((value) => value.trim().toLowerCase()),
  password: z.string().min(12).max(128),
})
const emailOnly = credentials.pick({ email: true })
const codeBody = emailOnly.extend({ code: z.string().regex(/^\d{6}$/u) })
const verifyBody = credentials.extend({ code: z.string().regex(/^\d{6}$/u) })
const passwordReset = codeBody.extend({ password: z.string().min(12).max(128) })
const displayNameBody = z.strictObject({
  displayName: z
    .string()
    .refine(
      (name) => !/[@<>\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name),
    )
    .trim()
    .min(1)
    .max(60)
    .nullable(),
})
const supportPhoneBody = z.object({
  phone: z.union([z.string(), z.null()]),
})
const commonCookie = {
  path: "/media",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "Lax" as const,
}

async function passwordAdmissionResponse<T extends Response>(
  c: Context,
  action: () => Promise<T>,
) {
  try {
    return await action()
  } catch (error) {
    if (!(error instanceof PasswordWorkBusyError)) {
      throw error
    }

    c.header("Retry-After", "1")

    return c.json({ error: "too-many-requests" }, 429)
  }
}

export const accounts = new Hono()
  .use("*", async (c, next) => {
    if (!accountsEnabled()) {
      return c.json({ error: "accounts-disabled" }, 404)
    }

    checkAccountConfiguration()
    c.header("Cache-Control", "no-store")
    await next()
  })
  // Credentials and verification payloads are small; bound bytes before JSON.
  .use("*", bodyLimit({ maxSize: 16_384 }))
  .post("/register", zValidator("json", credentials), (c) =>
    passwordAdmissionResponse(c, async () => {
      if (!limitAction("registration:global", 1000, 86400000)) {
        return c.json({ error: "too-many-requests" }, 429)
      }

      const { email, password } = c.req.valid("json")
      const alreadyRegistered = accountForEmail(email)
      const user = await registerAccount(email, password)

      if (!alreadyRegistered) {
        recordActivity({
          ...activityContextForAccount(user.id, c),
          name: "auth.signup",
          outcome: "success",
          dedupKey: `signup:${user.id}`,
          metadata: { method: "password", provenance: "accounts" },
        })
      }

      if (!user.verified) {
        await sendAccountMail(user, "verify")
      }

      return c.json({ status: "check_email" }, 202)
    }),
  )
  .post("/verify", zValidator("json", verifyBody), (c) =>
    passwordAdmissionResponse(c, async () => {
      const { email, code, password } = c.req.valid("json")

      if (!limitAction(`verify:${email}`, 40, 3600000)) {
        return c.json({ error: "too-many-requests" }, 429)
      }

      if (!(await verifyRegistrationPassword(email, password))) {
        return c.json({ error: "invalid-credentials" }, 400)
      }

      const user = consumeCode(email, "verify", code)

      if (!user) {
        return c.json({ error: "invalid-or-expired-code" }, 400)
      }

      ensureAccountStorage(user.id)

      return c.json({ status: "verified" })
    }),
  )
  .post("/resend", zValidator("json", emailOnly), async (c) => {
    const { email } = c.req.valid("json")
    const user = accountForEmail(email)

    if (user && !user.verified) {
      await sendAccountMail(user, "verify")
    }

    return c.json({ status: "check_email" }, 202)
  })
  .post("/login", zValidator("json", credentials), (c) =>
    passwordAdmissionResponse(c, async () => {
      if (!limitAction("login:global", 10000, 3600000)) {
        activityFailure(c, "auth.failure", "rate_limited")

        return c.json({ error: "too-many-requests" }, 429)
      }

      const { email, password } = c.req.valid("json")
      const user = await authenticate(email, password)

      if (!user) {
        activityFailure(c, "auth.failure")

        return c.json({ error: "invalid-credentials" }, 401)
      }

      const session = await mintToken(user.id, SESSION_ROLES.MANAGER)
      await retireManagedClientCookie(c)
      await rememberAccountBrowser(c, session)
      setCookie(c, "tdz_media_auth", session.token, {
        ...commonCookie,
        maxAge: 12 * 60 * 60,
      })

      await activityLogin(user.id, session.token, {
        context: c,
        method: "password",
      })

      return c.json({ ...session, email: user.email })
    }),
  )
  .post("/forgot", zValidator("json", emailOnly), async (c) => {
    await requestAccountReset(c.req.valid("json").email)

    return c.json({ status: "check_email" }, 202)
  })
  .post("/reset", zValidator("json", passwordReset), (c) =>
    passwordAdmissionResponse(c, async () => {
      const { email, code, password } = c.req.valid("json")
      const ok = await resetPassword(email, code, password)

      if (!ok) {
        return c.json({ error: "invalid-or-expired-code" }, 400)
      }

      const recovered = accountForEmail(email)

      if (recovered) {
        ensureAccountStorage(recovered.id)
      }

      return c.json({ status: "password_updated" })
    }),
  )
  .get("/me", requireManager, (c) => {
    const account = getAccount(c.get("claims").sub)

    if (!account) {
      return c.json({ error: "unauthorized" }, 401)
    }

    return c.json(account)
  })
  .patch(
    "/me/display-name",
    requireManager,
    zValidator("json", displayNameBody, (result, c) => {
      if (!result.success) {
        return c.json({ error: "invalid-display-name" }, 400)
      }
    }),
    (c) => {
      const { displayName } = c.req.valid("json")
      const result = updateAccountDisplayName(c.get("claims").sub, displayName)

      if (result === "not_found") {
        return c.json({ error: "unauthorized" }, 401)
      }

      if (result === "unavailable") {
        c.header("Retry-After", "5")

        return c.json({ error: "display-name-unavailable" }, 503)
      }

      return c.json({ displayName })
    },
  )
  .patch(
    "/me/support-phone",
    requireManager,
    zValidator("json", supportPhoneBody, (result, c) => {
      if (!result.success) {
        return c.json({ error: "invalid-phone" }, 400)
      }
    }),
    (c) => {
      const accountId = c.get("claims").sub

      if (!limitAction(`support-phone:${accountId}`, 20, 900_000)) {
        return c.json({ error: "too-many-requests" }, 429)
      }

      const { phone } = c.req.valid("json")
      let normalized: string | null = null

      if (phone !== null && phone !== "") {
        normalized = normalizeSupportPhone(phone, { defaultRegion: null })

        if (!normalized) {
          return c.json({ error: "invalid-phone" }, 400)
        }
      }

      const updated = updateAccountSupportPhone(accountId, normalized)

      if (!updated.ok) {
        if (updated.error === "phone_in_use") {
          return c.json({ error: "phone-already-in-use" }, 409)
        }

        return c.json({ error: "unauthorized" }, 401)
      }

      return c.json({ supportPhoneE164: updated.supportPhoneE164 })
    },
  )
