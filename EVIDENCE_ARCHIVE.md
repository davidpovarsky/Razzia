# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `codex/tadazz-mcp-packages-20261120` |
| Parent commit | `0bac1a4bb46f788a412f850cfb22b23588ca7c62` |
| Files offloaded | 9000 (628,744,772 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-mcp-packages-20261120/evidence-delta.tar.zst` |
| Archive SHA256 | `318acb65904001dc240e0c1624275b5bb145604946652b34b0f41214c7f5ffc9` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-mcp-packages-20261120/MANIFEST.tsv` |

Restore any offloaded file: `git checkout 0bac1a4bb46f788a412f850cfb22b23588ca7c62 -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
