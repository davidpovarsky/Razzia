# Great Guess-off — public ending before evidence

Two original desktop JPEGs captured and opened on 11 December 2026 through the ordinary public UI. This gallery supplies actual Great Guess-off evidence for the generic winner-name halo. It is **before evidence, with the production revision unbound**.

## Reproduce the public navigation

Open [Tadazz](https://tadazz.com/), choose the visible Games control, and choose Preview on the Great Guess-off card. The resulting URL was [Great Guess-off Preview](https://tadazz.com/?view=preview&game=great-guessoff). Use Pause and the visible stage slider to inspect stage 19 of 19 (ending), then stage 18 of 19 (final scores). No login, account mutation, customer-data write, purchase or local application runtime was used.

The page was Hebrew/RTL. The observed cloud Chrome DOM viewport was **1363 × 936, DPR 1**. Each original JPEG is **1348 × 926**; image dimensions are intentionally recorded separately. No resize, image resampling or crop was applied.

## Original images

| Image | UTC capture | Original dimensions | Bytes | SHA256 |
|---|---|---:|---:|---|
| Winner / ending, stage 19 | 15:17:50.153 | 1348 × 926 | 73,155 | `83fcf2c19b13b49711e9930abafdca12ded240b603b4d36ffd7c693cf5798381` |
| Final ranking, stage 18 | 15:18:22.186 | 1348 × 926 | 115,741 | `8f2365873d096656a1da53fe02f5ead883042e99a45565194282ca940b8a0318` |

![Actual public winner / ending](tadazz-great-guessoff-public-winner-20261211.jpg)

A diffuse lime halo is visible around the live winner name. The name remains readable, and the heading, name and score do not overlap in this still. The logo's artwork glow is separate.

![Actual public final ranking](tadazz-great-guessoff-public-ranking-20261211.jpg)

All four visible rows fit and their names, ranks and scores are readable without clipping or overlap. This qualifies only these visible rows in this paused desktop still.

## Exact shadow association

A separate read-only DOM style observation at 15:18:44.769 UTC, after returning to the same paused ending, recorded:

```css
.tz-win-name {
  color: rgb(239, 255, 66);
  text-shadow: rgba(234, 255, 87, 0.333) 0px 0px 28px;
}
```

The matching historical declaration is `0 0 28px #eaff5755` in `extensions/src/presentation/tadazz-show/tadazz-motion-kit.css`. [Generic fix 6a494f0f0b7df53111bb7232f8d0fcc755e288e6](https://github.com/davidpovarsky/Razzia/commit/6a494f0f0b7df53111bb7232f8d0fcc755e288e6) changes that declaration to `text-shadow:none`.

The complete file at Engineering commit `bcc24fd36958f718be8a45f7508b6d2d4f3d128b` equals the fixed 6a file: **14,106 bytes**, SHA256 `84aaba347faf3c5f19fae670e011f54f39d5fc5c9df899b6342cd105d2ec76f4`. The parent-of-6a file is 14,120 bytes, SHA256 `2ddc7a17179f7d353a8440f9e6745d4a52f20de57edf9cdd0e7e6182c5298fa8`.

This is **not evidence of a new bcc24 source regression** and calls for no duplicate patch. The separate 736ec190 35px/90px overrides are not the exact observed declaration. The original observation receipt retains its initial `proposedFixReference: 736ec190` and explicit mapping limitation unchanged; this README records the subsequent exact source association.

## Receipt, review and limits

[tadazz-great-guessoff-public-ending-20261211-evidence.json](tadazz-great-guessoff-public-ending-20261211-evidence.json) is preserved byte for byte: **4,414 bytes**, SHA256 `d64ee2c56b2ebf74c2b27fc429580bcee188c72b7ec6a01f9ed63edd52fb811b`.

Both **2/2 original images were personally opened** by the delegated Design reviewer and subsequently by Root. These two stages are not a whole-game or whole-platform coverage denominator. No after-fix, phone/tablet, motion smoothness, audio, live-game persistence or authenticated Editor acceptance is claimed.

The evidence branch's Git parent `f5b48d5d12b765e2fafe75d433ae041784649971` is a storage base only, not the observed public revision. This commit adds only this QA gallery and changes no product source.

Reviewer: `/root/goldy_requirements`; recovery conversation: `conv-a98c060f78bc45e493ccdc3459195418`.
