# Live public-connector acceptance — 2026-11-29/30

## Result

The deployed release `927bc4db3af222a8330a0cb590c1dbfd00720ee3` was exercised
through the real Tadazz password and OAuth consent UI, S256 PKCE, confidential
client authentication, the MCP SDK, and an isolated local SDK AppBridge host.

**All 25 discovered tools were exercised: 24 returned success; the optional
legacy `preview_game` returned its documented `PREVIEW_UNAVAILABLE` error.**
The supported `preview_show` V3 renderer succeeded and produced three settled,
visually inspected 1440×1120 PNG app-response captures. This is not a 25/25
positive-success claim and does not establish ChatGPT/Claude model behavior.

The exact per-tool mapping and projected receipts are in
`evidence/20261129/tool-coverage.json` and
`evidence/20261129/acceptance-projection.json`. Raw private artifacts stay in the
owner's submission directory; the projections contain no bearer URLs, transfer
tickets, credentials, native database records or raw authentication envelopes.

## Original save and later draft state

Exactly one original five-question draft and one private native game were
created for the reviewer. The original sequence was draft revision 1, a title
edit at revision 2, and undo to revision 3. The one `save_game` succeeded for
revision 3 and created native game revision 1.

The first runner incorrectly compared those independently versioned fields and
reported `SAVE_RECEIPT_INVALID` after the successful tool call. That historical
failed receipt is retained. A tenant-scoped, read-only projection of the durable
save record established the saved outcome; native account API readback verified
the original title and all five questions. No create/save write was replayed.

The settled screenshots were captured while the draft was still revision 3.
Subsequent uncovered-tool tests paraphrased one question with `apply_game_edit`
(revision 4) and immediately restored the exact original authored document with
`update_game_draft` (revision 5). The restored document SHA256 is
`67a1086d749e9a1f7ab2d916ebccb196a1bdce713167919197bc1951421f1268`.
It was not saved again. The original native game remains revision 1; its final
readback SHA256 is
`98883043783f22e73d28c92028a69b14059d754a077572dccea317cd8617a274`.

The corrected runner distinguishes returned draft `revision` from native
`savedRevision`. The portable packages' P5 case and workflow instructions were
corrected on public commit `549f7adf9d861533c91bf8fd839ec6d3ab236541`.

## Additional tool evidence

The capability response enabled installer, runtime, upload, build, preview,
install and export, with no disabled-feature reasons. The reviewer package list
was initially empty. Asset lookup succeeded. The original draft's JSON export
was downloaded and verified against its returned byte count and SHA256.

An original synthetic package was uploaded using bounded chunks, validated,
built to preview-ready revision 2, previewed through the tool, and exported with
matching download bytes/digest. Only its theme was selected for installation;
the installation returned zero created native games. The native package preview
route returned HTTP 200; that navigation alone is not a visual acceptance of
every package UI state.

A second original, uninstalled fixture was required to test deletion because
`delete_package_draft` refuses installed/building packages. Its first upload
attempt hit the normal request limit before creation. One continuation reused
the exact rejected begin-upload idempotency key after more than 150 seconds,
uploaded the fixture and deleted it successfully. No limit, capability or rights
check was changed. No customer account, paid entitlement, purchase, email, live
room or real vote was involved.

The final continuation confirmed draft revision 5 still contained the exact
original document and the original native game was unchanged. OAuth revocation
and native logout returned HTTP 200 for every completed acceptance session.

## Legacy preview disposition

This is an intentional optional interface boundary:

- `native-host/production-entry.ts` supplies `fullShowPreviewV3` and
  `fullShowUiResourceV3`. Its production capability object supplies authoring,
  catalog and export policy, not an accepted V1 preview adapter.
- `server/preview.ts` returns `PREVIEW_UNAVAILABLE` when `deps.preview` is
  absent. `server/PREVIEW_CANDIDATE_V2.md` explicitly retains that legacy error.
- Current `preview_game` metadata says it works only when the accepted shared
  renderer exists. `preview_show` metadata identifies the installed full-show
  widget and its versioned demo context.
- Both public workflow skills explicitly use `preview_show` and require an
  honest unavailability explanation when a host cannot render the UI.

The live V3 success is not relabeled as a V1 success. No runtime alias, schema
change, permissive fallback or additional release is warranted by this result.
Disclose the legacy limitation to reviewers. If a platform later requires every
advertised tool to have a positive result, that is a separate compatibility
decision requiring an accepted V1 implementation or a deliberately qualified
public-tool surface change.

## Screenshots and recording provenance

The three committed PNGs are byte-for-byte copies of actual server responses:
question, answer-card and voting phases of the first original question at draft
revision 3. Their raw capture filenames used misleading ordinal question labels;
`screenshots.json` preserves the source-to-phase mapping and hashes. None is a
generated UI or an image of a ChatGPT/Claude conversation. Captions and suggested
host prompts are separate in `SCREENSHOT-CAPTIONS.md`.

The raw WebM files are local AppBridge recordings and remain playback-unverified.
No hosted walkthrough URL or intended-AI-host video has been fabricated.

## Publisher readiness and remaining gates

The public distribution repository and both validated pre-review ZIPs are
complete. Anonymous support, integrations, privacy and terms pages passed on
production. The Claude confidential client is live; the existing private client
and private plugin remain preserved.

The sole native Codex portal worker observed both official publisher portals
redirecting to sign-in. It retained the tabs and requested the owner's login and
publisher account/organization selection. No draft IDs, successful submissions,
approval or public listing has been observed.

After that handoff: verify publisher identity/domain, obtain the actual OpenAI
callback and token-authentication method, register its distinct public client
through the release owner, run the packaged intended-host cases, record/play
back/host the genuine OpenAI walkthrough, and complete only truthful portal
declarations. The Claude all-tools statement can cite this SDK evidence with its
24-success/one-supported-denial distinction; actual Claude conversation behavior
remains untested. Re-capture in the intended host if the portal requires it.

OpenAI `publication.countries` is optional. Omission preserves existing portal
targeting; an empty array removes restrictions. Inspect the imported targeting
and preserve an existing owner choice. Missing countries in the ZIP is not an
inherent blocker and no legal/country choice has been invented.

## Official requirements

- https://developers.openai.com/plugins/deploy/submission
- https://developers.openai.com/plugins/build/auth
- https://claude.com/docs/connectors/building/submission
- https://claude.com/docs/connectors/building/authentication
- https://claude.com/docs/plugins/build

The evidence above is direct production observation; the links document platform
submission requirements and do not constitute platform approval.
