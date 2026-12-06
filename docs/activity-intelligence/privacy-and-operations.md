# Tadazz Activity Intelligence: privacy and operations

Version: 1, 4 December 2026. Parent task: 1221154715625729. Domain F: 1221154432274870.

This document records the implemented privacy helpers, the selected operating
model, and the acceptance gates for enabling the integrated system. A template,
helper or successful unit check is not evidence that production has been configured.
The release receipt must identify the actual candidate, settings and checks.

## Architecture decision

Use the existing application database and authenticated Tadazz admin interface for
the business-event source of truth. Use minimized Caddy logs for HTTP status,
duration and traffic diagnosis. Keep health counters in the existing runtime and
expose them through authorized admin endpoints. No new external analytics SDK,
session replay, fingerprinting, advertising integration or paid service is enabled.

| Option assessed                | Official operating requirements and fit                                                                                | Decision                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Existing persistence and Caddy | Reuses deployed database, authentication, backups and routing                                                          | Selected                                                                |
| PostHog self-hosted            | Current official recommendation: about 4 vCPU, 16 GB RAM, more than 30 GB disk; self-hosting has no support guarantees | Do not add to the live game host                                        |
| Sentry self-hosted             | Current minimum: 4 CPU, 16 GB RAM plus 16 GB swap, 20 GB disk; substantial disk I/O                                    | Do not add to the live game host                                        |
| GlitchTip                      | Lighter service, but requires PostgreSQL 14+ and another maintained deployment                                         | Reconsider if grouped error workflows outgrow the native view           |
| Prometheus/Grafana             | Appropriate for bounded operational metrics, not customer timelines or purchase truth                                  | Reuse an existing private collector if available; no new stack required |

Requirements above were checked against the primary documentation on 4 December 2026. They are not local measurements or installation promises. Server capacity
must be measured on the actual host before release. Source URLs are at the end.

## Data purposes and boundaries

| Data category                               | Purpose and proposed basis                                                                                                                   | Collection boundary                                                                |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Authentication/security outcome             | Protect accounts and investigate misuse; assess legitimate interests with the purpose/necessity/balancing test                               | Server outcome with stable scoped account ID; no submitted email, password or code |
| Client assignment and room lifecycle        | Deliver the requested game and support failures; contract necessity only where actually necessary, otherwise documented legitimate interests | Authoritative server transition; no question content or participant phone number   |
| Checkout, verified purchase and entitlement | Fulfil a purchase, reconcile provider and ledger; contract and applicable record obligations                                                 | Existing verified provider/ledger boundary; no card data or webhook payload        |
| Minimized infrastructure/error metrics      | Keep the service available and diagnose faults; documented security/operational interests                                                    | Fixed component/reason codes, measured latency and counters                        |
| Optional individual browsing journey        | Understand the consented visitor journey                                                                                                     | Explicit prior analytics consent; no events or analytics identifier before consent |
| Anonymous aggregate statistics              | Service improvement                                                                                                                          | No identifiers, no individual drill-down, no cross-site matching                   |

These are scoped processing decisions, not a blanket claim that every field is
legally necessary. The controller must retain the assessment of purpose, necessity,
expectations, impact and safeguards. Do not repurpose operational records for ads,
individual marketing, employee monitoring or cross-site profiling.

The ICO finalized its storage/access guidance on 29 April 2026. The statistical
purposes exception requires aggregate results, minimization of intermediate
individual information, clear information and a simple free objection mechanism.
It does not cover retained individual visitor timelines or general tracking of
people. This implementation therefore does not rely on that exception to collect
optional individual browsing events without consent. Reusing an essential login
cookie does not automatically exempt a new analytics purpose.

### Public notice and user controls

The product privacy notice must describe these purposes, categories, retention,
controller/contact details, rights and how to change analytics preferences. Use
plain language: operational records help deliver and troubleshoot games and
purchases; optional analytics records browsing activity only after acceptance.
Do not claim that all data is anonymous: scoped account/client IDs and HMAC
pseudonyms remain linkable personal information in context.

Provide equally reachable allow/decline choices and a persistent privacy settings
entry. Only the literal `granted` choice is consent. `true`, missing values, URL
parameters and preselected controls are not accepted. Remembering the preference
is separate from creating an analytics identifier. On withdrawal, stop optional
beacons immediately, discard unsent optional events, clear optional identifiers
and do not replay earlier events if consent is later granted. Essential business
operations must work with analytics denied.

## Implemented helper contract

`packages/socket/src/services/activity-privacy.ts` contains pure helpers with no
database writes, network requests or implicit enrichment:

