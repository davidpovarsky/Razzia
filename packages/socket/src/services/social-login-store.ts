import { createHmac, randomBytes, randomUUID } from "node:crypto"
import { getAccountDb } from "./account-db"
import { activeAccount, authenticate, type PublicAccount } from "./account-auth"
import {
  opaqueSocialValue,
  socialIssuer,
  type SocialProvider,
  type VerifiedSocialIdentity,
} from "./social-identity"

export const SOCIAL_FLOW_SECONDS = 10 * 60

export const SOCIAL_HANDOFF_SECONDS = 3 * 60

const opaque = (value: string | undefined): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{43}$/u.test(value)
const digest = (purpose: string, value: string) =>
  createHmac("sha256", process.env.JWT_SECRET ?? "")
    .update(`${purpose}:${value}`)
    .digest("hex")

/** A narrow local redirect contract; no arbitrary auth paths, tokens or origins. */
export function socialReturnTo(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 600 ||
    /[\\\r\n]/u.test(value) ||
    !value.startsWith("/")
  ) {
    return "/studio"
  }

  let url: URL | undefined = undefined

  try {
    url = new URL(value, "https://tadazz.invalid")
  } catch {
    return "/studio"
  }

  if (url.origin !== "https://tadazz.invalid" || url.hash) {
    return "/studio"
  }

  const game = url.searchParams.get("game")
  const edit =
    url.searchParams.size === 3 && url.searchParams.get("intent") === "edit"

  if (
    url.pathname === "/" &&
    (url.searchParams.size === 2 || edit) &&
    url.searchParams.get("view") === "product" &&
    game !== null &&
    /^[A-Za-z0-9_-]{1,160}$/u.test(game)
  ) {
    return `/?view=product&game=${encodeURIComponent(game)}${edit ? "&intent=edit" : ""}`
  }

  if (url.search) {
    return "/studio"
  }

  if (
    /^\/studio\/package-preview\/[A-Za-z0-9_-]{1,160}\/[1-9][0-9]{0,15}\/[A-Za-z0-9._-]{1,160}$/u.test(
      url.pathname,
    ) ||
    /^\/studio\/package-save-consent\/[A-Za-z0-9_-]{1,160}$/u.test(
      url.pathname,
    ) ||
    /^\/studio\/native-save-consent\/[A-Za-z0-9_-]{54}$/u.test(url.pathname)
  ) {
    return url.pathname
  }

  return /^\/(?:studio(?:\/(?:games|events|account|explore|prepare|clients|oauth-consent))?|manager\/quizz(?:\/[a-zA-Z0-9_-]+)?)\/?$/u.test(
    url.pathname,
  )
    ? url.pathname
    : "/studio"
}

interface FlowRow {
  provider: SocialProvider
  nonce: string
  verifier: string
  return_path: string
  created_at: number
}
interface HandoffRow extends Omit<
  VerifiedSocialIdentity,
  "emailAuthoritative"
> {
  digest: string
  return_path: string
  attempts: number
  email_authoritative: number
}

export function beginSocialLogin(provider: SocialProvider, returnTo: unknown) {
  const db = getAccountDb()
  const now = Date.now()
  db.prepare("DELETE FROM social_login_flows WHERE expires_at<=?").run(now)
  db.prepare("DELETE FROM social_login_handoffs WHERE expires_at<=?").run(now)
  const state = opaqueSocialValue(),
    browser = opaqueSocialValue()
  const nonce = opaqueSocialValue(),
    verifier = opaqueSocialValue()
  db.prepare(
    `INSERT INTO social_login_flows(digest,browser_digest,provider,nonce,verifier,return_path,created_at,expires_at)
    VALUES(?,?,?,?,?,?,?,?)`,
  ).run(
    digest("state", state),
    digest("browser", browser),
    provider,
    nonce,
    verifier,
    socialReturnTo(returnTo),
    now,
    now + SOCIAL_FLOW_SECONDS * 1000,
  )

  return { state, browser, nonce, verifier }
}

/** Atomically consumed only by the original browser and provider. */
export function consumeSocialFlow(
  provider: SocialProvider,
  state: string | undefined,
  browser: string | undefined,
): FlowRow | null {
  if (!opaque(state) || !opaque(browser)) {
    return null
  }

  return (
    (getAccountDb()
      .prepare(
        `DELETE FROM social_login_flows
    WHERE digest=? AND browser_digest=? AND provider=? AND expires_at>? RETURNING provider,nonce,verifier,return_path,created_at`,
      )
      .get(
        digest("state", state),
        digest("browser", browser),
        provider,
        Date.now(),
      ) as FlowRow | undefined) ?? null
  )
}

export function createSocialHandoff(
  identity: VerifiedSocialIdentity,
  browser: string,
  returnPath: string,
): string {
  const token = opaqueSocialValue()
  getAccountDb()
    .prepare(
      `INSERT INTO social_login_handoffs(digest,browser_digest,provider,subject,email,email_authoritative,return_path,expires_at)
    VALUES(?,?,?,?,?,?,?,?)`,
    )
    .run(
      digest("handoff", token),
      digest("browser", browser),
      identity.provider,
      identity.subject,
      identity.email,

      identity.emailAuthoritative ? 1 : 0,
      socialReturnTo(returnPath),
      Date.now() + SOCIAL_HANDOFF_SECONDS * 1000,
    )

  return token
}

