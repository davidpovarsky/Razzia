# Shared phone PIN correction — 4 December 2026

Task: https://app.asana.com/1/1219597879016953/project/1219846276680200/task/1221151734956951

Base: 0bbde3f0ed0cddb74112b71ac9d187f3c7ad315e. This checkpoint changes presentation source and isolated tests. It does not open or modify any private game, live room, account, phone-provider configuration or credential.

## Result

New and saved games without an explicit PIN preference show the PIN by default, including phone-only mode. The server detects the selected configured shared IL/UK line, including equivalent formatted authored numbers, and projects a public pinRequired flag. That server-derived requirement overrides a legacy showPin=false. An explicit false remains valid for a nonshared dedicated line or web-only presentation. Saved authoring data stays unchanged; pinRequired is not an authorable lobby-schema field.

The server directory, native RoomJoin contract, package lobby wire adapter, host footers and settings use the same effective visibility rule. A known live shared line is checked and disabled in settings; the Studio verified shared-line selection is also checked and disabled. A short explanation exists in all nine interface languages. The original invite code, lock masking, pending-authority state, QR/web-channel policy and private-contact boundary remain intact.

Family, native Razzia, generic and representative lobby panels place one PIN below the phone number. The phone-only code is larger for narrow screens, and the details region reserves space below the PIN card so a 40-person register does not overlap it.

## Verification

- 79 focused tests passed: 67 extension policy/directory/native/package tests and 12 web directory/settings tests.
- The safe Chani-shaped fixture has 25 questions, UK phone-only and saved showPin=false. Its public projection has showPin=true/pinRequired=true while the original game-shaped JSON and session preference stay unchanged.
- Full web application TypeScript passed. The first attempt identified a missing sparse-worktree link to the already installed MCP dependency; linking the same existing dependency tree as the frozen release resolved it without product-code changes.
- Targeted lint passed on 18 TypeScript/TSX files, zero warnings or errors. git diff --check passed.
- Chromium148 ran 92 actual-component browser cases, all passed: 20 bundled themes × manager/spectator × phone-only/both, Hebrew responsive cases at390/1440, 40-person roster spacing, locked PIN masking and the disabled checked settings control. No page errors. Small-screen PIN height is checked after the readability adjustment.
- The earlier90-case pass, initial Playwright-loader failure and original seven failing regression cases remain preserved alongside the final evidence. These are not rewritten as successful runs.
- Representative screenshots were inspected visually, including the final390-pixel Family phone screen.

The browser fixture serves production React components and styles with synthetic public room data. It creates no socket, real game, phone call or scoring session. It blocks nonlocal network requests. Its fixture phone numbers are not a statement about the current live carrier configuration.

## Repeat

From this checkout:

    cd extensions
    node ../node_modules/vitest/vitest.mjs run src/core/lobby-pin-policy.test.ts src/presentation/room-join/contract.test.ts src/presentation/package-runtime/lobby-access.test.ts src/server/game/public-directory.test.ts

From the repository root:

    node node_modules/vitest/vitest.mjs run --project web packages/web/src/features/game/components/tadazz-show/lobby-directory.test.ts packages/web/src/features/game/components/GameSettingsModal/lobby-pin-settings.test.ts
    node node_modules/typescript/bin/tsc --noEmit -p packages/web/tsconfig.app.json
    node extensions/qa/shared-phone-pin-20261204/browser-check.mjs

Use the existing Chromium executable /opt/credit-monitor/browser/chrome and installed dependencies. The browser runner closes its local server/browser in finally. Keep prior raw receipts before a deliberate rerun; the checked-in acceptance.json records their exact SHA256 identities.

## Deployment and acceptance still required

The release owner must integrate this checkpoint, rebuild all affected application/widget/preview/host artifacts, qualify and deploy them through the existing guarded process, preserving active games. The Asana task stays open until live presentation and actual Israeli and UK calls reach the correct room through its PIN, with normal DTMF progression, scoring and hangup behavior. Source tests and synthetic browser evidence do not establish PSTN acceptance.
