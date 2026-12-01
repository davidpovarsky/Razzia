# Tadazz nearest £5 prices — 30 November 2026

Owner: Codex chat 01a22d09-af12-7b43-b55f-79dc072ae9ff. Solo ownership.
Base: actual production f049b4fab46f3fc04e321fd1dff7f60117f1160c.
Branch: codex/tadazz-pricing-five-20261130.

Goldy's email thread 1a22cd184d354ee5 requests £45/£65/£80/£125 for
20/50/100/250 participants, with matching GBP charges. Indicative USD quotes
now round to the nearest £5. Real GBP offers remain exact, so the display
cannot silently round an authoritative charge to a different amount.

The original production key has no products:write scope. Following the owner's
explicit follow-up authorization, a separate live maintenance key was created
with products:read and products:write only. It is stored outside Git in a
restricted local directory; the application checkout key is unchanged.
Authenticated live /v1/catalog/validate rejected GBP for all four real product
IDs with HTTP 422 and: "currency must be one of the following values: EUR, USD".
This operation writes nothing. No product amounts or customer charges changed.
Matching GBP checkout remains BLOCKED by the provider's supported currencies.

Validation: three focused pricing tests PASSED; scoped Prettier and git diff
checks PASSED; production site build PASSED with /oauth and local source
verification. CUA browser acceptance showed all four corrected cards, the
existing USD checkout disclosure, and the same prices after reload. Untouched
backend, game renderer and other product evidence are reused from the pinned
production image. No purchase was performed. Initial test invocation used the
root config, which excludes extensions; corrected extensions config passed.
Initial build needed the existing third-party Vite link; corrected build passed.

Display release PASSED at 2026-11-30 15:37 UTC (17:37 Asia/Hebron).
Runtime revision: da7774cf85f49ff80c034182a94f4f9f7c6dd084.
Image: sha256:ac7d6223bf28f2246791f69ad48f067042676a67b3da44090e0008924e2ebaff.
Container: 0f56c2c21c3feb6114ee157585ba451060751263e855479cbc204f6845735d94.
Rollback: tadazz-pre-pricing-five-da7774cf85f4 (retained stopped).
Live browser verified all four corrected prices and the existing USD disclosure.
All 167 generated public files passed actual nginx HTTP byte/hash checks in an
isolated image before cutover; the deployed entry module also returned HTTP 200.
The overlay contains 25 changed files, 2,456,422 bytes. Six backend/native
fingerprints, environment, mounts, host configuration, billing, phone gateway
and 463 private payload files were unchanged. Zero active rooms were observed.

An initial attempt exposed safe tar extraction's umask-dependent directory mode
0700, so nginx returned 404 for existing files. The prior production container
was immediately restored. Public staging directories now explicitly use 0755
and files 0644; qualification reads every file as nginx and over actual HTTP.
A full-copy rebuild ran out of temporary Docker layer space without changing
production. The final overlay reuses unchanged files from the pinned base.
The invalid stopped task container/image were retired only after preserving
their startup log, exact release archive and reproduction evidence; 24,563,712
bytes were recovered. No customer data was deleted.

The stopped-service backup contains five changed files (69,067 compressed bytes)
plus the retained complete backup; a logical restore of the combined inventories
matches all 471 current files. Private backup contents remain only on production.
Do not automatically restore over later customer writes. Operator and sanitized
receipts are retained under /home/ubuntu/tadazz-pricing-five-da7774cf85f4/.

Overall: DISPLAY PASSED; MATCHING_GBP_CHECKOUT BLOCKED_EXTERNAL. Resolving the
latter requires a payment provider that accepts GBP; no silent currency or
provider switch, real purchase, email or Asana mutation was performed.
