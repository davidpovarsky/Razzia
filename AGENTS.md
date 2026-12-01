# Tadazz Gameshow — current working instructions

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
