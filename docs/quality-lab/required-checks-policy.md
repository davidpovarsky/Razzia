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

GitHub's [official endpoint documentation](https://docs.github.com/en/rest/branches/branch-protection#update-branch-protection) requires repository administration write permission to update protection. It documents `checks[].context`, `checks[].app_id`, strict status checks and administrator enforcement. Our current connector returned an administration 403 even for the protection read, so this change cannot be claimed through that connection.

## Acceptance after authorized administration access

Apply the reviewed policy using the exact request body only after confirming the fresh branch state. Read back the protection and verify the target, strict checks, all contexts, app IDs and administrator enforcement.

A failing required check must leave a candidate unmergeable. Verify this from an isolated draft test change with a deliberately failing check; do not attempt a production merge to test enforcement. A fully passing candidate must still satisfy Quality Lab acceptance, including current image/config identity and critical scenario evidence. All green workflow jobs alone do not authorize a deployment with an open P0/P1 or an unverified required customer journey.

Until read-back and the negative enforcement proof exist, `TQL-D-REQUIRED-CHECKS-UNENFORCED` stays open and the release decision remains NO_GO.
