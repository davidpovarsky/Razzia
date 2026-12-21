# Public directory OAuth deployment contract

Prepared 29 November 2026 against source base 9adeb40. This is an additive contract, not evidence that a portal connection or listing is published.

## Runtime configuration

Keep the existing deployment keys, origin, account store and all existing clients unchanged. Add public-directory clients to the existing clients array in CONFIG_PATH/extensions/mcp-service/runtime.json. The runtime file must remain owned by the service user with mode 0600 on Linux. Do not put a raw client secret into that file or a public package.

| Field                   | ChatGPT public plugin                                    | Claude web/Desktop/mobile/Cowork connector                                  |
| ----------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------- |
| clientId                | tadazz-chatgpt-public-20261129                           | tadazz-claude-public-20261129                                               |
| tokenEndpointAuthMethod | none                                                     | client_secret_post                                                          |
| clientSecretSha256      | Omit                                                     | Lowercase SHA-256 hex digest of the separately stored 256-bit random secret |
| redirectUris            | Exact callback verified in the ChatGPT management portal | https://claude.ai/api/mcp/auth_callback                                     |
| resource                | https://tadazz.com/mcp                                   | https://tadazz.com/mcp                                                      |
| issuer                  | https://tadazz.com/oauth                                 | https://tadazz.com/oauth                                                    |

Both client records have the same allowed scopes:

- tadazz.catalog.read
- tadazz.drafts.read
- tadazz.drafts.write
- tadazz.library.write
- tadazz.exports.read

The proposed public IDs are independent from the existing tadazz-chatgpt-private-20261118 client. Keep that client and its exact redirect URIs intact.

The issuer already returns an iss parameter and advertises issuer-response support. OpenAI documents https://chatgpt.com/connector_platform_oauth_redirect for this mode; nevertheless verify the actual public plugin's management-page callback before registering it. Never register a wildcard or guessed callback.

Generate the Claude secret only in the deployment owner's private credential store. Compute its digest there and add only the digest to runtime.json. Enter the raw secret only in the intended Claude publisher portal's secure authentication field. Do not echo it to a console, screenshot, test receipt or Git file. The same secret must be used at token and revocation endpoints.

## Protocol behavior

The server supports none, client_secret_post and client_secret_basic and advertises only methods used by configured clients. Each client is bound to one declared method. Basic credentials apply RFC 6749 form-component decoding before verification. Mixed body/header authentication, mismatched client IDs, malformed credentials and method downgrade attempts fail before grant mutation. Secrets are compared using constant-time digest comparison.

Authorization code and refresh token grants, exact resource/redirect/scope binding, S256 PKCE, native-account checks, persistent grant rotation and revocation retain their existing behavior. This change adds no dynamic registration, CIMD document retrieval, wildcard redirect, machine-to-machine grant or provider token storage.

Claude Code's variable loopback/CIMD OAuth path is not supported by this fixed-client configuration. Do not describe that path as verified.

## Public pages

After the combined release, verify actual rendered content at:

- https://tadazz.com/?view=integrations
- https://tadazz.com/?view=support
- https://tadazz.com/?view=privacy
- https://tadazz.com/?view=terms

A generic SPA 200 at /privacy or /terms is not evidence that the intended policy is shown. The public notice reflects the actual social-login implementation: stable issuer/subject identity, verified email, optional Apple relay address, temporary flow records, no retained provider access/refresh/ID tokens, and no automatic merge with an existing email account.

## Reviewer access and demonstration

A dedicated reviewer tenant is provisioned and its password login/me/logout were verified by the release owner. Credentials remain in the private host credential store; they are not included here. The owner must enter them through the review portal's secure field when required. No mailbox delivery or email address ownership is inferred from the login identifier.

Record a real sequence on the release candidate: connect and consent; discover templates; create a private draft; inspect and edit it; show a supported preview; request saving the exact revision; confirm that a new private game is created; show the result in Tadazz. Do not claim an unavailable widget, export, live room or real votes. A script or planned URL is not a completed recording.

## Tool annotations

All tools have a human-readable title plus explicit readOnlyHint, destructiveHint and openWorldHint booleans. Writes that replace or remove existing draft state are destructive, including undo. Purely additive draft/new-game creation is not destructive; reversibility does not make replacement non-destructive.

Claude's review-criteria wording says all modification tools should be destructive, while the MCP and OpenAI definitions explicitly distinguish additive operations. The implementation follows the actual MCP semantics for every host and does not silently mislabel additive writes. Raise a concrete portal validation finding if one is returned.

## Official documentation checked

- https://developers.openai.com/plugins/deploy/submission
- https://developers.openai.com/plugins/build/auth
- https://developers.openai.com/plugins/plugin-guidelines
- https://claude.com/docs/directory/publish
- https://claude.com/docs/connectors/building/authentication
- https://claude.com/docs/connectors/building/submission
- https://claude.com/docs/connectors/building/review-criteria
- https://claude.com/docs/plugins/build
- https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/
