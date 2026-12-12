# Native-modal privacy recovery — source qualification

The privacy card now lives inside the active native modal layer, including the public Preview ShadowRoot. Opening its policy details on a phone leaves the viewer header accessible. Ordinary Expand and Collapse actions work without forcing clicks or preselecting consent. Closing/reopening or navigating to the privacy page retains the same card and does not choose on the visitor’s behalf. A real Essential-only click or keyboard choice removes the card and returns focus to an enabled native viewer control.

## Deliverable and integration

| Item | Exact commit |
| --- | --- |
| Portal-only source, five files | `e4b70dc9181592c73f084015ab5f65cfab6bca2e` |
| Separate narrow mobile header clearance, one file | `3c31af155c07788ae338f04f1f3767e4115180cc` |
| Required frozen analytics dependency | `5d60faa76d877695cfb606aebda355eec807115b` |
| Local analytics composition, do not duplicate | `7f83c6a937f684ceb8e478372fac1d1a73778ed8` |

Apply the two portal/clearance commits to an integration that already includes the frozen analytics work. Do not cherry-pick the local dependency composition on top of Engineering’s existing analytics. The captured branch also includes the separately delivered Birthday public-runtime fixes. It is not an instruction to merge its whole ancestry.

`native-modal-layer.ts` and `ModalLayerPortal.tsx` reproduce the original reviewed helpers byte-for-byte from `5b199533`. `GameViewer.tsx` and `Dialog.tsx` register explicit portal hosts with cleanup. GameViewer’s current responsive/fixed native-host markers and measured chrome remain intact. ActivityPrivacy receives only the portal/focus and stable subscription wrappers. Reversing those portal edits recreates the exact frozen ActivityPrivacy SHA-256 `f427c2fd2327049a059be43f084f3bee251f034866a6a33f5ee928c80874d145`; navigation, consent, withdrawal and cancellation behavior from the current analytics work is retained. The 12-line `game-viewer/styles.ts` recovery from `98a15766` activates only for an open details card inside an actual modal portal on a narrow viewport.

## Actual acceptance

The source API is the existing `extensions/qa/site-fixture-server.ts`, running with fresh synthetic local state and no customer account. The frontend mounts the real MarketingSite, ActivityPrivacy, session implementation, fonts, Tailwind, query/router and locales. The real public preview endpoint supplies metadata; the original loader fetches and verifies the canonical native runtime. No consent preference, token or session was injected, and no customer/provider request was made.

The canonical native build completed in 10.539 seconds with peak owned RSS 729,268,224 bytes. It rejected authority inputs as usual, verified 4,210 source inputs and generated exact artifact pins. The final browser run reused the sealed frontend compiled from the same 3,054 input files; all product inputs were checked against the captured Git commit. Native renderer and CSS responses were checked byte-for-byte against the generated hashes. Generation mode is recorded honestly in the build receipt; this is not a production deployment manifest acceptance.

The final browser pass completed in 51.713 seconds, peak owned RSS 494,632,960 bytes, with twelve PNGs and no page, asset or external-request errors. Both owned ports closed afterward. Three fresh browser contexts passed:

- Chromium, English, 390×844: direct public preview, actual Details→Expand→Collapse, Escape, reopen, legal-link navigation and history return. The same card node survived viewer changes and no choice was recorded during navigation.
- WebKit, Hebrew, 390×844: readable original-font card, real Details and viewer controls, ordinary Essential-only click.
- Chromium, Hebrew, 820×1180: real Details and viewer controls, actual Tab/Enter Essential-only choice.

Each voluntary choice made exactly one real anonymous DELETE to the source collector and received HTTP200. No optional-measurement POST occurred. The card and its portal disappeared, and focus returned to a visible enabled 44×44 native control. Every selected image below was opened and visually inspected. This accepts this privacy interaction scope; independent Quality acceptance and deployment remain separate.

## Before and after

The historical before image is the independently captured `bfa3bdc4` regression from December10: open details intercepted the Collapse control. It is not labelled as today’s production image. Its exact hash and original failed-QA receipt are retained.

![Historical blocked Collapse](before-historical-bfa-details-blocked-collapse.png)
![Current EN details with accessible header](after-en-phone-details-expanded.png)
![Same card after Escape with no choice](after-en-phone-escape-no-choice.png)
![EN native viewer after actual choice](after-en-phone-native-after-choice.png)
![HE WebKit details](after-he-phone-webkit-details.png)
![HE WebKit native viewer after actual choice](after-he-phone-webkit-choice.png)
![HE tablet details](after-he-tablet-details.png)
![HE tablet after keyboard choice](after-he-tablet-keyboard-choice.png)

The WebKit after-choice image autoplayed to Big12 question6. Its compact question typography and answer-number treatment are outside this privacy acceptance and remain a separate visual concern. The gallery does not accept every game scene.

## Reproduction and retained failures

The exact executed fixture, browser driver and finite runner are included as text, plus the earlier full-frontend compile driver, all receipts and generated native pins. Paths inside them identify the retained GCP evidence/dependency cache used for this capture. The final driver uses a source-hash-checked sealed frontend from `public-pass-privacy-02/capture`; its product source is the same exact `e4b70dc9`. For a new environment, compile the same fixture with the included existing compile function and use the final driver’s `node:http` reverse-proxy block, then run the same bounded cases. Rebuild the canonical native runtime with `node extensions/qa/build-application-preview.mjs`; do not weaken unregistered-CSS, source, resource or digest checks.

The first two attempts returned collector403 because the QA proxy rewrote Host to its upstream port. Node24 global fetch also discarded an explicitly supplied Host. A local header-echo probe identified that transport behavior. The final fixture uses `node:http` to preserve the actual browser Host and Origin through the reverse proxy. The product’s same-origin check was not altered. Both failed reports are retained and are not described as accepted product runs.

No compiled runtime binaries, synthetic databases, cookies, tokens or secrets are included. Generated source pins are evidence here; Engineering must regenerate and verify the final integrated deployment artifact. Generic ResultDialog and managed-client retained-trigger flows were not exercised by this public-preview matrix, and physical iPad/Safari behavior is not claimed.

## Narrow delivery on Engineering wave3

The review branch `design/tadazz-privacy-qualified-20261211-a98c060f` is based on Engineering’s frozen `55376ac40eeddf4a18449115d524ce6ea77d6a40`. It applies only clearance `3de33678490f0179457dc78084f644cdfafc36b6` and portal `1640262e8e49943fce11d03c40f1cdc8959f0c5a`, then the unchanged original gallery. The complete captured Birthday/native-portrait ancestry is intentionally not duplicated.

`delivery-composition.json` records exact hashes: ActivityPrivacy, Dialog and both portal helpers are byte-identical to the actual captured source. Reversing the four GameViewer portal additions restores the Engineering base byte-for-byte. Removing the exact 12-line clearance block likewise restores its stylesheet. The existing analytics baseline matches the frozen original hash. No current analytics code was dropped.

The two shared viewer files consequently differ from the captured composition because PR39’s separate native portrait support is not part of this narrow delivery. Preserve both that support and these portal additions when Engineering composes the waves. The recorded browser acceptance remains bound to its original source; this new integrated branch has source-composition proof, not a new browser/deployment claim.
