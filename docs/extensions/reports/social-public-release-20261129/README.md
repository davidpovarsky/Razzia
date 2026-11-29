# Tadazz social sign-in and public MCP release

## Production outcome

The combined release was deployed successfully on **30 November 2026 at 00:53 Asia/Hebron** (29 November 22:53 UTC). Google is configured and advertised by the production account API. Apple implementation is present, but Apple configuration remains blocked by the absence of a verified related eligible App Store app. Directory publication has not been completed.

| Identity | Value |
| --- | --- |
| Deployed source | `c285c9be9405c8ee628e217c74d774705706e968` |
| Deployed source tree | `fd5c64dcf853b2b35209d285df1bd31a8556351c` |
| Integration branch | `codex/tadazz-social-public-release-20261129` |
| Previous production source | `1ecd913f0dc33476ba84da92476bf38729ede77e` |
| New image | `sha256:f7e7255591c24c14eb0cf5d6b58a075c9efd6b5cc661d47d627a78c5c92700f8` |
| New container | `24d8ee72d690b99dd555ba17e7ecfe3d072c90a735a6308503b5de04168c503d` |
| Public index SHA256 | `e1480c4acd0065ba3fbfe0907346151f4ffc79a49034080a9d11b82a190dd5ad` |
| Deployment receipt SHA256 | `7e867e33f19c32517bcafcec7a260a7b7b55a6fd2efedf642717c7655118cff9` |

The deployment receipt is [deployment-result.json](deployment-result.json). An independent steady-state readback at 22:57:55 UTC passed: [post-deployment-smoke.json](post-deployment-smoke.json). It confirms health, Google discovery, the exact public index, three protected APIs returning 401, the unchanged non-provider environment, the expected mounted storage, and the running phone gateway.

## Integrated source and UX exclusion

The release contains the final social-auth branch (`1fba0b8`), public MCP implementation and documentation (`2a76252`), restored historical phone-routing regression coverage, and the previously accepted production features. The [integration audit](integration-audit.md) reviewed 84 remote branch tips and records ancestry, patch equivalents, adapted integrations and superseded alternatives. It does not claim every historical experimental branch was merged.

Preflight discovered a concurrent production update after the initial baseline: `1ecd913f` changed only GBP formatting to whole pounds. Its follow-up `d2f152` added release evidence. Both were integrated before the final site build. The visible prices remain **£46, £64, £81 and £127**; checkout configuration remains unchanged.

The active `codex/tadazz-ux-staging-20261129` redesign was excluded and its dirty workspace preserved. The final browser receipt compares all 37 changed runtime files by exact Git blob: 26 auth files, nine public-integration files, one approved pricing file, and one generated preview manifest. No unexpected runtime file or dirty runtime source remained. Previously accepted production UI was retained.

## Authentication and MCP changes

Google and Apple use verified OpenID Connect identities with state, nonce, PKCE, exact callback/origin checks and short-lived browser-bound handoff. Provider tokens are not retained. Existing accounts require explicit password proof before linking a new provider identity. Google email provisioning is restricted to authoritative Gmail or signed Workspace identities; external Google email requires Tadazz registration and verification before linking. The original MCP consent request survives the supported registration and verification routes, and consent remains explicit.

The frontend orders configured providers according to the device and retains email/password access. Missing providers are not advertised. Production currently reports `{"accountsEnabled":true,"socialProviders":["google"]}`. Google configuration uses the owner-corrected project `tadazz-gameshow`, with verified domain/branding and the exact callback `https://tadazz.com/api/auth/google/callback`. Credentials were supplied through the private provider file; no value is included here.

MCP supports configured confidential clients while preserving the existing public client and PKCE/resource/scope rules. Production metadata now advertises `none` and `client_secret_post`. The dedicated Claude client `tadazz-claude-public-20261129` uses the official exact callback `https://claude.ai/api/mcp/auth_callback`; only its secret digest is in runtime configuration. The existing private ChatGPT plugin and its client were preserved.

New public views are available at:

- https://tadazz.com/?view=integrations
- https://tadazz.com/?view=support
- https://tadazz.com/?view=privacy
- https://tadazz.com/?view=terms

## Qualification and evidence reuse

