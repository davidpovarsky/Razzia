# Continuous Tadazz releases

Qualify builds, cross-version compatibility and restore procedures on `development-server`. London runs the verified images and a stable loopback gateway. The control tool updates the route table and leaves container lifecycle to the release operator.

## One-time adoption

1. Provision an operator-owned, setgid routing directory with group read/execute access for the gateway and the running generations. Check the gateway can read a newly replaced routing file, since updates use atomic rename. Mount the routing state read-only in application containers and mount the same private room reservation directory for every generation. Use a fixed, dedicated non-root gateway UID with a non-login shell and no unrelated processes.
2. Inventory the immutable assets in the currently served build using `node deploy/continuous/immutable-assets.mjs /assets=/path/to/build/assets`. Initialize state with `python3 deploy/continuous/release.py initialize --state /path/to/routing.json --slot legacy --revision FULL_SHA --port 3000 --assets /path/to/asset-inventory.json --legacy`.
3. Start `node deploy/continuous/gateway.mjs --state /path/to/routing.json --port 3100` using the same private operator credential that the application uses for its room registry. Set `TADAZZ_RELEASE_KEY` through the normal secret injection mechanism.
4. Qualify connection-preserving adoption before changing production ingress. Existing Caddy and host-network phone clients dial `127.0.0.1:3000`. Install the disabled `bootstrap.nft.example` table after reviewing the host NAT ordering. Its output hook precedes the normal Docker destination NAT priority and admits only new IPv4 TCP SYNs to that exact endpoint. Leave the Caddy configuration in place during initial adoption to preserve upgraded connections.

### Private ingress identity and rollback

On London the adopters are the running Caddy service, `tadazz-phone-gateway`, `tadazz-phone-activity-proxy`, and `tadazz-aa-sip-adapter`. Capture Caddy's main PID from systemd, each bridge PID from the live Docker container, and the gateway's main PID from its own service. Confirm each PID is the actual HTTP socket owner in the host network namespace. The phone gateway currently runs as UID 0 and the activity proxy as UID 1000, so matching those UIDs would admit unrelated processes. The SIP adapter reaches the game by HTTP. Leave Asterisk, FastAGI, SIP/RTP listeners and provider firewall rules in place.

Use `edge-admission.py enable-dedicated-listener --gateway-pid PID --gateway-user USER` for restart-safe admission. Supply the gateway key through the protected release environment. The tool verifies the gateway account owns the sole `127.0.0.1:3100` listener and no unrelated process uses its UID. It verifies the sole port-3000 listener is the Docker proxy for the running, source-labeled `tadazz` container, and that the authenticated legacy-health relay sees that exact revision and port. Keep both loopback ports and the gateway UID reserved for Tadazz for as long as the rules are active.

The batch replaces only the admission chain. All new TCP connections to the exact Tadazz listener use the gateway, including after an ingress container restarts. Only the gateway UID can connect straight to legacy on that port. Other addresses, ports and protocols are unaffected. A stopped gateway refuses new connections instead of sending them to legacy. Keep the gateway default on legacy during the handoff. Check the redirect counter and confirm requests from each actual ingress actor reach the gateway. The operator's legacy health check uses the authenticated, read-only relay on port 3100. Candidate health checks still use their own ports. The relay checks `/api/health` on the legacy slot directly, even when the healthy candidate is the current default.

`edge-admission.py inventory --caddy-pid PID --phone-pid PID --phone-activity-pid PID --sip-pid PID --gateway-pid PID` and `edge-admission.py enable --inventory RECEIPT` qualify cgroup-specific selectors while the route table is legacy-only. Restarting a service can change its kernel cgroup identity even when the pathname is reused. The older selector then misses and opens a path straight to legacy. The tool refuses stale receipts during rendering. Use the dedicated listener batch for continuing service after promotion. [nftables socket expression](https://netfilter.org/projects/nftables/manpage.html)

Review the rendered batch and check it with `nft --check -f FILE`. Revalidate the live listener ownership immediately before loading the batch as a single transaction on the approved host.

While the route table contains only legacy, `edge-admission.py disable --state PATH` prints an atomic flush of the admission chain. Keep the table and base NAT hook installed. Original and redirected connections retain their conntrack decisions. Once any candidate is retained, leave ingress admitted and use `release.py rollback` so existing candidate rooms remain reachable. Never withdraw admission or clear conntrack as a substitute for application rollback.

### Existing HTTP pools

Caddy and the phone actors can reuse HTTP connections directly to legacy after admission. Keep legacy as the default and confirm the deployed Nginx configuration has no forced worker shutdown deadline. Qualify a graceful rotation of the existing Nginx master with its unchanged configuration. Old workers finish accepted HTTP requests and retain established streams. Confirm newly accepted requests from all five ingress paths reach the gateway before promotion. Use the same rollback plan for later transitions to steady-state configuration.

The isolated fixture uses Caddy 2.6.2, Ubuntu Nginx 1.24.0, the real gateway, and synthetic role-specific phone and private HTTP clients. It verifies old direct pool reuse, new connection redirection and withdrawal, the unlisted shared-UID control, existing POST/WebSocket/SSE through worker rotation, room affinity during promotion and rollback, cgroup recreation with both selector types, and failure with the gateway stopped. Run it on `development-server` with official Ubuntu packages extracted into a disposable `/tmp/tadazz-caddy-fixture-*/package`. Pass that as `TADAZZ_EDGE_PACKAGE` and the host's `/proc/1/ns/net` link as `TADAZZ_OUTER_NET` when running `deploy/continuous/verify-edge-adoption.py` with `sudo unshare --net`. Qualify the actual London Nginx image and all separate phone paths with real application flows before scheduling production adoption.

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
