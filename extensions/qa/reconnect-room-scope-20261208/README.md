# Reconnect room and role authority

This regression fixture exercises the production React hook, Zustand stores,
Socket.IO event subscriptions, extension-state provider/consumer, and question
presentation consumer in one local Chromium page.

It injects synthetic envelopes through the registered inbound listeners. The
Socket.IO client stays disconnected. The only substituted boundary is the roster
HTTP query; room-media authorization returns a synthetic response. The runner
blocks every request except its own fixture document and bundle.

## Contract

A room's epoch and sequence numbers order only that room's state. A participant
must accept the current room's public snapshot independently of an earlier
manager session. A different room cannot replace it, even with a larger epoch.
Changing role invalidates a previously accepted manager snapshot. Descendant
consumers must respect the provider's selected state, including an explicit null
while the current room awaits its first snapshot.

The checks retain same-room stale/duplicate rejection, new-sequence and
new-epoch admission, and manager arbitration between local events and its
current-room store. They also verify scoped host presence, cancellation of a
previous-room roster response, and subscription cleanup.

## Run

From the repository root, with installed workspace dependencies:

```bash
QA_OUT=/absolute/new/evidence-directory node extensions/qa/reconnect-room-scope-20261208/browser-check.mjs
```

The output directory must not already exist. The runner uses an ephemeral
loopback port and the installed Chromium at
`/opt/credit-monitor/browser/chrome`; `QA_CHROMIUM` can select another executable.
It writes source hashes, the compiled fixture, and a complete receipt. Every
first-party input must resolve inside the checkout. The known esbuild
`<define:import.meta.env>` virtual input is not a filesystem source.

## Recorded result

The unmodified product at `46763b5530e35f03ea8196f2b27a173ee02c7bd9`
passed 15 of 30 checks and failed 15. The corrected source passed all 30.
The final fixture retained the same 30 ordered check names and expected values
as the clean negative control. Both runs had no page errors, console errors, or
unexpected requests; their browser and listener closed normally.

`acceptance.json` records source and receipt hashes. Earlier runner setup and
async-act diagnostic attempts are preserved alongside the clean negative
control, rather than being relabeled as product failures.

The original project lint configuration, including all 233 rules and compiler
checking, returned exit 0 on the eight changed code files. It retained one
existing `react/purity` warning for an unchanged `Date.now()` expression in
`GameWrapper.tsx`. No rule, type check, or assertion was disabled.

## Acceptance boundary

The manager route's room admission and route identity plumbing were reviewed
and compiler checked. This fixture directly mounts the real connection hook
and its real consumers; it does not mount the complete routed application.

This is client-side state-authority evidence. It does not establish server
authorization, server privacy filtering, live network reconnect, duplicate
scoring, telephony/PSTN behavior, production deployment, or full completion of
Asana task `1219850415011820`. Those acceptance lanes remain separate.
