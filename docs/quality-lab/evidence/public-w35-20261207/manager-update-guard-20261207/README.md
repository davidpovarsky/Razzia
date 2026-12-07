# Connected-manager private player-update guard

The exact two-file source at cd4eaeedd414cda9e2b48395389a896a974c5a3a passed its scoped qualification. The original strict five-room × 250-player shutdown gate remains FAIL; this work did not rerun it or establish a latency SLO.

## Change and preserved behavior

Game.notifyPlayerUpdated now uses the existing exact game-namespace socket-object connected predicate before constructing or emitting the manager-only PLAYER_UPDATED payload. An actually absent manager is an unobservable private recipient. Public broadcasts, their order, Activity durable acknowledgement, roster/scoring mutation and reconnection replay stay in their original call paths.

The maintained native case retains its title, 30-second test limit and 3-second event waits. It observes the real adapter encoder and delivery without replacing their implementations. After the manager disconnects, the two player departures must still deliver public count then state, retain the original privacy/roster assertions and persist their facts. After a genuine manager reconnect, a real survivor replacement must deliver the exact private payload to the connected manager. The test retains exactly3 joined and2 disconnected facts and additionally proves its1 replacement reconnect fact survives flush/stop.

## Actual qualification

| Phase | Actual original case result | Interpretation |
|---|---|---|
| Original Game plus amended test |0 PASS /1 FAIL| Exactly2 soft failures: private broadcast and encoder each still called twice. All other preserved assertions continue. |
| Fixed guard |1 PASS /0 FAIL| Absent private work is zero; public/durable/reconnect assertions pass. |
| Remove only the new guard |0 PASS /1 FAIL| The same2 private-work assertions detect the deliberate fault. |
| Restore exact fixed bytes |1 PASS /0 FAIL| The same native case passes after exact restoration. |
| Original audience-delivery file |7 PASS /0 FAIL| All7 original identities retained, no skips. |

Raw totals are9 passed and2 deliberately failed executions, covering8 distinct case identities. The two negative reports remain FAIL. All phases retain their90-second outer bound; no timeout, cleanup signal or retry was used. Configured format and233-rule two-file typed lint passed with0 errors/warnings, and the actual TS7.0.2 socket and extensions project leaves passed. These are scoped source gates, not a global-lint PASS.

The group ended at14:55:17.276835 UTC. Its controller was independently observed absent at14:55:37.948564 UTC; every started child group was empty, and no new test configuration remained. All1845 materialized files/17,509,089 bytes and149 dependency links matched after exact restoration. The original tests close dynamic loopback sockets; no separate historical bind-sampling claim is made.

## Preserved attempts and review files

The first attempt stopped on configured formatting before native execution. The second passed formatting but stopped on3 newly introduced typed-lint findings; none was waived as legacy debt. The final test-only corrections use the configured union-array style and the existing canonical state-envelope schema for the unknown event payload. Their receipts remain separate from final acceptance.

PUBLIC_SAFE_VALIDATION.json contains exact source/report hashes and every outcome. PRIVATE_CUSTODY.json pins the private preparation/controllers and all retained qualification/failure outputs; those files are not independent tests. Root may review/project the safe summary and this document separately from private raw custody.

Apply only the final two-file delta, preserving independent later FakeIO/braces changes in the combined source. The runtime source chain is b348a489ab9905d3e21886a119d097f373fd5550, followed by the test-only format2570620773b20036ac09310e50578935d805d2a4 and type correctioncd4eaeedd414cda9e2b48395389a896a974c5a3a. No production, provider, deployment or merge action was performed.
