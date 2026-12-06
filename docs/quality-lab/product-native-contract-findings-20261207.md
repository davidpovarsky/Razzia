# Native contract reconciliation and Family privacy compatibility

## Outcome

The five requested contract files reproduced six failures among 53 tests at repair base `92cba655307950d6a13b17a8180dc431d17b446f`. The final scoped suite passed 73/73 across eight files, including three new compatibility regressions and the existing native admission/account reader tests. TypeScript, type-aware scoped Oxlint and format checks passed. A subsequent isolated default-export check and full extensions typecheck also passed after protecting historical evidence.

This change updates tests and an audit fixture. It does not alter theme runtime definitions, renderer admission, saved-game schemas or artwork. Original browser acceptance at 4ea is delivered separately in commit `fe86fde0eb3e06c091bf5936cab1e7ae57a3b913`.

## Original intent preserved

| Contract                     | Cause of failure                                           | Accepted check                                                                                                        |
| ---------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Native library               | Family Mix-Up 1.0/1.1 absent from an old 16-reference list | Independent explicit 18-reference list; all 15 visual slots and 16 audio events retained                              |
| Registry isolation           | Catalogue growth invalidated hardcoded 27/20 counts        | Exactly one Classic identity, unique version refs and unchanged global registry before/after independent registration |
| Original scene HTML          | Editor attributes appeared between class and content       | All five actual rendered answer labels 01–05; original figure, caption, results and curtain checks retained           |
| Fifth answer style           | White foreground moved to semantic color token             | Actual exported label 5 and blue background/white foreground token values                                             |
| Historical Family definition | Customer attribution removed from seven provenance strings | Historical pin retained; separately audited current full hash, exact field scope and hash of all unchanged fields     |

The SSR export test now says what it does: original React markup export, not a browser screenshot capture. Its former default wrote into a dated historical evidence directory during every suite. The new default uses an owned temporary directory and cleans it up; an explicit evidence path remains available. The verification confirmed no historical directory creation/change and no leftover temporary export.

## Family Mix-Up exact audit

The deployed baseline remains `65fb3f09a76226a86c7279c2dc316ea2cf9079be56ba84a74bab5468c6720dcb`. The current definition is `136b0b4fcf076710decee22f4e9144a35f2b1b22546795d0c82e16c61a4b3a6a`.

Read-only reconstruction recovered the exact old hash by restoring only seven historical provenance strings in memory. Raw private attribution was not copied into the new fixture. All other canonical fields hash to `1cc0ec45bca668b520a5d1c9bd4d99e24f0a7585fc380d14a699c751d494cb5a` after omitting only those seven provenance fields. The new regression also independently hashes the actual image bytes. The original privacy correction commit is `a012c7317ff49ca49154b0a800eef3088d2995de`.

The production consumer trace found that persisted native selections contain id/version/overrides, and portable package content uses themeRef. Neither admits a compiled definition digest. Native conversion, persisted selection and package manifest sources are byte-identical to the historical baseline revision. Compiled preview frames carry a separate digest that must match the built renderer.

The regression writes synthetic native base and sidecar files, reopens them through the actual owner-scoped account reader, and admits the full application projection with the exact saved Family 1.0 selection. It then binds that reopened selection to the supported V2 preview fixture using the original producer. The current digest admits all 15 slots. Disk-roundtripped historical 65fb and arbitrary digests are rejected by the actual preview consumer. Persisted source bytes remain unchanged. This is explicit current-binding refresh, not a runtime alias or a claim to replay real customer data.

Portable package schema checks separately reject an injected definition digest; package file digests continue to pin package bytes. No package hash is replaced with a bundled theme definition hash.

## Evidence and remaining scope

The raw baseline, intermediate failed harness attempts, final test/type/lint outputs and export HTML are retained in `product-native-contract-review-evidence-20261207/`. The initial new test failures were test construction errors: binary bytes passed to a text-only hash helper, and full application settings passed into deliberately restricted V2. Both were corrected without weakening the product contracts. The initial unknown-typed cached binding now passes the real schema parser before consumer admission. Full type-aware lint uses the existing tsgolint binary; no rules were disabled.

The SSR export still emits an existing NO_I18NEXT_INSTANCE warning; its raw stderr is preserved. The test is not browser locale acceptance. Final editor/Join controls, strict Spanish-gallery readiness and CSS retry recovery remain owned browser tasks on the next exact integrated candidate. No production deployment or physical Safari/iOS acceptance is claimed.

The full whitespace checker reports trailing spaces and blank lines emitted by the test tools in the preserved raw logs. Those bytes are not normalized. Source and derived documentation pass the scoped whitespace check.
