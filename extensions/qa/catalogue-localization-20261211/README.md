# Native catalogue recovery and Hebrew visual acceptance

## Product source

The reviewed final product source is **65429602a83724df4361f3ac6fc9334e636c04f1**, on branch `design/tadazz-catalogue-localization-20261211-a98c060f`. Its three isolated product commits are:

| Commit | Change |
| --- | --- |
| `dc29a71e75a403bcb99428e37c261ed77b3ad20c` | Give the actual shared ReadyMadeGames gallery its active i18n direction; translate the existing Crown/Mystery descriptions into Hebrew. |
| `832891246513422f8e790b23baa7e0046c5a8d4a` | Isolate the existing numeric duration interpolation with reviewable escaped Unicode LRI/PDI in the Hebrew locale, preserving12–18 rather than reversing it under RTL. The existing card and product-page callers share this locale key. |
| `65429602a83724df4361f3ac6fc9334e636c04f1` | Translate the current48-question Family Mix-Up description without changing its meaning or count. |

These commits preserve catalogue IDs, approved artwork, game content, original title artwork and English copy. This QA-only commit follows them and does not alter product behavior. Root separately cherry-picks the product deltas for engineering integration; source SHAs here remain the exact captured versions.

## What was checked

The browser rendered the actual MarketingSite, ReadyMadeGames, GameCard, Cover, native query/router/i18n and production ShadowRoot styles. The real web index.css and native.css were compiled through the retained Tailwind/Oxide bridge. Static files were loaded from exact Git commits using the actual Vite asset mapping. Every fixture, source input, bundle and requested asset is hash recorded.

| Native observation | Exact captured source | Result |
| --- | --- | --- |
| All / General before restoration | `2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7` in pass06 | 11 / 2 actual cards. |
| All / General after original-family admission | `054bdf3f35281017ed473fb7888962f91040c704` in pass06 | 13 / 4 actual cards; Crown and Mystery original posters decoded. |
| English control and full All view | `dc29a71e75a403bcb99428e37c261ed77b3ad20c` in pass07 | 13 / 4 actual cards; original layout and English text retained. |
| Final Hebrew General,1024x768 and390x844 | `65429602a83724df4361f3ac6fc9334e636c04f1` in pass08 | Four cards, correct RTL, translated current descriptions, no horizontal overflow, original native posters and action IDs. |
| Final numeric range positions | Same final source | DOM range rectangles and personal screenshot review agree:5–8,12–18 and50–65 remain in numeric order on both viewport sizes. |

Final pass08 was deliberately focused:2 scenarios /5 PNGs, zero runtime/asset/selector findings,15.124 seconds,838,959,104 bytes peak owned RSS, and no remaining owned processes. The final compile used3,052 inputs,4.754 seconds and638,939,136 bytes peak. The final CSS SHA256 is identical to the preceding catalogue candidates; no stylesheet or artwork was replaced. English was checked in pass07 and not repeated for the two subsequent Hebrew-only string changes. All13 was likewise recorded on dc29; the final catalogue/cover/filter sources are byte-identical to that version and the final General4 interaction was rechecked.

## Personally opened before and after

| Screenshot | Source and purpose |
| --- | --- |
| [Before: Hebrew iPad](screenshots/01-before-054-ipad-he.png) | Exact054, visible LTR order and untranslated descriptions. |
| [After: Hebrew iPad](screenshots/02-after-654-ipad-he.png) | Exact654, corrected native gallery and all four General cards. |
| [Before: Crown phone](screenshots/03-before-054-crown-phone-he.png) | Exact054 native card, unchanged approved image. |
| [After: Crown phone](screenshots/04-after-654-crown-phone-he.png) | Exact654, Hebrew text, readable actions and correct12–18 range. |
| [After: Mystery phone](screenshots/05-after-654-mystery-phone-he.png) | Exact654 original Mystery image and Hebrew content. |
| [After: Family phone](screenshots/06-after-654-family-phone-he.png) | Exact654, translated48-question description and50–65 range. |
| [After: complete phone General page](screenshots/07-after-654-general-phone-he.png) | Exact654 at390px, all four native cards and actual surrounding site. |
| [English All13 control](screenshots/08-dc29-all13-desktop-en-control.png) | Explicitly labelled dc29, before the two final Hebrew-only changes. |

All eight images above were opened for personal visual review. No overlap, clipping, missing cover or unreadable action was observed in these selected catalogue cases. The earlier real range-order defect was fixed before this visual conclusion. Approved image artwork and branded English titles remain as authored; this wave does not translate text baked into approved imagery.

## Preserved QA findings and boundaries

The raw pass07 report is retained unchanged. Its first description assertion read700 characters of card.textContent, which contained the native inline CSS before visible card text. This caused four false localization findings. `pass-07-assertion-review.json` resolves them from the already-recorded actual .catalogue-card-description values and personally opened screenshots. The final runner checks the dedicated visible description node, and the necessary range/Family follow-up passed that corrected check. The genuine numeric-direction defect discovered visually is separate from this QA selector error.

Pass06 element-wide gallery images allowed the fixed header to obscure the top edge while taking a tall element screenshot. This was a capture-framing issue. The curated full-page images use the actual page from scroll-top, with no DOM/style alteration or invented renderer.

Catalogue records and artwork are actual source data. The common local entry's account fixture was set to guest, and no account/game fixture read occurred. Remote and non-GET requests were denied; no use/install action was clicked. This qualifies native source rendering, not live production, private accounts, physical iPad/Safari, independent Quality acceptance, deployment or customer-game editing.

Complete retained evidence and exact harness source:

`/mnt/development/projects/tadazz-design-home-recents-browser-a98c060f`

- pass06: production2fa versus restored054 membership and originals.
- pass07:054 versus dc29, English control, actual RTL/translation review and preserved selector diagnostic.
- pass08: final654 focused Hebrew range/description acceptance.
- pass08-build: exact sealed final bundle and full input/Tailwind manifests.
- harness-catalogue-v3: exact final build/capture/controller; same real MarketingSite entry under harness-v1.

Each run requires at least3GiB available memory, caps its own processes at1GiB RSS/150seconds/80MiB output, and stops only its own PID identities. Compiler and Chromium were run in separate processes to stay within those budgets. No dependency install or repeated unit suite was needed. Engineering owns final merge/deployment; Quality owns independent acceptance.
