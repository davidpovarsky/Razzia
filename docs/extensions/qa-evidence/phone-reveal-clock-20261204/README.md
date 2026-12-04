# Phone result disclosure — 2026-12-04

Product commit: `5a5d5802a5c491bd75b65f9c9674920a2460215a`.
Base product: `74be508e60e8c9c978e1b3b37bc577cab60bf0f2`.

## Defect and repair

A regression against the mounted native `POST /api/games/pilot-phone` route reproduced a correct verdict and 1000 points being returned immediately when the real Game entered its results phase, before the shared three-second percentage reveal completed. This could let a connected gateway announce correctness before the projector and participant display.

The phone controller now projects verdicts and the previous score from the same authoritative, pause-aware result clock used by the other native surfaces. Answer acceptance remains immediate. The underlying score and roster are unchanged. Manual timer closure and synchronous closure after the last answer both use the same rule. Survey answers remain neutral, and the explicitly legacy game path retains its existing behavior.

The session exposes its existing result-clock sample; no additional timer or scheduler was added. Phone binding, stale-call refusal, credentials and caller authorization are unchanged.

## Validation

- Mounted phone API: **8/8 passed**, including both manual and all-answered closure, a nine-second pause, normal hangup/redial, and the exact 2999/3000 ms boundary.
- Existing Game behavior: **34/34 passed**.
- Authoritative result playback: **3/3 passed**.
- Socket TypeScript: **exit 0**.
- Formatting and whitespace checks passed.

The first reconnect test attempted to replace an active call identifier and correctly received the existing 403 refusal. The final test follows the real hangup/redial flow; the security rule was not relaxed. The sparse QA tree initially lacked a read-only MCP dependency link, producing one module-resolution diagnostic. Restoring the same existing dependency link as the main QA tree resolved it without an install or manifest/lockfile change.

## Scope

These are isolated in-process native API/Game tests with synthetic participants and controlled test time. They do not establish that a physical PSTN call, any of the three external telephone lines, gateway audio delivery or production deployment succeeded. No customer room, caller record or production account was modified.
