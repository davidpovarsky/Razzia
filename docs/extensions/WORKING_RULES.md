# Tadazz working rules

## Continuous Tadazz production releases

1. Build the exact source revision and run qualification on development-server. Verify continuous site requests, sign-in persistence, an editor already open, a save in flight, retained assets, data reads and writes, and room joins and reconnects. Exercise two successive promotions while older rooms remain active. Use representative data and verify that retries preserve each operation's intended effect.
2. Send release backups directly to an authorized off-host destination. Record the source revision, verified backup digest or immutable identifier, and restore evidence. Keep London free of backup archives, test workloads, and development builds.
3. Start the candidate as a separate generation with a distinct backend address. Keep the current ingress and all live generations serving. Verify candidate readiness, shared-data compatibility in both directions, single ownership of background jobs, and a usable rollback path before promotion. The first ingress installation requires separate proof that established connections survive.
4. Switch new traffic atomically to the ready generation. Route every existing room, reconnect, and late join to the generation where the room started. Preserve active editor requests, sign-ins, asset URLs and in-flight writes. Keep all necessary generations available through repeated releases.
5. If a candidate fails a gate, keep traffic on the healthy generation. On rollback, send new traffic to the previous healthy generation and continue serving work already assigned to other generations. Keep schema changes compatible throughout that period.
6. Retire a generation after its rooms and requests finish, generation-bound sessions and owned work finish or transfer safely, and its assets are available independently. An active room is a retirement condition for its own generation. Promotion qualifies against readiness, capacity and compatibility while rooms remain active.
7. Observe public health and errors from outside the production server during and after promotion. Run release validation and synthetic client traffic in staging.

This section governs Tadazz promotion and retirement, including scripts or older guidance that use a stop-first cutover or a pre-deployment active-room count.
