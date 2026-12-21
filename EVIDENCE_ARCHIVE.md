# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `integration/tadazz-responsive-release-20261207` |
| Parent commit | `c68222dabc5013e9a80b273ef8042c64bfa2a0d8` |
| Files offloaded | 10352 (882,390,043 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/integration__tadazz-responsive-release-20261207/evidence-delta.tar.zst` |
| Archive SHA256 | `2898a1543f55bffc1d57b0f04e78e540e1bb90d9d24dac746ac8bc9c79176079` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/integration__tadazz-responsive-release-20261207/MANIFEST.tsv` |

Restore any offloaded file: `git checkout c68222dabc5013e9a80b273ef8042c64bfa2a0d8 -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
