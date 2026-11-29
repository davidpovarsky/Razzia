# Google and Apple account sign-in

This implementation extends the existing Tadazz account login. It does not
change the MCP authorization server, grant application access automatically, or
merge the excluded UX branch. Existing email/password and legacy manager login
remain available.

## Configuration contract

The existing account service must be enabled and correctly configured.
`TADAZZ_SOCIAL_AUTH_ORIGIN` is the canonical website origin, normally
`https://tadazz.com`. Redirects are derived from this explicit setting, never
from a request's Host or forwarding headers. HTTPS is mandatory in production;
Google alone allows a local HTTP origin during development. Apple always
requires HTTPS.

| Provider | Required settings                                                                                  | Registered callback                           |
| -------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Google   | `TADAZZ_GOOGLE_CLIENT_ID`, `TADAZZ_GOOGLE_CLIENT_SECRET`                                           | `https://tadazz.com/api/auth/google/callback` |
| Apple    | `TADAZZ_APPLE_CLIENT_ID` (Services ID), `TADAZZ_APPLE_TEAM_ID`, `TADAZZ_APPLE_KEY_ID`, private key | `https://tadazz.com/api/auth/apple/callback`  |

For Apple, prefer `TADAZZ_APPLE_PRIVATE_KEY_FILE`, pointing to a read-only mounted
secret **inside the container**. `TADAZZ_APPLE_PRIVATE_KEY` is an alternative for
an established secret manager and accepts PEM with real or escaped newlines.
The key must be an EC P-256 Sign in with Apple key associated with the correct
primary App ID. Provider secrets never belong in Git, a public manifest, browser
configuration, a ticket, or a test report. Compose already reads `.env` through
`env_file`; no extra passthrough or default secret is introduced.

Provision Google as a web OAuth client with the exact redirect and appropriate
authorized origin, real branding and public policies. Google requests only
`openid email profile`; Tadazz uses the subject and verified email, not the name
or photo. Provision Apple only after verifying the actual related app/team
eligibility. Apple requests `email` and returns an authorization code through
`form_post`. Do not attach an unrelated App ID to make configuration appear
complete. Apple relay sending-source registration is needed if sending account
mail to private relay addresses.

## Browser and API behavior

`GET /api/auth/mode` returns `accountsEnabled` and an additive
`socialProviders` array. Unconfigured or invalid provider credentials produce
no button. Apple appears first on an Apple device; Google appears first
elsewhere. Both configured options remain available. Labels and errors cover
all nine supported site languages, including Hebrew RTL.

1. A same-origin JSON `POST /api/auth/{google|apple}/start` with `{returnTo}`
   creates a browser-bound transaction and returns the provider authorization URL.
2. The provider callback validates and consumes the transaction, exchanges the
   code on the server, and verifies the identity token against fixed provider
   JWKS endpoints. It sets a short HttpOnly completion cookie and redirects to
   `/login?social=complete&returnTo=...`.
3. The actual account page calls `POST /api/auth/social/complete` once, including
   under React StrictMode. Success returns the existing Tadazz native session
   fields plus `email`, `returnTo`, and `status: authenticated`. Browser caches,
   manager state and managed-client mode are reset through the same path as
   password login. A pending first-party MCP consent request is resumed; no
   approval is granted by signing in.
4. A matching existing email returns `status: link_required`, email and provider.
   The user must explicitly confirm the existing verified account's password.
   `POST /api/auth/social/complete` with `{password}` then links the provider.
   The displayed email cannot be edited. Cancellation uses
   `POST /api/auth/social/cancel` and returns to email login.
5. A new Google identity with an external mailbox that Google does not currently
   control receives `social-email-verification-required`. The localized account
   page directs the user to create and verify an email account in Tadazz, then
   choose Google again and confirm their Tadazz password. The local return path
   and pending MCP consent request are retained through that registration flow.

No provider ID/access/refresh token or Tadazz bearer token is included in the
completion URL. Google authorization codes arrive only at their normal callback
URL and are single-use. Callback and completion responses are not cacheable and
set `Referrer-Policy: no-referrer`. Browser writes require the exact configured
Origin and JSON content type; cross-site Fetch Metadata is rejected.

## Identity and security

- Identity ownership is the unique pair `(issuer, subject)`, mapped to the
  existing account UUID. Email never silently links two accounts. Apple private
  relay email is supported, and a later identity token can omit its email once
  that subject is linked. A changed provider email does not overwrite the
  account email.
