# Tadazz AI Support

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
delivery/retry, human takeover, controlled English/Hebrew topics, cost reservations,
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
