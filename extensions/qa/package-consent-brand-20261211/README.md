# Package consent brand and layout — exact 4eb7 source

This gallery records the actual `StudioPackageSaveConsent` component before and after the one-file brand wrapper change in PR51. Product source remains exact `4eb7f4ba1284c2f179cd1985132caf0780bef8a3`, based on `872f97669a15c5b53248226137b67bca46412812`. This commit contains QA evidence only.

## Reviewed result

All 11 original PNGs were opened. The logo, dark Studio surface, larger native headings, Hebrew wrapping, phone wheel access to the actions, iPad layout and single visible keyboard focus control meet this bounded brand/layout scope. No text overlap or horizontal clipping was observed. The actual component reports one main landmark after the change.

The pre-existing header displays literal **back** in both baseline and candidate, including Hebrew. Full localization is not accepted here; the existing `tadazzSite:Back` key will be a separate source successor. Existing raw package IDs are retained.

| Case | Before | After | Additional original evidence |
|---|---|---|---|
| Chromium EN1365 ready | [Before](images/before-chromium-en-1365-ready.png) | [After](images/after-chromium-en-1365-ready.png) | [Wheel](images/after-chromium-en-1365-ready-scrolled.png), [Keyboard](images/after-chromium-en-1365-ready-keyboard-focus.png) |
| Chromium HE390 ready | [Before](images/before-chromium-he-390-ready.png) | [After](images/after-chromium-he-390-ready.png) | [Wheel to actions](images/after-chromium-he-390-ready-scrolled.png) |
| Chromium HE390 null inspection | [Before](images/before-chromium-he-390-expired.png) | [After](images/after-chromium-he-390-expired.png) | Historical filenames contain expired; this is a synthetic component null-inspection state, not expiry-route acceptance. |
| WebKit HE820 ready | [Before](images/before-webkit-he-820-ready.png) | [After](images/after-webkit-he-820-ready.png) | No physical-device claim. |

[Visual review](visual-review.json) · [Actual component report](proof/REPORT.json) · [Resource receipt](proof/pass-01-independent-872-RESOURCE_REPORT.json) · [External physical closure](proof/EXTERNAL_CLOSURE.json) · [Post-run input/output verification](proof/POSTRUN_VERIFICATION.json) · [Gallery](gallery.html)

## Reproduction and source binding

The retained executed harness is `/mnt/development/projects/tadazz-design-consent-native-evidence-a98c060f/harness-v4-independent-assets`. Its driver SHA256 is `d592533462b5584c9a1c5dc542aef5dc6543b8d09b461733dc2968258b7cc201`; the unchanged finite controller is `1a06da9abd27ad01b5fbf6f54369b488922260ce834251cdb87fad4c85e5d906`. The archived harness and independent exact-source reference assets are included here.

Use a clean independent source checkout of exact4eb, the existing pinned dependency installation recorded in the input graphs, a fresh output directory, and explicit serial admission. The recorded command is in [execution preparation](proof/CONSENT_EXECUTION_PREPARATION_V4.json). Its source checkout remains unchanged at `/mnt/development/projects/tadazz-design-consent-source-4eb7-a98c060f`. The actual capture used two esbuild frontend variants and stopped that compiler before any browser. No package/native-renderer compiler ran. All eight original cases and assertions are unchanged from the prepared gate.

The before variant reads the exact872 product module. All other effective compiler inputs are equal between variants; raw graphs and before/after input receipts are retained. The two-line v4 harness change only routes reference assets to independent byte copies. Its69 asset files and2,142 materialized product inputs were rehashed after capture. The103 multi-link input files belong solely to the shared dependency cache; none is a product or served-asset path, and all their bytes were rehashed unchanged. Every generated output and every copy in this gallery is an ordinary independent file. Compiled5.7/7.8MB bundles remain in the original capture directory and are identified by their exact hashes in the report; they are not duplicated into Git.

## Limits

This is a synthetic, disconnected, GET-only visual component fixture. It does not test authentication, an actual expired route, consent approval, save/install, persistence or customer data. It does not claim whole-platform design, complete localization, physical-device or independent Quality acceptance. All owned processes exited naturally after31.042 seconds, with942,125,056B peak owned RSS below the unchanged1GiB cap; two external probes confirmed20 identities gone, no browsers and both45430/45431 ports closed.
