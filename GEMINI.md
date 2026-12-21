# Google Antigravity instructions — Razzia V3

For Tadazz platform UI, use [the live catalog guide](docs/extensions/plans/TDS_CATALOG.md)
and canonical `@razzia/extensions/platform-ui` imports; run `pnpm --dir extensions ui:check`.

## Tadazz design-system scope — 10 November 2026

For this initiative the current scoped section in [AGENTS.md](AGENTS.md),
[canonical specification](docs/extensions/plans/TADAZZ_DESIGN_SYSTEM_UI_UNIFICATION_AGENT_PROMPT_2026-11-10.md),
[policy](docs/extensions/plans/TDS_POLICY.md) and
[progress](docs/extensions/plans/TDS_PROGRESS.md) control over historical P0/V3
visual, worktree and role instructions below. One primary sequential agent,
isolated branch, Tadazz platform UI for site/Studio/host; existing content editor
and its appearance/behavior remain frozen. Show themes stay independent.
All upstream source is protected: no new `packages/**` edits without separate
explicit approval of the exact seam. Old hook grants do not transfer here.
No source rewrite/alias/DOM workaround may circumvent that boundary. Update the
existing Asana phase task descriptions with tested evidence and exact commits.
No push, merge, deploy, production writes, provider changes or data migrations.
Run `node extensions/qa/tds-boundary.mjs` every phase; do not claim editor parity
from source hashes alone after runtime styling changes.

> **CURRENT PRIORITY: TOMER ONE-AGENT P0 (26 Oct 2026).** Use the user's supplied `TADA_ONE_AGENT_TOMER_COMPLETE_P0_2026-10-26.md` as controlling execution prompt. **MANDATORY FIRST READ:** `docs/extensions/orchestration/P0_ONE_AGENT_UI_FIDELITY_2026-10-26.md`, `docs/extensions/DESIGN_LANGUAGE.md`, original `packages/web/src/index.css`, `main.tsx`, `branding.ts` and existing UI component implementations. ALL added host/player/editor/roster/import UI MUST reuse the existing Razzia design system, Rubik typography, theme tokens and component primitives. Ignore contradictory historical V3 three-agent handoffs/ownership for this scoped P0 only; no other worktrees/subagents. Other safety rules remain.

Canonical repository instructions: AGENTS.md and docs/extensions/orchestration/00_START_HERE.md, 01_WORKTREE_PROTOCOL.md, 10_LOCKED_PRODUCT_DECISIONS.md, 11_RESEARCH_VERIFIED.md, 12_IMPLEMENTATION_ARCHITECTURE_AND_WIRE.md, 13_FILE_OWNERSHIP.md, 14_ENGINEERING_ACCEPTANCE_CASES.md. Read these and the exact V3 role prompt before coding. Old seven-agent documents and prompts are retired.

Use THREE independent persistent conversations, each in its existing LOCAL worktree: Tomer backend/core/integration; Maya frontend/media/audio; Noam telephony. Roni optional after integrated code. Do not create Antigravity subagents or extra worktrees. Agents write code and tests, not research reports.

Minimal upstream hooks are authorized for this scope ONLY in each role's exclusive paths: Tomer packages/socket/** and packages/common/**, Maya packages/web/src/**. Record exact touched symbol and default-off regression test in own handoff before editing. Preserve old Razzia behaviour. No pushes, production deployment, real telephony, credentials or shared system changes.

Start with PROMPT_TOMER_01_BOOTSTRAP.md. After his bootstrap commit and coordinator branch sync, continue SAME Tomer chat with PROMPT_TOMER_02_BACKEND_AND_INTEGRATION.md and start Maya/Noam with their V3 prompts.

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
