# Tadazz social sign-in and public MCP release

## Production outcome

The combined social-auth/MCP release was deployed on **30 November 2026 at 00:53 Asia/Hebron**. Its live reviewer acceptance exposed a missing compiled OAuth issuer path on the consent screen. A narrowly scoped production-build correction was deployed successfully at **01:17:26 Asia/Hebron** (29 November 23:17:26 UTC). The current deployment is the correction below.

Google is configured and its real provider flow completed successfully at **01:27:05 Asia/Hebron**, including the existing-account password proof and a verified signed-in Studio. Apple implementation is present; configuration was deferred by the owner, with related-app eligibility still unresolved. Directory publication has not been completed.

| Identity | Current value |
| --- | --- |
| Deployed source | `927bc4db3af222a8330a0cb590c1dbfd00720ee3` |
| Deployed source tree | `fc3fd9c44ebe13388d5610715246529f5941d5f9` |
| Integration branch | `codex/tadazz-social-public-release-20261129` |
| Previous production source | `c285c9be9405c8ee628e217c74d774705706e968` |
| Current image | `sha256:321dba1aec16bc346495aeff2ed3d59ec0471a5eaac3568a678f67d6eed3033a` |
| Current container | `3775a42cdeb25b0c4286c87b13e71803214a80f0eb8c25db47bbc0b8768664e2` |
| Public index SHA256 | `571bf68ab759f048c5c56b72929e9893f3bc1a01ead26d5a54ca4bb52efff628` |
| Deployment receipt SHA256 | `08f96af9a34e3b0136fd388e70812fd256abd62123e6c4b8b27cddb82e89530b` |

The current receipt is [oauth-fix/deployment-result.json](oauth-fix/deployment-result.json). A final independent read-only check at 02:02:06 Asia/Hebron confirmed the exact current container/image and public-index hash, Google discovery and the running phone gateway: [final-steady-state.json](final-steady-state.json). The initial release receipt [deployment-result.json](deployment-result.json) and its [steady-state check](post-deployment-smoke.json) are retained as historical evidence; their source/image identities are no longer the current deployment.

The [Google live acceptance receipt](google-live-acceptance.json) projects the non-secret observations from the assigned native Codex worker's portal report. It records the successful actual provider flow separately from fixture-based browser tests. It contains no password, provider token, callback parameters or credential value.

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

## Initial combined qualification and evidence reuse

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
| Image verification | All 504 desired files matched their hash and size inside the initial combined image; [image build receipt](image-build-receipt.json) and [artifact manifest](full-artifact-manifest.json). |
| Deployment guards | 11 provider-file guards and 13 client-patch/atomic-restore guards passed; included JSON receipts. |
| Type checking | No new errors. Four pre-existing extension errors remain in [types.log](types.log): one possible-undefined test expression and three missing modules in this sparse checkout. This is not an unqualified type-check pass. |

The combined browser check uses declared auth-mode and billing fixtures and explicitly refuses anonymous session issuance and optional account branding. It makes no claim of a live provider login or directory-host session. Real Google acceptance and real reviewer MCP acceptance are separately tracked in `release-status.json` and subsequent evidence.

Intermediate failures are preserved. A new assertion-index type error was corrected with a const tuple. The native build correctly refused a stale full-show artifact; the required explicit full-show build refreshed it, and the native build then passed. The first browser launch lacked the cache environment, and the next harness run required explicit declarations of its baseline anonymous-session/branding refusals. No production workaround was introduced for either harness issue.

## Live consent correction

The first real reviewer run reached the deployed consent screen and exposed **Authorization unavailable**. The frontend bundle did not contain the production OAuth issuer path. The correction adds `extensions/deployment/build-production-site.mjs` and routes `site:build` through it, explicitly setting `NODE_ENV=production`, `TADAZZ_SITE_ENABLED=true` and `VITE_TADAZZ_OAUTH_ISSUER_PATH=/oauth`. A conflicting nonempty issuer value is rejected. No application/auth/MCP behavior or dependency was changed.

The corrected site build passed. All 1,560 retained native/widget physical input hashes matched, so unchanged backend builds and their qualified tests were reused. The [assembly receipt](oauth-fix/assembly-receipt.json) records a three-file, 308,067-byte web overlay and 502 fully verified image files. The correction's [qualification](oauth-fix/qualification.json), [build](oauth-fix/build-receipt.json) and [image receipt](oauth-fix/image-build-receipt.json) are retained.

The focused compiled-consent browser check uses declared synthetic native/session/issuer fixtures. It verified exactly one POST to `/oauth/inspect`, the expected account/client/scopes/expiry, an enabled Allow access control, no approval request, and no page error or unexpected external request. All 59 relevant asset/script/screenshot hashes were checked. See [consent-browser-receipt.json](oauth-fix/consent-browser-receipt.json), [the focused harness](oauth-fix/consent-browser.cjs) and [the visually verified screenshot](oauth-fix/consent-ready.png). This fixture gate is distinct from the subsequent real production reviewer consent.

The second cutover preserved the complete environment and OAuth runtime configuration unchanged; Google settings and the previously added Claude client were retained. Mounts, host configuration, billing, phone gateway and all 391 expected private payload files passed preservation checks. The corrected real reviewer flow subsequently passed actual consent and PKCE token exchange, discovered 25 tools, created an original five-question draft, edited it, undid the edit, previewed it and received a successful save. Tenant-scoped durable outcome recovery and native API readback subsequently passed: the saved private game contains the restored Directory Review Quiz title and all five original questions. The reviewed draft revision is 3 and the independently versioned new native game revision is 1; equality is not part of the contract. The initial harness assertion was wrong, and its failed receipt is preserved. No create/edit/save operation was replayed. Three settled actual AppBridge captures of the revision-3 question, answer-card and voting phases subsequently passed and were visually inspected. Their provenance remains distinct from an AI-host session.

