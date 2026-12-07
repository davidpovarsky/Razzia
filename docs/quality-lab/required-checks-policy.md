# Required checks for the Tadazz integration branch

## Current observed policy — 7 December 2026, 19:14:12 UTC

A fresh read through the previously authorized resident owner CLI confirmed **28 required GitHub Actions checks**, each bound to app15368, with strict status checking and administrator enforcement enabled. Force pushes and branch deletion remain disabled. The previously observed27 contexts are all retained; the additional existing context is `Quality Lab public previews / 11 original sources in 2 browsers`.

This is a documentation correction only. The working JSON and Markdown had remained at27 even though the actual branch protection already required28. No GitHub protection write, merge, or deployment was performed. Original connector URL400 and installation-scope403 failures were retained; the established owner CLI GET returned the current policy without reading or exporting credentials.

Current readback: `evidence/w34-ci-reconciliation-20261207/w37-required-checks28-current-readback.json`. The immutable original response SHA256 is `fd6ec55c6272f15520d7ea9eb39c4556559634601fa0fd0adf6bd845829ca066`. PR21 remains draft and NO_GO. This observation does not substitute for the still-unproved exclusive negative merge-enforcement experiment.

## Earlier observed policy — 7 December 2026, 11:46:56 UTC

Exactly27 observed GitHub Actions contexts are required. The actual Quality Lab native account session / 4 browser controls check on de42bf14 was added only after its name and app15368 appeared. All prior26 contexts, strict checking, administrator enforcement and every other protection field were preserved and read back. Receipt: evidence/w33-combined-integration-20261207/required-checks27-exact-readback.json; SHA256554335aa6aa295c51634ae905e55f0c48b3671dafb2eac9ebdfa7c2e2fa41cca. PR21 remains draft and NO_GO. No unsafe merge-enforcement experiment, merge or deployment occurred.

## Earlier policy history


Status: **APPLIED AND READ BACK** at2026-12-07T02:32:05.504Z. Exactly25 observed GitHub Actions contexts are required on the named integration branch. A separately isolated, exclusive negative merge-enforcement experiment remains unproven; release acceptance is NO_GO.

## Target and evidence

Repository: `davidpovarsky/Razzia`. Exact branch: `integration/tadazz-next-20261206`.

`evidence/github-required-checks-observation.json` retains the earlier connector403 and signed-out settings404. Subsequent existing owner CLI access was verified without reading or exporting credentials. A fresh preflight found no protection or rulesets added by another owner.

`evidence/github-protection-preflight-c84213b2.json`, `evidence/github-protection-attempt1-c84213b2.json` and `evidence/github-protection-applied-c84213b2.json` retain preflight, the original422 schema failure, successful application and readback. The422 was resolved by removing deprecated `contexts` alongside `checks`, preserving all25 exact check/app15368 pairs. All names had actually run on c842 before enforcement.

## Concrete policy

`required-checks-policy.json` is the applied body for GitHub's branch-protection update endpoint. It:

- Requires every listed CI and platform check to succeed from the observed GitHub Actions app.
- Requires the change to be up to date with the integration branch.
- Applies the checks to administrators as well.
- Disallows force pushes and deletion of this branch.
- Does not add an unrelated reviewer-count requirement or organization push restriction.

The scope is the named integration branch only. Future updates must re-read protection and rulesets and preserve any concurrent owner requirements. The applied update followed a fresh unprotected-state observation.

GitHub's [official endpoint documentation](https://docs.github.com/en/rest/branches/branch-protection#update-branch-protection) defines required check app identity, strict status checks and administrator enforcement. Readback confirmed all25 required contexts, app15368, strict=true, enforce_admins=true, force pushes=false and deletion=false. The integration branch remains06e71ebee725134e4e7a1df78b48e2ff609a86d0; no merge or application deployment was performed.

## Acceptance limits

PR21 at c842 reports mergeable_state=blocked. It is also a draft and has multiple failed required checks, so this observation is not an exclusive causal negative-enforcement experiment. `TQL-D-REQUIRED-CHECKS-UNENFORCED` is FIXED_PENDING_RETEST for that remaining proof. Do not attempt an unsafe merge as a test or weaken required contexts to admit a failing candidate.

Even a fully passing set of jobs must satisfy exact image/config identity and critical customer scenario evidence. Open P0/P1 findings and unverified required journeys keep the release decision NO_GO.

## Concurrent-room gate

Four additional independent disposable jobs run five original rooms with20,50,100or250participants per room. The original engine, per-player scores, duplicate refusals, fresh reconnects and persisted ledgers remain exact. Shutdown must finish normally; a pre-cleanup driver PASS cannot override a forced-kill failure. Raw timing and resource receipts are uploaded, and these functional jobs do not constitute a response-time SLA, paid-license admission or PSTN approval. The existing total20/250 wrong-score negative-control job remains separate.

## Original package operator components

Two separate required jobs execute the original synthetic package runtime and question-sequence lanes in the same-candidate, network-disabled Docker boundary. They preserve seven source cases and 13 browser executions. The original eight-case trusted operator gate remains independently required: these component jobs neither execute the private staged Tzila case nor publish its trusted acceptance status. Expected compiler rejections require the specific original dependency-policy diagnostic, not a generic build failure. The applied policy lists25 exact GitHub Actions contexts.


## Observed Node24 context enforced —2026-12-07

At05:02:36UTC the exact check Quality Lab production-major runtime / Node24.22.1x64 was observed on93e2b7e9,check146410433934,GitHub Actions app15368. Its actual context (with the original spaces) was added to the existing25 required checks and read back:26 contexts,strict=true. Only the required-status-check endpoint changed; no merge/deploy attempt occurred. The original observation was in_progress,notPASS. Original request/response/readback are preserved privately in candidate-publication-20261207/required-checks-26-verified.json.
