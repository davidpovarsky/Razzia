# Continuous Tadazz releases

Qualify builds, cross-version compatibility and restore procedures on `development-server`. London runs the verified images and a stable loopback gateway. The control tool updates the route table and leaves container lifecycle to the release operator.

## One-time adoption

1. Provision an operator-owned routing directory with group read/execute access for the gateway and the running generations. Mount the routing state read-only in application containers and mount the same private room reservation directory for every generation. Use a gateway service account separate from Caddy.
2. Inventory the immutable assets in the currently served build using `node deploy/continuous/immutable-assets.mjs /assets=/path/to/build/assets`. Initialize state with `python3 deploy/continuous/release.py initialize --state /path/to/routing.json --slot legacy --revision FULL_SHA --port 3000 --assets /path/to/asset-inventory.json --legacy`.
3. Start `node deploy/continuous/gateway.mjs --state /path/to/routing.json --port 3100` using the same private operator credential that the application uses for its room registry. Set `TADAZZ_RELEASE_KEY` through the normal secret injection mechanism.
4. Qualify connection-preserving adoption before changing production ingress. A Caddy config reload can close upgraded connections. The Linux bootstrap candidate restricts redirection to new connection-opening packets from the Caddy service UID. Validate the actual loopback address, UID, existing NAT priority, old HTTP keep-alive behavior, startup and rollback on the development runner. Reverse admission by removing the UID from the `adopters` set while keeping the rule and table registered. An isolated kernel check verified that both original and redirected connections survive the set change. The static Caddy snippet is the final steady-state configuration. Qualify or drain Caddy's old upstream HTTP pool before calling the new ingress authoritative for every new game. Existing game sockets can continue on the original direct connection.

### Caddy upstream pool

Admission redirection affects new upstream TCP connections. Caddy can reuse an existing HTTP connection directly to legacy after the selector is enabled. Keep the gateway default on legacy during adoption. Confirm a new Caddy upstream reaches the gateway and the active legacy Nginx configuration supports graceful worker rotation without a forced worker shutdown deadline. Gracefully reload only that existing Nginx master with the same verified configuration. Old workers finish accepted HTTP requests and keep established streams. Promote only after new Caddy HTTP requests reach the gateway and the direct legacy HTTP pool no longer accepts new work.

The real Caddy 2.6.2 and Nginx 1.24.0 acceptance fixture verified the original pool reuse, new connection redirection, an in-flight legacy POST accepted once, legacy WebSocket and SSE traffic after the transitions, and HTTP availability throughout promotion. Run it on `development-server` with official Ubuntu package files downloaded and extracted into a disposable `/tmp/tadazz-caddy-fixture-*` directory. Pass its `package` subdirectory as `TADAZZ_EDGE_PACKAGE` and the host network namespace as `TADAZZ_OUTER_NET` when starting `deploy/continuous/verify-edge-adoption.py` under `sudo unshare --net`. This fixture qualifies ingress mechanics. Stage the actual legacy image and separate private phone and SIP paths for their application-level acceptance.

The unmodified legacy process remains the singleton maintenance owner during adoption. Start new generations with `TADAZZ_RELEASE_MAINTENANCE_ROLE=follower` and the shared maintenance database path. Transfer the owner role only after the prior owner is fenced under the application lock. Configure a distinct generation identifier and drain marker for each backend. Bind each generation to a different loopback port.

## Promote

Create a protected operator receipt with `schemaVersion`, `baseGeneration`, `candidate` (`id`, `revision`, `port`), `qualifiedRevisions`, `proofs`, `privateIngress`, `immutableAssets` and `offsiteBackup`. The checks cover every retained revision, room continuity, in-flight traffic, editor and site data compatibility, shared schema, authentication sessions, immutable assets, and the background maintenance singleton.

Exercise the separate phone gateway, SIP adapter and server-to-server game routes on the development runner with earlier-generation rooms still active. Verify private lookup, join and creation alongside phone and SIP calls for both existing and new rooms. Record each path as `room-aware-edge` or `generation-routes` in `privateIngress.phone`, `privateIngress.sip`, `privateIngress.privateLookup`, `privateIngress.privateJoin` and `privateIngress.privateCreate`, and record `proofs.privateAndPhoneIngress`. Deployment preparation refuses bypassed private ingress or a modern backend without shared launch affinity.

`offsiteBackup` records the current `baseGeneration`, active revision, off-site SSH location, `sha256`, and verified restore. The receiver creates this evidence outside London. Set `TADAZZ_BACKUP_HOST` to the approved recovery hostname. Keep credentials and backup contents out of the receipt.

Run `release.py preflight --state PATH --receipt PATH` before starting a candidate. Prepare the exact qualified candidate using `candidate.py --state PATH --receipt PATH --manifest PATH` and review the reported slot. Add `--execute` only on the authorized release host. The starter verifies the serving container's ID, start time, data mount, runtime configuration and loopback port. It requires a locally installed immutable, source-labeled image and publishes the candidate on its own loopback port. Promotion is a separate command.

The provisioning manifest contains `schemaVersion`, `hostname`, `anchorContainer`, `anchorId`, `image`, `liveConfig`, `envFile`, `immutableAssetInventory`, `reservationsDirectory`, `slotRuntimeRoot` and `roomCheckUrl`. The actual London data path observed for this deployment is `/var/lib/tadazz-release-5312660/config`. Use the host's verified active mount at execution. The protected env file carries the current application runtime settings and secrets, and per-generation settings come from the starter. Include the immutable image reference in `receipt.candidate.image`. The room-check URL is the verified HTTPS public check route. The handler performs a read-only room existence check.

Run `release.py promote --state PATH --receipt PATH` after the candidate is ready. Promotion verifies the receipt again and queries the candidate health and revision on loopback. It atomically changes the default used for new traffic. Already accepted requests, existing Socket.IO sessions and explicit room reconnects keep their backend.

`release.py rollback --state PATH` checks the previous backend and atomically makes it the default for new traffic. It retains every generation, including any newly opened rooms on the rolled-back generation.

## Retained generations

Keep an earlier backend until it has stopped accepting new rooms, its private room registry reports zero active rooms, and gateway status reports zero requests, sockets and reconnectable Engine.IO sessions for that backend. Older immutable asset paths still need a verified content-equivalent source when the backend retires. Neither promotion nor rollback stops an application or its worker.

Capacity determines how many concurrent generations a host can support. A release can proceed while any earlier generation still has rooms when the candidate fits and cross-version qualification passes.
