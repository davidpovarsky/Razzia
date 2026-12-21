# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `codex/tadazz-complete-e2e-20261122` |
| Parent commit | `fd3de2324e0b9dee20fbde2986d612c950c188cb` |
| Files offloaded | 9027 (630,630,083 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-complete-e2e-20261122/evidence-delta.tar.zst` |
| Archive SHA256 | `169bb717b07a90d19c75d9139efbdc7212afd4976efddc6f2f4bff2269f15980` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-complete-e2e-20261122/MANIFEST.tsv` |

Restore any offloaded file: `git checkout fd3de2324e0b9dee20fbde2986d612c950c188cb -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
