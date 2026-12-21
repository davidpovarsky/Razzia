# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `codex/tadazz-mcp-connect-20261118` |
| Parent commit | `c9b2483b8719b4357852f105e91369e4ffb592e8` |
| Files offloaded | 5796 (388,930,066 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-mcp-connect-20261118/evidence-delta.tar.zst` |
| Archive SHA256 | `0d80adfc1572f29fe02edce141fe87c75c91b2f46f8bbd39ad87cf6b80da610d` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/codex__tadazz-mcp-connect-20261118/MANIFEST.tsv` |

Restore any offloaded file: `git checkout c9b2483b8719b4357852f105e91369e4ffb592e8 -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
