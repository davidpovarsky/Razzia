# Homepage recents: native browser review

## Exact source and result

The product candidate is **5e8b85d6cd9f2eac4f0a762faa9324e9cd1cf7d6**, following the restored recents wave **4a61320274a3c85f943dd0a645fba05f1541f42e** on baseline **2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7**. This evidence-only commit does not change the product candidate.

Actual browser review found a real Hebrew direction bug in the restored wave: the platform direction provider retained LTR inside the recents section even when the document was RTL. The product fix adds the active i18n direction directly to the native section. The final screenshots show the corrected card order, headings, dates and actions. English stays LTR.

Pass04 captured 13 cases / 20 PNGs with the production static-asset mapping corrected. Pass05 reused verified exact bundles and captured 7 focused cases / 11 PNGs after the direction correction. Both completed with zero browser, asset or request errors. The final run took 22.618 seconds, peaked at 884,760,576 owned RSS bytes, and left no owned processes. The separate final compilation took 10.368 seconds and peaked at 624,480,256 bytes. No dependencies were installed and no unit tests were repeated.

## Before and after

| Evidence | Exact source | Observation |
| --- | --- | --- |
| [Phone header before](screenshots/01-baseline-2fa-phone-he-header.png) | 2fa1fb9c | My Games is absent from the visible phone header. |
| [Phone header after](screenshots/02-candidate-5e-phone-he-header.png) | 5e8b85d6 | My Games and Join have visible, separate targets. |
| [Intermediate Hebrew iPad](screenshots/03-intermediate-4a-ipad-he-ltr-bug.png) | 4a613202 | Actual LTR bug before correction. This is not the production baseline. |
| [Corrected Hebrew iPad](screenshots/04-candidate-5e-ipad-he-rtl.png) | 5e8b85d6 | Three cards flow RTL, newest on the right. Long text and actions fit. |
| [English desktop long title](screenshots/05-candidate-5e-desktop-en-long-titles.png) | 5e8b85d6 | All three full native cards remain readable with aligned actions. |
| [Hebrew phone long title](screenshots/06-candidate-5e-phone-he-long-title.png) | 5e8b85d6 | Full title, metadata and edit/host targets fit in one column. |
| [English phone long title](screenshots/07-candidate-5e-phone-en-long-title.png) | 5e8b85d6 | The five-line title fits without hiding the actions. |

The reviewer personally opened all seven curated images. Additional final images personally opened in the complete evidence directory include the desktop Hebrew layout, account-B fixture, empty Hebrew phone and error Hebrew iPad. Capture scrolling was adjusted to anchor the section below the fixed header; the two iPad images therefore have different vertical framing, not different product spacing.

## Browser checks and limits

The runner mounted the actual MarketingSite, HomepageRecentGames, router, query client, GamePoster and SiteLink. It compiled the real web index.css and inline ShadowRoot native.css using the installed Tailwind compiler and Oxide scanner. The marketing logo and stage used the production mapping from /tadazz-design-reference/ to extensions/site-assets/. Other assets came from the selected source commit under packages/web/public/. Each bundle, source input and served asset is hash recorded.

The matrix used Chromium 156.0.8078.4 at desktop 1365x900, iPad-sized 1024x768 and phone 390x844 in English and Hebrew. Native source recency selected the newest three of four supplied QA records. Edit hrefs remained /manager/quizz/<id> and Host hrefs remained /studio/prepare?quiz=<id>. No destination was followed. Guest produced no account/game reads. A deterministic identity change replaced all displayed IDs with QA account-B IDs; the fixture logout removed the section. Empty, loader and error/retry states were exercised in the captured matrix; single-card and missing-poster variants were prepared but not run in this finite pass.

All records are synthetic, supplied only by the local QA entry. The read-only session alias contains no token or browser-storage mutation. Remote and non-GET requests were denied. These are source-rendering and identity-guard observations, not real authentication, account integration, save/reopen, physical iPad/Safari, billing, deployment or independent Quality acceptance. No customer data, catalogue record, backend or deployment was changed.

The existing marketing hero's Hebrew-page demo remains English and outside this recents change. Crown/Mystery thumbnails in this particular source snapshot are its existing quiz-scene preview assets; the later catalogue-cover restoration is qualified separately against its own candidate SHA.

## Complete retained evidence and reproduction

The full immutable run artifacts are under:

`/mnt/development/projects/tadazz-design-home-recents-browser-a98c060f`

- pass04: corrected mapping and full matrix on 4a613202, with exact2fa baseline.
- pass05-build: exact5e candidate compilation; real source input and Tailwind manifests.
- pass05: final focused browser run and all11 PNGs.
- harness-v1: actual fixture and deterministic session alias used for both sources.
- harness-v4: exact final build/capture/controller source. Compile and browser run separately to stay within1GiB owned RSS. The controller requires at least3GiB available memory and enforces150s/80MiB, then verifies no owned process remains.

`MANIFEST.json` binds the curated files, source-file hashes, compiled bundles, exact fixture and runner hashes, original evidence paths and resource receipts. The retained reports are copied without changing their original CAPTURED_AWAITING_VISUAL_REVIEW statuses; this document and the manifest record the subsequent personal visual review. Engineering owns final integration/deployment, and Quality owns independent acceptance.