- Direct creation requires a verified email whose mailbox the provider controls:
  Google Gmail or a signed nonempty Workspace `hd` claim, or Apple's verified
  email. Google can retain `email_verified` for external mailboxes after ownership
  changes, so those identities must complete Tadazz email registration and
  verification before explicit password-based linking. A derived authority flag
  is stored only in the short-lived handoff; the `hd` claim is not retained.
  New social accounts have no known password; the existing verified email
  recovery flow can establish one. Disabled or unverified existing accounts
  cannot be linked or signed in.
- Google uses S256 PKCE in addition to state and nonce. Apple uses its documented
  confidential-client code flow with state and nonce; the implementation does
  not pretend that Apple documents PKCE parameters for this web endpoint.
- State and browser binding are independent random 256-bit values; only their
  keyed digests are stored. Transactions expire after ten minutes and are
  atomically consumed by the original provider and browser. Google binding
  cookies use `SameSite=Lax`; Apple's use `SameSite=None; Secure` so they accompany
  its cross-site POST. HTTPS cookies have the `__Host-` prefix, root path and no
  Domain attribute.
- JWT verification requires RS256, one unambiguous RSA signing key, a trusted
  issuer, the exact audience, correct authorized party if present, a valid
  issued/expiry time, the transaction nonce, and a nonempty subject. Unsupported
  critical header extensions, unknown algorithms, duplicate keys and forged
  signatures fail closed. JWKS refreshes are bounded and cached. Provider HTTP
  calls have timeouts, size caps and redirect rejection.
- Completion requires a separate 256-bit HttpOnly cookie and the original
  browser binding. The database stores its digest with the verified identity
  and local return path for at most three minutes of usable lifetime. It is
  single-use; existing-account password linking allows at most five attempts
  and also uses the established password rate limit.
- The migration only adds `social_identities`, `social_login_flows` and
  `social_login_handoffs` with indexes. It does not rewrite existing account or
  session data. Expired transaction/handoff rows are removed on the next login
  initiation; consumed rows are deleted immediately. Provider tokens are not
  persisted. Native manager sessions keep their existing twelve-hour lifetime
  and revocation behavior.
  A preexisting handoff table gains an additive `email_authoritative` column;
  older rows default to false and cannot directly create verified accounts.

## Verification and release

The focused test suites cover signed token validation, ownership/linking,
issuer isolation, private relay/email omission, stale state and handoff replay,
browser binding, origin checks, Apple POST cookie settings, password and native
session regressions, device preference and actual account-page behavior under
StrictMode. Browser provider responses are deliberate fixtures; a test pass is
**not** evidence of a live Google/Apple console configuration.

Before enabling a provider in production, verify its actual console settings
and credentials, complete a real login on the deployed origin, verify account
identity and logout, and exercise cancellation and an existing-account link.
For Apple include Safari/iPhone and a private relay account. If credentials or
Apple eligibility are unavailable, leave that provider unconfigured; the
existing email login remains usable. Reverting the application to the previous
image can ignore the additive tables, with the usual pre-release database and
image backup retained.

## Official references and artwork

- [Google OpenID Connect server flow](https://developers.google.com/identity/openid-connect/openid-connect)
- [Google ID token reference](https://developers.google.com/identity/openid-connect/reference)
- [Google email authority and server token verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)
- [Apple authorization request](https://developer.apple.com/documentation/signinwithapplerestapi/request-an-authorization-to-the-sign-in-with-apple-server.)
- [Apple token validation](https://developer.apple.com/documentation/signinwithapplerestapi/generate-and-validate-tokens)
- [Apple verification](https://developer.apple.com/documentation/signinwithapple/verifying-a-user)
- [Apple web configuration](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web)
- [OpenID Connect Core token validation](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation)
- [Google button branding](https://developers.google.com/identity/branding-guidelines)
- [Apple button guidance](https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple)

The Google gradient mark was downloaded unchanged from
`https://developers.google.com/static/identity/images/g-logo.png`.
The Apple mark was generated by Apple's documented endpoint
`https://appleid.cdn-apple.com/appleid/button/logo?size=44&color=white&border=false&border_radius=0&scale=2`
and retained without cropping. Google Sans 500 font subsets were downloaded
from Google Fonts and are served locally, with the upstream OFL included.
Rendering the buttons makes no third-party image, font or SDK request.
