# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `codex/atelier-webkit-observation-20261217` |
| Parent commit | `61a80b0f917d4fffcd2f8ddc31c2fdb96c47df4a` |
| Files offloaded | 11777 (1,073,943,438 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__atelier-webkit-observation-20261217/evidence-delta.tar.zst` |
| Archive SHA256 | `d346af4c7a8b6e36b6ce2d0a1b12ec776f1364e581639b1a8518ca6e60c3f191` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__atelier-webkit-observation-20261217/MANIFEST.tsv` |

Restore any offloaded file: `git checkout 61a80b0f917d4fffcd2f8ddc31c2fdb96c47df4a -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
