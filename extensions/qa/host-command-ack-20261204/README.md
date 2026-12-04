# Host commands: connected transport, authoritative ACK and reconnect

This checkpoint repairs the shared first-party manager toolbar and always-mounted keyboard controller. It changes client command delivery and acknowledgement ownership; it does not change scoring, server phase durations, the four authored leaderboards, or customer data.

## Behavior

The toolbar and keyboard use one channel per actual Socket.IO transport and game. A command is emitted only while the transport is connected. Its mutation lock is held until its matching acknowledgement or a bounded 3000 ms timeout, rather than an 800 ms visual cooldown. Disconnect clears pending requests without queuing or replaying them. Late/duplicate acknowledgements cannot settle a newer request. History browsing has a separate request slot and cannot erase a failed live action.

The existing 500 ms double-press policy is retained. Each press is bound to room, server epoch and connection generation, including a disconnect/reconnect batched into one React update. The second press cannot confirm an old scope before passive effects run. Fullscreen retains the mounted keyboard owner; private feedback is available after returning to controls. History data renders only when the authoritative response index matches the selected index.

## Evidence

The exact product file hashes are in verification.json and the actual Chromium receipts. Tests ran on a working tree based on 00241c6e8cfd6f336965a2416d411b1b17902c2a; the subsequent checkpoint commit contains those same hashed files.

- 18 focused tests in two source test files.
- Full web TypeScript check and owned six-file lint passed with zero warnings/errors.
- Controlled real-Chromium fault harness: 10 of 12 groups fail on the source baseline; all 12 pass on this checkpoint, with no page errors.
- Native web app plus original socket backend: all 11 groups pass in an isolated two-round game with an ordinary manager login, real browser player and independent display.
- Bounded peer source review found an epoch-confirmation race and history snapshot relabeling race. Both were fixed and verified by the expanded browser harness; peer source readback confirmed the changes.

The real native flow exercised fullscreen keyboard Next, authoritative Pause/Resume, End Timer, private Previous confirmation, new-epoch score rollback, player reconnect, actual host Socket.IO disconnect/reconnect, re-vote replacing the old score, manager reload in the authored second round, and final leaderboard accumulation. End Timer reached the player's result in 53 ms in this particular fixture. The first score was 991; Previous rolled it back to zero; the re-vote was 932; the final two-question total was 1926. These values are fixture observations, not performance or scoring promises.

All 11 toolbar/keyboard commands had distinct request IDs and matching successful acknowledgements. Two platform-opening setup commands still use the prior no-ACK caller and are explicitly outside that claim. Opening/lobby-start delivery is the next bounded follow-up.

## Reproduce

Use the repository's already installed dependencies. No package installation is required.

```sh
node node_modules/vitest/vitest.mjs run --config vitest.config.ts --project web packages/web/src/features/game/components/host-command-channel.test.ts packages/web/src/features/game/components/host-presentation-controller.test.ts
node node_modules/typescript/bin/tsc -p packages/web/tsconfig.app.json --noEmit
node_modules/.bin/oxlint packages/web/src/features/game/components/host-command-channel.ts packages/web/src/features/game/components/host-command-channel.test.ts packages/web/src/features/game/components/use-host-game-command.ts packages/web/src/features/game/components/ManagerControlToolbar.tsx packages/web/src/features/game/components/host-presentation-controller.ts packages/web/src/features/game/components/host-presentation-controller.test.ts
TADAZZ_QA_BASELINE=1 node extensions/qa/host-command-ack-20261204/browser-check.mjs
TADAZZ_QA_BASELINE=0 node extensions/qa/host-command-ack-20261204/browser-check.mjs
python3 extensions/qa/host-command-ack-20261204/run-live-flow.py
```

The baseline fault invocation intentionally returns failures. The native launcher is guarded to this dedicated development worktree, binds only loopback ports 33731/33732, uses a disposable configuration with synthetic credentials, and stops only its own processes. Chromium is /opt/credit-monitor/browser/chrome (148.0.7778.97). Vite and tsx use the already installed package-level paths; no WebKit or other browser is claimed.

Raw logs, built fault fixtures, whitelisted synthetic game wire observations and four final native screenshots are distributed in the separately hashed evidence archive. The four final native captures are round-one-results-fullscreen.png, round-two-reconnected.png, two-round-final.png and two-round-display.png. Earlier diagnostic attempts are not final evidence. The owned Vite cache and disposable account/configuration files are excluded.

## Acceptance boundaries

This checkpoint is development evidence. It is not a production deployment or original Chani owner acceptance, and does not assert PSTN, 100-player or every game-engine acceptance. The larger End Timer/Next/Previous Asana requirements remain subject to their remaining gates. It does not synthesize winner scores, modify the positive-score winner contract, or alter the four leaderboard timings.

Relevant task IDs: 1219846277925221 (End Timer), 1219846277923284 (Next), 1219846387400318 (Previous), 1220285432942442 (keyboard controller).
