# Recent branches — verified site release, 1 December 2026

The verified site changes were merged and deployed to https://tadazz.com at **14:21 Asia/Hebron**. Runtime source: `95665562b094f327e6f9e83b9b271c3a7c91d629`; image: `sha256:237e53fae225f46865f4a274603938a1f41986e8f62c947c762c1bedc9479016`. Source is published on `codex/tadazz-site-release-20261201`. Subsequent commits on this branch are report-only.

## Included

Homepage gameshow animation; phone-first How it works and five FAQs shown on both home and help, including their existing sign-in/creation/library links; all nine site locales; removal of obsolete path/role editing limits from AGENTS.md. Latest deployed English copy `ad476a4` and readability `27acc92` were preserved. The two FAQ branches were reconciled: keep the approved latest text while restoring the required home FAQs and existing translations. Intermediate pricing/provider-selection references do not supersede the later fixed-GBP decision.

The branch audit covers recent local and origin refs from 26 November through 1 December, and the current Tadazz Asana project was consulted read-only. Earlier themes, media recovery, social login and approved UX are already included in the verified production ancestry.

## Actual acceptance

The production site build and actual web TypeScript configuration passed. Two compiled browser cases passed with no skipped/flaky/unexpected cases: all five animation phases and loop, reduced-motion pause, desktop/mobile layout, all nine localized control sets, all five FAQs and their links. Desktop/mobile captures were visually reviewed. Native host and MCP files were inherited byte for byte from the pinned live image; no native engine or billing code was changed in this release.

The complete image proof verified **1,640 public application files**. Qualification used synthetic credentials, no production data and no network; the existing enabled Creem catalogue, required authentication and exact native preview resources passed. The first isolated attempt lacked the package-installer feature flag and correctly failed its protected-route check. The synthetic fixture was corrected to match production; assertions and product artifacts were unchanged. Both attempt receipts remain retained.

Guarded cutover observed zero active games, created and checked a complete private backup, retained rollback container `tadazz-pre-site-95665562b094`, and verified 474 private payload files unchanged. Environment, mounts, Google sign-in, Creem catalogue and phone gateway are unchanged. No real purchase/customer write occurred.

Post-deployment independent public verification passed at **14:22 Asia/Hebron**: exact public HTML, all **19 changed public assets**, Google discovery, unchanged USD catalogue, protected API authentication, actual homepage/FAQ rendering, reduced motion and desktop/mobile geometry. See live-verification.json and the two live captures.

## Work retained outside production

**Stripe GBP remains unqualified and inactive.** The newer £50/£70/£85/£130 offers are prepared, but the expanded original operator matrix still has **5 passing and 9 failing instances out of 14**, with no skipped/flaky cases. This release preserves existing Creem/USD checkout and its truthful indicative-GBP disclosure. The combined implementation, approved E2E initializer fixes, TypeScript compatibility and package projection corrections are preserved and published on [codex/tadazz-integrated-release-20261201](https://github.com/davidpovarsky/Razzia/tree/codex/tadazz-integrated-release-20261201/docs/extensions/reports/integration-20261201). No trusted operator-success status or live Stripe activation was fabricated.

**Studio next remains review-only**, per the current explicit Asana scope. Its source/recovery checkpoints d5a9a3d/7134c13 and existing uncommitted work were preserved; its incomplete integrated acceptance was not presented as production-ready. Historical intermediate or already-deployed branches were not blindly reapplied over newer work. Main and all unrelated dirty worktrees were preserved.

## Retention

The final public release/evidence package is 496,563 bytes, SHA256 `c44c46c02d800b422702a04a7eaaf11defc5bbf4dc89046bdf1843dae25603c0`. Windows, production and the encrypted Development Archive retain copies. Encrypted upload/readback and restoration to a new Windows path both verified the same SHA256. Destination: `dev_archive_crypt:builds/tadazz-site/95665562b094f327e6f9e83b9b271c3a7c91d629/site-public-final-95665562b094.tar.gz`. The initial attempt was rate-limited; the later immutable final-object transfer succeeded. No local source, private backup, cache or user data was deleted. The task-owned private QA Docker daemon was stopped after confirming zero running test containers; shared Docker/services were not changed.
