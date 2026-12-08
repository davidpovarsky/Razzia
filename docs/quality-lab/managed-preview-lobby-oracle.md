# Installed managed preview: governed lobby contract

## Observed CI failure

The real network-isolated Docker job on `c22fb9d1f0b300e5a6589aef082e78d39eb84cba` executed all four dedicated managed preview cases. The built-in native journey passed in Chromium and WebKit. Both installed-package journeys failed at `managed-client-preview.spec.ts` line 498, before pressing Start. The original error snapshot shows the platform lobby, the assigned room PIN and zero connected players. The original launch returned 201; package runtime acquisition returned 200, and the preceding installed private image/audio preview had already completed. These observations do not qualify the remainder of the installed live journey.

The test demanded a package iframe while the original engine was still in lobby. Since the unified lobby integration `0177a017b6a3c048ca2bc9aee732b7bcb96ffc36`, `packageUsesSandboxForPhase` always assigns lobby joining to the platform, even when an installed package advertises that slot. The live `PackageStage` uses this same predicate. This preserves the common phone, QR, PIN and room-lock authority. The first failure is a stale browser oracle, not evidence of failed package installation or live admission.

## Correction

The host and audience display now must show the governed lobby and the actual six-digit PIN from the successful original launch, with no package iframe. After the real participant joins and the host presses Start, the original voting state must mount the exact installed package layout on host, audience display and participant. Each role must report `data-phase=voting`; a native fallback cannot satisfy these assertions. Existing private-media decoding, five-answer controls, pause/resume, pre-reveal embargo, score/result timing, display refresh and cleanup assertions are retained. No application implementation, timeout, scoring rule or admission rule changed.

The `next-native` routing metadata is corrected from gameSpeed 3 to 1 to match the unchanged actual `playwright.next.config.ts` backend environment. The original 153 case identities and every lane selection remain unchanged. This corrects recorded provenance; no execution speed was changed.

## Verification and limits

- Existing original question-family contract: 34/34 passed. Removing only the mandatory lobby guard in this isolated checkout produced six assertion failures; the original source bytes were restored in `finally` and checked by SHA.
- Actual Playwright discovery and strict identity guard: two managed cases across Chromium/WebKit (four executions), and the two next-native cases, match exactly. Discovery is not browser execution. The first discovery attempt hit a private evidence-directory permission error before any server/browser started; that original error is retained. Configuration-only discovery was then run with access to that isolated private directory.
- Configured typed lint of the maintained installed specification remains at the same 98 existing diagnostics, with identical rule/message multiplicity and no new diagnostics. It is not a clean-lint receipt.
- The complete installed journey after this correction is **NOT_RUN** here because this development host has no Docker. The mandatory real Docker CI job must be rerun on the integrated commit; later live-package defects remain possible. The previous two native passes belong only to c22.
- Global release remains **NO_GO**. This receipt does not resolve the independent root lint backlog, the 250-client responsiveness P1 or provider/PSTN/production acceptance gaps.

Original CI artifact hashes, raw unit and mutation output, discovery receipts, before/after lint and current source hashes are in `evidence/managed-preview-lobby/`. The c22 original traces and reports remain unchanged in the root evidence tree; their content is not replaced by this derived explanation.