## Final live reviewer tool coverage

Final QA source `2fedebc5c5079398ff6228a2a51f6e2189f9af20` is integrated without runtime changes. See the [detailed production acceptance](../../../../extensions/src/mcp-app/submission/LIVE-ACCEPTANCE-20261129.md), [per-tool coverage](../../../../extensions/src/mcp-app/submission/evidence/20261129/tool-coverage.json), and [mechanical evidence reconciliation](qa-evidence-integration.json).

All **25 discovered tools were exercised** against production with the dedicated reviewer: **24 succeeded** and legacy `preview_game` returned its documented `PREVIEW_UNAVAILABLE` denial. The supported `preview_show` renderer passed. Production explicitly configures the full-show V3 preview, while the optional legacy preview port is not injected. Source documentation and both public packaged workflows preserve that distinction. This is not a claim of 25 successful responses.

The uncovered draft APIs advanced the reviewer draft from revision 3 to 4 to 5, then restored its exact original authored bytes. Asset lookup and JSON export passed. The original-content package workflow passed upload/chunks, build/status, preview, export and a theme-only install; the install created zero native games. A second small uninstalled fixture was deleted successfully. Its first upload hit the normal rate limit before creation; one bounded continuation after more than 150 seconds reused the same rejected-upload key and respected the limit.

The original saved native game remains at revision 1 with its restored title and all five original questions unchanged. The source revision saved earlier was draft revision 3; later draft revision 5 was not re-saved. OAuth revocation and native logout both returned 200. Receipts contain projected status/ID/revision/count/digest data, without signed transfer URLs, bearer tickets, tokens or client secrets.

These are direct SDK/AppBridge production checks. Actual ChatGPT/Claude-hosted review cases and the required real hosted walkthrough remain part of the authenticated publisher workflow.

## Deployment preservation and rollback

The initial 3.1 MB transfer archive contained a compact 10.8 MB overlay. Unchanged inherited files were still verified against the full 205.7 MB candidate manifest inside the final image. The candidate inherits the inspected previous image's layer prefix, and all artifact hashes were checked before service replacement.

The guarded operator required exact prior container/image identities, healthy production, unchanged live billing, sufficient measured backup space, no unresolved media journal and evidence of zero active games. The active-game observation is not an atomic check/stop primitive; the receipt records that limitation.

The operator preserved the full container environment apart from the three declared Google settings, the volume mount, host configuration, billing catalog and phone gateway. It checked 391 private payload files against the expected manifest, with the single declared OAuth client addition accounted for. Account migrations are additive; the private database and other configuration were backed up before startup.

The current pre-correction private backup remains on production at `/home/ubuntu/tadazz-social-public-927bc4db3af2/production-data-private.tar.gz`, mode `0600`, SHA256 `14a02ea560c10fd6e738c8123f633deb788070679c9164da2f337e7c6051cd76`. The current rollback container is `tadazz-pre-social-public-927bc4db3af2`.

The initial pre-social backup was relocated, with byte-for-byte verified custody, to the authorized development host torah-social at `/var/lib/tadazz-private-release-backups/social-public-c285c9be9405-before-cutover.tar.gz`. It is 167,695,945 bytes, SHA256 `fb987c8706be06e850bb53bfac0abdf344513bb2ee9df99ed27c449921418ac2`, root-owned, mode `0600` in a `0700` directory. Only after the destination was synced and verified was the redundant production copy removed. See [backup-relocation-receipt.json](backup-relocation-receipt.json). The original deployment receipt's backup location is historical.

Neither private archive is in Git. A later manual rollback must account for subsequent account/game writes; do not blindly replace the current customer database with an older backup.

## Public submission status

The sanitized package source is published at https://github.com/davidpovarsky/tadazz-plugins, current package commit `549f7adf9d861533c91bf8fd839ec6d3ab236541`. The version 0.2.0 OpenAI/Claude archives and icon are prepared, and the Claude package validator passed. Package preparation and source publication do not constitute directory publication.

The assigned existing native Codex UI thread received the concrete publisher packet and its actual UI execution was verified. On 30 November at 01:39:41 Asia/Hebron it opened both official publisher portals in the owner's existing Edge browser. OpenAI redirected to the Platform login and Claude redirected to its sign-in UI. No authenticated publisher account, organization, submission ID or public listing was available. The worker retained the two tabs and requested owner login/account selection in its native UI. See the timestamped [publisher portal receipt](publisher-portal-status.md); the receipt's older MCP-readback state is superseded by the completed readback recorded above.

The following publication stages remain: intended owner sign-in, exact portal OAuth/domain handback and additive public OpenAI client registration, any required verified publisher fields and inspection of imported availability settings (country targeting is optional), actual AI-host review cases and host-native walkthrough with a real recording URL, final submission, and external review/publication. No draft or submission receipt is claimed. Local SDK AppBridge captures are real rendered Tadazz evidence, but do not establish a ChatGPT- or Claude-hosted conversation. The original private plugin remains unchanged.

Apple's official environment guidance requires an existing App Store app that uses Sign in with Apple, and web configuration associates the site with a related primary App ID. No eligible Tadazz-related app was verified in the existing team. See https://developer.apple.com/documentation/signinwithapple/configuring-your-environment-for-sign-in-with-apple and https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web. The native portal worker records the owner's decision to defer Apple. Its configuration remains unavailable until that dependency is resolved.

Operational task: https://app.asana.com/1/1219597879016953/project/1219846276680200/task/1220996286964607. Coordinator Heartbeat run: `chat-7a2354122a584c5199478aafed035ccd`.
