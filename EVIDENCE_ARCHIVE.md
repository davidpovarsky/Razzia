# Evidence archive

This repository holds product code, tests and real documentation only.
Agent evidence, validation captures, QA run outputs and logs are stored outside the code repository.

| | |
|---|---|
| Enforcement date | 2026-12-21 |
| Branch | `release/story-builder-only-20261214` |
| Parent commit | `2d0e568f8afb0654d23664f6e40b79d098c66c69` |
| Files offloaded | 11762 (1,073,816,293 bytes) |
| Server archive | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/release__story-builder-only-20261214/evidence-delta.tar.zst` |
| Archive SHA256 | `3efb977d2b046b0245f084eb647a08fbdbd28bba3e86ef2df904e2933ebd3f1d` |
| Manifest | `/mnt/development/projects/agent-evidence/repo-offload-20261221/Razzia/release__story-builder-only-20261214/MANIFEST.tsv` |

Restore any offloaded file: `git checkout 2d0e568f8afb0654d23664f6e40b79d098c66c69 -- <path>` (history is unchanged), or extract the archive.

Files referenced by code, scripts, CI workflows, Xcode/SPM/build manifests or agent instructions,
team docs (`ai-team`), license/provenance files, top-level guides and every path that exists in the
upstream project are kept in place.

New evidence and logs: write them to `/mnt/development/projects/agent-evidence/Razzia/<task>/` or to the
untracked `.reports/` folder of your worktree, and reference them from Asana by path and SHA256.
`.gitignore` and `.github/workflows/evidence-hygiene-guard.yml` (on both `pull_request` and `push`) enforce this.

See [`CODE_ATLAS.md`](CODE_ATLAS.md) and `.github/code-atlas/current/` for the live repository catalog.
