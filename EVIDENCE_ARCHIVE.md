# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `codex/tadazz-unified-final-20261123` |
| Parent commit | `90c839df5a73d31ff009cafea3aba364d09376ae` |
| Files offloaded | 9864 (863,974,268 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-unified-final-20261123/evidence-delta.tar.zst` |
| Archive SHA256 | `de7613011e8fa8f926cab20a3292a8687796dd8ae08a3bd04c2bcec93309df22` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-unified-final-20261123/MANIFEST.tsv` |

Restore any offloaded file: `git checkout 90c839df5a73d31ff009cafea3aba364d09376ae -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
