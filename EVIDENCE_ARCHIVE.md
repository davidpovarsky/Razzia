# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `review/tadazz-goldy-studio-hotfix-20261216` |
| Parent commit | `d1d77f7d0738eb8f4e1c62ec1281c081720ac775` |
| Files offloaded | 11762 (1,073,813,466 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/review__tadazz-goldy-studio-hotfix-20261216/evidence-delta.tar.zst` |
| Archive SHA256 | `23e84b18eedabecaa995df92044f8f635bc454d63e6cbad9ebf2e72eeb3b2d8c` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/review__tadazz-goldy-studio-hotfix-20261216/MANIFEST.tsv` |

Restore any offloaded file: `git checkout d1d77f7d0738eb8f4e1c62ec1281c081720ac775 -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
