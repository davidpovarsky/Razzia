# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `codex/tadazz-big12-combined-20261220-a293f6` |
| Parent commit | `2d9e2fb03a344e401b9c1b56d6ec0937bf359511` |
| Files offloaded | 11762 (1,073,892,870 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-big12-combined-20261220-a293f6/deduplicated-in-repo-blob-index-and-git-parent` |
| Archive SHA256 | `-` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-big12-combined-20261220-a293f6/MANIFEST.tsv` |

Restore any offloaded file: `git checkout 2d9e2fb03a344e401b9c1b56d6ec0937bf359511 -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
