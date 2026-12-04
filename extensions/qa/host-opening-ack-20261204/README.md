# Opening/lobby ACK and private presentation controls

Based on 0c7e90769d156413d7dc71eee260a79143740bcf. PlatformGameOpening Start/Skip now share the connected command channel with the toolbar and keyboard. Stage snapshots and the old 1000 ms cooldown cannot release an unacknowledged command. The enhanced lobby Start uses existing NEXT_SCREEN; a genuinely legacy surface retains onStartGame. createSessionDelegate calls the same Game.start path, including player-count, manager and billing checks.

The standby Start is absent while presenting. TadazzShowView no longer mounts the public keyboard-help trigger/dialog. The ordinary manager toolbar retains help and keyboard commands remain mounted. This applies the explicit public-screen requirement of Asana 1220285541641534, confirmed by the parent after reviewing current requirements and recent Goldy instructions. Only three product files change; one existing duplicate core import is also consolidated for lint. No game/scoring timings, four-leaderboard schedule, winner contract, quiz, roster or audio engine behavior changes.

## Final exact-source evidence

- Full web TypeScript and three-file lint pass (0 warnings/errors).
- First-party Chromium fault fixture: baseline 9 failures / 11, candidate 11/11, no page errors.
- Full original native web/socket flow: 15/15, with a synthetic authenticated manager, browser player and independent display.
- All 14 observed commands have unique request IDs and matching ACKs: 13 successes and the one intentional empty-lobby rejection. No unacknowledged setup command remains.
- Fullscreen DOM checks show no private keymap trigger/dialog, manager toolbar or footer. Native first-round/results captures were visually inspected. Standby component fullscreen also hides Start and preserves double-Right/Escape.
- Actual flow retains pause/resume, EndTimer, Previous confirmation, epoch 2→3, rollback, player/manager reconnect, re-vote, second round and exact score accumulation. Observed manual End Timer 165 ms; first score 984, re-vote 898, final 1889. These are synthetic-fixture observations, not performance promises.

verification.json and native-two-round-results.json bind evidence to exact source hashes. Fault fixtures omit unrelated audio/settings chrome; the separate native run mounts the complete application. A bounded peer source review confirmed opening-channel and legacy-callback behavior before the final privacy additions; the peer did not rerun tests. Final privacy additions have their own exact-source browser/type/lint evidence.

Authentication uses the ordinary password API to save the synthetic quiz, then the normal browser login/create helper. That helper may reuse an authenticated redirect; this is not an independently asserted login-form submission or owner-account acceptance.

## Reproduce

From this dedicated development worktree with existing dependencies:

```sh
python3 extensions/qa/host-opening-ack-20261204/run-checks.py
```

This runs full web types, lint, baseline comparison (expected failure), candidate comparison and native flow. Chromium is /opt/credit-monitor/browser/chrome, version 148.0.7778.97. Native launcher guards disposable config and binds only 127.0.0.1:33741/33742; it stops only its processes. Initial Vite navigation has 60 s budget; gameplay assertions retain 20 s. Existing assets/dependencies are reused without installation or full public copy.

Early fixture-only diagnostics remain separate (nested MCP dependency symlink, Tooltip/relative transport wiring, initial load budgets, existing duplicate import). The final gate and receipt files are authoritative.

## Integration and limits

Integrate 0c7 first. Preserve live b67 JUMP_TIMELINE common/core contract and toolbar Dialog/state/targets when merging; route its existing sendCommand into the shared hook. Preserve the parent's additive background-fill props in TadazzShowView.

The hashed archive includes logs, exact fault JS/CSS, whitelisted synthetic wire data, two component captures and five native captures; it excludes disposable configuration and caches. No production deployment, original Chani owner acceptance, physical Windows Mirror/projector, Edge/WebKit, real PSTN or 100 mixed-player acceptance is claimed. Broader tasks 1219846277925221,1219846277923284,1219846387400318,1220285432942442 and1220285541641534 remain subject to remaining acceptance.
