# Proposed required checks for the Tadazz integration branch

Status: **PREPARED, NOT APPLIED**. The observed branch is unprotected. No repository administration setting has been changed.

## Target and evidence

Repository: `davidpovarsky/Razzia`. Exact branch: `integration/tadazz-next-20261206`.

`evidence/github-required-checks-observation.json` retains the authenticated branch/ruleset observation and the administration API's 403 response. The GitHub settings browser displayed a signed-out 404 page. This is an access prerequisite, not successful policy enforcement.

`evidence/github-check-app-identities.json` retains the actual check names, exact source commit and trusted GitHub Actions application ID (15368) observed from the repository's check runs. The new TypeScript and Socket.IO checks and reviewed-ledger name are declared by this PR; they must first execute under their exact names before enforcement is accepted.

## Concrete policy

`required-checks-policy.json` is the proposed body for GitHub's branch-protection update endpoint. It:

- Requires every listed CI and platform check to succeed from the observed GitHub Actions app.
- Requires the change to be up to date with the integration branch.
- Applies the checks to administrators as well.
- Disallows force pushes and deletion of this branch.
- Does not add an unrelated reviewer-count requirement or organization push restriction.

The scope is the named integration branch only. Before applying, read its current protection and rulesets again; if another owner has added rules, merge with those requirements rather than replacing their policy. This prepared body assumes the observed unprotected state and must not remove subsequently introduced protections.

GitHub's [official endpoint documentation](https://docs.github.com/en/rest/branches/branch-protection#update-branch-protection) requires repository administration write permission to update protection. It documents `checks[].context`, `checks[].app_id`, strict status checks and administrator enforcement. Our connector returned an administration 403 even for the protection read. A separate existing authenticated owner CLI session has since returned repository admin=true and a genuine Branch not protected404. No credential was read or exported. The prepared policy can be applied through that existing authorized session after publication of the new exact workflow check names. Until read-back confirms it, it remains unapplied.

## Acceptance after authorized administration access

Apply the reviewed policy using the exact request body only after confirming the fresh branch state. Read back the protection and verify the target, strict checks, all contexts, app IDs and administrator enforcement.

A failing required check must leave a candidate unmergeable. Verify this from an isolated draft test change with a deliberately failing check; do not attempt a production merge to test enforcement. A fully passing candidate must still satisfy Quality Lab acceptance, including current image/config identity and critical scenario evidence. All green workflow jobs alone do not authorize a deployment with an open P0/P1 or an unverified required customer journey.

Until read-back and the negative enforcement proof exist, `TQL-D-REQUIRED-CHECKS-UNENFORCED` stays open and the release decision remains NO_GO.

## Concurrent-room gate

Four additional independent disposable jobs run five original rooms with20,50,100or250participants per room. The original engine, per-player scores, duplicate refusals, fresh reconnects and persisted ledgers remain exact. Shutdown must finish normally; a pre-cleanup driver PASS cannot override a forced-kill failure. Raw timing and resource receipts are uploaded, and these functional jobs do not constitute a response-time SLA, paid-license admission or PSTN approval. The existing total20/250 wrong-score negative-control job remains separate.

## Original package operator components

Two separate required jobs execute the original synthetic package runtime and question-sequence lanes in the same-candidate, network-disabled Docker boundary. They preserve seven source cases and 13 browser executions. The original eight-case trusted operator gate remains independently required: these component jobs neither execute the private staged Tzila case nor publish its trusted acceptance status. Expected compiler rejections require the specific original dependency-policy diagnostic, not a generic build failure. The prepared policy now lists 25 exact GitHub Actions contexts.
