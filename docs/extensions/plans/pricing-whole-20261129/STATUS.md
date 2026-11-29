# Whole-pound price display

Owner requested clean integer prices on the latest deployed version. Inspected
production source 9adeb40ff2c54653d41aa0aa0edae92891e48b98, image
sha256:932061a9a258a6a65cb36586cd49751b95d82b4f541b441efaee53acc20fa628.
The previous lime-accent branch is superseded as a source base. Preserve the new
media deletion implementation and the compact currency notes from 9adeb40.

Product diff: two Intl.NumberFormat options in Pricing.tsx. GBP reference prices
display as £46 / £64 / £81 / £127. Actual checkout prices remain USD amounts.
No layout, currency conversion, locale, credential or server change is required.

Scoped format/lint, site build and 19 display/locale tests passed. The formatter
was extracted from the actual component and executed for all four prices and nine
locales; the compiled bundle also contains zero minimum/maximum fraction digits.
CUA could not initialise because its kernel assets could not be written; browser
validation is not claimed. The web operator accepts a narrowly identified
formatter-only qualification for this source base with exact expected prices.

Preview verification reproduced the accepted renderer files/resources/toolchain;
the strict metadata check differed only in Pricing.tsx's source-inventory hash.
Keep the existing committed native manifest and preserve the existing server,
MCP and native renderer artifact bytes in the web-only release.

Deployed source 1ecd913f0dc33476ba84da92476bf38729ede77e on the exact inspected
9adeb40 image, with zero active rooms observed. New image:
sha256:b136b7d54802176fabe0f4652e7723ecdc38e56bc2e699c72bc3e71dd27f3625.
Public HTML and MarketingSite bundle hashes matched the qualified artifact;
the served bundle contains minimumFractionDigits:0 and maximumFractionDigits:0.
All six retained server/MCP/nginx/native-renderer file fingerprints matched.
Billing, environment, mounts, 391 private payload files and phone gateway remained
unchanged. Private backup and receipts: /home/ubuntu/tadazz-pricing-gbp-1ecd913f0dc3/.
Rollback container: tadazz-pre-pricing-1ecd913f0dc3. Browser validation remains
unavailable and is not claimed.
