# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `codex/tadazz-stripe-gbp-20261130` |
| Parent commit | `2c291d46b51f4094027bdb61d0cebf2747637d71` |
| Files offloaded | 10041 (868,853,405 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-stripe-gbp-20261130/evidence-delta.tar.zst` |
| Archive SHA256 | `529aafc067507d6156ab12132f26877f399632e7de0e2e4bcd68b79313129f7e` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-stripe-gbp-20261130/MANIFEST.tsv` |

Restore any offloaded file: `git checkout 2c291d46b51f4094027bdb61d0cebf2747637d71 -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
