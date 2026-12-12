# Tadazz AI Support

## Current isolated native-chat review source

The original review branch started from engineering source 872f9766 and recovered
the newer support foundation and the published native navigation registry. This
forward candidate combines that source with the current engineering branch. It is
not a service rollout. Existing staging directories, databases, credentials and
customer channel flags are unchanged.

Knowledge answers now use the original 77-entry bilingual candidate package,
copied verbatim into support-catalog.json, with its existing navigation IDs.
The local retriever passes bounded facts, cited IDs and redacted conversation to
one provider response request. Internal source-path metadata, service account/game
identity fields and executable navigation actions are not supplied to that provider. The model can suggest only
navigation IDs belonging to its cited facts; the native resolver still owns all
role, selected-game, feature-flag and route checks. The source includes a guarded
native chat panel in the existing SupportChat launcher. The selected game,
authenticated options response and separate native flags control access; human
Crisp and email remain reachable. See [NATIVE_CHAT.md](../../docs/tadazz-ai-support/NATIVE_CHAT.md)
for the mounted path and its pending browser/provider acceptance.

Replies must be fresh structured text with valid evidence IDs. Facts marked as
requiring live verification must remain explicitly uncertain. Missing evidence,
provider failure or invalid output produces existing human intake, never a
prepared knowledge answer. The old deterministic security refusals, verification,
quota admission, urgent incident policy and human takeover remain service-owned.
Two prior turns are kept only in memory, redacted and bounded by the current
session; the existing worker clears expired, erased or human-owned sessions.
Nothing is replayed from an old provider conversation.

Telephone knowledge answers use that same generated text and the existing TTS
transport/8 kHz PCM conversion. Both gateways consume a bounded inline WAV, play it
from a private per-call temporary file and delete it even on hangup. They never
select a prerecorded knowledge answer from a topic name. Fixed IVR controls and
security/human fallback announcements remain separately reviewed prompts.
FastAGI's existing star-key and return-to-game navigation remain unchanged.

TAS_RUNTIME_TTS_ENABLED and TAS_RUNTIME_TTS_APPROVED default to false. Explicit
model and separate Hebrew/English voices must be supplied; there is no default
Coral or other voice. The rejected historical Hebrew recordings do not qualify
runtime speech. Actual voice/model quality and bilingual listening acceptance
are still required before activation. This source change makes no paid calls.

The provider sequence shares a 13-second deadline within the existing 15-second
gateway timeout. Speech is capped at 40 seconds of mono 8 kHz/16-bit PCM and reply
text at 500 characters. Authentication, session custody and human takeover are
rechecked after generation and after speech. Voice turn reservations are retained
conservatively for ASR/model/TTS rather than settled down to the text-model portion.
Text responses retain the original valid-usage estimator and unknown-usage reserve.
Those existing estimator rates are not a newly qualified provider price contract.

The new tests use injected provider responses, in-memory synthetic accounts, and
local temporary PCM only. Source preparation does not mean those tests have run;
use the exact execution receipt for the admitted candidate. Historical exact
policy/outbox evidence remains historical; changed runtime/model closures require
their current-source qualification.

## Historical foundation provenance

Node 24 service candidate. The 2026-12-10 reconciliation is based on
`b17da22c41374966dddad9569197fc1baa1bff89`.

The staging service at `/opt/tadazz-ai-support-staging` was independently observed
running with a matching `REVISION` and byte-for-byte SHA-256 parity for all
18 non-test executable/source files. This proves the inspected staging source
provenance; it does not certify deployed secrets, databases, native web UI,
external delivery or production customer AI.

The existing owner reports 101/101 Node tests, native-route/TypeScript checks and
Crisp/model/Resend staging integration results. These tests were not rerun as part
of this documentation update. The reported new production Crisp workspace remains
human-first; customer AI is reported OFF.

## Local checks

From this directory, with Node 24:

```sh
node --test *.test.mjs voice/*.test.mjs
```

These tests are separate from provider, browser and real PSTN acceptance. Coordinate
a test slot and retain exact candidate/output evidence before repeating a suite.

## Boundaries and deployment

The service listens on loopback. Customer channels and the model are disabled by
default in [deployment/config.example.env](deployment/config.example.env). The
example's separate Resend flag is enabled; it is not proof of configured delivery
or customer AI activation.

Native routes use existing paid commercial game licences, manager authentication,
tenant boundaries and owner allowlists. Support does not modify game billing or
participant telephony routes. The implementation includes signed ingress, bounded
delivery/retry, human takeover, English/Hebrew support, cost reservations,
P0 reminders and support-data retention/export/deletion.

Use the [deployment templates](deployment/) and the approved existing server path.
The preferred voice gateway is [voice/support-fastagi.py](voice/support-fastagi.py),
with the [dedicated DID/context example](voice/extensions-support.conf.example).
Support phone routing stays separate from game routing.

The committed [prompt renderer](voice/render-prompts.mjs) uses
`gpt-realtime-2.1-mini`. The owner's reported sample from a different TTS model
does not qualify that renderer. All 30 fixed English/Hebrew prompts still require
the specific one-time spend approval, correct provider-path qualification and
complete listening/manifest review before use. No paid PSTN test or new number is
authorized by this README.

See [ACTIVATION.md](../../docs/tadazz-ai-support/ACTIVATION.md) for the evidence
distinctions, current accounts, manual SMS/token/number gates, exact original
twelve-task acceptance map, staging admin browser work, backup/restore qualification
and release ownership. Preserve existing feature flags until the responsible
release owner records the independently accepted scope.
