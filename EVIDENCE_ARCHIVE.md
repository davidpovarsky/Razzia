# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `codex/tadazz-stripe-live-base-20261201` |
| Parent commit | `27acc92ed6ad10b882f5ab89c0cd3e741e5c0c9c` |
| Files offloaded | 10015 (868,692,714 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-stripe-live-base-20261201/evidence-delta.tar.zst` |
| Archive SHA256 | `ba0016eab51559e85e0b3b076ca953ad60b783926067fcf80052339436bd267f` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-stripe-live-base-20261201/MANIFEST.tsv` |

Restore any offloaded file: `git checkout 27acc92ed6ad10b882f5ab89c0cd3e741e5c0c9c -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
