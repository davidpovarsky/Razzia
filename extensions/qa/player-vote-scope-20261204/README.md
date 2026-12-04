# Player vote identity and connected transport

## Reproduced problem

On source parent b972ffb3c8dec9fa17b3ebdcb552b32ce4237e8a, the original native web/socket application reproduced three failures in both tadazz-classic and razzia-original: a genuine delayed Q1 payload was accepted as Q2, an ordinary disconnected click entered Socket.IO's send buffer, and a delayed successful ACK emitted a submission sound after Previous opened a new epoch.

Each original run has six checks, three failures, no browser errors and a valid deliberate final score. The original UI-lock check passed; this checkpoint does not claim it failed.

## Change

Browser answers carry the authoritative session epoch and question ID together. The server checks the supplied pair synchronously before RoundManager mutation. An omitted pair remains backward compatible; partial or malformed supplied pairs are rejected. Session epochs are not confused with RoundManager's separate cancellation generation.

Both player paths share connected admission, one pending request, a 3000 ms ACK bound and current-question ownership. A stable room provider retains a valid pending ACK when the same question's WAIT removes its answer form; that accepted cue plays exactly once. Results/end, new question/epoch, room change, disconnect, timeout and room-provider unmount retire stale callbacks. A standalone preview keeps an isolated owner. Numeric answer values are preserved.

The native adapter also handles the installed Socket.IO 4.8.4 expired-ping corner. Native timeout bounds ACK registration, and only its exact newly allocated vote can be removed from the public send buffer. Equal-looking other votes and unrelated queue/ACK entries are preserved. A volatile discard on a non-writable transport stays pending only until the ACK bound, without replay.

The common wire validator, Game admission and both player views changed. RoundManager scoring/completion rules, phone protocol, four leaderboard timings and persisted quiz data did not change.

## Verification

- 68 focused and retained engine tests passed, including the installed real Socket.IO emitter/ACK implementation, real Game Previous rollback, legacy omission, natural/manual/all-answered completion and the real Socket.IO End Timer handler.
- Full web/socket TypeScript passed. Authored lint passed with zero warnings/errors. All 14 source/test hashes stayed unchanged during the final gates.
- Two native Chromium runs passed all 18 checks with an authenticated synthetic manager, browser player and independent display, actual disconnect/reconnect, genuine delayed vote/ACK, End Timer and Previous. No customer account or production room was used.
- Missing-ACK recovery in ms: {"razzia-original": 3382, "tadazz-classic": 3876}.
- Deliberate final score: {"razzia-original": 996, "tadazz-classic": 992}. Each total equals that one current answer's score.
- Each run verifies one native submission cue for the current accepted vote and zero browser errors.
- Bounded peer source review covered the channel/hook/server admission and final queue adapter; it did not replace these gates.

verification.json, before/after receipts and source hashes identify the tested files. The final Git commit and archive hashes are recorded in the external checkpoint manifest after freezing.

## Reproduction

The fixture is guarded to the owned development worktree. It reuses installed dependencies, Chromium /opt/credit-monitor/browser/chrome, ports 33751/33752, a disposable loopback config and existing development public assets.

    python3 extensions/qa/player-vote-scope-20261204/run-checks.py
    python3 extensions/qa/player-vote-scope-20261204/run-after.py

The baseline flag labels results only and is guarded to the recorded parent with unchanged product sources. QA interception preserves native ACK arguments/flags while delaying the genuine selected-answer event; it never fabricates server acceptance.

An initial after-run caught a harness observation race: Q2 reached the player before the separate host page's observed state. The final harness waits explicitly for the host's authoritative Q2 identity. A subsequent run exposed a product lifecycle regression: the answer form unmounted in WAIT before its legitimate ACK, suppressing the accepted cue. The stable room owner fixes that regression while preserving stale-epoch cancellation; both positive and negative cases remain real-browser gates. Original diagnostics and prior type/lint corrections remain in the evidence archive.

## Remaining acceptance

This covers network lag and stale-answer parts of Asana QA tasks 1219846296304502 and 1219846296304311. Both broad tasks remain open. The new stale-answer protection applies to updated scoped browsers; older scope-absent clients retain their compatibility contract.

Root owns production integration/deployment. The mixed 50-browser/50-phone control simulation follows separately. Actual original Chani owner-room, physical PSTN and projector acceptance are not claimed.
