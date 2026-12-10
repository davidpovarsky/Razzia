# Tadazz AI Support: activation status and remaining gates

Status reviewed on 2026-12-10. Service candidate:
[`b17da22c41374966dddad9569197fc1baa1bff89`](https://github.com/davidpovarsky/Razzia/commit/b17da22c41374966dddad9569197fc1baa1bff89),
branch `feature/tadazz-ai-support-activation-20261209`.

This document updates the 2026-12-07 implementation status. [ARCHITECTURE.md](ARCHITECTURE.md)
retains the design rationale. The candidate has a running staging service and reported
provider integration results. Customer AI activation and production acceptance remain
open. A production Crisp widget change does not establish that this AI service is
deployed or enabled in production.

## Evidence and its limits

The [original AI Support master](https://app.asana.com/0/0/1221204931374346)
and its existing twelve subtasks remain the work record. At this review, the master
and all twelve subtasks were open; this documentation change closes none of them.

| Evidence | What it establishes | What it does not establish |
| --- | --- | --- |
| Independent repository and GCP inspection on 2026-12-10 | Candidate Git HEAD is `b17da22c41374966dddad9569197fc1baa1bff89`. `tadazz-ai-support-staging` is active with working directory `/opt/tadazz-ai-support-staging`; its `REVISION` matches that commit. All 18 deployed non-test executable/source files (`.mjs`, `.py`, `.sh`) match the committed blobs byte-for-byte by SHA-256. | This comparison excludes deployed secrets/configuration, databases, prompt assets and the native web application. It is not a new provider, browser, PSTN or production acceptance run. |
| AI Support PRO-V2 master update at 2026-12-10 01:09 UTC, and associated subtask comments | The current owner reports 101/101 Node tests, native support-route tests, TypeScript checks, signed Crisp staging flow, model/ASR samples, human takeover, P0 escalation, real Resend email and signed delivery receipt, privacy operations and an online database backup. | These are the owner's reported results. This documentation reconciliation did not rerun or independently certify those tests. |
| PRO-V2 Crisp update and release commit `9ed9785ceeaa463635fbd320371fa444a83d6719` | The owner reports the new Crisp workspace widget in production, human-first operation, old workspace retained, 53/53 widget tests, 6/6 language/viewport checks and 2/2 excluded-route checks. | Customer AI is reported OFF. The separate widget release is not the service candidate's production acceptance. |
| Current source review | The native routes, operator UI, service, FastAGI gateway, retention/privacy operations, reminder limits and backup utility exist in the candidate. | Static review cannot establish ordinary-browser usability, provider account readiness, both owners' receipt/acknowledgment, or a real support phone call. |

Keep evidence labelled by environment, exact commit, test method and executing owner.
Do not replace the existing owner's source tree or historical evidence while
qualifying this candidate.

## Implemented in the candidate

- **Native eligibility and diagnosis:** authenticated manager and tenant scope,
  existing paid non-revoked commercial event grant, game ownership, validity window
  and paid purchase record; entitlement is rechecked during support. Signed
  requests use timestamps, nonces and separate site/operator/gateway roles.
  [Native support routes](../../packages/socket/src/api/support-routes.ts) return
  bounded Activity Intelligence diagnostics and explicitly incomplete coverage.
  Unavailable telemetry must not be presented as an absence of faults.
- **Independent service:** Node 24, loopback listener, SQLite state, encrypted
  temporary message queue, bounded deduplication, retry/lease handling and
  human handoff. The service does not mutate game licences or participant phone
  routing. See [runtime](../../services/tadazz-ai-support/runtime.mjs) and
  [server](../../services/tadazz-ai-support/server.mjs).
- **Provider boundaries:** signed Crisp, Meta and Resend ingress; bounded replies;
  separate delivery records for each configured owner/channel; distinction between
  provider acceptance, delivered receipt and human acknowledgment.
  Unconfigured WhatsApp alerts are recorded as `skipped_unconfigured` while the
  configured email path can proceed. See
  [ingress](../../services/tadazz-ai-support/ingress.mjs),
  [transports](../../services/tadazz-ai-support/transports.mjs) and
  [outbox](../../services/tadazz-ai-support/outbox.mjs).
- **Bounded assistance:** controlled English/Hebrew answers, optional structured
  topic selection, bounded authenticated ASR, refusal of unrelated requests and
  human takeover. Suspected unresolved blocking reports remain labelled as such;
  neither model output nor partial telemetry proves a root cause.
- **Operator workflows:** owner-restricted capabilities and Activity Intelligence
  UI for channels, usage/budget, incidents, delivery receipts, handoffs,
  acknowledgment and account-scoped support-data export/deletion.
  [SupportOperations](../../extensions/src/site/web/activity/SupportOperations.tsx)
  includes English/Hebrew labels and deletion confirmation. Browser acceptance is
  still required.
- **Operations and privacy:** bounded P0 reminders, configurable operational/audit
  retention, support-data export/deletion and a two-database online backup utility
  with integrity checks and SHA-256 manifest. An implemented utility or reported
  backup does not establish a tested restore or production retention policy.
- **Voice gateway:** a dedicated support DID/context, ten-digit DTMF support code,
  bounded authentication/session/turn durations, fixed reviewed prompts and
  temporary audio. The preferred current gateway is
  [support-fastagi.py](../../services/tadazz-ai-support/voice/support-fastagi.py)
  on loopback port 4574. It measures elapsed time without requiring Asterisk
  `func_cdr`; the legacy
  [support-agi.py](../../services/tadazz-ai-support/voice/support-agi.py)
  has a different CDR dependency. The
  [dialplan example](../../services/tadazz-ai-support/voice/extensions-support.conf.example)
  targets FastAGI. No support route may be attached to an existing game number.

## Existing provider setup and outstanding owner actions

These account facts are reported in the 2026-12-10 PRO-V2 update, not fresh
independent console checks. Reuse the configured accounts; this document does not
authorize a new subscription, number purchase, paid call, prompt generation or
customer activation.

| Provider | Reported current setup | Remaining gate |
| --- | --- | --- |
| Crisp | New workspace widget deployed in human-first mode; old workspace/history retained. A private free plugin is installed with message/state permissions. Signed staging flow and human takeover reported. | Production plugin-token request was still pending in the latest update. Confirm granted credentials and webhook/receipt behavior in the intended environment. Website-token fallback code is not proof that the production credential gate has passed. Do not claim that old conversations were migrated. |
| OpenAI | Dedicated API project, restricted time-limited key and existing credit; structured topic and English/Hebrew ASR/audio sample calls reported. | Recheck key expiry, actual endpoint/model access, approved caps and usage reconciliation before a pilot. The audio sample does not qualify the committed prompt renderer; see the voice section below. Do not add billing or use a ChatGPT subscription/OAuth token as an API key. |
| Resend | Existing sender domain and scoped send key; signed delivered/bounced/failed events configured. One real P0 email flow and delivery receipt reported. | Confirm the two intended owner contacts, independent destination-specific delivery and human acknowledgment. A successful receipt at one destination does not complete both owners' acceptance. |
| Meta WhatsApp | Callback route and implementation prepared. Existing business was reported to have no usable app/WABA. Developer registration is at personal SMS verification. | The account owner must complete the verification. Then verify the approved business number, app/WABA, least-privilege credentials, supported Graph version, utility template and both owners' opt-in destinations. No bypass or new paid account. |
| A&A / Asterisk | Existing game numbers remain in use. Dedicated support FastAGI implementation is available; no separate free support DID was reported. | A new support number requires explicit purchase approval. The owner's reported quote was £12 upfront plus £1.56 Tin or £1.80 Bronze monthly including VAT; reconfirm the quote before any order. Preserve game routes. Actual support PSTN acceptance remains open. |

Keep credentials and personal contact details in the existing private configuration
and account records, never in this document, Git, Asana, logs or chat. Owner-contact
confirmation and manual SMS verification are distinct from engineering completion.

## Configuration and cost controls

Use [config.example.env](../../services/tadazz-ai-support/deployment/config.example.env)
as a names/defaults reference, not as deployed-state evidence. Its customer-service
gates are OFF:

- `TAS_ENABLED=false`, `TAS_APPROVED_PILOT=false`, `TAS_MODEL_ENABLED=false`.
- `TAS_CRISP_ENABLED=false`, `TAS_WHATSAPP_ENABLED=false`,
  `TAS_VOICE_ENABLED=false` and `TAS_WHATSAPP_ALERTS_ENABLED=false`.

The example separately sets `TAS_RESEND_ENABLED=true`; that alone does not prove
configured email delivery or enable customer AI. Production customer AI is reported
OFF in the owner update. Preserve the existing flags until the responsible release
owner records the exact accepted scope.

Native application configuration uses `TADAZZ_SUPPORT_ENABLED`,
`TADAZZ_SUPPORT_SERVICE_URL`, separate site/operator keys, the two owner account
allowlists, per-channel flags and configured contact options. The UI build gate is
`VITE_TADAZZ_AI_SUPPORT_ENABLED`. Configure secrets through the approved private
server mechanism with restrictive permissions. Do not reuse staging secrets for
production or weaken native manager/tenant/owner checks for testing.

The signed authority target is the exact `POST /api/internal/support/authority`
route. A cross-host native/service bridge must use the existing approved verified
TLS path. The owner now reports a public staging webhook relay for the three exact
paths `/webhooks/crisp`, `/webhooks/whatsapp` and `/webhooks/resend`; the old
statement that staging has no public callback route is obsolete. This does not make
internal, operator or gateway endpoints public. Review the actual route
configuration against
[nginx-public-webhooks.conf.example](../../services/tadazz-ai-support/deployment/nginx-public-webhooks.conf.example)
before an environment change.

Current example limits:

| Control | Configured example/default |
| --- | --- |
| Daily / monthly support budget | $5 / $30 |
| Emergency daily / monthly reservation | $1 / $5 |
| Voice daily / monthly allowance | 20 / 60 minutes |
| Text daily / monthly allowance | 40 / 150 turns |
| Voice closing grace | 180 seconds |
| Unacknowledged P0 reminders | At most 2, at 10-minute intervals |
| Operational / audit retention | 30 / 90 days |

These are application controls, not a provider invoice guarantee. Reconcile actual
provider charges, reservations, concurrent use and threshold notifications against
the candidate's [policy](../../services/tadazz-ai-support/policy.mjs). Number rental,
PSTN charges, template fees and one-time prompt rendering require their own approved
spending scope. Existing credit does not remove an explicit approval gate.

## Voice prompts and actual phone acceptance

[voice/prompts.json](../../services/tadazz-ai-support/voice/prompts.json) contains
30 fixed entries: 15 English and 15 Hebrew. The committed
[render-prompts.mjs](../../services/tadazz-ai-support/voice/render-prompts.mjs)
currently uses `gpt-realtime-2.1-mini` over the Realtime WebSocket API and writes
8 kHz WAV files with an initially unapproved review manifest.

PRO-V2's reported `gpt-4o-mini-tts` / `gpt-transcribe` sample is a separate
provider check. It does **not** prove that this renderer's model, request shape or
all 30 clips work. Before rendering, the voice owner must reconcile the intended
provider path with the exact committed renderer and obtain the specific one-time
spending approval. The reported $0.10–$0.30 estimate is not an approved charge or a
verified quote for this renderer.

After that gate, the operator-only command from the service directory is:

```sh
node voice/render-prompts.mjs /private/new-prompt-output --approved-one-time-render
```

Supply the key only through the approved private environment. The output directory
must be new. Listen to every English/Hebrew clip, compare it with the approved text
and approve the manifest only after review. Install reviewed assets using the
dedicated gateway's existing deployment process. Do not bypass the gateway's
manifest check.

Qualify a separate support number and context with a real approved PSTN test:
language choice, incorrect code, revoked/expired entitlement, valid paid event,
bounded turns, timeout, human handoff, hangup and cost settlement. Include the
intended kosher-phone/DTMF experience. This qualification needs an explicit paid
call scope and must not reroute an active participant number.

## Acceptance ownership by original task

All rows were open at this review. Follow the current task discussion for the
executing owner and shared resource slot; no duplicate browser run is allocated by
this document.

| Original task | Evidence available | Remaining acceptance |
| --- | --- | --- |
| [TAS01 — mapping](https://app.asana.com/0/0/1221205036547133) | Architecture and current provider inventory | Reconcile the historical mapping with current accounts and attach the current receipts. |
| [TAS02 — eligibility](https://app.asana.com/0/0/1221204950682339) | Native paid-manager/tenant boundary and reported tests | Representative authorized, denied, expired/revoked and cross-account external flows. |
| [TAS03 — cost controls](https://app.asana.com/0/0/1221205036690979) | Hard caps, reservations, threshold handling and settlement changes reported | Independent concurrent-limit and actual-charge reconciliation within approved spend. |
| [TAS04 — knowledge](https://app.asana.com/0/0/1221204784917928) | Controlled topics and model/ASR samples reported | English/Hebrew support-topic review and exact prompt/provider path qualification. |
| [TAS05 — diagnosis](https://app.asana.com/0/0/1221204931500027) | Bounded native telemetry and explicit incomplete coverage | Representative fault scenarios; distinguish observed facts, suspected causes and unknowns. |
| [TAS06 — phone](https://app.asana.com/0/0/1221204950782706) | FastAGI source and staging parity | Separate DID purchase approval, renderer qualification/approval, all-clip review and approved real PSTN acceptance. |
| [TAS07 — Crisp](https://app.asana.com/0/0/1221205036547284) | New human-first widget and signed staging/takeover results reported | Confirm intended production token and independent exact-candidate flow; keep old history accessible. |
| [TAS08 — WhatsApp](https://app.asana.com/0/0/1221204971335197) | Ingress/transport code and callback route | Owner SMS verification, app/WABA/number/template/opt-in setup and real approved delivery. |
| [TAS09 — incidents](https://app.asana.com/0/0/1221205036606285) | One P0 email delivery and bounded reminders reported | Both intended owners' destinations, channel receipts, reminder behavior and human acknowledgment. |
| [TAS10 — admin](https://app.asana.com/0/0/1221204784936719) | Restricted UI/API code and overview HTTP success reported | Coordinated staging browser acceptance: English/Hebrew RTL; desktop/tablet/phone; non-owner hidden; channels, budget, receipts, acknowledgment and privacy using disposable fixtures. |
| [TAS11 — infrastructure/privacy](https://app.asana.com/0/0/1221204784937301) | Staging source parity; export/delete and two-database backup reported | Actual isolated restore, retention policy acceptance, private bridge/callback validation and production rollback evidence. |
| [TAS12 — independent acceptance](https://app.asana.com/0/0/1221205036699590) | Earlier foundation tests and current owner's integration report | Independent acceptance of the exact proposed artifact and approved channel scope; remaining provider/manual gates stay open. |

TAS10's operator overview HTTP result is not a substitute for browser usability.
The current recovery handoff requests the existing owner and a shared staging slot;
no new browser run or customer data deletion has been performed for this update.

## Qualification and release sequence

1. Confirm the active owner, exact candidate and existing evidence. Keep tests
   bounded and coordinate resource use. From the service directory, the existing
   local suite is `node --test *.test.mjs voice/*.test.mjs` on Node 24.
   Record new test output separately from the owner's reported 101/101 result.
2. Resolve only the provider and owner gates needed by the proposed channel scope.
   Use disposable authorized fixtures. Keep unsupported channels disabled and
   ordinary human support available.
3. Obtain independent quality acceptance on the exact application/service artifact,
   including native eligibility, representative diagnostics, operator UI and
   destination-specific delivery. Approve any paid tests separately.
4. Use [backup-restore.sh](../../services/tadazz-ai-support/deployment/backup-restore.sh)
   to qualify backup integrity and restore into a **new empty isolated directory**.
   Verify both `support.sqlite` and `identity.sqlite`, then exercise the recovered
   service in isolation. A backup checksum alone is not a restore test.
5. The coordinated release owner confirms the active-game check, private
   configuration, deployment route, backup and rollback plan before any production
   change. Record the exact artifact and flags; customer activation is a separate
   decision from deploying dormant code or replacing a human-support widget.
6. After an authorized rollout, verify actual production revision, service health,
   accepted channel behavior and human fallback. If qualification is incomplete,
   preserve the affected flags OFF and leave the corresponding tasks open.

This reconciliation changes documentation only. It neither performs a release nor
certifies that the AI Support master or any of its twelve subtasks is complete.