| Check | Outcome and evidence |
| --- | --- |
| Social identity, security, account/session and browser behavior | 89 unique checks passed or reused; [final auth receipt](auth-corrected-receipt.json) and [initial receipt](auth-initial-receipt.json). Final source witnesses verified for 34 files. |
| Confidential OAuth and SDK checks | All 23 passed in their appropriate environments; [MCP validation](mcp-validation.md) and [Linux follow-up](mcp-linux-validation.md). |
| Metadata and public legal/site behavior | 30 checks passed, recorded in MCP validation. |
| Historical phone-routing coverage | 10/10 passed; integration audit. |
| Concurrent GBP correction | 19 earlier focused passes reused for its unchanged two-option formatter; final browser checks confirm all four prices. |
| Combined compiled browser | 10/10 view/viewport checks at 1440 and 390 pixels, with no overflow, page errors or broken images; [browser receipt](browser-receipt.json). The compact login and integrations captures were visually inspected. |
| Production builds | Application preview, site, generic widget, full-show widget and native host passed; [build receipt](build-receipt.json). |
| Retained build inputs | 1,560 native/widget physical input hashes matched after the pricing-only merge. |
| Image verification | All 504 desired files matched their hash and size inside the final image; [image build receipt](image-build-receipt.json) and [artifact manifest](full-artifact-manifest.json). |
| Deployment guards | 11 provider-file guards and 13 client-patch/atomic-restore guards passed; included JSON receipts. |
| Type checking | No new errors. Four pre-existing extension errors remain in [types.log](types.log): one possible-undefined test expression and three missing modules in this sparse checkout. This is not an unqualified type-check pass. |

The combined browser check uses declared auth-mode and billing fixtures and explicitly refuses anonymous session issuance and optional account branding. It makes no claim of a live provider login or directory-host session. Real Google acceptance and real reviewer MCP acceptance are separately tracked in `release-status.json` and subsequent evidence.

Intermediate failures are preserved. A new assertion-index type error was corrected with a const tuple. The native build correctly refused a stale full-show artifact; the required explicit full-show build refreshed it, and the native build then passed. The first browser launch lacked the cache environment, and the next harness run required explicit declarations of its baseline anonymous-session/branding refusals. No production workaround was introduced for either harness issue.

## Deployment preservation and rollback

The 3.1 MB transfer archive contains a compact 10.8 MB overlay. Unchanged inherited files were still verified against the full 205.7 MB candidate manifest inside the final image. The candidate inherits the inspected previous image's layer prefix, and all artifact hashes were checked before service replacement.

The guarded operator required exact prior container/image identities, healthy production, unchanged live billing, sufficient measured backup space, no unresolved media journal and evidence of zero active games. The active-game observation is not an atomic check/stop primitive; the receipt records that limitation.

The operator preserved the full container environment apart from the three declared Google settings, the volume mount, host configuration, billing catalog and phone gateway. It checked 391 private payload files against the expected manifest, with the single declared OAuth client addition accounted for. Account migrations are additive; the private database and other configuration were backed up before startup.

The private backup remains on the production host at `/home/ubuntu/tadazz-social-public-c285c9be9405/production-data-private.tar.gz`, mode `0600`, SHA256 `fb987c8706be06e850bb53bfac0abdf344513bb2ee9df99ed27c449921418ac2`. It is not in Git. Rollback container `tadazz-pre-social-public-c285c9be9405` is retained. A later manual rollback must account for any subsequent writes and restore only the prior MCP runtime configuration where required; do not blindly replace the current customer database with the older backup.

## Public submission status

The sanitized package source is published at https://github.com/davidpovarsky/tadazz-plugins. Package preparation and validator results do not constitute ChatGPT or Claude directory publication. Actual publisher sign-in, the required host demonstration/reviewer flow, final submission and external review remain distinct stages. The original private plugin remains unchanged.

Apple's official environment guidance requires an existing App Store app that uses Sign in with Apple, and web configuration associates the site with a related primary App ID. No eligible Tadazz-related app was verified in the existing team. See https://developer.apple.com/documentation/signinwithapple/configuring-your-environment-for-sign-in-with-apple and https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web. Apple remains unavailable until that dependency is resolved.

Operational task: https://app.asana.com/1/1219597879016953/project/1219846276680200/task/1220996286964607. Coordinator Heartbeat run: `chat-7a2354122a584c5199478aafed035ccd`.
