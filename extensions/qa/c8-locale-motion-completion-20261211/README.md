# C8 locale completion and canonical motion CSS

Product commit: fdaa02260fedbcc9e74bc8ac8790dc304dac3923

Exact parent: 0c51f4d707ea5f49e6c7bb698ac4bcaffa94d311

This QA-only follow-on preserves the source review for twelve product paths. It does not report a new test, build, browser or deployment pass.

## Why the change is needed

The actual C8 infrastructure run found mismatched locale key sets, missing billing plural forms/interpolation, and a winner no-glow change inside byte-preserved generated motion CSS. The original diagnostic and failures are retained here.

## Product changes

- Eight site dictionaries gain the missing approved catalogue descriptions; seven also gain the localized Home question, four answers, sample names and ordinals. All nine dictionaries now contain the same 591 keys.
- The main Hebrew site dictionary, including all 591 values and duration isolation, remains byte-identical. Only the redundant promoted Family48 entry is removed from Hebrew refinements, as required by the unchanged disjointness test.
- Seven billing locales gain singular/plural detail strings. Hebrew singular includes the games count once. Both variables and unrelated billing values are preserved.
- Generated motion-kit CSS returns to canonical source bytes. The accepted generic winner no-glow rule lives in the later handwritten adaptation layer. The Guess-off important override is unchanged. Actual four-consumer order was independently reviewed.

## Verification and limits

Static JSON/key/placeholder, previous-value preservation, exact postimage and inverse checks completed. Applying the inverse of the combined product patch to a private index reproduced the exact C8 tree. The recovery branch and GitHub commit/tree/parent were read back.

The original locale, Hebrew and motion-spec tests are unchanged and were NOT RUN by this lane. No formatter, build or new CSS screenshots were run. Engineering owns the next admitted original checks and final merge/deployment. Historical preparation receipts keep their original timestamps/status; later commit and publication receipts are separately recorded.

The exact product patch, translations, source diagnostics and independent review are included. No artwork, compiled bundles, dependencies or customer content are copied into this gallery.

The combined patch is stored as JOINT_PRODUCT.diff.gz with its exact decoded SHA-256 recorded in EVIDENCE.json. This preserves the required unified-diff context space byte without treating it as new documentation whitespace.
