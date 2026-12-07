# Source mapping after the failed 8b27 attribution run

The original strict 1,250-player result remains **FAIL**. This follow-up maps the validated completed prefix to its original source. It does not establish the complete cause of the five-second shutdown failure, nor identify a repair already shown sufficient to satisfy that gate.

## The remaining receivers after manager departure

The native Socket.IO close path removes the closing socket from namespace and rooms before it emits the application's disconnect event. The manager branch in handlers/game.ts marks that manager disconnected and records the game as empty. For an already-started game it does not close all player connections. The other sockets still have their own independent lifecycle callbacks.

Every recognized player disconnect then follows Game.setPlayerDisconnected at 1498–1520: mark disconnected; broadcast the count; retain the original round completion policy; mark the roster entry; send the private player update; publish host/public presence; produce the Activity fact when the player was connected.

| Source call | Target and behavior after the manager leaves | Required preservation |
| --- | --- | --- |
| PlayerManager.broadcastCount, 195–197 | The game room. Remaining eligible members still receive TOTAL_PLAYERS. | Current event and count behavior. |
| Game.notifyPlayerUpdated, 1523–1530 | The old manager socket-ID room. Native close removed that room; encoding still happens before the adapter discovers zero recipients. | Caller state/roster mutation and later public/Activity effects. |
| broadcastSessionSnapshot, 154–197 | One explicit union of player socket IDs and spectator IDs. Departed rooms are skipped; each remaining eligible socket is visited once. | Public role filtering, complete audience, sequence and participation state. |

The five observed completed manager callbacks therefore do not imply that public fanout is unobservable. The source still sends to remaining eligible participants. Their exact count and transport ready states were not recorded per invocation.

The selected interval has 222 Game/player-disconnect calls, 222 public-broadcast calls, 222 public snapshots, 222 roster reconciliations and 666 adapter broadcasts/encodes. This matches the three source sinks above. The collector has no per-call event/recipient log, so it does not independently assign each adapter span to a particular event.

Adapter.broadcast 112–126 encodes before apply 251–278 selects recipients. Its measured exclusive time includes recipient selection, outgoing listeners, client writes, Engine.IO work and other synchronous callees apart from the separately measured encoder. The 1,478.945116ms exclusive measurement is not a network-only or syscall profile. Engine.IO can drop a write once that connection is closing/closed; the recorded prefix does not state how many attempted writes reached that condition.

Public STATE is not a redundant replacement for the private sink. Session presence increments its sequence; session-bridge 136–144 recomputes public connected/answered participation. That state changes on each player departure. TOTAL_PLAYERS can remain 250 after a game has started because joinedCount 187–192 uses the stored player count then. The maintained web consumer merely stores the number, but this source observation alone is not authority to remove existing deliveries to all protocol consumers.

## The COMMIT belongs to admission, not drain

The synchronous application path is:

Game.recordActivityParticipant → Game.emitActivity → recordActivity → singleton ActivityStore.enqueue → this.db transaction.

The runtime singleton points to tadazz-activity.sqlite below the isolated configuration root. ActivityStore 95–98 creates its own native DatabaseSync and retains WAL plus synchronous=FULL. Enqueue 161–283 begins a transaction and commits one of four branches: erased/expired replay; existing duplicate; queue-full rejection; or insertion of a new outbox fact plus its accepted metric. It does not call drain.

The collector globally wraps DatabaseSync.exec, but admits only exact BEGIN IMMEDIATE, COMMIT and ROLLBACK commands while inside an observed ActivityStore.enqueue/drain frame. Reflect.apply preserves the receiver. With 222 enqueue calls, 222 BEGIN/COMMIT calls and zero drain calls in the interval, the source mapping is the synchronous outbox admission transaction. There is no contradiction in seeing COMMIT while drain remains zero.

The collector did not serialize the receiver/database path, receipt value, SQL branch or per-call stack. Accordingly, this is source reachability plus frame/count correlation. It is not direct per-file I/O profiling or proof that 222 new facts were accepted/persisted. Duplicate, erasure and full-queue branches also commit. The 918.590153ms COMMIT measurement includes the native SQLite call as a whole; it cannot be relabeled as measured fsync time.

Commerce independently read this exact collector/store/runtime chain without executing a process or reading a database, and confirmed that distinction.

## Minimal independently safe repair candidate

The narrow candidate is an exact native-namespace connected-socket guard at the entry of notifyPlayerUpdated, before constructing/emitting the private PLAYER_UPDATED event. That method has no authoritative mutation. All caller state changes, public count/state publications, sequence increments, roster reconciliation and durable Activity work remain in their existing order. Fresh manager reconnect still constructs and sends a complete current snapshot; HTTP host presence must never depend on socket presence.

If separately authorized, the source scope is packages/socket/src/services/game/index.ts plus the existing real native disconnected-manager delivery regression. The test should retain the original connected-manager payload, remaining member/spectator/public/privacy assertions, outsider isolation, roster/score identities, persisted facts and full reconnect replay. It should additionally observe zero adapter/encoder work for this one absent-manager event. Bypassing just the new guard must make that work assertion fail; exact restoration must retain all original behavior.

This is a bounded independent improvement, **not a demonstrated solution to the five-second gate**. It removes one empty-room sink, while the two public broadcasts and synchronous durable commits remain. The aggregate spans do not establish how much time that one sink would save. Another bulk run is not justified solely by this proposal.

## Boundaries that remain mandatory

Dropping public state merely because the manager left would remove updates from legitimate remaining participants. Coalescing per-player disconnect events or suppressing repeated count deliveries changes existing protocol behavior. Returning accepted before a batched/in-memory Activity write commits changes the store's explicit durable-before-accepted contract and crash window. Lowering SQLite durability or disabling Activity likewise fails the original requirement. None is proposed here.

The 5,000ms guard, 240-second original wrapper, 1GiB per-process caps, 5×250 players, 125 reconnects, signal/cleanup order and original acceptance verdict remain unchanged. The last write and execution tail are unknown, and 1,857.379791ms of the selected window is unassigned. There is no established Node, environment, signal-starvation or exclusive SIGKILL attribution. The remaining normal-shutdown defect stays open.

## Source and custody

source-path-analysis.json pins 14 source files from the exact experiment, records the observed counts, the three source paths, all four possible enqueue commit branches, the proposal and its limits. The prior complete manager-only delivery inventory remains the original 649add63… receipt; this follow-up does not silently replace its other guarded/stateful/reconnect/HTTP distinctions. PUBLIC_SAFE_RESULT.json and the 34-file private evidence manifest (original run outputs, preparation/control receipts and derived post-exit analyses) retain the original failed run unchanged. No application edit, database-content read, compiler, browser or additional load was performed for this source review.
