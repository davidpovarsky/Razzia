# Event licence: unique participants

Asana: 1221266821711712. Base: integration/tadazz-unified-20261208 @ 1b56b5091749c92242b7dd73cda991c8a9ca7b1b.

## Contract

- Newly recorded paid event licences count distinct identities across every room bound to the licence. The old room-level limit continues for pre-existing licences and other plan types.
- Admission is server-side in the existing SQLite immediate transaction. A rejected native join rolls back both ledgers. Phone identity uses normalized caller ID from the authenticated gateway; web/QR use the signed guest principal. Anonymous phone reconnects use a room-scoped roster identity. No IP-based blocking; devices behind a shared NAT are independent.
- Test rooms are explicitly selected by an authenticated host, have immutable mode, and share five practice identities per licence. They do not spend live seats or create official results. A practice participant joining a live room consumes a live seat.
- An active paid upgrade linked to a room on this licence raises its ceiling without resetting identities. Renewal is a new grant and ledger. Expiry prevents opening or starting old unstarted rooms; an already-started room retains the established continuity policy.
- HMAC pseudonyms are scoped by a random persistent per-grant key; neither raw caller ID nor IP is added to the billing ledger. This is pseudonymization, not anonymization. Signed browser IDs identify a browser, not a verified human; separate devices/cleared browser data or unlinked phone/web identities may count separately. Multiple people sharing one browser or phone cannot reliably be distinguished. No unverified cross-channel merging or invasive fingerprinting.

## Release and acceptance evidence (2026-12-08)

- Targeted extension billing, phone roster, locale and related tests: 199 passed of 200. One existing unrelated site locale failure, duplicate Bas Mitzvah in en.json and refinements.he.json, present at the base commit. Earlier billing/roster/locales-only run: 182/182.
- Native socket acceptance and related security tests: 24/24, including 20/50/100/250-seat tiers, two-room concurrent browser admission for the last seat, same browser returning, synthetic phone identity, expiry, practice cap and isolation.
- Simulated gateway regressions: 26/26; additional SIP capacity cue regression passed in 10/10 adapter run. No real PSTN calls or payments.
- TypeScript: socket, extensions and web passed. Changed TypeScript lint: 0 errors/warnings. Socket production build and production site build passed. Native preview manifest regenerated and verified.
- No production deployment or change to existing customer licences in this worktree. Before release, coordinate with the unified release owner, preserve active events, recheck release gates and payment-provider configuration. Existing Stripe/Creem commercial purchase flows must not be advertised as offering an automatic paid upgrade unless the actual price/upgrade flow is configured and verified; the existing upgrade grant mechanism is covered by synthetic tests.
- Define an approved retention/deletion policy for per-grant pseudonyms, taking active rooms and accounting/audit requirements into account. No automatic deletion of paid history is introduced.
