# Tada Phone Pilot — Sanitized Versioned Runtime

This directory contains the sanitized, version-controlled source code and unit tests for the Tada telephony gateway and audio cue logic.

## Files

- `tada-audio-logic.cjs`: Pure audio session management, DTMF cue sequencing (`000`–`005`), authoritative result precedence over question window closing, survey neutral handling, delayed verdict delivery, and active session tracking.
- `tada-audio-logic.test.cjs`: Comprehensive Node 22 test suite covering intro cues, silent polling, invalid keys, authoritative verdicts (`002` right, `003` wrong, `004` neutral), survey mode, delayed verdicts, concurrent sessions, and the window-close race condition.
- `tada-pilot-gateway.cjs`: Minimal HTTP audio callback server interfacing with Yemot and proxying events to the Razzia backend via `/api/games/pilot-phone`. Requires `TADA_PILOT_SECRET` environment variable.
- `tada-pilot-gateway.faults.test.cjs`: Deterministic gateway-handler fault tests with injected backend I/O and timers; no provider or real game server.
- `phone-real-backend.node.ts`: Explicit isolated-server Node harness for actual API/controller security cases. Its Node-only filename keeps it out of the ordinary Vitest suite; run only through the reserved remote workflow.

## Running Unit Tests

```bash
node --test --test-concurrency=1 extensions/src/telephony/pilot-runtime/tada-audio-logic.test.cjs extensions/src/telephony/pilot-runtime/tada-pilot-gateway.test.cjs extensions/src/telephony/pilot-runtime/tada-pilot-gateway.faults.test.cjs
```

## Callback lifecycle

Callbacks are ordered per call and per repeated phone identity. Confirmed backend game/roster bindings retire the previous local call on redial. Hangup stops pending callbacks from submitting new answers; disconnect cleanup waits for an in-flight join. Failed cleanup may be retried by a repeated hangup callback without reopening the call. Backend request deadlines cover both headers and response bodies, and their timers are always cleared.

Closed call IDs are rejected for ten minutes in memory. Call IDs must be unique per provider call; an immediate legitimate reuse is rejected too. Restarting the gateway clears this replay history. Initial redial ordering requires the provider to supply a consistent phone identity (common punctuation is ignored); national/international aliases are not a verified provider contract. Backend call binding, epoch validation and answer idempotency remain necessary.

The generic read may span questions, so a digit using the active read key still uses the fresh backend epoch. Consumed read keys cannot answer the next question. These tests do not establish when a physical key was pressed, physical DTMF delivery, actual server scoring, authenticated provider behavior or carrier capacity. Failed cleanup has no durable/background retry if the provider never repeats its callback.

## Security Note

No runtime secrets, `.env` files, DPAPI tokens, phone numbers, or account credentials are stored in this repository. All sensitive configuration is supplied at runtime via environment variables (`TADA_PILOT_SECRET`, `TADA_RAZZIA_API_URL`, etc.).


### Separate backend credential (optional, no automatic rotation)

Existing installations continue using their configured TADA_PILOT_SECRET.
TADA_PILOT_INTERNAL_SECRET can instead authenticate the local backend call
when explicitly configured on both the application and the gateway. It never
changes the public Yemot callback URL. If introduced later, the separate SIP
adapter pilot credential must be updated consistently before switching the
backend; do not partially change only one service. No credential is generated,
replaced or invalidated by this security release.

## A&A SIP adapter

Run `node aa-sip-pilot.cjs` with Node 22 or later. The adapter uses built-in
Node modules and starts only with `TADA_AA_SIP_ENABLED=1`. Set
`TADA_AA_SIP_DID` to the exact E.164 number and provide separate credentials in
`TADA_AA_SIP_TOKEN` and `TADA_PILOT_SECRET`. These also accept their respective
`_FILE` settings. `TADA_RAZZIA_API_URL` defaults to
`http://127.0.0.1:3000/api/games/pilot-phone` and accepts only the pilot-phone
path on IPv4 loopback. The live Tadazz backend must have no
`TADA_ACTIVE_GAME_ID` override for explicit invite-code routing.

The adapter listens on `127.0.0.1:3187`. `GET /health` reports readiness of the
local listener. `POST /v1/aa-sip/call` requires
`Authorization: Bearer <TADA_AA_SIP_TOKEN>`. The gateway sends JSON with
`event` (`start`, `poll`, `digit`, or `hangup`), UUIDs `callId` and
`eventId`, the configured `did`, and the same `caller` on every event.
`digit` events additionally carry one keypad character. Reuse the same
`eventId` for a retry. The gateway must supply caller identity only from its
trusted inbound context. The adapter declines withheld caller identity before
trying to join a room.

Callers enter the six-digit Tadazz code on cue `000`. Cue `006` requests that
they re-enter it. A call gets up to three unsuccessful code attempts and two
minutes to enter the code. On admission, the adapter pins the canonical room
and roster IDs returned by Tadazz. Cue `001` confirms admission. Cue `007`
confirms an accepted answer, with `002` or `003` following when Tadazz reveals
the verdict. `004` is neutral feedback for a key Tadazz did not accept. The
JSON response is `{ "action": "continue", "cues": [...] }` or
`{ "action": "hangup" }`.

The 1,000 active-call slots free as calls close. A separate in-memory replay
cache keeps up to 16,000 closed call IDs for ten minutes. Unconfirmed hangup
cleanup retains its room and caller binding separately for retries.

Run the focused synthetic checks with
`node --test extensions/src/telephony/pilot-runtime/aa-sip-adapter.test.cjs`.
