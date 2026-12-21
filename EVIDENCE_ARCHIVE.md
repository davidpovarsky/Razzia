# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `recovery/tadazz-engineering-c8-20261211-45bfb9f5` |
| Parent commit | `68afcf0f20e9e1ee0f5534aba6f29bf9a1409958` |
| Files offloaded | 11776 (1,073,867,516 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/recovery__tadazz-engineering-c8-20261211-45bfb9f5/evidence-delta.tar.zst` |
| Archive SHA256 | `2aed01d90f2b71bf9e2b38769bf657adbe56a368b198e33fca6bff231a732a29` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/recovery__tadazz-engineering-c8-20261211-45bfb9f5/MANIFEST.tsv` |

Restore any offloaded file: `git checkout 68afcf0f20e9e1ee0f5534aba6f29bf9a1409958 -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
