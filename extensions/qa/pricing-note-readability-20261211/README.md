# Pricing licence-note readability

## Problem and product change

The live Hebrew desktop pricing page renders licence validity and participant-policy explanations at12px with18px line height. The main prices are prominent, while these decision details are small. Product commit [9ec8270d](https://github.com/davidpovarsky/Razzia/commit/9ec8270d0a1adf976e36710b1733f8580e446560) gives those notes the platform's existing body typography and1.5 line height.

Only Pricing.tsx adds a page scope class and marketing-layout.css adds its scoped rule. The underlying body token is1rem, so16px/24px is expected when the document root is16px. That is a source-derived expectation, not an after-render measurement. Prices, plan data, billing, locale formatting, copy, fonts and colors are byte-preserved.

## Review and evidence

The two exact inverse substitutions reproduce the073 parent files. Independent source review found no concrete scope/token/RTL blocker; the unchanged receipt is included. The observed c6 and eaa Engineering commits both match the parent Pricing/layout bytes. Apply the minimal two-file delta into the current composition and preserve its other changes.

[Three original public desktop observations](https://chatgpt.com/library?file_id=libfile_fde3_f-675d10beb84c8191bac1e208f72f6b66_d52b211aea588191a4774fdc87e8f421&account_id=personal) include the before-pricing JPEG and source-unbound login/signup observations. EVIDENCE.json records the exact pricing image hash and the separate image/DOM dimensions. No image was edited.

## Acceptance still required

No candidate build or screenshot has run. The in-flight Public4 source is exact073 and is a before observation for this change. Reuse its real Pricing renderer, public catalog snapshot and agreed locale/viewport cases after exact source composition. Open all new originals, check complete policy text and wrapping, inspect spacing and prices, and preserve original reports. Do not treat this source review as visual, payment, account, physical iPad or production acceptance.

The separate Home clipping fix4d79 remains independent and must survive composition. No global note or show-theme style was changed.