- `activityPseudonym(kind, value, secret?)`: domain-separated HMAC-SHA256. Reads
  only `TADAZZ_ACTIVITY_HMAC_KEY` by default. The dedicated key must contain at
  least 32 UTF-8 bytes and should be generated from at least 32 random bytes.
  A missing/short key returns `null`; there is no public-hash or auth-secret
  fallback. Allowed domains: session, visitor, account, client, call and request.
- `parseActivityActorConfig` / `classifyActivityActor`: bounded server-owned
  CSV account lists. Test designation takes precedence, then developer, staff,
  authenticated customer, recognizable anonymous crawler, unknown. Merely
  providing an account ID is not authentication. Anonymous crawler classification
  is a user-agent heuristic, not verified identity. Never derive actor from country.
- `sanitizeActivityMetadata`: projects onto the shared per-event schema from
  `packages/common/src/validators/activity.ts`, drops arbitrary/nested fields and
  getters, rejects control characters and invalid values, then validates. There
  is no raw fallback. Invalid required values cause an empty result which the
  event validator must reject. This must run before persistence or fallback logs.
- `parseActivityConsent` / `permitsOptionalActivity`: exact consent values only.
- `safeActivityPageKey`: a finite UI page key; arbitrary URLs become `unknown`.
- `safeActivityReferrerOrigin`: HTTP(S) origin only; discards paths, fragments and
  query strings, rejects credentials, local/IP hosts and control characters.
- `safeActivityCampaign`: accepts only tokens on a server-owned allowlist.
  Metadata UTM fields are dropped unless listed in
  `TADAZZ_ACTIVITY_ALLOWED_CAMPAIGNS` (comma-separated). Do not include customer
  names, emails, phone numbers or invitation codes in the allowlist.
- `coarseActivityDevice`: finite device/browser categories. The raw user agent
  does not leave the helper output.
- `resolveActivityCountry`: unknown unless an actual socket peer plus verified
  proxy configuration or an injected local GeoIP resolver establishes a code.
- `safeActivityCsvCell`: CSV quoting plus protection against spreadsheet formulas,
  including prefixes hidden behind leading whitespace.

Actor configuration variables are `TADAZZ_ACTIVITY_TEST_ACCOUNTS`,
`TADAZZ_ACTIVITY_DEVELOPER_ACCOUNTS` and `TADAZZ_ACTIVITY_STAFF_ACCOUNTS`.
These lists contain stable account IDs, not emails or names. They are deployment
configuration, not editable browser event properties. A server-verified fixture
session may be marked `testSessionVerified`; a user-supplied header cannot do this.

### Integrated runtime configuration

| Variable                                   | Meaning                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `TADAZZ_ACTIVITY_ENABLED=true`             | Enables the event runtime; otherwise collection is disabled                                 |
| `TADAZZ_ACTIVITY_BROWSER_ENABLED=true`     | Enables optional browser telemetry and its consent controls; does not grant consent         |
| `TADAZZ_ACTIVITY_ENVIRONMENT`              | Trusted environment label; use `staging` for acceptance fixtures outside production         |
| `TADAZZ_ACTIVITY_MAX_PENDING`              | Bounded pending capacity, default 50,000, maximum 100,000                                   |
| `TADAZZ_ACTIVITY_RETENTION_DAYS`           | Minimized event retention, default 90, maximum 365; document any extension                  |
| `TADAZZ_ACTIVITY_AGGREGATE_RETENTION_DAYS` | Anonymous aggregate retention, default/maximum 365                                          |
| `TADAZZ_ACTIVITY_ADMINS`                   | Explicit comma-separated admin account IDs; absent means deny                               |
| `TADAZZ_ACTIVITY_GLOBAL_ADMINS`            | Explicit admin subset permitted to query across tenants                                     |
| `TADAZZ_ACTIVITY_ADMIN_TENANTS`            | Server-owned JSON mapping admin account ID to allowed tenant IDs; otherwise own tenant only |

The activity database is `tadazz-activity.sqlite` beneath the existing resolved
configuration root. Include it, its durable pending records and applicable WAL
files in the established coherent backup process. Audit filter/scope digests
must not serialize the subject's raw query or private data. Configuration is
applied through the existing protected deployment environment, never a public
endpoint or a committed secret file.

## Edge trust and country

`peerAddress` must come from the actual server connection. A `Host`, `Origin`,
`X-Forwarded-For` or application body is not the socket peer. Trust uses explicitly
configured exact proxy addresses, with no trust-all or private-range default.

