# Admin customer game insights

The Customers detail page now queries `GET /api/activity/customers/:id/games` with the explicit owner tenant, subject, existing activity filters and a bounded cursor. The route inherits Activity Intelligence authorization, no-store, rate limits and audited reads. The event aggregation uses only scoped quiz IDs in retained activity, isolates direct accounts from managed clients, and does not treat preview rooms as live games.

- Saved title, design/theme ID, question count, question-type counts and scene count are current content metadata read under the verified tenant scope. A managed-client game must still be assigned to that same client and owner for current content metadata to be returned. No stored game is edited.
- For catalogue origin, use the server-confirmed catalogue installation event, or the matching existing owner-scoped gallery receipt. Never infer a title or template from a similar theme or name. Deleted games, superseded/missing receipts or noncatalogue games may be unknown.
- Created/saved activity and distinct preview/live rooms apply to the selected time period. Finished live rooms use the natural game-finished reason code, not merely closure. Multiple runs of one room are counted as one distinct room. Current saved counts must not be presented as a historical revision.
- The highest recorded editor item count is historical evidence, not necessarily the count of questions. No question text, answers, media, notes or roster is returned or added to telemetry. New catalogue events contain only a bounded catalogue identifier. Current content metadata is not included in CSV exports or persisted analytics.
- Reuse the existing actor-class/environment filters to exclude staff, developers and automated tests. Country remains the existing approximate recorded country, not identity evidence.

Deployment requires standard isolated build and QA, authorized production access, verified backup/rollback and protection of active games. Update privacy notice documentation for the newly exposed admin read-time game metadata as part of release review.

## Verification, 19 December 2026

Isolated feature worktree based on the observed deployed revision 2e6e142ee7ff95fff6883308be492b84f359bd21. Original dirty worktrees unchanged. Targeted tests: 48 common/socket plus 19 extension tests passed. Socket and web TypeScript checks passed. Broader existing activity store and public catalogue checks had 16/17 and 8/9 passing respectively; failures were Windows POSIX file mode and directory fsync behavior. The Windows Node 22.17 tests used a temporary test-only Promise.try compatibility shim. No production changes; Linux build, browser acceptance, production backup/drain/rollback and release verification remain required. Frozen dependency installation passed policy verification but reported an unapproved optional build script; that script was not approved or run.
