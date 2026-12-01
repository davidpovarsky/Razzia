# Integration release, 1 December 2026

Single owner: Codex chat 01a23163-ffb1-73a2-ac0d-c9b19c801ee6.

Upstream hook planned before editing: packages/web/src/features/game/components/tadazz-show/PackageStage.tsx, lobby snapshot construction. Replace an empty optional joinUrl with omission when web joining is unavailable. The existing strict runtimeSnapshotSchema rejects an empty URL, preventing sandbox bootstrap. Preserve origin validation, sandbox isolation, server authority and all rendering contracts. Validate the shared schema projection and the original managed-client runtime/browser case.

The owner expressly approved the three E2E authentication initializer fixes and removal of path/role editing restrictions from AGENTS.md. No reviewer-success status is fabricated; the original operator checks remain required.
