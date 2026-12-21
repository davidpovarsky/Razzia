# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `codex/tadazz-combined-deploy-20261219` |
| Parent commit | `c15759f67d3baf23072b56a59d793be3caf25583` |
| Files offloaded | 11762 (1,073,889,958 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-combined-deploy-20261219/evidence.tar.zst` |
| Archive SHA256 | `4db548c72ad5cb0f1529c2e83a874bc2bbfbbd7d6c24ce81b045cbe9a86bddf5` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-combined-deploy-20261219/MANIFEST.tsv` |

Restore any offloaded file: `git checkout c15759f67d3baf23072b56a59d793be3caf25583 -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