function pendingHandoff(
  token: string | undefined,
  browser: string | undefined,
): HandoffRow | null {
  if (!opaque(token) || !opaque(browser)) {
    return null
  }

  return (
    (getAccountDb()
      .prepare(
        `SELECT digest,provider,subject,email,email_authoritative,return_path,attempts FROM social_login_handoffs
    WHERE digest=? AND browser_digest=? AND expires_at>? AND attempts<5`,
      )
      .get(digest("handoff", token), digest("browser", browser), Date.now()) as
      HandoffRow | undefined) ?? null
  )
}

export function discardSocialHandoff(token: string | undefined): void {
  if (opaque(token)) {
    getAccountDb()
      .prepare("DELETE FROM social_login_handoffs WHERE digest=?")
      .run(digest("handoff", token))
  }
}

export type SocialCompletion =
  | {
      status: "link_required"
      email: string
      provider: SocialProvider
      returnTo: string
    }
  | {
      status: "authenticated"
      account: PublicAccount
      /** Trusted transaction outcome; no new signup is inferred from a login. */
      createdAccount: boolean
      provider: SocialProvider
      returnTo: string
    }

/** Social identity is keyed by issuer+subject, NEVER implicitly by email. */
export async function completeSocialLogin(
  token: string | undefined,
  browser: string | undefined,
  { provider, password }: { provider: SocialProvider; password?: string },
): Promise<SocialCompletion> {
  const pending = pendingHandoff(token, browser)

  if (!pending || pending.provider !== provider) {
    throw new Error("social-session-expired")
  }

  const db = getAccountDb()
  const known = db
    .prepare(
      "SELECT user_id FROM social_identities WHERE issuer=? AND subject=?",
    )
    .get(socialIssuer(provider), pending.subject) as
    { user_id: string } | undefined
  let linkOwner: PublicAccount | null = null

  if (!known) {
    if (!pending.email) {
      throw new Error("social-email-required")
    }

    const candidate = db
      .prepare("SELECT id FROM accounts WHERE email=?")
      .get(pending.email) as { id: string } | undefined

    if (candidate) {
      if (!activeAccount(candidate.id)) {
        throw new Error("social-account-unavailable")
      }

      if (!password) {
        return {
          status: "link_required",
          email: pending.email,
          provider,
          returnTo: pending.return_path,
        }
      }

      const attempted = db
        .prepare(
          `UPDATE social_login_handoffs SET attempts=attempts+1
        WHERE digest=? AND expires_at>? AND attempts<5 RETURNING digest`,
        )
        .get(pending.digest, Date.now())

      if (!attempted) {
        throw new Error("social-session-expired")
      }

      linkOwner = await authenticate(pending.email, password)

      if (!linkOwner || linkOwner.id !== candidate.id) {
        throw new Error("invalid-credentials")
      }
    }
  }

  db.exec("BEGIN IMMEDIATE")

  try {
    // Recheck and consume after any asynchronous password verification.
    const consumed = db
      .prepare(
        "DELETE FROM social_login_handoffs WHERE digest=? AND expires_at>? RETURNING digest",
      )
      .get(pending.digest, Date.now())

    if (!consumed) {
      throw new Error("social-session-expired")
    }

    const identity = db
      .prepare(
        "SELECT user_id FROM social_identities WHERE issuer=? AND subject=?",
      )
      .get(socialIssuer(provider), pending.subject) as
      { user_id: string } | undefined
    let account: PublicAccount | null = null
    let createdAccount = false

    if (identity) {
      account = activeAccount(identity.user_id)
    } else {
      const candidate = db
        .prepare("SELECT id FROM accounts WHERE email=?")
        .get(pending.email) as { id: string } | undefined

      if (candidate) {
        if (!linkOwner || candidate.id !== linkOwner.id) {
          throw new Error("social-link-required")
        }

        account = activeAccount(linkOwner.id)
      } else {
        if (!pending.email || linkOwner) {
          throw new Error("social-account-unavailable")
        }
        // An old Google Account can retain a verified external address after
        // the mailbox changes hands. Do not create a persistent social login
        // anchored to that address until Tadazz has verified current ownership.

        if (pending.email_authoritative !== 1) {
          throw new Error("social-email-verification-required")
        }

        const id = randomUUID(),
          now = Date.now()
        // A new social-only account has no known password. A later verified
        // password-reset flow can establish one using the existing mechanism.
        db.prepare(
          "INSERT INTO accounts(id,email,salt,hash,verified_at,created_at) VALUES(?,?,?,?,?,?)",
        ).run(
          id,
          pending.email,
          randomBytes(16).toString("hex"),
          randomBytes(64).toString("hex"),
          now,
          now,
        )
        account = { id, email: pending.email, verified: true }
        createdAccount = true
      }

      if (account) {
        db.prepare(
          "INSERT INTO social_identities(issuer,subject,user_id,created_at) VALUES(?,?,?,?)",
        ).run(socialIssuer(provider), pending.subject, account.id, Date.now())
      }
    }

    if (!account) {
      throw new Error("social-account-unavailable")
    }

    db.exec("COMMIT")

    return {
      status: "authenticated",
      account,
      createdAccount,
      provider,
      returnTo: pending.return_path,
    }
  } catch (error) {
    db.exec("ROLLBACK")
    throw error
  }
}
