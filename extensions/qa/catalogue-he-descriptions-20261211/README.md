# Hebrew catalogue descriptions

## Result

Product commit 2916e13b0806be5529a07df7361c99fcfaa65683 adds five missing Hebrew translation keys to extensions/src/site/locales/he.json. Its direct parent is the observed Engineering working commit eaa842ab4e660565feef2b9d195eb861681d597f; this does not identify the revision deployed in the public screenshots.

The existing card renders t(game.desc) through the tadazzSite namespace with literal key handling. The five English keys are absent in the checked Engineering compositions and the delivered chooser/package-label waves. Adding the resource entries repairs that existing translation path.

## Exact scope

| Card | Added Hebrew description |
| --- | --- |
| The Big12 | זיכרונות ילדות, דברים אהובים וכיף לכבוד היום המיוחד שלה. |
| Family MixUp | 48 שאלות בשישה סבבים, עובדות מפתיעות, סקרים משפחתיים מצחיקים ואתגרים חזותיים מקוריים. |
| Number Quest | אתגרי מתמטיקה, חשבון בעל פה וחידות מספרים. |
| Time Travellers | גלו את ההיסטוריה דרך אנשים מרתקים, תגליות ואירועים. |
| Around the World | גלו מדינות, ערים, אתרים מפורסמים ותרבויות. |

All 575 previous Hebrew entries are unchanged. The English key strings, approved English brand titles, catalogue IDs/order, art, other locales and card renderer are unchanged. Duration-range direction is a separate investigation.

## Evidence and checks

EVIDENCE.json records the exact before/after file hashes, five-key membership checks, translation call-site hashes and the public observation reference. SOURCE.diff is the actual one-file product diff. JSON parsing and git diff --check pass; removing the five added lines reproduces the parent file byte-for-byte. Root and Goldy independently reviewed the exact five-key scope and wording.

Root and the independent visual reviewer observed the five English descriptions in the Hebrew public store. The original Hebrew full-page capture is dated 11 December 2026, 17:42:56 UTC; its source revision is unbound. The English captures are from 17:41:58–17:42:30 UTC. These originals are baseline observations, not an after-test of this source.

## Acceptance still required

No Node, formatter, typecheck, test suite, build or browser was run for this source-only change. After integration, inspect the actual Hebrew store and confirm all five descriptions are Hebrew and fit their existing cards. Check English as the unchanged control. There is no after screenshot or rendering PASS in this packet.

Apply the narrow five-line locale addition rather than replacing another branch's entire locale JSON. This preserves unrelated later locale work.

## Frozen independent peer review

[INDEPENDENT_REVIEW.json](INDEPENDENT_REVIEW.json) is an exact copy of the completed source and wording review. SHA-256: 9c6ec80cf37f71326e56e0dd25cafb585e3fe39aed1959aa420069ef4127d5a4. It preserves the source-only status and does not claim candidate rendering acceptance.
