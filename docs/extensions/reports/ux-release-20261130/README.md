# Approved Tadazz UX production release — 30 November 2026

The approved UX is deployed at https://tadazz.com. The release owner was Codex
chat `01a22c39-cf78-77b2-ad24-393614b9e57d`. The production cutover completed at
**13:51 Asia/Hebron (11:51 UTC)**; final verification was at
`2026-11-30T11:55:10.291590+00:00`. The UX was integrated, not redesigned.

| Identity | Value |
| --- | --- |
| Deployed source | `50f6c8debefb269b0dd5aff6db6754849407835b` |
| Deployed source tree | `a7204bbf6fd25c66437470dcffbe8a4a8a032a0e` |
| Branch | `codex/tadazz-ux-release-20261130` |
| Approved UX parent | `c8194d7d89bd0c506ae368da5dc174c4d29c9613` |
| Latest social/public parent | `ac51443a30f53d294623a34a28ef2da934c8f7d7` |
| Previous live source | `927bc4db3af222a8330a0cb590c1dbfd00720ee3` |
| Image | `sha256:ac6e4fb5f19efcb795392f3b319f994438bb3b2d4309b1e30e74c95ff1e79d0c` |
| Container | `2a20c83b0c60f378aee02b626c7bc6ec9f63ddce60189f9db65e4af95ecefb33` |
| Public HTML SHA256 | `a08175f112403ba28d18fa4f83362c223d83ff21f04ab7c18ce38a29eb9924d0` |
| Rollback container | `tadazz-pre-ux-50f6c8debefb` |

This report-only follow-up does not require a runtime rebuild. The deployed source
remains the exact runtime pin above.

## Scope and preservation

The merge retains the approved landing/navigation/gallery, game-first Studio,
creation flow, basic/advanced editor, fitted media, real answer cards, theme
return behavior, six themes and silent hover previews. Conflicts were resolved
semantically in AccountGateway, MarketingSite and Pricing. Login keeps provider
discovery, explicit existing-password linking, email verification, consent
handoff and the contextual game continuation. One duplicated finishLogin from
the textual merge was reconciled into the single destination-aware function.

The newer explicitly approved prices are **£46 / £64 / £81 / £127** for
20 / 50 / 100 / 250 participants. Cards contain participant count, whole-pound
price and one-time licence. Exactly one indicative-currency disclosure appears
beside the purchase action. USD checkout amounts remain 6013 / 8351 / 10689 /
16702 minor units. No real purchase was made.

The operator preserved the complete environment, mounts, host configuration,
live Creem configuration/catalogue, phone gateway and 454 private payload files.
Google remains enabled; the owner's Apple deferral is retained. Real provider
credentials, public/private MCP clients, media-deletion recovery, customer data,
and the previous rollback remain intact. No publisher portal or Asana task other
than the authorized UX release record was changed by this release.

## Verification

| Gate | Actual evidence |
| --- | --- |
| Production builds | Application preview, production site with `/oauth` issuer, full-show widget and native host all passed; build-receipt.json. |
| Prior focused checks | 119 accepted UX checks reused where inputs remain unchanged. Updated pricing was checked again separately. |
| Updated pricing | 3 focused tests passed; pricing-tests.log. |
| Merged compiled UX | 8/8 checks passed, zero page errors; browser-acceptance-release-v1/report.json. |
| Merged compiled auth/consent | 13/13 passed; auth-browser-results.json. The one development StrictMode-replay case retains its prior accepted evidence; this compiled run does not claim replay. |
| TypeScript | Extension and web checks emitted no diagnostics; both logs retained. |
| Complete image | 499 application files / 205,349,214 bytes verified, including 419 inherited files accounted for in the complete release manifest. 318 base-media files independently matched. |
| Isolated image readiness | Actual production image, no network, tmpfs-only synthetic config, synthetic provider keys, enabled live-shaped billing and exact four-plan public catalogue passed. No production data was mounted. |
| Cutover | Exact prior container/image, zero active games, healthy live billing, sufficient measured backup space, no media journal and verified private backup. The usual check/stop race is narrowed, not atomic. |
| Live browser | 8/8 actual production checks: public gallery/search/hover/click preview, mobile width, actual prices/disclosure, purchase login gate, verified reviewer login, existing fixture editor/four-answer preview, unchanged fixture bytes and logout. Zero page errors or forbidden writes. |
| Final production | Exact live revision/HTML/renderer, health, Google discovery, real live catalogue, OAuth metadata, rollback and backup verified; production/final-steady-state.json. |

