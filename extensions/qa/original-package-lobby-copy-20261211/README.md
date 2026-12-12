# Original-package Hebrew lobby counts

The Number Quest 1.2, Time Travellers 1.0 and Staff Party 1.0 lobby previously used the singular Hebrew status for every public player count. Product commit 7702986e75bfe17f1de941a9aa704be7758e319d shows **0 מחוברים**, **1 מחובר** and **5 מחוברים**. Individual player accessibility status stays singular; English, French and all existing translations retain their original copy. Hebrew locale variants he, he-IL, he_IL and HE use the same rule.

This is a narrow three-package copy change: messages, the existing public counter call, and the manifest entry/message hashes. Original artwork, font, colors, layout, QR code, join data, animations and package version are unchanged. The direct parent is the frozen PR43 evidence head eb75b159. The earlier original-package gallery remains at ../original-packages-native-20261211/README.md; its Hebrew iPad lobby provides the original singular-count reference, not a matching-phone pixel baseline.

## Actual native result

All three packages were packed with the official authoring tool and compiled by the existing guarded package worker. The 42 SDK/compiler source pins were checked. Canonical output CSS and assets are byte-identical to each correct earlier baseline; JavaScript changes implement the count label. Runtime bundles are bound by SHA256 and the real sandbox CSP/handshake was retained.

- Canonical compile: three packages, 22.221 seconds, 314,171,392 bytes peak combined owned memory, all parent/child workers closed.
- Host bridge: 245 source inputs, 1.055 seconds, 154,193,920 bytes peak; actual ThemeSandboxHost and sandboxDocument.
- Browser: nine Hebrew phone cases at 390 × 844 for counts 0, 1 and 5; 9.345 seconds, 757,534,720 bytes peak, fifteen PNGs, zero errors, blocked requests or findings.
- Both actual ports (45430 and 33509) refused connections after closure. No owned process remained.
- The actual imported TypeScript message modules were checked for six locales and three counts; individual player status was preserved.

Nine representative images covering every case were opened and visually reviewed. Six additional initial/intermediate images for the five-player scrolling path are retained unchanged but are not added to the explicit visual-review count. Normal wheel input reached the last player and footer. No artwork or screenshot was generated, resized or edited.

## Viewed cases


### number-quest

- [0 connected players](evidence/number-quest-he-phone-lobby-0.png)
- [1 connected players](evidence/number-quest-he-phone-lobby-1.png)
- [5 connected players](evidence/number-quest-he-phone-lobby-5-document-scrolled.png)

### time-travellers

- [0 connected players](evidence/time-travellers-he-phone-lobby-0.png)
- [1 connected players](evidence/time-travellers-he-phone-lobby-1.png)
- [5 connected players](evidence/time-travellers-he-phone-lobby-5-document-scrolled.png)

### staff-party

- [0 connected players](evidence/staff-party-he-phone-lobby-0.png)
- [1 connected players](evidence/staff-party-he-phone-lobby-1.png)
- [5 connected players](evidence/staff-party-he-phone-lobby-5-document-scrolled.png)

## Reproduction and limits

The committed runner is the exact bounded historical runner; paths and receipts locate the original compiler/runtime outputs on the development host. Use a new output directory and coordinate the serial browser lane before reproduction. The initial module smoke command had an argument-index error before importing any module; the corrected successful module result is retained. It was a harness invocation error and no product behavior was changed for it.

This is source-bound native rendering with synthetic data. It does not complete private package installation, selection, saving/reopening, real customer sessions, WebKit/physical Safari, publication or production verification. Staff Party still has its separately recorded unfinished authoring content and must not be published as a complete game on the strength of this copy fix. Engineering owns final composition and deployment; independent Quality acceptance remains required.

## Final formatting normalization

The final product source is 1a25e2585a5a4a2d6315305bb904c9b8e9657683. Project Prettier found four pre-existing formatting hunks in the Time Travellers entry; these were normalized and its manifest hash refreshed. All nine changed product files now pass the unchanged project formatter configuration. A fresh official guarded Time compilation took 6.12 seconds, peak combined memory 272,048,128 bytes, and closed all workers. Its complete native bundle is byte-identical to the captured7702986e bundle; JavaScript, CSS and assets all match. The other two package directories are unchanged. format-equivalence.json records the hashes. Original native screenshots and source receipts stay immutable; no duplicate browser run is claimed.