`trustedCountryHeader` may be configured only after checking that the allowed
edge strips or overwrites incoming values. The same requirement applies to
`trustedClientIpHeader`, which must contain one canonical IP, never an arbitrary
XFF chain. If only a trusted proxy is known and no canonical client header exists,
do not geolocate the proxy as if it were the visitor. Invalid, multi-valued,
unknown-country and private/documentation addresses stay unknown. A GeoIP lookup
failure must not block a user operation. No IP is returned in the event fields.

If Caddy itself is behind another proxy, trust only its actual configured source
CIDRs and use right-to-left strict parsing where that proxy appends XFF. Do not
copy a broad example trust rule without verifying the deployment topology. Local
GeoIP is optional; missing a licensed/local database is not permission to send
visitor addresses to an external service.

## Admin and tenant protection

The existing `requireManager` permission identifies ordinary game managers and
is insufficient for activity administration. The API must additionally enforce
server-owned admin membership, with default deny when membership is absent.
Ordinary tenant access, platform-wide access and permitted delegated tenant scopes
must be explicit. Browser filters can narrow an authorized scope, never broaden it.

Protect overview, customers, timelines, stream, export, health and deletion equally.
Set private/no-store response caching and avoid public/CDN caching. Audit successful
admin access, export and deletion using the admin identity plus bounded action,
scope/count fields. Erasure audit records must not retain the removed subject ID.
Rate-limit ingest, streaming connections and export. Use existing signed sessions;
do not create another public admin password or secret URL.

## Retention and subject requests

| Category                        | Initial proposed retention                                    | Reason and safeguard                                                |
| ------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------- |
| Minimized Caddy logs            | 7 days, at most seven 10 MiB rolled files plus current file   | Recent HTTP incident diagnosis; no headers, URI or addresses        |
| Minimized activity events       | 90 days, configurable and reviewed                            | Customer support and reconciliation over a bounded operating window |
| Anonymous aggregates            | At most 365 days, only if implemented and genuinely anonymous | Seasonal service planning without customer/session identifiers      |
| Purchase/account source records | Existing separate policy                                      | Activity pruning must not delete ledger, entitlements or accounts   |

The UK GDPR does not prescribe these day counts. They are bounded initial product
choices with stated purposes, not permanent defaults exempt from review. Review
actual support needs and event/storage volume after initial operation. Shorten
periods if sufficient. Changing retention must not silently extend old personal
records indefinitely. Anonymous aggregate retention is not permission to keep
hashed customer identifiers for a year.

Pruning must use UTC timestamps, bounded batches and indexed predicates; record
last run, cutoff, counts and failure state. A failed maintenance run must alert
instead of reporting success. Do not use broad filesystem deletion or truncate a
shared database. Test exact boundary handling and restart recovery. Caddy retention
is applied on rotation; an inactive current log can outlive seven days, so scheduled
maintenance must account for that if strict time deletion is required.

For a subject request: verify the requester through the existing support process;
resolve stable account/client IDs using authorized records; export only that scope;
remove eligible activity records, pending retry copies and optional identifiers;
record an admin audit with counts only. Retain required financial records under
their separate purpose and explain any limits. Backups need an expiry schedule and
an erasure/replay policy so restoring a backup does not silently resurrect erased
analytics. Never infer an erasure scope from a common display name or a country.

## Caddy logging rollout

The additive template is `deploy/activity/Caddyfile.logging`. Import it once from
the existing Caddyfile, then import `tadazz_activity_logs` inside the existing
Tadazz site block. Preserve all routing, TLS, proxy and active-socket settings.

The template intentionally removes the complete URI because credentials can occur
in paths as well as queries. It also removes all headers, IPs, ports, TLS details,
raw host and user ID. HTTP status, duration, size and method remain available for
operations. Known route-template metrics come from the application. Logs use JSON
encoding, restrictive file mode and bounded rotation. Do not enable
`log_credentials` or add raw request bodies for debugging.

Before enabling: inspect installed Caddy version, actual site path, file owner and
volume capacity; back up the current config; validate the combined candidate;
perform synthetic requests with recognizable fake secrets in headers, query and
path; confirm none appears in the log. Caddy reload can close existing WebSockets;
use the owned release admission hold and authoritative empty-room/connection gate
described in `release-runbook.md` before changing its configuration. Caddy
file-output options may be retained across reload for the same
filename; this template uses a distinct versioned filename. Rollback removes the
owned import and restores the backed-up configuration under the same gate. Keep application
rollback independent of log deletion.

The installed 2.6.2 build was qualified with a standalone synthetic loopback
fixture. It requires the unnamed `log` directive and a nested `fields` block.
Its file writer silently ignores the newer `mode` option, so provision the
private directory as `caddy:caddy 0700` and precreate `events-v1.jsonl` as
`caddy:caddy 0600`. Real fixture rotation preserved mode `0600` on the new log
and rotated gzip. This is fixture evidence, not a claim that production logging
was enabled; the deployment receipt must record final runtime verification.

