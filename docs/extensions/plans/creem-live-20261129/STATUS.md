# Creem integration — 29 November 2026

Owner approved account submission, two scoped API keys and deployment. Account
approval email and live dashboard verified. Keys stay outside Git. Live products
were read back using the production key: USD 60.13 / 83.51 / 106.89 / 167.02 for
20 / 50 / 100 / 250 participants, one game, zero phone minutes. Prices derive
from Trix ILS 180 / 250 / 320 / 500 plus 10%, converted at USD/ILS 3.2930.

Base: production revision 611b37a9f9cf9e189ee8fce72ba455c985c71b21.
Owned isolated Oracle branch/worktree: codex/tadazz-creem-integration-20261129.
Windows mirror is an edit staging directory; existing dirty worktrees preserved.

Scoped upstream touch ledger, before edits:

- packages/socket/src/api/extensions/billing-routes.ts: select provider, receive
  signed Creem events, enforce tenant-owned checkout reads and preserve Paddle.
- packages/socket/src/services/billing.ts: preserve existing game access during
  migration; never activate global paid enforcement implicitly.
- packages/web/src/features/manager/billing/{index,checkout-page}.tsx and new
  checkout adapter: redirect only to validated Creem checkout; resume polling from
  a return URL without granting access from browser parameters.
- Extensions billing contracts/config/service: additive provider selection,
  durable server intents, signed inbox, idempotent grants/refunds/disputes.
- Existing BillingPanel: show currencies actually present in the catalog.

Validation required: focused existing billing regressions and new Creem security,
idempotency, refund and ownership cases; scoped format/lint/build; candidate
HTTP/browser checks; deployment with retained previous container and data backup.
Payout account remains unconfigured. No real payment has been made.

Validation completed: 66 billing tests (18 new Creem cases), 11 API/migration
tests, and seven legal publication checks passed. Scoped Prettier, oxlint and
diff checks passed. Application preview, site, full-show widget and protected
native host built. Browser review verified the USD catalog, authenticated
purchase controls, and platform button/card/select styling and contrast.
Two simulated Creem card payments completed; authenticated provider reads granted
one game per distinct order in an isolated SQLite database (two grants, two unique
purchase IDs). No real funds were charged. Actual Creem responses omit request_id;
the adapter also validates the exact opaque metadata intent identifier.

Activation preserves access for existing accounts using a server-controlled
creation-time cutoff. Such accounts see a translated notice and no purchase
offers. New accounts require purchased capacity. Existing data and phone gateway
must remain unchanged. The operator refuses nonzero active-room counts, retains
a stopped rollback container and a private full configuration backup.
