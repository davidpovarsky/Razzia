# Tadazz Gameshow — current working instructions

## Standing owner authorization — 19 November 2026

The owner explicitly authorizes development, source and documentation edits,
reads, commands, builds, tests, fixes, commits, pushes, branch integration and
production deployments throughout this project, including the editor and
`packages/**` when needed. Do the authorized work without asking for repeated
confirmation. This current instruction supersedes historical task freezes,
role assignments, single-agent limits and per-command or per-patch approval
requirements in older project documents.

## Working method

- Start from the latest verified unified Tadazz branch. Fetch and compare recent
  branch tips; preserve all existing work and resolve overlaps deliberately.
- Use isolated worktrees where practical, or explicit nonoverlapping file
  ownership when storage constraints make a shared worktree necessary.
- Preserve Razzia editor typography, native controls and behavior. Reuse the
  governed Tadazz platform UI for site, Studio and host chrome. Keep theme
  artwork and game content separate from platform-owned controls and intro.
- Reuse existing React components, backend contracts, persistence and test
  harnesses. Preserve account boundaries, authentication, secrets, user data,
  original game IDs, supported languages and legacy compatibility.
- Validate meaningful behavior on the actual candidate, including browser
  interactions for layout/navigation changes. Report failures honestly.
- Deploy a verified candidate with a backup and usable rollback path. Never
  expose credentials or destroy unrelated work. Technical service permissions
  and security controls still apply; this document does not bypass them.
- Update the relevant existing and new Asana tasks after each verified
  completion. Keep work open when required acceptance is still missing.

## Design references

Use `docs/extensions/DESIGN_LANGUAGE.md` for Razzia editor conventions and
`docs/extensions/plans/TDS_CATALOG.md` for shared platform components. Older
execution restrictions in those references are historical, while their
applicable design and product contracts remain useful.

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