## Runtime health, alerts and failure handling

Count accepted, persisted, duplicated, retried, rejected and dropped events
separately. A successful acknowledgement must reflect durable acceptance, not
just an in-memory array. A pipeline failure must not stop live gameplay or payment
completion; it must leave an explicit lag/drop/failure signal. Spools must be
bounded and contain already-minimized data. Check oldest pending age and actual
persisted-event freshness separately from client clock skew.

Use only bounded metric dimensions: event name, component, outcome, provider,
environment and actor category. Never put account/client/session/room IDs, emails,
raw paths or arbitrary reason strings into metric labels. p50/p95/p99 must derive
from a stated measured window; empty data is `null`, not zero latency or 100% uptime.
Counters reset on process restart unless deliberately persisted, and the UI must
make that boundary clear.

Initial thresholds to validate against the measured candidate:

| Condition                                            | Severity / action                                                                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Any newly dropped event                              | Critical: preserve evidence, inspect capacity/persistence and retry safety           |
| Oldest pending event >60 seconds for 5 minutes       | Warning: inspect backlog and write latency                                           |
| Oldest pending event >300 seconds                    | Critical: disable optional capture if necessary, preserve business outbox            |
| Disk free <20%                                       | Warning: inspect event/log growth and retention                                      |
| Disk free <10% or database write failure             | Critical: protect live services; execute bounded rollback/recovery                   |
| Retention maintenance absent or failed               | Warning: repair maintenance and confirm next successful cutoff                       |
| Payment/phone failure rate exceeds accepted baseline | Warning/critical by provider and denominator; compare verified provider/ledger facts |

Thresholds are configurable and must be implemented before their status is claimed.
No fixed-threshold statement substitutes for a working alert. Display alerts in
the private admin interface; external email/Telegram delivery requires separately
authorized recipients and a configured transport. A healthy current process is
not proof of historical uptime.

### Incident runbook

1. Read the alert timestamp, collection freshness, release revision and affected
   component. Distinguish telemetry failure from a failed business operation.
2. Check existing health, bounded counters, backlog age and storage. Do not dump
   environment variables, headers, webhook bodies, caller numbers or raw DB rows.
3. For backlog, verify durable retries and idempotency before replay. Keep the
   original occurrence key; replay is not another purchase or room start.
4. For payment mismatch, use the existing ledger and verified provider event as
   truth. Never grant entitlement merely because a browser reports success.
5. For telephony, distinguish requested audio from provider-confirmed playback.
   No provider receipt means unverified, not audible-success.
6. If rollout causes latency or errors, disable optional capture with the existing
   feature flag, preserve event tables/outbox, and use the verified rollback image.
   Coordinate with the release owner and active-room drain policy.
7. Record cause, bounded evidence, actual recovery and any known telemetry gaps.
   Do not backfill missing user actions from guesses or invent historic countries.

## Acceptance and evidence

The focused privacy suite covers HMAC separation and missing key, trusted actor
configuration, metadata redaction, injection/getter rejection, campaign allowlist,
exact consent, safe referrers/page keys, coarse device data, spoofed proxy headers,
GeoIP unknown/failure and spreadsheet-safe cells. Integration/release gates must
also prove:

- ordinary-manager and cross-tenant denial on every admin endpoint;
- no optional ID, beacon or queued replay before consent; withdrawal works;
- no secrets in persistent store, retry storage, logs or exports;
- UTC retention boundaries, failure alerts and subject deletion isolation;
- continued gameplay, payment and telephony during an analytics failure;
- Caddy validation, redaction, graceful reload and rollback on the real host;
- authenticated UI states and measured data from a clearly marked test account.

Record exact commands, candidate SHA, UTC time, environment and pass/fail results.
Keep the task open until the combined production acceptance is demonstrated.

## Primary references (checked 4 December 2026)

- ICO current guidance: https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/
- ICO exceptions: https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/
- ICO storage limitation: https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/data-protection-principles/a-guide-to-the-data-protection-principles/storage-limitation/
- ICO legitimate interests: https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/legitimate-interests/when-can-we-rely-on-legitimate-interests/
- Caddy logs and filters: https://caddyserver.com/docs/caddyfile/directives/log
- Caddy trusted proxies: https://caddyserver.com/docs/caddyfile/options
- PostHog self-hosting: https://posthog.com/docs/self-host
- Sentry self-hosting: https://develop.sentry.dev/self-hosted/
- GlitchTip installation: https://glitchtip.com/documentation/install/
- Prometheus label/cardinality guidance: https://prometheus.io/docs/practices/naming/
