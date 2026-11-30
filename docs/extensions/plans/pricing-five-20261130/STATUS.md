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

Deployment: pending guarded web overlay. Preserve environment, mounts, billing,
phone gateway, private payloads and exact native renderer bytes. Use the
retained complete private backup plus a verified stopped-service delta because
a duplicate full backup cannot fit the measured production disk. Retain the
previous container for rollback; do not automatically restore private data.
