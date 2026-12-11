# Native support navigation — source integration candidate

This source lane is based on support activation commit 323a4c46385084f7d7c264d836042b63ca46ff9a.
It replaces no existing editor and does not alter the production flags.

- The shared target registry is consumed by both browser and authenticated API.
- `GET /api/support/navigation/v1/targets?gameId=...` and `POST /api/support/navigation/v1/resolve` return registered first-party destinations. The selected game is checked against the active authenticated manager's native saved-game list. Model requests must use the selected game chosen by the authenticated user, never arbitrary model identities.
- `TADAZZ_SUPPORT_NAVIGATION_ENABLED=true` is an opt-in server feature flag subordinate to the existing support feature and authentication. Bridge IDs must additionally be admitted in `TADAZZ_SUPPORT_NAVIGATION_BRIDGE_TARGETS` after native browser acceptance. Do not turn flags on from this source-only change.
- `#tdz=editor.timer`, for example, uses the native tab, drawer and semantic help registry. No navigation target executes save, launch, shuffle, delete, or import. Excel import and shuffle expose the genuine control, not an invented dialog. The question library may open its existing read-only selection dialog; the final insertion remains a separate user action.
- The original in-editor help and its focus/restore behavior remain unchanged.
- Browser E2E is mandatory for every admitted destination including desktop, tablet, phone, RTL, unavailable controls and unsaved editing. Opening a link is not proof that a target was actually rendered. Existing authorization and unsaved-exit guards remain responsible for cross-game/route navigation.

This lane does not implement live dynamic model responses or mount OpenUI in the production chat. Those require the existing support owner to implement the native conversation API and authorize model/budget paths; reuse the prior OpenUI candidate and test evidence.

## Qualification record, 2026-12-11

- 53 catalog destinations: 25 pre-existing route destinations and 28 native bridge plans.
- All 5 registry tests, 3 editor mapping tests and all 9 native support HTTP regression tests passed on this isolated source lane. The latter includes two new tests against the real local fixture server and synthetic saved accounts. TS/TSX syntax transformation passed for the edited route and mounted bridge.
- A browser test was added to the existing Studio native parity suite; it is not yet executed. Do not mark browser coverage or production acceptance complete.
- The server flags and per-bridge admission remain off by default. The generated OpenUI conversation surface is still a separate outstanding integration, not a live feature.

## Engineering recovery native consumer

The isolated recovery branch now implements the mounted native conversation consumer
and signed generated-answer path described in NATIVE_CHAT.md. The historical
qualification above remains tied to its original source. Native flags remain off;
no live activation or new browser acceptance is implied by this source addition.
