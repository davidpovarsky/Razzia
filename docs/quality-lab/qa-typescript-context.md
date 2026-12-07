# Typed QA fixture context and frozen evidence

The full root lint at source 14e132d76122835894607e36b8405afa1dc3ae71 failed with 11,049 errors and 49 warnings across 2,102 files. This change fixes one diagnosed project-context gap; it does not declare the root gate green.

The existing extensions/qa/tsconfig.json extends the strict extensions project but only included tds and theme-builder sources. Other maintained JSX fixtures fell back to the root configuration, which has no JSX compiler setting. The separately named extensions/tsconfig.qa.json already documents broader QA inclusion, but nearest tsconfig discovery did not select it.

The existing QA include list now covers TypeScript/TSX/MTS/CTS harnesses. Compiler options, strictness and every root lint rule are unchanged. Two unchanged fixtures (readability/fixture.tsx and unified-lobby-20261206/fixture.tsx) were run with the same root configuration and toolchain before and after the include correction. Diagnostics fell from 87 to 64: exactly 15 TS17004 and 8 TS6142 disappeared. Every remaining diagnostic identity, message and source label was identical. Those remaining errors still fail the check; this is not a clean fixture or full-suite claim.

The exact frozen artifact docs/quality-lab/product-evidence-20261207/mutation-initial-script.mjs is added to the existing imported-evidence ignore list. The product owner confirmed it is the original failed CSS-injection reproduction, pinned by product-evidence-sha256.json. Its bytes remain unchanged (SHA-256 6f0c37d0fd9f6e4e9c540e3498c3b1356c743c8121039cf353e614d8fcd3d028). The maintained successor extensions/qa/product-readiness-diagnostic.mjs remains selected by lint. No general QA, evidence-subtree or date-based exemption was added. Executable QA harnesses remain maintained source; historical raw outputs are not rewritten to satisfy current source style.

Original JSON diagnostics, command/config identities, exact before/after comparison and source-discovery output are recorded in evidence/typed-lint/qa-context-manifest.json and its referenced artifacts. The frozen root log remains owned by the root coordinator at evidence/answer-cardinality/typed-lint.log.
