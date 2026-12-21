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

<!-- itorah-hygiene-and-catalog-policy-20261221 -->
## Repository Cleanliness, Order & Cataloging Rules (Mandatory)

1. **Product Code, Tests & Real Docs Only (`EVIDENCE_ARCHIVE.md`):**
   - Never commit agent evidence, validation captures, QA run outputs, screenshots/videos, or logs into this repository (`evidence/`, `Evidence/`, `Verification/`, `artifacts/`, `reports/`, `docs/**/validation/`, `Documentation/Validation/`, `Documentation/QA/`, `*.log`, `*.stdout`, `*.stderr`, `*.ips`, `*.xcresult/` outside `Tests/`/`Fixtures/`/`testdata/`).
   - Store all evidence outside Git under `/mnt/development/projects/agent-evidence/Razzia/<task>/` or untracked `.reports/`, and cite exact path + `SHA-256` in Asana.
2. **Branch & Structural Order:**
   - Always branch from an up-to-date, cleaned branch that already contains `EVIDENCE_ARCHIVE.md`, `CODE_ATLAS.md`, and `.github/workflows/evidence-hygiene-guard.yml`. Never branch from stale pre-cleanup commits.
   - Never commit duplicate root files (`* (2).*` such as `CLAUDE (2).md`), stray root logs/archives, or new top-level case-sensitivity collisions (`Docs/` vs `docs/`, `Scripts/` vs `scripts/`, `Tools/` vs `tools/`).
   - Keep local worktrees minimal and clean up temporary worktrees after pushing.
3. **Code Cataloging (`CODE_ATLAS.md` & `.github/code-atlas/current/`):**
   - Consult [`CODE_ATLAS.md`](CODE_ATLAS.md) and the live branch catalog ([`MODULES.md`](.github/code-atlas/current/MODULES.md) · [`TREE.txt`](.github/code-atlas/current/TREE.txt) · [`paths.tsv`](.github/code-atlas/current/paths.tsv) · [`symbols.tsv`](.github/code-atlas/current/symbols.tsv)) BEFORE broad searches or structural edits to respect module ownership and Upstream/Downstream boundaries.
   - Refresh the catalog when adding major modules, targets, or long-lived branches (`/mnt/development/tooling/bin/enforce_repo_hygiene_atlas.py`).
4. **Automated Enforcement:**
   - `.gitignore` and [`.github/workflows/evidence-hygiene-guard.yml`](.github/workflows/evidence-hygiene-guard.yml) (running on both `pull_request` and `push`) enforce these rules. Never delete, weaken, or bypass them.
5. **Continuous Sync, Merge & Zero-Loss Rules:**
   - Commit and push scoped work to `origin` at every milestone and before ending any session or handoff; never leave unique code stranded only in local worktrees or `/tmp`.
   - Before starting work and before opening/updating a PR, run `git fetch origin` and merge the active canonical integration base (`git merge --no-edit origin/<base>`) so branches never drift.
   - Never delete a worktree unless `git status --porcelain` is clean AND exact `HEAD` SHA is verified on GitHub (otherwise preserve to `sync/<host>-preserve-<date>/<slug>`). Never force-push shared branches; merges to `main`/release and signing require explicit owner approval.
<!-- /itorah-hygiene-and-catalog-policy-20261221 -->
