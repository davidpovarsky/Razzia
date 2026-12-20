# Tadazz Gameshow — current working instructions

## Continuous Tadazz production releases

- Use the verified continuous-release workflow. Prepare a new generation alongside the live generations and promote only after readiness and compatibility checks pass.
- Deploy while rooms are active. Keep each room, its reconnects and late joins with its original generation until the room ends. Active rooms govern that generation's retirement. Successive releases can leave multiple generations serving.
- Preserve existing sign-ins, open editors and their assets, in-flight saves and uploads, and durable site data across promotion and rollback. Keep schema changes backward-compatible while versions overlap and give each background job a single owner.
- Run development, builds and QA on development-server. London serves production. Send backups directly to an authorized off-host destination and require verified restore evidence.
- Keep live traffic on its healthy generation whenever readiness, mixed-version acceptance or ingress continuity lacks proof. See [Tadazz working rules](docs/extensions/WORKING_RULES.md) for the full release sequence.

## Owner authorization — 1 December 2026

The owner explicitly authorizes editing every project file and directory,
including all of packages/**, tests, configuration, documentation and this
file. There are no path, file-type, role or historical ownership restrictions
on editing. The owner also authorizes the current branch integration, fixes,
tests, commits, pushes and verified deployment task. Do not ask for repeated
per-file, per-patch or per-command confirmation for that authorized work.

This instruction supersedes historical V1/V2/V3 editing restrictions, dormant
role assignments and approval requirements in older project documents.

## Working method

- Work in this conversation unless the owner requests delegation. Use an
  isolated worktree for integration and preserve existing dirty worktrees.
- Fetch and compare recent branches with the actual deployed revision and
  current Asana requirements. Resolve overlaps by intended behavior and
  verified evidence; timestamps alone do not establish correctness.
- Reuse existing components, contracts, storage and test harnesses. Preserve
  account boundaries, user data, secrets, original game IDs and compatibility.
- Follow the current host routing: Google Cloud for Linux development,
  Scaleway Mac for Apple builds, Windows for Windows-native work, and the
  existing separate Tadazz production host for deployment.
- Preserve Razzia editor typography and native controls; use the governed
  Tadazz platform UI for site, Studio and host controls. Keep theme artwork
  and game content separate from platform controls.
- Support the current interface languages and accessibility conventions.
  Consult design and product documents for relevant contracts, not retired
  editing or role restrictions.
- Reuse valid test evidence and run meaningful checks for new or changed
  behavior. Report actual results, failures and remaining acceptance gaps.
- Deploy verified artifacts with a backup and usable rollback. Preserve
  active games, payment history, credentials and unrelated services. Never
  expose secrets or use destructive Git operations.
- Keep review-only work on its designated review environment until its
  production release is approved. Technical access and security controls
  still apply; editing authorization does not bypass them.
- Update relevant Asana tasks after verified completions; keep incomplete
  acceptance work open.

## Design references

Use docs/extensions/DESIGN_LANGUAGE.md for editor conventions and
docs/extensions/plans/TDS_CATALOG.md for shared platform components.
