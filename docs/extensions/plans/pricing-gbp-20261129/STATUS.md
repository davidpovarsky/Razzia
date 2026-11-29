# Pricing page correction

The owner requested implementation of the latest pricing email: prominent
participant counts, prominent GBP prices, small one-time licence text, and no
games-per-purchase or telephone-minute rows. Apply to the public pricing page.

Source base: 21f5a74d8bb8f61762340704c3debee2ae2a3d56; application in production
76f90e31d301adc0e1d0e42bfbf7f29f849342f9. Keep account checkout amounts, provider
credentials, legacy access, existing data and telephone gateway unchanged.

Creem currently charges these products in USD. GBP figures are indicative, using
the same BOI reference rate used for the catalog (27 November 2026). State the
USD checkout currency beside the purchase link. A native GBP offer takes
precedence if the catalog supplies one. Do not label USD products as GBP charges.

Validation: focused currency/display and existing locale checks, scoped lint and
format checks, built-page desktop and narrow browser inspection, then web artifact
overlay on the exact current image with a retained rollback container.

Candidate verification: 19 tests passed (2 display-price cases, 17 locale cases).
Scoped formatting/lint and the site build passed. The browser showed 20 / 50 /
100 / 250 participant headings, GBP 45.81 / 63.62 / 81.43 / 127.23, and the small
licence label. Games and phone-minute rows were absent. At 390px the page used
one column and had no horizontal overflow; the temporary viewport was reset.
The disclosed GBP figures are reference conversions of the actual USD catalog.

Deployed and browser-verified on 29 November 2026 at 16:45 UTC. Source revision:
55358bd89a8792deaf70866d1bab1eb63adc8c5d. Image:
sha256:ffbfc99b9197178e7eca8075022d18f4c68f40bcf21d119aa8e25c51a3966230.
Public HTML SHA256: 1ed9c4a85a75370b64f07bf8da242d8b8165ce8d7397415cb856903b75f29d94.
Server, MCP widget/manifest and nginx bytes were independently compared with the
prior running image and matched. Live billing config and catalog, environment,
mounts, host configuration, 391 private payload files and phone gateway were
unchanged. The public page showed all four GBP cards and the USD checkout notice.

Rollback container: tadazz-pre-pricing-55358bd89a87. A fresh private full data
backup and operator receipt remain under /home/ubuntu/tadazz-pricing-gbp-55358bd89a87/
on the production host. No active rooms were observed at cutover. No payment,
product, key or bank-setting mutation was part of this correction.

Colour follow-up: use the existing --tds-action token for price text only.
The live purchase CTA resolved to #e7ff37 / rgb(231, 255, 55), and the built
candidate's four GBP prices resolved to that identical value. Scoped format/lint
and site build passed; browser screenshot checked. The previously accepted 19
display/locale tests remain applicable; no pricing logic or locale changed.
An older full backup was archived byte-for-byte to the owner's private vault
with its SHA256 verified, while retaining the newer production backup, to make
room for a fresh backup at this cutover.

Accent deployed and verified on 29 November 2026 at 18:10 UTC. Application source:
609592c9b9c17a68011d258a1f86e93d66117e8f. Image:
sha256:98c0326ee702bbcee8ba1a970d8419f5aefb2aa93962c7b02162a43bf737974c.
All four production prices resolved to rgb(231, 255, 55) in the browser.
Billing, environment, mounts, 391 private payload files and gateway remained
unchanged. Fresh private backup: /home/ubuntu/tadazz-pricing-gbp-609592c9b9c1/.
Rollback container: tadazz-pre-pricing-609592c9b9c1.
