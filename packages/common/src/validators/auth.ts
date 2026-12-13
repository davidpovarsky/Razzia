import { SESSION_ROLES } from "@razzia/common/constants"
import z from "zod"

export const usernameValidator = z
  .string()
  .trim()
  .min(1, "errors:auth.usernameTooShort")
  .max(24, "errors:auth.usernameTooLong")
  .refine(
    (value) => /[\p{L}\p{N}\p{S}\p{P}]/u.test(value),
    "errors:auth.usernameTooShort",
  )

export const inviteCodeValidator = z
  .string()
  .length(6, "errors:auth.invalidInviteCode")

export const sessionClaimsValidator = z
  .object({
    sub: z.string().min(1),
    role: z.enum(SESSION_ROLES),
    iat: z.number(),
    exp: z.number(),
    sid: z.uuid().optional(),
    managedClientId: z.uuid().optional(),
  })
  .refine(
    (claims) =>
      !claims.managedClientId ||
      (claims.role === SESSION_ROLES.MANAGER &&
        claims.sub === claims.managedClientId &&
        Boolean(claims.sid)),
    "Invalid managed-client claims",
  )

export const joinTicketClaimsValidator = z.object({
  sub: z.string().min(1),
  gameId: z.string().min(1),
  username: usernameValidator.optional(),
  rosterPlayerId: z.string().optional(),
  phoneE164: z.string().optional(),
  source: z.enum(["web", "phone"]).optional(),
  iat: z.number(),
  exp: z.number(),
})

export const managerLoginValidator = z.object({
  password: z.string().min(1, "errors:manager.invalidPassword"),
})

export const sessionRequestValidator = z.object({
  token: z.string().optional(),
})