The live editor used the existing dedicated reviewer fixture `KIoYcReC39-G6W4Om2FRg`
(Directory Review Quiz, five questions). No game was created, saved or changed.
Its before/after JSON hash is
`98883043783f22e73d28c92028a69b14059d754a077572dccea317cd8617a274`.
The final pricing, Google login and editor captures were visually inspected.
No physical-device or repeated real Google-provider roundtrip is claimed.
The unchanged provider/backend source and its prior live acceptance were reused.

Public renderer hashes:

- `renderer.mjs`: `0d67de63bae8144469d34dcac6d223c0bfbcceb3a09d942fb81546464f10f757` (2988927 bytes).
- `renderer.css`: `5ee36d622f23731c93e4bd04bc4417f5225c4237dc81c3876c2e449f316c931b` (474567 bytes).

## Corrected qualification attempts

The initial isolated helper omitted MCP activation and a synthetic email sender,
so startup correctly failed before cutover. After those settings were supplied,
its old sandbox assertion wrongly expected a publicly available catalogue;
sandbox catalogues are intentionally unpublished. The final check uses an
enabled live-shaped four-plan fixture, synthetic keys and disabled networking.
Both failed receipts are retained, and the immutable image/build proof was reused.

The first activation preflight also caught an old full-package assumption: it
looked for inherited files in the overlay staging directory. The task-owned
overlay operator verifies every staged file and the exact manifest-bound complete
image proof, retaining identity, backup, active-game, billing, Google, private-data
and rollback guards. The original failed preflight log and both operators are
retained. Production stayed unchanged until the successful guarded cutover.

The first live-browser harness deliberately rejected ordinary `/api/auth/session`
calls and used the wrong logout route. Its seven successful read-only observations
and failed receipt remain in report.attempt1.json. The corrected final run allowed
ordinary native session handling, used `/api/auth/logout`, and passed all eight.

## Storage and rollback

Development artifact coalescing recovered 786,526,208 bytes while preserving every
path, unique artifact and receipt. Production reclaimed only the 487-file,
never-activated `5595e54/web` duplicate after its exact retained archive and all
file hashes were verified (199,929,856 bytes reclaimed). No broad cleanup ran.

The new private backup remains solely on production at
`/home/ubuntu/tadazz-ux-release-20261130-50f6c8debefb/production-data-private.tar.gz`, mode 0600,
SHA256 `95b5e779f4f941dc5cef6960c04552c7d1cfb9f64ddaa3f918d762047315b833`. Its tar inventory passed before
replacement and its hash was verified again afterwards. It is not in Git or this
evidence export. Do not restore it over later customer writes without a new
reconciliation. The rollback container remains stopped and usable.

Production free space after the retained new backup was 123,248,640
bytes. This is a real capacity constraint for the next release/upload; fresh
measured admission is required. It did not prevent this completed release's
backup, qualification or live checks.

The sanitized production evidence archive was transferred byte-for-byte with
SHA256 `59dbe13c64b0a38ff1070b361fbfaeea9770785ef0766a545832c81afc441752`.
It contains receipts/operators only, never the private backup or credentials.

Asana: https://app.asana.com/1/1219597879016953/project/1219846276680200/task/1220973875304010
Local coordinator: `C:\Users\DAVID\Code\tadazz-ux-release-handoff-20261130`.
