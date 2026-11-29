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
