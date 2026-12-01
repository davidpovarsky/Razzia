# Tadazz Stripe release — 1 December 2026

Owner requested immediate deployment and a saved Asana handoff because quota is ending. Do not claim the remaining browser checks passed.

Implementation is committed and published: `639d81874c94f02a7cdf099bde0ff898358defd3`, branch `codex/tadazz-integrated-release-20261201` in davidpovarsky/Razzia.

- GCP: pinned `ssh development-server`, worktree `/mnt/development/projects/tadazz-integrated-release-20261201`. Source clean; `.integration-qa` contains all operators, builders, manifests and receipts. `/evidence/integration-20261201-*` retains raw browser evidence and failures.
- Windows: this directory contains the deployer, QA runner, source bundles, artifacts, live verification scripts and receipts. Original dirty `Razzia-worktrees/tadazz-next-20261105` was preserved.
- Production: pinned direct SSH `ubuntu@132.145.25.168`, key `C:\Users\DAVID\.ssh\tadazz_oracle_2026`; expected hostname `tadazz-quiz-server`. Do not use the disabled legacy server.
- Proposed release directory: `/home/ubuntu/tadazz-integrated-20261201-639d81874c94`. Inspect `qualification.json`, `deployment-result.json` and actual running container before any retry. Activation has backup, rollback, active-game, authentication, file-integrity and billing-history guards.

Artifact: `stripe-release-639d81874c94.tar.gz`, 4,679,477 bytes, SHA256 `963319688979e4975751c5e8599f0e800a10365ee07db37c9ad3ad1df6673307`. Manifest SHA256 `cfd10390e6fff49d4656d5acc28515dd1a204dcd84350f207322ec5e674243f6`. Fifty provided files; 1,630 inherited files.

All seven final builds/type checks passed (`stripe-locked-build-receipt.json`): application preview, production site, widget, native host, web and extension TypeScript, ordinary web. Seven new scene-continuity tests passed. Existing 61 billing/pricing cases passed; prior Stripe signed-event/refund and unpaid-live evidence remains valid.

Browser evidence:

- Full Chromium original matrix: 6/6 on `3e48325d8c2a464a566eee6311ae8b54db57db4b`, including 40 actual displays, pause/results/reconnect and the unchanged five-second missing-heartbeat fallback. `/evidence/integration-20261201-runtime-final4-chromium`.
- Complete-game Chromium rechecked on final `639d818`: 1/1. `/evidence/integration-20261201-runtime-locked-final-chromium`.
- Sequence and staged release passed on `3e48325`; sequence measured about two seconds and retained actual frame identity, actual vote and SDK recovery. Their final rerun under concurrent jobs measured only 1541ms and failed; rerun final sequence alone.
- Final WebKit `runtime-final5-webkit` uses Xvfb, original case identities/assertions and 20-display target. Managed-client case passed; load fixture failed with broker `BUILD_TIMEOUT` before reaching the browser load exercise. Remaining cases may still be running; inspect receipt/log rather than assuming a result.
- Earlier failures and incomplete runs are retained. No original assertion or display count was lowered, and no forced clicks were added.

Product fixes: sandbox auth initializer origin/top-frame guard; omit absent lobby URL; withhold answers during reading; preserve prepared iframe through image loading; start five-second watchdog after document load with a bounded network admission deadline; retain locked player choices after WAIT acknowledgement. Test fixes: scope Preview to preflight and request room QR override explicitly while preserving phone-only authored defaults.

Immediate-release exception is explicit in the acceptance/manifest and deployer, using the owner's latest instruction. Normal fourteen-instance gate remains intact when that explicit instruction is absent. Release report must retain `browserAcceptanceComplete:false`; game QA stays open. Physical image qualification, exact source/build checks, merchant readiness, backup, rollback, active-game checks, protected endpoints and existing billing-history preservation remain mandatory.

Stripe: £50/£70/£85/£130 for 20/50/100/250; one game, no phone minutes. Existing four active GBP prices, merchant readiness and four expired/unpaid actual adapter sessions were rechecked at 13:10 UTC. No tax, Adaptive Pricing or real charge. Do not recreate keys, prices, endpoint, or onboarding. Protected existing configuration: `C:\Users\DAVID\.config\tadazz-stripe-20261130`; never put its contents in Git/logs. Existing endpoint was disabled before cutover. Creem/Paddle history and phone gateway must remain intact.

Asana Stripe task `1221024190438728` has the checkpoint and remains open for remaining game QA. Pricing task `1221023471506211` has authoritative amounts. Update both with observed deployment outcome and live evidence. Review-only Studio redesign remains separate.

Private QA daemon: socket `unix:///mnt/development/tadazz-stripe-run-b88900b/docker.sock`, tools under donor `.stripe-qa/docker-tools/docker`. Stop only owned QA containers/brokers after recording results; do not touch the system Docker daemon, other worktrees or production services.

## Observed live deployment — final checkpoint

DEPLOYED successfully at 2026-12-01 13:38:25 UTC (15:38 local). Source 639d81874c94f02a7cdf099bde0ff898358defd3; image sha256:d90fc42ec8aea4b60a3e2671db82d3eb24f0f96a14b645b7e7b0f989ff868355; container 10d07ec94b44f2db0c5edf354a02531268dd2d89b40884738cd19dffc3708259. Rollback container tadazz-pre-integrated-639d81874c94. Verified private backup SHA256 39e5600fce06f9d51f12cc6519f57e17d6aceba98d77ea783c7a79779c52b83f.

Image qualification checked 1671 app files, actual synthetic GBP+USD catalog, protected APIs and actual renderer assets with no production mount or network. Existing 12 billing tables and 474 private payload files remained unchanged; auth, mounts and phone gateway unchanged. Stripe webhook and both routing gates are now ON. No real charge.

Independent live verification at 13:38:56 UTC passed: public HTML and all 34 changed public assets hashes, exact GBP API catalogue, preserved USD offers, actual desktop/mobile £50/70/85/130 cards, purchase navigation, Google auth, protected APIs, unsigned-webhook rejection, homepage and FAQs. At 13:39 UTC Stripe API again confirmed all four approved prices, merchant readiness, ENABLED webhook, and all four previous adapter sessions expired/unpaid with no tax or adaptive pricing.

Final WebKit source639d818 run COMPLETED: 5 passed / 1 failed, no skip/flaky. Complete-game locked-player fix passed in WebKit and Chromium. Only WebKit load failed during fixture building with BUILD_TIMEOUT (45-second isolated broker; no browser load exercise). This is not a claim of a passed 20-display gate. Current game QA remains open alongside final isolated timing rerun and optional final staged rerun. Do not rollback a healthy live payment release merely because older notes say Stripe is off.

Latest artifact hash 963319688979e4975751c5e8599f0e800a10365ee07db37c9ad3ad1df6673307; prior failed qualification was only an invalid synthetic webhook-secret fixture (underscores rejected by the real config reader). Corrected fixture passed; production credentials were not changed. Failed attempt preserved alongside final qualification.

Encrypted archive final upload was attempted at dev_archive_crypt:builds/tadazz-stripe/639d81874c94f02a7cdf099bde0ff898358defd3/stripe-release-639d81874c94-963319688979.tar.gz; inspect archive task/restore receipt before claiming verified restoration because shared Google Drive API returned rateLimitExceeded. Local Windows, GCP and production copies are SHA verified and retained.