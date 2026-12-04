# Production browser acceptance — phase 1

Prepared runner: `scripts/activity/production-ui-acceptance.mjs`. Preparation does not execute browser or production operations. The release owner runs it only after the deployment and row-preservation gate.

## Handshake

The release owner creates the verified synthetic account `f29cae0c-7a1b-4c6e-9f1d-20ae630b9d42`, classifies it as `automated_test`, grants activity administration **only for that same tenant**, and creates the short database-backed manager session. The primary/global owner mapping remains unchanged. Browser collection must be enabled with consent required.

Supply a private JSON fixture and a separate private file containing only the session token. Both files must be regular files with no group/other permissions (for example mode `0600`). The token must have 10–120 minutes remaining. No password, email flow, account creation, session renewal or sign-in is performed by the runner.

```json
{
  "schemaVersion": 1,
  "accountId": "f29cae0c-7a1b-4c6e-9f1d-20ae630b9d42",
  "tokenFile": "/private/activity-qa/session-token",
  "expectedEnvironment": "production",
  "foreignTenantId": "RELEASE_OWNER_APPROVED_FOREIGN_TENANT_ID",
  "expectedEmail": "OPTIONAL_EXACT_SYNTHETIC_ACCOUNT_EMAIL"
}
```

`expectedEmail` is optional; omit it rather than using the placeholder. The foreign tenant is used only as a native UI filter that must return HTTP 403. No foreign records are saved or displayed in evidence.

Run from the repository, with its installed Playwright dependency, after the release owner supplies the private fixture:

```sh
ACTIVITY_PRODUCTION_UI_RUN=1 \
ACTIVITY_PRODUCTION_FIXTURE=/private/activity-qa/fixture.json \
ACTIVITY_BROWSER_EXECUTABLE=/path/to/chromium \
ACTIVITY_PRODUCTION_UI_OUTPUT=/private/activity-qa/evidence \
node scripts/activity/production-ui-acceptance.mjs
```

Use the Chromium revision pinned by the installed Playwright package, preferably its official headless shell in a private `PLAYWRIGHT_BROWSERS_PATH` cache. Instead of `ACTIVITY_BROWSER_EXECUTABLE`, an installed Playwright Chromium or `ACTIVITY_BROWSER_MODULE` pointing to a QA-only Chromium provider can be used. The provider's `--disable-web-security` argument is removed. TLS validation remains enabled. The target is fixed to `https://tadazz.com/studio/activity`.

## Scope and expected evidence

The runner validates the account and exact tenant-scoped capabilities before entering the UI. It uses a new, non-persistent browser context. It checks production/customer defaults, no optional collector request/cookie before permission, real consented page observations, live SSE arrival after another actual page navigation, event evidence, pause/resume, customer timeline, funnel and scoped errors. Platform infrastructure must stay hidden, and the UI must not request global health. A foreign-tenant filter must be denied. Reset must restore the production/customer defaults and exclude QA events. It captures desktop, mobile and Hebrew/RTL screenshots with a synthetic QA label.

Only consented optional collector POSTs containing page observations or naturally occurring browser-error observations are permitted. A request guard aborts other browser writes. The runner does not create rooms, games, clients, payments, purchases, email or fake successful business events. It writes no activity events directly. Normal server audit records from authorized reads remain possible.

The collector uses a keepalive request. The runner records its HTTP 202 acknowledgement, then requires the exact newly submitted page event ID in the authorised stored-event API with the same QA tenant, automated-test class, production environment and browser source. It does not wait for Playwright's keepalive response-finished notification. Ordinary API response completion and JSON inspection have finite timeouts. Only a confirmed `net::ERR_ABORTED` for an older, superseded filter request is ignored; the final current-filter response must still be readable and match the selected filters. Progress and failure receipts identify the current stage without recording response bodies or credentials.

Artifacts contain sanitized check results/status codes and labelled viewport screenshots. Captures preserve the tested viewport dimensions, disable CSS animations only during capture, and have a 15-second timeout. A capture failure fails acceptance; it is never retried as a successful result. Font readiness and DOM assertions remain active. The runner never saves browser state, HAR, trace, tokens, cookies, full page text, response bodies or raw exception stacks. Any identity/scope/classification mismatch stops acceptance without a failure screenshot. An eight-minute deadline bounds execution; all browser contexts close on exit.

## Release-owner phase 2

Session revocation, optional-cookie revocation, broader API authorization checks and synthetic-account cleanup are separate release-owner operations. This runner deliberately leaves those operations and their evidence to root. Root must revoke the temporary database session after phase 1 and preserve the existing production users, sessions, games and payment rows.
